//! Deliverability monitoring (Admin > Domains), see CONTRACT.md.
//!
//! A worker re-checks each workspace domain's DNS every `FLLARE_DNS_CHECK_MINUTES`
//! (default 360): MX, SPF, DKIM (the selectors Stalwart publishes for the
//! domain), DMARC policy, MTA-STS and TLS-RPT presence, and the PTR of the mail
//! host's address. Every run is stored, so the page shows history and the
//! Overview lists a check as "regressed" when it used to pass and no longer does.
//!
//! Lookups go through `DnsSource`, so the rules (`evaluate`) are tested without
//! a network and the integration tests can script what DNS "says".
//!
//! DMARC aggregate reports are read from a dedicated mailbox (see `dmarc`).

use std::{future::Future, net::IpAddr, pin::Pin, sync::Arc, time::Duration};

use axum::{
    extract::State,
    http::{HeaderMap, Method},
    Json,
};
use hickory_resolver::proto::rr::RData;
use serde_json::{json, Value};

use crate::{
    admin::{self, require_admin},
    audit::format_utc,
    db::{self, DnsCheckRow},
    dns,
    error::ApiError,
    AppState,
};

pub type BoxFut<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// What a lookup said: records, a definite "no such records", or no answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Answer<T> {
    Found(T),
    Empty,
    Failed,
}

pub trait DnsSource: Send + Sync {
    fn txt<'a>(&'a self, name: &'a str) -> BoxFut<'a, Answer<Vec<String>>>;
    /// MX exchange hosts, lower case, no trailing dot.
    fn mx<'a>(&'a self, name: &'a str) -> BoxFut<'a, Answer<Vec<String>>>;
    fn ips<'a>(&'a self, host: &'a str) -> BoxFut<'a, Answer<Vec<IpAddr>>>;
    /// PTR names of an address, lower case, no trailing dot.
    fn ptr<'a>(&'a self, ip: IpAddr) -> BoxFut<'a, Answer<Vec<String>>>;
}

/// The real resolver (system configuration, falling back to Cloudflare).
pub struct SystemDns;

fn classify<T>(r: Result<Result<T, hickory_resolver::net::NetError>, tokio::time::error::Elapsed>) -> Answer<T> {
    match r {
        Err(_) => Answer::Failed,
        Ok(Err(e)) if e.is_nx_domain() || e.is_no_records_found() => Answer::Empty,
        Ok(Err(_)) => Answer::Failed,
        Ok(Ok(v)) => Answer::Found(v),
    }
}

fn host_name(n: &impl ToString) -> String {
    n.to_string().trim_end_matches('.').to_ascii_lowercase()
}

impl DnsSource for SystemDns {
    fn txt<'a>(&'a self, name: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async move {
            let Some(r) = dns::resolver() else { return Answer::Failed };
            match classify(tokio::time::timeout(dns::LOOKUP_TIMEOUT, r.txt_lookup(format!("{name}."))).await) {
                Answer::Found(l) => {
                    let v: Vec<String> = l
                        .answers()
                        .iter()
                        .filter_map(|a| match &a.data {
                            RData::TXT(t) => Some(t.txt_data.iter().map(|b| String::from_utf8_lossy(b)).collect::<String>()),
                            _ => None,
                        })
                        .collect();
                    if v.is_empty() { Answer::Empty } else { Answer::Found(v) }
                }
                Answer::Empty => Answer::Empty,
                Answer::Failed => Answer::Failed,
            }
        })
    }

    fn mx<'a>(&'a self, name: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async move {
            let Some(r) = dns::resolver() else { return Answer::Failed };
            match classify(tokio::time::timeout(dns::LOOKUP_TIMEOUT, r.mx_lookup(format!("{name}."))).await) {
                Answer::Found(l) => {
                    let v: Vec<String> = l
                        .answers()
                        .iter()
                        .filter_map(|a| match &a.data {
                            RData::MX(m) => Some(host_name(&m.exchange)),
                            _ => None,
                        })
                        .collect();
                    if v.is_empty() { Answer::Empty } else { Answer::Found(v) }
                }
                Answer::Empty => Answer::Empty,
                Answer::Failed => Answer::Failed,
            }
        })
    }

    fn ips<'a>(&'a self, host: &'a str) -> BoxFut<'a, Answer<Vec<IpAddr>>> {
        Box::pin(async move {
            let Some(r) = dns::resolver() else { return Answer::Failed };
            match classify(tokio::time::timeout(dns::LOOKUP_TIMEOUT, r.lookup_ip(format!("{host}."))).await) {
                Answer::Found(l) => {
                    let v: Vec<IpAddr> = l.iter().collect();
                    if v.is_empty() { Answer::Empty } else { Answer::Found(v) }
                }
                Answer::Empty => Answer::Empty,
                Answer::Failed => Answer::Failed,
            }
        })
    }

    fn ptr<'a>(&'a self, ip: IpAddr) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async move {
            let Some(r) = dns::resolver() else { return Answer::Failed };
            match classify(tokio::time::timeout(dns::LOOKUP_TIMEOUT, r.reverse_lookup(ip)).await) {
                Answer::Found(l) => {
                    let v: Vec<String> = l
                        .answers()
                        .iter()
                        .filter_map(|a| match &a.data {
                            RData::PTR(p) => Some(host_name(&p.0)),
                            _ => None,
                        })
                        .collect();
                    if v.is_empty() { Answer::Empty } else { Answer::Found(v) }
                }
                Answer::Empty => Answer::Empty,
                Answer::Failed => Answer::Failed,
            }
        })
    }
}

pub fn system_dns() -> Arc<dyn DnsSource> {
    Arc::new(SystemDns)
}

/* ---------------- what we expect, what we saw ---------------- */

/// From Stalwart's recommended zone.
#[derive(Debug, Default, Clone)]
pub struct Expected {
    pub mx_host: Option<String>,
    pub spf: Option<String>,
    /// (record name, record value) per DKIM selector.
    pub dkim: Vec<(String, String)>,
}

pub fn expected_from_zone(zone: Option<&str>, domain: &str) -> Expected {
    let mut e = Expected::default();
    for r in zone.map(|z| dns::wanted_records(z, domain)).unwrap_or_default() {
        if r.kind == "MX" {
            e.mx_host = r.value.rsplit(' ').next().map(|h| h.trim_end_matches('.').to_ascii_lowercase());
        } else if r.value.starts_with("v=spf1") {
            e.spf = Some(r.value);
        } else if r.value.starts_with("v=DKIM1") {
            e.dkim.push((r.name, r.value));
        }
    }
    e
}

#[derive(Debug, Clone)]
pub struct PtrObs {
    pub ip: IpAddr,
    pub names: Answer<Vec<String>>,
    /// Some PTR name resolves back to `ip`.
    pub confirmed: bool,
}

#[derive(Debug, Clone)]
pub enum PtrState {
    NoHost,
    HostUnresolved,
    Ips(Vec<PtrObs>),
}

#[derive(Debug, Clone)]
pub struct Gathered {
    pub mx: Answer<Vec<String>>,
    pub spf: Answer<Vec<String>>,
    pub dkim: Vec<(String, String, Answer<Vec<String>>)>,
    pub dmarc: Answer<Vec<String>>,
    pub mta_sts: Answer<Vec<String>>,
    pub tls_rpt: Answer<Vec<String>>,
    pub mail_host: Option<String>,
    pub ptr: PtrState,
}

pub async fn gather(src: &dyn DnsSource, domain: &str, exp: &Expected) -> Gathered {
    let dkim_names: Vec<&(String, String)> = exp.dkim.iter().collect();
    let (n_dmarc, n_sts, n_rpt) = (format!("_dmarc.{domain}"), format!("_mta-sts.{domain}"), format!("_smtp._tls.{domain}"));
    let (mx, spf, dmarc, mta_sts, tls_rpt, dkim) = tokio::join!(
        src.mx(domain),
        src.txt(domain),
        src.txt(&n_dmarc),
        src.txt(&n_sts),
        src.txt(&n_rpt),
        futures_util::future::join_all(dkim_names.iter().map(|(n, v)| async move { (n.clone(), v.clone(), src.txt(n).await) })),
    );
    let mail_host = exp.mx_host.clone().or_else(|| match &mx {
        Answer::Found(h) => h.first().cloned(),
        _ => None,
    });
    let ptr = match &mail_host {
        None => PtrState::NoHost,
        Some(h) => match src.ips(h).await {
            Answer::Found(ips) => {
                let mut out = Vec::new();
                for ip in ips.into_iter().take(4) {
                    let names = src.ptr(ip).await;
                    let mut confirmed = false;
                    if let Answer::Found(ns) = &names {
                        for n in ns.iter().take(3) {
                            if let Answer::Found(back) = src.ips(n).await {
                                confirmed |= back.contains(&ip);
                            }
                        }
                    }
                    out.push(PtrObs { ip, names, confirmed });
                }
                PtrState::Ips(out)
            }
            _ => PtrState::HostUnresolved,
        },
    };
    Gathered { mx, spf, dkim, dmarc, mta_sts, tls_rpt, mail_host, ptr }
}

/* ---------------- the rules ---------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum St {
    Ok,
    Warn,
    Fail,
    Unknown,
}

impl St {
    pub fn as_str(self) -> &'static str {
        match self {
            St::Ok => "ok",
            St::Warn => "warn",
            St::Fail => "fail",
            St::Unknown => "unknown",
        }
    }
}

#[derive(Debug, Clone)]
pub struct CheckResult {
    pub id: &'static str,
    pub status: St,
    pub detail: String,
}

/// `(id, label, required)`. Required checks are what mail needs to be delivered
/// and trusted; the others are recommended hardening.
pub const CHECKS: &[(&str, &str, bool)] = &[
    ("mx", "Mail routing (MX)", true),
    ("spf", "SPF", true),
    ("dkim", "DKIM", true),
    ("dmarc", "DMARC", true),
    ("mta_sts", "MTA-STS", false),
    ("tls_rpt", "TLS reporting", false),
    ("ptr", "Reverse DNS (PTR)", false),
];

pub fn label(id: &str) -> &'static str {
    CHECKS.iter().find(|c| c.0 == id).map_or("Check", |c| c.1)
}

fn tag<'a>(record: &'a str, name: &str) -> Option<&'a str> {
    record.split(';').filter_map(|p| p.trim().split_once('=')).find(|(k, _)| k.trim().eq_ignore_ascii_case(name)).map(|(_, v)| v.trim())
}

fn squash(s: &str) -> String {
    s.chars().filter(|c| !c.is_whitespace()).collect()
}

fn with_prefix(a: &Answer<Vec<String>>, prefix: &str) -> Answer<Vec<String>> {
    match a {
        Answer::Found(v) => {
            let m: Vec<String> = v.iter().filter(|t| t.trim_start().to_ascii_lowercase().starts_with(prefix)).cloned().collect();
            if m.is_empty() { Answer::Empty } else { Answer::Found(m) }
        }
        Answer::Empty => Answer::Empty,
        Answer::Failed => Answer::Failed,
    }
}

fn r(id: &'static str, status: St, detail: impl Into<String>) -> CheckResult {
    CheckResult { id, status, detail: detail.into() }
}

pub fn evaluate(domain: &str, exp: &Expected, g: &Gathered) -> Vec<CheckResult> {
    let mut out = Vec::new();

    // MX
    out.push(match &g.mx {
        Answer::Failed => r("mx", St::Unknown, "DNS did not answer"),
        Answer::Empty => r("mx", St::Fail, format!("No MX record is published for {domain}, so nobody can send you mail")),
        Answer::Found(hosts) => match &exp.mx_host {
            Some(want) if hosts.iter().any(|h| h == want) => r("mx", St::Ok, format!("Mail for {domain} is routed to {want}")),
            Some(want) => r("mx", St::Warn, format!("MX points to {}, not to Compact's {want}", hosts.join(", "))),
            None => r("mx", St::Ok, format!("Mail is routed to {}", hosts.join(", "))),
        },
    });

    // SPF
    let spf = with_prefix(&g.spf, "v=spf1");
    out.push(match &spf {
        Answer::Failed => r("spf", St::Unknown, "DNS did not answer"),
        Answer::Empty => r("spf", St::Fail, "No SPF record is published; receivers may treat your mail as forged"),
        Answer::Found(v) if v.len() > 1 => r("spf", St::Fail, "More than one SPF record is published; receivers treat that as an error. Keep one"),
        Answer::Found(v) => {
            let rec = &v[0];
            let lower = rec.to_ascii_lowercase();
            let want = exp.spf.as_deref().map(str::to_ascii_lowercase);
            let same = want.as_deref().is_some_and(|w| squash(w) == squash(&lower));
            let permissive = lower.split_whitespace().any(|t| matches!(t, "+all" | "?all" | "all"));
            let closed = lower.split_whitespace().any(|t| matches!(t, "-all" | "~all"));
            if permissive || !closed {
                r("spf", St::Warn, "The SPF record does not end with -all or ~all, so it lets anyone send as your domain")
            } else if same {
                r("spf", St::Ok, "SPF matches the record Compact recommends")
            } else {
                // A record that adds other senders is fine as long as it still authorises the mail host.
                let needs: Vec<&str> = want.as_deref().map(|w| w.split_whitespace().filter(|t| t.starts_with("include:") || *t == "mx" || t.starts_with("ip4:") || t.starts_with("ip6:") || t.starts_with("a:")).collect()).unwrap_or_default();
                if needs.iter().all(|n| lower.split_whitespace().any(|t| t == *n)) {
                    r("spf", St::Ok, "SPF authorises Compact and ends with a closing rule")
                } else {
                    r("spf", St::Warn, "SPF is published but differs from the record Compact recommends; mail from Compact may fail SPF")
                }
            }
        }
    });

    // DKIM
    out.push(if exp.dkim.is_empty() {
        r("dkim", St::Unknown, "Stalwart has no DKIM key for this domain yet")
    } else {
        let mut ok = Vec::new();
        let mut bad = Vec::new();
        let mut failed = 0;
        for (name, want, ans) in &g.dkim {
            let sel = name.split("._domainkey").next().unwrap_or(name).to_string();
            match with_prefix(ans, "v=dkim1") {
                Answer::Failed => failed += 1,
                Answer::Empty => bad.push(format!("{sel} is not published")),
                Answer::Found(v) => {
                    let wp = tag(want, "p").map(squash);
                    if v.iter().any(|t| tag(t, "p").map(squash) == wp) {
                        ok.push(sel);
                    } else {
                        bad.push(format!("{sel} has a different key than Stalwart signs with"));
                    }
                }
            }
        }
        if failed == g.dkim.len() {
            r("dkim", St::Unknown, "DNS did not answer")
        } else if bad.is_empty() && failed == 0 {
            r("dkim", St::Ok, format!("{} signing {} published", ok.len(), if ok.len() == 1 { "key is" } else { "keys are" }))
        } else if ok.is_empty() {
            r("dkim", St::Fail, format!("Outgoing mail cannot be verified: {}", bad.join("; ")))
        } else {
            r("dkim", St::Warn, format!("Some signing keys are missing: {}", bad.join("; ")))
        }
    });

    // DMARC
    let dmarc = with_prefix(&g.dmarc, "v=dmarc1");
    out.push(match &dmarc {
        Answer::Failed => r("dmarc", St::Unknown, "DNS did not answer"),
        Answer::Empty => r("dmarc", St::Fail, "No DMARC record is published; receivers have no policy for forged mail in your name"),
        Answer::Found(v) => {
            let p = tag(&v[0], "p").unwrap_or("").to_ascii_lowercase();
            match p.as_str() {
                "reject" | "quarantine" => r("dmarc", St::Ok, format!("Policy is p={p}")),
                "none" => r("dmarc", St::Warn, "Policy is p=none: forged mail is reported but still delivered. Move to quarantine or reject once reports look clean"),
                _ => r("dmarc", St::Warn, "The DMARC record has no valid p= policy"),
            }
        }
    });

    // MTA-STS and TLS-RPT: recommended, presence only
    for (id, ans, prefix, what) in [("mta_sts", &g.mta_sts, "v=stsv1", "MTA-STS"), ("tls_rpt", &g.tls_rpt, "v=tlsrptv1", "TLS reporting")] {
        out.push(match with_prefix(ans, prefix) {
            Answer::Failed => r(id, St::Unknown, "DNS did not answer"),
            Answer::Empty => r(id, St::Warn, format!("{what} is not published (recommended, not required)")),
            Answer::Found(_) => r(id, St::Ok, format!("{what} is published")),
        });
    }

    // PTR of the address mail is sent from (the mail host's address)
    out.push(match &g.ptr {
        PtrState::NoHost => r("ptr", St::Unknown, "No mail host to look up yet"),
        PtrState::HostUnresolved => r("ptr", St::Unknown, format!("{} does not resolve to an address yet", g.mail_host.as_deref().unwrap_or("The mail host"))),
        PtrState::Ips(list) => {
            let bad: Vec<String> = list
                .iter()
                .filter_map(|o| match (&o.names, o.confirmed) {
                    (_, true) => None,
                    (Answer::Found(n), false) => Some(format!("{} points to {}, which does not resolve back to it", o.ip, n.join(", "))),
                    (Answer::Empty, _) => Some(format!("{} has no PTR record", o.ip)),
                    (Answer::Failed, _) => None,
                })
                .collect();
            if list.iter().all(|o| matches!(o.names, Answer::Failed)) {
                r("ptr", St::Unknown, "DNS did not answer")
            } else if bad.is_empty() {
                let ips: Vec<String> = list.iter().map(|o| o.ip.to_string()).collect();
                r("ptr", St::Ok, format!("{} has matching reverse DNS", ips.join(", ")))
            } else if list.iter().any(|o| o.confirmed) {
                r("ptr", St::Warn, bad.join("; "))
            } else {
                r("ptr", St::Fail, format!("{}. Many receivers refuse mail from addresses without matching reverse DNS", bad.join("; ")))
            }
        }
    });
    out
}

/* ---------------- running, history, regressions ---------------- */

/// Check one domain now and store the results.
pub async fn run_check(state: &AppState, domain: &str) -> Result<Vec<CheckResult>, ApiError> {
    let zone = admin::stalwart(state).domain_zone(domain).await?;
    let exp = expected_from_zone(zone.as_deref(), domain);
    let g = gather(state.dns.as_ref(), domain, &exp).await;
    let results = evaluate(domain, &exp, &g);
    let rows: Vec<(String, String, String)> = results.iter().map(|c| (c.id.to_string(), c.status.as_str().to_string(), c.detail.clone())).collect();
    state.db.add_dns_checks(db::now(), domain, &rows)?;
    Ok(results)
}

/// Where a check stands: current row, how long it has been so, and whether it used to pass.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Standing {
    pub status: String,
    pub detail: String,
    pub since: i64,
    pub at: i64,
    pub regressed_since: Option<i64>,
}

/// `rows` newest first. "Unknown" rows (no DNS answer) carry no information
/// and are skipped, so one failed lookup never flips a check or raises a
/// regression.
pub fn standing(rows: &[DnsCheckRow]) -> Option<Standing> {
    let known: Vec<&DnsCheckRow> = rows.iter().filter(|r| r.status != "unknown").collect();
    let latest = rows.first()?;
    let Some(cur) = known.first() else {
        return Some(Standing { status: latest.status.clone(), detail: latest.detail.clone(), since: latest.ts, at: latest.ts, regressed_since: None });
    };
    let mut since = cur.ts;
    for r in &known {
        if r.status == cur.status {
            since = r.ts;
        } else {
            break;
        }
    }
    // Regressed: not ok now, but an older known row was ok. It started when the first non-ok row after that ok appeared.
    let regressed_since = if cur.status != "ok" {
        let mut first_bad = None;
        let mut seen_ok = false;
        for r in &known {
            if r.status == "ok" {
                seen_ok = true;
                break;
            }
            first_bad = Some(r.ts);
        }
        if seen_ok { first_bad } else { None }
    } else {
        None
    };
    Some(Standing { status: cur.status.clone(), detail: cur.detail.clone(), since, at: latest.ts, regressed_since })
}

fn iso(ts: i64) -> String {
    format_utc(ts.max(0) as u64)
}

pub fn check_interval() -> Duration {
    let m = std::env::var("FLLARE_DNS_CHECK_MINUTES").ok().and_then(|v| v.parse::<u64>().ok()).filter(|m| *m >= 1).unwrap_or(360);
    Duration::from_secs(m * 60)
}

/// The checks that used to pass and no longer do, for the Overview.
pub fn regressions(state: &AppState, domain: &str) -> Result<Vec<Value>, ApiError> {
    let mut out = Vec::new();
    for (id, label, _) in CHECKS {
        let rows = state.db.dns_history(domain, id, 60)?;
        if let Some(s) = standing(&rows) {
            if let Some(since) = s.regressed_since {
                out.push(json!({"id": id, "label": label, "status": s.status, "detail": s.detail, "since": iso(since)}));
            }
        }
    }
    Ok(out)
}

pub fn report(state: &AppState, domain: &str) -> Result<Value, ApiError> {
    let interval = check_interval();
    let mut checks = Vec::new();
    let mut changes: Vec<(i64, Value)> = Vec::new();
    for (id, label, required) in CHECKS {
        let rows = state.db.dns_history(domain, id, 90)?;
        let Some(s) = standing(&rows) else {
            checks.push(json!({"id": id, "label": label, "required": required, "status": "unknown", "detail": "Not checked yet", "history": []}));
            continue;
        };
        let known: Vec<&DnsCheckRow> = rows.iter().filter(|r| r.status != "unknown").collect();
        for w in known.windows(2) {
            if w[0].status != w[1].status {
                changes.push((w[0].ts, json!({"at": iso(w[0].ts), "id": id, "label": label, "from": w[1].status, "to": w[0].status, "detail": w[0].detail})));
            }
        }
        let history: Vec<Value> = rows.iter().take(30).rev().map(|r| json!({"at": iso(r.ts), "status": r.status})).collect();
        checks.push(json!({
            "id": id, "label": label, "required": required, "status": s.status, "detail": s.detail,
            "since": iso(s.since), "checkedAt": iso(s.at), "regressed": s.regressed_since.is_some(),
            "regressedSince": s.regressed_since.map(iso), "history": history,
        }));
    }
    changes.sort_by_key(|c| std::cmp::Reverse(c.0));
    let last = state.db.last_dns_check(domain)?;
    Ok(json!({
        "domain": domain,
        "checkedAt": last.map(iso),
        "nextCheckAt": last.map(|t| iso(t + interval.as_secs() as i64)),
        "intervalMinutes": interval.as_secs() / 60,
        "checks": checks,
        "changes": changes.into_iter().take(20).map(|c| c.1).collect::<Vec<_>>(),
        "dmarc": crate::dmarc::summary(state, domain)?,
    }))
}

/// `GET /api/v1/admin/deliverability`
pub async fn get(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    Ok(Json(report(&state, &admin.domain)?))
}

/// `POST /api/v1/admin/deliverability/check`: run the checks now.
pub async fn check_now(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let result = run_check(&state, &admin.domain).await;
    admin::audit(&state, &admin, "domain.dns_check", &admin.domain, result.as_ref().map(|_| ()));
    result?;
    Ok(Json(report(&state, &admin.domain)?))
}

/// The worker: DNS checks on schedule, DMARC mailbox reads every 10 minutes.
pub fn spawn_worker(state: AppState) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        let mut n: u64 = 0;
        tokio::time::sleep(Duration::from_secs(15)).await;
        loop {
            tick.tick().await;
            n += 1;
            // Every active workspace whose main domain is proven (a signup domain waits for its TXT).
            let mut domains: Vec<String> = crate::workspaces::all(&state.db)
                .unwrap_or_default()
                .into_iter()
                .filter(|w| !w.blocked() && crate::workspaces::primary_verified(&state, w))
                .map(|w| w.primary_domain)
                .collect();
            domains.sort();
            domains.dedup();
            let mut failures: Vec<String> = Vec::new();
            let mut dmarc_failures: Vec<String> = Vec::new();
            for d in &domains {
                let d = d.clone();
                let due = match state.db.last_dns_check(&d) {
                    Ok(Some(t)) => db::now() - t >= check_interval().as_secs() as i64,
                    Ok(None) => true,
                    Err(_) => false,
                };
                if due {
                    match run_check(&state, &d).await {
                        Ok(_) => tracing::info!(domain = %d, "deliverability check done"),
                        Err(e) => {
                            tracing::warn!(domain = %d, error = %e.message, "deliverability check failed");
                            failures.push(format!("{d}: {}", e.message));
                        }
                    }
                }
                if n % 10 == 1 {
                    if let Err(e) = crate::dmarc::poll(&state, &d).await {
                        tracing::warn!(domain = %d, error = %e.message, "DMARC mailbox read failed");
                        dmarc_failures.push(format!("{d}: {}", e.message));
                    }
                }
            }
            let outcome = |f: Vec<String>| if f.is_empty() { Ok(()) } else { Err(f.join("; ")) };
            crate::operator_api::job_ran(&state.db, "deliverability", outcome(failures));
            if n % 10 == 1 {
                crate::operator_api::job_ran(&state.db, "dmarc", outcome(dmarc_failures));
            }
        }
    });
}


#[cfg(test)]
mod tests {
    use super::*;

    fn ok_world() -> (Expected, Gathered) {
        let exp = Expected {
            mx_host: Some("mail.runcompact.com".into()),
            spf: Some("v=spf1 mx -all".into()),
            dkim: vec![("v1-rsa._domainkey.x.test".into(), "v=DKIM1; k=rsa; h=sha256; p=MIIBabc".into())],
        };
        let ip: IpAddr = "203.0.113.5".parse().unwrap();
        let g = Gathered {
            mx: Answer::Found(vec!["mail.runcompact.com".into()]),
            spf: Answer::Found(vec!["v=spf1 mx -all".into()]),
            dkim: vec![("v1-rsa._domainkey.x.test".into(), "v=DKIM1; k=rsa; h=sha256; p=MIIBabc".into(), Answer::Found(vec!["v=DKIM1; k=rsa; h=sha256; p=MIIB abc".into()]))],
            dmarc: Answer::Found(vec!["v=DMARC1; p=reject; rua=mailto:d@x.test".into()]),
            mta_sts: Answer::Found(vec!["v=STSv1; id=1".into()]),
            tls_rpt: Answer::Found(vec!["v=TLSRPTv1; rua=mailto:t@x.test".into()]),
            mail_host: Some("mail.runcompact.com".into()),
            ptr: PtrState::Ips(vec![PtrObs { ip, names: Answer::Found(vec!["mail.runcompact.com".into()]), confirmed: true }]),
        };
        (exp, g)
    }

    fn status(res: &[CheckResult], id: &str) -> St {
        res.iter().find(|c| c.id == id).unwrap().status
    }

    #[test]
    fn a_healthy_domain_passes_everything() {
        let (e, g) = ok_world();
        let res = evaluate("x.test", &e, &g);
        assert_eq!(res.len(), CHECKS.len());
        assert!(res.iter().all(|c| c.status == St::Ok), "{res:?}");
    }

    #[test]
    fn each_rule_notices_its_own_failure() {
        let (e, g) = ok_world();
        let mut m = g.clone();
        m.mx = Answer::Found(vec!["mx.other.test".into()]);
        assert_eq!(status(&evaluate("x.test", &e, &m), "mx"), St::Warn);
        m.mx = Answer::Empty;
        assert_eq!(status(&evaluate("x.test", &e, &m), "mx"), St::Fail);
        m.mx = Answer::Failed;
        assert_eq!(status(&evaluate("x.test", &e, &m), "mx"), St::Unknown);

        let mut s = g.clone();
        s.spf = Answer::Found(vec!["v=spf1 mx -all".into(), "v=spf1 a -all".into()]);
        assert_eq!(status(&evaluate("x.test", &e, &s), "spf"), St::Fail);
        s.spf = Answer::Found(vec!["v=spf1 +all".into()]);
        assert_eq!(status(&evaluate("x.test", &e, &s), "spf"), St::Warn);
        s.spf = Answer::Found(vec!["v=spf1 mx include:_spf.google.com ~all".into()]);
        assert_eq!(status(&evaluate("x.test", &e, &s), "spf"), St::Ok);
        s.spf = Answer::Found(vec!["v=spf1 include:_spf.google.com -all".into()]);
        assert_eq!(status(&evaluate("x.test", &e, &s), "spf"), St::Warn);
        s.spf = Answer::Empty;
        assert_eq!(status(&evaluate("x.test", &e, &s), "spf"), St::Fail);

        let mut d = g.clone();
        d.dkim[0].2 = Answer::Found(vec!["v=DKIM1; k=rsa; p=OTHERKEY".into()]);
        assert_eq!(status(&evaluate("x.test", &e, &d), "dkim"), St::Fail);
        d.dkim[0].2 = Answer::Empty;
        assert_eq!(status(&evaluate("x.test", &e, &d), "dkim"), St::Fail);

        let mut p = g.clone();
        p.dmarc = Answer::Found(vec!["v=DMARC1; p=none".into()]);
        assert_eq!(status(&evaluate("x.test", &e, &p), "dmarc"), St::Warn);
        p.dmarc = Answer::Found(vec!["v=DMARC1; p=quarantine".into()]);
        assert_eq!(status(&evaluate("x.test", &e, &p), "dmarc"), St::Ok);
        p.dmarc = Answer::Empty;
        assert_eq!(status(&evaluate("x.test", &e, &p), "dmarc"), St::Fail);

        let mut t = g.clone();
        t.mta_sts = Answer::Empty;
        t.tls_rpt = Answer::Found(vec!["something else".into()]);
        let res = evaluate("x.test", &e, &t);
        assert_eq!(status(&res, "mta_sts"), St::Warn);
        assert_eq!(status(&res, "tls_rpt"), St::Warn);

        let ip: IpAddr = "203.0.113.5".parse().unwrap();
        let mut q = g.clone();
        q.ptr = PtrState::Ips(vec![PtrObs { ip, names: Answer::Empty, confirmed: false }]);
        assert_eq!(status(&evaluate("x.test", &e, &q), "ptr"), St::Fail);
        q.ptr = PtrState::Ips(vec![PtrObs { ip, names: Answer::Found(vec!["other.example".into()]), confirmed: false }]);
        assert_eq!(status(&evaluate("x.test", &e, &q), "ptr"), St::Fail);
        q.ptr = PtrState::HostUnresolved;
        assert_eq!(status(&evaluate("x.test", &e, &q), "ptr"), St::Unknown);
    }

    fn row(ts: i64, status: &str) -> DnsCheckRow {
        DnsCheckRow { ts, status: status.into(), detail: String::new() }
    }

    #[test]
    fn regression_means_it_passed_before_and_does_not_now() {
        // newest first
        let rows = [row(40, "fail"), row(30, "fail"), row(20, "ok"), row(10, "ok")];
        let s = standing(&rows).unwrap();
        assert_eq!((s.status.as_str(), s.since, s.regressed_since), ("fail", 30, Some(30)));
        // never passed: not a regression (the setup list already says so)
        assert_eq!(standing(&[row(20, "fail"), row(10, "fail")]).unwrap().regressed_since, None);
        // recovered
        assert_eq!(standing(&[row(30, "ok"), row(20, "fail"), row(10, "ok")]).unwrap().regressed_since, None);
        // a lookup that got no answer changes nothing
        let s = standing(&[row(30, "unknown"), row(20, "ok"), row(10, "ok")]).unwrap();
        assert_eq!((s.status.as_str(), s.regressed_since, s.since), ("ok", None, 10));
        let s = standing(&[row(30, "unknown"), row(20, "warn"), row(10, "ok")]).unwrap();
        assert_eq!(s.regressed_since, Some(20));
    }
}
