//! Signups: every attempt, in progress, abandoned, finished, or waiting for an invite.

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    response::Response,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{auth::require, csv_response, err, not_found, parse_date, record, settings};
use crate::{error::ApiError, signup, AppState};

/// Rows matching the query (newest first).
fn filtered(state: &AppState, q: &HashMap<String, String>) -> Result<Vec<Value>, ApiError> {
    let rows = signup::operator_rows(state)?;
    let status = q.get("status").map(String::as_str).filter(|s| !s.is_empty());
    let choice = q.get("choice").map(String::as_str).filter(|s| !s.is_empty());
    let needle = q.get("q").map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty());
    let from = q.get("from").and_then(|d| parse_date(d));
    let to = q.get("to").and_then(|d| parse_date(d)).map(|t| t + 86_400);
    Ok(rows
        .into_iter()
        .filter(|r| status.is_none_or(|s| r["status"] == s))
        .filter(|r| choice.is_none_or(|c| r["domainChoice"] == c))
        .filter(|r| {
            needle.as_ref().is_none_or(|n| {
                ["contact", "name", "domain", "workspaceId"].iter().any(|k| r[*k].as_str().is_some_and(|v| v.to_ascii_lowercase().contains(n)))
                    || r["company"]["companyName"].as_str().is_some_and(|v| v.to_ascii_lowercase().contains(n))
            })
        })
        .filter(|r| from.is_none_or(|f| r["createdTs"].as_i64().unwrap_or(0) >= f))
        .filter(|r| to.is_none_or(|t| r["createdTs"].as_i64().unwrap_or(0) < t))
        .collect())
}

/// `GET /op/v1/signups?status=&choice=&q=&from=&to=&limit=&offset=`
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let rows = filtered(&state, &q)?;
    let limit = q.get("limit").and_then(|l| l.parse::<usize>().ok()).unwrap_or(50).clamp(1, 500);
    let offset = q.get("offset").and_then(|l| l.parse::<usize>().ok()).unwrap_or(0);
    let mut counts: HashMap<String, usize> = HashMap::new();
    for r in signup::operator_rows(&state)? {
        *counts.entry(r["status"].as_str().unwrap_or("").to_string()).or_default() += 1;
    }
    let total = rows.len();
    let page: Vec<Value> = rows.into_iter().skip(offset).take(limit).collect();
    Ok(Json(json!({"total": total, "limit": limit, "offset": offset, "counts": counts, "signups": page})))
}

/// `GET /op/v1/signups.csv` (same filters, no paging).
pub async fn csv(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Response, ApiError> {
    let op = require(&state, &method, &headers)?;
    let rows = filtered(&state, &q)?;
    record(&state, &op.email, &op.ip, "signups.export", "", "ok", &format!("{} rows", rows.len()));
    let s = |v: &Value| match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let out = rows
        .iter()
        .map(|r| {
            vec![
                s(&r["id"]), s(&r["status"]), s(&r["step"]), s(&r["contact"]), s(&r["name"]), s(&r["title"]), s(&r["phone"]),
                s(&r["company"]["companyName"]), s(&r["company"]["size"]), s(&r["company"]["industry"]), s(&r["company"]["currentProvider"]),
                s(&r["company"]["plannedMailboxes"]), s(&r["domainChoice"]), s(&r["domain"]), s(&r["mailbox"]), s(&r["createdAt"]),
                s(&r["lastActivityAt"]), s(&r["workspaceId"]),
            ]
        })
        .collect();
    Ok(csv_response(
        "fllare-signups.csv",
        &["id", "status", "step", "contact", "name", "title", "phone", "company", "size", "industry", "current_provider", "planned_mailboxes", "domain_choice", "domain", "mailbox", "created_at", "last_activity_at", "workspace_id"],
        out,
    ))
}

fn find(state: &AppState, id: &str) -> Result<Value, ApiError> {
    signup::operator_rows(state)?.into_iter().find(|r| r["id"] == id).ok_or_else(|| not_found("signup"))
}

/// `GET /op/v1/signups/{id}`
pub async fn detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let mut row = find(&state, &id)?;
    let contact = row["contact"].as_str().unwrap_or("").to_string();
    let c = state.db.c();
    let mut st = c
        .prepare("SELECT ts, action, target, result FROM audit_events WHERE actor = ?1 AND action LIKE 'signup.%' ORDER BY id DESC LIMIT 100")
        .map_err(crate::db::internal)?;
    let events: Vec<Value> = st
        .query_map(rusqlite::params![contact], |r| Ok(json!({"at": super::iso(r.get(0)?), "action": r.get::<_, String>(1)?, "target": r.get::<_, String>(2)?, "result": r.get::<_, String>(3)?})))
        .map_err(crate::db::internal)?
        .filter_map(Result::ok)
        .collect();
    row["events"] = json!(events);
    Ok(Json(row))
}

/// `POST /op/v1/signups/{id}/resend`: email the person a fresh link that continues their signup.
pub async fn resend(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let row = find(&state, &id)?;
    let result = async {
        if row["status"] == "completed" {
            return Err(err(StatusCode::CONFLICT, "signup_complete", "this signup already created its workspace"));
        }
        if matches!(row["status"].as_str(), Some("waitlist")) {
            return Err(err(StatusCode::CONFLICT, "waitlisted", "this request waits for an invite; approve it instead"));
        }
        signup::email_resume_link(&state, &id).await
    }
    .await;
    record(&state, &op.email, &op.ip, "signup.resend", row["contact"].as_str().unwrap_or(""), result.as_ref().map_or_else(|e| e.code, |_| "ok"), &id);
    let delivery = result?;
    Ok(Json(json!({"delivery": delivery, "sentTo": row["contact"]})))
}

#[derive(Deserialize)]
struct BlockBody {
    /// `email` (the contact address) or `domain` (the chosen domain, or the contact's domain).
    kind: String,
    #[serde(default)]
    note: String,
}

/// `POST /op/v1/signups/{id}/block {kind: email|domain, note?}`
pub async fn block(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: BlockBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {kind, note?}"))?;
    let row = find(&state, &id)?;
    let contact = row["contact"].as_str().unwrap_or("").to_string();
    let value = match b.kind.as_str() {
        "email" => contact.clone(),
        "domain" => {
            let d = row["domain"].as_str().filter(|d| !d.is_empty()).map(str::to_string).unwrap_or_else(|| contact.rsplit_once('@').map(|(_, d)| d.to_string()).unwrap_or_default());
            if signup::is_free_mail_for(&state, &d) {
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "free_mail_domain", format!("{d} is a consumer provider; block the address instead")));
            }
            d
        }
        _ => return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_kind", "kind must be email or domain")),
    };
    let note = if b.note.trim().is_empty() { format!("signup {id}") } else { b.note.trim().to_string() };
    settings::insert_block(&state, &b.kind, &value, &note, &op.email)?;
    record(&state, &op.email, &op.ip, "blocklist.add", &format!("{}:{value}", b.kind), "ok", &note);
    Ok(Json(json!({"kind": b.kind, "value": value})))
}

/// `POST /op/v1/signups/{id}/approve`: issue a one-time invite code and email it to the person.
pub async fn approve(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let row = find(&state, &id)?;
    let contact = row["contact"].as_str().unwrap_or("").to_string();
    let result = async {
        if row["status"] == "completed" {
            return Err(err(StatusCode::CONFLICT, "signup_complete", "this signup already created its workspace"));
        }
        let code = signup::create_invite(&state.db, &format!("approved signup of {contact}"), 30, &op.email)?;
        settings::mark_invite_sent(&state, &code, &contact)?;
        signup::mark_approved(&state, &id)?;
        let delivery = settings::email_invite(&state, &contact, &code).await?;
        Ok((code, delivery))
    }
    .await;
    record(&state, &op.email, &op.ip, "signup.approve", &contact, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &id);
    let (code, delivery) = result?;
    Ok(Json(json!({"code": code, "delivery": delivery, "sentTo": contact})))
}
