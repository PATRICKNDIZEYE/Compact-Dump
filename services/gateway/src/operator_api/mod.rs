//! The Operator API: platform administration for the team running Compact.
//!
//! A separate JSON API on its own listener (`FLLARE_OPERATOR_BIND`, default
//! `127.0.0.1:4100`, never the public port), used by the Compact admin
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

pub mod abuse;
pub mod approvals;
pub mod audit_log;
pub mod auth;
pub mod customers;
pub mod incidents;
pub mod limits;
pub mod mailhealth;
pub mod overview;
pub mod platform;
pub mod queue;
pub mod rbl;
pub mod settings;
pub mod signups;
pub mod staff;
pub mod suppressions;
pub mod support;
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
use axum::extract::MatchedPath;
use rusqlite::params;
use serde_json::{json, Value};
use tower_http::{cors::{AllowOrigin, CorsLayer}, limit::RequestBodyLimitLayer};

use crate::{db, error::ApiError, AppState};

pub const PREFIX: &str = "/op/v1";
pub const COOKIE: &str = "__Host-fllare_op";
pub const CSRF_HEADER: &str = "x-fllare-op";
/// The id of a request: set by the gateway (any incoming value is replaced), answered as a response header, recorded in the audit trail.
pub const REQUEST_ID: &str = "x-request-id";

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

/// One row of the platform audit trail.
pub struct Entry<'a> {
    pub operator: &'a str,
    /// The actor's role at the time (empty for anonymous requests and the system).
    pub role: &'a str,
    pub ip: &'a str,
    pub request_id: &'a str,
    pub action: &'a str,
    /// `organization`, `signup`, `staff`, `approval`, `settings`, … (see `target_type`).
    pub target_type: &'a str,
    pub target: &'a str,
    pub result: &'a str,
    pub detail: &'a str,
    pub reason: &'a str,
    pub before: Option<Value>,
    pub after: Option<Value>,
}

/// The kind of object an action is about, from its code.
pub fn target_type(action: &str) -> &'static str {
    match action.split('.').next().unwrap_or("") {
        "workspace" | "workspaces" | "limits" if action != "limits.defaults" => "organization",
        "signup" | "signups" => "signup",
        "staff" => "staff",
        "approval" => "approval",
        "settings" | "limits" => "settings",
        "blocklist" => "block",
        "invite" => "invite",
        "suppression" => "suppression",
        "queue" => "queued_message",
        "abuse" => "abuse_case",
        "incident" => "incident",
        "job" | "rbl" => "job",
        "engine" => "engine",
        "auth" | "access" => "staff",
        "audit" => "audit",
        "system" => "error_group",
        "support" => "support_conversation",
        _ => "",
    }
}

fn clip(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

pub fn write_audit(state: &AppState, e: &Entry) {
    let r = state.db.c().execute(
        "INSERT INTO platform_audit (ts, operator, ip, action, target, result, detail, actor_role, request_id, target_type, reason, before_value, after_value)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
        params![
            db::now(), e.operator, e.ip, e.action, clip(e.target, 300), e.result, clip(e.detail, 500), e.role, e.request_id, e.target_type,
            clip(e.reason, 1000), e.before.as_ref().map(|v| clip(&v.to_string(), 4000)), e.after.as_ref().map(|v| clip(&v.to_string(), 4000)),
        ],
    );
    if let Err(e2) = r {
        tracing::error!(error = %e2, action = e.action, "cannot write the platform audit trail");
    }
}

/// Append to the platform audit trail (never to a workspace's): anonymous attempts and simple rows.
pub fn record(state: &AppState, operator: &str, ip: &str, action: &str, target: &str, result: &str, detail: &str) {
    write_audit(state, &Entry { operator, role: "", ip, request_id: "", action, target_type: target_type(action), target, result, detail, reason: "", before: None, after: None });
}

/// A change the gateway made by itself (operator `system`).
#[allow(clippy::too_many_arguments)]
pub fn record_system(state: &AppState, action: &str, target_type: &str, target: &str, result: &str, detail: &str, before: Option<Value>, after: Option<Value>) {
    write_audit(state, &Entry { operator: "system", role: "", ip: "", request_id: "", action, target_type, target, result, detail, reason: "", before, after });
}

/// Every request: who, from where, what, and the HTTP status, under a fresh request id.
async fn audit_requests(State(state): State<AppState>, mut req: axum::extract::Request, next: Next) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_string();
    let ip = crate::security::peer(req.headers());
    let rid = crate::session::new_id().chars().take(16).collect::<String>();
    if let Ok(v) = HeaderValue::from_str(&rid) {
        req.headers_mut().insert(REQUEST_ID, v);
    }
    let who = auth::cookie(req.headers()).and_then(|id| state.operator.sessions.peek(id));
    let role = who.as_deref().and_then(|e| staff::get(&state.db, e).ok().flatten()).map(|m| m.role.as_str()).unwrap_or("");
    let who = who.unwrap_or_else(|| "-".into());
    let mut resp = next.run(req).await;
    if method != Method::OPTIONS {
        let target = format!("{method} {path}");
        write_audit(&state, &Entry { operator: &who, role, ip: &ip, request_id: &rid, action: "request", target_type: "request", target: &target, result: resp.status().as_str(), detail: "", reason: "", before: None, after: None });
    }
    if let Ok(v) = HeaderValue::from_str(&rid) {
        resp.headers_mut().insert(REQUEST_ID, v);
    }
    resp
}

/* ---------------- permissions on every route ---------------- */

use staff::Perm;

/// The permission each route needs. A route missing here answers 403 to everyone (fail closed).
pub const RULES: &[(&str, &str, Perm)] = &[
    ("GET", "/op/v1/auth/me", Perm::View),
    ("GET", "/op/v1/overview", Perm::View),
    // Customers
    ("GET", "/op/v1/signups", Perm::View),
    ("GET", "/op/v1/signups.csv", Perm::View),
    ("GET", "/op/v1/signups/{id}", Perm::View),
    ("POST", "/op/v1/signups/{id}/resend", Perm::SignupsResend),
    ("POST", "/op/v1/signups/{id}/block", Perm::BlocksManage),
    ("POST", "/op/v1/signups/{id}/approve", Perm::SignupsApprove),
    ("GET", "/op/v1/workspaces", Perm::View),
    ("GET", "/op/v1/workspaces.csv", Perm::View),
    ("GET", "/op/v1/workspaces/{id}", Perm::View),
    ("DELETE", "/op/v1/workspaces/{id}", Perm::OrgsDelete),
    ("GET", "/op/v1/workspaces/{id}/timeline", Perm::View),
    ("GET", "/op/v1/workspaces/{id}/notes", Perm::View),
    ("POST", "/op/v1/workspaces/{id}/notes", Perm::NotesWrite),
    ("POST", "/op/v1/workspaces/{id}/suspend", Perm::OrgsSuspend),
    ("POST", "/op/v1/workspaces/{id}/restore", Perm::OrgsSuspend),
    ("POST", "/op/v1/workspaces/{id}/undelete", Perm::OrgsSuspend),
    ("POST", "/op/v1/workspaces/{id}/extend-claim", Perm::OrgsClaims),
    ("POST", "/op/v1/workspaces/{id}/reset-owner-access", Perm::OrgsResetAccess),
    ("POST", "/op/v1/workspaces/{id}/transfer-ownership", Perm::OrgsTransfer),
    ("GET", "/op/v1/workspaces/{id}/limits", Perm::View),
    ("PUT", "/op/v1/workspaces/{id}/limits", Perm::LimitsManage),
    ("DELETE", "/op/v1/workspaces/{id}/limits", Perm::LimitsManage),
    ("GET", "/op/v1/people", Perm::View),
    ("GET", "/op/v1/domains", Perm::View),
    // Four-eyes approvals (deciding needs the permission of the action itself, checked in the handler)
    ("GET", "/op/v1/approvals", Perm::View),
    ("GET", "/op/v1/approvals/{id}", Perm::View),
    ("POST", "/op/v1/approvals/{id}/approve", Perm::View),
    ("POST", "/op/v1/approvals/{id}/reject", Perm::View),
    ("POST", "/op/v1/approvals/{id}/cancel", Perm::View),
    // Mail operations
    ("GET", "/op/v1/queue", Perm::View),
    ("GET", "/op/v1/queue/messages", Perm::View),
    ("GET", "/op/v1/queue/messages/{id}", Perm::View),
    ("POST", "/op/v1/queue/messages/{id}/retry", Perm::QueueManage),
    ("DELETE", "/op/v1/queue/messages/{id}", Perm::QueueManage),
    ("GET", "/op/v1/deliverability", Perm::View),
    ("GET", "/op/v1/deliverability/events", Perm::View),
    ("GET", "/op/v1/deliverability/complaints", Perm::View),
    ("GET", "/op/v1/deliverability/blocklists", Perm::View),
    ("POST", "/op/v1/deliverability/blocklists/check", Perm::JobsRun),
    ("GET", "/op/v1/suppressions", Perm::View),
    ("POST", "/op/v1/suppressions", Perm::SuppressionsManage),
    ("DELETE", "/op/v1/suppressions/{workspace}/{address}", Perm::SuppressionsManage),
    // Trust and safety
    ("GET", "/op/v1/abuse", Perm::View),
    ("POST", "/op/v1/abuse", Perm::AbuseManage),
    ("GET", "/op/v1/abuse/{id}", Perm::View),
    ("PATCH", "/op/v1/abuse/{id}", Perm::AbuseManage),
    ("POST", "/op/v1/abuse/{id}/notes", Perm::AbuseComment),
    ("GET", "/op/v1/restrictions", Perm::View),
    ("GET", "/op/v1/blocklist", Perm::View),
    ("POST", "/op/v1/blocklist", Perm::BlocksManage),
    ("DELETE", "/op/v1/blocklist/{kind}/{value}", Perm::BlocksManage),
    ("GET", "/op/v1/limits", Perm::View),
    ("PUT", "/op/v1/limits/defaults", Perm::LimitsManage),
    // Platform
    ("GET", "/op/v1/system", Perm::View),
    ("DELETE", "/op/v1/system/errors/{fingerprint}", Perm::ErrorsDismiss),
    ("GET", "/op/v1/incidents", Perm::View),
    ("POST", "/op/v1/incidents", Perm::IncidentsManage),
    ("GET", "/op/v1/incidents/public", Perm::View),
    ("GET", "/op/v1/incidents/{id}", Perm::View),
    ("PATCH", "/op/v1/incidents/{id}", Perm::IncidentsManage),
    ("POST", "/op/v1/incidents/{id}/updates", Perm::IncidentsManage),
    ("GET", "/op/v1/jobs", Perm::View),
    ("GET", "/op/v1/jobs/{id}", Perm::View),
    ("POST", "/op/v1/jobs/{id}/run", Perm::JobsRun),
    ("GET", "/op/v1/engine", Perm::View),
    ("PUT", "/op/v1/engine/delivery-events", Perm::EngineManage),
    ("DELETE", "/op/v1/engine/delivery-events", Perm::EngineManage),
    ("GET", "/op/v1/backups", Perm::View),
    // Staff and access
    ("GET", "/op/v1/staff", Perm::View),
    ("POST", "/op/v1/staff", Perm::StaffManage),
    ("GET", "/op/v1/staff/roles", Perm::View),
    ("PUT", "/op/v1/staff/{email}", Perm::StaffManage),
    ("DELETE", "/op/v1/staff/{email}", Perm::StaffManage),
    ("GET", "/op/v1/audit", Perm::View),
    ("GET", "/op/v1/audit.csv", Perm::View),
    // Settings
    ("GET", "/op/v1/settings", Perm::View),
    ("PUT", "/op/v1/settings/signup-mode", Perm::SettingsManage),
    ("GET", "/op/v1/settings/audit-retention", Perm::View),
    ("PUT", "/op/v1/settings/audit-retention", Perm::SettingsManage),
    ("GET", "/op/v1/invites", Perm::View),
    ("POST", "/op/v1/invites", Perm::InvitesManage),
    ("DELETE", "/op/v1/invites/{id}", Perm::InvitesManage),
    // Support (conversations handed off by the "Need a hand?" assistant)
    ("GET", "/op/v1/support/conversations", Perm::View),
    ("GET", "/op/v1/support/conversations/{id}", Perm::View),
    ("PATCH", "/op/v1/support/conversations/{id}", Perm::SupportReply),
    ("POST", "/op/v1/support/conversations/{id}/assign", Perm::SupportReply),
    ("POST", "/op/v1/support/conversations/{id}/reply", Perm::SupportReply),
    ("POST", "/op/v1/support/conversations/{id}/notes", Perm::SupportReply),
    ("GET", "/op/v1/support/settings", Perm::View),
];

/// Routes anyone may call (sign-in and sign-out check their own conditions).
const OPEN: &[&str] = &["/health", "/op/v1/auth/login", "/op/v1/auth/logout"];

pub fn rule_for(method: &Method, path: &str) -> Option<Perm> {
    RULES.iter().find(|(m, p, _)| *m == method.as_str() && *p == path).map(|(_, _, perm)| *perm)
}

/// Signed in, CSRF header on writes, and the role holds the route's permission. Denials are audited.
async fn enforce(State(state): State<AppState>, matched: Option<MatchedPath>, req: axum::extract::Request, next: Next) -> Response {
    let path = matched.as_ref().map(|m| m.as_str().to_string()).unwrap_or_default();
    if req.method() == Method::OPTIONS || OPEN.contains(&path.as_str()) {
        return next.run(req).await;
    }
    let op = match auth::require(&state, req.method(), req.headers()) {
        Ok(op) => op,
        Err(e) => return e.into_response(),
    };
    let Some(perm) = rule_for(req.method(), &path) else {
        op.record(&state, "access.denied", &format!("{} {path}", req.method()), "no_rule", "this route has no permission rule");
        return err(StatusCode::FORBIDDEN, "forbidden", "this route is not open to any role").into_response();
    };
    if !op.can(perm) {
        op.record(&state, "access.denied", &format!("{} {path}", req.method()), "denied", perm.as_str());
        return ApiError::new(
            StatusCode::FORBIDDEN,
            "insufficient_role",
            format!("your role ({}) does not allow this; it needs the permission {}", op.role.label(), perm.as_str()),
        )
        .into_response();
    }
    next.run(req).await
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
    let api = Router::new()
        .route(&p("/auth/login"), post(auth::login))
        .route(&p("/auth/logout"), post(auth::logout))
        .route(&p("/auth/me"), get(auth::me))
        .route(&p("/overview"), get(overview::overview))
        // Customers
        .route(&p("/signups"), get(signups::list))
        .route(&p("/signups.csv"), get(signups::csv))
        .route(&p("/signups/{id}"), get(signups::detail))
        .route(&p("/signups/{id}/resend"), post(signups::resend))
        .route(&p("/signups/{id}/block"), post(signups::block))
        .route(&p("/signups/{id}/approve"), post(signups::approve))
        .route(&p("/workspaces"), get(tenants::list))
        .route(&p("/workspaces.csv"), get(tenants::csv))
        .route(&p("/workspaces/{id}"), get(tenants::detail).delete(tenants::request_delete))
        .route(&p("/workspaces/{id}/timeline"), get(tenants::timeline))
        .route(&p("/workspaces/{id}/notes"), get(tenants::notes).post(tenants::add_note))
        .route(&p("/workspaces/{id}/suspend"), post(tenants::suspend))
        .route(&p("/workspaces/{id}/restore"), post(tenants::restore))
        .route(&p("/workspaces/{id}/undelete"), post(tenants::undelete))
        .route(&p("/workspaces/{id}/extend-claim"), post(tenants::extend_claim))
        .route(&p("/workspaces/{id}/reset-owner-access"), post(tenants::reset_owner_access))
        .route(&p("/workspaces/{id}/transfer-ownership"), post(tenants::request_transfer))
        .route(&p("/workspaces/{id}/limits"), get(limits::org_get).put(limits::org_put).delete(limits::org_delete))
        .route(&p("/people"), get(customers::people))
        .route(&p("/domains"), get(customers::domains))
        .route(&p("/approvals"), get(approvals::list))
        .route(&p("/approvals/{id}"), get(approvals::detail))
        .route(&p("/approvals/{id}/approve"), post(approvals::approve))
        .route(&p("/approvals/{id}/reject"), post(approvals::reject))
        .route(&p("/approvals/{id}/cancel"), post(approvals::cancel))
        // Mail operations
        .route(&p("/queue"), get(queue::summary))
        .route(&p("/queue/messages"), get(queue::messages))
        .route(&p("/queue/messages/{id}"), get(queue::message).delete(queue::cancel))
        .route(&p("/queue/messages/{id}/retry"), post(queue::retry))
        .route(&p("/deliverability"), get(mailhealth::overview))
        .route(&p("/deliverability/events"), get(mailhealth::events))
        .route(&p("/deliverability/complaints"), get(mailhealth::complaints))
        .route(&p("/deliverability/blocklists"), get(rbl::get))
        .route(&p("/deliverability/blocklists/check"), post(rbl::check_now))
        .route(&p("/suppressions"), get(suppressions::list).post(suppressions::add))
        .route(&p("/suppressions/{workspace}/{address}"), delete(suppressions::remove))
        // Trust and safety
        .route(&p("/abuse"), get(abuse::list).post(abuse::create))
        .route(&p("/abuse/{id}"), get(abuse::detail).patch(abuse::update))
        .route(&p("/abuse/{id}/notes"), post(abuse::add_note))
        .route(&p("/restrictions"), get(settings::restrictions))
        .route(&p("/blocklist"), get(settings::blocklist).post(settings::add_block))
        .route(&p("/blocklist/{kind}/{value}"), delete(settings::remove_block))
        .route(&p("/limits"), get(limits::overview))
        .route(&p("/limits/defaults"), put(limits::put_defaults))
        // Platform
        .route(&p("/system"), get(system::system))
        .route(&p("/system/errors/{fingerprint}"), delete(system::dismiss))
        .route(&p("/incidents"), get(incidents::list).post(incidents::create))
        .route(&p("/incidents/public"), get(incidents::public_view))
        .route(&p("/incidents/{id}"), get(incidents::detail).patch(incidents::update))
        .route(&p("/incidents/{id}/updates"), post(incidents::add_update))
        .route(&p("/jobs"), get(platform::jobs))
        .route(&p("/jobs/{id}"), get(platform::job))
        .route(&p("/jobs/{id}/run"), post(platform::run_job))
        .route(&p("/engine"), get(platform::engine))
        .route(&p("/engine/delivery-events"), put(platform::connect_events).delete(platform::disconnect_events))
        .route(&p("/backups"), get(platform::backups))
        // Staff and access
        .route(&p("/staff"), get(staff::list).post(staff::add))
        .route(&p("/staff/roles"), get(staff::roles))
        .route(&p("/staff/{email}"), put(staff::set_role).delete(staff::remove))
        .route(&p("/audit"), get(audit_log::audit))
        .route(&p("/audit.csv"), get(audit_log::audit_csv))
        // Settings
        .route(&p("/settings"), get(settings::get_settings))
        .route(&p("/settings/signup-mode"), put(settings::put_signup_mode))
        .route(&p("/settings/audit-retention"), get(audit_log::retention_get).put(audit_log::retention_put))
        .route(&p("/invites"), get(settings::invites).post(settings::create_invite))
        .route(&p("/invites/{id}"), delete(settings::revoke_invite))
        // Support
        .route(&p("/support/conversations"), get(support::list))
        .route(&p("/support/conversations/{id}"), get(support::detail).patch(support::update))
        .route(&p("/support/conversations/{id}/assign"), post(support::assign))
        .route(&p("/support/conversations/{id}/reply"), post(support::reply))
        .route(&p("/support/conversations/{id}/notes"), post(support::add_note))
        .route(&p("/support/settings"), get(support::settings))
        .route_layer(from_fn_with_state(state.clone(), enforce));
    let mut r = Router::new()
        .route("/health", get(health))
        .merge(api)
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
                .allow_methods([Method::GET, Method::POST, Method::PUT, Method::PATCH, Method::DELETE])
                .allow_headers([header::CONTENT_TYPE, header::HeaderName::from_static(CSRF_HEADER), header::HeaderName::from_static(crate::admin::CONFIRM_HEADER)])
                .expose_headers([header::CONTENT_DISPOSITION, header::HeaderName::from_static(REQUEST_ID)])
                .max_age(Duration::from_secs(600)),
        );
    }
    r.layer(from_fn(crate::security::peer_layer)).layer(from_fn(crate::middleware::access_log)).with_state(state)
}

/* ---------------- background ---------------- */

/// Record that a background job ran on its schedule (System health and Background jobs show it).
pub fn job_ran(db: &db::Db, job: &str, result: Result<(), String>) {
    job_ran_by(db, job, result, "schedule", "", None);
}

/// Record a job run: its outcome, what started it (`schedule` or `manual`) and who.
pub fn job_ran_by(db: &db::Db, job: &str, result: Result<(), String>, trigger: &str, actor: &str, seconds: Option<f64>) {
    let now = db::now();
    let _ = db.c().execute(
        "INSERT INTO job_history (job, at, ok, error, trigger, actor, seconds) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![job, now, result.is_ok(), result.as_ref().err().map(|e| e.chars().take(300).collect::<String>()), trigger, actor, seconds],
    );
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

/// The Operator API's own background jobs: queue samples, blocklist checks, complaint reports, the abuse mailbox.
pub fn spawn_workers(state: AppState) {
    queue::spawn_worker(state.clone());
    rbl::spawn_worker(state.clone());
    let s = state.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(30)).await;
        let mut tick = tokio::time::interval(Duration::from_secs(600));
        loop {
            tick.tick().await;
            let r = mailhealth::poll_complaints(&s).await;
            if let Err(e) = &r {
                tracing::warn!(error = %e.message, "reading feedback reports failed");
            }
            job_ran(&s.db, "complaints", r.map(|_| ()).map_err(|e| e.message));
        }
    });
    tokio::spawn(async move {
        if abuse::mailbox().is_none() {
            tracing::info!("FLLARE_ABUSE_MAILBOX is not set: abuse reports are entered by hand only");
            return;
        }
        tokio::time::sleep(Duration::from_secs(40)).await;
        let mut tick = tokio::time::interval(Duration::from_secs(300));
        loop {
            tick.tick().await;
            let r = abuse::poll_mailbox(&state).await;
            if let Err(e) = &r {
                tracing::warn!(error = %e.message, "reading the abuse mailbox failed");
            }
            job_ran(&state.db, "abuse_mailbox", r.map(|_| ()).map_err(|e| e.message));
        }
    });
}

/// Hourly housekeeping for the Operator API's data: audit retention, expired approvals, old delivery events,
/// complaint reports and job history. Returns audit rows removed.
pub fn retention(state: &AppState, now: i64) -> Result<usize, ApiError> {
    let n = audit_log::purge(state, now)?;
    approvals::expire(state, now)?;
    let c = state.db.c();
    c.execute("DELETE FROM delivery_events WHERE ts < ?1", params![now - crate::engine_events::KEEP_DAYS * 86_400]).map_err(db::internal)?;
    c.execute("DELETE FROM complaints WHERE received_at < ?1", params![now - 365 * 86_400]).map_err(db::internal)?;
    c.execute("DELETE FROM job_history WHERE id NOT IN (SELECT id FROM job_history h WHERE h.job = job_history.job ORDER BY id DESC LIMIT 200)", []).map_err(db::internal)?;
    Ok(n)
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
