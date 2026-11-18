//! Talks to the Nidus Convex deployment: Better Auth (`/api/auth/*` on
//! `.convex.site`) for sign-in, and Convex's HTTP API (`/api/query`) for data.
//! Mirrors `apps/ios/Core/Backend` (AuthClient and ConvexClient).

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Production Convex deployment. Release builds only ever use this one.
const PROD_DEPLOYMENT: &str = "tangible-hummingbird-508";

/// Debug builds may point at the dev deployment with `NIDUS_DEV_DEPLOYMENT`.
/// Sessions are not valid across deployments, so the stored session is tied to one.
fn deployment() -> String {
    if cfg!(debug_assertions) {
        if let Ok(dev) = std::env::var("NIDUS_DEV_DEPLOYMENT") {
            let dev = dev.trim();
            if !dev.is_empty() {
                return dev.to_string();
            }
        }
    }
    PROD_DEPLOYMENT.to_string()
}

fn convex_url() -> String {
    format!("https://{}.convex.cloud", deployment())
}

fn site_url() -> String {
    format!("https://{}.convex.site", deployment())
}

#[derive(Debug, Clone)]
pub struct AppError {
    pub message: String,
    pub status: Option<u16>,
}

impl AppError {
    pub fn new(message: impl Into<String>) -> Self {
        Self { message: message.into(), status: None }
    }

    pub fn is_unauthorized(&self) -> bool {
        self.status == Some(401)
    }
}

pub type Result<T> = std::result::Result<T, AppError>;

fn network_error() -> AppError {
    AppError::new("Could not reach Nidus. Check your connection and try again.")
}

fn unauthorized() -> AppError {
    AppError { message: "Your session ended. Sign in again.".into(), status: Some(401) }
}

/// A signed-in company session: the Better Auth bearer token plus the company slug.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub company: String,
    pub token: String,
}

/// Company email and password sign-in. The session token comes back in the
/// `set-auth-token` header (Better Auth bearer plugin).
pub fn sign_in_password(company: &str, email: &str, password: &str) -> Result<Session> {
    let url = format!("{}/api/auth/company/sign-in", site_url());
    let response = ureq::post(&url)
        .set("accept", "application/json")
        .set("x-itam-company", company)
        .send_json(json!({ "email": email, "password": password }));
    let response = match response {
        Ok(response) => response,
        Err(ureq::Error::Status(code, response)) => {
            return Err(read_error(code, &response.into_string().unwrap_or_default()));
        }
        Err(_) => return Err(network_error()),
    };
    let token = response.header("set-auth-token").unwrap_or_default().to_string();
    let body: Value = response.into_json().unwrap_or(Value::Null);
    if body.get("secondFactorRequired").and_then(Value::as_bool) == Some(true) {
        return Err(AppError::new(
            "This account uses two-step verification, which the desktop app does not support yet. Sign in on the web for now.",
        ));
    }
    if token.is_empty() {
        return Err(AppError::new("Sign-in failed. Check the company, email and password."));
    }
    Ok(Session { company: company.to_string(), token })
}

/// A short-lived Convex JWT for this session (`@convex-dev/better-auth`).
pub fn convex_token(session: &Session) -> Result<String> {
    let url = format!("{}/api/auth/convex/token", site_url());
    let response = ureq::get(&url)
        .set("accept", "application/json")
        .set("x-itam-company", &session.company)
        .set("authorization", &format!("Bearer {}", session.token))
        .call();
    let body = read_json(response)?;
    body.get("token")
        .and_then(Value::as_str)
        .filter(|token| !token.is_empty())
        .map(str::to_owned)
        .ok_or_else(unauthorized)
}

/// Best effort: the server revokes the session; the local copy is cleared either way.
pub fn sign_out(session: &Session) {
    let url = format!("{}/api/auth/sign-out", site_url());
    let _ = ureq::post(&url)
        .set("accept", "application/json")
        .set("x-itam-company", &session.company)
        .set("authorization", &format!("Bearer {}", session.token))
        .send_json(json!({}));
}

/// Runs a Convex query. Returns the JSON value on success.
fn convex_query(jwt: &str, path: &str, args: Value) -> Result<Value> {
    let url = format!("{}/api/query", convex_url());
    let response = ureq::post(&url)
        .set("authorization", &format!("Bearer {jwt}"))
        .send_json(json!({ "path": path, "args": args, "format": "json" }));
    let (status, text) = match response {
        Ok(response) => (response.status(), response.into_string().unwrap_or_default()),
        Err(ureq::Error::Status(code, response)) => (code, response.into_string().unwrap_or_default()),
        Err(_) => return Err(network_error()),
    };
    if status == 401 || status == 403 {
        return Err(unauthorized());
    }
    let body: Value = serde_json::from_str(&text)
        .map_err(|_| AppError::new(format!("Convex request failed ({status}).")))?;
    if body.get("status").and_then(Value::as_str) == Some("success") {
        return Ok(body.get("value").cloned().unwrap_or(Value::Null));
    }
    let code = body.pointer("/errorData/code").and_then(Value::as_str);
    if code == Some("UNAUTHENTICATED") {
        return Err(unauthorized());
    }
    let message = body
        .pointer("/errorData/message")
        .and_then(Value::as_str)
        .or_else(|| body.get("errorMessage").and_then(Value::as_str))
        .unwrap_or("Request failed.");
    Err(AppError::new(message))
}

/// Runs a query and decodes it. If the Convex JWT has expired, it fetches a new
/// one from the session and retries once. Returns the (possibly new) JWT too.
pub fn query_authed<T: DeserializeOwned>(
    session: &Session,
    jwt: &str,
    path: &str,
    args: Value,
) -> Result<(T, String)> {
    let (value, jwt) = match convex_query(jwt, path, args.clone()) {
        Err(error) if error.is_unauthorized() => {
            let fresh = convex_token(session)?;
            (convex_query(&fresh, path, args)?, fresh)
        }
        other => (other?, jwt.to_string()),
    };
    let decoded = serde_json::from_value(value)
        .map_err(|error| AppError::new(format!("Unexpected response from {path}: {error}")))?;
    Ok((decoded, jwt))
}

fn read_json(response: std::result::Result<ureq::Response, ureq::Error>) -> Result<Value> {
    match response {
        Ok(response) => response
            .into_json::<Value>()
            .map_err(|_| AppError::new("Unexpected response from Nidus.")),
        Err(ureq::Error::Status(code, response)) => {
            Err(read_error(code, &response.into_string().unwrap_or_default()))
        }
        Err(_) => Err(network_error()),
    }
}

/// Better Auth and Nidus routes answer errors as `{ message, code }`.
fn read_error(status: u16, text: &str) -> AppError {
    if status == 401 {
        return unauthorized();
    }
    let message = serde_json::from_str::<Value>(text)
        .ok()
        .and_then(|value| value.get("message").and_then(Value::as_str).map(str::to_owned))
        .unwrap_or_else(|| format!("Something went wrong ({status})."));
    AppError { message, status: Some(status) }
}
