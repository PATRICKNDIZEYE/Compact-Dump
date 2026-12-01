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

use super::{auth::{require, Op}, csv_response, err, iso, not_found, record};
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
fn people_of<'a>(state: &AppState, accounts: &'a [ManagedAccount], ws: &Workspace) -> Vec<&'a ManagedAccount> {
    let domains = domains_setup::workspace_domains(state, &ws.primary_domain);
    let system = state.tenancy.settings.system_from.clone().unwrap_or_default();
    accounts
        .iter()
        .filter(|a| domains.iter().any(|d| d == domain_of(&a.email)) && !admin::is_hidden(state, a) && !a.email.starts_with("dmarc@") && a.email != system)
        .collect()
}

fn last_activity(state: &AppState, ws: &Workspace) -> Option<i64> {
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
fn status_of(ws: &Workspace) -> &'static str {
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
    record(&state, &op.email, &op.ip, "workspaces.export", "", "ok", &format!("{} rows", rows.len()));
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

/// `GET /op/v1/workspaces/{id}`
pub async fn detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let ws = get_ws(&state, &id)?;
    let accounts = admin::stalwart(&state).list_managed().await?;
    let people = people_of(&state, &accounts, &ws);
    let mut v = row_json(&state, &ws, &people);
    v["profile"] = ws.profile.clone();
    // Domains: the primary (operator-provisioned ones have no row) and every added domain.
    let mut domains = Vec::new();
    let rows = domains_setup::rows(&state.db, &ws.primary_domain)?;
    if !rows.iter().any(|r| r.domain == ws.primary_domain) {
        domains.push(json!({"domain": ws.primary_domain, "primary": true, "verified": true, "status": "live", "provisioned": true,
            "deliverability": {"regressions": crate::deliverability::regressions(&state, &ws.primary_domain)?}}));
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
            "deliverability": {"regressions": crate::deliverability::regressions(&state, &r.domain)?},
        }));
    }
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
    record(&state, &op.email, &op.ip, "workspace.note", &ws.id, "ok", "");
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

/// An action on one workspace: run it, audit it (platform trail, and the workspace's own trail), answer the fresh workspace.
async fn act<F>(state: &AppState, op: &Op, id: &str, action: &str, detail: &str, f: F) -> Result<Json<Value>, ApiError>
where
    F: AsyncFnOnce(Workspace) -> Result<Value, ApiError>,
{
    let result = match get_ws(state, id) {
        Ok(ws) => f(ws).await,
        Err(e) => Err(e),
    };
    record(state, &op.email, &op.ip, action, id, result.as_ref().map_or_else(|e| e.code, |_| "ok"), detail);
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

/// `POST /op/v1/workspaces/{id}/suspend {reason?}`: every session ends; sign-in answers 403 `workspace_suspended`; mail keeps arriving.
pub async fn suspend(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["reason"].as_str().map(str::to_string)).unwrap_or_default();
    act(&state, &op, &id, "workspace.suspend", &reason, async |ws: Workspace| {
        own(&op, &ws)?;
        if ws.deleted() {
            return Err(err(StatusCode::CONFLICT, "workspace_deleted", "this workspace is deleted"));
        }
        workspaces::set_status(&state.db, &ws.id, "suspended", &op.email, db::now())?;
        Ok(json!({"sessionsEnded": end_sessions(&state, &ws)}))
    })
    .await
}

/// `POST /op/v1/workspaces/{id}/restore`: undo a suspension (a lapsed claim needs `extend-claim`).
pub async fn restore(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    act(&state, &op, &id, "workspace.restore", "", async |ws: Workspace| {
        if ws.deleted() {
            return Err(err(StatusCode::CONFLICT, "workspace_deleted", "this workspace is deleted; undelete it instead"));
        }
        if ws.claim_expired() {
            return Err(err(StatusCode::CONFLICT, "claim_expired", "this workspace closed because its domain claim lapsed; extend the claim instead"));
        }
        workspaces::set_status(&state.db, &ws.id, "active", &op.email, db::now())?;
        Ok(json!({}))
    })
    .await
}

#[derive(Deserialize)]
struct ExtendBody {
    days: i64,
}

/// `POST /op/v1/workspaces/{id}/extend-claim {days: 1..60}`: move an unproven claim's deadline (reopens a lapsed one).
pub async fn extend_claim(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: ExtendBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {days}"))?;
    act(&state, &op, &id, "workspace.extend_claim", &format!("{} days", b.days), async |ws: Workspace| {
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
}

/// `POST /op/v1/workspaces/{id}/reset-owner-access {resetTwoFactor?}`: end the
/// owner's sessions and email a 7-day link to choose a new password to the
/// owner's contact address (the mailbox when there is none).
pub async fn reset_owner_access(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: ResetBody = if body.is_empty() { ResetBody::default() } else { serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {resetTwoFactor?}"))? };
    act(&state, &op, &id, "workspace.reset_owner_access", if b.reset_two_factor { "with two-step reset" } else { "" }, async |ws: Workspace| {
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
            "Hello,\n\nThe Fllare team reset access to {owner}, the owner account of \"{name}\", as you asked.\n\nChoose a new password here (the link works for 7 days):\n\n{link}\n\n{tf}If you did not ask for this, reply to this email at once.\n",
            name = ws.name,
            tf = if b.reset_two_factor { "Two-step sign-in was turned off; turn it on again in Settings › Security after signing in.\n\n" } else { "" },
        );
        let delivery = crate::signup::system_mail(&state, &to, "Reset your Fllare access", &text, &link).await?;
        Ok(json!({"sentTo": to, "delivery": delivery, "twoFactorReset": b.reset_two_factor}))
    })
    .await
}

#[derive(Deserialize)]
struct TransferBody {
    email: String,
}

/// `POST /op/v1/workspaces/{id}/transfer-ownership {email}`: an existing person of the workspace becomes its owner; the old owner stays an admin.
pub async fn transfer_ownership(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: TransferBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {email}"))?;
    let email = b.email.trim().to_ascii_lowercase();
    act(&state, &op, &id, "workspace.transfer_ownership", &email, async |ws: Workspace| {
        if ws.deleted() {
            return Err(err(StatusCode::CONFLICT, "workspace_deleted", "this workspace is deleted"));
        }
        if email == ws.owner {
            return Err(err(StatusCode::CONFLICT, "already_owner", "that person already owns the workspace"));
        }
        let accounts = admin::stalwart(&state).list_managed().await?;
        if !people_of(&state, &accounts, &ws).iter().any(|a| a.email == email) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "not_a_member", "the new owner must already have a mailbox in this workspace"));
        }
        let now = db::now();
        workspaces::set_role(&state.db, &ws.id, &ws.owner, Role::Admin, &op.email, now)?;
        workspaces::set_role(&state.db, &ws.id, &email, Role::Owner, &op.email, now)?;
        state.db.c().execute("UPDATE workspaces SET owner = ?2 WHERE id = ?1", params![ws.id, email]).map_err(db::internal)?;
        Ok(json!({"previousOwner": ws.owner, "owner": email}))
    })
    .await
}

/// `DELETE /op/v1/workspaces/{id}` with `x-fllare-confirm: <workspace name>`:
/// soft-delete. Sessions end, sign-in answers 403 `workspace_deleted`, mail
/// stays; everything is purged after 30 days unless it is undeleted.
pub async fn soft_delete(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let confirm = headers.get(admin::CONFIRM_HEADER).and_then(|v| v.to_str().ok()).map(str::trim).unwrap_or("").to_string();
    act(&state, &op, &id, "workspace.delete", "", async |ws: Workspace| {
        own(&op, &ws)?;
        if ws.source == "bootstrap" {
            return Err(err(StatusCode::BAD_REQUEST, "bootstrap_workspace", "the server's own workspace (FLLARE_ORG_ADMINS) cannot be deleted here"));
        }
        if ws.deleted() {
            return Err(err(StatusCode::CONFLICT, "workspace_deleted", "this workspace is already deleted"));
        }
        if confirm != ws.name {
            return Err(err(StatusCode::BAD_REQUEST, "confirm_mismatch", "x-fllare-confirm must be the workspace's exact name"));
        }
        let now = db::now();
        workspaces::soft_delete(&state.db, &ws.id, &op.email, now, now + PURGE_DAYS * 86_400)?;
        Ok(json!({"sessionsEnded": end_sessions(&state, &ws), "purgeAfter": iso(now + PURGE_DAYS * 86_400)}))
    })
    .await
}

/// `POST /op/v1/workspaces/{id}/undelete`: bring a soft-deleted workspace back (before its purge).
pub async fn undelete(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    act(&state, &op, &id, "workspace.undelete", "", async |ws: Workspace| {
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
            for sql in ["DELETE FROM account_contacts WHERE workspace_id = ?1", "DELETE FROM team_invites WHERE workspace_id = ?1", "DELETE FROM workspace_sends WHERE workspace_id = ?1", "DELETE FROM operator_notes WHERE workspace_id = ?1"] {
                c.execute(sql, params![ws.id]).map_err(db::internal)?;
            }
        }
        workspaces::delete(&state.db, &ws.id)?;
        record(state, "system", "", "workspace.purge", &ws.id, "ok", &ws.primary_domain);
        n += 1;
    }
    Ok(n)
}
