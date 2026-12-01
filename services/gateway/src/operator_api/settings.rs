//! Platform settings: signup mode, invite codes, blocklist and consumer-mail
//! list (SQLite overrides on top of the built-in defaults), operators
//! (read-only, from the environment), and the platform audit trail.

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    response::Response,
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{auth::require, csv_response, err, iso, not_found, parse_date, record};
use crate::{db, error::ApiError, signup, workspaces::{self, SignupMode}, AppState};

/* ---------------- signup mode ---------------- */

/// The signup mode in force: the operator override (SQLite) or `FLLARE_SIGNUP_MODE`.
pub fn signup_mode(state: &AppState) -> SignupMode {
    override_mode(state).unwrap_or(state.tenancy.settings.signup_mode)
}

fn override_mode(state: &AppState) -> Option<SignupMode> {
    state
        .db
        .c()
        .query_row("SELECT value FROM platform_settings WHERE key = 'signup_mode'", [], |r| r.get::<_, String>(0))
        .optional()
        .ok()
        .flatten()
        .and_then(|v| SignupMode::parse(&v))
}

/* ---------------- blocklist and consumer mail ---------------- */

/// Kinds of entries: `email` and `domain` (no signups from them, neither as the
/// contact address nor as the workspace domain), `free_mail` (an extra consumer
/// provider), `free_mail_allow` (a built-in consumer provider no longer treated as one).
pub const KINDS: [&str; 4] = ["email", "domain", "free_mail", "free_mail_allow"];

pub fn has_entry(state: &AppState, kind: &str, value: &str) -> bool {
    state
        .db
        .c()
        .query_row("SELECT 1 FROM blocklist WHERE kind = ?1 AND value = ?2", params![kind, value], |_| Ok(()))
        .optional()
        .ok()
        .flatten()
        .is_some()
}

pub fn insert_block(state: &AppState, kind: &str, value: &str, note: &str, by: &str) -> Result<(), ApiError> {
    let value = value.trim().to_ascii_lowercase();
    if !KINDS.contains(&kind) {
        return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_kind", "kind must be email, domain, free_mail or free_mail_allow"));
    }
    let ok = match kind {
        "email" => value.split_once('@').is_some_and(|(l, d)| !l.is_empty() && crate::domains_setup::valid_domain(d)),
        _ => crate::domains_setup::valid_domain(&value),
    };
    if !ok {
        return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_value", "enter an email address or a domain like example.com"));
    }
    state
        .db
        .c()
        .execute(
            "INSERT INTO blocklist (kind, value, note, created_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (kind, value) DO UPDATE SET note = excluded.note",
            params![kind, value, note.chars().take(200).collect::<String>(), by, db::now()],
        )
        .map(|_| ())
        .map_err(db::internal)
}

/// `GET /op/v1/blocklist` → `{entries, freeMailDefaults}`
pub async fn blocklist(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    Ok(Json(json!({"entries": entries(&state)?, "freeMailDefaults": signup::FREE_MAIL})))
}

fn entries(state: &AppState) -> Result<Vec<Value>, ApiError> {
    let c = state.db.c();
    let mut st = c.prepare("SELECT kind, value, note, created_by, created_at FROM blocklist ORDER BY kind, value").map_err(db::internal)?;
    let v = st
        .query_map([], |r| Ok(json!({"kind": r.get::<_, String>(0)?, "value": r.get::<_, String>(1)?, "note": r.get::<_, String>(2)?, "createdBy": r.get::<_, String>(3)?, "createdAt": iso(r.get(4)?)})))
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(v)
}

#[derive(Deserialize)]
struct BlockBody {
    kind: String,
    value: String,
    #[serde(default)]
    note: String,
}

/// `POST /op/v1/blocklist {kind, value, note?}` → 201
pub async fn add_block(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: BlockBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {kind, value, note?}"))?;
    let result = insert_block(&state, &b.kind, &b.value, &b.note, &op.email);
    record(&state, &op.email, &op.ip, "blocklist.add", &format!("{}:{}", b.kind, b.value.trim().to_ascii_lowercase()), result.as_ref().map_or_else(|e| e.code, |_| "ok"), &b.note);
    result?;
    Ok((StatusCode::CREATED, Json(json!({"entries": entries(&state)?}))))
}

/// `DELETE /op/v1/blocklist/{kind}/{value}` → 204
pub async fn remove_block(State(state): State<AppState>, method: Method, headers: HeaderMap, Path((kind, value)): Path<(String, String)>) -> Result<StatusCode, ApiError> {
    let op = require(&state, &method, &headers)?;
    let n = state.db.c().execute("DELETE FROM blocklist WHERE kind = ?1 AND value = ?2", params![kind, value.to_ascii_lowercase()]).map_err(db::internal)?;
    record(&state, &op.email, &op.ip, "blocklist.remove", &format!("{kind}:{value}"), if n > 0 { "ok" } else { "not_found" }, "");
    if n == 0 {
        return Err(not_found("entry"));
    }
    Ok(StatusCode::NO_CONTENT)
}

/* ---------------- settings ---------------- */

/// `GET /op/v1/settings`
pub async fn get_settings(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let s = &state.tenancy.settings;
    let o = &state.operator.settings;
    let operators: Vec<Value> = s
        .operators
        .iter()
        .map(|e| json!({"email": e, "twoFactor": crate::security::two_factor_on(&state, e).unwrap_or(false)}))
        .collect();
    Ok(Json(json!({
        "signupMode": {"effective": signup_mode(&state).as_str(), "environment": s.signup_mode.as_str(), "override": override_mode(&state).map(SignupMode::as_str)},
        "operators": operators,
        "operatorsSource": "FLLARE_OPERATORS",
        "operatorApi": {"bind": o.bind, "origin": o.origin, "idleTimeout": o.idle, "maxSession": o.absolute},
        "systemFrom": s.system_from,
        "publicUrl": s.public_url,
        "unverifiedDailySends": s.unverified_daily_sends,
        "claimDays": workspaces::CLAIM_DAYS,
        "production": state.config.production,
    })))
}

#[derive(Deserialize)]
struct ModeBody {
    /// `open`, `invite`, `closed`, or null to go back to `FLLARE_SIGNUP_MODE`.
    mode: Option<String>,
}

/// `PUT /op/v1/settings/signup-mode {mode: open|invite|closed|null}`
pub async fn put_signup_mode(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: ModeBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {mode}"))?;
    match b.mode.as_deref() {
        None => {
            state.db.c().execute("DELETE FROM platform_settings WHERE key = 'signup_mode'", []).map_err(db::internal)?;
        }
        Some(m) => {
            let mode = SignupMode::parse(m).ok_or_else(|| err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_mode", "mode must be open, invite or closed"))?;
            state
                .db
                .c()
                .execute(
                    "INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES ('signup_mode', ?1, ?2, ?3)
                     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
                    params![mode.as_str(), op.email, db::now()],
                )
                .map_err(db::internal)?;
        }
    }
    record(&state, &op.email, &op.ip, "settings.signup_mode", b.mode.as_deref().unwrap_or("environment"), "ok", "");
    get_settings(State(state), Method::GET, headers).await
}

/* ---------------- invite codes ---------------- */

pub fn mark_invite_sent(state: &AppState, code: &str, to: &str) -> Result<(), ApiError> {
    let h = workspaces::sha256_hex(&signup::normalise_invite(code));
    state.db.c().execute("UPDATE signup_invites SET sent_to = ?2 WHERE code_hash = ?1", params![h, to]).map(|_| ()).map_err(db::internal)
}

/// Email an invite code to someone (from the system address).
pub async fn email_invite(state: &AppState, to: &str, code: &str) -> Result<&'static str, ApiError> {
    let link = format!("{}/signup", signup::public_base(state));
    let text = format!(
        "Hello,\n\nYou can now create your company's Fllare workspace. Your one-time invite code is:\n\n    {code}\n\nStart here and enter the code on the first step (it works for 30 days):\n\n{link}\n"
    );
    signup::system_mail(state, to, "Your Fllare invite code", &text, code).await
}

/// `GET /op/v1/invites` → `{invites: [{id, hint, note, createdBy, createdAt, expiresAt, usedAt, usedBy, sentTo, status}]}`
pub async fn invites(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let now = db::now();
    let mode = signup_mode(&state);
    let c = state.db.c();
    let mut st = c
        .prepare("SELECT code_hash, hint, note, created_by, created_at, expires_at, used_at, used_by, sent_to, revoked_at FROM signup_invites ORDER BY created_at DESC LIMIT 500")
        .map_err(db::internal)?;
    let list: Vec<Value> = st
        .query_map([], |r| {
            let exp: i64 = r.get(5)?;
            let used: Option<i64> = r.get(6)?;
            let revoked: Option<i64> = r.get(9)?;
            Ok(json!({
                "id": r.get::<_, String>(0)?, "hint": r.get::<_, String>(1)?, "note": r.get::<_, String>(2)?, "createdBy": r.get::<_, String>(3)?,
                "createdAt": iso(r.get(4)?), "expiresAt": iso(exp), "usedAt": used.map(iso), "usedBy": r.get::<_, Option<String>>(7)?,
                "sentTo": r.get::<_, Option<String>>(8)?, "revokedAt": revoked.map(iso),
                "status": if used.is_some() { "used" } else if revoked.is_some() { "revoked" } else if exp <= now { "expired" } else { "active" },
            }))
        })
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(Json(json!({"invites": list, "signupMode": mode.as_str()})))
}

#[derive(Deserialize, Default)]
struct InviteBody {
    #[serde(default)]
    note: String,
    #[serde(default)]
    days: Option<i64>,
    /// Email the code to this address too.
    #[serde(default)]
    email: Option<String>,
}

/// `POST /op/v1/invites {note?, days?, email?}` → 201 `{code, delivery?}` (the code is shown once).
pub async fn create_invite(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: InviteBody = if body.is_empty() { InviteBody::default() } else { serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {note, days, email}"))? };
    let to = b.email.as_deref().map(|e| e.trim().to_ascii_lowercase()).filter(|e| !e.is_empty());
    if let Some(e) = &to {
        if !e.split_once('@').is_some_and(|(l, d)| !l.is_empty() && crate::domains_setup::valid_domain(d)) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_email", "not an email address"));
        }
    }
    let code = signup::create_invite(&state.db, &b.note, b.days.unwrap_or(30), &op.email)?;
    let mut delivery = None;
    if let Some(e) = &to {
        mark_invite_sent(&state, &code, e)?;
        delivery = Some(email_invite(&state, e, &code).await?);
    }
    record(&state, &op.email, &op.ip, "invite.create", &format!("…{}", &code[code.len() - 4..]), "ok", to.as_deref().unwrap_or(""));
    Ok(crate::admin::no_store(StatusCode::CREATED, json!({"code": code, "delivery": delivery, "sentTo": to})))
}

/// `DELETE /op/v1/invites/{id}` → 204 (an unused code stops working).
pub async fn revoke_invite(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<StatusCode, ApiError> {
    let op = require(&state, &method, &headers)?;
    let n = state
        .db
        .c()
        .execute("UPDATE signup_invites SET revoked_at = ?2, expires_at = MIN(expires_at, ?2) WHERE code_hash = ?1 AND used_at IS NULL AND revoked_at IS NULL", params![id, db::now()])
        .map_err(db::internal)?;
    record(&state, &op.email, &op.ip, "invite.revoke", &id, if n > 0 { "ok" } else { "not_found" }, "");
    if n == 0 {
        return Err(not_found("unused invite code"));
    }
    Ok(StatusCode::NO_CONTENT)
}

/* ---------------- the platform audit trail ---------------- */

fn audit_rows(state: &AppState, q: &HashMap<String, String>, max: i64) -> Result<Vec<Value>, ApiError> {
    let mut sql = String::from("SELECT id, ts, operator, ip, action, target, result, detail FROM platform_audit WHERE 1=1");
    let mut args: Vec<rusqlite::types::Value> = Vec::new();
    let mut add = |sql: &mut String, cond: &str, v: rusqlite::types::Value| {
        args.push(v);
        sql.push_str(&cond.replace('?', &format!("?{}", args.len())));
    };
    if let Some(o) = q.get("operator").filter(|s| !s.is_empty()) {
        add(&mut sql, " AND operator = ?", o.to_ascii_lowercase().into());
    }
    if let Some(a) = q.get("action").filter(|s| !s.is_empty()) {
        add(&mut sql, " AND action LIKE ?", format!("{a}%").into());
    }
    if let Some(t) = q.get("q").filter(|s| !s.is_empty()) {
        // The same placeholder twice.
        add(&mut sql, " AND (target LIKE ? OR detail LIKE ?)", format!("%{t}%").into());
    }
    if let Some(f) = q.get("from").and_then(|d| parse_date(d)) {
        add(&mut sql, " AND ts >= ?", f.into());
    }
    if let Some(t) = q.get("to").and_then(|d| parse_date(d)) {
        add(&mut sql, " AND ts < ?", (t + 86_400).into());
    }
    if let Some(b) = q.get("before").and_then(|b| b.parse::<i64>().ok()) {
        add(&mut sql, " AND id < ?", b.into());
    }
    if q.get("includeRequests").map(String::as_str) != Some("true") && q.get("action").map(String::as_str) != Some("request") {
        sql.push_str(" AND action <> 'request'");
    }
    let limit = q.get("limit").and_then(|l| l.parse::<i64>().ok()).unwrap_or(100).clamp(1, max);
    sql.push_str(&format!(" ORDER BY id DESC LIMIT {limit}"));
    let c = state.db.c();
    let mut st = c.prepare(&sql).map_err(db::internal)?;
    let rows = st
        .query_map(rusqlite::params_from_iter(args.iter()), |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?, "at": iso(r.get(1)?), "operator": r.get::<_, String>(2)?, "ip": r.get::<_, String>(3)?,
                "action": r.get::<_, String>(4)?, "target": r.get::<_, String>(5)?, "result": r.get::<_, String>(6)?, "detail": r.get::<_, String>(7)?,
            }))
        })
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(rows)
}

/// `GET /op/v1/audit?operator=&action=&q=&from=&to=&before=&limit=&includeRequests=`
pub async fn audit(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let events = audit_rows(&state, &q, 1000)?;
    let next = events.last().and_then(|e| e["id"].as_i64());
    Ok(Json(json!({"events": events, "nextBefore": next})))
}

/// `GET /op/v1/audit.csv` (same filters, up to 50,000 rows).
pub async fn audit_csv(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(mut q): Query<HashMap<String, String>>) -> Result<Response, ApiError> {
    let op = require(&state, &method, &headers)?;
    q.entry("limit".into()).or_insert_with(|| "50000".into());
    let rows = audit_rows(&state, &q, 50_000)?;
    record(&state, &op.email, &op.ip, "audit.export", "", "ok", &format!("{} rows", rows.len()));
    let s = |v: &Value| v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string());
    let out = rows.iter().map(|r| ["id", "at", "operator", "ip", "action", "target", "result", "detail"].iter().map(|k| s(&r[*k])).collect()).collect();
    Ok(csv_response("fllare-platform-audit.csv", &["id", "at", "operator", "ip", "action", "target", "result", "detail"], out))
}
