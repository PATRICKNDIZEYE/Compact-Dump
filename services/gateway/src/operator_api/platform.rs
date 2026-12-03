//! Platform: background jobs (status, history, run now), the mail engine and
//! its versions (pinned against running, contract suite, delivery events
//! connection, what the engine can and cannot tell us), and backups.

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found};
use crate::{admin, db, engine_events, error::ApiError, AppState};

pub const HOOK_ID: &str = "engine.events_webhook_id";
pub const HOOK_URL: &str = "engine.events_webhook_url";

pub fn setting(state: &AppState, key: &str) -> Option<String> {
    state.db.c().query_row("SELECT value FROM platform_settings WHERE key = ?1", params![key], |r| r.get(0)).optional().ok().flatten()
}

fn set_setting(state: &AppState, key: &str, value: Option<&str>, by: &str) -> Result<(), ApiError> {
    let c = state.db.c();
    match value {
        Some(v) => c.execute(
            "INSERT INTO platform_settings (key, value, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
            params![key, v, by, db::now()],
        ),
        None => c.execute("DELETE FROM platform_settings WHERE key = ?1", params![key]),
    }
    .map(|_| ())
    .map_err(db::internal)
}

/* ---------------- background jobs ---------------- */

/// Jobs staff may run now, and why the others may not.
pub fn runnable(id: &str) -> Result<(), &'static str> {
    match id {
        "queue_monitor" | "rbl" | "complaints" | "abuse_mailbox" | "dmarc" | "deliverability" | "audit_retention" => Ok(()),
        "purge" => Err("purging deleted organizations is destructive; it runs on its schedule only"),
        "maintenance" => Err("it closes organizations whose domain claim lapsed; it runs on its schedule only"),
        "mail_scheduler" | "import" | "domain_checks" => Err("it runs every minute already"),
        _ => Err("unknown job"),
    }
}

fn history(state: &AppState, job: &str, limit: i64) -> Result<Vec<Value>, ApiError> {
    let c = state.db.c();
    let mut st = c.prepare("SELECT at, ok, error, trigger, actor, seconds FROM job_history WHERE job = ?1 ORDER BY id DESC LIMIT ?2").map_err(db::internal)?;
    let v = st
        .query_map(params![job, limit], |r| {
            Ok(json!({"at": iso(r.get(0)?), "ok": r.get::<_, bool>(1)?, "error": r.get::<_, Option<String>>(2)?, "trigger": r.get::<_, String>(3)?, "by": r.get::<_, String>(4)?, "seconds": r.get::<_, Option<f64>>(5)?}))
        })
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(v)
}

fn failures_24h(state: &AppState, job: &str) -> i64 {
    state.db.c().query_row("SELECT COUNT(*) FROM job_history WHERE job = ?1 AND ok = 0 AND at >= ?2", params![job, db::now() - 86_400], |r| r.get(0)).unwrap_or(0)
}

fn with_extras(state: &AppState, mut j: Value, n: i64) -> Result<Value, ApiError> {
    let id = j["id"].as_str().unwrap_or("").to_string();
    j["runnable"] = json!(runnable(&id).is_ok());
    j["notRunnableReason"] = json!(runnable(&id).err());
    j["failures24h"] = json!(failures_24h(state, &id));
    j["history"] = json!(history(state, &id, n)?);
    Ok(j)
}

/// `GET /op/v1/jobs` → `{jobs: [{id, label, everySeconds, status, lastRunAt, lastOkAt, lastError, runs, runnable, notRunnableReason, failures24h, history (last 10)}]}`
pub async fn jobs(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let list: Vec<Value> = super::system::jobs(&state, db::now()).into_iter().map(|j| with_extras(&state, j, 10)).collect::<Result<_, _>>()?;
    Ok(Json(json!({"jobs": list, "historyKept": "the last 200 runs of each job"})))
}

/// `GET /op/v1/jobs/{id}` → `{job}` with the last 100 runs.
pub async fn job(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let j = super::system::jobs(&state, db::now()).into_iter().find(|j| j["id"] == id.as_str()).ok_or_else(|| not_found("job"))?;
    Ok(Json(json!({"job": with_extras(&state, j, 100)?})))
}

async fn run_once(state: &AppState, id: &str) -> Result<String, ApiError> {
    Ok(match id {
        "queue_monitor" => {
            super::queue::sample(state).await?;
            "queue sampled".into()
        }
        "rbl" => {
            if let Some(t) = super::rbl::last_run(state).filter(|t| db::now() - t < super::rbl::MIN_GAP_SECONDS) {
                return Err(err(StatusCode::TOO_MANY_REQUESTS, "checked_recently", format!("the lists were checked at {}; the lists' terms ask for no more than one run every 15 minutes", iso(t))));
            }
            let (n, l) = super::rbl::run(state).await?;
            format!("{n} checks, {l} listed")
        }
        "complaints" => format!("{} new reports", super::mailhealth::poll_complaints(state).await?),
        "abuse_mailbox" => {
            if super::abuse::mailbox().is_none() {
                return Err(err(StatusCode::CONFLICT, "not_configured", "FLLARE_ABUSE_MAILBOX is not set"));
            }
            format!("{} cases opened", super::abuse::poll_mailbox(state).await?)
        }
        "audit_retention" => format!("{} entries past retention removed", super::audit_log::purge(state, db::now())?),
        "dmarc" | "deliverability" => {
            let domains: Vec<String> = crate::workspaces::all(&state.db)?.into_iter().filter(|w| !w.blocked() && crate::workspaces::primary_verified(state, w)).map(|w| w.primary_domain).collect();
            let mut failed = Vec::new();
            for d in &domains {
                let r = if id == "dmarc" { crate::dmarc::poll(state, d).await.map(|_| ()) } else { crate::deliverability::run_check(state, d).await.map(|_| ()) };
                if let Err(e) = r {
                    failed.push(format!("{d}: {}", e.message));
                }
            }
            if !failed.is_empty() {
                return Err(ApiError::upstream(failed.join("; ")));
            }
            format!("{} domains", domains.len())
        }
        _ => return Err(not_found("job")),
    })
}

/// `POST /op/v1/jobs/{id}/run` → `{job, outcome}`: runs a safe job now and waits for it. 409 `not_runnable` for
/// the others (with the reason), 429 `checked_recently` for blocklists within 15 minutes.
pub async fn run_job(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    if !super::system::JOBS.iter().any(|(j, _, _)| *j == id) {
        return Err(not_found("job"));
    }
    if let Err(why) = runnable(&id) {
        op.record(&state, "job.run", &id, "not_runnable", why);
        return Err(err(StatusCode::CONFLICT, "not_runnable", why));
    }
    let started = std::time::Instant::now();
    let r = run_once(&state, &id).await;
    if !matches!(&r, Err(e) if e.code == "checked_recently" || e.code == "not_configured") {
        super::job_ran_by(&state.db, &id, r.as_ref().map(|_| ()).map_err(|e| e.message.clone()), "manual", &op.email, Some(started.elapsed().as_secs_f64()));
    }
    op.record(&state, "job.run", &id, r.as_ref().map_or_else(|e| e.code, |_| "ok"), r.as_ref().map(String::as_str).unwrap_or(""));
    let outcome = r?;
    let j = super::system::jobs(&state, db::now()).into_iter().find(|j| j["id"] == id.as_str()).ok_or_else(|| not_found("job"))?;
    Ok(Json(json!({"job": with_extras(&state, j, 10)?, "outcome": outcome})))
}

/* ---------------- engine and versions ---------------- */

/// What Compact reads from the engine, and what it cannot (verified against Stalwart v1.2.1, community edition).
const CAPABILITIES: &[(&str, &str, bool, &str)] = &[
    ("queue", "Outbound queue: size, per-message envelope, per-recipient status, retry and cancel", true, "x:QueuedMessage"),
    ("delivery_events", "Delivered and bounced recipients (signed webhook to the gateway)", true, "x:WebHook with delivery.delivered and delivery.dsn-perm-fail"),
    ("feedback_reports", "Feedback-loop complaint reports (ARF) received at the report address", true, "x:ArfExternalReport"),
    ("message_history", "Delivery history of a message after it leaves the queue", false, "x:Trace needs an Enterprise licence; Compact keeps its own delivery events instead"),
    ("metrics", "Engine metrics (throughput, latency)", false, "x:Metric needs an Enterprise licence"),
];

/// `GET /op/v1/engine` → the engine's identity and versions, contract suite, delivery events connection, capabilities.
pub async fn engine(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let sys = super::system::snapshot(&state).await?;
    let hook = setting(&state, HOOK_ID);
    let enabled = match &hook {
        Some(id) => admin::stalwart(&state).webhook_enabled(id).await.ok().flatten(),
        None => None,
    };
    let events24h: i64 = state.db.c().query_row("SELECT COUNT(*) FROM delivery_events WHERE ts >= ?1", params![db::now() - 86_400], |r| r.get(0)).map_err(db::internal)?;
    let mut src = super::mailhealth::events_source(&state);
    src["webhookId"] = json!(hook);
    src["url"] = json!(setting(&state, HOOK_URL));
    src["presentInEngine"] = json!(hook.as_ref().map(|_| enabled.is_some()));
    src["enabledInEngine"] = json!(enabled);
    src["events24h"] = json!(events24h);
    src["events"] = json!(engine_events::EVENTS);
    Ok(Json(json!({
        "checkedAt": sys["checkedAt"],
        "engine": sys["engine"],
        "contractSuite": sys["contractSuite"],
        "queue": sys["queue"],
        "deliveryEvents": src,
        "capabilities": CAPABILITIES.iter().map(|(id, label, ok, how)| json!({"id": id, "label": label, "available": ok, "how": how})).collect::<Vec<_>>(),
        "upgradeProcedure": "deploy/ENGINE.md",
    })))
}

/// `PUT /op/v1/engine/delivery-events {url}` → the delivery events state: creates (or updates) the engine's signed
/// webhook to `url` (how the engine reaches the gateway, ending in `/internal/engine/events`) and reloads its settings.
/// 409 `secret_missing` without `FLLARE_ENGINE_EVENTS_SECRET`.
pub async fn connect_events(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let url = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["url"].as_str().map(|s| s.trim().to_string())).unwrap_or_default();
    let before = json!({"webhookId": setting(&state, HOOK_ID), "url": setting(&state, HOOK_URL)});
    let result = async {
        let secret = engine_events::secret().ok_or_else(|| err(StatusCode::CONFLICT, "secret_missing", "set FLLARE_ENGINE_EVENTS_SECRET (32 characters or more) on the gateway first"))?;
        if !(url.starts_with("http://") || url.starts_with("https://")) || !url.ends_with(engine_events::PATH) || url.contains(char::is_whitespace) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_url", format!("the address the engine uses to reach the gateway, ending in {}", engine_events::PATH)));
        }
        let sw = admin::stalwart(&state);
        let existing = match setting(&state, HOOK_ID) {
            Some(id) if sw.webhook_enabled(&id).await?.is_some() => Some(id),
            _ => sw.webhooks_to(&url).await?.into_iter().next(),
        };
        let id = sw.set_delivery_webhook(existing.as_deref(), &url, &secret, &engine_events::EVENTS).await?;
        set_setting(&state, HOOK_ID, Some(&id), &op.email)?;
        set_setting(&state, HOOK_URL, Some(&url), &op.email)?;
        Ok(id)
    }
    .await;
    op.change(&state, "engine.events_connect", "engine", "delivery_events", result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", Some(before), Some(json!({"webhookId": result.as_ref().ok(), "url": url})));
    result?;
    engine(State(state), Method::GET, headers).await
}

/// `DELETE /op/v1/engine/delivery-events` → 204: removes the webhook from the engine.
pub async fn disconnect_events(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<StatusCode, ApiError> {
    let op = require(&state, &method, &headers)?;
    let before = json!({"webhookId": setting(&state, HOOK_ID), "url": setting(&state, HOOK_URL)});
    let result = async {
        let id = setting(&state, HOOK_ID).ok_or_else(|| not_found("delivery events connection"))?;
        admin::stalwart(&state).delete_webhook(&id).await?;
        set_setting(&state, HOOK_ID, None, &op.email)?;
        set_setting(&state, HOOK_URL, None, &op.email)?;
        Ok::<(), ApiError>(())
    }
    .await;
    op.change(&state, "engine.events_disconnect", "engine", "delivery_events", result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", Some(before), Some(json!({"webhookId": null})));
    result?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------------- backups ---------------- */

/// `GET /op/v1/backups` → `{last, history, archives, restoreTest}`: the marker file `scripts/backup.sh` writes
/// (`FLLARE_BACKUP_MARKER`), every run it appended to `backup_history.jsonl` next to it, and the archives in that directory.
pub async fn backups(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let now = db::now();
    let marker = state.config.backup_marker.as_deref();
    let last = crate::ops::backup_status(marker, now);
    let dir = marker.and_then(|m| m.parent()).filter(|d| !d.as_os_str().is_empty());
    let mut history: Vec<Value> = Vec::new();
    let mut archives: Vec<Value> = Vec::new();
    if let Some(d) = dir {
        if let Ok(text) = std::fs::read_to_string(d.join("backup_history.jsonl")) {
            history = text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).collect();
            history.reverse();
            history.truncate(200);
        }
        if let Ok(rd) = std::fs::read_dir(d) {
            for e in rd.flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                if !name.starts_with("fllare-backup-") || !(name.ends_with(".tar.gz") || name.ends_with(".tar.gz.enc") || name.ends_with(".tar.gz.age")) {
                    continue;
                }
                let meta = e.metadata().ok();
                let modified = meta.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64);
                archives.push(json!({"file": name, "bytes": meta.map(|m| m.len()), "modifiedAt": modified.map(iso), "encrypted": !name.ends_with(".tar.gz")}));
            }
        }
        archives.sort_by(|a, b| b["file"].as_str().cmp(&a["file"].as_str()));
    }
    let restore = super::system::snapshot_status(&state, "restore_test.json");
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for h in &history {
        *counts.entry(if h["ok"] == true { "ok" } else { "failed" }).or_default() += 1;
    }
    Ok(Json(json!({
        "last": last, "history": history, "historyCounts": counts, "archives": archives,
        "directory": dir.map(|d| d.display().to_string()), "restoreTest": restore,
        "note": if marker.is_none() { json!("FLLARE_BACKUP_MARKER is not set: no backup information") } else if archives.is_empty() { json!("no archive in the marker's directory (backups may be copied elsewhere and removed locally)") } else { Value::Null },
    })))
}
