//! Keeps the signed-in session in the OS credential store: Windows Credential
//! Manager on Windows, the Secret Service (GNOME Keyring, KWallet) on Linux.

use keyring::Entry;

use crate::backend::Session;

const SERVICE: &str = "sh.nidus.desktop";
const ACCOUNT: &str = "session";

fn entry() -> Option<Entry> {
    Entry::new(SERVICE, ACCOUNT).ok()
}

pub fn load() -> Option<Session> {
    let raw = entry()?.get_password().ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn save(session: &Session) {
    if let (Some(entry), Ok(raw)) = (entry(), serde_json::to_string(session)) {
        let _ = entry.set_password(&raw);
    }
}

pub fn clear() {
    if let Some(entry) = entry() {
        let _ = entry.delete_credential();
    }
}
