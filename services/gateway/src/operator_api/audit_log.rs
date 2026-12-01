//! The platform audit log: filters, CSV export, and retention.
//!
//! Every row carries the actor's role at the time, the request id, the kind
//! and id of the object, the reason given, and the values before and after a
//! change. The table refuses every UPDATE, and every DELETE of a row newer than
//! the retention floor (SQLite triggers, migration 8): only the retention purge
//! below removes rows, and only once they are older than the retention period
//! (default 18 months, 6 to 120, set by an Owner).

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Query, State},
    http::{HeaderMap, Method, StatusCode},
    response::Response,
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{auth::require, csv_response, err, iso, parse_date, staff::Role};
use crate::{db, error::ApiError, AppState};

pub const DEFAULT_RETENTION_MONTHS: i64 = 18;
pub const MIN_RETENTION_MONTHS: i64 = 6;
pub const MAX_RETENTION_MONTHS: i64 = 120;
const KEY: &str = "audit.retention_months";
/// An average month, in seconds.
const MONTH: i64 = 2_629_746;

pub fn retention_months(state: &AppState) -> i64 {
    state
        .db
        .c()
        .query_row("SELECT value FROM platform_settings WHERE key = ?1", params![KEY], |r| r.get::<_, String>(0))
        .optional()
        .ok()
        .flatten()
        .and_then(|v| v.parse().ok())
        .unwrap_or(DEFAULT_RETENTION_MONTHS)
}

/// Remove entries older than the retention period (raising the floor the delete trigger checks). Returns rows removed.
pub fn purge(state: &AppState, now: i64) -> Result<usize, ApiError> {
    let cutoff = now - retention_months(state) * MONTH;
    let mut c = state.db.c();
    let tx = c.transaction().map_err(db::internal)?;
    // The floor only moves forward.
    tx.execute("UPDATE audit_purge_floor SET before_ts = MAX(before_ts, ?1) WHERE id = 1", params![cutoff]).map_err(db::internal)?;
    let n = tx.execute("DELETE FROM platform_audit WHERE ts < ?1", params![cutoff]).map_err(db::internal)?;
    tx.commit().map_err(db::internal)?;
    Ok(n)
}

const COLS: &str = "id, ts, operator, actor_role, ip, action, target_type, target, result, detail, reason, before_value, after_value, request_id";

fn rows(state: &AppState, q: &HashMap<String, String>, max: i64) -> Result<Vec<Value>, ApiError> {
    let mut sql = format!("SELECT {COLS} FROM platform_audit WHERE 1=1");
    let mut args: Vec<rusqlite::types::Value> = Vec::new();
    let mut add = |sql: &mut String, cond: &str, v: rusqlite::types::Value| {
        args.push(v);
        sql.push_str(&cond.replace('?', &format!("?{}", args.len())));
    };
    let get = |k: &str| q.get(k).map(|s| s.trim()).filter(|s| !s.is_empty());
    if let Some(o) = get("operator") {
        add(&mut sql, " AND operator = ?", o.to_ascii_lowercase().into());
    }
    if let Some(r) = get("role") {
        add(&mut sql, " AND actor_role = ?", r.to_string().into());
    }
    if let Some(a) = get("action") {
        add(&mut sql, " AND action LIKE ? ESCAPE '\\'", format!("{}%", like_escape(a)).into());
    }
    if let Some(r) = get("result") {
        add(&mut sql, " AND result = ?", r.to_string().into());
    }
    if let Some(t) = get("targetType") {
        add(&mut sql, " AND target_type = ?", t.to_string().into());
    }
    if let Some(t) = get("target") {
        add(&mut sql, " AND target = ?", t.to_string().into());
    }
    if let Some(t) = get("requestId") {
        add(&mut sql, " AND request_id = ?", t.to_string().into());
    }
    if let Some(t) = get("q") {
        // The same placeholder three times.
        add(&mut sql, " AND (target LIKE ? ESCAPE '\\' OR detail LIKE ? ESCAPE '\\' OR reason LIKE ? ESCAPE '\\')", format!("%{}%", like_escape(t)).into());
    }
    if let Some(f) = get("from").and_then(parse_date) {
        add(&mut sql, " AND ts >= ?", f.into());
    }
    if let Some(t) = get("to").and_then(parse_date) {
        add(&mut sql, " AND ts < ?", (t + 86_400).into());
    }
    if let Some(b) = get("before").and_then(|b| b.parse::<i64>().ok()) {
        add(&mut sql, " AND id < ?", b.into());
    }
    if get("includeRequests") != Some("true") && get("action") != Some("request") {
        sql.push_str(" AND action <> 'request'");
    }
    let limit = get("limit").and_then(|l| l.parse::<i64>().ok()).unwrap_or(100).clamp(1, max);
    sql.push_str(&format!(" ORDER BY id DESC LIMIT {limit}"));
    let c = state.db.c();
    let mut st = c.prepare(&sql).map_err(db::internal)?;
    let parse = |s: Option<String>| s.and_then(|s| serde_json::from_str::<Value>(&s).ok()).unwrap_or(Value::Null);
    let out = st
        .query_map(rusqlite::params_from_iter(args.iter()), |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?, "at": iso(r.get(1)?), "operator": r.get::<_, String>(2)?, "role": r.get::<_, String>(3)?,
                "ip": r.get::<_, String>(4)?, "action": r.get::<_, String>(5)?, "targetType": r.get::<_, String>(6)?, "target": r.get::<_, String>(7)?,
                "result": r.get::<_, String>(8)?, "detail": r.get::<_, String>(9)?, "reason": r.get::<_, String>(10)?,
                "before": parse(r.get(11)?), "after": parse(r.get(12)?), "requestId": r.get::<_, String>(13)?,
            }))
        })
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(out)
}

fn like_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")
}

/// Support reads only its own entries, whatever it asks for.
fn scoped(op: &super::auth::Op, mut q: HashMap<String, String>) -> HashMap<String, String> {
    if op.role == Role::Support {
        q.insert("operator".into(), op.email.clone());
    }
    q
}

/// `GET /op/v1/audit?operator=&role=&action=&result=&targetType=&target=&requestId=&q=&from=&to=&before=&limit=&includeRequests=`
pub async fn audit(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let q = scoped(&op, q);
    let events = rows(&state, &q, 1000)?;
    let next = events.last().and_then(|e| e["id"].as_i64());
    Ok(Json(json!({"events": events, "nextBefore": next, "scope": if op.role == Role::Support { "own" } else { "all" }, "retentionMonths": retention_months(&state)})))
}

const CSV_COLS: [&str; 14] = ["id", "at", "operator", "role", "ip", "action", "targetType", "target", "result", "reason", "detail", "before", "after", "requestId"];

/// `GET /op/v1/audit.csv` (same filters, up to 50,000 rows).
pub async fn audit_csv(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Response, ApiError> {
    let op = require(&state, &method, &headers)?;
    let mut q = scoped(&op, q);
    q.entry("limit".into()).or_insert_with(|| "50000".into());
    let list = rows(&state, &q, 50_000)?;
    op.record(&state, "audit.export", "", "ok", &format!("{} rows", list.len()));
    let s = |v: &Value| match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    };
    let out = list.iter().map(|r| CSV_COLS.iter().map(|k| s(&r[*k])).collect()).collect();
    Ok(csv_response(
        "fllare-platform-audit.csv",
        &["id", "at", "operator", "role", "ip", "action", "target_type", "target", "result", "reason", "detail", "before", "after", "request_id"],
        out,
    ))
}

/// `GET /op/v1/settings/audit-retention` → `{months, default, min, max, oldestEntryAt}`
pub async fn retention_get(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let oldest: Option<i64> = state.db.c().query_row("SELECT MIN(ts) FROM platform_audit", [], |r| r.get(0)).map_err(db::internal)?;
    Ok(Json(json!({
        "months": retention_months(&state), "default": DEFAULT_RETENTION_MONTHS, "min": MIN_RETENTION_MONTHS, "max": MAX_RETENTION_MONTHS,
        "oldestEntryAt": oldest.map(iso), "purge": "hourly, by the audit_retention job",
    })))
}

/// `PUT /op/v1/settings/audit-retention {months, reason}` → the retention settings. A reason is required.
pub async fn retention_put(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {months, reason}"))?;
    let before = retention_months(&state);
    let reason = b["reason"].as_str().unwrap_or("").trim().to_string();
    let result = (|| {
        let months = b["months"].as_i64().ok_or_else(|| ApiError::bad_request("expected {months, reason}"))?;
        if !(MIN_RETENTION_MONTHS..=MAX_RETENTION_MONTHS).contains(&months) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_months", format!("keep entries {MIN_RETENTION_MONTHS} to {MAX_RETENTION_MONTHS} months")));
        }
        if reason.is_empty() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why the retention changes"));
        }
        state
            .db
            .c()
            .execute(
                "INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
                params![KEY, months.to_string(), op.email, db::now()],
            )
            .map_err(db::internal)?;
        Ok(months)
    })();
    op.change(
        &state,
        "settings.audit_retention",
        "settings",
        "audit.retention_months",
        result.as_ref().map_or_else(|e| e.code, |_| "ok"),
        &reason,
        Some(json!({"months": before})),
        result.as_ref().ok().map(|m| json!({"months": m})),
    );
    result?;
    retention_get(State(state), Method::GET, headers).await
}

#[cfg(test)]
mod tests {
    #[test]
    fn like_patterns_are_escaped() {
        assert_eq!(super::like_escape("50%_a\\b"), "50\\%\\_a\\\\b");
    }
}
