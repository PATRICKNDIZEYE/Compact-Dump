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

use crate::{
    error::ApiError,
    proxy::{client_ip, locked_out},
    session::{self, Credentials},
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
    Ok(creds)
}

/// Result of asking Stalwart for the JMAP session with some credentials.
enum Upstream {
    Ok(Bytes),
    Unauthorized,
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
pub async fn login(State(state): State<AppState>, req: Request) -> Result<Response<Body>, ApiError> {
    let ip = client_ip(&req);
    if let Err(retry_after) = state.limiter.check(ip) {
        return Ok(locked_out(retry_after));
    }
    let body = axum::body::to_bytes(req.into_body(), crate::middleware::API_LIMIT)
        .await
        .map_err(|_| ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large", "body too large"))?;
    let LoginBody { email, password } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"email\",\"password\"}"))?;
    let email = email.trim().to_string();
    if email.is_empty() {
        return Err(invalid_credentials());
    }
    let creds = Credentials::new(email, password);

    match fetch_jmap_session(&state, &creds).await? {
        Upstream::Ok(json) => {
            state.limiter.record_success(ip);
            let id = state.sessions.create(creds);
            let mut resp = json_response(json);
            set_cookie(&mut resp, session::session_cookie(&id, state.config.cookie_secure));
            Ok(resp)
        }
        Upstream::Unauthorized => {
            if state.limiter.record_failure(ip).is_some() {
                tracing::warn!(%ip, "too many failed sign-in attempts; locking out");
            }
            Err(invalid_credentials())
        }
    }
}

/// `GET /api/v1/auth/session`: the JMAP session, fetched fresh.
pub async fn current(State(state): State<AppState>, req: Request) -> Result<Response<Body>, ApiError> {
    let Some(id) = session::cookie_from_headers(req.headers()) else {
        return Err(ApiError::unauthorized("not signed in"));
    };
    let creds = state.sessions.get(id).ok_or_else(session_expired)?;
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
