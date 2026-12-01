//! Sending limits: how many messages an organization may submit per hour and
//! per 24 hours (rolling windows).
//!
//! Defaults depend on the organization: `unverified` (its domain is not
//! proven or not verified yet), `new` (younger than `newDays`, 30 by default)
//! and `established`. Operations can change the defaults and set an override
//! per organization (with a reason). Every submission through the gateway
//! (JMAP `EmailSubmission/set` creates from the web app and API) counts and is
//! refused over the limit with 429 `sending_limit`. Mail apps sending by SMTP
//! straight to the engine are not counted.

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found};
use crate::{db, error::ApiError, workspaces::{self, Workspace}, AppState};

const KEY: &str = "limits.defaults";
pub const TIERS: [&str; 3] = ["unverified", "new", "established"];
const MAX: i64 = 1_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Pair {
    pub daily: i64,
    pub hourly: i64,
}

#[derive(Debug, Clone)]
pub struct Defaults {
    pub unverified: Pair,
    pub new: Pair,
    pub established: Pair,
    pub new_days: i64,
}

impl Defaults {
    fn tier(&self, t: &str) -> Pair {
        match t {
            "unverified" => self.unverified,
            "new" => self.new,
            _ => self.established,
        }
    }
    fn to_json(&self) -> Value {
        json!({
            "unverified": {"daily": self.unverified.daily, "hourly": self.unverified.hourly},
            "new": {"daily": self.new.daily, "hourly": self.new.hourly},
            "established": {"daily": self.established.daily, "hourly": self.established.hourly},
            "newDays": self.new_days,
        })
    }
}

pub fn defaults(state: &AppState) -> Defaults {
    let unverified_daily = state.tenancy.settings.unverified_daily_sends;
    let mut d = Defaults {
        unverified: Pair { daily: unverified_daily, hourly: unverified_daily.min(20) },
        new: Pair { daily: 500, hourly: 100 },
        established: Pair { daily: 2000, hourly: 300 },
        new_days: 30,
    };
    let stored: Option<Value> = state
        .db
        .c()
        .query_row("SELECT value FROM platform_settings WHERE key = ?1", params![KEY], |r| r.get::<_, String>(0))
        .optional()
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok());
    if let Some(v) = stored {
        let pair = |v: &Value, p: Pair| Pair { daily: v["daily"].as_i64().unwrap_or(p.daily), hourly: v["hourly"].as_i64().unwrap_or(p.hourly) };
        d.unverified = pair(&v["unverified"], d.unverified);
        d.new = pair(&v["new"], d.new);
        d.established = pair(&v["established"], d.established);
        d.new_days = v["newDays"].as_i64().unwrap_or(d.new_days);
    }
    d
}

pub fn tier_of(state: &AppState, ws: &Workspace, d: &Defaults, now: i64) -> &'static str {
    if ws.domain_pending() || !workspaces::primary_verified(state, ws) {
        "unverified"
    } else if ws.created_at > now - d.new_days * 86_400 {
        "new"
    } else {
        "established"
    }
}

struct Override {
    daily: Option<i64>,
    hourly: Option<i64>,
    reason: String,
    set_by: String,
    set_at: i64,
}

fn override_of(state: &AppState, ws: &str) -> Result<Option<Override>, ApiError> {
    state
        .db
        .c()
        .query_row("SELECT daily, hourly, reason, set_by, set_at FROM sending_limits WHERE workspace_id = ?1", params![ws], |r| {
            Ok(Override { daily: r.get(0)?, hourly: r.get(1)?, reason: r.get(2)?, set_by: r.get(3)?, set_at: r.get(4)? })
        })
        .optional()
        .map_err(db::internal)
}

/// The limits in force for an organization, and which tier it is in.
pub fn effective(state: &AppState, ws: &Workspace) -> Result<(&'static str, Pair, bool), ApiError> {
    let d = defaults(state);
    let tier = tier_of(state, ws, &d, db::now());
    let base = d.tier(tier);
    Ok(match override_of(state, &ws.id)? {
        Some(o) => (tier, Pair { daily: o.daily.unwrap_or(base.daily), hourly: o.hourly.unwrap_or(base.hourly) }, true),
        None => (tier, base, false),
    })
}

/// Messages submitted in the last hour and the last 24 hours.
pub fn usage(state: &AppState, ws: &str, now: i64) -> Result<(i64, i64), ApiError> {
    state
        .db
        .c()
        .query_row(
            "SELECT COALESCE(SUM(CASE WHEN ts > ?2 THEN 1 ELSE 0 END), 0), COUNT(*) FROM workspace_sends WHERE workspace_id = ?1 AND ts > ?3",
            params![ws, now - 3600, now - 86_400],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(db::internal)
}

/// Count `n` messages for the organization, or refuse them all (429 `sending_limit`) when either window would overflow.
pub fn allow_send(state: &AppState, ws: &Workspace, n: i64) -> Result<(), ApiError> {
    if n <= 0 {
        return Ok(());
    }
    let now = db::now();
    let (tier, lim, overridden) = effective(state, ws)?;
    state.db.c().execute("DELETE FROM workspace_sends WHERE ts <= ?1", params![now - 86_400]).map_err(db::internal)?;
    let (hour, day) = usage(state, &ws.id, now)?;
    if day + n > lim.daily || hour + n > lim.hourly {
        let msg = if tier == "unverified" && !overridden {
            "your workspace can send more mail once its domain is connected; finish the domain step in Admin".to_string()
        } else if hour + n > lim.hourly {
            format!("your workspace reached its sending limit of {} messages an hour; try again later", lim.hourly)
        } else {
            format!("your workspace reached its sending limit of {} messages a day; try again later", lim.daily)
        };
        return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "sending_limit", msg));
    }
    let c = state.db.c();
    for _ in 0..n {
        c.execute("INSERT INTO workspace_sends (workspace_id, ts) VALUES (?1, ?2)", params![ws.id, now]).map_err(db::internal)?;
    }
    Ok(())
}

pub fn org_json(state: &AppState, ws: &Workspace) -> Result<Value, ApiError> {
    let (tier, lim, _) = effective(state, ws)?;
    let base = defaults(state).tier(tier);
    let (hour, day) = usage(state, &ws.id, db::now())?;
    let o = override_of(state, &ws.id)?;
    Ok(json!({
        "tier": tier, "daily": lim.daily, "hourly": lim.hourly, "tierDefault": {"daily": base.daily, "hourly": base.hourly},
        "override": o.map(|o| json!({"daily": o.daily, "hourly": o.hourly, "reason": o.reason, "setBy": o.set_by, "setAt": iso(o.set_at)})),
        "usage": {"lastHour": hour, "last24h": day},
    }))
}

/// Organizations with an override (for Blocks & suspensions).
pub fn overrides(state: &AppState) -> Result<Vec<Value>, ApiError> {
    let mut out = Vec::new();
    for ws in workspaces::all(&state.db)? {
        if override_of(state, &ws.id)?.is_some() {
            out.push(json!({"id": ws.id, "name": ws.name, "primaryDomain": ws.primary_domain, "limits": org_json(state, &ws)?}));
        }
    }
    Ok(out)
}

const ENFORCEMENT: &str = "counted and enforced on every message submitted through the gateway (web app and API); mail apps sending by SMTP straight to the mail engine are not counted";

/// `GET /op/v1/limits` → `{defaults, organizations: [{id, name, primaryDomain, status, limits}], enforcement}`, busiest first.
pub async fn overview(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let mut orgs = Vec::new();
    for ws in workspaces::all(&state.db)?.into_iter().filter(|w| !w.deleted()) {
        orgs.push(json!({"id": ws.id, "name": ws.name, "primaryDomain": ws.primary_domain, "status": super::tenants::status_of(&ws), "limits": org_json(&state, &ws)?}));
    }
    let ratio = |v: &Value| v["limits"]["usage"]["last24h"].as_f64().unwrap_or(0.0) / v["limits"]["daily"].as_f64().unwrap_or(1.0).max(1.0);
    orgs.sort_by(|a, b| ratio(b).partial_cmp(&ratio(a)).unwrap_or(std::cmp::Ordering::Equal));
    Ok(Json(json!({"defaults": defaults(&state).to_json(), "organizations": orgs, "enforcement": ENFORCEMENT})))
}

fn pair_from(v: &Value, base: Pair) -> Result<Pair, ApiError> {
    let get = |k: &str, d: i64| -> Result<i64, ApiError> {
        match &v[k] {
            Value::Null => Ok(d),
            x => x.as_i64().filter(|n| (0..=MAX).contains(n)).ok_or_else(|| err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_limit", format!("{k} must be a whole number from 0 to {MAX}"))),
        }
    };
    Ok(Pair { daily: get("daily", base.daily)?, hourly: get("hourly", base.hourly)? })
}

/// `PUT /op/v1/limits/defaults {unverified?: {daily, hourly}, new?: {…}, established?: {…}, newDays?, reason}` → `{defaults}`
pub async fn put_defaults(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {unverified?, new?, established?, newDays?, reason}"))?;
    let before = defaults(&state);
    let reason = b["reason"].as_str().unwrap_or("").trim().to_string();
    let result = (|| {
        if reason.is_empty() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why the defaults change"));
        }
        let mut d = before.clone();
        d.unverified = pair_from(&b["unverified"], d.unverified)?;
        d.new = pair_from(&b["new"], d.new)?;
        d.established = pair_from(&b["established"], d.established)?;
        if let Some(n) = b.get("newDays").filter(|v| !v.is_null()) {
            d.new_days = n.as_i64().filter(|n| (0..=365).contains(n)).ok_or_else(|| err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_days", "newDays must be 0 to 365"))?;
        }
        state
            .db
            .c()
            .execute(
                "INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
                params![KEY, d.to_json().to_string(), op.email, db::now()],
            )
            .map_err(db::internal)?;
        Ok(d)
    })();
    op.change(&state, "limits.defaults", "settings", "sending_limits", result.as_ref().map_or_else(|e| e.code, |_| "ok"), &reason, Some(before.to_json()), result.as_ref().ok().map(Defaults::to_json));
    Ok(Json(json!({"defaults": result?.to_json()})))
}

fn ws_of(state: &AppState, id: &str) -> Result<Workspace, ApiError> {
    workspaces::get(&state.db, id)?.ok_or_else(|| not_found("workspace"))
}

/// `GET /op/v1/workspaces/{id}/limits` → `{limits}`
pub async fn org_get(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let ws = ws_of(&state, &id)?;
    Ok(Json(json!({"limits": org_json(&state, &ws)?})))
}

/// `PUT /op/v1/workspaces/{id}/limits {daily: n|null, hourly: n|null, reason}` → `{limits}` (null = the tier's default).
pub async fn org_put(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {daily, hourly, reason}"))?;
    let reason = b["reason"].as_str().unwrap_or("").trim().to_string();
    let ws = ws_of(&state, &id)?;
    let before = org_json(&state, &ws)?;
    let result = (|| {
        let get = |k: &str| -> Result<Option<i64>, ApiError> {
            match &b[k] {
                Value::Null => Ok(None),
                x => x.as_i64().filter(|n| (0..=MAX).contains(n)).map(Some).ok_or_else(|| err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_limit", format!("{k} must be a whole number from 0 to {MAX}, or null"))),
            }
        };
        let (daily, hourly) = (get("daily")?, get("hourly")?);
        if daily.is_none() && hourly.is_none() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_limit", "set daily, hourly or both (DELETE goes back to the defaults)"));
        }
        if reason.is_empty() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why this organization's limit changes"));
        }
        state
            .db
            .c()
            .execute(
                "INSERT INTO sending_limits (workspace_id, daily, hourly, reason, set_by, set_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (workspace_id) DO UPDATE SET daily = excluded.daily, hourly = excluded.hourly, reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at",
                params![ws.id, daily, hourly, reason, op.email, db::now()],
            )
            .map_err(db::internal)?;
        Ok(())
    })();
    let after = org_json(&state, &ws)?;
    let pick = |v: &Value| json!({"daily": v["daily"], "hourly": v["hourly"], "override": v["override"]});
    op.change(&state, "limits.set", "organization", &ws.id, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &reason, Some(pick(&before)), Some(pick(&after)));
    result?;
    Ok(Json(json!({"limits": after})))
}

/// `DELETE /op/v1/workspaces/{id}/limits` with `{reason}` → `{limits}` (back to the tier's defaults).
pub async fn org_delete(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["reason"].as_str().map(|s| s.trim().to_string())).unwrap_or_default();
    let ws = ws_of(&state, &id)?;
    let before = org_json(&state, &ws)?;
    let result = (|| {
        if before["override"].is_null() {
            return Err(not_found("sending limit override"));
        }
        if reason.is_empty() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why the override goes"));
        }
        state.db.c().execute("DELETE FROM sending_limits WHERE workspace_id = ?1", params![ws.id]).map_err(db::internal)?;
        Ok(())
    })();
    let after = org_json(&state, &ws)?;
    let pick = |v: &Value| json!({"daily": v["daily"], "hourly": v["hourly"], "override": v["override"]});
    op.change(&state, "limits.reset", "organization", &ws.id, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &reason, Some(pick(&before)), Some(pick(&after)));
    result?;
    Ok(Json(json!({"limits": after})))
}
