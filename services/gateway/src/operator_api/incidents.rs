//! Incidents and maintenance, with a timeline of updates and the affected
//! components. Each incident and each update is internal unless marked
//! `public`; `GET /op/v1/incidents/public` is exactly what a future public
//! status page would show (public incidents, public updates, no staff names).

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found, parse_date};
use crate::{db, error::ApiError, AppState};

pub const COMPONENTS: &[(&str, &str)] = &[
    ("mail_delivery", "Sending mail"),
    ("mail_receiving", "Receiving mail"),
    ("web_app", "Web app"),
    ("mail_apps", "Mail apps (IMAP, SMTP)"),
    ("calendar_contacts", "Calendar and contacts"),
    ("admin_console", "Customer admin"),
    ("signup", "Signup and onboarding"),
    ("api", "API"),
];
pub const INCIDENT_STATUSES: [&str; 4] = ["investigating", "identified", "monitoring", "resolved"];
pub const MAINTENANCE_STATUSES: [&str; 4] = ["scheduled", "in_progress", "completed", "cancelled"];
pub const IMPACTS: [&str; 4] = ["none", "minor", "major", "critical"];

fn statuses(kind: &str) -> &'static [&'static str] {
    if kind == "maintenance" { &MAINTENANCE_STATUSES } else { &INCIDENT_STATUSES }
}

fn closed(status: &str) -> bool {
    matches!(status, "resolved" | "completed" | "cancelled")
}

fn time_of(v: &Value) -> Result<Option<i64>, ApiError> {
    match v {
        Value::Null => Ok(None),
        Value::String(s) => crate::mailjobs::parse_time(s).or_else(|| parse_date(s)).map(Some).ok_or_else(|| err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_time", "times are RFC 3339 (2026-12-01T10:00:00Z)")),
        _ => Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_time", "times are RFC 3339 strings")),
    }
}

fn components_of(v: &Value) -> Result<Vec<String>, ApiError> {
    let list = v.as_array().ok_or_else(|| err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_components", "components is a list of component ids"))?;
    let mut out = Vec::new();
    for c in list {
        let c = c.as_str().unwrap_or("");
        if !COMPONENTS.iter().any(|(id, _)| *id == c) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_components", format!("unknown component {c:?}")));
        }
        if !out.iter().any(|x| x == c) {
            out.push(c.to_string());
        }
    }
    Ok(out)
}

struct Row {
    id: i64,
    kind: String,
    title: String,
    status: String,
    impact: String,
    components: Vec<String>,
    public: bool,
    public_title: Option<String>,
    started_at: Option<i64>,
    resolved_at: Option<i64>,
    scheduled_start: Option<i64>,
    scheduled_end: Option<i64>,
    created_by: String,
    created_at: i64,
    updated_at: i64,
}

const COLS: &str = "id, kind, title, status, impact, components, public, public_title, started_at, resolved_at, scheduled_start, scheduled_end, created_by, created_at, updated_at";

fn row(r: &rusqlite::Row) -> rusqlite::Result<Row> {
    Ok(Row {
        id: r.get(0)?,
        kind: r.get(1)?,
        title: r.get(2)?,
        status: r.get(3)?,
        impact: r.get(4)?,
        components: serde_json::from_str(&r.get::<_, String>(5)?).unwrap_or_default(),
        public: r.get(6)?,
        public_title: r.get(7)?,
        started_at: r.get(8)?,
        resolved_at: r.get(9)?,
        scheduled_start: r.get(10)?,
        scheduled_end: r.get(11)?,
        created_by: r.get(12)?,
        created_at: r.get(13)?,
        updated_at: r.get(14)?,
    })
}

fn updates(state: &AppState, id: i64, public_only: bool) -> Result<Vec<Value>, ApiError> {
    let c = state.db.c();
    let mut st = c.prepare("SELECT id, at, status, message, public, author FROM incident_updates WHERE incident_id = ?1 ORDER BY id DESC").map_err(db::internal)?;
    let v = st
        .query_map(params![id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, bool>(4)?, r.get::<_, String>(5)?)))
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .filter(|u| !public_only || u.4)
        .map(|(uid, at, status, message, public, author)| {
            if public_only {
                json!({"at": iso(at), "status": status, "message": message})
            } else {
                json!({"id": uid, "at": iso(at), "status": status, "message": message, "public": public, "author": author})
            }
        })
        .collect();
    Ok(v)
}

fn to_json(state: &AppState, r: &Row, with_updates: bool) -> Result<Value, ApiError> {
    let ups = updates(state, r.id, false)?;
    let mut v = json!({
        "id": r.id, "kind": r.kind, "title": r.title, "status": r.status, "impact": r.impact, "active": !closed(&r.status),
        "components": r.components.iter().map(|c| json!({"id": c, "label": COMPONENTS.iter().find(|(i, _)| i == c).map(|(_, l)| *l)})).collect::<Vec<_>>(),
        "public": r.public, "publicTitle": r.public_title, "startedAt": r.started_at.map(iso), "resolvedAt": r.resolved_at.map(iso),
        "scheduledStart": r.scheduled_start.map(iso), "scheduledEnd": r.scheduled_end.map(iso),
        "createdBy": r.created_by, "createdAt": iso(r.created_at), "updatedAt": iso(r.updated_at),
        "latestUpdate": ups.first().cloned(),
    });
    if with_updates {
        v["updates"] = json!(ups);
    }
    Ok(v)
}

fn load(state: &AppState, id: i64) -> Result<Row, ApiError> {
    state.db.c().query_row(&format!("SELECT {COLS} FROM incidents WHERE id = ?1"), params![id], row).optional().map_err(db::internal)?.ok_or_else(|| not_found("incident"))
}

fn rows(state: &AppState, where_: &str) -> Result<Vec<Row>, ApiError> {
    let c = state.db.c();
    let mut st = c.prepare(&format!("SELECT {COLS} FROM incidents WHERE {where_} ORDER BY id DESC LIMIT 500")).map_err(db::internal)?;
    let v = st.query_map([], row).map_err(db::internal)?.filter_map(Result::ok).collect();
    Ok(v)
}

/// `GET /op/v1/incidents?status=active|closed|all&kind=incident|maintenance` → `{incidents, components}`
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let status = match q.get("status").map(String::as_str).unwrap_or("all") {
        "active" => "status NOT IN ('resolved', 'completed', 'cancelled')",
        "closed" => "status IN ('resolved', 'completed', 'cancelled')",
        _ => "1=1",
    };
    let kind = match q.get("kind").map(String::as_str) {
        Some("incident") => " AND kind = 'incident'",
        Some("maintenance") => " AND kind = 'maintenance'",
        _ => "",
    };
    let list: Vec<Value> = rows(&state, &format!("{status}{kind}"))?.iter().map(|r| to_json(&state, r, false)).collect::<Result<_, _>>()?;
    Ok(Json(json!({"incidents": list, "components": COMPONENTS.iter().map(|(id, l)| json!({"id": id, "label": l})).collect::<Vec<_>>(),
        "statuses": {"incident": INCIDENT_STATUSES, "maintenance": MAINTENANCE_STATUSES}, "impacts": IMPACTS})))
}

/// `POST /op/v1/incidents {kind, title, impact, components, message, status?, public?, publicTitle?, scheduledStart?, scheduledEnd?}` → 201 `{incident}`
pub async fn create(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {kind, title, impact, components, message}"))?;
    let result = (|| {
        let kind = b["kind"].as_str().unwrap_or("incident");
        if kind != "incident" && kind != "maintenance" {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_kind", "kind must be incident or maintenance"));
        }
        let title = b["title"].as_str().unwrap_or("").trim().to_string();
        let message = b["message"].as_str().unwrap_or("").trim().to_string();
        if title.is_empty() || title.chars().count() > 200 || message.is_empty() || message.chars().count() > 5000 {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_text", "a title (up to 200 characters) and a first update message (up to 5,000) are required"));
        }
        let impact = b["impact"].as_str().unwrap_or(if kind == "maintenance" { "none" } else { "" });
        if !IMPACTS.contains(&impact) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_impact", "impact must be none, minor, major or critical"));
        }
        let components = components_of(&b["components"])?;
        if components.is_empty() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_components", "name at least one affected component"));
        }
        let status = b["status"].as_str().unwrap_or(if kind == "maintenance" { "scheduled" } else { "investigating" });
        if !statuses(kind).contains(&status) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_status", format!("a {kind} status is one of {}", statuses(kind).join(", "))));
        }
        let (start, end) = (time_of(&b["scheduledStart"])?, time_of(&b["scheduledEnd"])?);
        if kind == "maintenance" && (start.is_none() || end.is_none() || start >= end) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_window", "maintenance needs scheduledStart before scheduledEnd"));
        }
        let public = b["public"].as_bool().unwrap_or(false);
        let now = db::now();
        let started = (kind == "incident" || status == "in_progress").then_some(now);
        let mut c = state.db.c();
        let tx = c.transaction().map_err(db::internal)?;
        tx.execute(
            "INSERT INTO incidents (kind, title, status, impact, components, public, public_title, started_at, resolved_at, scheduled_start, scheduled_end, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?13)",
            params![kind, title, status, impact, json!(components).to_string(), public, b["publicTitle"].as_str().map(str::trim).filter(|s| !s.is_empty()), started, closed(status).then_some(now), start, end, op.email, now],
        )
        .map_err(db::internal)?;
        let id = tx.last_insert_rowid();
        tx.execute("INSERT INTO incident_updates (incident_id, at, status, message, public, author) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params![id, now, status, message, public, op.email]).map_err(db::internal)?;
        tx.commit().map_err(db::internal)?;
        Ok(id)
    })();
    op.change(&state, "incident.create", "incident", &result.as_ref().map(|i| i.to_string()).unwrap_or_default(), result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", None, Some(json!({"title": b["title"], "status": b["status"], "impact": b["impact"]})));
    let id = result?;
    Ok((StatusCode::CREATED, Json(json!({"incident": to_json(&state, &load(&state, id)?, true)?}))))
}

/// `GET /op/v1/incidents/{id}` → `{incident}` with every update.
pub async fn detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<i64>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    Ok(Json(json!({"incident": to_json(&state, &load(&state, id)?, true)?})))
}

/// `PATCH /op/v1/incidents/{id} {title?, impact?, components?, public?, publicTitle?, scheduledStart?, scheduledEnd?}` → `{incident}`
pub async fn update(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<i64>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected a JSON object"))?;
    let before = load(&state, id)?;
    let result = (|| {
        let mut sets: Vec<(&str, rusqlite::types::Value)> = Vec::new();
        if let Some(t) = b.get("title") {
            let t = t.as_str().unwrap_or("").trim().to_string();
            if t.is_empty() || t.chars().count() > 200 {
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_text", "a title of up to 200 characters"));
            }
            sets.push(("title", t.into()));
        }
        if let Some(i) = b.get("impact") {
            let i = i.as_str().unwrap_or("");
            if !IMPACTS.contains(&i) {
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_impact", "impact must be none, minor, major or critical"));
            }
            sets.push(("impact", i.to_string().into()));
        }
        if let Some(c) = b.get("components") {
            let c = components_of(c)?;
            if c.is_empty() {
                return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_components", "name at least one affected component"));
            }
            sets.push(("components", json!(c).to_string().into()));
        }
        if let Some(p) = b.get("public") {
            sets.push(("public", p.as_bool().unwrap_or(false).into()));
        }
        if let Some(t) = b.get("publicTitle") {
            sets.push(("public_title", t.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string).into()));
        }
        for (k, col) in [("scheduledStart", "scheduled_start"), ("scheduledEnd", "scheduled_end")] {
            if let Some(t) = b.get(k) {
                sets.push((col, time_of(t)?.into()));
            }
        }
        if sets.is_empty() {
            return Err(ApiError::bad_request("nothing to change"));
        }
        sets.push(("updated_at", db::now().into()));
        let sql = format!("UPDATE incidents SET {} WHERE id = ?{}", sets.iter().enumerate().map(|(i, (c, _))| format!("{c} = ?{}", i + 1)).collect::<Vec<_>>().join(", "), sets.len() + 1);
        let mut args: Vec<rusqlite::types::Value> = sets.into_iter().map(|(_, v)| v).collect();
        args.push(id.into());
        state.db.c().execute(&sql, rusqlite::params_from_iter(args.iter())).map_err(db::internal)?;
        Ok(())
    })();
    let after = load(&state, id)?;
    let pick = |r: &Row| json!({"title": r.title, "impact": r.impact, "components": r.components, "public": r.public, "publicTitle": r.public_title, "scheduledStart": r.scheduled_start.map(iso), "scheduledEnd": r.scheduled_end.map(iso)});
    op.change(&state, "incident.update", "incident", &id.to_string(), result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", Some(pick(&before)), Some(pick(&after)));
    result?;
    Ok(Json(json!({"incident": to_json(&state, &after, true)?})))
}

/// `POST /op/v1/incidents/{id}/updates {status, message, public?}` → 201 `{incident}`: a timeline entry; it moves the status
/// (closing statuses set `resolvedAt`, `in_progress` sets `startedAt`, reopening clears `resolvedAt`).
pub async fn add_update(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<i64>, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {status, message, public?}"))?;
    let before = load(&state, id)?;
    let result = (|| {
        let status = b["status"].as_str().unwrap_or(&before.status).to_string();
        if !statuses(&before.kind).contains(&status.as_str()) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_status", format!("a {} status is one of {}", before.kind, statuses(&before.kind).join(", "))));
        }
        let message = b["message"].as_str().unwrap_or("").trim().to_string();
        if message.is_empty() || message.chars().count() > 5000 {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_text", "write the update (up to 5,000 characters)"));
        }
        let public = b["public"].as_bool().unwrap_or(before.public);
        let now = db::now();
        let mut c = state.db.c();
        let tx = c.transaction().map_err(db::internal)?;
        tx.execute("INSERT INTO incident_updates (incident_id, at, status, message, public, author) VALUES (?1, ?2, ?3, ?4, ?5, ?6)", params![id, now, status, message, public, op.email]).map_err(db::internal)?;
        tx.execute(
            "UPDATE incidents SET status = ?2, updated_at = ?3,
               resolved_at = CASE WHEN ?4 THEN COALESCE(resolved_at, ?3) ELSE NULL END,
               started_at = CASE WHEN ?2 = 'in_progress' THEN COALESCE(started_at, ?3) ELSE started_at END
             WHERE id = ?1",
            params![id, status, now, closed(&status)],
        )
        .map_err(db::internal)?;
        tx.commit().map_err(db::internal)?;
        Ok(status)
    })();
    op.change(&state, "incident.status", "incident", &id.to_string(), result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", Some(json!({"status": before.status})), result.as_ref().ok().map(|s| json!({"status": s})));
    result?;
    Ok((StatusCode::CREATED, Json(json!({"incident": to_json(&state, &load(&state, id)?, true)?}))))
}

fn component_state(impact: &str, kind: &str) -> &'static str {
    match (kind, impact) {
        ("maintenance", _) => "under_maintenance",
        (_, "critical") => "major_outage",
        (_, "major") => "partial_outage",
        (_, "minor") => "degraded_performance",
        _ => "operational",
    }
}

fn severity(s: &str) -> u8 {
    match s {
        "major_outage" => 4,
        "partial_outage" => 3,
        "degraded_performance" => 2,
        "under_maintenance" => 1,
        _ => 0,
    }
}

/// `GET /op/v1/incidents/public` → what a public status page would show: each component's state, public active
/// incidents and maintenance in progress, scheduled maintenance, and public incidents closed in the last 7 days,
/// with public updates only and no staff names.
pub async fn public_view(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let now = db::now();
    let mut comps: Vec<(String, &str, &'static str)> = COMPONENTS.iter().map(|(id, l)| (id.to_string(), *l, "operational")).collect();
    let public = rows(&state, "public = 1")?;
    let item = |r: &Row| -> Result<Value, ApiError> {
        Ok(json!({
            "id": r.id, "kind": r.kind, "title": r.public_title.clone().unwrap_or_else(|| r.title.clone()), "status": r.status, "impact": r.impact,
            "components": r.components, "startedAt": r.started_at.map(iso), "resolvedAt": r.resolved_at.map(iso),
            "scheduledStart": r.scheduled_start.map(iso), "scheduledEnd": r.scheduled_end.map(iso), "updates": updates(&state, r.id, true)?,
        }))
    };
    let (mut active, mut scheduled, mut recent) = (Vec::new(), Vec::new(), Vec::new());
    for r in &public {
        let live = !closed(&r.status) && (r.kind == "incident" || r.status == "in_progress");
        if live {
            let st = component_state(&r.impact, &r.kind);
            for c in comps.iter_mut().filter(|c| r.components.contains(&c.0)) {
                if severity(st) > severity(c.2) {
                    c.2 = st;
                }
            }
            active.push(item(r)?);
        } else if r.kind == "maintenance" && r.status == "scheduled" && r.scheduled_end.is_some_and(|e| e > now) {
            scheduled.push(item(r)?);
        } else if closed(&r.status) && r.resolved_at.is_some_and(|t| t > now - 7 * 86_400) {
            recent.push(item(r)?);
        }
    }
    let overall = comps.iter().map(|c| c.2).max_by_key(|s| severity(s)).unwrap_or("operational");
    Ok(Json(json!({
        "generatedAt": iso(now), "overall": overall,
        "components": comps.iter().map(|(id, l, s)| json!({"id": id, "label": l, "status": s})).collect::<Vec<_>>(),
        "active": active, "scheduled": scheduled, "recent": recent,
    })))
}
