//! Operator sign-in: mailbox password + mandatory TOTP, a separate session
//! store and cookie, idle and absolute timeouts, CSRF header on writes.

use std::{collections::HashMap, sync::Mutex};

use axum::{
    body::Bytes,
    extract::State,
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use secrecy::SecretString;
use serde::Deserialize;
use serde_json::{json, Value};

use super::{err, record, staff::{self, Perm, Role}, COOKIE, CSRF_HEADER};
use crate::{db, error::ApiError, session::Credentials, AppState};

#[derive(Debug, Clone)]
pub struct OpSession {
    pub email: String,
    pub ip: String,
    pub created: i64,
    pub last_seen: i64,
}

/// Operator sessions (memory only: a restart signs every operator out).
#[derive(Default)]
pub struct Sessions {
    map: Mutex<HashMap<String, OpSession>>,
}

impl Sessions {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, OpSession>> {
        self.map.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn create(&self, email: &str, ip: &str, now: i64) -> String {
        let id = crate::session::new_id();
        self.lock().insert(id.clone(), OpSession { email: email.to_string(), ip: ip.to_string(), created: now, last_seen: now });
        id
    }
    /// Who a cookie belongs to, without touching the session (for the request log).
    pub fn peek(&self, id: &str) -> Option<String> {
        self.lock().get(id).map(|s| s.email.clone())
    }
    /// The live session for `id`, touched; expired ones are removed.
    pub fn touch(&self, id: &str, now: i64, idle: i64, absolute: i64) -> Option<OpSession> {
        let mut m = self.lock();
        let alive = m.get(id).is_some_and(|s| now - s.last_seen <= idle && now - s.created <= absolute);
        if !alive {
            m.remove(id);
            return None;
        }
        let s = m.get_mut(id)?;
        s.last_seen = now;
        Some(s.clone())
    }
    pub fn remove(&self, id: &str) {
        self.lock().remove(id);
    }
    pub fn remove_email(&self, email: &str) -> usize {
        let mut m = self.lock();
        let before = m.len();
        m.retain(|_, s| s.email != email);
        before - m.len()
    }
    /// Make every session look `secs` older (tests of the idle timeout).
    pub fn backdate_all_for_tests(&self, secs: i64) {
        for s in self.lock().values_mut() {
            s.last_seen -= secs;
            s.created -= secs;
        }
    }
}

/// The operator cookie's value, if any.
pub fn cookie(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|p| p.trim().split_once('='))
        .find(|(n, _)| *n == COOKIE)
        .map(|(_, v)| v)
}

/// The staff member making a request.
pub struct Op {
    pub email: String,
    pub ip: String,
    pub role: Role,
    /// This request's id (the `x-request-id` response header; recorded with every audit entry).
    pub request_id: String,
}

impl Op {
    pub fn can(&self, p: Perm) -> bool {
        self.role.has(p)
    }
    /// An action with no before/after values.
    pub fn record(&self, state: &AppState, action: &str, target: &str, result: &str, detail: &str) {
        super::write_audit(state, &super::Entry { operator: &self.email, role: self.role.as_str(), ip: &self.ip, request_id: &self.request_id, action, target_type: super::target_type(action), target, result, detail, reason: "", before: None, after: None });
    }
    /// A change, with its reason and the values before and after.
    #[allow(clippy::too_many_arguments)]
    pub fn change(&self, state: &AppState, action: &str, target_type: &str, target: &str, result: &str, reason: &str, before: Option<Value>, after: Option<Value>) {
        self.change_detail(state, action, target_type, target, result, "", reason, before, after);
    }
    #[allow(clippy::too_many_arguments)]
    pub fn change_detail(&self, state: &AppState, action: &str, target_type: &str, target: &str, result: &str, detail: &str, reason: &str, before: Option<Value>, after: Option<Value>) {
        // A failed change changed nothing: no "after".
        let after = if result == "ok" { after } else { None };
        super::write_audit(state, &super::Entry { operator: &self.email, role: self.role.as_str(), ip: &self.ip, request_id: &self.request_id, action, target_type, target, result, detail, reason, before, after });
    }
}

/// This request's id, set by the request-log middleware.
pub fn request_id(headers: &HeaderMap) -> String {
    headers.get(super::REQUEST_ID).and_then(|v| v.to_str().ok()).unwrap_or("").to_string()
}

fn unauthorized(code: &'static str, msg: &str) -> ApiError {
    err(StatusCode::UNAUTHORIZED, code, msg)
}

/// A signed-in staff member (401 otherwise), with the CSRF header on writes (403).
/// Someone removed from the staff, or whose two-step sign-in was turned off, is
/// signed out at once; a role change applies to the next request.
pub fn require(state: &AppState, method: &Method, headers: &HeaderMap) -> Result<Op, ApiError> {
    let id = cookie(headers).ok_or_else(|| unauthorized("not_signed_in", "sign in to the Operator API"))?;
    let rt = &state.operator;
    let s = rt.sessions.touch(id, db::now(), rt.settings.idle, rt.settings.absolute).ok_or_else(|| unauthorized("session_expired", "your operator session ended; sign in again"))?;
    let role = staff::role_of(state, &s.email)?;
    let Some(role) = role.filter(|_| crate::security::two_factor_on(state, &s.email).unwrap_or(false)) else {
        rt.sessions.remove(id);
        return Err(unauthorized("session_expired", "your operator access changed; sign in again"));
    };
    if !matches!(*method, Method::GET | Method::HEAD) && headers.get(CSRF_HEADER).and_then(|v| v.to_str().ok()) != Some("1") {
        return Err(err(StatusCode::FORBIDDEN, "csrf_header_required", "missing x-fllare-op: 1"));
    }
    Ok(Op { email: s.email, ip: crate::security::peer(headers), role, request_id: request_id(headers) })
}

/// The session's identity for the API: who, which role, what they may do.
pub fn identity(state: &AppState, email: &str, role: Role) -> Value {
    json!({
        "email": email, "role": role.as_str(), "roleLabel": role.label(), "permissions": staff::perm_names(role),
        "idleTimeout": state.operator.settings.idle, "expiresIn": state.operator.settings.absolute,
    })
}

fn set_cookie(state: &AppState, value: &str, max_age: i64) -> HeaderValue {
    let _ = state;
    HeaderValue::from_str(&format!("{COOKIE}={value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age={max_age}")).unwrap_or(HeaderValue::from_static(""))
}

#[derive(Deserialize)]
struct LoginBody {
    email: String,
    password: SecretString,
    #[serde(default)]
    code: String,
}

/// `POST /op/v1/auth/login {email, password, code}` → `{email, idleTimeout, expiresIn}` + cookie.
pub async fn login(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let ip_s = crate::security::peer(&headers);
    let ip: std::net::IpAddr = ip_s.parse().unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED));
    if let Err(retry) = state.limiter.check(ip) {
        record(&state, "-", &ip_s, "auth.login", "", "locked_out", "");
        return Ok(crate::proxy::locked_out(retry));
    }
    if headers.get(CSRF_HEADER).and_then(|v| v.to_str().ok()) != Some("1") {
        return Err(err(StatusCode::FORBIDDEN, "csrf_header_required", "missing x-fllare-op: 1"));
    }
    let b: LoginBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {email, password, code}"))?;
    let email = b.email.trim().to_ascii_lowercase();
    let fail = |code: &'static str| {
        if state.limiter.record_failure(ip).is_some() {
            tracing::warn!(%ip, "too many failed operator sign-ins; locking out");
        }
        record(&state, &email, &ip_s, "auth.login", &email, code, "");
    };
    let invalid = || unauthorized("invalid_credentials", "wrong email, password or code");
    let role = staff::role_of(&state, &email)?;
    let Some(role) = role else {
        // Same answer as a wrong password: the list of staff is not revealed.
        fail("not_operator");
        return Err(invalid());
    };
    let creds = Credentials::new(email.clone(), b.password);
    if !crate::auth::password_ok(&state, &creds).await? {
        fail("invalid_credentials");
        return Err(invalid());
    }
    if !crate::security::two_factor_on(&state, &email)? {
        record(&state, &email, &ip_s, "auth.login", &email, "two_factor_enrolment_required", "");
        return Err(err(
            StatusCode::FORBIDDEN,
            "two_factor_enrolment_required",
            "operators must use two-step sign-in: turn it on in Compact › Settings › Security, then sign in here",
        ));
    }
    if b.code.trim().is_empty() {
        record(&state, &email, &ip_s, "auth.login", &email, "two_factor_required", "");
        return Err(unauthorized("two_factor_required", "enter the 6-digit code from your authenticator app"));
    }
    if crate::security::check_second_factor(&state, &email, b.code.trim(), false).is_err() {
        fail("invalid_code");
        return Err(invalid());
    }
    state.limiter.record_success(ip);
    let rt = &state.operator;
    let now = db::now();
    let id = rt.sessions.create(&email, &ip_s, now);
    staff::touch_sign_in(&state.db, &email, now);
    let op = Op { email: email.clone(), ip: ip_s.clone(), role, request_id: request_id(&headers) };
    op.record(&state, "auth.login", &email, "ok", "");
    let mut resp = Json(identity(&state, &email, role)).into_response();
    resp.headers_mut().append(header::SET_COOKIE, set_cookie(&state, &id, rt.settings.absolute));
    Ok(resp)
}

/// `POST /op/v1/auth/logout` → 204 and the cookie cleared.
pub async fn logout(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Response, ApiError> {
    if let Ok(op) = require(&state, &method, &headers) {
        op.record(&state, "auth.logout", &op.email, "ok", "");
    }
    if let Some(id) = cookie(&headers) {
        state.operator.sessions.remove(id);
    }
    let mut resp = StatusCode::NO_CONTENT.into_response();
    resp.headers_mut().append(header::SET_COOKIE, set_cookie(&state, "", 0));
    Ok(resp)
}

/// `GET /op/v1/auth/me` → `{email, role, roleLabel, permissions, idleTimeout, expiresIn}`.
pub async fn me(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    Ok(Json(identity(&state, &op.email, op.role)))
}
