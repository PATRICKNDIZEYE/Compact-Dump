//! `/api/v1/auth/*`: sign in, restore and sign out cookie sessions.

use std::time::Duration;

use axum::{
    body::{Body, Bytes},
    extract::{Request, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use secrecy::SecretString;
use serde::Deserialize;
use serde_json::json;

use crate::{
    error::ApiError,
    crypto, db,
    proxy::{client_ip, locked_out},
    security,
    session::{self, ChallengeKind, Credentials},
    sso,
    AppState,
};

const STALWART_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Deserialize)]
struct LoginBody {
    email: String,
    password: SecretString,
}

fn invalid_credentials() -> ApiError {
    ApiError::new(StatusCode::UNAUTHORIZED, "invalid_credentials", "wrong email or password")
}

pub fn session_expired() -> ApiError {
    ApiError::new(StatusCode::UNAUTHORIZED, "session_expired", "sign in again")
}

pub fn csrf_rejected() -> ApiError {
    ApiError::new(StatusCode::FORBIDDEN, "csrf_header_required", "missing x-fllare-request: 1")
}

/// The cookie session's credentials (401 without one), enforcing the CSRF
/// header on anything but GET and HEAD (403). The email is lower-cased.
pub(crate) fn require_session(
    state: &AppState,
    method: &axum::http::Method,
    headers: &axum::http::HeaderMap,
) -> Result<Credentials, ApiError> {
    let id = session::cookie_from_headers(headers).ok_or_else(|| ApiError::unauthorized("not signed in"))?;
    let creds = state.sessions.get(id).ok_or_else(session_expired)?;
    if !session::csrf_ok(method, headers) {
        return Err(csrf_rejected());
    }
    federated_alive(state, id, &creds)?;
    Ok(creds)
}

/// An SSO session reaches Stalwart with the master login, which ignores the
/// mailbox's own lockdown, so suspension is checked here on every use.
pub(crate) fn federated_alive(state: &AppState, id: &str, creds: &Credentials) -> Result<(), ApiError> {
    let email = creds.email.trim().to_ascii_lowercase();
    if creds.is_federated() && state.db.suspended(&email)? {
        state.sessions.remove(id);
        return Err(ApiError::new(StatusCode::FORBIDDEN, "account_suspended", "this account is suspended"));
    }
    // A workspace the operator suspended: every session of its people ends.
    if let Some(ws) = crate::workspaces::for_email(state, &email)?.filter(|w| w.suspended()) {
        state.sessions.remove(id);
        return Err(crate::admin::workspace_closed(&ws));
    }
    Ok(())
}

/// Result of asking Stalwart for the JMAP session with some credentials.
enum Upstream {
    Ok(Bytes),
    Unauthorized,
}

/// Does Stalwart accept these credentials? (Used to re-check the current
/// password before sensitive changes.)
pub(crate) async fn password_ok(state: &AppState, creds: &Credentials) -> Result<bool, ApiError> {
    Ok(matches!(fetch_jmap_session(state, creds).await?, Upstream::Ok(_)))
}

async fn fetch_jmap_session(state: &AppState, creds: &Credentials) -> Result<Upstream, ApiError> {
    let url = format!("{}/jmap/session", state.config.stalwart_url);
    let resp = state
        .http
        .get(url)
        .header(header::AUTHORIZATION, creds.basic_auth())
        .header(header::ACCEPT, "application/json")
        .timeout(STALWART_TIMEOUT)
        .send()
        .await
        .map_err(|e| {
            tracing::warn!(error = %e.without_url(), "jmap session request failed");
            ApiError::upstream("cannot reach Stalwart")
        })?;
    match resp.status().as_u16() {
        200 => {
            let body = resp.bytes().await.map_err(|_| ApiError::upstream("bad response from Stalwart"))?;
            Ok(Upstream::Ok(body))
        }
        401 => Ok(Upstream::Unauthorized),
        s => {
            tracing::warn!(status = s, "unexpected jmap session status");
            Err(ApiError::upstream("unexpected response from Stalwart"))
        }
    }
}

/// The JMAP session document for a cookie session's credentials.
pub(crate) async fn jmap_session(state: &AppState, creds: &Credentials) -> Result<serde_json::Value, ApiError> {
    match fetch_jmap_session(state, creds).await? {
        Upstream::Ok(body) => serde_json::from_slice(&body).map_err(|_| ApiError::upstream("bad session JSON")),
        Upstream::Unauthorized => Err(session_expired()),
    }
}

fn json_response(body: Bytes) -> Response<Body> {
    let mut resp = Response::new(Body::from(body));
    let h = resp.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    resp
}

fn set_cookie(resp: &mut Response<Body>, cookie: String) {
    if let Ok(v) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().append(header::SET_COOKIE, v);
    }
}

/// `POST /api/v1/auth/login`. Exempt from the CSRF header rule.
///
/// A correct password for an account with two-step sign-in (or one whose
/// organisation requires it) does not create a session: it answers
/// `{"twoFactor": "verify"|"setup", "challenge", …}` and the session comes
/// from `/api/v1/auth/login/verify`. Every outcome is written to the
/// sign-in history.
pub async fn login(State(state): State<AppState>, req: Request) -> Result<Response<Body>, ApiError> {
    let ip = client_ip(&req);
    let origin = security::origin(req.headers());
    if let Err(retry_after) = state.limiter.check(ip) {
        return Ok(locked_out(retry_after));
    }
    let body = axum::body::to_bytes(req.into_body(), crate::middleware::API_LIMIT)
        .await
        .map_err(|_| ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large", "body too large"))?;
    let LoginBody { email, password } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"email\",\"password\"}"))?;
    // An owner may sign in with the contact address they signed up with.
    let email = crate::signup::resolve_sign_in(&state, &email);
    if email.is_empty() {
        return Err(invalid_credentials());
    }
    let lower = email.to_ascii_lowercase();
    let log = |result: &str| {
        if let Err(e) = state.db.add_signin(db::now(), &lower, &origin.ip, &origin.agent, result) {
            tracing::error!(error = %e.message, "cannot record sign-in");
        }
    };
    if state.db.suspended(&lower)? {
        log("suspended");
        return Err(ApiError::new(StatusCode::FORBIDDEN, "account_suspended", "this account is suspended; contact your workspace admin"));
    }
    if let Some(ws) = crate::workspaces::for_email(&state, &lower)?.filter(|w| w.suspended()) {
        log("workspace_suspended");
        return Err(crate::admin::workspace_closed(&ws));
    }
    // "SSO only" workspaces: no password sign-in, except the break-glass
    // owners, who always need a second step. Refused before Stalwart sees
    // the password, so this is not a password oracle.
    let rule = sso::password_rule(&state, &lower)?;
    if rule == sso::PasswordRule::Blocked {
        log("sso_required");
        return Err(sso::sso_required());
    }
    let break_glass = rule == sso::PasswordRule::BreakGlass;
    let creds = Credentials::new(email, password);

    match fetch_jmap_session(&state, &creds).await? {
        Upstream::Ok(json) => {
            state.limiter.record_success(ip);
            if security::two_factor_on(&state, &lower)? {
                let challenge = state.challenges.create(creds, ChallengeKind::Verify, origin.clone());
                log("password_ok");
                return Ok(json_response(Bytes::from(serde_json::to_vec(&json!({"twoFactor": "verify", "challenge": challenge})).unwrap_or_default())));
            }
            if break_glass || security::two_factor_required(&state, &lower)? {
                if let Some(k) = state.keys.as_deref() {
                    let secret = crypto::new_secret();
                    let sealed = k.seal(&lower, &secret);
                    let challenge = state.challenges.create(creds, ChallengeKind::Setup { sealed }, origin.clone());
                    log("password_ok");
                    let body = json!({
                        "twoFactor": "setup", "challenge": challenge,
                        "secret": crypto::base32(&secret), "otpauth": crypto::otpauth_uri(&lower, &secret),
                    });
                    return Ok(json_response(Bytes::from(serde_json::to_vec(&body).unwrap_or_default())));
                }
                tracing::error!("two-step sign-in is required but FLLARE_SECRET_KEY is missing; refusing sign-in");
                log("secret_key_missing");
                return Err(ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "secret_key_missing", "two-step sign-in is unavailable"));
            }
            let id = state.sessions.create_from(creds, origin.clone());
            log("ok");
            let mut resp = json_response(json);
            set_cookie(&mut resp, session::session_cookie(&id, state.config.cookie_secure));
            Ok(resp)
        }
        Upstream::Unauthorized => {
            if state.limiter.record_failure(ip).is_some() {
                tracing::warn!(%ip, "too many failed sign-in attempts; locking out");
            }
            log("invalid_credentials");
            Err(invalid_credentials())
        }
    }
}

/// Sign `creds` in without a second step (they were just proven: a new
/// workspace's owner, or someone who just chose their password from an
/// invitation): 200 with the JMAP session and the session cookie.
pub(crate) async fn start_session(state: &AppState, creds: Credentials, origin: session::Origin) -> Result<Response<Body>, ApiError> {
    let email = creds.email.trim().to_ascii_lowercase();
    match fetch_jmap_session(state, &creds).await? {
        Upstream::Ok(json) => {
            let id = state.sessions.create_from(creds, origin.clone());
            if let Err(e) = state.db.add_signin(db::now(), &email, &origin.ip, &origin.agent, "ok") {
                tracing::error!(error = %e.message, "cannot record sign-in");
            }
            let mut resp = json_response(json);
            set_cookie(&mut resp, session::session_cookie(&id, state.config.cookie_secure));
            Ok(resp)
        }
        Upstream::Unauthorized => Err(invalid_credentials()),
    }
}

/// Is the person's workspace suspended by the operator?
pub(crate) fn workspace_blocked(state: &AppState, email: &str) -> Result<bool, ApiError> {
    Ok(crate::workspaces::for_email(state, email)?.is_some_and(|w| w.suspended()))
}

/// `GET /api/v1/auth/session`: the JMAP session, fetched fresh.
pub async fn current(State(state): State<AppState>, req: Request) -> Result<Response<Body>, ApiError> {
    let Some(id) = session::cookie_from_headers(req.headers()) else {
        return Err(ApiError::unauthorized("not signed in"));
    };
    let creds = state.sessions.get(id).ok_or_else(session_expired)?;
    federated_alive(&state, id, &creds)?;
    match fetch_jmap_session(&state, &creds).await? {
        Upstream::Ok(json) => Ok(json_response(json)),
        Upstream::Unauthorized => {
            // The password changed in Stalwart: this session is dead.
            state.sessions.remove(id);
            Err(session_expired())
        }
    }
}

/// `POST /api/v1/auth/logout`: delete the session and clear the cookie.
pub async fn logout(State(state): State<AppState>, req: Request) -> Result<Response<Body>, ApiError> {
    if let Some(id) = session::cookie_from_headers(req.headers()) {
        if !session::csrf_ok(req.method(), req.headers()) {
            return Err(csrf_rejected());
        }
        state.sessions.remove(id);
    }
    let mut resp = StatusCode::NO_CONTENT.into_response();
    set_cookie(&mut resp, session::clear_cookie(state.config.cookie_secure));
    Ok(resp)
}
