//! Account security: the second sign-in step, self-service password change,
//! two-step sign-in (TOTP + recovery codes), sessions, sign-in history and
//! app passwords (`/api/v1/account/*`), plus the shared helpers the admin
//! console uses (policy, audit, credential lockdown). See CONTRACT.md.
//!
//! Where two-step sign-in is enforced:
//! - Web sign-in (`/api/v1/auth/login`): a correct password for an enrolled
//!   account opens a challenge, not a session; the session is created only by
//!   `/api/v1/auth/login/verify` with a fresh code or an unused recovery code.
//! - The JMAP proxy refuses Basic credentials of an enrolled account unless
//!   they are an app password (`app_` prefix), so the password alone cannot
//!   be replayed through the gateway.
//! - Direct IMAP/SMTP/JMAP to Stalwart: with `FLLARE_GATEWAY_EGRESS` set, the
//!   account's Stalwart password is restricted to the gateway's addresses
//!   (`allowedIps`), so other clients need an app password.

use std::net::SocketAddr;

use axum::{
    body::Bytes,
    extract::{ConnectInfo, FromRequestParts, Path, State},
    http::{header, request::Parts, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use secrecy::{ExposeSecret, SecretString};
use serde::Deserialize;
use serde_json::{json, Value};
use zeroize::Zeroizing;

use crate::{
    admin::{self, domain_of},
    audit,
    auth::{self, require_session},
    crypto, db,
    error::ApiError,
    session::{self, Credentials, Origin},
    AppState,
};

/// Internal header carrying the connecting socket's IP (set by
/// `peer_layer`, any client-sent value is stripped first).
pub const PEER_HEADER: &str = "x-fllare-peer";
/// TEST-NET-1 (RFC 5737): never routed, so a password restricted to it works nowhere.
pub const BLACKHOLE_IP: &str = "192.0.2.1";
pub const DEFAULT_MIN_PASSWORD: usize = 10;
pub const MAX_PASSWORD: usize = 256;
pub const MAX_APP_PASSWORDS: usize = 20;

pub const KEY_TWO_FACTOR: &str = "security.two_factor";
pub const KEY_MIN_PASSWORD: &str = "security.min_password_length";

/// Copy the socket address into `x-fllare-peer` so plain handlers can log it.
pub async fn peer_layer(mut req: axum::extract::Request, next: axum::middleware::Next) -> Response {
    req.headers_mut().remove(PEER_HEADER);
    let ip = req.extensions().get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip().to_string());
    if let Some(v) = ip.and_then(|ip| HeaderValue::from_str(&ip).ok()) {
        req.headers_mut().insert(PEER_HEADER, v);
    }
    next.run(req).await
}

pub fn peer(headers: &HeaderMap) -> String {
    headers.get(PEER_HEADER).and_then(|v| v.to_str().ok()).unwrap_or("").to_string()
}

pub fn origin(headers: &HeaderMap) -> Origin {
    let agent = headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("").chars().take(300).collect();
    Origin { ip: peer(headers), agent }
}

/// Extractor for the peer IP (same source as `peer`).
pub struct Peer(pub String);

impl<S: Send + Sync> FromRequestParts<S> for Peer {
    type Rejection = std::convert::Infallible;
    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Self::Rejection> {
        Ok(Peer(peer(&parts.headers)))
    }
}

/// Append to both audit trails: the JSON-lines file and the SQLite table.
pub fn record(state: &AppState, actor: &str, action: &str, target: &str, result: &str, ip: &str) {
    // A person's own actions belong to their workspace.
    let ws = crate::workspaces::for_email(state, actor).ok().flatten().map(|w| w.id);
    record_in(state, ws.as_deref(), actor, action, target, result, ip)
}

/// Append an audit event that belongs to workspace `ws` (None: no workspace).
pub fn record_in(state: &AppState, ws: Option<&str>, actor: &str, action: &str, target: &str, result: &str, ip: &str) {
    audit::record(&state.config.audit_log, actor, action, target, result);
    if let Err(e) = state.db.add_audit_in(db::now(), ws, actor, action, target, result, ip) {
        tracing::error!(error = %e.message, action, "cannot write audit event");
    }
}

fn outcome(r: Result<(), &ApiError>) -> &'static str {
    match r {
        Ok(()) => "ok",
        Err(e) => e.code,
    }
}

/* ---------------- policy ---------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TwoFactorPolicy {
    Off,
    Admins,
    Everyone,
}

impl TwoFactorPolicy {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Admins => "admins",
            Self::Everyone => "everyone",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "off" => Some(Self::Off),
            "admins" => Some(Self::Admins),
            "everyone" => Some(Self::Everyone),
            _ => None,
        }
    }
}

pub fn two_factor_policy(state: &AppState, domain: &str) -> Result<TwoFactorPolicy, ApiError> {
    Ok(state.db.org_setting(domain, KEY_TWO_FACTOR)?.as_deref().and_then(TwoFactorPolicy::parse).unwrap_or(TwoFactorPolicy::Off))
}

pub fn min_password(state: &AppState, domain: &str) -> Result<usize, ApiError> {
    Ok(state
        .db
        .org_setting(domain, KEY_MIN_PASSWORD)?
        .and_then(|v| v.parse().ok())
        .unwrap_or(DEFAULT_MIN_PASSWORD))
}

/// An owner or admin of the workspace the address belongs to.
pub fn is_org_admin(state: &AppState, email: &str) -> bool {
    !domain_of(email).is_empty() && crate::workspaces::is_admin(state, email)
}

/// Must `email` use two-step sign-in under its organisation's policy?
pub fn two_factor_required(state: &AppState, email: &str) -> Result<bool, ApiError> {
    Ok(match two_factor_policy(state, domain_of(email))? {
        TwoFactorPolicy::Off => false,
        TwoFactorPolicy::Admins => is_org_admin(state, email),
        TwoFactorPolicy::Everyone => true,
    })
}

pub fn two_factor_on(state: &AppState, email: &str) -> Result<bool, ApiError> {
    Ok(state.db.mfa(email)?.is_some_and(|m| m.enabled))
}

fn keys(state: &AppState) -> Result<&crypto::Keys, ApiError> {
    state.keys.as_deref().ok_or_else(|| {
        ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "secret_key_missing",
            "two-step sign-in needs FLLARE_SECRET_KEY on the server",
        )
    })
}

fn unprocessable(code: &'static str, msg: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, msg)
}

fn invalid_code() -> ApiError {
    ApiError::new(StatusCode::UNAUTHORIZED, "invalid_code", "that code is not valid")
}

/// How a second factor was proven.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Factor {
    Totp,
    Recovery,
}

/// Check a TOTP code (replay-protected: each time step works once) or, when
/// allowed, an unused recovery code (single use).
pub fn check_second_factor(state: &AppState, email: &str, code: &str, allow_recovery: bool) -> Result<Factor, ApiError> {
    let k = keys(state)?;
    let m = state.db.mfa(email)?.filter(|m| m.enabled).ok_or_else(invalid_code)?;
    let secret = k.open(email, &m.secret).ok_or_else(|| {
        tracing::error!(%email, "cannot open a two-step secret (FLLARE_SECRET_KEY changed?)");
        ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "secret_unreadable", "two-step sign-in is unavailable for this account")
    })?;
    let now = db::now();
    if let Some(step) = crypto::verify_totp(&secret, code, now) {
        if state.db.mfa_accept_step(email, step, false, now)? {
            return Ok(Factor::Totp);
        }
        return Err(ApiError::new(StatusCode::UNAUTHORIZED, "code_used", "that code was already used; wait for the next one"));
    }
    if allow_recovery && crypto::normalise_recovery(code).len() == 8 {
        let h = k.recovery_hash(email, code);
        let hit = state.db.recovery_hashes(email)?.into_iter().find(|s| crypto::digest_eq(s, &h));
        if let Some(stored) = hit {
            if state.db.use_recovery_code(email, &stored, now)? {
                return Ok(Factor::Recovery);
            }
        }
    }
    Err(invalid_code())
}

/// New recovery codes for `email` (replacing the old ones); returns the clear codes once.
pub fn issue_recovery_codes(state: &AppState, email: &str) -> Result<Vec<String>, ApiError> {
    let k = keys(state)?;
    let codes = crypto::new_recovery_codes();
    let hashes: Vec<String> = codes.iter().map(|c| k.recovery_hash(email, c)).collect();
    state.db.set_recovery_codes(email, &hashes)?;
    Ok(codes)
}

/// Bring the account's Stalwart credentials in line with its state:
/// suspended → password and app passwords work nowhere; SSO only (not a
/// break-glass owner) or two-step sign-in on
/// (with `FLLARE_GATEWAY_EGRESS`) → password works only from the gateway;
/// otherwise unrestricted.
pub async fn sync_credentials(state: &AppState, email: &str) -> Result<(), ApiError> {
    let sw = admin::stalwart(state);
    let Some(acct) = sw.list_managed().await?.into_iter().find(|a| a.email == email) else {
        return Ok(());
    };
    let suspended = state.db.suspended(email)?;
    let sso_only = crate::sso::password_rule(state, email)? == crate::sso::PasswordRule::Blocked;
    // A workspace whose domain is not proven yet sends only through the gateway (which keeps mail inside it).
    let pending = crate::workspaces::for_email(state, email)?.is_some_and(|w| w.domain_pending());
    let ips: Vec<String> = if suspended {
        vec![BLACKHOLE_IP.to_string()]
    } else if (sso_only || pending || two_factor_on(state, email)?) && !state.config.gateway_egress.is_empty() {
        // Two-step sign-in, or SSO only: the password works only from the
        // gateway. (Not nowhere: Stalwart 1.2.1 applies these addresses to the
        // master-user login too, which SSO sessions depend on. The gateway
        // itself refuses password sign-in for SSO-only people.)
        state.config.gateway_egress.clone()
    } else {
        Vec::new()
    };
    sw.set_password_ips(&acct.id, &ips).await?;
    let app_ips: Vec<String> = if suspended { vec![BLACKHOLE_IP.to_string()] } else { Vec::new() };
    sw.set_app_password_ips(email, &app_ips).await
}

/* ---------------- second sign-in step ---------------- */

#[derive(Deserialize)]
struct VerifyBody {
    challenge: String,
    code: String,
}

/// `POST /api/v1/auth/login/verify {challenge, code}`: finish a sign-in that
/// needs a second step. Exempt from the CSRF header (no session yet).
pub async fn login_verify(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let o = origin(&headers);
    let ip: std::net::IpAddr = o.ip.parse().unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED));
    if let Err(retry) = state.limiter.check(ip) {
        return Ok(crate::proxy::locked_out(retry));
    }
    let VerifyBody { challenge, code } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"challenge\",\"code\"}"))?;
    let ch = state
        .challenges
        .get(&challenge)
        .ok_or_else(|| ApiError::new(StatusCode::UNAUTHORIZED, "challenge_expired", "sign in again"))?;
    let email = ch.creds.email.trim().to_ascii_lowercase();
    let mut recovery_codes = None;
    let result: Result<Factor, ApiError> = match &ch.kind {
        session::ChallengeKind::Verify => check_second_factor(&state, &email, &code, true),
        session::ChallengeKind::Setup { sealed } => {
            let k = keys(&state)?;
            let secret = k.open(&email, sealed).ok_or_else(invalid_code)?;
            let now = db::now();
            match crypto::verify_totp(&secret, &code, now) {
                Some(step) => {
                    state.db.mfa_begin(&email, sealed, now)?;
                    if !state.db.mfa_accept_step(&email, step, true, now)? {
                        Err(invalid_code())
                    } else {
                        recovery_codes = Some(issue_recovery_codes(&state, &email)?);
                        record(&state, &email, "account.2fa_enable", &email, "ok", &o.ip);
                        Ok(Factor::Totp)
                    }
                }
                None => Err(invalid_code()),
            }
        }
    };
    match result {
        Err(e) => {
            state.limiter.record_failure(ip);
            let left = state.challenges.fail(&challenge);
            state.db.add_signin(db::now(), &email, &o.ip, &o.agent, e.code)?;
            Ok((e.status, Json(json!({"error": {"code": e.code, "message": e.message, "attemptsLeft": left}})))
                .into_response())
        }
        Ok(factor) => {
            state.challenges.remove(&challenge);
            state.limiter.record_success(ip);
            if matches!(ch.kind, session::ChallengeKind::Setup { .. }) {
                if let Err(e) = sync_credentials(&state, &email).await {
                    tracing::warn!(error = %e.message, "could not restrict the password after enrolment");
                }
            }
            if factor == Factor::Recovery {
                record(&state, &email, "account.recovery_code_used", &email, "ok", &o.ip);
            }
            if ch.creds.is_federated() {
                record(&state, &email, "auth.sso_login", &format!("{email} via {}", ch.creds.provider().unwrap_or("sso")), "ok", &o.ip);
            } else if crate::sso::password_rule(&state, &email)? == crate::sso::PasswordRule::BreakGlass {
                record(&state, &email, "auth.break_glass_login", &email, "ok", &o.ip);
            }
            let jmap = auth::jmap_session(&state, &ch.creds).await?;
            let id = state.sessions.create_from(ch.creds.clone(), o.clone());
            state.db.add_signin(db::now(), &email, &o.ip, &o.agent, "ok")?;
            let mut out = json!({"session": jmap, "factor": if factor == Factor::Totp { "totp" } else { "recovery" }});
            if let Some(c) = recovery_codes {
                out["recoveryCodes"] = json!(c);
            }
            if factor == Factor::Recovery {
                out["recoveryCodesLeft"] = json!(state.db.recovery_hashes(&email)?.len());
            }
            let mut resp = admin::no_store(StatusCode::OK, out);
            if let Ok(v) = HeaderValue::from_str(&session::session_cookie(&id, state.config.cookie_secure)) {
                resp.headers_mut().append(header::SET_COOKIE, v);
            }
            Ok(resp)
        }
    }
}

/* ---------------- account endpoints ---------------- */

struct Me {
    creds: Credentials,
    email: String,
    session_id: String,
    ip: String,
}

fn me(state: &AppState, method: &Method, headers: &HeaderMap) -> Result<Me, ApiError> {
    let creds = require_session(state, method, headers)?;
    let session_id = session::cookie_from_headers(headers).unwrap_or_default().to_string();
    let email = creds.email.trim().to_ascii_lowercase();
    Ok(Me { creds, email, session_id, ip: peer(headers) })
}

/// Re-check the account password with Stalwart. Wrong passwords count
/// toward the sign-in lockout.
async fn check_password(state: &AppState, email: &str, password: &SecretString, ip: &str) -> Result<(), ApiError> {
    let addr: std::net::IpAddr = ip.parse().unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED));
    if state.limiter.check(addr).is_err() {
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "too_many_attempts", "too many attempts; try again later"));
    }
    let creds = Credentials::new(email.to_string(), password.clone());
    match auth::password_ok(state, &creds).await? {
        true => Ok(()),
        false => {
            state.limiter.record_failure(addr);
            Err(ApiError::new(StatusCode::FORBIDDEN, "wrong_password", "your current password is not correct"))
        }
    }
}

/// `GET /api/v1/account/security`
pub async fn overview(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let me = me(&state, &method, &headers)?;
    let m = state.db.mfa(&me.email)?.filter(|m| m.enabled);
    let left = if m.is_some() { state.db.recovery_hashes(&me.email)?.len() } else { 0 };
    let domain = domain_of(&me.email);
    Ok(Json(json!({
        "email": me.email,
        "twoFactor": {
            "enabled": m.is_some(),
            "enabledAt": m.as_ref().and_then(|m| m.enabled_at).map(|t| audit::format_utc(t.max(0) as u64)),
            "recoveryCodesLeft": left,
            "required": two_factor_required(&state, &me.email)?,
            "available": state.keys.is_some(),
            "protectsMailApps": !state.config.gateway_egress.is_empty(),
        },
        "minPasswordLength": min_password(&state, domain)?,
        "signIn": crate::sso::session_facts(&state, &me.creds)?,
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PasswordBody {
    current: SecretString,
    next: SecretString,
}

/// `POST /api/v1/account/password {current, next}`: change your own password.
/// Other sessions are signed out; this one continues with the new password.
pub async fn change_password(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<StatusCode, ApiError> {
    let me = me(&state, &method, &headers)?;
    let PasswordBody { current, next } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"current\",\"next\"}"))?;
    let result = async {
        if me.creds.is_federated() {
            return Err(ApiError::new(
                StatusCode::FORBIDDEN,
                "sso_session",
                "you signed in with single sign-on; your password is managed by your workspace (mail apps use app passwords)",
            ));
        }
        check_password(&state, &me.email, &current, &me.ip).await?;
        let min = min_password(&state, domain_of(&me.email))?;
        let n = next.expose_secret();
        if n.chars().count() < min {
            return Err(unprocessable("password_too_short", format!("use at least {min} characters")));
        }
        if n.chars().count() > MAX_PASSWORD {
            return Err(unprocessable("password_too_long", "use at most 256 characters"));
        }
        if n == current.expose_secret() {
            return Err(unprocessable("password_unchanged", "choose a password you have not just used"));
        }
        if n.starts_with("app_") {
            return Err(unprocessable("password_reserved", "passwords cannot start with app_"));
        }
        let sw = admin::stalwart(&state);
        let acct = sw.list_managed().await?.into_iter().find(|a| a.email == me.email).ok_or_else(admin::not_found)?;
        sw.set_password(&acct.id, n).await?;
        state.sessions.replace_credentials(&me.session_id, Credentials::new(me.creds.email.clone(), next.clone()));
        state.sessions.remove_others(&me.email, &me.session_id);
        Ok(())
    }
    .await;
    record(&state, &me.email, "account.password_change", &me.email, outcome(result.as_ref().copied()), &me.ip);
    result.map(|()| StatusCode::NO_CONTENT)
}

/// `POST /api/v1/account/2fa/setup`: a new secret to scan (not active until confirmed).
pub async fn twofa_setup(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Response, ApiError> {
    let me = me(&state, &method, &headers)?;
    let k = keys(&state)?;
    if two_factor_on(&state, &me.email)? {
        return Err(ApiError::new(StatusCode::CONFLICT, "already_enabled", "two-step sign-in is already on"));
    }
    let secret = crypto::new_secret();
    state.db.mfa_begin(&me.email, &k.seal(&me.email, &secret), db::now())?;
    Ok(admin::no_store(
        StatusCode::OK,
        json!({"secret": crypto::base32(&secret), "otpauth": crypto::otpauth_uri(&me.email, &secret)}),
    ))
}

#[derive(Deserialize)]
struct CodeBody {
    code: String,
}

/// `POST /api/v1/account/2fa/enable {code}`: confirm the pending secret.
/// Returns the recovery codes, shown once.
pub async fn twofa_enable(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let me = me(&state, &method, &headers)?;
    let CodeBody { code } = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"code\"}"))?;
    let result = async {
        let k = keys(&state)?;
        let m = state.db.mfa(&me.email)?.ok_or_else(|| unprocessable("no_pending_setup", "start the setup again"))?;
        if m.enabled {
            return Err(ApiError::new(StatusCode::CONFLICT, "already_enabled", "two-step sign-in is already on"));
        }
        let secret = k.open(&me.email, &m.secret).ok_or_else(|| unprocessable("no_pending_setup", "start the setup again"))?;
        let now = db::now();
        let step = crypto::verify_totp(&secret, &code, now).ok_or_else(invalid_code)?;
        if !state.db.mfa_accept_step(&me.email, step, true, now)? {
            return Err(invalid_code());
        }
        let codes = issue_recovery_codes(&state, &me.email)?;
        if let Err(e) = sync_credentials(&state, &me.email).await {
            tracing::warn!(error = %e.message, "could not restrict the password after enrolment");
        }
        Ok(codes)
    }
    .await;
    if let Err(e) = &result {
        if e.code == "invalid_code" {
            count_failure(&state, &me.ip);
        }
    }
    record(&state, &me.email, "account.2fa_enable", &me.email, outcome(result.as_ref().map(|_| ())), &me.ip);
    Ok(admin::no_store(StatusCode::OK, json!({"recoveryCodes": result?})))
}

fn count_failure(state: &AppState, ip: &str) {
    let addr: std::net::IpAddr = ip.parse().unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED));
    state.limiter.record_failure(addr);
}

#[derive(Deserialize)]
struct DisableBody {
    /// Not needed in an SSO session that was confirmed in the last 10 minutes.
    #[serde(default)]
    password: Option<SecretString>,
    code: String,
}

/// Prove it is still the person before a sensitive change: the password in a
/// password session; a recent identity-provider confirmation in an SSO session.
async fn confirm_identity(state: &AppState, me: &Me, password: Option<&SecretString>) -> Result<(), ApiError> {
    if me.creds.is_federated() {
        return crate::sso::recently_confirmed(&me.creds);
    }
    let pw = password.ok_or_else(|| ApiError::new(StatusCode::FORBIDDEN, "wrong_password", "enter your current password"))?;
    check_password(state, &me.email, pw, &me.ip).await
}

/// `POST /api/v1/account/2fa/disable {password, code}`.
pub async fn twofa_disable(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<StatusCode, ApiError> {
    let me = me(&state, &method, &headers)?;
    let DisableBody { password, code } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"password\",\"code\"}"))?;
    let result = async {
        if two_factor_required(&state, &me.email)? {
            return Err(ApiError::new(StatusCode::FORBIDDEN, "required_by_policy", "your organisation requires two-step sign-in"));
        }
        confirm_identity(&state, &me, password.as_ref()).await?;
        check_second_factor(&state, &me.email, &code, true).inspect_err(|e| {
            if e.code == "invalid_code" {
                count_failure(&state, &me.ip);
            }
        })?;
        state.db.mfa_clear(&me.email)?;
        if let Err(e) = sync_credentials(&state, &me.email).await {
            tracing::warn!(error = %e.message, "could not lift the password restriction");
        }
        Ok(())
    }
    .await;
    record(&state, &me.email, "account.2fa_disable", &me.email, outcome(result.as_ref().copied()), &me.ip);
    result.map(|()| StatusCode::NO_CONTENT)
}

/// `POST /api/v1/account/2fa/cancel`: throw away a setup that was started but not confirmed.
/// Idempotent (204 either way); 409 if two-step sign-in is already on (turn it off instead).
pub async fn twofa_cancel(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<StatusCode, ApiError> {
    let me = me(&state, &method, &headers)?;
    if two_factor_on(&state, &me.email)? {
        return Err(ApiError::new(StatusCode::CONFLICT, "already_enabled", "two-step sign-in is already on; turn it off instead"));
    }
    if state.db.mfa_cancel_pending(&me.email)? {
        record(&state, &me.email, "account.2fa_setup_cancel", &me.email, "ok", &me.ip);
    }
    Ok(StatusCode::NO_CONTENT)
}

/// `POST /api/v1/account/2fa/recovery-codes {code}`: replace the recovery codes.
pub async fn twofa_recovery(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let me = me(&state, &method, &headers)?;
    let CodeBody { code } = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"code\"}"))?;
    let result = check_second_factor(&state, &me.email, &code, false)
        .inspect_err(|e| {
            if e.code == "invalid_code" {
                count_failure(&state, &me.ip);
            }
        })
        .and_then(|_| issue_recovery_codes(&state, &me.email));
    record(&state, &me.email, "account.recovery_codes", &me.email, outcome(result.as_ref().map(|_| ())), &me.ip);
    Ok(admin::no_store(StatusCode::OK, json!({"recoveryCodes": result?})))
}

pub fn session_json(s: &session::SessionInfo, current: Option<&str>) -> Value {
    json!({
        "id": s.handle,
        "email": s.email,
        "ip": s.ip,
        "agent": s.agent,
        "createdAt": audit::format_utc(s.created_at.max(0) as u64),
        "lastSeen": audit::format_utc(s.last_seen.max(0) as u64),
        "current": current == Some(s.handle.as_str()),
    })
}

/// `GET /api/v1/account/sessions`
pub async fn sessions(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let me = me(&state, &method, &headers)?;
    let current = state.sessions.handle_of(&me.session_id);
    let list = state.sessions.list(|e| e == me.email);
    Ok(Json(Value::Array(list.iter().map(|s| session_json(s, current.as_deref())).collect())))
}

/// `DELETE /api/v1/account/sessions/{id}`: sign out one of your sessions.
pub async fn revoke_session(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(handle): Path<String>) -> Result<StatusCode, ApiError> {
    let me = me(&state, &method, &headers)?;
    let gone = state.sessions.remove_handle(&handle, |e| e == me.email);
    record(&state, &me.email, "account.session_revoke", &me.email, if gone.is_some() { "ok" } else { "not_found" }, &me.ip);
    gone.map(|_| StatusCode::NO_CONTENT).ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such session"))
}

/// `POST /api/v1/account/sessions/revoke-others`
pub async fn revoke_others(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let me = me(&state, &method, &headers)?;
    let n = state.sessions.remove_others(&me.email, &me.session_id);
    record(&state, &me.email, "account.sessions_revoke_others", &me.email, "ok", &me.ip);
    Ok(Json(json!({"count": n})))
}

pub fn signin_json(s: &db::SignIn) -> Value {
    json!({"at": audit::format_utc(s.ts.max(0) as u64), "email": s.email, "ip": s.ip, "agent": s.agent, "result": s.result})
}

/// `GET /api/v1/account/signins`: your web sign-ins in the last 30 days.
pub async fn signins(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let me = me(&state, &method, &headers)?;
    let list = state.db.signins(&me.email, domain_of(&me.email), db::now() - 30 * 86_400, 100)?;
    Ok(Json(Value::Array(list.iter().map(signin_json).collect())))
}

/* ---------------- app passwords ---------------- */

fn app_json(v: &Value) -> Value {
    json!({
        "id": v.get("id"),
        "name": v.get("description"),
        "createdAt": v.get("createdAt"),
        "expiresAt": v.get("expiresAt"),
    })
}

/// `GET /api/v1/account/app-passwords`
pub async fn app_passwords(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let me = me(&state, &method, &headers)?;
    let list = admin::stalwart(&state).app_passwords(&me.email).await?;
    Ok(Json(Value::Array(list.iter().map(app_json).collect())))
}

#[derive(Deserialize)]
struct NewAppPassword {
    name: String,
    /// Not needed in an SSO session that was confirmed in the last 10 minutes.
    #[serde(default)]
    password: Option<SecretString>,
}

/// `POST /api/v1/account/app-passwords {name, password}` → 201 `{id, name, secret}`.
pub async fn create_app_password(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let me = me(&state, &method, &headers)?;
    let NewAppPassword { name, password } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"name\",\"password\"}"))?;
    let name = name.trim().to_string();
    let result = async {
        if name.is_empty() || name.chars().count() > 64 {
            return Err(unprocessable("invalid_name", "name it in 1-64 characters, such as the app it is for"));
        }
        if crate::workspaces::for_email(&state, &me.email)?.is_some_and(|w| w.domain_pending()) {
            // Mail apps reach Stalwart directly, past the gateway's pending-domain rules.
            return Err(crate::workspaces::domain_unproven("you can connect mail apps"));
        }
        confirm_identity(&state, &me, password.as_ref()).await?;
        let sw = admin::stalwart(&state);
        if sw.app_passwords(&me.email).await?.len() >= MAX_APP_PASSWORDS {
            return Err(unprocessable("too_many", "delete an app password you no longer use first"));
        }
        let (id, secret): (String, Zeroizing<String>) = sw.create_app_password(&me.email, &name).await?;
        Ok((id, secret))
    }
    .await;
    record(&state, &me.email, "account.app_password_create", &format!("{} ({name})", me.email), outcome(result.as_ref().map(|_| ())), &me.ip);
    let (id, secret) = result?;
    Ok(admin::no_store(StatusCode::CREATED, json!({"id": id, "name": name, "secret": secret.as_str()})))
}

/// `DELETE /api/v1/account/app-passwords/{id}`
pub async fn delete_app_password(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<StatusCode, ApiError> {
    let me = me(&state, &method, &headers)?;
    if !crate::mailjobs::valid_id(&id) {
        return Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such app password"));
    }
    let gone = admin::stalwart(&state).delete_app_password(&me.email, &id).await?;
    record(&state, &me.email, "account.app_password_delete", &me.email, if gone { "ok" } else { "not_found" }, &me.ip);
    if gone {
        Ok(StatusCode::NO_CONTENT)
    } else {
        Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such app password"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn policy_round_trip() {
        for p in [TwoFactorPolicy::Off, TwoFactorPolicy::Admins, TwoFactorPolicy::Everyone] {
            assert_eq!(TwoFactorPolicy::parse(p.as_str()), Some(p));
        }
        assert_eq!(TwoFactorPolicy::parse("sometimes"), None);
    }
}
