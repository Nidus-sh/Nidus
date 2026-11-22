//! `nidus://` links (Microsoft sign-in returns to `nidus://sso?code=…`).
//!
//! The OS starts a second copy of the app with the link as its argument. That
//! copy hands the link to the running one over a local socket and exits, so
//! the sign-in finishes in the window that started it (it holds the PKCE
//! verifier). A Unix socket in the user's runtime directory on Linux; on
//! Windows a loopback TCP port derived from the user name.

use std::io::{BufRead, BufReader, Write};

const HELLO: &str = "NIDUS-DESKTOP/1";

/// The `nidus://` argument this process was started with, if any.
pub fn url_from_args() -> Option<String> {
    std::env::args().skip(1).find(|arg| arg.to_ascii_lowercase().starts_with("nidus://"))
}

/// Gives the link to a running copy. True when one took it (this process should exit).
pub fn forward_to_running(url: &str) -> bool {
    let Some(mut stream) = connect() else { return false };
    if writeln!(stream, "{HELLO} {url}").is_err() {
        return false;
    }
    let mut reply = String::new();
    BufReader::new(stream).read_line(&mut reply).is_ok() && reply.trim() == "OK"
}

/// Listens for links from later copies. Each one is sent on the channel.
pub fn listen(sender: async_channel::Sender<String>) {
    let Some(listener) = bind() else { return };
    std::thread::Builder::new()
        .name("nidus-links".into())
        .spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = BufReader::new(stream);
                let mut line = String::new();
                if reader.read_line(&mut line).is_err() {
                    continue;
                }
                let Some(url) = line.trim().strip_prefix(HELLO).map(str::trim) else { continue };
                if !url.to_ascii_lowercase().starts_with("nidus://") || url.len() > 2048 {
                    continue;
                }
                let mut stream = reader.into_inner();
                let _ = writeln!(stream, "OK");
                if sender.send_blocking(url.to_string()).is_err() {
                    break;
                }
            }
        })
        .ok();
}

#[cfg(unix)]
mod transport {
    use std::os::unix::net::{UnixListener, UnixStream};
    use std::path::PathBuf;

    fn path() -> PathBuf {
        let base = std::env::var_os("XDG_RUNTIME_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        let user = std::env::var("USER").unwrap_or_default();
        base.join(format!("nidus-desktop-{user}.sock"))
    }

    pub fn connect() -> Option<UnixStream> {
        UnixStream::connect(path()).ok()
    }

    pub fn bind() -> Option<UnixListener> {
        let path = path();
        // A socket left by a copy that crashed: nobody answers it, so replace it.
        if path.exists() && UnixStream::connect(&path).is_err() {
            let _ = std::fs::remove_file(&path);
        }
        UnixListener::bind(&path).ok()
    }
}

#[cfg(windows)]
mod transport {
    use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
    use std::time::Duration;

    fn address() -> SocketAddr {
        let user = std::env::var("USERNAME").unwrap_or_default().to_lowercase();
        let hash = user.bytes().fold(5381u32, |h, b| h.wrapping_mul(33) ^ b as u32);
        SocketAddr::from((Ipv4Addr::LOCALHOST, 47000 + (hash % 1000) as u16))
    }

    pub fn connect() -> Option<TcpStream> {
        let stream = TcpStream::connect_timeout(&address(), Duration::from_millis(500)).ok()?;
        let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
        Some(stream)
    }

    pub fn bind() -> Option<TcpListener> {
        TcpListener::bind(address()).ok()
    }
}

use transport::{bind, connect};

/// Registers `nidus://` for this user so the browser can return to the app.
/// Windows: HKCU\Software\Classes\nidus. Linux: a hidden .desktop entry set as
/// the `x-scheme-handler/nidus` default. Nothing on macOS (development only).
pub fn register_scheme() {
    let Ok(exe) = std::env::current_exe() else { return };
    platform::register(&exe);
}

#[cfg(windows)]
mod platform {
    use std::path::Path;
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    pub fn register(exe: &Path) {
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let Ok((key, _)) = hkcu.create_subkey(r"Software\Classes\nidus") else { return };
        let _ = key.set_value("", &"URL:Nidus");
        let _ = key.set_value("URL Protocol", &"");
        if let Ok((icon, _)) = key.create_subkey("DefaultIcon") {
            let _ = icon.set_value("", &format!("\"{}\",0", exe.display()));
        }
        if let Ok((command, _)) = key.create_subkey(r"shell\open\command") {
            let _ = command.set_value("", &format!("\"{}\" \"%1\"", exe.display()));
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use std::path::Path;
    use std::process::{Command, Stdio};

    const DESKTOP_FILE: &str = "nidus-desktop-url.desktop";

    pub fn register(exe: &Path) {
        let Some(dir) = dirs::data_dir().map(|d| d.join("applications")) else { return };
        let _ = std::fs::create_dir_all(&dir);
        let entry = format!(
            "[Desktop Entry]\nType=Application\nName=Nidus for IT\nExec=\"{}\" %u\nTerminal=false\nNoDisplay=true\nMimeType=x-scheme-handler/nidus;\n",
            exe.display()
        );
        let path = dir.join(DESKTOP_FILE);
        if std::fs::read_to_string(&path).ok().as_deref() == Some(entry.as_str()) {
            return;
        }
        if std::fs::write(&path, entry).is_err() {
            return;
        }
        for (program, args) in [
            ("xdg-mime", vec!["default", DESKTOP_FILE, "x-scheme-handler/nidus"]),
            ("update-desktop-database", vec![dir.to_str().unwrap_or_default()]),
        ] {
            let _ = Command::new(program)
                .args(args)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod platform {
    pub fn register(_exe: &std::path::Path) {}
}

/// The query parameters of a `nidus://sso?…` link, or None for any other link.
pub fn sso_params(url: &str) -> Option<Vec<(String, String)>> {
    let rest = url.strip_prefix("nidus://").or_else(|| url.strip_prefix("NIDUS://"))?;
    let (host, query) = rest.split_once('?').unwrap_or((rest, ""));
    if host.trim_end_matches('/') != "sso" {
        return None;
    }
    Some(
        query
            .split('&')
            .filter_map(|pair| pair.split_once('='))
            .map(|(k, v)| (percent_decode(k), percent_decode(v)))
            .collect(),
    )
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
                match u8::from_str_radix(hex, 16) {
                    Ok(byte) => {
                        out.push(byte);
                        i += 3;
                        continue;
                    }
                    Err(_) => out.push(b'%'),
                }
            }
            b'+' => out.push(b' '),
            byte => out.push(byte),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_sso_links() {
        let params = sso_params("nidus://sso?code=abc123&x=%2F").unwrap();
        assert_eq!(params, vec![("code".into(), "abc123".into()), ("x".into(), "/".into())]);
        assert_eq!(sso_params("nidus://sso/?error=access_denied").unwrap()[0].1, "access_denied");
        assert!(sso_params("nidus://other?code=1").is_none());
        assert!(sso_params("https://nidus.sh").is_none());
    }
}
