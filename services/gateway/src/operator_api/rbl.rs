//! DNS blocklist (RBL/DNSBL) checks of our sending IPs and domains.
//!
//! Each check is one DNS lookup: `4.3.2.1.zen.spamhaus.org` for the IP
//! 1.2.3.4, `example.com.dbl.spamhaus.org` for a domain. An answer in
//! 127.0.0.0/8 means listed, no answer means not listed. Lists also answer
//! special codes when they refuse a query (for example Spamhaus refuses
//! queries that come through public resolvers, and URIBL/SURBL answer
//! 127.0.0.1 to blocked resolvers): those are reported as `error` with the
//! reason, never as listed or clean.
//!
//! Terms: the job runs every 6 hours and results are cached; a manual run is
//! refused within 15 minutes of the last one. Spamhaus is free only for
//! low-volume, non-commercial use through your own resolver: production should
//! set `FLLARE_SPAMHAUS_DQS_KEY` (Spamhaus Data Query Service, free account),
//! and the lookups then go to `<key>.zen.dq.spamhaus.net`. Barracuda needs the
//! querying resolver registered (free) at barracudacentral.org. SORBS closed
//! in 2024 and is not queried.
//!
//! Targets: `FLLARE_SENDING_IPS` (comma-separated; the addresses the engine
//! sends from), `FLLARE_SENDING_DOMAINS` (comma-separated; default the domain
//! of `FLLARE_SYSTEM_FROM`), and every verified customer domain (domain lists only).

use std::net::IpAddr;

use axum::{
    extract::State,
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::params;
use serde_json::{json, Value};

use super::{auth::require, err, iso};
use crate::{db, deliverability::Answer, error::ApiError, AppState};

pub const EVERY_SECONDS: i64 = 6 * 3600;
pub const MIN_GAP_SECONDS: i64 = 15 * 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Ip,
    Domain,
}

pub struct List {
    pub id: &'static str,
    pub name: &'static str,
    pub zone: &'static str,
    pub kind: Kind,
    pub ipv6: bool,
    pub url: &'static str,
}

pub const LISTS: &[List] = &[
    List { id: "spamhaus_zen", name: "Spamhaus ZEN", zone: "zen.spamhaus.org", kind: Kind::Ip, ipv6: true, url: "https://check.spamhaus.org/" },
    List { id: "spamcop", name: "SpamCop", zone: "bl.spamcop.net", kind: Kind::Ip, ipv6: false, url: "https://www.spamcop.net/bl.shtml" },
    List { id: "barracuda", name: "Barracuda BRBL", zone: "b.barracudacentral.org", kind: Kind::Ip, ipv6: false, url: "https://www.barracudacentral.org/lookups" },
    List { id: "psbl", name: "PSBL", zone: "psbl.surriel.com", kind: Kind::Ip, ipv6: false, url: "https://psbl.org/" },
    List { id: "mailspike", name: "Mailspike", zone: "bl.mailspike.net", kind: Kind::Ip, ipv6: false, url: "https://mailspike.org/" },
    List { id: "spamhaus_dbl", name: "Spamhaus DBL", zone: "dbl.spamhaus.org", kind: Kind::Domain, ipv6: false, url: "https://check.spamhaus.org/" },
    List { id: "surbl", name: "SURBL", zone: "multi.surbl.org", kind: Kind::Domain, ipv6: false, url: "https://surbl.org/surbl-analysis" },
    List { id: "uribl", name: "URIBL", zone: "multi.uribl.com", kind: Kind::Domain, ipv6: false, url: "https://admin.uribl.com/" },
];

fn env_list(k: &str) -> Vec<String> {
    std::env::var(k).ok().map(|v| v.split(',').map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty()).collect()).unwrap_or_default()
}

fn dqs_key() -> Option<String> {
    std::env::var("FLLARE_SPAMHAUS_DQS_KEY").ok().map(|s| s.trim().to_string()).filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// The zone to ask (Spamhaus through DQS when a key is set).
fn zone(l: &List, dqs: Option<&str>) -> String {
    match (l.id, dqs) {
        ("spamhaus_zen", Some(k)) => format!("{k}.zen.dq.spamhaus.net"),
        ("spamhaus_dbl", Some(k)) => format!("{k}.dbl.dq.spamhaus.net"),
        _ => l.zone.to_string(),
    }
}

/// The name to look up for an IP: reversed octets (IPv4) or nibbles (IPv6).
pub fn reversed(ip: IpAddr) -> String {
    match ip {
        IpAddr::V4(v) => {
            let o = v.octets();
            format!("{}.{}.{}.{}", o[3], o[2], o[1], o[0])
        }
        IpAddr::V6(v) => v.octets().iter().rev().flat_map(|b| [b & 0xf, b >> 4]).map(|n| format!("{n:x}")).collect::<Vec<_>>().join("."),
    }
}

/// What an answer means for a list: (`listed`|`clean`|`error`, detail).
pub fn interpret(list: &str, answer: &Answer<Vec<IpAddr>>) -> (&'static str, String) {
    let ips: Vec<std::net::Ipv4Addr> = match answer {
        Answer::Empty => return ("clean", String::new()),
        Answer::Failed => return ("error", "the DNS lookup failed".into()),
        Answer::Found(v) => v.iter().filter_map(|i| if let IpAddr::V4(x) = i { Some(*x) } else { None }).collect(),
    };
    if ips.is_empty() {
        return ("clean", String::new());
    }
    if ips.iter().any(|ip| ip.octets()[0] != 127) {
        return ("error", "the resolver answered with a non-blocklist address (DNS interception?)".into());
    }
    for ip in &ips {
        let o = ip.octets();
        if o[1] == 255 && o[2] == 255 {
            let why = match o[3] {
                252 => "Spamhaus: the query was malformed",
                254 => "Spamhaus: queries through public resolvers are refused; use your own resolver or set FLLARE_SPAMHAUS_DQS_KEY",
                255 => "Spamhaus: too many queries; set FLLARE_SPAMHAUS_DQS_KEY",
                _ => "the list refused the query",
            };
            return ("error", why.into());
        }
        if list == "spamhaus_dbl" && o[1] == 0 && o[2] == 1 && o[3] == 255 {
            return ("error", "Spamhaus DBL: invalid query".into());
        }
        if (list == "uribl" || list == "surbl") && o == [127, 0, 0, 1] {
            return ("error", "the list refuses queries from this resolver".into());
        }
    }
    let codes = ips.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(", ");
    let meaning = match list {
        "spamhaus_zen" => ips
            .iter()
            .map(|i| match i.octets()[3] {
                2 | 3 => "SBL (spam source)",
                4..=7 => "XBL (exploited or infected)",
                9 => "SBL DROP",
                10 | 11 => "PBL (policy: not expected to send mail directly)",
                _ => "listed",
            })
            .collect::<Vec<_>>()
            .join(", "),
        _ => "listed".into(),
    };
    ("listed", format!("{meaning} ({codes})"))
}

/// The IPs and domains to check: (target, kind).
pub fn targets(state: &AppState) -> Result<Vec<(String, Kind)>, ApiError> {
    let mut out: Vec<(String, Kind)> = env_list("FLLARE_SENDING_IPS").into_iter().filter(|s| s.parse::<IpAddr>().is_ok()).map(|s| (s, Kind::Ip)).collect();
    let mut domains = env_list("FLLARE_SENDING_DOMAINS");
    if domains.is_empty() {
        if let Some(d) = state.tenancy.settings.system_from.as_deref().and_then(|f| f.rsplit_once('@')).map(|(_, d)| d.to_string()) {
            domains.push(d);
        }
    }
    for ws in crate::workspaces::all(&state.db)?.into_iter().filter(|w| !w.deleted() && !w.domain_pending()) {
        if crate::workspaces::primary_verified(state, &ws) {
            domains.push(ws.primary_domain.clone());
        }
        for r in crate::domains_setup::rows(&state.db, &ws.primary_domain)? {
            if r.verified_at.is_some() {
                domains.push(r.domain);
            }
        }
    }
    domains.sort();
    domains.dedup();
    out.extend(domains.into_iter().filter(|d| crate::domains_setup::valid_domain(d)).map(|d| (d, Kind::Domain)));
    Ok(out)
}

/// Check every target against every list of its kind and store the results. Returns (checks, listed).
pub async fn run(state: &AppState) -> Result<(usize, usize), ApiError> {
    let dqs = dqs_key();
    let now = db::now();
    let (mut checks, mut listed) = (0, 0);
    for (target, kind) in targets(state)? {
        for l in LISTS.iter().filter(|l| l.kind == kind) {
            let name = match kind {
                Kind::Ip => {
                    let ip: IpAddr = target.parse().map_err(|_| ApiError::bad_request("bad IP"))?;
                    if ip.is_ipv6() && !l.ipv6 {
                        continue;
                    }
                    format!("{}.{}", reversed(ip), zone(l, dqs.as_deref()))
                }
                Kind::Domain => format!("{target}.{}", zone(l, dqs.as_deref())),
            };
            let answer = state.dns.ips(&name).await;
            let (status, detail) = interpret(l.id, &answer);
            let raw = match &answer {
                Answer::Found(v) => v.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(","),
                _ => String::new(),
            };
            checks += 1;
            if status == "listed" {
                listed += 1;
            }
            state
                .db
                .c()
                .execute(
                    "INSERT INTO rbl_results (target, list, kind, status, answer, detail, checked_at, listed_since) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, CASE WHEN ?4 = 'listed' THEN ?7 END)
                     ON CONFLICT (target, list) DO UPDATE SET status = excluded.status, answer = excluded.answer, detail = excluded.detail, checked_at = excluded.checked_at,
                       listed_since = CASE WHEN excluded.status = 'listed' THEN COALESCE(rbl_results.listed_since, excluded.checked_at) ELSE NULL END",
                    params![target, l.id, if kind == Kind::Ip { "ip" } else { "domain" }, status, raw, detail, now],
                )
                .map_err(db::internal)?;
        }
    }
    // Targets no longer checked (a domain that left) are dropped.
    state.db.c().execute("DELETE FROM rbl_results WHERE checked_at < ?1", params![now]).map_err(db::internal)?;
    Ok((checks, listed))
}

pub fn spawn_worker(state: AppState) {
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(60)).await;
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(EVERY_SECONDS as u64));
        loop {
            tick.tick().await;
            let r = run(&state).await;
            match &r {
                Ok((n, l)) => tracing::info!(checks = n, listed = l, "blocklist checks done"),
                Err(e) => tracing::warn!(error = %e.message, "blocklist checks failed"),
            }
            super::job_ran(&state.db, "rbl", r.map(|_| ()).map_err(|e| e.message));
        }
    });
}

pub fn last_run(state: &AppState) -> Option<i64> {
    state.db.c().query_row("SELECT MAX(checked_at) FROM rbl_results", [], |r| r.get(0)).ok().flatten()
}

/// target, list, kind, status, answer, detail, checked at, listed since.
type ResultRow = (String, String, String, String, String, String, i64, Option<i64>);

pub fn results(state: &AppState) -> Result<Value, ApiError> {
    let rows: Vec<ResultRow> = {
        let c = state.db.c();
        let mut st = c.prepare("SELECT target, list, kind, status, answer, detail, checked_at, listed_since FROM rbl_results ORDER BY kind DESC, target, list").map_err(db::internal)?;
        let v = st
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?)))
            .map_err(db::internal)?
            .filter_map(Result::ok)
            .collect();
        v
    };
    let mut targets: Vec<Value> = Vec::new();
    for (target, list, kind, status, answer, detail, at, since) in rows {
        let l = LISTS.iter().find(|x| x.id == list);
        let item = json!({"list": list, "name": l.map(|l| l.name), "status": status, "answer": answer, "detail": detail, "checkedAt": iso(at), "listedSince": since.map(iso), "lookupUrl": l.map(|l| l.url)});
        match targets.iter_mut().find(|t| t["target"] == target.as_str()) {
            Some(t) => t["results"].as_array_mut().map(|a| a.push(item)).unwrap_or(()),
            None => targets.push(json!({"target": target, "kind": kind, "results": [item]})),
        }
    }
    for t in &mut targets {
        let res = t["results"].as_array().cloned().unwrap_or_default();
        t["status"] = json!(if res.iter().any(|r| r["status"] == "listed") { "listed" } else if res.iter().any(|r| r["status"] == "error") { "incomplete" } else { "clean" });
    }
    let listed = targets.iter().filter(|t| t["status"] == "listed").count();
    let errors = targets.iter().filter(|t| t["status"] == "incomplete").count();
    Ok(json!({
        "lastCheckedAt": last_run(state).map(iso), "everySeconds": EVERY_SECONDS, "listedTargets": listed, "incompleteTargets": errors,
        "targets": targets,
        "configured": {"sendingIps": env_list("FLLARE_SENDING_IPS"), "sendingDomains": env_list("FLLARE_SENDING_DOMAINS"), "spamhausDqs": dqs_key().is_some()},
        "lists": LISTS.iter().map(|l| json!({"id": l.id, "name": l.name, "kind": if l.kind == Kind::Ip { "ip" } else { "domain" }, "zone": l.zone, "url": l.url})).collect::<Vec<_>>(),
        "notes": [
            "Without FLLARE_SENDING_IPS no IP is checked: set it to the addresses the mail engine sends from.",
            "Spamhaus refuses queries through public resolvers and above free-use volumes; production should set FLLARE_SPAMHAUS_DQS_KEY.",
            "Barracuda answers only resolvers registered (free) at barracudacentral.org.",
            "SORBS closed in 2024 and is not checked."
        ],
    }))
}

/// `GET /op/v1/deliverability/blocklists` → the last results (cached; the job runs every 6 hours).
pub async fn get(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    Ok(Json(results(&state)?))
}

/// `POST /op/v1/deliverability/blocklists/check` → the fresh results; 429 `checked_recently` within 15 minutes of the last run.
pub async fn check_now(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    if let Some(t) = last_run(&state).filter(|t| db::now() - t < MIN_GAP_SECONDS) {
        op.record(&state, "rbl.check", "blocklists", "checked_recently", "");
        return Err(err(StatusCode::TOO_MANY_REQUESTS, "checked_recently", format!("the lists were checked at {}; the lists' terms ask for no more than one run every 15 minutes", iso(t))));
    }
    let started = std::time::Instant::now();
    let r = run(&state).await;
    super::job_ran_by(&state.db, "rbl", r.as_ref().map(|_| ()).map_err(|e| e.message.clone()), "manual", &op.email, Some(started.elapsed().as_secs_f64()));
    op.record(&state, "rbl.check", "blocklists", r.as_ref().map_or_else(|e| e.code, |_| "ok"), &r.as_ref().map(|(n, l)| format!("{n} checks, {l} listed")).unwrap_or_default());
    r?;
    Ok(Json(results(&state)?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reversed_names() {
        assert_eq!(reversed("192.0.2.10".parse().unwrap()), "10.2.0.192");
        let v6 = reversed("2001:db8::1".parse().unwrap());
        assert!(v6.starts_with("1.0.0.0.") && v6.ends_with(".8.b.d.0.1.0.0.2"), "{v6}");
    }

    #[test]
    fn answers_are_read_per_list() {
        let a = |s: &[&str]| Answer::Found(s.iter().map(|x| x.parse().unwrap()).collect());
        assert_eq!(interpret("spamcop", &Answer::Empty).0, "clean");
        assert_eq!(interpret("spamcop", &a(&["127.0.0.2"])).0, "listed");
        assert_eq!(interpret("spamhaus_zen", &a(&["127.255.255.254"])).0, "error");
        assert!(interpret("spamhaus_zen", &a(&["127.0.0.11"])).1.contains("PBL"));
        assert_eq!(interpret("spamhaus_dbl", &a(&["127.0.1.255"])).0, "error");
        assert_eq!(interpret("spamhaus_dbl", &a(&["127.0.1.2"])).0, "listed");
        assert_eq!(interpret("uribl", &a(&["127.0.0.1"])).0, "error");
        assert_eq!(interpret("uribl", &a(&["127.0.0.2"])).0, "listed");
        assert_eq!(interpret("psbl", &a(&["198.51.100.1"])).0, "error", "an ad server's answer is not a listing");
        assert_eq!(interpret("psbl", &Answer::Failed).0, "error");
    }
}
