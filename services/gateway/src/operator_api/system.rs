//! System health (moved here from the customer Admin): the engine (reachable,
//! pinned digest against the running one), the gateway, the outbound queue,
//! backups and the last restore test, client and server errors, background
//! jobs, and the engine contract suite's last result.

use std::path::Path as FsPath;

use axum::{
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::params;
use serde_json::{json, Value};

use super::{auth::require, iso};
use crate::{admin, db, error::ApiError, AppState};

/// Background jobs and how often each should run (seconds).
pub const JOBS: &[(&str, &str, i64)] = &[
    ("mail_scheduler", "Snooze and reminders", 30),
    ("domain_checks", "Domain DNS checks", 60),
    ("deliverability", "Deliverability checks", 60),
    ("dmarc", "DMARC report collection", 600),
    ("import", "Mail import", 60),
    ("maintenance", "Retention and domain-claim expiry", 3600),
    ("purge", "Purge of deleted workspaces", 3600),
    ("queue_monitor", "Outbound queue sample", 60),
    ("complaints", "Feedback-loop complaint reports", 600),
    ("abuse_mailbox", "Abuse mailbox intake", 300),
    ("rbl", "DNS blocklist checks", 6 * 3600),
    ("audit_retention", "Audit log retention", 3600),
];

/// `version=… image=…` lines of `deploy/ENGINE_VERSION`.
pub fn engine_pin(file: &FsPath) -> Option<(String, String)> {
    let text = std::fs::read_to_string(file).ok()?;
    let get = |k: &str| text.lines().find_map(|l| l.trim().strip_prefix(&format!("{k}=")).map(str::to_string));
    Some((get("version")?, get("image")?))
}

fn digest_of(image: &str) -> Option<&str> {
    image.split_once('@').map(|(_, d)| d)
}

/// A status file the scripts write (`restore_test.json`, `contract_suite.json`).
pub fn snapshot_status(state: &AppState, name: &str) -> Value {
    read_json(state.operator.settings.status_dir.as_deref(), name)
}

fn read_json(dir: Option<&FsPath>, name: &str) -> Value {
    let Some(d) = dir else { return json!({"available": false, "reason": "FLLARE_STATUS_DIR is not set"}) };
    match std::fs::read_to_string(d.join(name)).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok()) {
        Some(mut v) => {
            v["available"] = json!(true);
            v
        }
        None => json!({"available": false, "reason": format!("no result recorded yet ({name})")}),
    }
}

pub fn jobs(state: &AppState, now: i64) -> Vec<Value> {
    JOBS.iter()
        .map(|(id, label, every)| {
            let row: Option<(i64, Option<i64>, Option<String>, i64)> = state
                .db
                .c()
                .query_row("SELECT last_run, last_ok, last_error, runs FROM job_runs WHERE job = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
                .ok();
            let status = match &row {
                None if *id == "abuse_mailbox" && super::abuse::mailbox().is_none() => "not_configured",
                None => "not_run",
                Some((last, _, err, _)) if now - last > every * 3 + 120 => if err.is_some() { "failing" } else { "stale" },
                Some((_, _, Some(_), _)) => "failing",
                Some(_) => "ok",
            };
            json!({
                "id": id, "label": label, "everySeconds": every, "status": status,
                "lastRunAt": row.as_ref().map(|r| iso(r.0)), "lastOkAt": row.as_ref().and_then(|r| r.1).map(iso),
                "lastError": row.as_ref().and_then(|r| r.2.clone()), "runs": row.as_ref().map_or(0, |r| r.3),
            })
        })
        .collect()
}

/// The facts System health and the Overview alerts share.
pub async fn snapshot(state: &AppState) -> Result<Value, ApiError> {
    let now = db::now();
    let sw = admin::stalwart(state);
    let t0 = std::time::Instant::now();
    let reachable = sw.reachable().await;
    let latency = t0.elapsed().as_millis() as u64;
    let o = &state.operator.settings;
    let pin = engine_pin(&o.engine_pin_file);
    let pinned_digest = pin.as_ref().and_then(|(_, i)| digest_of(i)).map(str::to_string);
    let running = o.engine_running_digest.clone();
    let queue = match sw.queue_depth().await {
        Ok(n) => json!({"available": true, "messages": n}),
        Err(e) => json!({"available": false, "reason": e.message}),
    };
    let groups = state.db.error_groups(200)?;
    let day_ago = now - 86_400;
    let hour_ago = now - 3600;
    let listed: Vec<Value> = groups
        .iter()
        .map(|g| {
            json!({
                "fingerprint": g.sample.fingerprint, "source": g.sample.source, "message": g.sample.message, "stack": g.sample.stack,
                "route": g.sample.route, "version": g.sample.version, "agent": g.sample.agent, "user": g.sample.user_id, "count": g.count, "firstSeen": iso(g.first_seen), "lastSeen": iso(g.last_seen),
            })
        })
        .collect();
    let server = groups.iter().filter(|g| g.sample.source == "server");
    let client = groups.iter().filter(|g| g.sample.source != "server");
    Ok(json!({
        "checkedAt": iso(now),
        "engine": {
            "reachable": reachable, "latencyMs": latency,
            "pinnedVersion": pin.as_ref().map(|p| p.0.clone()), "pinnedImage": pin.as_ref().map(|p| p.1.clone()), "pinnedDigest": pinned_digest,
            "runningDigest": running,
            "matchesPin": match (&pinned_digest, &running) { (Some(a), Some(b)) => json!(a == b), _ => Value::Null },
            "pinFile": o.engine_pin_file.display().to_string(),
        },
        "gateway": {
            "version": crate::ops::VERSION, "build": crate::ops::BUILD, "startedAt": iso(state.started_at),
            "uptimeSeconds": (now - state.started_at).max(0), "production": state.config.production,
        },
        "queue": queue,
        "backup": crate::ops::backup_status(state.config.backup_marker.as_deref(), now),
        "restoreTest": read_json(o.status_dir.as_deref(), "restore_test.json"),
        "contractSuite": read_json(o.status_dir.as_deref(), "contract_suite.json"),
        "errors": {
            "groups": listed,
            "client": {"groups": client.clone().count(), "last24h": client.clone().filter(|g| g.last_seen >= day_ago).map(|g| g.count).sum::<i64>(), "lastHour": client.filter(|g| g.last_seen >= hour_ago).count()},
            "server5xx": {"groups": server.clone().count(), "last24h": server.clone().filter(|g| g.last_seen >= day_ago).map(|g| g.count).sum::<i64>(), "lastHour": server.filter(|g| g.last_seen >= hour_ago).count()},
            "retentionDays": crate::ops::RETENTION_DAYS,
        },
        "jobs": jobs(state, now),
    }))
}

/// `GET /op/v1/system`
pub async fn system(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    Ok(Json(snapshot(&state).await?))
}

/// `DELETE /op/v1/system/errors/{fingerprint}` → 204: mark an error group as dealt with.
pub async fn dismiss(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(fp): Path<String>) -> Result<StatusCode, ApiError> {
    let op = require(&state, &method, &headers)?;
    if fp.len() > 32 || !fp.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(ApiError::bad_request("not a fingerprint"));
    }
    state.db.dismiss_error(&fp)?;
    op.record(&state, "system.dismiss_error", &fp, "ok", "");
    Ok(StatusCode::NO_CONTENT)
}
