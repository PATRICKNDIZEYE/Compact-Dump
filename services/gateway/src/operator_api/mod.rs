//! The Operator API: platform administration for the team running Fllare.
//!
//! A separate JSON API on its own listener (`FLLARE_OPERATOR_BIND`, default
//! `127.0.0.1:4100`, never the public port), used by the Fllare admin
//! application (its own repository). Nothing of it is mounted on the public
//! listener, and nothing of the public listener is mounted here.
//!
//! - **Who:** the mailboxes listed in `FLLARE_OPERATORS`, with their mailbox
//!   password **and** a TOTP code (two-step sign-in is mandatory; operators
//!   enrol in the customer app's Settings first).
//! - **Sessions:** separate from customer sessions: an in-memory store, the
//!   `__Host-fllare_op` cookie (Secure, HttpOnly, SameSite=Strict, Path=/),
//!   30 minutes idle, 12 hours at most. Customer cookies mean nothing here,
//!   and this cookie means nothing on the public listener.
//! - **CSRF:** every write needs `x-fllare-op: 1`; a browser `Origin` other
//!   than `FLLARE_OPERATOR_ORIGIN` is refused; CORS allows only that origin.
//! - **Audit:** every request and every action goes to `platform_audit`
//!   (operator, IP, action, target, result), separate from workspace audits.
//!
//! The full contract is in CONTRACT.md › Operator API and
//! `docs/operator-api.yaml`.

pub mod auth;
pub mod overview;
pub mod settings;
pub mod signups;
pub mod system;
pub mod tenants;

use std::time::Duration;

use axum::{
    extract::State,
    http::{header, HeaderValue, Method, StatusCode},
    middleware::{from_fn, from_fn_with_state, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
    Router,
};
use rusqlite::params;
use serde_json::{json, Value};
use tower_http::{cors::{AllowOrigin, CorsLayer}, limit::RequestBodyLimitLayer};

use crate::{db, error::ApiError, AppState};

pub const PREFIX: &str = "/op/v1";
pub const COOKIE: &str = "__Host-fllare_op";
pub const CSRF_HEADER: &str = "x-fllare-op";

/// Where the Operator API listens and who may call it (from the environment; tests replace it).
#[derive(Debug, Clone)]
pub struct Settings {
    /// `FLLARE_OPERATOR_BIND` (default `127.0.0.1:4100`).
    pub bind: String,
    /// `FLLARE_OPERATOR_ORIGIN`: the admin app's origin (CORS, Origin check).
    /// Default `http://127.0.0.1:5180` in development; required in production.
    pub origin: Option<String>,
    /// Idle timeout in seconds (30 minutes).
    pub idle: i64,
    /// Longest session in seconds (12 hours).
    pub absolute: i64,
    /// `FLLARE_ENGINE_PIN_FILE` (default `deploy/ENGINE_VERSION`).
    pub engine_pin_file: std::path::PathBuf,
    /// `FLLARE_ENGINE_RUNNING_DIGEST`: the digest of the engine image actually
    /// running, written into the gateway's environment by the deployment.
    pub engine_running_digest: Option<String>,
    /// `FLLARE_STATUS_DIR`: where the restore test and the contract suite record
    /// their last result (`restore_test.json`, `contract_suite.json`). Default
    /// `dev/status` in development.
    pub status_dir: Option<std::path::PathBuf>,
}

impl Settings {
    pub fn from_env(production: bool) -> Self {
        let get = |k: &str| std::env::var(k).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        Self {
            bind: get("FLLARE_OPERATOR_BIND").unwrap_or_else(|| "127.0.0.1:4100".into()),
            origin: get("FLLARE_OPERATOR_ORIGIN").map(|o| o.trim_end_matches('/').to_string()).or_else(|| (!production).then(|| "http://127.0.0.1:5180".to_string())),
            idle: 30 * 60,
            absolute: 12 * 3600,
            engine_pin_file: get("FLLARE_ENGINE_PIN_FILE").map(Into::into).unwrap_or_else(|| "deploy/ENGINE_VERSION".into()),
            engine_running_digest: get("FLLARE_ENGINE_RUNNING_DIGEST"),
            status_dir: get("FLLARE_STATUS_DIR").map(Into::into).or_else(|| (!production).then(|| "dev/status".into())),
        }
    }
}

pub struct Runtime {
    pub settings: Settings,
    pub sessions: auth::Sessions,
}

impl Runtime {
    pub fn new(settings: Settings) -> Self {
        Self { settings, sessions: auth::Sessions::default() }
    }
}

/* ---------------- errors and helpers ---------------- */

pub(crate) fn err(status: StatusCode, code: &'static str, msg: impl Into<String>) -> ApiError {
    ApiError::new(status, code, msg)
}

pub(crate) fn not_found(what: &str) -> ApiError {
    err(StatusCode::NOT_FOUND, "not_found", format!("no such {what}"))
}

pub(crate) fn iso(ts: i64) -> String {
    crate::audit::format_utc(ts.max(0) as u64)
}

/// Parse an ISO date (`2026-12-01` or a full timestamp) into Unix seconds.
pub(crate) fn parse_date(s: &str) -> Option<i64> {
    let d = s.get(..10)?;
    let mut it = d.split('-').map(|x| x.parse::<i64>().ok());
    let (y, m, day) = (it.next()??, it.next()??, it.next()??);
    if !(1..=12).contains(&m) || !(1..=31).contains(&day) {
        return None;
    }
    // Days from civil (Howard Hinnant).
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some((era * 146_097 + doe - 719_468) * 86_400)
}

/// One CSV field (RFC 4180), with spreadsheet-formula characters neutralised.
pub(crate) fn csv_field(s: &str) -> String {
    let s = if s.starts_with(['=', '+', '-', '@']) { format!("'{s}") } else { s.to_string() };
    if s.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s
    }
}

pub(crate) fn csv_response(name: &str, header_row: &[&str], rows: Vec<Vec<String>>) -> Response {
    let mut out = header_row.iter().map(|h| csv_field(h)).collect::<Vec<_>>().join(",");
    out.push_str("\r\n");
    for r in rows {
        out.push_str(&r.iter().map(|f| csv_field(f)).collect::<Vec<_>>().join(","));
        out.push_str("\r\n");
    }
    let mut resp = out.into_response();
    let h = resp.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/csv; charset=utf-8"));
    if let Ok(v) = HeaderValue::from_str(&format!("attachment; filename=\"{name}\"")) {
        h.insert(header::CONTENT_DISPOSITION, v);
    }
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    resp
}

/* ---------------- the platform audit trail ---------------- */

/// Append to the platform audit trail (never to a workspace's).
pub fn record(state: &AppState, operator: &str, ip: &str, action: &str, target: &str, result: &str, detail: &str) {
    let r = state.db.c().execute(
        "INSERT INTO platform_audit (ts, operator, ip, action, target, result, detail) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![db::now(), operator, ip, action, target, result, detail.chars().take(500).collect::<String>()],
    );
    if let Err(e) = r {
        tracing::error!(error = %e, action, "cannot write the platform audit trail");
    }
}

/// Every request: who, from where, what, and the HTTP status.
async fn audit_requests(State(state): State<AppState>, req: axum::extract::Request, next: Next) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let ip = crate::security::peer(req.headers());
    let who = auth::cookie(req.headers()).and_then(|id| state.operator.sessions.peek(id)).unwrap_or_else(|| "-".into());
    let resp = next.run(req).await;
    if method != Method::OPTIONS {
        record(&state, &who, &ip, "request", &format!("{method} {path}"), resp.status().as_str(), "");
    }
    resp
}

/// A browser request from anywhere but the admin app is refused (CORS alone does not stop simple writes).
async fn origin_guard(State(state): State<AppState>, req: axum::extract::Request, next: Next) -> Response {
    if let Some(o) = req.headers().get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        if state.operator.settings.origin.as_deref() != Some(o.trim_end_matches('/')) {
            return err(StatusCode::FORBIDDEN, "origin_not_allowed", "this origin may not call the Operator API").into_response();
        }
    }
    next.run(req).await
}

async fn no_store(req: axum::extract::Request, next: Next) -> Response {
    let mut resp = next.run(req).await;
    resp.headers_mut().entry(header::CACHE_CONTROL).or_insert(HeaderValue::from_static("no-store"));
    resp.headers_mut().insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    resp.headers_mut().insert("x-frame-options", HeaderValue::from_static("DENY"));
    resp
}

async fn not_found_route() -> ApiError {
    err(StatusCode::NOT_FOUND, "not_found", "no such Operator API route")
}

async fn health() -> axum::Json<Value> {
    axum::Json(json!({"status": "ok"}))
}

/// The Operator API router (its own listener).
pub fn router(state: AppState) -> Router {
    let p = |s: &str| format!("{PREFIX}{s}");
    let mut r = Router::new()
        .route("/health", get(health))
        .route(&p("/auth/login"), post(auth::login))
        .route(&p("/auth/logout"), post(auth::logout))
        .route(&p("/auth/me"), get(auth::me))
        .route(&p("/overview"), get(overview::overview))
        .route(&p("/signups"), get(signups::list))
        .route(&p("/signups.csv"), get(signups::csv))
        .route(&p("/signups/{id}"), get(signups::detail))
        .route(&p("/signups/{id}/resend"), post(signups::resend))
        .route(&p("/signups/{id}/block"), post(signups::block))
        .route(&p("/signups/{id}/approve"), post(signups::approve))
        .route(&p("/workspaces"), get(tenants::list))
        .route(&p("/workspaces.csv"), get(tenants::csv))
        .route(&p("/workspaces/{id}"), get(tenants::detail).delete(tenants::soft_delete))
        .route(&p("/workspaces/{id}/timeline"), get(tenants::timeline))
        .route(&p("/workspaces/{id}/notes"), get(tenants::notes).post(tenants::add_note))
        .route(&p("/workspaces/{id}/suspend"), post(tenants::suspend))
        .route(&p("/workspaces/{id}/restore"), post(tenants::restore))
        .route(&p("/workspaces/{id}/undelete"), post(tenants::undelete))
        .route(&p("/workspaces/{id}/extend-claim"), post(tenants::extend_claim))
        .route(&p("/workspaces/{id}/reset-owner-access"), post(tenants::reset_owner_access))
        .route(&p("/workspaces/{id}/transfer-ownership"), post(tenants::transfer_ownership))
        .route(&p("/system"), get(system::system))
        .route(&p("/system/errors/{fingerprint}"), delete(system::dismiss))
        .route(&p("/settings"), get(settings::get_settings))
        .route(&p("/settings/signup-mode"), put(settings::put_signup_mode))
        .route(&p("/invites"), get(settings::invites).post(settings::create_invite))
        .route(&p("/invites/{id}"), delete(settings::revoke_invite))
        .route(&p("/blocklist"), get(settings::blocklist).post(settings::add_block))
        .route(&p("/blocklist/{kind}/{value}"), delete(settings::remove_block))
        .route(&p("/audit"), get(settings::audit))
        .route(&p("/audit.csv"), get(settings::audit_csv))
        .fallback(not_found_route)
        .layer(RequestBodyLimitLayer::new(64 * 1024))
        .layer(from_fn_with_state(state.clone(), audit_requests))
        .layer(from_fn_with_state(state.clone(), origin_guard))
        .layer(from_fn(no_store));
    if let Some(origin) = state.operator.settings.origin.as_deref().and_then(|o| HeaderValue::from_str(o).ok()) {
        r = r.layer(
            CorsLayer::new()
                .allow_origin(AllowOrigin::exact(origin))
                .allow_credentials(true)
                .allow_methods([Method::GET, Method::POST, Method::PUT, Method::DELETE])
                .allow_headers([header::CONTENT_TYPE, header::HeaderName::from_static(CSRF_HEADER), header::HeaderName::from_static(crate::admin::CONFIRM_HEADER)])
                .expose_headers([header::CONTENT_DISPOSITION])
                .max_age(Duration::from_secs(600)),
        );
    }
    r.layer(from_fn(crate::security::peer_layer)).layer(from_fn(crate::middleware::access_log)).with_state(state)
}

/* ---------------- background ---------------- */

/// Record that a background job ran (System health shows it).
pub fn job_ran(db: &db::Db, job: &str, result: Result<(), String>) {
    let now = db::now();
    let (ok, error) = match &result {
        Ok(()) => (Some(now), None),
        Err(e) => (None, Some(e.chars().take(300).collect::<String>())),
    };
    let r = db.c().execute(
        "INSERT INTO job_runs (job, last_run, last_ok, last_error, runs) VALUES (?1, ?2, ?3, ?4, 1)
         ON CONFLICT (job) DO UPDATE SET last_run = excluded.last_run, last_ok = COALESCE(excluded.last_ok, job_runs.last_ok),
           last_error = excluded.last_error, runs = job_runs.runs + 1",
        params![job, now, ok, error],
    );
    if let Err(e) = r {
        tracing::warn!(error = %e, job, "cannot record a job run");
    }
}

/// Mail sent through the gateway (JMAP submissions), per day and workspace.
pub fn count_sent(db: &db::Db, workspace: &str, n: i64) {
    if n <= 0 {
        return;
    }
    let day = db::now() / 86_400;
    let _ = db.c().execute(
        "INSERT INTO mail_volume (day, workspace_id, sent) VALUES (?1, ?2, ?3) ON CONFLICT (day, workspace_id) DO UPDATE SET sent = sent + excluded.sent",
        params![day, workspace, n],
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_and_csv() {
        assert_eq!(parse_date("1970-01-02"), Some(86_400));
        assert_eq!(parse_date("2026-12-01T10:00:00Z"), Some(1_796_083_200));
        assert_eq!(parse_date("2026-13-01"), None);
        assert_eq!(parse_date("nope"), None);
        assert_eq!(csv_field("plain"), "plain");
        assert_eq!(csv_field("a,b"), "\"a,b\"");
        assert_eq!(csv_field("say \"hi\""), "\"say \"\"hi\"\"\"");
        assert_eq!(csv_field("=SUM(A1)"), "'=SUM(A1)", "formulas are neutralised");
    }
}
