//! Keeps the signed-in session in the OS credential store (Windows Credential
//! Manager, or the Secret Service on Linux), one entry per deployment, plus a
//! small preferences file with the chosen deployment and the last company.

use std::path::PathBuf;

use keyring::Entry;
use serde::{Deserialize, Serialize};

use crate::backend::{Env, Session};

const SERVICE: &str = "sh.nidus.desktop";

fn entry(env: Env) -> Option<Entry> {
    // Production keeps the account name the first release used, so its saved session survives the update.
    let account = match env {
        Env::Production => "session".to_string(),
        Env::Development => format!("session.{}", env.key()),
    };
    Entry::new(SERVICE, &account).ok()
}

pub fn load(env: Env) -> Option<Session> {
    let raw = entry(env)?.get_password().ok()?;
    let mut session: Session = serde_json::from_str(&raw).ok()?;
    session.env = env;
    Some(session)
}

/// False when the credential store refused it (the next launch signs in again).
pub fn save(session: &Session) -> bool {
    match (entry(session.env), serde_json::to_string(session)) {
        (Some(entry), Ok(raw)) => entry.set_password(&raw).is_ok(),
        _ => false,
    }
}

pub fn clear(env: Env) {
    if let Some(entry) = entry(env) {
        let _ = entry.delete_credential();
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Prefs {
    pub env: Env,
    pub company: String,
    pub email: String,
    /// Sidebar groups the person collapsed (`nidus.sidebar.collapsed` on the Mac).
    pub collapsed: Vec<String>,
}

fn prefs_path() -> Option<PathBuf> {
    Some(dirs::config_dir()?.join("Nidus").join("desktop.json"))
}

pub fn load_prefs() -> Prefs {
    prefs_path()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

pub fn save_prefs(prefs: &Prefs) {
    let Some(path) = prefs_path() else { return };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(raw) = serde_json::to_string_pretty(prefs) {
        let _ = std::fs::write(path, raw);
    }
}

/// Verifier and S256 challenge (RFC 7636) that bind the Microsoft sign-in
/// handoff code to this app instance.
pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

impl Pkce {
    pub fn new() -> Self {
        use base64::Engine as _;
        use sha2::Digest as _;
        let mut bytes = [0u8; 32];
        getrandom::fill(&mut bytes).expect("system random number generator");
        let engine = base64::engine::general_purpose::URL_SAFE_NO_PAD;
        let verifier = engine.encode(bytes);
        let challenge = engine.encode(sha2::Sha256::digest(verifier.as_bytes()));
        Self { verifier, challenge }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_shapes_match_the_server_rules() {
        let pkce = Pkce::new();
        // lib/mobileAuth.ts: challenge is 43 base64url chars, verifier 43–128.
        assert_eq!(pkce.challenge.len(), 43);
        assert!(pkce.verifier.len() >= 43);
        assert!(pkce.challenge.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
    }
}
