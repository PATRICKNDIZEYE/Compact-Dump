//! Deliverability: bounce and complaint rates, bounce classes, organizations
//! at risk, DMARC aggregate results, and blocklist status.
//!
//! Sources, and what each needs:
//! - **Delivered and bounced** recipients: the engine's delivery events
//!   (`engine_events.rs`), once the engine is connected (`PUT
//!   /op/v1/engine/delivery-events`). Before that the counts are absent, not zero.
//! - **Complaints**: feedback-loop (ARF) reports the engine receives at its
//!   report address (`postmaster@` by default), read by the `complaints` job
//!   every 10 minutes. They only arrive from providers whose feedback loop we
//!   are enrolled in (Yahoo, Microsoft JMRP and others; Gmail sends none), so
//!   the complaint rate is "where available".
//! - **DMARC**: the aggregate reports already collected per domain (`dmarc.rs`).
//! - **Blocklists**: `rbl.rs`.
//!
//! Thresholds follow Google's published sender guidelines: complaint rate
//! below 0.10%, never 0.30%.

use std::collections::HashMap;

use axum::{
    extract::{Query, State},
    http::{HeaderMap, Method},
    Json,
};
use rusqlite::params;
use serde_json::{json, Value};

use super::{auth::require, iso};
use crate::{admin, db, engine_events, error::ApiError, workspaces, AppState};

pub const COMPLAINT_WARN: f64 = 0.001;
pub const COMPLAINT_CRITICAL: f64 = 0.003;
pub const BOUNCE_WARN: f64 = 0.02;
pub const BOUNCE_CRITICAL: f64 = 0.05;
/// Rates are only judged above this many delivered + bounced recipients.
pub const MIN_VOLUME: i64 = 100;

fn rate(n: i64, d: i64) -> Option<f64> {
    (d > 0).then(|| ((n as f64 / d as f64) * 100_000.0).round() / 100_000.0)
}

fn level(r: Option<f64>, volume: i64, warn: f64, crit: f64) -> &'static str {
    match r {
        _ if volume < MIN_VOLUME => "low_volume",
        Some(x) if x >= crit => "critical",
        Some(x) if x >= warn => "warning",
        Some(_) => "ok",
        None => "no_data",
    }
}

/// Whether the engine's delivery events have been seen, and when last.
pub fn events_source(state: &AppState) -> Value {
    let last: Option<i64> = state.db.c().query_row("SELECT MAX(ts) FROM delivery_events", [], |r| r.get(0)).ok().flatten();
    let hook = super::platform::setting(state, super::platform::HOOK_ID);
    json!({"connected": hook.is_some(), "secretConfigured": engine_events::secret().is_some(), "lastEventAt": last.map(iso)})
}

/// Delivery numbers exist once the engine sends its events (or has sent some before).
fn has_events(state: &AppState) -> bool {
    super::platform::setting(state, super::platform::HOOK_ID).is_some() || state.db.c().query_row("SELECT 1 FROM delivery_events LIMIT 1", [], |_| Ok(())).is_ok()
}

const NO_EVENTS: &str = "the mail engine's delivery events are not connected (PUT /op/v1/engine/delivery-events), so delivered and bounced counts are unknown";

/// Delivered, bounced, hard-bounced and complaints for one organization (or all, `ws` None) since `since`.
fn counts(state: &AppState, ws: Option<&str>, since: i64) -> Result<(i64, i64, i64, i64), ApiError> {
    let c = state.db.c();
    let (d, b, h): (i64, i64, i64) = match ws {
        Some(w) => c.query_row(
            "SELECT COALESCE(SUM(kind = 'delivered'), 0), COALESCE(SUM(kind = 'bounced'), 0), COALESCE(SUM(class IN ('invalid_address', 'invalid_domain')), 0) FROM delivery_events WHERE workspace_id = ?1 AND ts >= ?2",
            params![w, since],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        ),
        None => c.query_row(
            "SELECT COALESCE(SUM(kind = 'delivered'), 0), COALESCE(SUM(kind = 'bounced'), 0), COALESCE(SUM(class IN ('invalid_address', 'invalid_domain')), 0) FROM delivery_events WHERE ts >= ?1",
            params![since],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        ),
    }
    .map_err(db::internal)?;
    let complaints: i64 = match ws {
        Some(w) => c.query_row("SELECT COUNT(*) FROM complaints WHERE workspace_id = ?1 AND feedback_type = 'abuse' AND received_at >= ?2", params![w, since], |r| r.get(0)),
        None => c.query_row("SELECT COUNT(*) FROM complaints WHERE feedback_type = 'abuse' AND received_at >= ?1", params![since], |r| r.get(0)),
    }
    .map_err(db::internal)?;
    Ok((d, b, h, complaints))
}

fn stats(d: i64, b: i64, h: i64, c: i64) -> Value {
    let attempted = d + b;
    let bounce = rate(b, attempted);
    let complaint = rate(c, d);
    json!({
        "delivered": d, "bounced": b, "hardBounced": h, "complaints": c,
        "bounceRate": bounce, "hardBounceRate": rate(h, attempted), "complaintRate": complaint,
        "bounceLevel": level(bounce, attempted, BOUNCE_WARN, BOUNCE_CRITICAL), "complaintLevel": level(complaint, d, COMPLAINT_WARN, COMPLAINT_CRITICAL),
    })
}

/// The Organization 360 page's mail health (last `days` days).
pub fn org_summary(state: &AppState, ws: &str, days: i64) -> Result<Value, ApiError> {
    let (d, b, h, c) = counts(state, Some(ws), db::now() - days * 86_400)?;
    let mut v = if has_events(state) { stats(d, b, h, c) } else { json!({"available": false, "reason": NO_EVENTS, "complaints": c}) };
    v["days"] = json!(days);
    v["source"] = events_source(state);
    Ok(v)
}

/// `GET /op/v1/deliverability?days=30` → platform rates, bounce classes, organizations and domains, DMARC, blocklists, sources.
pub async fn overview(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let days = q.get("days").and_then(|d| d.parse::<i64>().ok()).unwrap_or(30).clamp(1, engine_events::KEEP_DAYS);
    let now = db::now();
    let since = now - days * 86_400;
    let (d, b, h, c) = counts(&state, None, since)?;
    let classes: HashMap<String, i64> = {
        let conn = state.db.c();
        let mut st = conn.prepare("SELECT class, COUNT(*) FROM delivery_events WHERE kind = 'bounced' AND ts >= ?1 GROUP BY class").map_err(db::internal)?;
        let v = st.query_map(params![since], |r| Ok((r.get::<_, Option<String>>(0)?.unwrap_or_else(|| "unclassified".into()), r.get(1)?))).map_err(db::internal)?.filter_map(Result::ok).collect();
        v
    };
    let bounce_classes: Vec<Value> = engine_events::CLASSES.iter().map(|(id, label, action)| json!({"class": id, "label": label, "count": classes.get(*id).copied().unwrap_or(0), "action": action})).collect();
    // Per organization, busiest first; plus their DNS regressions.
    let mut orgs = Vec::new();
    for ws in workspaces::all(&state.db)?.into_iter().filter(|w| !w.deleted()) {
        let (od, ob, oh, oc) = counts(&state, Some(&ws.id), since)?;
        let regressions = crate::deliverability::regressions(&state, &ws.primary_domain)?.len();
        if od + ob + oc == 0 && regressions == 0 {
            continue;
        }
        let mut v = stats(od, ob, oh, oc);
        v["organization"] = json!({"id": ws.id, "name": ws.name, "primaryDomain": ws.primary_domain, "status": super::tenants::status_of(&ws)});
        v["dnsRegressions"] = json!(regressions);
        orgs.push(v);
    }
    let risk = |v: &Value| match (v["complaintLevel"].as_str(), v["bounceLevel"].as_str()) {
        (Some("critical"), _) | (_, Some("critical")) => 3,
        (Some("warning"), _) | (_, Some("warning")) => 2,
        _ if v["dnsRegressions"].as_u64().unwrap_or(0) > 0 => 1,
        _ => 0,
    };
    orgs.sort_by(|a, b| risk(b).cmp(&risk(a)).then(b["delivered"].as_i64().cmp(&a["delivered"].as_i64())));
    // By sending domain.
    let domains: Vec<Value> = {
        let conn = state.db.c();
        let mut st = conn
            .prepare("SELECT sender_domain, SUM(kind = 'delivered'), SUM(kind = 'bounced'), SUM(class IN ('invalid_address', 'invalid_domain')) FROM delivery_events WHERE ts >= ?1 GROUP BY sender_domain ORDER BY COUNT(*) DESC LIMIT 200")
            .map_err(db::internal)?;
        let v = st
            .query_map(params![since], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, i64>(3)?)))
            .map_err(db::internal)?
            .filter_map(Result::ok)
            .map(|(dom, dd, bb, hh)| {
                let mut v = stats(dd, bb, hh, 0);
                v["domain"] = json!(dom);
                if let Some(o) = v.as_object_mut() {
                    // Complaints name an organization, not a sending domain.
                    for k in ["complaints", "complaintRate", "complaintLevel"] {
                        o.remove(k);
                    }
                }
                v
            })
            .collect();
        v
    };
    // DMARC aggregate results per proven domain.
    let mut dmarc = Vec::new();
    for ws in workspaces::all(&state.db)?.into_iter().filter(|w| !w.deleted()) {
        let (reports, last) = state.db.dmarc_report_stats(&ws.primary_domain)?;
        if reports == 0 {
            continue;
        }
        let src = state.db.dmarc_sources(&ws.primary_domain, since)?;
        let total: i64 = src.iter().map(|s| s.total).sum();
        let aligned: i64 = src.iter().map(|s| s.aligned).sum();
        dmarc.push(json!({
            "domain": ws.primary_domain, "organization": {"id": ws.id, "name": ws.name}, "reports": reports, "lastReportAt": last.map(iso),
            "messages": total, "passing": aligned, "passRate": rate(aligned, total), "quarantinedOrRejected": src.iter().map(|s| s.actioned).sum::<i64>(),
            "sources": src.len(),
        }));
    }
    let rbl = super::rbl::results(&state)?;
    let complaints_polled = super::platform::setting(&state, "complaints.polled_at").and_then(|v| v.parse::<i64>().ok());
    Ok(Json(json!({
        "days": days, "generatedAt": iso(now),
        "platform": if has_events(&state) { stats(d, b, h, c) } else { json!({"available": false, "reason": NO_EVENTS, "complaints": c}) },
        "thresholds": {"complaintWarning": COMPLAINT_WARN, "complaintCritical": COMPLAINT_CRITICAL, "bounceWarning": BOUNCE_WARN, "bounceCritical": BOUNCE_CRITICAL, "minimumVolume": MIN_VOLUME,
            "source": "complaint thresholds from Google's sender guidelines (keep below 0.10%, never reach 0.30%)"},
        "bounceClasses": bounce_classes,
        "organizations": orgs,
        "domains": domains,
        "dmarc": dmarc,
        "blocklists": {"lastCheckedAt": rbl["lastCheckedAt"], "listedTargets": rbl["listedTargets"], "incompleteTargets": rbl["incompleteTargets"]},
        "sources": {
            "deliveryEvents": events_source(&state),
            "complaints": {"from": "feedback-loop (ARF) reports received by the mail engine at its report address", "lastPolledAt": complaints_polled.map(iso),
                "note": "only providers with a feedback loop Compact is enrolled in send these; Gmail sends none"},
        },
    })))
}

/// `GET /op/v1/deliverability/events?kind=delivered|bounced&class=&workspace=&recipient=&limit=&before=` → `{events, nextBefore}` (newest first).
pub async fn events(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let mut sql = String::from("SELECT id, ts, kind, workspace_id, sender, recipient, code, enhanced, class, remote_host, detail FROM delivery_events WHERE 1=1");
    let mut args: Vec<rusqlite::types::Value> = Vec::new();
    for (k, col) in [("kind", "kind"), ("class", "class"), ("workspace", "workspace_id"), ("recipient", "recipient"), ("sender", "sender")] {
        if let Some(v) = q.get(k).map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty()) {
            args.push(v.into());
            sql.push_str(&format!(" AND {col} = ?{}", args.len()));
        }
    }
    if let Some(b) = q.get("before").and_then(|b| b.parse::<i64>().ok()) {
        args.push(b.into());
        sql.push_str(&format!(" AND id < ?{}", args.len()));
    }
    let limit = q.get("limit").and_then(|l| l.parse::<i64>().ok()).unwrap_or(100).clamp(1, 1000);
    sql.push_str(&format!(" ORDER BY id DESC LIMIT {limit}"));
    let c = state.db.c();
    let mut st = c.prepare(&sql).map_err(db::internal)?;
    let list: Vec<Value> = st
        .query_map(rusqlite::params_from_iter(args.iter()), |r| {
            Ok(json!({
                "id": r.get::<_, i64>(0)?, "at": iso(r.get(1)?), "kind": r.get::<_, String>(2)?, "workspaceId": r.get::<_, Option<String>>(3)?,
                "sender": r.get::<_, String>(4)?, "recipient": r.get::<_, String>(5)?, "code": r.get::<_, Option<i64>>(6)?, "enhanced": r.get::<_, Option<String>>(7)?,
                "class": r.get::<_, Option<String>>(8)?, "remoteHost": r.get::<_, String>(9)?, "remoteReply": r.get::<_, String>(10)?,
            }))
        })
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    let next = list.last().and_then(|e| e["id"].as_i64());
    Ok(Json(json!({"events": list, "nextBefore": next, "retentionDays": engine_events::KEEP_DAYS})))
}

/// Read new feedback reports from the engine; a spam complaint naming the recipient suppresses it for the sender's organization.
pub async fn poll_complaints(state: &AppState) -> Result<usize, ApiError> {
    let reports = admin::stalwart(state).complaint_reports(500).await?;
    let mut new = 0;
    for r in reports {
        let ws = match r.original_mail_from.as_deref() {
            Some(f) => workspaces::for_email(state, f)?,
            None => None,
        };
        let at = r.received_at.as_deref().and_then(crate::mailjobs::parse_time).unwrap_or_else(db::now);
        let n = state
            .db
            .c()
            .execute(
                "INSERT OR IGNORE INTO complaints (engine_id, received_at, feedback_type, workspace_id, sender, recipient, reporter, source_ip, user_agent) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    r.id, at, r.feedback_type, ws.as_ref().map(|w| w.id.clone()), r.original_mail_from.clone().unwrap_or_default(), r.original_rcpt_to.clone().unwrap_or_default(),
                    r.reporter, r.source_ip.clone().unwrap_or_default(), r.user_agent.clone().unwrap_or_default().chars().take(200).collect::<String>(),
                ],
            )
            .map_err(db::internal)?;
        if n == 1 {
            new += 1;
            if r.feedback_type == "abuse" {
                if let (Some(ws), Some(to)) = (&ws, &r.original_rcpt_to) {
                    super::suppressions::auto(state, &ws.id, to, "complaint", &format!("spam complaint via {}", r.reporter))?;
                }
            }
        }
    }
    let now = db::now();
    state
        .db
        .c()
        .execute(
            "INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES ('complaints.polled_at', ?1, 'system', ?2)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![now.to_string(), now],
        )
        .map_err(db::internal)?;
    Ok(new)
}

/// `GET /op/v1/deliverability/complaints?workspace=&limit=` → `{complaints}` (newest first).
pub async fn complaints(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let limit = q.get("limit").and_then(|l| l.parse::<i64>().ok()).unwrap_or(100).clamp(1, 1000);
    let ws = q.get("workspace").cloned().unwrap_or_default();
    let c = state.db.c();
    let mut st = c
        .prepare("SELECT received_at, feedback_type, workspace_id, sender, recipient, reporter, source_ip, user_agent FROM complaints WHERE (?1 = '' OR workspace_id = ?1) ORDER BY received_at DESC LIMIT ?2")
        .map_err(db::internal)?;
    let list: Vec<Value> = st
        .query_map(params![ws, limit], |r| {
            Ok(json!({
                "receivedAt": iso(r.get(0)?), "feedbackType": r.get::<_, String>(1)?, "workspaceId": r.get::<_, Option<String>>(2)?, "sender": r.get::<_, String>(3)?,
                "recipient": r.get::<_, String>(4)?, "reporter": r.get::<_, String>(5)?, "sourceIp": r.get::<_, String>(6)?, "userAgent": r.get::<_, String>(7)?,
            }))
        })
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(Json(json!({"complaints": list})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rates_and_levels() {
        assert_eq!(rate(1, 1000), Some(0.001));
        assert_eq!(rate(1, 0), None);
        assert_eq!(level(Some(0.004), 1000, COMPLAINT_WARN, COMPLAINT_CRITICAL), "critical");
        assert_eq!(level(Some(0.002), 1000, COMPLAINT_WARN, COMPLAINT_CRITICAL), "warning");
        assert_eq!(level(Some(0.0), 1000, COMPLAINT_WARN, COMPLAINT_CRITICAL), "ok");
        assert_eq!(level(Some(0.5), 10, COMPLAINT_WARN, COMPLAINT_CRITICAL), "low_volume", "a handful of messages says nothing");
    }
}
