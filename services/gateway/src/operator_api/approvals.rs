//! Four-eyes approvals for the most destructive actions: deleting an
//! organization and transferring its ownership.
//!
//! A staff member with the action's permission requests it (with a reason);
//! a *different* staff member holding the same permission approves or rejects
//! it within 24 hours; on approval the gateway checks everything again and
//! carries the action out. The requester may cancel. Every step is audited
//! against the organization (so it shows on its timeline) with the approval id.

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{
    auth::{require, Op},
    err, iso, not_found,
    staff::{self, Perm},
};
use crate::{db, error::ApiError, AppState};

/// How long a request waits for a second person.
pub const TTL: i64 = 24 * 3600;

/// The actions that need two people: kind, the permission both need, label.
pub const KINDS: &[(&str, Perm, &str)] = &[
    ("workspace.delete", Perm::OrgsDelete, "Delete an organization"),
    ("workspace.transfer_ownership", Perm::OrgsTransfer, "Transfer an organization's ownership"),
];

fn kind_perm(kind: &str) -> Option<Perm> {
    KINDS.iter().find(|(k, _, _)| *k == kind).map(|(_, p, _)| *p)
}

fn kind_label(kind: &str) -> &'static str {
    KINDS.iter().find(|(k, _, _)| *k == kind).map(|(_, _, l)| *l).unwrap_or("")
}

#[derive(Debug, Clone)]
struct Approval {
    id: String,
    kind: String,
    target: String,
    target_name: String,
    params: Value,
    reason: String,
    requested_by: String,
    requested_role: String,
    requested_at: i64,
    expires_at: i64,
    status: String,
    decided_by: Option<String>,
    decided_role: Option<String>,
    decided_at: Option<i64>,
    decision_note: Option<String>,
    result: Option<Value>,
}

const COLS: &str = "id, kind, target, target_name, params, reason, requested_by, requested_role, requested_at, expires_at, status, decided_by, decided_role, decided_at, decision_note, result";

fn row(r: &rusqlite::Row) -> rusqlite::Result<Approval> {
    let parse = |s: Option<String>| s.and_then(|s| serde_json::from_str::<Value>(&s).ok());
    Ok(Approval {
        id: r.get(0)?,
        kind: r.get(1)?,
        target: r.get(2)?,
        target_name: r.get(3)?,
        params: parse(r.get(4)?).unwrap_or(Value::Null),
        reason: r.get(5)?,
        requested_by: r.get(6)?,
        requested_role: r.get(7)?,
        requested_at: r.get(8)?,
        expires_at: r.get(9)?,
        status: r.get(10)?,
        decided_by: r.get(11)?,
        decided_role: r.get(12)?,
        decided_at: r.get(13)?,
        decision_note: r.get(14)?,
        result: parse(r.get(15)?),
    })
}

/// Pending requests past their 24 hours become `expired` (on every read, and hourly).
pub fn expire(state: &AppState, now: i64) -> Result<usize, ApiError> {
    let ids: Vec<(String, String, String)> = {
        let c = state.db.c();
        let mut st = c.prepare("SELECT id, kind, target FROM approvals WHERE status = 'pending' AND expires_at <= ?1").map_err(db::internal)?;
        let v = st.query_map(params![now], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(db::internal)?.filter_map(Result::ok).collect();
        v
    };
    for (id, kind, target) in &ids {
        state.db.c().execute("UPDATE approvals SET status = 'expired' WHERE id = ?1 AND status = 'pending'", params![id]).map_err(db::internal)?;
        super::record_system(state, "approval.expire", "organization", target, "ok", &format!("approval {id}: {kind}"), Some(json!({"status": "pending"})), Some(json!({"status": "expired"})));
    }
    Ok(ids.len())
}

fn load(state: &AppState, id: &str) -> Result<Approval, ApiError> {
    expire(state, db::now())?;
    state
        .db
        .c()
        .query_row(&format!("SELECT {COLS} FROM approvals WHERE id = ?1"), params![id], row)
        .optional()
        .map_err(db::internal)?
        .ok_or_else(|| not_found("approval"))
}

/// Active staff other than `except` who hold `perm` and can sign in (two-step sign-in on).
fn approvers(state: &AppState, perm: Perm, except: &str) -> Result<Vec<String>, ApiError> {
    Ok(staff::all(&state.db)?
        .into_iter()
        .filter(|m| m.status == "active" && m.email != except && m.role.has(perm) && crate::security::two_factor_on(state, &m.email).unwrap_or(false))
        .map(|m| m.email)
        .collect())
}

fn to_json(state: &AppState, a: &Approval, viewer: Option<&Op>) -> Value {
    let perm = kind_perm(&a.kind);
    let can_decide = viewer.is_some_and(|op| a.status == "pending" && op.email != a.requested_by && perm.is_some_and(|p| op.can(p)));
    json!({
        "id": a.id, "kind": a.kind, "label": kind_label(&a.kind), "permission": perm.map(|p| p.as_str()),
        "target": {"type": "organization", "id": a.target, "name": a.target_name},
        "params": public_params(&a.kind, &a.params), "reason": a.reason,
        "requestedBy": a.requested_by, "requestedRole": a.requested_role, "requestedAt": iso(a.requested_at), "expiresAt": iso(a.expires_at),
        "status": a.status, "decidedBy": a.decided_by, "decidedRole": a.decided_role, "decidedAt": a.decided_at.map(iso),
        "decisionNote": a.decision_note, "result": a.result,
        "youCanDecide": can_decide, "youCanCancel": viewer.is_some_and(|op| a.status == "pending" && op.email == a.requested_by),
        "approversAvailable": perm.map(|p| approvers(state, p, &a.requested_by).map(|v| v.len()).unwrap_or(0)),
    })
}

/// What the request carries, shown to staff (the typed confirmation is not repeated).
fn public_params(kind: &str, p: &Value) -> Value {
    match kind {
        "workspace.transfer_ownership" => json!({"newOwner": p["email"], "previousOwner": p["previousOwner"]}),
        _ => json!({}),
    }
}

/// Create a request (the action's own handler has checked it). 409 `approval_pending` when one is already open.
pub fn request(state: &AppState, op: &Op, kind: &str, target: &str, target_name: &str, params_: Value, reason: &str) -> Result<Value, ApiError> {
    let reason = reason.trim();
    let detail = format!("{kind}: requested");
    let result = (|| {
        if reason.is_empty() || reason.chars().count() > 1000 {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why (up to 1,000 characters); the second approver reads it"));
        }
        expire(state, db::now())?;
        let open: Option<String> = state
            .db
            .c()
            .query_row("SELECT id FROM approvals WHERE kind = ?1 AND target = ?2 AND status = 'pending'", params![kind, target], |r| r.get(0))
            .optional()
            .map_err(db::internal)?;
        if let Some(id) = open {
            return Err(err(StatusCode::CONFLICT, "approval_pending", format!("approval {id} for this is already waiting")));
        }
        let id = crate::session::new_id().chars().filter(|c| c.is_ascii_alphanumeric()).take(16).collect::<String>();
        let now = db::now();
        state
            .db
            .c()
            .execute(
                "INSERT INTO approvals (id, kind, target, target_name, params, reason, requested_by, requested_role, requested_at, expires_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![id, kind, target, target_name, params_.to_string(), reason, op.email, op.role.as_str(), now, now + TTL],
            )
            .map_err(db::internal)?;
        Ok(id)
    })();
    let detail = match &result {
        Ok(id) => format!("approval {id}: {detail}"),
        Err(_) => detail,
    };
    op.change_detail(
        state,
        "approval.request",
        "organization",
        target,
        result.as_ref().map_or_else(|e| e.code, |_| "ok"),
        &detail,
        reason,
        None,
        Some(json!({"kind": kind, "status": "pending", "params": public_params(kind, &params_)})),
    );
    let id = result?;
    Ok(to_json(state, &load(state, &id)?, Some(op)))
}

/// The pending requests on one organization (its detail page shows them).
pub fn pending_for(state: &AppState, target: &str) -> Result<Vec<Value>, ApiError> {
    expire(state, db::now())?;
    let c = state.db.c();
    let mut st = c.prepare(&format!("SELECT {COLS} FROM approvals WHERE target = ?1 AND status = 'pending' ORDER BY requested_at")).map_err(db::internal)?;
    let list: Vec<Approval> = st.query_map(params![target], row).map_err(db::internal)?.filter_map(Result::ok).collect();
    drop(st);
    drop(c);
    Ok(list.iter().map(|a| json!({"id": a.id, "kind": a.kind, "label": kind_label(&a.kind), "requestedBy": a.requested_by, "expiresAt": iso(a.expires_at)})).collect())
}

/// `GET /op/v1/approvals?status=pending|approved|rejected|expired|cancelled|failed|all` (default pending) → `{approvals}`
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    expire(&state, db::now())?;
    let status = q.get("status").map(String::as_str).unwrap_or("pending");
    let rows: Vec<Approval> = {
        let c = state.db.c();
        let (sql, arg) = if status == "all" {
            (format!("SELECT {COLS} FROM approvals ORDER BY requested_at DESC LIMIT 500"), None)
        } else {
            (format!("SELECT {COLS} FROM approvals WHERE status = ?1 ORDER BY requested_at DESC LIMIT 500"), Some(status.to_string()))
        };
        let mut st = c.prepare(&sql).map_err(db::internal)?;
        let v = match arg {
            Some(a) => st.query_map(params![a], row).map_err(db::internal)?.filter_map(Result::ok).collect(),
            None => st.query_map([], row).map_err(db::internal)?.filter_map(Result::ok).collect(),
        };
        v
    };
    Ok(Json(json!({"approvals": rows.iter().map(|a| to_json(&state, a, Some(&op))).collect::<Vec<_>>(), "ttlSeconds": TTL})))
}

/// `GET /op/v1/approvals/{id}`
pub async fn detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    Ok(Json(json!({"approval": to_json(&state, &load(&state, &id)?, Some(&op))})))
}

fn note_of(body: &[u8]) -> String {
    serde_json::from_slice::<Value>(body).ok().and_then(|v| v["note"].as_str().map(|s| s.trim().chars().take(1000).collect())).unwrap_or_default()
}

/// Who may decide: not the requester, and holding the action's permission.
fn may_decide(op: &Op, a: &Approval) -> Result<(), ApiError> {
    if a.status == "expired" {
        return Err(err(StatusCode::CONFLICT, "approval_expired", "this request expired after 24 hours; ask again"));
    }
    if a.status != "pending" {
        return Err(err(StatusCode::CONFLICT, "not_pending", format!("this request is already {}", a.status)));
    }
    if op.email == a.requested_by {
        return Err(err(StatusCode::FORBIDDEN, "self_approval", "a different staff member must decide on your request"));
    }
    let perm = kind_perm(&a.kind).ok_or_else(|| err(StatusCode::CONFLICT, "unknown_kind", "unknown approval kind"))?;
    if !op.can(perm) {
        return Err(err(StatusCode::FORBIDDEN, "insufficient_role", format!("deciding on this needs the permission {}", perm.as_str())));
    }
    Ok(())
}

/// Move a pending request to `status` (only one decision wins).
fn decide(state: &AppState, op: &Op, id: &str, status: &str, note: &str) -> Result<bool, ApiError> {
    let n = state
        .db
        .c()
        .execute(
            "UPDATE approvals SET status = ?2, decided_by = ?3, decided_role = ?4, decided_at = ?5, decision_note = ?6 WHERE id = ?1 AND status = 'pending' AND expires_at > ?5",
            params![id, status, op.email, op.role.as_str(), db::now(), note],
        )
        .map_err(db::internal)?;
    Ok(n == 1)
}

/// `POST /op/v1/approvals/{id}/approve {note?}` → `{approval}`: a different staff member with the same permission
/// approves; the action runs at once (checked again). `approval.status` is then `approved` (with `result`) or
/// `failed` (with `result.error`). 403 `self_approval`, 403 `insufficient_role`, 409 `approval_expired`, 409 `not_pending`.
pub async fn approve(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let note = note_of(&body);
    let a = load(&state, &id)?;
    let checked = may_decide(&op, &a).and_then(|_| if decide(&state, &op, &id, "approved", &note)? { Ok(()) } else { Err(err(StatusCode::CONFLICT, "not_pending", "someone decided on this request a moment ago")) });
    op.change_detail(&state, "approval.approve", "organization", &a.target, checked.as_ref().map_or_else(|e| e.code, |_| "ok"), &format!("approval {id}: {}", a.kind), &note, Some(json!({"status": a.status})), Some(json!({"status": "approved"})));
    checked?;
    let before = super::tenants::snapshot(&state, &a.target);
    let outcome = match a.kind.as_str() {
        "workspace.delete" => super::tenants::execute_delete(&state, &a.requested_by, &op.email, &a.target, &a.params).await,
        "workspace.transfer_ownership" => super::tenants::execute_transfer(&state, &op.email, &a.target, &a.params).await,
        _ => Err(err(StatusCode::CONFLICT, "unknown_kind", "unknown approval kind")),
    };
    let (status, result) = match &outcome {
        Ok(v) => ("approved", v.clone()),
        Err(e) => ("failed", json!({"error": {"code": e.code, "message": e.message}})),
    };
    state.db.c().execute("UPDATE approvals SET status = ?2, result = ?3 WHERE id = ?1", params![id, status, result.to_string()]).map_err(db::internal)?;
    // The action itself, by the approver, with the requester and the request's reason.
    op.change_detail(
        &state,
        &a.kind,
        "organization",
        &a.target,
        outcome.as_ref().map_or_else(|e| e.code, |_| "ok"),
        &format!("approval {id}, requested by {}", a.requested_by),
        &a.reason,
        before,
        super::tenants::snapshot(&state, &a.target),
    );
    Ok(Json(json!({"approval": to_json(&state, &load(&state, &id)?, Some(&op))})))
}

/// `POST /op/v1/approvals/{id}/reject {note?}` → `{approval}` (same rules as approving).
pub async fn reject(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let note = note_of(&body);
    let a = load(&state, &id)?;
    let r = may_decide(&op, &a).and_then(|_| if decide(&state, &op, &id, "rejected", &note)? { Ok(()) } else { Err(err(StatusCode::CONFLICT, "not_pending", "someone decided on this request a moment ago")) });
    op.change_detail(&state, "approval.reject", "organization", &a.target, r.as_ref().map_or_else(|e| e.code, |_| "ok"), &format!("approval {id}: {}", a.kind), &note, Some(json!({"status": a.status})), Some(json!({"status": "rejected"})));
    r?;
    Ok(Json(json!({"approval": to_json(&state, &load(&state, &id)?, Some(&op))})))
}

/// `POST /op/v1/approvals/{id}/cancel` → `{approval}`: only the requester, while it is pending.
pub async fn cancel(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let a = load(&state, &id)?;
    let r = (|| {
        if op.email != a.requested_by {
            return Err(err(StatusCode::FORBIDDEN, "not_requester", "only the person who asked can cancel; others approve or reject"));
        }
        if a.status != "pending" {
            return Err(err(StatusCode::CONFLICT, "not_pending", format!("this request is already {}", a.status)));
        }
        let n = state.db.c().execute("UPDATE approvals SET status = 'cancelled', decided_by = ?2, decided_role = ?3, decided_at = ?4 WHERE id = ?1 AND status = 'pending'", params![id, op.email, op.role.as_str(), db::now()]).map_err(db::internal)?;
        if n == 0 {
            return Err(err(StatusCode::CONFLICT, "not_pending", "someone decided on this request a moment ago"));
        }
        Ok(())
    })();
    op.change_detail(&state, "approval.cancel", "organization", &a.target, r.as_ref().map_or_else(|e| e.code, |_| "ok"), &format!("approval {id}: {}", a.kind), "", Some(json!({"status": a.status})), Some(json!({"status": "cancelled"})));
    r?;
    Ok(Json(json!({"approval": to_json(&state, &load(&state, &id)?, Some(&op))})))
}
