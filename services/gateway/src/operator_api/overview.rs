//! Overview: signups, the activation funnel, workspaces, mailboxes, storage,
//! mail volume, and alerts (system health, deliverability regressions across
//! workspaces, error spikes, claims about to lapse).

use axum::{
    extract::State,
    http::{HeaderMap, Method},
    Json,
};
use rusqlite::params;
use serde_json::{json, Value};

use super::{auth::require, iso};
use crate::{admin, db, domains_setup, error::ApiError, workspaces, AppState};

fn alert(level: &str, kind: &str, title: String, detail: String, target: Option<String>) -> Value {
    json!({"level": level, "kind": kind, "title": title, "detail": detail, "target": target})
}

/// `GET /op/v1/overview`
pub async fn overview(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let now = db::now();
    let today = now - now.rem_euclid(86_400);
    let rows = crate::signup::operator_rows(&state)?;
    let started: Vec<&Value> = rows.iter().filter(|r| r["status"] != "waitlist" && r["status"] != "approved").collect();
    let created_since = |t: i64| started.iter().filter(|r| r["createdTs"].as_i64().unwrap_or(0) >= t).count();
    let accounts = admin::stalwart(&state).list_managed().await?;
    let system = state.tenancy.settings.system_from.clone().unwrap_or_default();
    let mailboxes: Vec<_> = accounts.iter().filter(|a| !admin::is_hidden(&state, a) && !a.email.starts_with("dmarc@") && a.email != system).collect();
    let all = workspaces::all(&state.db)?;

    // The funnel, over signups started in the last 30 days.
    let window: Vec<&&Value> = started.iter().filter(|r| r["createdTs"].as_i64().unwrap_or(0) >= now - 30 * 86_400).collect();
    let created: Vec<workspaces::Workspace> = window
        .iter()
        .filter_map(|r| r["workspaceId"].as_str())
        .filter_map(|id| all.iter().find(|w| w.id == id).cloned())
        .collect();
    let users_of = |ws: &workspaces::Workspace| {
        let d = domains_setup::workspace_domains(&state, &ws.primary_domain);
        mailboxes.iter().filter(|a| d.iter().any(|x| x == admin::domain_of(&a.email))).count()
    };
    let live = |ws: &workspaces::Workspace| matches!(domains_setup::get_row(&state.db, &ws.primary_domain), Ok(Some(r)) if r.mx_live_at.is_some()) || matches!(domains_setup::get_row(&state.db, &ws.primary_domain), Ok(None));
    let funnel = json!([
        {"id": "started", "label": "Started", "count": window.len()},
        {"id": "email_verified", "label": "Email verified", "count": window.iter().filter(|r| r["verified"] == true).count()},
        {"id": "workspace_created", "label": "Workspace created", "count": created.len()},
        {"id": "domain_proven", "label": "Domain proven", "count": created.iter().filter(|w| w.domain_proof.is_some()).count()},
        {"id": "mail_live", "label": "Mail live", "count": created.iter().filter(|w| live(w)).count()},
        {"id": "two_plus_users", "label": "2 or more people", "count": created.iter().filter(|w| users_of(w) >= 2).count()},
    ]);

    // Signups per day for the last 30 days (for a chart).
    let per_day: Vec<Value> = (0..30)
        .rev()
        .map(|i| {
            let start = today - i * 86_400;
            json!({"day": iso(start)[..10].to_string(), "signups": started.iter().filter(|r| (start..start + 86_400).contains(&r["createdTs"].as_i64().unwrap_or(0))).count()})
        })
        .collect();
    let sent = |days: i64| -> i64 {
        state
            .db
            .c()
            .query_row("SELECT COALESCE(SUM(sent), 0) FROM mail_volume WHERE day >= ?1", params![now / 86_400 - days + 1], |r| r.get(0))
            .unwrap_or(0)
    };
    let sent_per_day: Vec<Value> = (0..30)
        .rev()
        .map(|i| {
            let day = now / 86_400 - i;
            let n: i64 = state.db.c().query_row("SELECT COALESCE(SUM(sent), 0) FROM mail_volume WHERE day = ?1", params![day], |r| r.get(0)).unwrap_or(0);
            json!({"day": iso(day * 86_400)[..10].to_string(), "sent": n})
        })
        .collect();

    // Alerts.
    let mut alerts = Vec::new();
    let sys = super::system::snapshot(&state).await?;
    if sys["engine"]["reachable"] == false {
        alerts.push(alert("critical", "engine", "The mail engine is not reachable".into(), "The gateway cannot reach Stalwart; mail cannot be read or sent.".into(), None));
    }
    if sys["engine"]["matchesPin"] == false {
        alerts.push(alert("critical", "engine", "The running engine is not the pinned one".into(), format!("Pinned {}, running {}", sys["engine"]["pinnedDigest"], sys["engine"]["runningDigest"]), None));
    }
    let backup = &sys["backup"];
    let backup_problem = if backup["configured"] == false {
        Some("No backup marker is configured (FLLARE_BACKUP_MARKER).".to_string())
    } else if backup["found"] == false {
        Some("No backup has run yet.".to_string())
    } else if backup["ok"] == false {
        Some(backup["lastError"].as_str().unwrap_or("The last backup failed.").to_string())
    } else if backup["ageHours"].as_f64().is_some_and(|h| h > 26.0) {
        Some(format!("The last good backup is {} hours old.", backup["ageHours"]))
    } else {
        None
    };
    if let Some(d) = backup_problem {
        alerts.push(alert(if state.config.production { "warning" } else { "info" }, "backup", "Backups need attention".into(), d, None));
    }
    if sys["queue"]["messages"].as_u64().is_some_and(|n| n > 100) {
        alerts.push(alert("warning", "queue", "Outbound mail is queueing".into(), format!("{} messages wait in the queue", sys["queue"]["messages"]), None));
    }
    if sys["errors"]["server5xx"]["lastHour"].as_u64().unwrap_or(0) > 0 {
        alerts.push(alert("warning", "errors", "Server errors in the last hour".into(), format!("{} error groups answered 5xx in the last hour", sys["errors"]["server5xx"]["lastHour"]), None));
    }
    if sys["errors"]["client"]["lastHour"].as_u64().unwrap_or(0) >= 5 {
        alerts.push(alert("warning", "errors", "A spike of web app errors".into(), format!("{} error groups reported in the last hour", sys["errors"]["client"]["lastHour"]), None));
    }
    for j in sys["jobs"].as_array().into_iter().flatten().filter(|j| matches!(j["status"].as_str(), Some("failing" | "stale"))) {
        alerts.push(alert("warning", "job", format!("Background job {}: {}", j["label"].as_str().unwrap_or(""), j["status"].as_str().unwrap_or("")), j["lastError"].as_str().unwrap_or("It has not run when expected.").to_string(), None));
    }
    for ws in all.iter().filter(|w| w.status == "active") {
        let mut domains = vec![ws.primary_domain.clone()];
        domains.extend(domains_setup::rows(&state.db, &ws.primary_domain)?.into_iter().filter(|r| r.verified_at.is_some() && r.domain != ws.primary_domain).map(|r| r.domain));
        for d in domains {
            let regs = crate::deliverability::regressions(&state, &d)?;
            if !regs.is_empty() {
                let labels: Vec<&str> = regs.iter().filter_map(|r| r["label"].as_str()).collect();
                alerts.push(alert("warning", "deliverability", format!("{d}: deliverability regressed"), format!("{} stopped passing ({})", labels.join(", "), ws.name), Some(ws.id.clone())));
            }
        }
        if ws.domain_pending() && ws.claim_expires_at.is_some_and(|t| t - now < 2 * 86_400) {
            alerts.push(alert("info", "claim", format!("{}: domain claim lapses soon", ws.primary_domain), format!("{} has not proven {} yet", ws.name, ws.primary_domain), Some(ws.id.clone())));
        }
    }

    Ok(Json(json!({
        "generatedAt": iso(now),
        "signups": {"today": created_since(today), "last7d": created_since(now - 7 * 86_400), "last30d": created_since(now - 30 * 86_400), "perDay": per_day},
        "funnel": funnel,
        "workspaces": {
            "total": all.len(),
            "active": all.iter().filter(|w| w.status == "active").count(),
            "pendingDomain": all.iter().filter(|w| w.domain_pending() && w.status == "active").count(),
            "suspended": all.iter().filter(|w| w.suspended()).count(),
            "deleted": all.iter().filter(|w| w.deleted()).count(),
        },
        "mailboxes": mailboxes.len(),
        "storage": {"usedBytes": mailboxes.iter().map(|a| a.used_bytes.unwrap_or(0)).sum::<u64>(), "quotaBytes": mailboxes.iter().map(|a| a.quota_bytes.unwrap_or(0)).sum::<u64>()},
        "mailVolume": {"sent24h": sent(1), "sent7d": sent(7), "sent30d": sent(30), "perDay": sent_per_day, "note": "messages sent through Compact's web app and API; mail apps using SMTP directly are not counted"},
        "alerts": alerts,
    })))
}
