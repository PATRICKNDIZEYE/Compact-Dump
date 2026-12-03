//! Workspaces: the list, a detail page's data, the timeline, internal notes,
//! and the operator actions (suspend, restore, extend a claim, reset the
//! owner's access, transfer ownership, soft-delete with a 30-day purge, undelete).

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    response::Response,
    Json,
};
use rusqlite::params;
use serde::Deserialize;
use serde_json::{json, Value};

use super::{auth::{require, Op}, csv_response, err, iso, not_found, record_system};
use crate::{
    admin::{self, domain_of},
    db,
    domains_setup,
    error::ApiError,
    stalwart::ManagedAccount,
    workspaces::{self, Role, Workspace},
    AppState,
};

/// How long a soft-deleted workspace can be restored.
pub const PURGE_DAYS: i64 = 30;

fn get_ws(state: &AppState, id: &str) -> Result<Workspace, ApiError> {
    workspaces::get(&state.db, id)?.ok_or_else(|| not_found("workspace"))
}

/// The people of a workspace: mailboxes on its domains, without the DMARC
/// report mailbox, privileged accounts and the system mailbox.
pub fn people_of<'a>(state: &AppState, accounts: &'a [ManagedAccount], ws: &Workspace) -> Vec<&'a ManagedAccount> {
    let domains = domains_setup::workspace_domains(state, &ws.primary_domain);
    let system = state.tenancy.settings.system_from.clone().unwrap_or_default();
    accounts
        .iter()
        .filter(|a| domains.iter().any(|d| d == domain_of(&a.email)) && !admin::is_hidden(state, a) && !a.email.starts_with("dmarc@") && a.email != system)
        .collect()
}

pub fn last_activity(state: &AppState, ws: &Workspace) -> Option<i64> {
    let c = state.db.c();
    let audit: Option<i64> = c.query_row("SELECT MAX(ts) FROM audit_events WHERE workspace = ?1", params![ws.id], |r| r.get(0)).ok().flatten();
    let signin: Option<i64> = c
        .query_row("SELECT MAX(ts) FROM signins WHERE email LIKE ?1", params![format!("%@{}", ws.primary_domain)], |r| r.get(0))
        .ok()
        .flatten();
    audit.max(signin).or(Some(ws.created_at))
}

fn sent_since(state: &AppState, ws: &str, days: i64) -> i64 {
    let since = db::now() / 86_400 - days + 1;
    state
        .db
        .c()
        .query_row("SELECT COALESCE(SUM(sent), 0) FROM mail_volume WHERE workspace_id = ?1 AND day >= ?2", params![ws, since], |r| r.get(0))
        .unwrap_or(0)
}

/// `active`, `suspended`, `claim_expired`, `deleted`.
pub fn status_of(ws: &Workspace) -> &'static str {
    if ws.deleted() {
        "deleted"
    } else if ws.claim_expired() {
        "claim_expired"
    } else if ws.suspended() {
        "suspended"
    } else {
        "active"
    }
}

/// Who suspended the workspace, when and why (null when it is not suspended).
pub fn suspension(state: &AppState, ws: &Workspace) -> Value {
    if !ws.suspended() {
        return Value::Null;
    }
    let row: Option<(Option<i64>, Option<String>, Option<String>)> = state
        .db
        .c()
        .query_row("SELECT suspended_at, suspended_by, suspend_reason FROM workspaces WHERE id = ?1", params![ws.id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .ok();
    match row {
        Some((at, by, reason)) => {
            let reason = reason.or_else(|| ws.claim_expired().then(|| "The unproven domain claim lapsed.".to_string()));
            json!({"at": at.map(iso), "by": by, "reason": reason})
        }
        None => Value::Null,
    }
}

fn row_json(state: &AppState, ws: &Workspace, people: &[&ManagedAccount]) -> Value {
    let ob = workspaces::onboarding_json(state, ws, Role::Owner);
    let mut v = workspaces::workspace_json(ws);
    v["status"] = json!(status_of(ws));
    v["domain"] = ob["domain"].clone();
    v["domain"]["proof"] = json!(ws.domain_proof.as_deref().unwrap_or(if ws.domain_pending() { "pending" } else { "legacy" }));
    v["claim"] = workspaces::claim_json(ws);
    v["contact"] = json!(ws.contact_email);
    v["users"] = json!(people.len());
    v["storageBytes"] = json!(people.iter().map(|a| a.used_bytes.unwrap_or(0)).sum::<u64>());
    v["lastActivityAt"] = json!(last_activity(state, ws).map(iso));
    v["deletedAt"] = json!(ws.deleted_at.map(iso));
    v["purgeAfter"] = json!(ws.purge_after.map(iso));
    v["companySize"] = ws.profile["size"].clone();
    v["suspension"] = suspension(state, ws);
    v
}

fn list_rows(state: &AppState, accounts: &[ManagedAccount], q: &HashMap<String, String>) -> Result<Vec<Value>, ApiError> {
    let status = q.get("status").map(String::as_str).filter(|s| !s.is_empty());
    let needle = q.get("q").map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty());
    let mut out = Vec::new();
    for ws in workspaces::all(&state.db)? {
        let people = people_of(state, accounts, &ws);
        let v = row_json(state, &ws, &people);
        if status.is_some_and(|s| v["status"] != s && !(s == "pending" && ws.domain_pending())) {
            continue;
        }
        if let Some(n) = &needle {
            let hay = format!("{} {} {} {}", ws.name, ws.primary_domain, ws.owner, ws.contact_email.as_deref().unwrap_or("")).to_ascii_lowercase();
            if !hay.contains(n.as_str()) {
                continue;
            }
        }
        out.push(v);
    }
    Ok(out)
}

/// `GET /op/v1/workspaces?status=active|suspended|claim_expired|deleted|pending&q=`
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let accounts = admin::stalwart(&state).list_managed().await?;
    let rows = list_rows(&state, &accounts, &q)?;
    Ok(Json(json!({"total": rows.len(), "workspaces": rows})))
}

/// `GET /op/v1/workspaces.csv`
pub async fn csv(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Response, ApiError> {
    let op = require(&state, &method, &headers)?;
    let accounts = admin::stalwart(&state).list_managed().await?;
    let rows = list_rows(&state, &accounts, &q)?;
    op.record(&state, "workspaces.export", "", "ok", &format!("{} rows", rows.len()));
    let s = |v: &Value| match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let out = rows
        .iter()
        .map(|r| vec![s(&r["id"]), s(&r["name"]), s(&r["primaryDomain"]), s(&r["domain"]["proof"]), s(&r["domain"]["status"]), s(&r["owner"]), s(&r["contact"]), s(&r["plan"]), s(&r["users"]), s(&r["storageBytes"]), s(&r["createdAt"]), s(&r["lastActivityAt"]), s(&r["status"])])
        .collect();
    Ok(csv_response("fllare-workspaces.csv", &["id", "name", "domain", "proof", "domain_status", "owner", "contact", "plan", "users", "storage_bytes", "created_at", "last_activity_at", "status"], out))
}

/// A workspace's domains: the primary (operator-provisioned ones have no row) and every added domain, with
/// their DNS records' state and deliverability regressions.
pub fn domains_json(state: &AppState, ws: &Workspace) -> Result<Vec<Value>, ApiError> {
    let mut domains = Vec::new();
    let rows = domains_setup::rows(&state.db, &ws.primary_domain)?;
    if !rows.iter().any(|r| r.domain == ws.primary_domain) {
        domains.push(json!({"domain": ws.primary_domain, "primary": true, "verified": true, "status": "live", "provisioned": true,
            "records": {"ok": null, "total": null, "list": []}, "mxLiveAt": null, "checkedAt": null,
            "deliverability": {"regressions": crate::deliverability::regressions(state, &ws.primary_domain)?}}));
    }
    for r in rows {
        let rep: Option<Value> = r.last_report.as_deref().and_then(|s| serde_json::from_str(s).ok());
        let recs = rep.as_ref().and_then(|x| x["records"].as_array()).cloned().unwrap_or_default();
        let req: Vec<&Value> = recs.iter().filter(|x| x["required"] == true).collect();
        domains.push(json!({
            "domain": r.domain, "primary": r.domain == ws.primary_domain, "verified": r.verified_at.is_some(),
            "verifiedAt": r.verified_at.map(iso), "addedAt": iso(r.added_at), "checkedAt": r.last_check_at.map(iso),
            "status": rep.as_ref().map_or(json!("pending"), |x| x["status"].clone()), "registrar": rep.as_ref().and_then(|x| x["registrar"]["name"].as_str().map(str::to_string)),
            "records": {"ok": req.iter().filter(|x| x["status"] == "ok").count(), "total": req.len(), "list": recs.iter().map(|x| json!({"id": x["id"], "type": x["type"], "name": x["name"], "status": x["status"], "required": x["required"]})).collect::<Vec<_>>()},
            "mxLiveAt": r.mx_live_at.map(iso),
            "deliverability": {"regressions": crate::deliverability::regressions(state, &r.domain)?},
        }));
    }
    Ok(domains)
}

/// `GET /op/v1/workspaces/{id}`
pub async fn detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let ws = get_ws(&state, &id)?;
    let accounts = admin::stalwart(&state).list_managed().await?;
    let people = people_of(&state, &accounts, &ws);
    let mut v = row_json(&state, &ws, &people);
    v["profile"] = ws.profile.clone();
    let domains = domains_json(&state, &ws)?;
    v["domains"] = json!(domains);
    v["people"] = json!(people
        .iter()
        .map(|a| json!({
            "email": a.email, "name": a.display_name, "role": workspaces::role_in(&state, &ws, &a.email).as_str(),
            "usedBytes": a.used_bytes, "quotaBytes": a.quota_bytes, "suspended": state.db.suspended(&a.email).unwrap_or(false),
            "twoFactor": crate::security::two_factor_on(&state, &a.email).unwrap_or(false), "createdAt": a.created_at,
        }))
        .collect::<Vec<_>>());
    v["usage"] = json!({
        "users": people.len(), "storageBytes": people.iter().map(|a| a.used_bytes.unwrap_or(0)).sum::<u64>(),
        "quotaBytes": people.iter().map(|a| a.quota_bytes.unwrap_or(0)).sum::<u64>(),
        "sent24h": sent_since(&state, &ws.id, 1), "sent30d": sent_since(&state, &ws.id, 30),
    });
    v["signup"] = crate::signup::operator_rows(&state)?.into_iter().find(|r| r["workspaceId"] == ws.id.as_str()).unwrap_or(Value::Null);
    let notes: i64 = state.db.c().query_row("SELECT COUNT(*) FROM operator_notes WHERE workspace_id = ?1", params![ws.id], |r| r.get(0)).unwrap_or(0);
    v["notes"] = json!(notes);
    v["sendingLimit"] = super::limits::org_json(&state, &ws)?;
    v["mail"] = super::mailhealth::org_summary(&state, &ws.id, 30)?;
    v["suppressions"] = json!(super::suppressions::count(&state, &ws.id)?);
    v["openAbuseCases"] = json!(super::abuse::open_count(&state, &ws.id)?);
    v["pendingApprovals"] = json!(super::approvals::pending_for(&state, &ws.id)?);
    Ok(Json(v))
}

/// `GET /op/v1/workspaces/{id}/timeline?limit=`: signup steps, domain events, workspace events and operator actions, newest first.
pub async fn timeline(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let ws = get_ws(&state, &id)?;
    let limit = q.get("limit").and_then(|l| l.parse::<usize>().ok()).unwrap_or(200).clamp(1, 1000);
    let mut items: Vec<(i64, Value)> = Vec::new();
    {
        let c = state.db.c();
        let mut st = c
            .prepare("SELECT ts, actor, action, target, result FROM audit_events WHERE workspace = ?1 ORDER BY id DESC LIMIT 1000")
            .map_err(db::internal)?;
        let rows = st
            .query_map(params![ws.id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?)))
            .map_err(db::internal)?;
        for (ts, actor, action, target, result) in rows.filter_map(Result::ok) {
            let kind = if action.starts_with("signup.") || action == "legal.accept" { "signup" } else if action.starts_with("domain.") { "domain" } else { "workspace" };
            items.push((ts, json!({"at": iso(ts), "kind": kind, "actor": actor, "action": action, "target": target, "result": result})));
        }
        let mut st = c
            .prepare("SELECT ts, operator, action, target, result, detail FROM platform_audit WHERE action <> 'request' AND (target = ?1 OR target = ?2) ORDER BY id DESC LIMIT 1000")
            .map_err(db::internal)?;
        let rows = st
            .query_map(params![ws.id, ws.primary_domain], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, String>(4)?, r.get::<_, String>(5)?)))
            .map_err(db::internal)?;
        for (ts, op, action, target, result, detail) in rows.filter_map(Result::ok) {
            items.push((ts, json!({"at": iso(ts), "kind": "operator", "actor": op, "action": action, "target": target, "result": result, "detail": detail})));
        }
    }
    // The signup's own steps (from the draft: started, confirmed).
    if let Some(s) = crate::signup::operator_rows(&state)?.into_iter().find(|r| r["workspaceId"] == ws.id.as_str()) {
        if let Some(t) = s["createdTs"].as_i64() {
            items.push((t, json!({"at": iso(t), "kind": "signup", "actor": s["contact"], "action": "signup.started", "target": s["contact"], "result": "ok"})));
        }
        if let Some(t) = s["verifiedTs"].as_i64() {
            items.push((t, json!({"at": iso(t), "kind": "signup", "actor": s["contact"], "action": "signup.email_confirmed", "target": s["contact"], "result": "ok"})));
        }
    }
    items.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(Json(json!({"events": items.into_iter().take(limit).map(|(_, v)| v).collect::<Vec<_>>()})))
}

/// `GET /op/v1/workspaces/{id}/notes`
pub async fn notes(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let ws = get_ws(&state, &id)?;
    Ok(Json(json!({"notes": notes_of(&state, &ws.id)?})))
}

fn notes_of(state: &AppState, ws: &str) -> Result<Vec<Value>, ApiError> {
    let c = state.db.c();
    let mut st = c.prepare("SELECT id, author, text, created_at FROM operator_notes WHERE workspace_id = ?1 ORDER BY id DESC").map_err(db::internal)?;
    let v = st
        .query_map(params![ws], |r| Ok(json!({"id": r.get::<_, i64>(0)?, "author": r.get::<_, String>(1)?, "text": r.get::<_, String>(2)?, "createdAt": iso(r.get(3)?)})))
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(v)
}

#[derive(Deserialize)]
struct NoteBody {
    text: String,
}

/// `POST /op/v1/workspaces/{id}/notes {text}` → 201 `{notes}` (internal; never shown to the customer).
pub async fn add_note(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let ws = get_ws(&state, &id)?;
    let b: NoteBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {text}"))?;
    let text = b.text.trim();
    if text.is_empty() || text.chars().count() > 4000 {
        return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_note", "write 1 to 4,000 characters"));
    }
    state
        .db
        .c()
        .execute("INSERT INTO operator_notes (workspace_id, author, text, created_at) VALUES (?1, ?2, ?3, ?4)", params![ws.id, op.email, text, db::now()])
        .map_err(db::internal)?;
    op.record(&state, "workspace.note", &ws.id, "ok", "");
    Ok((StatusCode::CREATED, Json(json!({"notes": notes_of(&state, &ws.id)?}))))
}

fn end_sessions(state: &AppState, ws: &Workspace) -> usize {
    let domains = domains_setup::workspace_domains(state, &ws.primary_domain);
    let mut ended = 0;
    for s in state.sessions.list(|e| domains.iter().any(|d| d == domain_of(e))) {
        if state.sessions.remove_handle(&s.handle, |_| true).is_some() {
            ended += 1;
        }
    }
    ended
}

fn own(op: &Op, ws: &Workspace) -> Result<(), ApiError> {
    if domain_of(&op.email) == ws.primary_domain {
        return Err(err(StatusCode::BAD_REQUEST, "own_workspace", "you cannot do this to your own workspace"));
    }
    Ok(())
}

/// The state an action changes (the audit trail's before and after).
pub fn snapshot(state: &AppState, id: &str) -> Option<Value> {
    let ws = workspaces::get(&state.db, id).ok().flatten()?;
    let mut v = json!({"status": status_of(&ws), "owner": ws.owner});
    if let Some(s) = suspension(state, &ws).as_object() {
        v["suspendReason"] = s.get("reason").cloned().unwrap_or(Value::Null);
    }
    if ws.domain_pending() {
        v["claimExpiresAt"] = json!(ws.claim_expires_at.map(iso));
    }
    Some(v)
}

/// An action on one workspace: run it, audit it with the state before and after (platform trail, and the
/// workspace's own trail), answer the fresh workspace.
async fn act<F>(state: &AppState, op: &Op, id: &str, action: &str, detail: &str, reason: &str, f: F) -> Result<Json<Value>, ApiError>
where
    F: AsyncFnOnce(Workspace) -> Result<Value, ApiError>,
{
    let before = snapshot(state, id);
    let result = match get_ws(state, id) {
        Ok(ws) => f(ws).await,
        Err(e) => Err(e),
    };
    op.change_detail(state, action, "organization", id, result.as_ref().map_or_else(|e| e.code, |_| "ok"), detail, reason, before, snapshot(state, id));
    if result.is_ok() {
        crate::security::record_in(state, Some(id), &format!("operator:{}", op.email), action, id, "ok", &op.ip);
    }
    let extra = result?;
    let ws = get_ws(state, id)?;
    let mut v = json!({"workspace": workspaces::workspace_json(&ws)});
    v["workspace"]["status"] = json!(status_of(&ws));
    if let (Some(o), Some(e)) = (v.as_object_mut(), extra.as_object()) {
        for (k, x) in e {
            o.insert(k.clone(), x.clone());
        }
    }
    Ok(Json(v))
}

fn reason_of(body: &[u8]) -> String {
    serde_json::from_slice::<Value>(body).ok().and_then(|v| v["reason"].as_str().map(|s| s.trim().to_string())).unwrap_or_default()
}

/// `POST /op/v1/workspaces/{id}/suspend {reason}`: every session ends; sign-in answers 403 `workspace_suspended`;
/// mail keeps arriving. The reason is required and stored on the workspace with who and when.
pub async fn suspend(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = reason_of(&body);
    act(&state, &op, &id, "workspace.suspend", "", &reason, async |ws: Workspace| {
        own(&op, &ws)?;
        if ws.deleted() {
            return Err(err(StatusCode::CONFLICT, "workspace_deleted", "this workspace is deleted"));
        }
        if reason.is_empty() || reason.chars().count() > 1000 {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why the organization is suspended (up to 1,000 characters)"));
        }
        let now = db::now();
        workspaces::set_status(&state.db, &ws.id, "suspended", &op.email, now)?;
        state.db.c().execute("UPDATE workspaces SET suspend_reason = ?2 WHERE id = ?1", params![ws.id, reason]).map_err(db::internal)?;
        Ok(json!({"sessionsEnded": end_sessions(&state, &ws)}))
    })
    .await
}

/// `POST /op/v1/workspaces/{id}/restore {reason?}`: undo a suspension (a lapsed claim needs `extend-claim`).
pub async fn restore(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = reason_of(&body);
    act(&state, &op, &id, "workspace.restore", "", &reason, async |ws: Workspace| {
        if ws.deleted() {
            return Err(err(StatusCode::CONFLICT, "workspace_deleted", "this workspace is deleted; undelete it instead"));
        }
        if ws.claim_expired() {
            return Err(err(StatusCode::CONFLICT, "claim_expired", "this workspace closed because its domain claim lapsed; extend the claim instead"));
        }
        workspaces::set_status(&state.db, &ws.id, "active", &op.email, db::now())?;
        state.db.c().execute("UPDATE workspaces SET suspend_reason = NULL WHERE id = ?1", params![ws.id]).map_err(db::internal)?;
        Ok(json!({}))
    })
    .await
}

#[derive(Deserialize)]
struct ExtendBody {
    days: i64,
    #[serde(default)]
    reason: String,
}

/// `POST /op/v1/workspaces/{id}/extend-claim {days: 1..60}`: move an unproven claim's deadline (reopens a lapsed one).
pub async fn extend_claim(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: ExtendBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {days}"))?;
    act(&state, &op, &id, "workspace.extend_claim", &format!("{} days", b.days), &b.reason, async |ws: Workspace| {
        if !(1..=60).contains(&b.days) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_days", "extend by 1 to 60 days"));
        }
        if !ws.domain_pending() {
            return Err(err(StatusCode::CONFLICT, "no_pending_claim", "this workspace's domain is not an unproven claim"));
        }
        let now = db::now();
        let until = ws.claim_expires_at.unwrap_or(now).max(now) + b.days * 86_400;
        workspaces::extend_claim(&state.db, &ws.id, until)?;
        Ok(json!({"claimExpiresAt": iso(until)}))
    })
    .await
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ResetBody {
    #[serde(default)]
    reset_two_factor: bool,
    #[serde(default)]
    reason: String,
}

/// `POST /op/v1/workspaces/{id}/reset-owner-access {resetTwoFactor?}`: end the
/// owner's sessions and email a 7-day link to choose a new password to the
/// owner's contact address (the mailbox when there is none).
pub async fn reset_owner_access(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: ResetBody = if body.is_empty() { ResetBody::default() } else { serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {resetTwoFactor?}"))? };
    act(&state, &op, &id, "workspace.reset_owner_access", if b.reset_two_factor { "with two-step reset" } else { "" }, &b.reason, async |ws: Workspace| {
        if ws.deleted() || ws.suspended() {
            return Err(err(StatusCode::CONFLICT, "workspace_closed", "restore the workspace first"));
        }
        let owner = ws.owner.clone();
        let to = crate::signup::contact_of(&state.db, &owner).or(ws.contact_email.clone()).unwrap_or_else(|| owner.clone());
        if b.reset_two_factor {
            state.db.mfa_clear(&owner)?;
            state.db.set_recovery_codes(&owner, &[])?;
            if let Err(e) = crate::security::sync_credentials(&state, &owner).await {
                tracing::warn!(error = %e.message, "could not resync the owner's credentials");
            }
        }
        state.sessions.remove_by_email(&owner);
        let link = crate::signup::password_link(&state, &ws.id, &owner, &format!("operator:{}", op.email))?;
        let text = format!(
            "Hello,\n\nThe Compact team reset access to {owner}, the owner account of \"{name}\", as you asked.\n\nChoose a new password here (the link works for 7 days):\n\n{link}\n\n{tf}If you did not ask for this, reply to this email at once.\n",
            name = ws.name,
            tf = if b.reset_two_factor { "Two-step sign-in was turned off; turn it on again in Settings › Security after signing in.\n\n" } else { "" },
        );
        let delivery = crate::signup::system_mail(&state, &to, "Reset your Compact access", &text, &link).await?;
        Ok(json!({"sentTo": to, "delivery": delivery, "twoFactorReset": b.reset_two_factor}))
    })
    .await
}

#[derive(Deserialize)]
struct TransferBody {
    email: String,
    #[serde(default)]
    reason: String,
}

fn check_transfer(ws: &Workspace, email: &str, members: &[&ManagedAccount]) -> Result<(), ApiError> {
    if ws.deleted() {
        return Err(err(StatusCode::CONFLICT, "workspace_deleted", "this workspace is deleted"));
    }
    if email == ws.owner {
        return Err(err(StatusCode::CONFLICT, "already_owner", "that person already owns the workspace"));
    }
    if !members.iter().any(|a| a.email == email) {
        return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "not_a_member", "the new owner must already have a mailbox in this workspace"));
    }
    Ok(())
}

/// `POST /op/v1/workspaces/{id}/transfer-ownership {email, reason}` → 202 `{approval}`. Four-eyes: the
/// transfer happens when a different staff member with the same permission approves it (within 24 hours).
pub async fn request_transfer(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: TransferBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {email, reason}"))?;
    let email = b.email.trim().to_ascii_lowercase();
    let checked = async {
        let ws = get_ws(&state, &id)?;
        let accounts = admin::stalwart(&state).list_managed().await?;
        check_transfer(&ws, &email, &people_of(&state, &accounts, &ws))?;
        Ok::<Workspace, ApiError>(ws)
    }
    .await;
    let ws = match checked {
        Ok(ws) => ws,
        Err(e) => {
            op.change(&state, "approval.request", "organization", &id, e.code, &b.reason, None, None);
            return Err(e);
        }
    };
    let a = super::approvals::request(&state, &op, "workspace.transfer_ownership", &ws.id, &ws.name, json!({"email": email, "previousOwner": ws.owner}), &b.reason)?;
    Ok((StatusCode::ACCEPTED, Json(json!({"approval": a}))))
}

/// Carry out an approved transfer (checked again: things may have changed since the request).
pub async fn execute_transfer(state: &AppState, by: &str, id: &str, params_: &Value) -> Result<Value, ApiError> {
    let email = params_["email"].as_str().unwrap_or("").to_string();
    let ws = get_ws(state, id)?;
    let accounts = admin::stalwart(state).list_managed().await?;
    check_transfer(&ws, &email, &people_of(state, &accounts, &ws))?;
    let now = db::now();
    workspaces::set_role(&state.db, &ws.id, &ws.owner, Role::Admin, by, now)?;
    workspaces::set_role(&state.db, &ws.id, &email, Role::Owner, by, now)?;
    state.db.c().execute("UPDATE workspaces SET owner = ?2 WHERE id = ?1", params![ws.id, email]).map_err(db::internal)?;
    crate::security::record_in(state, Some(&ws.id), &format!("operator:{by}"), "workspace.transfer_ownership", &ws.id, "ok", "");
    Ok(json!({"previousOwner": ws.owner, "owner": email}))
}

fn check_delete(op_email: &str, ws: &Workspace, confirm: &str) -> Result<(), ApiError> {
    if domain_of(op_email) == ws.primary_domain {
        return Err(err(StatusCode::BAD_REQUEST, "own_workspace", "you cannot do this to your own workspace"));
    }
    if ws.source == "bootstrap" {
        return Err(err(StatusCode::BAD_REQUEST, "bootstrap_workspace", "the server's own workspace (FLLARE_ORG_ADMINS) cannot be deleted here"));
    }
    if ws.deleted() {
        return Err(err(StatusCode::CONFLICT, "workspace_deleted", "this workspace is already deleted"));
    }
    if confirm != ws.name {
        return Err(err(StatusCode::BAD_REQUEST, "confirm_mismatch", "x-fllare-confirm must be the workspace's exact name"));
    }
    Ok(())
}

/// `DELETE /op/v1/workspaces/{id}` with `x-fllare-confirm: <workspace name>` and body `{reason}` → 202
/// `{approval}`. Four-eyes: the soft-delete happens when a different staff member with the same permission
/// approves it (within 24 hours). Then sessions end, sign-in answers 403 `workspace_deleted`, mail stays, and
/// everything is purged after 30 days unless it is undeleted.
pub async fn request_delete(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let confirm = headers.get(admin::CONFIRM_HEADER).and_then(|v| v.to_str().ok()).map(str::trim).unwrap_or("").to_string();
    let reason = reason_of(&body);
    let ws = match get_ws(&state, &id).and_then(|ws| check_delete(&op.email, &ws, &confirm).map(|_| ws)) {
        Ok(ws) => ws,
        Err(e) => {
            op.change(&state, "approval.request", "organization", &id, e.code, &reason, None, None);
            return Err(e);
        }
    };
    let a = super::approvals::request(&state, &op, "workspace.delete", &ws.id, &ws.name, json!({"confirm": ws.name}), &reason)?;
    Ok((StatusCode::ACCEPTED, Json(json!({"approval": a}))))
}

/// Carry out an approved deletion (checked again, with the requester's identity for the own-workspace rule).
pub async fn execute_delete(state: &AppState, requested_by: &str, by: &str, id: &str, params_: &Value) -> Result<Value, ApiError> {
    let ws = get_ws(state, id)?;
    check_delete(requested_by, &ws, params_["confirm"].as_str().unwrap_or(""))?;
    if domain_of(by) == ws.primary_domain {
        return Err(err(StatusCode::BAD_REQUEST, "own_workspace", "you cannot approve this for your own workspace"));
    }
    let now = db::now();
    workspaces::soft_delete(&state.db, &ws.id, by, now, now + PURGE_DAYS * 86_400)?;
    crate::security::record_in(state, Some(&ws.id), &format!("operator:{by}"), "workspace.delete", &ws.id, "ok", "");
    Ok(json!({"sessionsEnded": end_sessions(state, &ws), "purgeAfter": iso(now + PURGE_DAYS * 86_400)}))
}

/// `POST /op/v1/workspaces/{id}/undelete {reason?}`: bring a soft-deleted workspace back (before its purge).
pub async fn undelete(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = reason_of(&body);
    act(&state, &op, &id, "workspace.undelete", "", &reason, async |ws: Workspace| {
        if !ws.deleted() {
            return Err(err(StatusCode::CONFLICT, "not_deleted", "this workspace is not deleted"));
        }
        workspaces::undelete(&state.db, &ws.id)?;
        Ok(json!({}))
    })
    .await
}

/// Purge soft-deleted workspaces whose 30 days are over (hourly): their
/// mailboxes, domains and records. Returns how many were purged.
pub async fn purge_deleted(state: &AppState, now: i64) -> Result<usize, ApiError> {
    let due: Vec<Workspace> = workspaces::all(&state.db)?.into_iter().filter(|w| w.deleted() && w.purge_after.is_some_and(|t| t <= now)).collect();
    let mut n = 0;
    for ws in due {
        let mut domains: Vec<String> = domains_setup::rows(&state.db, &ws.primary_domain)?.into_iter().map(|r| r.domain).collect();
        if !domains.contains(&ws.primary_domain) {
            domains.push(ws.primary_domain.clone());
        }
        for d in &domains {
            crate::signup::remove_domain_data(state, d).await;
            state.directory.invalidate(d);
        }
        {
            let c = state.db.c();
            for sql in [
                "DELETE FROM account_contacts WHERE workspace_id = ?1",
                "DELETE FROM team_invites WHERE workspace_id = ?1",
                "DELETE FROM workspace_sends WHERE workspace_id = ?1",
                "DELETE FROM operator_notes WHERE workspace_id = ?1",
                "DELETE FROM suppressions WHERE workspace_id = ?1",
                "DELETE FROM sending_limits WHERE workspace_id = ?1",
            ] {
                c.execute(sql, params![ws.id]).map_err(db::internal)?;
            }
        }
        workspaces::delete(&state.db, &ws.id)?;
        record_system(state, "workspace.purge", "organization", &ws.id, "ok", &ws.primary_domain, Some(json!({"status": "deleted", "name": ws.name})), None);
        n += 1;
    }
    Ok(n)
}
