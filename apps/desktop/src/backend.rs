//! Talks to a Nidus Convex deployment: Better Auth (`/api/auth/*` on
//! `.convex.site`) for sign-in, and Convex's HTTP API (`/api/query`,
//! `/api/mutation`, `/api/action`) for data. Mirrors `apps/ios/Core/Backend`.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// The Convex deployment the app talks to. Each one keeps its own saved
/// session: a session from one is not valid on the other.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Env {
    #[default]
    Production,
    Development,
}

impl Env {
    pub const ALL: [Env; 2] = [Env::Production, Env::Development];

    pub fn label(self) -> &'static str {
        match self {
            Env::Production => "Production",
            Env::Development => "Development",
        }
    }

    pub fn key(self) -> &'static str {
        match self {
            Env::Production => "production",
            Env::Development => "development",
        }
    }

    pub fn deployment(self) -> &'static str {
        match self {
            Env::Production => "tangible-hummingbird-508",
            Env::Development => "flippant-puma-801",
        }
    }

    fn convex_url(self) -> String {
        format!("https://{}.convex.cloud", self.deployment())
    }

    fn site_url(self) -> String {
        format!("https://{}.convex.site", self.deployment())
    }

    /// Where Microsoft sign-in starts: the web origin whose
    /// `/api/auth/callback/microsoft` is registered in Entra. On production that
    /// is the company subdomain. Dev's SITE_URL is the local web dev server, so
    /// dev Microsoft sign-in needs `pnpm dev:web` running on this machine.
    pub fn sso_origin(self, slug: &str) -> String {
        match self {
            Env::Production => format!("https://{slug}.nidus.sh"),
            Env::Development => "http://127.0.0.1:43123".to_string(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct AppError {
    pub message: String,
    pub status: Option<u16>,
    /// Server error code (`errorData.code`), kept for diagnostics.
    #[allow(dead_code)]
    pub code: Option<String>,
}

impl AppError {
    pub fn new(message: impl Into<String>) -> Self {
        Self { message: message.into(), status: None, code: None }
    }

    pub fn is_unauthorized(&self) -> bool {
        self.status == Some(401)
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

pub type Result<T> = std::result::Result<T, AppError>;

fn network_error() -> AppError {
    AppError::new("Could not reach Nidus. Check your connection and try again.")
}

fn unauthorized() -> AppError {
    AppError { message: "Your session ended. Sign in again.".into(), status: Some(401), code: Some("UNAUTHORIZED".into()) }
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .user_agent(concat!("NidusDesktop/", env!("CARGO_PKG_VERSION")))
        .build()
}

/// A signed-in session: the Better Auth bearer token, its deployment and company.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    #[serde(default)]
    pub env: Env,
    pub company: String,
    pub token: String,
}

// MARK: Company and sign-in options (no session needed)

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SignInOptions {
    pub found: bool,
    pub microsoft_enabled: bool,
    pub password_enabled: bool,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CompanyPreview {
    pub name: String,
    pub brand_name: Option<String>,
    pub primary_color: Option<String>,
    pub accent_color: Option<String>,
    pub slug: String,
}

/// Turns what people type into a company slug: `acme`, `Acme`, `acme.nidus.sh`,
/// or `https://acme.nidus.sh/sign-in` all become `acme`.
pub fn normalize_company(input: &str) -> String {
    let mut text = input.trim().to_lowercase();
    for prefix in ["https://", "http://"] {
        if let Some(rest) = text.strip_prefix(prefix) {
            text = rest.to_string();
        }
    }
    let host = text.split(['/', '?', '#']).next().unwrap_or("").to_string();
    let host = host.split(':').next().unwrap_or("").to_string();
    let slug = host
        .strip_suffix(".nidus.sh")
        .or_else(|| host.strip_suffix(".nidus.localhost"))
        .unwrap_or(&host)
        .to_string();
    slug.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect()
}

pub fn sign_in_options(env: Env, slug: &str) -> Result<SignInOptions> {
    let value = convex_call(env, None, "query", "companyUsers:signInOptions", json!({ "slug": slug }))?;
    decode(value, "companyUsers:signInOptions")
}

pub fn company_preview(env: Env, slug: &str) -> Option<CompanyPreview> {
    let value = convex_call(env, None, "query", "tenants:previewBySlug", json!({ "slug": slug })).ok()?;
    serde_json::from_value(value).ok()
}

// MARK: Sign-in

pub enum PasswordOutcome {
    SignedIn(Session),
    /// The account has two-step verification: ask for the code and call again with it.
    NeedsCode,
}

/// Company email and password sign-in, with the two-step code when the account
/// has one. The session token comes back in the `set-auth-token` header.
pub fn sign_in_password(env: Env, company: &str, email: &str, password: &str, code: Option<&str>) -> Result<PasswordOutcome> {
    let mut body = json!({ "email": email, "password": password });
    if let Some(code) = code.map(str::trim).filter(|code| !code.is_empty()) {
        body["code"] = json!(code.replace(' ', ""));
    }
    let (token, value) = auth_post(env, "company/sign-in", Some(company), None, body)?;
    if value.get("secondFactorRequired").and_then(Value::as_bool) == Some(true) {
        return Ok(PasswordOutcome::NeedsCode);
    }
    let token = token.ok_or_else(|| AppError::new("Sign-in failed. Check the company, email and password."))?;
    Ok(PasswordOutcome::SignedIn(Session { env, company: company.to_string(), token }))
}

/// The shared public demo company. Nothing is saved for it.
pub fn sign_in_demo(env: Env) -> Result<Session> {
    let (token, _) = auth_post(env, "demo/sign-in", None, None, json!({}))?;
    let token = token.ok_or_else(|| AppError::new("The demo could not open. Try again in a minute."))?;
    Ok(Session { env, company: "demo".into(), token })
}

/// The page that starts Microsoft sign-in in the default browser. It returns to
/// `nidus://sso?code=…`, which this app registers (see `deeplink.rs`).
pub fn microsoft_start_url(env: Env, slug: &str, challenge: &str) -> String {
    format!(
        "{}/api/auth/mobile/sso/start?company={}&challenge={}",
        env.sso_origin(slug),
        urlencode(slug),
        urlencode(challenge)
    )
}

pub fn exchange_microsoft_code(env: Env, company: &str, code: &str, verifier: &str) -> Result<Session> {
    let (_, value) = auth_post(env, "mobile/sso/exchange", None, None, json!({ "code": code, "verifier": verifier }))?;
    let token = value
        .get("token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .ok_or_else(|| AppError::new("Microsoft sign-in did not complete. Try again."))?;
    Ok(Session { env, company: company.to_string(), token: token.to_string() })
}

pub fn microsoft_error_message(code: &str) -> String {
    match code {
        "access_denied" => "Microsoft sign-in was cancelled or not allowed.".into(),
        "no_session" | "handoff_failed" => "Microsoft sign-in did not finish. Try again.".into(),
        "not_started_here" => "Microsoft sign-in finished in a different browser window. Try again.".into(),
        "start_failed" => "Microsoft sign-in is not available for this company.".into(),
        other => format!("Microsoft sign-in failed ({other})."),
    }
}

/// Returns the rotated session token when the server sends one.
pub fn change_password(session: &Session, current: &str, new: &str) -> Result<Option<String>> {
    let (token, _) = auth_post(
        session.env,
        "company/change-password",
        Some(&session.company),
        Some(&session.token),
        json!({ "currentPassword": current, "newPassword": new }),
    )?;
    Ok(token)
}

/// Best effort: the server revokes the session; the local copy is cleared either way.
pub fn sign_out(session: &Session) {
    let _ = auth_post(session.env, "sign-out", Some(&session.company), Some(&session.token), json!({}));
}

/// A short-lived Convex JWT for this session (`@convex-dev/better-auth`).
pub fn convex_token(session: &Session) -> Result<String> {
    let url = format!("{}/api/auth/convex/token", session.env.site_url());
    let response = agent()
        .get(&url)
        .set("accept", "application/json")
        .set("x-itam-company", &session.company)
        .set("authorization", &format!("Bearer {}", session.token))
        .call();
    let (_, body) = read_auth(response)?;
    body.get("token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .map(str::to_owned)
        .ok_or_else(unauthorized)
}

fn auth_post(env: Env, path: &str, company: Option<&str>, bearer: Option<&str>, body: Value) -> Result<(Option<String>, Value)> {
    let url = format!("{}/api/auth/{}", env.site_url(), path);
    let mut request = agent().post(&url).set("accept", "application/json");
    if let Some(company) = company {
        request = request.set("x-itam-company", company);
    }
    if let Some(bearer) = bearer {
        request = request.set("authorization", &format!("Bearer {bearer}"));
    }
    read_auth(request.send_json(body))
}

fn read_auth(response: std::result::Result<ureq::Response, ureq::Error>) -> Result<(Option<String>, Value)> {
    match response {
        Ok(response) => {
            let token = response.header("set-auth-token").map(str::to_owned).filter(|t| !t.is_empty());
            let body = response.into_json::<Value>().unwrap_or(Value::Null);
            Ok((token, body))
        }
        Err(ureq::Error::Status(code, response)) => Err(read_error(code, &response.into_string().unwrap_or_default())),
        Err(_) => Err(network_error()),
    }
}

/// Better Auth and Nidus routes answer errors as `{ message, code }`.
fn read_error(status: u16, text: &str) -> AppError {
    let parsed = serde_json::from_str::<Value>(text).ok();
    let message = parsed.as_ref().and_then(|v| v.get("message")).and_then(Value::as_str).map(str::to_owned);
    let code = parsed.as_ref().and_then(|v| v.get("code")).and_then(Value::as_str).map(str::to_owned);
    if status == 401 && message.is_none() {
        return unauthorized();
    }
    AppError {
        message: message.unwrap_or_else(|| format!("Something went wrong ({status}).")),
        status: Some(status),
        code,
    }
}

// MARK: Convex

/// A signed-in Convex client. Cheap to clone; the JWT is shared and refreshed
/// from the session when it expires.
#[derive(Clone)]
pub struct Client {
    pub session: Session,
    jwt: Arc<Mutex<Option<String>>>,
}

impl Client {
    pub fn new(session: Session) -> Self {
        Self { session, jwt: Arc::new(Mutex::new(None)) }
    }

    pub fn env(&self) -> Env {
        self.session.env
    }

    fn jwt(&self, refresh: bool) -> Result<String> {
        let mut guard = self.jwt.lock().unwrap_or_else(|e| e.into_inner());
        if !refresh {
            if let Some(jwt) = guard.as_ref() {
                return Ok(jwt.clone());
            }
        }
        let fresh = convex_token(&self.session)?;
        *guard = Some(fresh.clone());
        Ok(fresh)
    }

    /// Checks the session is still accepted (used at launch).
    pub fn verify(&self) -> Result<()> {
        self.jwt(true).map(|_| ())
    }

    pub fn query(&self, path: &str, args: Value) -> Result<Value> {
        self.call("query", path, args)
    }

    pub fn call(&self, kind: &str, path: &str, args: Value) -> Result<Value> {
        let jwt = self.jwt(false)?;
        match convex_call(self.env(), Some(&jwt), kind, path, args.clone()) {
            Err(error) if error.is_unauthorized() => {
                let fresh = self.jwt(true)?;
                convex_call(self.env(), Some(&fresh), kind, path, args)
            }
            other => other,
        }
    }

    /// The Better Auth session token rotated (password change): keep the client in step.
    pub fn replace_token(&mut self, token: String) {
        self.session.token = token;
        *self.jwt.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

fn convex_call(env: Env, jwt: Option<&str>, kind: &str, path: &str, args: Value) -> Result<Value> {
    let url = format!("{}/api/{}", env.convex_url(), kind);
    let mut request = agent().post(&url).set("content-type", "application/json");
    if let Some(jwt) = jwt {
        request = request.set("authorization", &format!("Bearer {jwt}"));
    }
    let response = request.send_json(json!({ "path": path, "args": args, "format": "json" }));
    let (status, text) = match response {
        Ok(response) => (response.status(), response.into_string().unwrap_or_default()),
        Err(ureq::Error::Status(code, response)) => (code, response.into_string().unwrap_or_default()),
        Err(_) => return Err(network_error()),
    };
    if status == 401 || status == 403 {
        return Err(unauthorized());
    }
    let body: Value = serde_json::from_str(&text).map_err(|_| AppError::new(format!("Nidus request failed ({status}).")))?;
    if body.get("status").and_then(Value::as_str) == Some("success") {
        return Ok(body.get("value").cloned().unwrap_or(Value::Null));
    }
    let code = body.pointer("/errorData/code").and_then(Value::as_str).map(str::to_owned);
    if code.as_deref() == Some("UNAUTHENTICATED") {
        return Err(unauthorized());
    }
    let message = body
        .pointer("/errorData/message")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .or_else(|| body.get("errorMessage").and_then(Value::as_str).map(clean_server_error))
        .unwrap_or_else(|| "Request failed.".into());
    Err(AppError { message, status: Some(status), code })
}

/// Convex's raw `Server Error` text carries a request id and stack; keep the readable part.
fn clean_server_error(raw: &str) -> String {
    let text = raw.split("\n\n").next().unwrap_or(raw);
    let text = text.rsplit("Uncaught Error: ").next().unwrap_or(text);
    let text = text.rsplit("Server Error\n").next().unwrap_or(text);
    let text = match text.find("] ") {
        Some(index) if text.starts_with("[Request ID") => &text[index + 2..],
        _ => text,
    };
    text.lines().next().unwrap_or("Request failed.").trim().to_string()
}

pub fn decode<T: serde::de::DeserializeOwned>(value: Value, what: &str) -> Result<T> {
    serde_json::from_value(value).map_err(|error| AppError::new(format!("Unexpected response from {what}: {error}")))
}

pub fn urlencode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(byte as char),
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_company_input() {
        assert_eq!(normalize_company("Acme"), "acme");
        assert_eq!(normalize_company(" acme.nidus.sh "), "acme");
        assert_eq!(normalize_company("https://acme.nidus.sh/sign-in?x=1"), "acme");
        assert_eq!(normalize_company("acme.nidus.localhost:3000"), "acme");
        assert_eq!(normalize_company("my-co"), "my-co");
    }

    #[test]
    fn cleans_server_errors() {
        let raw = "[Request ID: abc] Server Error\nUncaught Error: That asset tag is taken.\n    at handler (x.ts:1)\n\n";
        assert_eq!(clean_server_error(raw), "That asset tag is taken.");
    }
}
