//! Delivery and the outbound queue.
//!
//! Live facts come from the engine's queue (through `stalwart.rs`): every
//! queued message's envelope (sender, recipients), per-recipient state,
//! retry schedule and the last error the remote server gave. Never content:
//! not the subject, not the body. History ("queue depth over time") comes
//! from a sample the `queue_monitor` job stores every minute, so it starts
//! when the job first runs and is kept 30 days.
//!
//! Operations can retry a message now or cancel it (with a reason).

use std::collections::{BTreeMap, HashMap};

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::params;
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found};
use crate::{admin, db, error::ApiError, mailjobs::parse_time, stalwart::{QueueChange, QueuedMessage}, AppState};

fn busy() -> ApiError {
    err(StatusCode::CONFLICT, "message_busy", "the mail engine is delivering this message right now; try again in a moment")
}

/// How many messages one look at the queue reads (the total is always exact).
pub const READ_LIMIT: usize = 2000;
/// Queue samples are kept this long.
pub const KEEP_DAYS: i64 = 30;

fn domain(addr: &str) -> String {
    addr.rsplit_once('@').map(|(_, d)| d.to_string()).unwrap_or_default()
}

/// Why a recipient is waiting, in one short key: the remote server's enhanced code or reply code, else the error type.
fn reason_key(r: &crate::stalwart::QueuedRecipient) -> Option<String> {
    if r.status != "temporary_failure" && r.status != "permanent_failure" {
        return None;
    }
    Some(match (&r.response_enhanced, r.response_code, &r.error_type) {
        (Some(e), _, _) => format!("smtp {e}"),
        (None, Some(c), _) => format!("smtp {c}"),
        (None, None, Some(t)) => t.clone(),
        _ => "unknown".into(),
    })
}

struct Facts {
    total: u64,
    read: usize,
    recipients: usize,
    deferred: usize,
    failed: usize,
    oldest: Option<i64>,
    by_domain: BTreeMap<String, (usize, usize)>,
    reasons: BTreeMap<String, (usize, String)>,
}

fn facts(total: u64, list: &[QueuedMessage]) -> Facts {
    let mut f = Facts { total, read: list.len(), recipients: 0, deferred: 0, failed: 0, oldest: None, by_domain: BTreeMap::new(), reasons: BTreeMap::new() };
    for m in list {
        if let Some(t) = m.created_at.as_deref().and_then(parse_time) {
            f.oldest = Some(f.oldest.map_or(t, |o: i64| o.min(t)));
        }
        for r in m.recipients.iter().filter(|r| r.status != "completed") {
            f.recipients += 1;
            let e = f.by_domain.entry(domain(&r.address)).or_default();
            e.0 += 1;
            match r.status.as_str() {
                "temporary_failure" => {
                    f.deferred += 1;
                    e.1 += 1;
                }
                "permanent_failure" => f.failed += 1,
                _ => {}
            }
            if let Some(k) = reason_key(r) {
                let ex = r.response_message.clone().or_else(|| r.error_message.clone()).unwrap_or_default().chars().take(200).collect();
                f.reasons.entry(k).or_insert((0, ex)).0 += 1;
            }
        }
    }
    f
}

/// One look at the queue, stored for the history (the `queue_monitor` job, every minute).
pub async fn sample(state: &AppState) -> Result<(), ApiError> {
    let (total, list) = admin::stalwart(state).queued_messages(READ_LIMIT).await?;
    let f = facts(total, &list);
    let now = db::now();
    let by_domain: serde_json::Map<String, Value> = f.by_domain.iter().map(|(d, (n, def))| (d.clone(), json!([n, def]))).collect();
    let reasons: serde_json::Map<String, Value> = f.reasons.iter().map(|(k, (n, _))| (k.clone(), json!(n))).collect();
    let c = state.db.c();
    c.execute(
        "INSERT OR REPLACE INTO queue_samples (ts, messages, recipients, deferred, oldest_at, by_domain, reasons) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![now, f.total as i64, f.recipients as i64, f.deferred as i64, f.oldest, Value::Object(by_domain).to_string(), Value::Object(reasons).to_string()],
    )
    .map_err(db::internal)?;
    c.execute("DELETE FROM queue_samples WHERE ts < ?1", params![now - KEEP_DAYS * 86_400]).map_err(db::internal)?;
    Ok(())
}

pub fn spawn_worker(state: AppState) {
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(20)).await;
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(60));
        loop {
            tick.tick().await;
            let r = sample(&state).await;
            if let Err(e) = &r {
                tracing::warn!(error = %e.message, "queue sample failed");
            }
            super::job_ran(&state.db, "queue_monitor", r.map_err(|e| e.message));
        }
    });
}

fn org_of(state: &AppState, sender: &str) -> Value {
    match crate::workspaces::for_email(state, sender) {
        Ok(Some(ws)) => json!({"id": ws.id, "name": ws.name}),
        _ => Value::Null,
    }
}

fn message_json(state: &AppState, m: &QueuedMessage, now: i64) -> Value {
    let created = m.created_at.as_deref().and_then(parse_time);
    json!({
        "id": m.id, "createdAt": created.map(iso), "ageSeconds": created.map(|t| (now - t).max(0)), "nextRetry": m.next_retry.as_deref().and_then(parse_time).map(iso),
        "sender": m.return_path, "senderOrganization": org_of(state, &m.return_path), "size": m.size, "flags": m.flags,
        "recipients": m.recipients.iter().map(|r| json!({
            "address": r.address, "domain": domain(&r.address), "status": r.status, "retryCount": r.retry_count,
            "retryDue": r.retry_due.as_deref().and_then(parse_time).map(iso), "expiresAt": r.expires_at.as_deref().and_then(parse_time).map(iso),
            "lastError": if r.status == "temporary_failure" || r.status == "permanent_failure" {
                json!({"type": r.error_type, "message": r.error_message, "remoteHost": r.remote_host, "code": r.response_code, "enhanced": r.response_enhanced, "response": r.response_message})
            } else { Value::Null },
        })).collect::<Vec<_>>(),
    })
}

/// `GET /op/v1/queue?hours=24` → the queue now (from the engine) and its history (from the samples).
pub async fn summary(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let now = db::now();
    let hours = q.get("hours").and_then(|h| h.parse::<i64>().ok()).unwrap_or(24).clamp(1, KEEP_DAYS * 24);
    let live = match admin::stalwart(&state).queued_messages(READ_LIMIT).await {
        Ok((total, list)) => {
            let f = facts(total, &list);
            let mut senders: BTreeMap<String, (Value, usize)> = BTreeMap::new();
            for m in &list {
                let org = org_of(&state, &m.return_path);
                let key = org["id"].as_str().map(str::to_string).unwrap_or_else(|| format!("sender:{}", domain(&m.return_path)));
                senders.entry(key).or_insert((if org.is_null() { json!({"domain": domain(&m.return_path)}) } else { org }, 0)).1 += 1;
            }
            let mut by_dest: Vec<Value> = f.by_domain.iter().map(|(d, (n, def))| json!({"domain": d, "recipients": n, "deferred": def})).collect();
            by_dest.sort_by(|a, b| b["recipients"].as_u64().cmp(&a["recipients"].as_u64()));
            let mut reasons: Vec<Value> = f.reasons.iter().map(|(k, (n, ex))| json!({"reason": k, "recipients": n, "example": ex})).collect();
            reasons.sort_by(|a, b| b["recipients"].as_u64().cmp(&a["recipients"].as_u64()));
            let mut by_sender: Vec<Value> = senders.into_values().map(|(o, n)| json!({"organization": o, "messages": n})).collect();
            by_sender.sort_by(|a, b| b["messages"].as_u64().cmp(&a["messages"].as_u64()));
            json!({
                "available": true, "messages": f.total, "read": f.read, "complete": f.read as u64 >= f.total,
                "recipients": f.recipients, "deferred": f.deferred, "failed": f.failed,
                "oldestAt": f.oldest.map(iso), "oldestAgeSeconds": f.oldest.map(|t| (now - t).max(0)),
                "byDestination": by_dest.into_iter().take(50).collect::<Vec<_>>(), "bySender": by_sender.into_iter().take(50).collect::<Vec<_>>(), "reasons": reasons,
            })
        }
        Err(e) => json!({"available": false, "reason": e.message}),
    };
    let since = now - hours * 3600;
    let history: Vec<Value> = {
        let c = state.db.c();
        let mut st = c.prepare("SELECT ts, messages, recipients, deferred, oldest_at FROM queue_samples WHERE ts >= ?1 ORDER BY ts").map_err(db::internal)?;
        let rows: Vec<(i64, i64, i64, i64, Option<i64>)> = st.query_map(params![since], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))).map_err(db::internal)?.filter_map(Result::ok).collect();
        // At most 288 points: keep the highest depth of each bucket.
        let step = (rows.len() / 288).max(1);
        rows.chunks(step)
            .filter_map(|c| c.iter().max_by_key(|r| r.1))
            .map(|(ts, m, rc, d, o)| json!({"at": iso(*ts), "messages": m, "recipients": rc, "deferred": d, "oldestAgeSeconds": o.map(|o| (ts - o).max(0))}))
            .collect()
    };
    let first: Option<i64> = state.db.c().query_row("SELECT MIN(ts) FROM queue_samples", [], |r| r.get(0)).map_err(db::internal)?;
    Ok(Json(json!({
        "checkedAt": iso(now), "live": live, "history": history, "historySince": first.map(iso), "sampleEverySeconds": 60,
        "content": "never shown: only envelope addresses, sizes, timings and the remote server's replies",
    })))
}

/// `GET /op/v1/queue/messages?domain=&status=scheduled|temporary_failure|permanent_failure&sender=&workspace=&limit=` → `{total, read, messages}`
pub async fn messages(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let now = db::now();
    let (total, list) = admin::stalwart(&state).queued_messages(READ_LIMIT).await?;
    let want = |k: &str| q.get(k).map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty());
    let (dom, status, sender, ws) = (want("domain"), want("status"), want("sender"), q.get("workspace").filter(|s| !s.is_empty()).cloned());
    let limit = q.get("limit").and_then(|l| l.parse::<usize>().ok()).unwrap_or(100).clamp(1, 500);
    let mut out: Vec<Value> = list
        .iter()
        .filter(|m| dom.as_ref().is_none_or(|d| m.recipients.iter().any(|r| &domain(&r.address) == d)))
        .filter(|m| status.as_ref().is_none_or(|s| m.recipients.iter().any(|r| &r.status == s)))
        .filter(|m| sender.as_ref().is_none_or(|s| m.return_path.contains(s.as_str())))
        .map(|m| message_json(&state, m, now))
        .filter(|v| ws.as_ref().is_none_or(|w| v["senderOrganization"]["id"].as_str() == Some(w.as_str())))
        .collect();
    out.sort_by(|a, b| b["ageSeconds"].as_i64().cmp(&a["ageSeconds"].as_i64()));
    let matched = out.len();
    Ok(Json(json!({"total": total, "read": list.len(), "matched": matched, "messages": out.into_iter().take(limit).collect::<Vec<_>>()})))
}

/// `GET /op/v1/queue/messages/{id}` → `{message}` (404 once it left the queue).
pub async fn message(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let m = admin::stalwart(&state).queued_message(&id).await?.ok_or_else(|| not_found("queued message"))?;
    Ok(Json(json!({"message": message_json(&state, &m, db::now())})))
}

fn reason_of(body: &[u8]) -> String {
    serde_json::from_slice::<Value>(body).ok().and_then(|v| v["reason"].as_str().map(|s| s.trim().to_string())).unwrap_or_default()
}

fn brief(m: &QueuedMessage) -> Value {
    json!({"sender": m.return_path, "recipients": m.recipients.iter().map(|r| r.address.clone()).collect::<Vec<_>>(), "nextRetry": m.next_retry})
}

/// `POST /op/v1/queue/messages/{id}/retry {reason?}` → `{message}`: the next attempt happens now.
pub async fn retry(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = reason_of(&body);
    let sw = admin::stalwart(&state);
    let before = sw.queued_message(&id).await?;
    let now = db::now();
    let result = match &before {
        None => Err(not_found("queued message")),
        Some(_) => match sw.retry_queued(&id, &iso(now)).await {
            Ok(QueueChange::Done) => Ok(()),
            Ok(QueueChange::Busy) => Err(busy()),
            Ok(QueueChange::NotFound) => Err(not_found("queued message")),
            Err(e) => Err(e),
        },
    };
    op.change(&state, "queue.retry", "queued_message", &id, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &reason, before.as_ref().map(brief), Some(json!({"nextRetry": iso(now)})));
    result?;
    let m = sw.queued_message(&id).await?;
    Ok(Json(json!({"message": m.map(|m| message_json(&state, &m, now))})))
}

/// `DELETE /op/v1/queue/messages/{id}` with `{reason}` → 204: no further attempts and no bounce to the sender.
/// 409 `message_busy` while the engine is in the middle of a delivery attempt.
pub async fn cancel(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<StatusCode, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = reason_of(&body);
    let sw = admin::stalwart(&state);
    let before = sw.queued_message(&id).await?;
    let result = async {
        if reason.is_empty() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "reason_required", "say why the message is cancelled"));
        }
        if before.is_none() {
            return Err(not_found("queued message"));
        }
        match sw.cancel_queued(&id).await? {
            QueueChange::Done => Ok(()),
            QueueChange::Busy => Err(busy()),
            QueueChange::NotFound => Err(not_found("queued message")),
        }
    }
    .await;
    op.change(&state, "queue.cancel", "queued_message", &id, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &reason, before.as_ref().map(brief), Some(json!({"cancelled": true})));
    result?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stalwart::QueuedRecipient;

    fn rcpt(addr: &str, status: &str, enhanced: Option<&str>, kind: Option<&str>) -> QueuedRecipient {
        QueuedRecipient {
            address: addr.into(), status: status.into(), retry_count: 1, retry_due: None, expires_at: None, error_type: kind.map(str::to_string),
            error_message: Some("boom".into()), remote_host: None, response_code: None, response_enhanced: enhanced.map(str::to_string), response_message: None,
        }
    }

    #[test]
    fn queue_facts_by_destination_and_reason() {
        let m = |id: &str, at: &str, r: Vec<QueuedRecipient>| QueuedMessage { id: id.into(), created_at: Some(at.into()), next_retry: None, return_path: "a@x.co".into(), size: 1, flags: vec![], recipients: r };
        let list = vec![
            m("1", "2026-12-01T10:00:00Z", vec![rcpt("a@gmail.com", "temporary_failure", Some("4.7.0"), None), rcpt("b@gmail.com", "scheduled", None, None)]),
            m("2", "2026-12-01T09:00:00Z", vec![rcpt("c@yahoo.com", "temporary_failure", None, Some("tlsError")), rcpt("d@x.co", "completed", None, None)]),
        ];
        let f = facts(5, &list);
        assert_eq!((f.total, f.read, f.recipients, f.deferred), (5, 2, 3, 2));
        assert_eq!(f.by_domain["gmail.com"], (2, 1));
        assert!(!f.by_domain.contains_key("x.co"), "delivered recipients do not count");
        assert_eq!(f.reasons["smtp 4.7.0"].0, 1);
        assert_eq!(f.reasons["tlsError"].0, 1);
        assert_eq!(f.oldest, parse_time("2026-12-01T09:00:00Z"));
    }
}
