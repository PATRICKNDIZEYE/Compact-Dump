//! Operations: client and server error reports, the System health summary and
//! the retention job. See CONTRACT.md ("Launch readiness").
//!
//! - `POST /api/v1/client-errors` takes reports from the web app. No session
//!   is needed (the sign-in screen can crash too), but the CSRF header is,
//!   the body is small, the sender is rate-limited by IP, and nothing is kept
//!   beyond the message, stack, route, app build, user agent and an opaque
//!   user id. Email addresses and long tokens are masked before storing.
//! - Reports of one fault share a fingerprint and one row with a counter.
//! - 5xx responses of the gateway itself are recorded in the same table
//!   (`source = "server"`).
//! - Rows not seen for 30 days are deleted by `spawn_maintenance`.

use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use axum::{
    body::Bytes,
    extract::{Path, Request, State},
    http::{HeaderMap, Method, StatusCode},
    middleware::Next,
    response::Response,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::{
    admin::{self, require_admin},
    audit::format_utc,
    db::{self, ErrorSample},
    error::ApiError,
    security, session, AppState,
};

pub const RETENTION_DAYS: i64 = 30;
pub const MAX_GROUPS: i64 = 2000;
pub const PER_IP_PER_MINUTE: u32 = 30;
pub const GLOBAL_PER_MINUTE: u32 = 300;
const MAX_MESSAGE: usize = 500;
const MAX_STACK: usize = 4000;
const MAX_ROUTE: usize = 200;
const MAX_FIELD: usize = 120;
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const BUILD: &str = env!("FLLARE_BUILD_ID");

/* ---------------- rate limit ---------------- */

/// Fixed one-minute windows per sender and overall.
#[derive(Default)]
pub struct ReportLimiter {
    inner: Mutex<LimiterState>,
}

#[derive(Default)]
struct LimiterState {
    window_start: Option<Instant>,
    per_ip: HashMap<String, u32>,
    total: u32,
}

impl ReportLimiter {
    /// `Err(retry_after_secs)` when `ip` or the whole gateway is over its budget.
    pub fn check(&self, ip: &str) -> Result<(), u64> {
        let mut s = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        match s.window_start {
            Some(t) if now.duration_since(t) < Duration::from_secs(60) => {}
            _ => {
                s.window_start = Some(now);
                s.per_ip.clear();
                s.total = 0;
            }
        }
        let retry = 60 - now.duration_since(s.window_start.unwrap_or(now)).as_secs().min(59);
        if s.total >= GLOBAL_PER_MINUTE {
            return Err(retry);
        }
        let n = s.per_ip.entry(ip.to_string()).or_insert(0);
        if *n >= PER_IP_PER_MINUTE {
            return Err(retry);
        }
        *n += 1;
        s.total += 1;
        Ok(())
    }
}

/* ---------------- fingerprints and masking ---------------- */

fn truncate(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

/// Mask what could identify a person or a message: email addresses, long
/// digit runs, and long opaque tokens (ids, hashes).
pub fn scrub(s: &str) -> String {
    s.split_inclusive(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>' | '(' | ')' | ',' | ';' | '=' | '/' | '?' | '&'))
        .map(|part| {
            let word = part.trim_end_matches(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>' | '(' | ')' | ',' | ';' | '=' | '/' | '?' | '&'));
            let tail = &part[word.len()..];
            let masked = if word.contains('@') && word.contains('.') && !word.starts_with('@') {
                "<email>".to_string()
            } else if word.len() >= 24 && word.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) && word.bytes().any(|b| b.is_ascii_digit()) {
                "<id>".to_string()
            } else {
                word.to_string()
            };
            format!("{masked}{tail}")
        })
        .collect()
}

/// A stable shape of a message: digits collapsed, so "3 of 40" and "5 of 61" match.
fn shape(message: &str) -> String {
    let mut out = String::new();
    let mut prev_digit = false;
    for c in message.chars().take(200) {
        if c.is_ascii_digit() {
            if !prev_digit {
                out.push('N');
            }
            prev_digit = true;
        } else {
            out.push(c);
            prev_digit = false;
        }
    }
    out
}

/// Function names of the first frames: robust against line numbers and
/// content-hashed file names that change with every build.
fn frames(stack: &str, message: &str) -> Vec<String> {
    stack
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.contains(message.trim()) && !l.starts_with("Error") && !l.starts_with("TypeError"))
        .filter_map(|l| {
            let name = if let Some(rest) = l.strip_prefix("at ") {
                rest.split(" (").next().unwrap_or(rest)
            } else if let Some((f, _)) = l.split_once('@') {
                f
            } else {
                return None;
            };
            let name = name.trim();
            (!name.is_empty() && !name.starts_with("http") && !name.contains("://")).then(|| name.to_string())
        })
        .take(3)
        .collect()
}

pub fn fingerprint(source: &str, kind: &str, message: &str, stack: &str) -> String {
    let mut h = Sha256::new();
    h.update(source.as_bytes());
    h.update(b"\0");
    h.update(kind.as_bytes());
    h.update(b"\0");
    h.update(shape(message).as_bytes());
    for f in frames(stack, message) {
        h.update(b"\0");
        h.update(f.as_bytes());
    }
    h.finalize().iter().take(8).map(|b| format!("{b:02x}")).collect()
}

/// Opaque id of a signed-in user: groups reports without storing an address.
pub fn user_id(email: &str) -> String {
    let d = Sha256::digest(format!("fllare-user:{}", email.trim().to_ascii_lowercase()).as_bytes());
    format!("u_{}", d.iter().take(4).map(|b| format!("{b:02x}")).collect::<String>())
}

/* ---------------- client reports ---------------- */

#[derive(Deserialize)]
struct ClientReport {
    message: String,
    #[serde(default)]
    stack: String,
    #[serde(default)]
    route: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    kind: String,
}

fn route_only(route: &str) -> String {
    // Keep the screen (`/#/mail/inbox`), drop anything after a query string.
    truncate(route.split('?').next().unwrap_or(""), MAX_ROUTE)
}

/// `POST /api/v1/client-errors`. 204 on success (also when the report is
/// dropped because the table is full), 400, 403 without the CSRF header,
/// 429 over the budget.
pub async fn client_error(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<StatusCode, ApiError> {
    if !session::csrf_ok(&method, &headers) {
        return Err(crate::auth::csrf_rejected());
    }
    let ip = security::peer(&headers);
    if let Err(retry) = state.report_limiter.check(&ip) {
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "rate_limited", format!("too many reports; try again in {retry}s")));
    }
    let r: ClientReport = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"message\", \"stack\", \"route\", \"version\"}"))?;
    if r.message.trim().is_empty() {
        return Err(ApiError::bad_request("message is required"));
    }
    let kind = if matches!(r.kind.as_str(), "error" | "unhandledrejection" | "boundary") { r.kind.as_str() } else { "error" };
    let message = scrub(&truncate(r.message.trim(), MAX_MESSAGE));
    let stack = scrub(&truncate(&r.stack, MAX_STACK));
    let user = session::cookie_from_headers(&headers)
        .and_then(|id| state.sessions.get(id))
        .map(|c| user_id(&c.email))
        .unwrap_or_default();
    let agent: String = headers.get(axum::http::header::USER_AGENT).and_then(|v| v.to_str().ok()).unwrap_or("").chars().take(MAX_FIELD * 2).collect();
    let sample = ErrorSample {
        fingerprint: fingerprint("client", kind, &message, &stack),
        source: "client".into(),
        message: format!("{}{}", if kind == "boundary" { "[screen crashed] " } else if kind == "unhandledrejection" { "[unhandled promise] " } else { "" }, message),
        stack,
        route: scrub(&route_only(&r.route)),
        version: truncate(&r.version, MAX_FIELD),
        agent,
        user_id: user,
    };
    state.db.record_error(&sample, db::now(), MAX_GROUPS)?;
    Ok(StatusCode::NO_CONTENT)
}

/// Collapse ids so `/api/v1/admin/users/abc123` and `/…/xyz789` are one fault.
pub fn route_shape(path: &str) -> String {
    path.split('/')
        .map(|seg| if seg.len() > 16 || (!seg.is_empty() && seg.bytes().all(|b| b.is_ascii_digit())) { ":id" } else { seg })
        .collect::<Vec<_>>()
        .join("/")
}

/// Marker the error responder attaches so the layer below can log the code.
#[derive(Clone, Debug)]
pub struct ErrorInfo {
    pub code: &'static str,
    pub message: String,
}

/// Record every 5xx the gateway answers (except the report endpoint itself).
pub async fn capture_5xx(State(state): State<AppState>, req: Request, next: Next) -> Response {
    let method = req.method().clone();
    let path = req.uri().path().to_owned();
    let resp = next.run(req).await;
    let status = resp.status();
    if status.is_server_error() && !path.starts_with("/api/v1/client-errors") {
        let info = resp.extensions().get::<ErrorInfo>().cloned();
        let shape = route_shape(&path);
        let (code, detail) = info.map(|i| (i.code, i.message)).unwrap_or(("", String::new()));
        let message = scrub(&format!("{method} {shape} answered {}{}{}", status.as_u16(), if code.is_empty() { "" } else { " " }, code));
        let sample = ErrorSample {
            fingerprint: fingerprint("server", "5xx", &format!("{method} {shape} {} {code}", status.as_u16()), ""),
            source: "server".into(),
            message,
            stack: scrub(&truncate(&detail, MAX_STACK)),
            route: shape,
            version: format!("{VERSION}+{BUILD}"),
            agent: String::new(),
            user_id: String::new(),
        };
        if let Err(e) = state.db.record_error(&sample, db::now(), MAX_GROUPS) {
            tracing::error!(error = %e.message, "cannot record a server error");
        }
    }
    resp
}

/* ---------------- System health ---------------- */

fn iso(ts: i64) -> String {
    format_utc(ts.max(0) as u64)
}

/// Read the marker file the backup script writes.
pub fn backup_status(path: Option<&std::path::Path>, now: i64) -> Value {
    let Some(path) = path else {
        return json!({"configured": false});
    };
    let raw = match std::fs::read_to_string(path) {
        Ok(r) => r,
        Err(_) => return json!({"configured": true, "found": false}),
    };
    let Ok(v) = serde_json::from_str::<Value>(&raw) else {
        return json!({"configured": true, "found": true, "readable": false});
    };
    let at = v.get("at").and_then(Value::as_str).and_then(crate::mailjobs::parse_time);
    let mut out = json!({
        "configured": true, "found": true, "readable": true,
        "ok": v.get("ok").and_then(Value::as_bool).unwrap_or(false),
        "at": v.get("at"),
        "ageHours": at.map(|t| ((now - t).max(0) as f64 / 3600.0 * 10.0).round() / 10.0),
        "file": v.get("file"), "bytes": v.get("bytes"),
        "encrypted": v.get("encrypted"), "verified": v.get("verified"),
        "lastError": v.get("lastError"),
    });
    // A marker that says "failed" with no earlier success has no good backup to show.
    if out["ok"] == json!(false) && v.get("file").is_none() {
        out["at"] = Value::Null;
    }
    out
}

/// System health is about the whole server (every workspace's errors, the shared queue): it is for
/// the operators and the admins of the server's own (bootstrap) workspace, not for signup workspaces.
fn require_server_admin(state: &AppState, method: &Method, headers: &HeaderMap) -> Result<(), ApiError> {
    let email = admin::signed_in(state, headers)?;
    if state.tenancy.settings.is_operator(&email) {
        if !crate::session::csrf_ok(method, headers) {
            return Err(crate::auth::csrf_rejected());
        }
        return Ok(());
    }
    let a = require_admin(state, method, headers)?;
    if a.ws(state)?.source != "bootstrap" {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "not_admin", "system health is for the people who run this server"));
    }
    Ok(())
}

/// `GET /api/v1/admin/system`
pub async fn system(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require_server_admin(&state, &method, &headers)?;
    let now = db::now();
    let started = state.started_at;
    let t0 = Instant::now();
    let reachable = state
        .http
        .get(format!("{}/.well-known/jmap", state.config.stalwart_url))
        .timeout(Duration::from_secs(3))
        .send()
        .await
        .is_ok();
    let latency = t0.elapsed().as_millis() as u64;
    let queue = match admin::stalwart(&state).queue_depth().await {
        Ok(n) => json!({"available": true, "messages": n}),
        Err(e) => json!({"available": false, "reason": e.message}),
    };
    let groups = state.db.error_groups(100)?;
    let day_ago = now - 86_400;
    let recent = groups.iter().filter(|g| g.last_seen >= day_ago).count();
    let listed: Vec<Value> = groups
        .iter()
        .map(|g| {
            json!({
                "fingerprint": g.sample.fingerprint, "source": g.sample.source, "message": g.sample.message,
                "stack": g.sample.stack, "route": g.sample.route, "version": g.sample.version, "agent": g.sample.agent,
                "user": g.sample.user_id, "count": g.count, "firstSeen": iso(g.first_seen), "lastSeen": iso(g.last_seen),
            })
        })
        .collect();
    Ok(Json(json!({
        "gateway": {
            "version": VERSION, "build": BUILD, "startedAt": iso(started), "uptimeSeconds": (now - started).max(0),
            "production": state.config.production,
        },
        "stalwart": {"reachable": reachable, "latencyMs": latency},
        "queue": queue,
        "backup": backup_status(state.config.backup_marker.as_deref(), now),
        "errors": {"groups": listed, "last24h": recent, "retentionDays": RETENTION_DAYS},
    })))
}

/// `DELETE /api/v1/admin/system/errors/{fingerprint}`: mark a group as dealt with.
pub async fn dismiss(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(fp): Path<String>) -> Result<StatusCode, ApiError> {
    require_server_admin(&state, &method, &headers)?;
    if fp.len() > 32 || !fp.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(ApiError::bad_request("not a fingerprint"));
    }
    state.db.dismiss_error(&fp)?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------------- retention ---------------- */

/// Hourly: delete old error reports, DNS history and DMARC reports.
pub fn spawn_maintenance(state: AppState) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(3600));
        loop {
            tick.tick().await;
            match state.db.purge_old(db::now(), RETENTION_DAYS, 90, 180) {
                Ok(n) if n > 0 => tracing::info!(removed = n, "retention: removed old reports"),
                Ok(_) => {}
                Err(e) => tracing::warn!(error = %e.message, "retention job failed"),
            }
            let n = crate::signup::expire_claims(&state, db::now()).await;
            if n > 0 {
                tracing::info!(closed = n, "closed workspaces whose domain claim lapsed");
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrub_masks_addresses_and_tokens() {
        assert_eq!(scrub("cannot open mail for amara@fllare.test now"), "cannot open mail for <email> now");
        assert_eq!(scrub("blob Gabc123def456ghi789jkl0123 missing"), "blob <id> missing");
        assert_eq!(scrub("TypeError: x is not a function"), "TypeError: x is not a function");
        assert_eq!(scrub("(a@b.co)"), "(<email>)");
    }

    #[test]
    fn same_fault_same_fingerprint_across_builds_and_numbers() {
        let a = fingerprint("client", "error", "Cannot read x of 3", "TypeError: Cannot read x of 3\n    at render (https://x/assets/a-1111.js:10:5)\n    at run (https://x/assets/a-1111.js:2:1)");
        let b = fingerprint("client", "error", "Cannot read x of 40", "TypeError: Cannot read x of 40\n    at render (https://x/assets/a-9999.js:77:9)\n    at run (https://x/assets/a-9999.js:3:3)");
        assert_eq!(a, b);
        let c = fingerprint("client", "error", "Cannot read x of 3", "TypeError\n    at other (https://x/assets/a-1111.js:10:5)");
        assert_ne!(a, c);
        assert_ne!(a, fingerprint("server", "error", "Cannot read x of 3", ""));
    }

    #[test]
    fn firefox_style_frames_are_read() {
        let f = frames("render@https://x/a.js:1:2\nrun@https://x/a.js:3:4", "boom");
        assert_eq!(f, vec!["render", "run"]);
    }

    #[test]
    fn limiter_caps_one_sender() {
        let l = ReportLimiter::default();
        for _ in 0..PER_IP_PER_MINUTE {
            assert!(l.check("1.2.3.4").is_ok());
        }
        assert!(l.check("1.2.3.4").is_err());
        assert!(l.check("5.6.7.8").is_ok());
    }

    #[test]
    fn route_shapes_collapse_ids() {
        assert_eq!(route_shape("/api/v1/admin/users/abcdefghijklmnopqrstuvwxyz"), "/api/v1/admin/users/:id");
        assert_eq!(route_shape("/api/v1/mail/snooze/42"), "/api/v1/mail/snooze/:id");
        assert_eq!(route_shape("/api/v1/admin/overview"), "/api/v1/admin/overview");
    }

    #[test]
    fn backup_marker_is_read_and_missing_is_reported() {
        let dir = std::env::temp_dir().join(format!("fllare-marker-{}", session::new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("last_backup.json");
        assert_eq!(backup_status(None, 0)["configured"], json!(false));
        assert_eq!(backup_status(Some(&p), 0)["found"], json!(false));
        std::fs::write(&p, r#"{"at":"2026-11-30T02:00:00Z","file":"x.tar.gz","bytes":10,"encrypted":false,"verified":true,"ok":true}"#).unwrap();
        let now = crate::mailjobs::parse_time("2026-11-30T14:00:00Z").unwrap();
        let v = backup_status(Some(&p), now);
        assert_eq!(v["ok"], json!(true));
        assert_eq!(v["ageHours"], json!(12.0));
        std::fs::write(&p, "not json").unwrap();
        assert_eq!(backup_status(Some(&p), now)["readable"], json!(false));
        let _ = std::fs::remove_dir_all(dir);
    }
}
