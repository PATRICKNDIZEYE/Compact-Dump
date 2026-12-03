//! Customers across organizations: People (every mailbox) and Domains.

use std::collections::HashMap;

use axum::{
    extract::{Query, State},
    http::{HeaderMap, Method},
    Json,
};
use serde_json::{json, Value};

use super::{auth::require, iso};
use crate::{admin, db, error::ApiError, workspaces, AppState};

fn page(q: &HashMap<String, String>, default: usize) -> (usize, usize) {
    let limit = q.get("limit").and_then(|l| l.parse::<usize>().ok()).unwrap_or(default).clamp(1, 1000);
    let offset = q.get("offset").and_then(|l| l.parse::<usize>().ok()).unwrap_or(0);
    (limit, offset)
}

/// Last successful sign-in per address (web sign-in, SSO).
fn last_sign_ins(state: &AppState) -> Result<HashMap<String, i64>, ApiError> {
    let c = state.db.c();
    let mut st = c.prepare("SELECT email, MAX(ts) FROM signins WHERE result = 'ok' GROUP BY email").map_err(db::internal)?;
    let v = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))).map_err(db::internal)?.filter_map(Result::ok).collect();
    Ok(v)
}

/// `GET /op/v1/people?q=&status=active|suspended|organization_closed&twoFactor=true|false&workspace=&role=&limit=&offset=`
/// → `{total, limit, offset, people: [Person]}`: every person's mailbox on every organization's domains
/// (system, DMARC report and privileged accounts excluded), newest organization first.
pub async fn people(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let accounts = admin::stalwart(&state).list_managed().await?;
    let signins = last_sign_ins(&state)?;
    let needle = q.get("q").map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty());
    let want = |k: &str| q.get(k).map(String::as_str).filter(|s| !s.is_empty());
    let mut out = Vec::new();
    for ws in workspaces::all(&state.db)? {
        if want("workspace").is_some_and(|w| w != ws.id) {
            continue;
        }
        let ws_status = super::tenants::status_of(&ws);
        for a in super::tenants::people_of(&state, &accounts, &ws) {
            let suspended = state.db.suspended(&a.email).unwrap_or(false);
            let status = if ws.blocked() { "organization_closed" } else if suspended { "suspended" } else { "active" };
            let two = crate::security::two_factor_on(&state, &a.email).unwrap_or(false);
            let role = workspaces::role_in(&state, &ws, &a.email).as_str();
            if want("status").is_some_and(|s| s != status) || want("twoFactor").is_some_and(|t| (t == "true") != two) || want("role").is_some_and(|r| r != role) {
                continue;
            }
            if let Some(n) = &needle {
                let hay = format!("{} {} {} {}", a.email, a.display_name.as_deref().unwrap_or(""), ws.name, ws.primary_domain).to_ascii_lowercase();
                if !hay.contains(n.as_str()) {
                    continue;
                }
            }
            out.push(json!({
                "email": a.email, "name": a.display_name, "role": role, "status": status, "twoFactor": two,
                "lastSignInAt": signins.get(&a.email).copied().map(iso), "usedBytes": a.used_bytes, "quotaBytes": a.quota_bytes, "createdAt": a.created_at,
                "organization": {"id": ws.id, "name": ws.name, "primaryDomain": ws.primary_domain, "status": ws_status},
            }));
        }
    }
    let (limit, offset) = page(&q, 100);
    let total = out.len();
    let counts = json!({
        "active": out.iter().filter(|p| p["status"] == "active").count(),
        "suspended": out.iter().filter(|p| p["status"] == "suspended").count(),
        "organizationClosed": out.iter().filter(|p| p["status"] == "organization_closed").count(),
        "withoutTwoFactor": out.iter().filter(|p| p["twoFactor"] == false).count(),
    });
    Ok(Json(json!({"total": total, "limit": limit, "offset": offset, "counts": counts, "people": out.into_iter().skip(offset).take(limit).collect::<Vec<_>>(),
        "lastSignInSource": "sign-ins to the Compact web app (password or single sign-on); mail apps using IMAP or SMTP directly are not recorded"})))
}

/// `GET /op/v1/domains?q=&status=pending|verified|records_ready|live&proof=email|dns|operator|pending|legacy&problems=true&workspace=&limit=&offset=`
/// → `{total, domains: [Domain]}`: every domain of every organization with its proof, DNS records and deliverability.
pub async fn domains(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let needle = q.get("q").map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty());
    let want = |k: &str| q.get(k).map(String::as_str).filter(|s| !s.is_empty());
    let mut out = Vec::new();
    for ws in workspaces::all(&state.db)? {
        if want("workspace").is_some_and(|w| w != ws.id) {
            continue;
        }
        let proof_of_primary = ws.domain_proof.clone().unwrap_or_else(|| if ws.domain_pending() { "pending".into() } else { "legacy".into() });
        for mut d in super::tenants::domains_json(&state, &ws)? {
            let primary = d["primary"] == true;
            let proof = if primary {
                proof_of_primary.clone()
            } else if d["verified"] == true {
                "dns".to_string()
            } else {
                "pending".to_string()
            };
            let failing = d["records"]["total"].as_u64().is_some_and(|t| d["records"]["ok"].as_u64().unwrap_or(0) < t);
            let regressions = d["deliverability"]["regressions"].as_array().map_or(0, Vec::len);
            let claim_lapsing = primary && ws.domain_pending() && ws.claim_expires_at.is_some_and(|t| t - db::now() < 2 * 86_400);
            d["proof"] = json!(proof);
            d["problems"] = json!({"recordsFailing": failing, "regressions": regressions, "claimLapsingSoon": claim_lapsing});
            d["organization"] = json!({"id": ws.id, "name": ws.name, "status": super::tenants::status_of(&ws)});
            if want("status").is_some_and(|s| d["status"] != s)
                || want("proof").is_some_and(|p| p != proof)
                || (want("problems") == Some("true") && !(failing || regressions > 0 || claim_lapsing))
            {
                continue;
            }
            if let Some(n) = &needle {
                if !format!("{} {}", d["domain"].as_str().unwrap_or(""), ws.name).to_ascii_lowercase().contains(n.as_str()) {
                    continue;
                }
            }
            out.push(d);
        }
    }
    let (limit, offset) = page(&q, 200);
    let total = out.len();
    Ok(Json(json!({"total": total, "limit": limit, "offset": offset, "domains": out.into_iter().skip(offset).take(limit).collect::<Vec<_>>()})))
}
