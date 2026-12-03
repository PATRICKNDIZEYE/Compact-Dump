//! Suppressions: recipients an organization must not send to.
//!
//! Reasons: `hard_bounce` (added automatically when the engine reports that
//! the address or its domain does not exist), `complaint` (added
//! automatically from a feedback-loop spam complaint that names the
//! recipient), `manual` (staff). Every mail an organization submits through
//! the gateway (web app, API) is checked: a message to a suppressed address is
//! refused with 422 `recipient_suppressed` before it reaches the engine. Mail
//! apps that send by SMTP straight to the engine are not checked (see
//! CONTRACT.md).

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found};
use crate::{db, error::ApiError, workspaces, AppState};

pub const REASONS: [&str; 3] = ["hard_bounce", "complaint", "manual"];

fn valid_address(a: &str) -> bool {
    a.split_once('@').is_some_and(|(l, d)| !l.is_empty() && !l.contains(char::is_whitespace) && crate::domains_setup::valid_domain(d))
}

/// Add a suppression the gateway found by itself (an existing one is kept as it is).
pub fn auto(state: &AppState, ws: &str, address: &str, reason: &str, detail: &str) -> Result<bool, ApiError> {
    let address = address.trim().to_ascii_lowercase();
    if !valid_address(&address) {
        return Ok(false);
    }
    let n = state
        .db
        .c()
        .execute(
            "INSERT OR IGNORE INTO suppressions (workspace_id, address, reason, detail, created_by, created_at) VALUES (?1, ?2, ?3, ?4, 'system', ?5)",
            params![ws, address, reason, detail.chars().take(300).collect::<String>(), db::now()],
        )
        .map_err(db::internal)?;
    if n == 1 {
        super::record_system(state, "suppression.add", "suppression", &format!("{ws}:{address}"), "ok", detail, None, Some(json!({"reason": reason})));
    }
    Ok(n == 1)
}

pub fn count(state: &AppState, ws: &str) -> Result<i64, ApiError> {
    state.db.c().query_row("SELECT COUNT(*) FROM suppressions WHERE workspace_id = ?1", params![ws], |r| r.get(0)).map_err(db::internal)
}

/// Which of `addresses` the organization must not send to.
pub fn suppressed(state: &AppState, ws: &str, addresses: &[String]) -> Result<Vec<String>, ApiError> {
    let c = state.db.c();
    let mut st = c.prepare_cached("SELECT 1 FROM suppressions WHERE workspace_id = ?1 AND address = ?2").map_err(db::internal)?;
    let mut out = Vec::new();
    for a in addresses {
        let a = a.trim().to_ascii_lowercase();
        if st.query_row(params![ws, a], |_| Ok(())).optional().map_err(db::internal)?.is_some() && !out.contains(&a) {
            out.push(a);
        }
    }
    Ok(out)
}

/// `GET /op/v1/suppressions?workspace=&reason=&q=&limit=&offset=` → `{total, counts, suppressions}`
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let names: HashMap<String, (String, String)> = workspaces::all(&state.db)?.into_iter().map(|w| (w.id.clone(), (w.name, w.primary_domain))).collect();
    let want = |k: &str| q.get(k).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let (ws, reason, needle) = (want("workspace"), want("reason"), want("q").map(|s| s.to_ascii_lowercase()));
    let rows: Vec<(String, String, String, String, String, i64)> = {
        let c = state.db.c();
        let mut st = c.prepare("SELECT workspace_id, address, reason, detail, created_by, created_at FROM suppressions ORDER BY created_at DESC").map_err(db::internal)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))).map_err(db::internal)?.filter_map(Result::ok).collect();
        v
    };
    let mut counts: HashMap<String, usize> = HashMap::new();
    let mut out = Vec::new();
    for (w, a, r, d, by, at) in rows {
        if ws.as_ref().is_some_and(|x| *x != w) {
            continue;
        }
        *counts.entry(r.clone()).or_default() += 1;
        if reason.as_ref().is_some_and(|x| *x != r) || needle.as_ref().is_some_and(|n| !a.contains(n.as_str())) {
            continue;
        }
        let org = names.get(&w).map(|(n, d)| json!({"id": w, "name": n, "primaryDomain": d})).unwrap_or(json!({"id": w}));
        out.push(json!({"workspaceId": w, "organization": org, "address": a, "reason": r, "detail": d, "createdBy": by, "createdAt": iso(at)}));
    }
    let limit = q.get("limit").and_then(|l| l.parse::<usize>().ok()).unwrap_or(100).clamp(1, 1000);
    let offset = q.get("offset").and_then(|l| l.parse::<usize>().ok()).unwrap_or(0);
    let total = out.len();
    Ok(Json(json!({"total": total, "counts": counts, "suppressions": out.into_iter().skip(offset).take(limit).collect::<Vec<_>>(),
        "enforcement": "checked on every message submitted through the gateway (web app and API); mail apps sending by SMTP straight to the mail engine are not checked"})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddBody {
    workspace_id: String,
    address: String,
    #[serde(default)]
    reason: String,
}

/// `POST /op/v1/suppressions {workspaceId, address, reason}` → 201 `{suppression}` (reason `manual`; `reason` is why).
pub async fn add(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: AddBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {workspaceId, address, reason}"))?;
    let address = b.address.trim().to_ascii_lowercase();
    let target = format!("{}:{address}", b.workspace_id);
    let result = (|| {
        workspaces::get(&state.db, &b.workspace_id)?.ok_or_else(|| not_found("workspace"))?;
        if !valid_address(&address) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_address", "not an email address"));
        }
        if b.reason.trim().is_empty() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why this address is suppressed"));
        }
        let n = state
            .db
            .c()
            .execute(
                "INSERT OR IGNORE INTO suppressions (workspace_id, address, reason, detail, created_by, created_at) VALUES (?1, ?2, 'manual', ?3, ?4, ?5)",
                params![b.workspace_id, address, b.reason.trim().chars().take(300).collect::<String>(), op.email, db::now()],
            )
            .map_err(db::internal)?;
        if n == 0 {
            return Err(err(StatusCode::CONFLICT, "already_suppressed", "this address is already suppressed for this organization"));
        }
        Ok(())
    })();
    op.change(&state, "suppression.add", "suppression", &target, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &b.reason, None, Some(json!({"reason": "manual"})));
    result?;
    Ok((StatusCode::CREATED, Json(json!({"suppression": {"workspaceId": b.workspace_id, "address": address, "reason": "manual", "detail": b.reason.trim(), "createdBy": op.email}}))))
}

/// `DELETE /op/v1/suppressions/{workspace}/{address}` with `{reason}` → 204. A reason is required; for a
/// spam complaint it should say how the recipient asked for mail again.
pub async fn remove(State(state): State<AppState>, method: Method, headers: HeaderMap, Path((ws, address)): Path<(String, String)>, body: Bytes) -> Result<StatusCode, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["reason"].as_str().map(|s| s.trim().to_string())).unwrap_or_default();
    let address = address.trim().to_ascii_lowercase();
    let before: Option<(String, String, String)> = state
        .db
        .c()
        .query_row("SELECT reason, detail, created_by FROM suppressions WHERE workspace_id = ?1 AND address = ?2", params![ws, address], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .optional()
        .map_err(db::internal)?;
    let result = (|| {
        if before.is_none() {
            return Err(not_found("suppression"));
        }
        if reason.is_empty() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why this address may receive mail again"));
        }
        state.db.c().execute("DELETE FROM suppressions WHERE workspace_id = ?1 AND address = ?2", params![ws, address]).map_err(db::internal)?;
        Ok(())
    })();
    op.change(
        &state,
        "suppression.remove",
        "suppression",
        &format!("{ws}:{address}"),
        result.as_ref().map_or_else(|e| e.code, |_| "ok"),
        &reason,
        before.map(|(r, d, by)| json!({"reason": r, "detail": d, "createdBy": by})),
        None,
    );
    result?;
    Ok(StatusCode::NO_CONTENT)
}
