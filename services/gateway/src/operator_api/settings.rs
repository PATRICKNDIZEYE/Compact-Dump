//! Platform settings: signup mode, invite codes, blocklist and consumer-mail
//! list (SQLite overrides on top of the built-in defaults), and the unified
//! view of blocks and suspensions.

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    response::Response,
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found};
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
    /// The reason (`reason` and `note` are the same field).
    #[serde(default, alias = "reason")]
    note: String,
}

/// `POST /op/v1/blocklist {kind, value, reason?}` → 201
pub async fn add_block(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: BlockBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {kind, value, reason?}"))?;
    let result = insert_block(&state, &b.kind, &b.value, &b.note, &op.email);
    let value = b.value.trim().to_ascii_lowercase();
    op.change(&state, "blocklist.add", "block", &format!("{}:{value}", b.kind), result.as_ref().map_or_else(|e| e.code, |_| "ok"), &b.note, None, Some(json!({"kind": b.kind, "value": value})));
    result?;
    Ok((StatusCode::CREATED, Json(json!({"entries": entries(&state)?}))))
}

/// `DELETE /op/v1/blocklist/{kind}/{value}` (body `{reason?}`) → 204
pub async fn remove_block(State(state): State<AppState>, method: Method, headers: HeaderMap, Path((kind, value)): Path<(String, String)>, body: Bytes) -> Result<StatusCode, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["reason"].as_str().map(str::to_string)).unwrap_or_default();
    let value = value.to_ascii_lowercase();
    let before: Option<(String, String)> = state
        .db
        .c()
        .query_row("SELECT note, created_by FROM blocklist WHERE kind = ?1 AND value = ?2", params![kind, value], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(db::internal)?;
    let n = state.db.c().execute("DELETE FROM blocklist WHERE kind = ?1 AND value = ?2", params![kind, value]).map_err(db::internal)?;
    op.change(
        &state,
        "blocklist.remove",
        "block",
        &format!("{kind}:{value}"),
        if n > 0 { "ok" } else { "not_found" },
        &reason,
        before.map(|(note, by)| json!({"kind": kind, "value": value, "note": note, "createdBy": by})),
        None,
    );
    if n == 0 {
        return Err(not_found("entry"));
    }
    Ok(StatusCode::NO_CONTENT)
}

/// `GET /op/v1/restrictions` → every restriction in one place: signup blocks, suspended organizations (with
/// who, when and why), suspended people (by their workspace admins), and organizations with a sending limit override.
pub async fn restrictions(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let blocks: Vec<Value> = entries(&state)?
        .into_iter()
        .filter(|e| matches!(e["kind"].as_str(), Some("email" | "domain")))
        .collect();
    let orgs: Vec<Value> = workspaces::all(&state.db)?
        .into_iter()
        .filter(|w| w.suspended())
        .map(|w| {
            let s = super::tenants::suspension(&state, &w);
            json!({"id": w.id, "name": w.name, "primaryDomain": w.primary_domain, "kind": if w.claim_expired() { "claim_expired" } else { "suspended" }, "suspension": s})
        })
        .collect();
    let people: Vec<Value> = {
        let c = state.db.c();
        let mut st = c.prepare("SELECT email, changed_at, changed_by FROM account_status WHERE suspended = 1 ORDER BY changed_at DESC").map_err(db::internal)?;
        let v = st
            .query_map([], |r| Ok(json!({"email": r.get::<_, String>(0)?, "suspendedAt": iso(r.get(1)?), "suspendedBy": r.get::<_, String>(2)?, "source": "workspace_admin"})))
            .map_err(db::internal)?
            .filter_map(Result::ok)
            .collect();
        v
    };
    let limits = super::limits::overrides(&state)?;
    Ok(Json(json!({"signupBlocks": blocks, "suspendedOrganizations": orgs, "suspendedPeople": people, "sendingLimitOverrides": limits})))
}

/* ---------------- settings ---------------- */

/// `GET /op/v1/settings`
pub async fn get_settings(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let s = &state.tenancy.settings;
    let o = &state.operator.settings;
    let operators: Vec<Value> = super::staff::all(&state.db)?
        .into_iter()
        .filter(|m| m.status == "active")
        .map(|m| json!({"email": m.email, "role": m.role.as_str(), "twoFactor": crate::security::two_factor_on(&state, &m.email).unwrap_or(false)}))
        .collect();
    Ok(Json(json!({
        "signupMode": {"effective": signup_mode(&state).as_str(), "environment": s.signup_mode.as_str(), "override": override_mode(&state).map(SignupMode::as_str)},
        "operators": operators,
        "operatorsSource": "staff",
        "auditRetentionMonths": super::audit_log::retention_months(&state),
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
    #[serde(default)]
    reason: String,
}

/// `PUT /op/v1/settings/signup-mode {mode: open|invite|closed|null}`
pub async fn put_signup_mode(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: ModeBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {mode, reason?}"))?;
    let before = json!({"effective": signup_mode(&state).as_str(), "override": override_mode(&state).map(SignupMode::as_str)});
    match b.mode.as_deref() {
        None => {
            state.db.c().execute("DELETE FROM platform_settings WHERE key = 'signup_mode'", []).map_err(db::internal)?;
        }
        Some(m) => {
            let Some(mode) = SignupMode::parse(m) else {
                op.change(&state, "settings.signup_mode", "settings", "signup_mode", "invalid_mode", &b.reason, Some(before), None);
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_mode", "mode must be open, invite or closed"));
            };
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
    let after = json!({"effective": signup_mode(&state).as_str(), "override": override_mode(&state).map(SignupMode::as_str)});
    op.change(&state, "settings.signup_mode", "settings", "signup_mode", "ok", &b.reason, Some(before), Some(after));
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
        "Hello,\n\nYou can now create your company's Compact workspace. Your one-time invite code is:\n\n    {code}\n\nStart here and enter the code on the first step (it works for 30 days):\n\n{link}\n"
    );
    signup::system_mail(state, to, "Your Compact invite code", &text, code).await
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
    op.record(&state, "invite.create", &format!("…{}", &code[code.len() - 4..]), "ok", to.as_deref().unwrap_or(""));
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
    op.record(&state, "invite.revoke", &id, if n > 0 { "ok" } else { "not_found" }, "");
    if n == 0 {
        return Err(not_found("unused invite code"));
    }
    Ok(StatusCode::NO_CONTENT)
}

