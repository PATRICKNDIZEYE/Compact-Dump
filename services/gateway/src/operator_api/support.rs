//! Support: the queue of conversations handed off by the "Need a hand?" assistant.
//!
//! Reads need `view`; replying, internal notes, assigning and changing status
//! need `support.reply` (Owner, Operations, Support). Every change is in the
//! platform audit trail. A staff reply reaches the customer in the app (unread
//! badge) and by email from the support address, threaded.

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found, staff::{self, Perm}};
use crate::{
    error::ApiError,
    support::{self, store},
    AppState,
};

#[derive(Deserialize)]
pub struct ListQ {
    status: Option<String>,
    /// `human` (default: handed off), `assistant` (AI only) or `all`.
    mode: Option<String>,
    /// `me`, `none` or a staff address.
    assignee: Option<String>,
    q: Option<String>,
    workspace: Option<String>,
    limit: Option<i64>,
    offset: Option<i64>,
}

fn row(c: &store::Conversation) -> Value {
    json!({
        "id": c.id, "subject": c.subject, "status": c.status, "mode": c.mode, "assignee": c.assignee,
        "customer": {"email": c.email, "name": c.name, "kind": c.actor_kind},
        "workspace": c.context.get("workspace").cloned().unwrap_or(Value::Null),
        "surface": c.surface, "step": c.context["step"], "handoffReason": c.handoff_reason,
        "createdAt": iso(c.created_at), "updatedAt": iso(c.updated_at), "handedOffAt": c.handoff_at.map(iso),
        "firstResponseAt": c.first_response_at.map(iso), "lastCustomerAt": c.last_customer_at.map(iso),
        "unread": c.staff_unread, "rating": c.rating, "tokens": c.tokens,
    })
}

/// `GET /op/v1/support/conversations?status=&mode=&assignee=&q=&workspace=&limit=&offset=` → `{total, counts, conversations}`
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<ListQ>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let status = q.status.as_deref().filter(|s| !s.is_empty() && *s != "all");
    if status.is_some_and(|s| !["open", "pending", "solved"].contains(&s)) {
        return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_status", "status is open, pending, solved or all"));
    }
    let mode = match q.mode.as_deref().unwrap_or("human") {
        "all" => None,
        m @ ("human" | "assistant") => Some(m),
        _ => return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_mode", "mode is human, assistant or all")),
    };
    let assignee = match q.assignee.as_deref() {
        Some("me") => Some(op.email.clone()),
        Some("") | None => None,
        Some(a) => Some(a.trim().to_ascii_lowercase()),
    };
    let limit = q.limit.unwrap_or(50).clamp(1, 200);
    let offset = q.offset.unwrap_or(0).max(0);
    let f = store::Filter { status, mode, assignee: assignee.as_deref(), q: q.q.as_deref(), workspace: q.workspace.as_deref(), limit, offset };
    let (total, list) = store::queue(&state.db, &f)?;
    Ok(Json(json!({"total": total, "limit": limit, "offset": offset, "counts": store::counts(&state.db, &op.email)?, "conversations": list.iter().map(row).collect::<Vec<_>>()})))
}

fn staff_message(m: &store::Message, actions: &std::collections::HashMap<String, (String, Option<String>)>) -> Value {
    let mut cards: Vec<Value> = m.meta["actions"].as_array().cloned().unwrap_or_default();
    for c in cards.iter_mut() {
        // The confirmation token belongs to the customer's widget only.
        if let Some(o) = c.as_object_mut() {
            o.remove("token");
        }
        if let Some((st, res)) = c["id"].as_str().and_then(|id| actions.get(id)) {
            c["status"] = json!(st);
            c["result"] = json!(res);
        }
    }
    json!({
        "id": m.id, "author": m.author, "staffEmail": m.staff_email, "kind": m.kind, "internal": m.kind == "note", "body": m.body,
        "createdAt": iso(m.created_at), "sources": m.meta.get("sources"), "links": m.meta.get("links"), "actions": cards,
        "share": m.meta.get("share"), "event": m.meta.get("event"), "email": m.meta.get("email"),
        "ai": if m.author == "assistant" { json!({"provider": m.meta["provider"], "model": m.meta["model"], "trace": m.meta["trace"], "usage": m.meta["usage"], "offeredHandoff": m.meta["offerHandoff"]}) } else { Value::Null },
    })
}

/// The customer context panel: workspace, domains and their DNS state, setup progress, recent app errors, earlier conversations.
fn context_panel(state: &AppState, c: &store::Conversation) -> Result<Value, ApiError> {
    let mut panel = json!({"snapshot": c.context, "person": {"email": c.email, "name": c.name, "kind": c.actor_kind}});
    if c.actor_kind == "member" {
        if let Some(ws) = c.workspace_id.as_deref().map(|id| crate::workspaces::get(&state.db, id)).transpose()?.flatten() {
            let role = crate::workspaces::role_in(state, &ws, &c.email);
            let ob = crate::workspaces::onboarding_json(state, &ws, role);
            let domains: Vec<Value> = crate::domains_setup::rows(&state.db, &ws.primary_domain)?
                .into_iter()
                .map(|r| {
                    let rep: Option<Value> = r.last_report.as_deref().and_then(|s| serde_json::from_str(s).ok());
                    let recs = rep.as_ref().and_then(|v| v["records"].as_array().cloned()).unwrap_or_default();
                    let req: Vec<&Value> = recs.iter().filter(|x| x["required"] == true).collect();
                    json!({
                        "domain": r.domain, "status": rep.as_ref().map(|v| v["status"].clone()).unwrap_or(json!("pending")), "verified": r.verified_at.is_some(),
                        "records": {"ok": req.iter().filter(|x| x["status"] == "ok").count(), "total": req.len(),
                            "missing": req.iter().filter(|x| x["status"] != "ok").map(|x| json!({"id": x["id"], "type": x["type"], "status": x["status"]})).collect::<Vec<_>>()},
                        "registrar": rep.as_ref().and_then(|v| v["registrar"]["name"].as_str().map(str::to_string)),
                        "lastCheckedAt": r.last_check_at.map(iso),
                    })
                })
                .collect();
            panel["workspace"] = json!({
                "id": ws.id, "name": ws.name, "plan": ws.plan, "status": ws.status, "primaryDomain": ws.primary_domain, "createdAt": iso(ws.created_at),
                "owner": ws.owner, "source": ws.source, "role": role.as_str(), "setup": {"complete": ob["complete"], "steps": ob["steps"], "domain": ob["domain"], "claim": ob["claim"]},
                "domains": domains,
            });
        }
        let uid = crate::ops::user_id(&c.email);
        let errors: Vec<Value> = {
            let conn = state.db.c();
            let mut st = conn
                .prepare("SELECT fingerprint, message, route, count, first_seen, last_seen FROM error_reports WHERE user_id = ?1 ORDER BY last_seen DESC LIMIT 10")
                .map_err(crate::db::internal)?;
            let v = st
                .query_map(rusqlite::params![uid], |r| {
                    Ok(json!({"fingerprint": r.get::<_, String>(0)?, "message": r.get::<_, String>(1)?, "route": r.get::<_, String>(2)?, "count": r.get::<_, i64>(3)?, "firstSeen": iso(r.get(4)?), "lastSeen": iso(r.get(5)?)}))
                })
                .map_err(crate::db::internal)?
                .filter_map(Result::ok)
                .collect();
            v
        };
        panel["recentErrors"] = json!(errors);
    } else if let Some(draft) = c.owner_key.strip_prefix("v:") {
        panel["signup"] = crate::signup::visitor_by_id(state, draft)?.map(|v| v.summary).unwrap_or(json!({"finished": true}));
    }
    panel["previousConversations"] = json!(store::for_email(&state.db, &c.email, &c.id, 10)?
        .iter()
        .map(|p| json!({"id": p.id, "subject": p.subject, "status": p.status, "mode": p.mode, "updatedAt": iso(p.updated_at)}))
        .collect::<Vec<_>>());
    Ok(panel)
}

fn detail_json(state: &AppState, c: &store::Conversation) -> Result<Value, ApiError> {
    let actions = store::action_states(&state.db, &c.id)?;
    let msgs = store::messages(&state.db, &c.id)?;
    let shares: Vec<Value> = msgs.iter().filter(|m| m.kind == "share").map(|m| m.meta["share"].clone()).collect();
    let mut v = row(c);
    v["messages"] = json!(msgs.iter().map(|m| staff_message(m, &actions)).collect::<Vec<_>>());
    v["shares"] = json!(shares);
    v["context"] = context_panel(state, c)?;
    v["ratingComment"] = json!(c.rating_comment);
    v["email"] = json!({"from": support::mail::from_address(state), "threadLength": c.thread_refs.split_whitespace().count()});
    Ok(v)
}

fn load(state: &AppState, id: &str) -> Result<store::Conversation, ApiError> {
    store::get(&state.db, id)?.ok_or_else(|| not_found("conversation"))
}

/// `GET /op/v1/support/conversations/{id}`: transcript (AI messages with sources and tool traces, internal notes), shares and the context panel. Marks it read.
pub async fn detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let c = load(&state, &id)?;
    if c.staff_unread > 0 {
        state.db.c().execute("UPDATE support_conversations SET staff_unread = 0 WHERE id = ?1", rusqlite::params![c.id]).map_err(crate::db::internal)?;
    }
    op.record(&state, "support.view", &c.id, "ok", "");
    Ok(Json(detail_json(&state, &load(&state, &id)?)?))
}

#[derive(Deserialize)]
struct AssignBody {
    assignee: Option<String>,
}

/// `POST /op/v1/support/conversations/{id}/assign {assignee: email|null}`: to a staff member who can reply, or nobody.
pub async fn assign(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: AssignBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {assignee: email|null}"))?;
    let c = load(&state, &id)?;
    let to = b.assignee.map(|a| a.trim().to_ascii_lowercase()).filter(|a| !a.is_empty());
    let result = (|| {
        if let Some(a) = &to {
            let ok = staff::get(&state.db, a)?.is_some_and(|m| m.status == "active" && m.role.has(Perm::SupportReply));
            if !ok {
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_assignee", "assign to an active staff member who can reply to support"));
            }
        }
        store::update(&state.db, &c.id, "assignee = ?1", &[&to])
    })();
    op.change(&state, "support.assign", "support_conversation", &c.id, result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", Some(json!({"assignee": c.assignee})), Some(json!({"assignee": to})));
    result?;
    Ok(Json(detail_json(&state, &load(&state, &id)?)?))
}

#[derive(Deserialize)]
struct ReplyBody {
    body: String,
    /// What the conversation becomes: `pending` (waiting on the customer, default) or `solved`.
    #[serde(default)]
    status: Option<String>,
}

/// `POST /op/v1/support/conversations/{id}/reply {body, status?}`: to the customer, in the app and by email.
pub async fn reply(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: ReplyBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {body, status?}"))?;
    let c = load(&state, &id)?;
    let text = b.body.trim().to_string();
    let next = b.status.as_deref().unwrap_or("pending");
    let checked = if text.is_empty() || text.chars().count() > 10_000 {
        Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body", "write a reply of up to 10 000 characters"))
    } else if !["pending", "solved", "open"].contains(&next) {
        Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_status", "status is open, pending or solved"))
    } else {
        Ok(())
    };
    if let Err(e) = checked {
        op.change(&state, "support.reply", "support_conversation", &c.id, e.code, "", None, None);
        return Err(e);
    }
    let now = crate::db::now();
    let msg = store::add_message(&state.db, &c.id, "staff", Some(&op.email), "text", &text, &json!({}))?;
    let solved_at: Option<i64> = (next == "solved").then_some(now);
    store::update(
        &state.db,
        &c.id,
        "mode = 'human', status = ?1, customer_unread = customer_unread + 1, first_response_at = COALESCE(first_response_at, ?2), handoff_at = COALESCE(handoff_at, ?2), solved_at = ?3, assignee = COALESCE(assignee, ?4)",
        &[&next, &now, &solved_at, &op.email],
    )?;
    let fresh = load(&state, &id)?;
    let email = support::mail::notify_reply(&state, &fresh, &text).await;
    let mut meta = json!({"email": email});
    meta["email"]["at"] = json!(iso(crate::db::now()));
    store::set_meta(&state.db, msg.id, &meta)?;
    op.change_detail(&state, "support.reply", "support_conversation", &c.id, "ok", &format!("email {}", meta["email"]["status"].as_str().unwrap_or("")), "", Some(json!({"status": c.status, "mode": c.mode})), Some(json!({"status": next, "mode": "human"})));
    Ok(Json(detail_json(&state, &load(&state, &id)?)?))
}

#[derive(Deserialize)]
struct NoteBody {
    body: String,
}

/// `POST /op/v1/support/conversations/{id}/notes {body}`: internal, never shown to the customer or the assistant.
pub async fn add_note(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: NoteBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {body}"))?;
    let c = load(&state, &id)?;
    let text = b.body.trim();
    if text.is_empty() || text.chars().count() > 5000 {
        op.change(&state, "support.note", "support_conversation", &c.id, "invalid_body", "", None, None);
        return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_body", "write a note of up to 5000 characters"));
    }
    store::add_message(&state.db, &c.id, "staff", Some(&op.email), "note", text, &json!({}))?;
    op.change(&state, "support.note", "support_conversation", &c.id, "ok", "", None, None);
    Ok((StatusCode::CREATED, Json(detail_json(&state, &load(&state, &id)?)?)))
}

#[derive(Deserialize)]
struct PatchBody {
    status: String,
}

/// `PATCH /op/v1/support/conversations/{id} {status: open|pending|solved}`
pub async fn update(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: PatchBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {status}"))?;
    let c = load(&state, &id)?;
    let result = if ["open", "pending", "solved"].contains(&b.status.as_str()) {
        let solved_at: Option<i64> = (b.status == "solved").then(crate::db::now);
        store::update(&state.db, &c.id, "status = ?1, solved_at = ?2", &[&b.status, &solved_at])
    } else {
        Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_status", "status is open, pending or solved"))
    };
    op.change(&state, "support.status", "support_conversation", &c.id, result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", Some(json!({"status": c.status})), Some(json!({"status": b.status})));
    result?;
    Ok(Json(detail_json(&state, &load(&state, &id)?)?))
}

/// `GET /op/v1/support/settings`: the assistant's state, support hours and the email channel (read-only; set by environment).
pub async fn settings(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let s = &state.support.settings;
    let provider = state.support.provider.as_ref();
    Ok(Json(json!({
        "assistant": {
            "enabled": s.enabled, "provider": provider.map(|p| p.label()), "model": provider.map(|p| p.model()),
            "available": provider.is_some() && s.enabled && store::usage_today(&state.db)? < s.daily_tokens,
            "tokensToday": store::usage_today(&state.db)?, "dailyTokenCap": s.daily_tokens, "conversationTokenBudget": s.conversation_tokens,
        },
        "hours": {"configured": s.hours.is_some(), "replyWithinHours": s.reply_hours, "status": support::hours::status(s.hours.as_ref(), s.reply_hours, crate::db::now())},
        "email": {"from": support::mail::from_address(&state), "inboundReplies": false},
        "replyStaff": staff::all(&state.db)?.iter().filter(|m| m.status == "active" && m.role.has(Perm::SupportReply)).map(|m| json!({"email": m.email, "role": m.role.as_str()})).collect::<Vec<_>>(),
    })))
}
