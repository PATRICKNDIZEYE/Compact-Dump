//! Abuse reports: cases with a status, an assignee, notes and a linked organization.
//!
//! Intake: staff create cases by hand, and the `abuse_mailbox` job reads the
//! platform's abuse mailbox (`FLLARE_ABUSE_MAILBOX`, e.g. `abuse@runcompact.com`,
//! a Compact mailbox) every 5 minutes through the engine adapter: each new
//! message becomes a case (sender, subject, the 256-character preview the mail
//! server computes; never attachments), linked to the organization whose domain
//! it mentions, and the message is marked so it is read once.

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found, staff};
use crate::{admin, db, error::ApiError, workspaces, AppState};

pub const STATUSES: [&str; 4] = ["open", "investigating", "resolved", "dismissed"];
pub const CATEGORIES: [&str; 6] = ["spam", "phishing", "malware", "account_compromise", "copyright", "other"];
pub const KEYWORD: &str = "$fllare-abuse";
const MAIL: [&str; 2] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"];

pub fn mailbox() -> Option<String> {
    std::env::var("FLLARE_ABUSE_MAILBOX").ok().map(|s| s.trim().to_ascii_lowercase()).filter(|s| s.contains('@'))
}

pub fn open_count(state: &AppState, ws: &str) -> Result<i64, ApiError> {
    state.db.c().query_row("SELECT COUNT(*) FROM abuse_cases WHERE workspace_id = ?1 AND status IN ('open', 'investigating')", params![ws], |r| r.get(0)).map_err(db::internal)
}

/// The organization a text is about: the first known organization domain it mentions.
fn linked_org(state: &AppState, text: &str) -> Result<Option<String>, ApiError> {
    let text = text.to_ascii_lowercase();
    let tokens: Vec<&str> = text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '@')).filter(|t| t.contains('.')).collect();
    for t in tokens {
        let d = t.rsplit_once('@').map(|(_, d)| d).unwrap_or(t).trim_matches('.');
        // The platform's own workspace (FLLARE_ORG_ADMINS) is not a customer.
        if let Some(ws) = workspaces::by_domain(state, d)?.filter(|w| w.source != "bootstrap") {
            return Ok(Some(ws.id));
        }
    }
    Ok(None)
}

fn category_of(text: &str) -> &'static str {
    let t = text.to_ascii_lowercase();
    if t.contains("phish") {
        "phishing"
    } else if t.contains("malware") || t.contains("virus") {
        "malware"
    } else if t.contains("spam") || t.contains("unsolicited") {
        "spam"
    } else if t.contains("compromis") || t.contains("hacked") {
        "account_compromise"
    } else if t.contains("copyright") || t.contains("dmca") {
        "copyright"
    } else {
        "other"
    }
}

/// Read new messages in the abuse mailbox; each becomes a case. Returns how many cases were opened.
pub async fn poll_mailbox(state: &AppState) -> Result<usize, ApiError> {
    let Some(email) = mailbox() else { return Ok(0) };
    let sw = admin::stalwart(state);
    let account = sw.user_account(&email).await?;
    let r = sw
        .user_call(
            &email,
            &MAIL,
            json!([
                ["Email/query", {"accountId": account, "filter": {"notKeyword": KEYWORD}, "sort": [{"property": "receivedAt", "isAscending": true}], "limit": 50}, "q"],
                ["Email/get", {"accountId": account, "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"}, "properties": ["id", "from", "subject", "receivedAt", "preview", "messageId"]}, "g"],
            ]),
        )
        .await?;
    let list = r.get(1).and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default();
    let mut opened = 0;
    let mut done = serde_json::Map::new();
    for m in &list {
        let Some(id) = m["id"].as_str() else { continue };
        let reporter = m["from"][0]["email"].as_str().unwrap_or("").to_ascii_lowercase();
        let subject: String = m["subject"].as_str().unwrap_or("(no subject)").chars().take(300).collect();
        let preview: String = m["preview"].as_str().unwrap_or("").chars().take(1000).collect();
        let reference = m["messageId"][0].as_str().map(|x| format!("<{x}>")).unwrap_or_else(|| format!("{email}/{id}"));
        let ws = linked_org(state, &format!("{subject} {preview}"))?;
        let now = db::now();
        let at = m["receivedAt"].as_str().and_then(crate::mailjobs::parse_time).unwrap_or(now);
        let created = {
            let c = state.db.c();
            let n = c
                .execute(
                    "INSERT OR IGNORE INTO abuse_cases (source, status, category, reporter, subject, summary, workspace_id, message_ref, created_by, created_at, updated_at)
                     VALUES ('mailbox', 'open', ?1, ?2, ?3, ?4, ?5, ?6, 'system', ?7, ?7)",
                    params![category_of(&format!("{subject} {preview}")), reporter, subject, preview, ws, reference, at],
                )
                .map_err(db::internal)?;
            (n == 1).then(|| c.last_insert_rowid())
        };
        if let Some(case_id) = created {
            opened += 1;
            super::record_system(state, "abuse.create", "abuse_case", &case_id.to_string(), "ok", &format!("from {email}"), None, Some(json!({"status": "open", "workspaceId": ws})));
        }
        done.insert(id.to_string(), json!({format!("keywords/{KEYWORD}"): true}));
    }
    if !done.is_empty() {
        sw.user_call(&email, &MAIL, json!([["Email/set", {"accountId": account, "update": done}, "s"]])).await?;
    }
    Ok(opened)
}

/// The row as JSON; `organization` is filled in by `with_org` once the database lock is released.
fn case_json(r: &rusqlite::Row) -> rusqlite::Result<Value> {
    let ws: Option<String> = r.get(7)?;
    Ok(json!({
        "id": r.get::<_, i64>(0)?, "source": r.get::<_, String>(1)?, "status": r.get::<_, String>(2)?, "category": r.get::<_, String>(3)?,
        "reporter": r.get::<_, String>(4)?, "subject": r.get::<_, String>(5)?, "summary": r.get::<_, String>(6)?, "workspaceId": ws, "organization": null,
        "assignee": r.get::<_, Option<String>>(8)?, "outcome": r.get::<_, Option<String>>(9)?, "messageRef": r.get::<_, Option<String>>(10)?,
        "createdBy": r.get::<_, String>(11)?, "createdAt": iso(r.get(12)?), "updatedAt": iso(r.get(13)?), "closedAt": r.get::<_, Option<i64>>(14)?.map(iso),
    }))
}

fn with_org(state: &AppState, mut v: Value) -> Value {
    if let Some(w) = v["workspaceId"].as_str().and_then(|w| workspaces::get(&state.db, w).ok().flatten()) {
        v["organization"] = json!({"id": w.id, "name": w.name, "primaryDomain": w.primary_domain, "status": super::tenants::status_of(&w)});
    }
    v
}

const COLS: &str = "id, source, status, category, reporter, subject, summary, workspace_id, assignee, outcome, message_ref, created_by, created_at, updated_at, closed_at";

fn get_case(state: &AppState, id: i64) -> Result<Value, ApiError> {
    let v = state.db.c().query_row(&format!("SELECT {COLS} FROM abuse_cases WHERE id = ?1"), params![id], case_json).optional().map_err(db::internal)?.ok_or_else(|| not_found("abuse case"))?;
    Ok(with_org(state, v))
}

fn notes(state: &AppState, id: i64) -> Result<Vec<Value>, ApiError> {
    let c = state.db.c();
    let mut st = c.prepare("SELECT id, author, text, created_at FROM abuse_notes WHERE case_id = ?1 ORDER BY id").map_err(db::internal)?;
    let v = st
        .query_map(params![id], |r| Ok(json!({"id": r.get::<_, i64>(0)?, "author": r.get::<_, String>(1)?, "text": r.get::<_, String>(2)?, "createdAt": iso(r.get(3)?)})))
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(v)
}

/// `GET /op/v1/abuse?status=&category=&assignee=&workspace=&q=&limit=` → `{cases, counts, intake}` (newest first).
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let mut sql = format!("SELECT {COLS} FROM abuse_cases WHERE 1=1");
    let mut args: Vec<rusqlite::types::Value> = Vec::new();
    for (k, col) in [("status", "status"), ("category", "category"), ("assignee", "assignee"), ("workspace", "workspace_id")] {
        if let Some(v) = q.get(k).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            args.push(v.into());
            sql.push_str(&format!(" AND {col} = ?{}", args.len()));
        }
    }
    if let Some(t) = q.get("q").map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        args.push(format!("%{t}%").into());
        sql.push_str(&format!(" AND (subject LIKE ?{0} OR reporter LIKE ?{0} OR summary LIKE ?{0})", args.len()));
    }
    let limit = q.get("limit").and_then(|l| l.parse::<i64>().ok()).unwrap_or(100).clamp(1, 1000);
    sql.push_str(&format!(" ORDER BY id DESC LIMIT {limit}"));
    let cases: Vec<Value> = {
        let c = state.db.c();
        let mut st = c.prepare(&sql).map_err(db::internal)?;
        let v: Vec<Value> = st.query_map(rusqlite::params_from_iter(args.iter()), case_json).map_err(db::internal)?.filter_map(Result::ok).collect();
        v
    };
    let cases: Vec<Value> = cases.into_iter().map(|c| with_org(&state, c)).collect();
    let counts: HashMap<String, i64> = {
        let c = state.db.c();
        let mut st = c.prepare("SELECT status, COUNT(*) FROM abuse_cases GROUP BY status").map_err(db::internal)?;
        let v = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(db::internal)?.filter_map(Result::ok).collect();
        v
    };
    Ok(Json(json!({
        "cases": cases, "counts": counts,
        "intake": {"mailbox": mailbox(), "lastPolledAt": super::system::jobs(&state, db::now()).into_iter().find(|j| j["id"] == "abuse_mailbox").map(|j| j["lastRunAt"].clone()).unwrap_or(Value::Null)},
    })))
}

/// `POST /op/v1/abuse {subject, summary?, reporter?, workspaceId?, category?}` → 201 `{case}`
pub async fn create(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {subject, summary?, reporter?, workspaceId?, category?}"))?;
    let subject = b["subject"].as_str().unwrap_or("").trim().to_string();
    let result = (|| {
        if subject.is_empty() || subject.chars().count() > 300 {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_subject", "give the case a subject (up to 300 characters)"));
        }
        let category = b["category"].as_str().unwrap_or("other");
        if !CATEGORIES.contains(&category) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_category", "category must be spam, phishing, malware, account_compromise, copyright or other"));
        }
        let ws = b["workspaceId"].as_str().filter(|s| !s.is_empty());
        if let Some(w) = ws {
            workspaces::get(&state.db, w)?.ok_or_else(|| not_found("workspace"))?;
        }
        let now = db::now();
        let c = state.db.c();
        c.execute(
            "INSERT INTO abuse_cases (source, status, category, reporter, subject, summary, workspace_id, created_by, created_at, updated_at) VALUES ('manual', 'open', ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            params![category, b["reporter"].as_str().unwrap_or("").trim(), subject, b["summary"].as_str().unwrap_or("").chars().take(4000).collect::<String>(), ws, op.email, now],
        )
        .map_err(db::internal)?;
        Ok(c.last_insert_rowid())
    })();
    op.change(&state, "abuse.create", "abuse_case", &result.as_ref().map(|i| i.to_string()).unwrap_or_default(), result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", None, Some(json!({"status": "open", "subject": subject})));
    let id = result?;
    Ok((StatusCode::CREATED, Json(json!({"case": get_case(&state, id)?}))))
}

/// `GET /op/v1/abuse/{id}` → `{case, notes}`
pub async fn detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<i64>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    Ok(Json(json!({"case": get_case(&state, id)?, "notes": notes(&state, id)?})))
}

/// `PATCH /op/v1/abuse/{id} {status?, assignee?: email|null, workspaceId?: id|null, category?, outcome?}` → `{case}`.
/// Closing (`resolved`, `dismissed`) needs an `outcome`; the assignee must be active staff.
pub async fn update(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<i64>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {status?, assignee?, workspaceId?, category?, outcome?}"))?;
    let before = get_case(&state, id)?;
    let result = (|| {
        let mut sets: Vec<(&str, rusqlite::types::Value)> = Vec::new();
        let status = b["status"].as_str();
        if let Some(s) = status {
            if !STATUSES.contains(&s) {
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_status", "status must be open, investigating, resolved or dismissed"));
            }
            sets.push(("status", s.to_string().into()));
            let closing = s == "resolved" || s == "dismissed";
            let outcome = b["outcome"].as_str().map(str::trim).filter(|o| !o.is_empty()).map(str::to_string).or_else(|| before["outcome"].as_str().map(str::to_string));
            if closing && outcome.is_none() {
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "outcome_required", "say what was done (or why it is dismissed) before closing"));
            }
            sets.push(("closed_at", if closing { db::now().into() } else { rusqlite::types::Value::Null }));
        }
        if let Some(o) = b.get("outcome").and_then(Value::as_str) {
            sets.push(("outcome", o.trim().chars().take(2000).collect::<String>().into()));
        }
        if let Some(c) = b.get("category").and_then(Value::as_str) {
            if !CATEGORIES.contains(&c) {
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_category", "category must be spam, phishing, malware, account_compromise, copyright or other"));
            }
            sets.push(("category", c.to_string().into()));
        }
        if let Some(a) = b.get("assignee") {
            match a.as_str().map(|s| s.trim().to_ascii_lowercase()) {
                Some(e) => {
                    if staff::get(&state.db, &e)?.is_none_or(|m| m.status != "active") {
                        return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "not_staff", "assign the case to an active staff member"));
                    }
                    sets.push(("assignee", e.into()));
                }
                None => sets.push(("assignee", rusqlite::types::Value::Null)),
            }
        }
        if let Some(w) = b.get("workspaceId") {
            match w.as_str().filter(|s| !s.is_empty()) {
                Some(w) => {
                    workspaces::get(&state.db, w)?.ok_or_else(|| not_found("workspace"))?;
                    sets.push(("workspace_id", w.to_string().into()));
                }
                None => sets.push(("workspace_id", rusqlite::types::Value::Null)),
            }
        }
        if sets.is_empty() {
            return Err(ApiError::bad_request("nothing to change"));
        }
        sets.push(("updated_at", db::now().into()));
        let sql = format!("UPDATE abuse_cases SET {} WHERE id = ?{}", sets.iter().enumerate().map(|(i, (c, _))| format!("{c} = ?{}", i + 1)).collect::<Vec<_>>().join(", "), sets.len() + 1);
        let mut args: Vec<rusqlite::types::Value> = sets.into_iter().map(|(_, v)| v).collect();
        args.push(id.into());
        state.db.c().execute(&sql, rusqlite::params_from_iter(args.iter())).map_err(db::internal)?;
        Ok(())
    })();
    let after = get_case(&state, id)?;
    let pick = |v: &Value| json!({"status": v["status"], "assignee": v["assignee"], "workspaceId": v["workspaceId"], "category": v["category"], "outcome": v["outcome"]});
    op.change(&state, "abuse.update", "abuse_case", &id.to_string(), result.as_ref().map_or_else(|e| e.code, |_| "ok"), b["outcome"].as_str().unwrap_or(""), Some(pick(&before)), Some(pick(&after)));
    result?;
    Ok(Json(json!({"case": after})))
}

/// `POST /op/v1/abuse/{id}/notes {text}` → 201 `{notes}`
pub async fn add_note(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<i64>, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    get_case(&state, id)?;
    let text = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["text"].as_str().map(|s| s.trim().to_string())).unwrap_or_default();
    if text.is_empty() || text.chars().count() > 4000 {
        return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_note", "write 1 to 4,000 characters"));
    }
    let now = db::now();
    state.db.c().execute("INSERT INTO abuse_notes (case_id, author, text, created_at) VALUES (?1, ?2, ?3, ?4)", params![id, op.email, text, now]).map_err(db::internal)?;
    state.db.c().execute("UPDATE abuse_cases SET updated_at = ?2 WHERE id = ?1", params![id, now]).map_err(db::internal)?;
    op.record(&state, "abuse.note", &id.to_string(), "ok", "");
    Ok((StatusCode::CREATED, Json(json!({"notes": notes(&state, id)?}))))
}

#[cfg(test)]
mod tests {
    #[test]
    fn categories_from_words() {
        assert_eq!(super::category_of("Phishing page hosted"), "phishing");
        assert_eq!(super::category_of("Unsolicited mail"), "spam");
        assert_eq!(super::category_of("hello"), "other");
    }
}
