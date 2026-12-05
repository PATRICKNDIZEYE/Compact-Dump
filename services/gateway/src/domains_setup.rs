//! "Bring your domain": add a domain to the workspace, show every DNS record
//! it needs with a live status read from the domain's **authoritative**
//! nameservers, detect where the DNS lives, write the records for Cloudflare
//! domains, email the steps to an IT person, and guide the MX cut-over.
//!
//! Adding a domain creates it in Stalwart (which generates the DKIM keys and
//! the recommended zone), records a random ownership token, and takes the
//! first check. People can be created on the domain only once the ownership
//! TXT has been seen (or, in a dev environment, the domain is listed in
//! `FLLARE_DEV_VERIFIED_DOMAINS`; ignored in production).
//!
//! The expected records come from Stalwart's own `dnsZoneFile` with three
//! changes: DMARC starts at `p=none` and reports to the workspace's DMARC
//! mailbox, SPF is merged into an existing record (never a second one), and
//! the UA-auto-config pair is left out.

use std::collections::{HashMap, HashSet};

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rand::RngCore;
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{
    admin::{self, require_admin, Admin},
    audit::format_utc,
    authdns::{AuthDns, Delegation, RType, Rr},
    cloudflare::{self, Cloudflare, Outcome, Want, Written},
    db::{self, Db},
    deliverability::{Answer, DnsSource},
    dns, registrar, spf,
    error::ApiError,
    AppState,
};

const MAIL_SUBMIT: [&str; 3] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail", "urn:ietf:params:jmap:submission"];
pub const VERIFY_LABEL: &str = "_fllare-verify";
const VERIFY_PREFIX: &str = "fllare-verification=";

/* ---------------- storage ---------------- */

pub fn init(db: &Db) -> Result<(), rusqlite::Error> {
    db.c().execute_batch(
        "CREATE TABLE IF NOT EXISTS workspace_domains (
            domain TEXT PRIMARY KEY, workspace TEXT NOT NULL, added_by TEXT NOT NULL, added_at INTEGER NOT NULL,
            token TEXT NOT NULL, verified_at INTEGER, registrar TEXT, last_check_at INTEGER, last_report TEXT,
            ready_notified_at INTEGER, live_notified_at INTEGER, mx_live_at INTEGER);
         CREATE INDEX IF NOT EXISTS workspace_domains_ws ON workspace_domains (workspace);",
    )
}

#[derive(Debug, Clone)]
pub struct Row {
    pub domain: String,
    pub workspace: String,
    pub added_by: String,
    pub added_at: i64,
    pub token: String,
    pub verified_at: Option<i64>,
    pub registrar: Option<String>,
    pub last_check_at: Option<i64>,
    pub last_report: Option<String>,
    pub ready_notified_at: Option<i64>,
    pub live_notified_at: Option<i64>,
    pub mx_live_at: Option<i64>,
}

const COLS: &str = "domain, workspace, added_by, added_at, token, verified_at, registrar, last_check_at, last_report, ready_notified_at, live_notified_at, mx_live_at";

fn row_of(r: &rusqlite::Row<'_>) -> rusqlite::Result<Row> {
    Ok(Row {
        domain: r.get(0)?,
        workspace: r.get(1)?,
        added_by: r.get(2)?,
        added_at: r.get(3)?,
        token: r.get(4)?,
        verified_at: r.get(5)?,
        registrar: r.get(6)?,
        last_check_at: r.get(7)?,
        last_report: r.get(8)?,
        ready_notified_at: r.get(9)?,
        live_notified_at: r.get(10)?,
        mx_live_at: r.get(11)?,
    })
}

fn internal(e: rusqlite::Error) -> ApiError {
    ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "internal", format!("database error: {e}"))
}

pub fn get_row(db: &Db, domain: &str) -> Result<Option<Row>, ApiError> {
    db.c()
        .query_row(&format!("SELECT {COLS} FROM workspace_domains WHERE domain = ?1"), params![domain], row_of)
        .optional()
        .map_err(internal)
}

pub fn rows(db: &Db, workspace: &str) -> Result<Vec<Row>, ApiError> {
    let c = db.c();
    let mut st = c.prepare(&format!("SELECT {COLS} FROM workspace_domains WHERE workspace = ?1 ORDER BY added_at")).map_err(internal)?;
    let it = st.query_map(params![workspace], row_of).map_err(internal)?;
    it.collect::<Result<_, _>>().map_err(internal)
}

pub fn all_rows(db: &Db) -> Result<Vec<Row>, ApiError> {
    let c = db.c();
    let mut st = c.prepare(&format!("SELECT {COLS} FROM workspace_domains ORDER BY added_at")).map_err(internal)?;
    let it = st.query_map([], row_of).map_err(internal)?;
    it.collect::<Result<_, _>>().map_err(internal)
}

fn insert_row(db: &Db, r: &Row) -> Result<(), ApiError> {
    db.c()
        .execute(
            &format!("INSERT INTO workspace_domains ({COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)"),
            params![r.domain, r.workspace, r.added_by, r.added_at, r.token, r.verified_at, r.registrar, r.last_check_at, r.last_report, r.ready_notified_at, r.live_notified_at, r.mx_live_at],
        )
        .map(|_| ())
        .map_err(internal)
}

fn delete_row(db: &Db, domain: &str) -> Result<(), ApiError> {
    db.c().execute("DELETE FROM workspace_domains WHERE domain = ?1", params![domain]).map(|_| ()).map_err(internal)
}

/// Remembers each workspace's verified domains for a couple of seconds, because every
/// admin list asks (once per account) which domains belong to the workspace.
#[derive(Default)]
pub struct DomainCache {
    map: std::sync::Mutex<HashMap<String, (std::time::Instant, Vec<String>)>>,
}

impl DomainCache {
    pub fn invalidate(&self) {
        self.map.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }
}

/// The primary domain and every verified added domain of a workspace.
pub fn workspace_domains(state: &AppState, primary: &str) -> Vec<String> {
    {
        let m = state.domain_cache.map.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((at, v)) = m.get(primary) {
            if at.elapsed() < std::time::Duration::from_secs(2) {
                return v.clone();
            }
        }
    }
    let mut out = vec![primary.to_string()];
    match rows(&state.db, primary) {
        Ok(rs) => out.extend(rs.into_iter().filter(|r| r.verified_at.is_some() && r.domain != primary).map(|r| r.domain)),
        Err(e) => tracing::warn!(error = %e.message, "could not read the workspace's domains"),
    }
    state.domain_cache.map.lock().unwrap_or_else(|e| e.into_inner()).insert(primary.to_string(), (std::time::Instant::now(), out.clone()));
    out
}

/// The workspace's proven domains: `workspace_domains` without a primary
/// domain that is still waiting for its ownership TXT (signup workspaces).
pub fn verified_domains(state: &AppState, primary: &str) -> Vec<String> {
    let pending_primary = matches!(get_row(&state.db, primary), Ok(Some(r)) if r.verified_at.is_none());
    workspace_domains(state, primary).into_iter().filter(|d| !(pending_primary && d == primary)).collect()
}

/// Domains a dev environment treats as owned (`FLLARE_DEV_VERIFIED_DOMAINS`). Never in production.
pub fn dev_trusted(state: &AppState, domain: &str) -> bool {
    !state.config.production
        && std::env::var("FLLARE_DEV_VERIFIED_DOMAINS").is_ok_and(|v| v.split(',').any(|d| d.trim().eq_ignore_ascii_case(domain)))
}

/* ---------------- names ---------------- */

/// A plausible public domain name: two or more labels of `a-z 0-9 -`.
pub fn valid_domain(d: &str) -> bool {
    if d.len() > 253 || !d.contains('.') {
        return false;
    }
    let labels: Vec<&str> = d.split('.').collect();
    labels.iter().all(|l| (1..=63).contains(&l.len()) && l.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') && !l.starts_with('-') && !l.ends_with('-'))
        && !labels.last().is_some_and(|t| t.bytes().all(|b| b.is_ascii_digit()))
        && known_suffix(d)
}

/// Reserved test names (RFC 2606/6761) used by development and tests; production refuses them elsewhere.
const TEST_TLDS: [&str; 4] = ["test", "example", "localhost", "invalid"];

/// True when the domain ends in a real public suffix (the Public Suffix List), so typos such as
/// `yourcompany.appp` are caught at the first step instead of failing later.
pub fn known_suffix(d: &str) -> bool {
    let tld = d.rsplit('.').next().unwrap_or("");
    TEST_TLDS.contains(&tld) || psl::suffix(d.as_bytes()).is_some_and(|s| s.is_known())
}

/// For a domain whose ending doesn't exist, a likely intended spelling (`kyndro.appp` → `kyndro.app`).
pub fn suggest_domain(d: &str) -> Option<String> {
    let (head, tld) = d.rsplit_once('.')?;
    let mut candidates: Vec<String> = Vec::new();
    let mut collapsed = String::new();
    for c in tld.chars() {
        if !collapsed.ends_with(c) {
            collapsed.push(c);
        }
    }
    candidates.push(collapsed);
    const COMMON: [&str; 14] = ["com", "net", "org", "app", "io", "co", "ai", "dev", "biz", "info", "tech", "xyz", "co.uk", "email"];
    for c in COMMON {
        if edit_distance(tld, c) == 1 || swapped_once(tld, c) {
            candidates.push(c.to_string());
        }
    }
    candidates.into_iter().map(|t| format!("{head}.{t}")).find(|c| c != d && known_suffix(c))
}

/// `cmo` vs `com`: the same letters with one adjacent pair swapped.
fn swapped_once(a: &str, b: &str) -> bool {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    if a.len() != b.len() {
        return false;
    }
    let diff: Vec<usize> = (0..a.len()).filter(|&i| a[i] != b[i]).collect();
    diff.len() == 2 && diff[1] == diff[0] + 1 && a[diff[0]] == b[diff[1]] && a[diff[1]] == b[diff[0]]
}

fn edit_distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut cur = vec![i + 1];
        for (j, cb) in b.iter().enumerate() {
            cur.push((prev[j] + usize::from(ca != cb)).min(prev[j + 1] + 1).min(cur[j] + 1));
        }
        prev = cur;
    }
    prev[b.len()]
}

fn new_token() -> String {
    let mut b = [0u8; 16];
    rand::rngs::OsRng.fill_bytes(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/* ---------------- the expected records ---------------- */

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum How {
    Mx(String),
    /// The mechanism Compact needs in the domain's single SPF record.
    Spf(String),
    Exact,
    /// The `p=` key of a DKIM record.
    Dkim(String),
    /// Any TXT value starting with this (lower case).
    Prefix(&'static str),
    Cname(String),
    Srv(u16, u16, u16, String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rec {
    pub id: String,
    pub group: &'static str,
    pub kind: &'static str,
    pub name: String,
    pub value: String,
    pub purpose: String,
    pub required: bool,
    pub how: How,
}

#[derive(Debug, Clone)]
pub struct Plan {
    pub mail_host: String,
    pub spf_mechanism: String,
    pub records: Vec<Rec>,
}

fn tag_p(v: &str) -> String {
    v.split(';').filter_map(|p| p.trim().split_once('=')).find(|(k, _)| k.trim() == "p").map(|(_, v)| v.chars().filter(|c| !c.is_whitespace()).collect()).unwrap_or_default()
}

/// Build the records the domain needs from Stalwart's zone. `token` adds the
/// ownership TXT (not for the primary domain); `rua` is where DMARC reports go.
pub fn plan(domain: &str, zone: &str, token: Option<&str>, rua: &str) -> Plan {
    let domain = domain.to_ascii_lowercase();
    let entries = dns::parse_zone(zone);
    let mail_host = entries.iter().find(|(n, k, _)| k == "MX" && *n == domain).and_then(|(_, _, v)| v.rsplit(' ').next()).unwrap_or_default().to_string();
    let spf_mechanism = entries
        .iter()
        .find(|(n, k, v)| k == "TXT" && *n == domain && spf::is_spf(v))
        .and_then(|(_, _, v)| v.split_whitespace().skip(1).find(|t| !t.to_ascii_lowercase().ends_with("all")).map(str::to_string))
        .unwrap_or_else(|| "mx".to_string());
    let mut out: Vec<Rec> = Vec::new();
    let mut add = |id: &str, group: &'static str, kind: &'static str, name: String, value: String, purpose: &str, required: bool, how: How| {
        out.push(Rec { id: id.to_string(), group, kind, name, value, purpose: purpose.to_string(), required, how });
    };
    if let Some(t) = token {
        add("verify", "verify", "TXT", format!("{VERIFY_LABEL}.{domain}"), format!("{VERIFY_PREFIX}{t}"), "Prove you control the domain", true, How::Exact);
    }
    if !mail_host.is_empty() {
        add("mx", "mx", "MX", domain.clone(), format!("10 {mail_host}"), "Receive mail: route incoming mail to Compact", true, How::Mx(mail_host.clone()));
    }
    add("spf", "spf", "TXT", domain.clone(), spf::merge(None, &spf_mechanism), "SPF: authorise Compact to send mail for this domain", true, How::Spf(spf_mechanism.clone()));
    let suffix = format!("._domainkey.{domain}");
    for (name, kind, value) in &entries {
        if kind == "TXT" && name.ends_with(&suffix) && value.starts_with("v=DKIM1") {
            let algo = value.split(';').filter_map(|p| p.trim().strip_prefix("k=")).next().unwrap_or("rsa").to_string();
            let sel = name.trim_end_matches(&suffix).to_string();
            add(&format!("dkim:{sel}"), "dkim", "TXT", name.clone(), value.clone(), &format!("DKIM: public key for signing outgoing mail ({algo})"), true, How::Dkim(tag_p(value)));
        }
    }
    add(
        "dmarc",
        "dmarc",
        "TXT",
        format!("_dmarc.{domain}"),
        format!("v=DMARC1; p=none; rua=mailto:{rua}"),
        "DMARC: report mail that fails checks (policy none until the reports look clean)",
        true,
        How::Prefix("v=dmarc1"),
    );
    for (name, kind, value) in &entries {
        let rec = |id: &str, group: &'static str, purpose: &str, how: How| Rec { id: id.to_string(), group, kind: if kind == "SRV" { "SRV" } else if kind == "CNAME" { "CNAME" } else { "TXT" }, name: name.clone(), value: value.clone(), purpose: purpose.to_string(), required: false, how };
        if *name == format!("_mta-sts.{domain}") && kind == "TXT" {
            out.push(rec("mta_sts_txt", "mta_sts", "MTA-STS (testing mode): ask other servers to use encrypted delivery", How::Prefix("v=stsv1")));
        } else if *name == format!("mta-sts.{domain}") && kind == "CNAME" {
            out.push(rec("mta_sts_host", "mta_sts", "MTA-STS: where the policy file is served", How::Cname(value.clone())));
        } else if *name == format!("_smtp._tls.{domain}") && kind == "TXT" {
            out.push(rec("tls_rpt", "tls_rpt", "TLS reporting: receive reports about failed encrypted deliveries", How::Prefix("v=tlsrptv1")));
        } else if (*name == format!("autoconfig.{domain}") || *name == format!("autodiscover.{domain}")) && kind == "CNAME" {
            let first = name.split('.').next().unwrap_or("autoconfig").to_string();
            out.push(rec(&first, "autoconfig", "Mail apps (Thunderbird, Outlook, Apple Mail) set themselves up", How::Cname(value.clone())));
        } else if kind == "SRV" && name.ends_with(&format!(".{domain}")) {
            let p: Vec<&str> = value.split_whitespace().collect();
            if let [pr, w, port, target] = p.as_slice() {
                if let (Ok(pr), Ok(w), Ok(port)) = (pr.parse(), w.parse(), port.parse()) {
                    let svc = name.split('.').next().unwrap_or("srv").to_string();
                    out.push(rec(&format!("srv:{svc}"), "srv", "Mail and calendar apps find the right server", How::Srv(pr, w, port, (*target).to_string())));
                }
            }
        }
    }
    Plan { mail_host, spf_mechanism, records: out }
}

/* ---------------- looking and judging ---------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum St {
    Ok,
    Missing,
    /// Something else is published where Compact's record belongs.
    Conflict,
    Unknown,
}

#[derive(Debug, Clone)]
pub struct Judged {
    pub rec: Rec,
    pub status: St,
    pub detail: String,
    pub found: Vec<String>,
}

#[derive(Debug, Default)]
pub struct Observed {
    pub map: HashMap<(String, RType), Answer<Vec<Rr>>>,
}

impl Observed {
    fn get(&self, name: &str, t: RType) -> Answer<Vec<Rr>> {
        self.map.get(&(name.to_string(), t)).cloned().unwrap_or(Answer::Failed)
    }
}

fn rtype_of(rec: &Rec) -> RType {
    match rec.kind {
        "MX" => RType::Mx,
        "CNAME" => RType::Cname,
        "SRV" => RType::Srv,
        _ => RType::Txt,
    }
}

/// Cloudflare's published proxy ranges. A mail hostname answering from one of
/// these is "orange clouded", and mail apps and MTA-STS cannot connect through it.
pub fn is_cloudflare_ip(ip: &str) -> bool {
    const RANGES: &[(u32, u8)] = &[
        (0xADF5_3000, 20), (0x6815_F400, 22), (0x6816_C800, 22), (0x681F_0400, 22), (0x6710_0000, 13), (0x68_10_00_00, 13),
        (0x8D65_4000, 18), (0x6CA2_C000, 18), (0xBC72_6000, 20), (0xBE5D_F000, 20), (0xC5EA_F000, 22), (0xC629_8000, 17),
        (0xAC40_0000, 13), (0x8300_4800, 22), (0xA29E_0000, 15),
    ];
    let Ok(a) = ip.parse::<std::net::Ipv4Addr>() else { return false };
    let n = u32::from(a);
    RANGES.iter().any(|(base, bits)| {
        let mask = if *bits == 0 { 0 } else { u32::MAX << (32 - *bits as u32) };
        n & mask == base & mask
    })
}

pub async fn observe(auth: &dyn AuthDns, d: &Delegation, plan: &Plan, domain: &str, probe_proxy: bool) -> Observed {
    let mut wanted: HashSet<(String, RType)> = HashSet::new();
    wanted.insert((domain.to_string(), RType::Txt));
    wanted.insert((domain.to_string(), RType::Mx));
    for r in &plan.records {
        wanted.insert((r.name.clone(), rtype_of(r)));
        if probe_proxy && r.kind == "CNAME" {
            wanted.insert((r.name.clone(), RType::A));
        }
    }
    let list: Vec<(String, RType)> = wanted.into_iter().collect();
    let answers = futures_util::future::join_all(list.iter().map(|(n, t)| auth.query(d, n, *t))).await;
    Observed { map: list.into_iter().zip(answers).collect() }
}

fn found_values(a: &Answer<Vec<Rr>>) -> Vec<String> {
    match a {
        Answer::Found(v) => v.iter().map(|r| r.value.clone()).collect(),
        _ => Vec::new(),
    }
}

fn squash(s: &str) -> String {
    s.chars().filter(|c| !c.is_whitespace()).collect()
}

/// Judge each expected record against what the authoritative servers said.
/// `delegated` is false when the domain has no nameservers at all.
pub fn judge(plan: &Plan, obs: &Observed, delegated: bool) -> Vec<Judged> {
    plan.records
        .iter()
        .map(|rec| {
            let ans = &obs.get(&rec.name, rtype_of(rec));
            let found = found_values(ans);
            let mk = |status, detail: &str| Judged { rec: rec.clone(), status, detail: detail.to_string(), found: found.clone() };
            if !delegated {
                return mk(St::Missing, "No nameservers found for this domain yet");
            }
            if matches!(ans, Answer::Failed) {
                return mk(St::Unknown, "The nameservers did not answer; trying again soon");
            }
            let empty = matches!(ans, Answer::Empty);
            match &rec.how {
                How::Exact => {
                    if found.iter().any(|v| v.trim() == rec.value) {
                        mk(St::Ok, "Found")
                    } else if empty {
                        mk(St::Missing, "Not published yet")
                    } else {
                        mk(St::Missing, "A different value is published here")
                    }
                }
                How::Prefix(p) => {
                    if found.iter().any(|v| v.trim_start().to_ascii_lowercase().starts_with(p)) {
                        let own = found.iter().find(|v| v.trim_start().to_ascii_lowercase().starts_with(p)).cloned().unwrap_or_default();
                        if rec.group == "dmarc" {
                            let pol = own.split(';').filter_map(|x| x.trim().strip_prefix("p=")).next().unwrap_or("").to_string();
                            let reports = own.contains(&format!("mailto:{}", rec.value.rsplit("mailto:").next().unwrap_or("")));
                            return mk(St::Ok, &format!("Policy p={pol}{}", if reports { "" } else { "; reports go to a different address" }));
                        }
                        mk(St::Ok, "Found")
                    } else if empty {
                        mk(St::Missing, "Not published yet")
                    } else {
                        mk(St::Conflict, "Something else is published here")
                    }
                }
                How::Dkim(p) => {
                    let keys: Vec<&String> = found.iter().filter(|v| v.to_ascii_lowercase().contains("v=dkim1")).collect();
                    if keys.iter().any(|v| squash(&tag_p(v)) == *p) {
                        mk(St::Ok, "Found")
                    } else if keys.is_empty() {
                        mk(St::Missing, "Not published yet")
                    } else {
                        mk(St::Conflict, "A different key is published under this name")
                    }
                }
                How::Cname(target) => {
                    let proxied = matches!(obs.map.get(&(rec.name.clone(), RType::A)), Some(Answer::Found(a)) if a.iter().any(|r| is_cloudflare_ip(&r.value)));
                    if found.iter().any(|v| v.eq_ignore_ascii_case(target)) {
                        mk(St::Ok, "Found")
                    } else if proxied {
                        mk(St::Conflict, "Proxied by Cloudflare (orange cloud). Switch this record to DNS only")
                    } else if empty {
                        mk(St::Missing, "Not published yet")
                    } else {
                        mk(St::Conflict, &format!("Points to {} instead", found.join(", ")))
                    }
                }
                How::Srv(pr, w, port, target) => {
                    let want = format!("{pr} {w} {port} {}", target.to_ascii_lowercase());
                    if found.contains(&want) {
                        mk(St::Ok, "Found")
                    } else if empty {
                        mk(St::Missing, "Not published yet")
                    } else {
                        mk(St::Conflict, "A different value is published here")
                    }
                }
                How::Mx(host) => {
                    let hosts: Vec<String> = found.iter().filter_map(|v| v.split_whitespace().nth(1).map(str::to_string)).collect();
                    if empty {
                        mk(St::Missing, "No MX record: nobody can send you mail yet")
                    } else if hosts.iter().all(|h| h == host) && !hosts.is_empty() {
                        mk(St::Ok, "Mail is routed to Compact")
                    } else {
                        mk(St::Conflict, &format!("Mail currently goes to {}", hosts.join(", ")))
                    }
                }
                How::Spf(mechanism) => {
                    let spfs: Vec<&String> = found.iter().filter(|v| spf::is_spf(v)).collect();
                    match spfs.as_slice() {
                        [] => mk(St::Missing, "No SPF record yet"),
                        [one] if spf::has_mechanism(one, mechanism) => mk(St::Ok, "Authorises Compact"),
                        [one] => {
                            let merged = spf::merge(Some(one), mechanism);
                            let mut j = mk(St::Conflict, "You already have an SPF record without Compact. Replace it with the merged one; don't add a second");
                            j.rec.value = merged;
                            j
                        }
                        many => {
                            let mut j = mk(St::Conflict, &format!("{} SPF records are published. Receivers treat more than one as an error: keep one", many.len()));
                            j.rec.value = spf::merge(Some(many[0]), mechanism);
                            j
                        }
                    }
                }
            }
        })
        .collect()
}

/// Lookups the domain's SPF would cost, with Compact's mechanism included.
async fn spf_lookups(src: &dyn DnsSource, judged: &[Judged]) -> Option<spf::Lookups> {
    let j = judged.iter().find(|j| j.rec.group == "spf")?;
    let record = j.found.iter().find(|v| spf::is_spf(v)).cloned().unwrap_or_else(|| j.rec.value.clone());
    let record = match &j.rec.how {
        How::Spf(m) if !spf::has_mechanism(&record, m) => spf::merge(Some(&record), m),
        _ => record,
    };
    Some(spf::count_lookups(src, &record).await)
}

fn warning(id: &str, level: &str, title: &str, body: &str) -> Value {
    json!({"id": id, "level": level, "title": title, "body": body})
}

/// Everything worth saying that is not a single record's status.
pub fn warnings(judged: &[Judged], delegation: &Answer<Delegation>, lookups: Option<&spf::Lookups>, domain: &str, cf_proxied: &[String]) -> Vec<Value> {
    let mut w = Vec::new();
    match delegation {
        Answer::Empty => w.push(warning("no-nameservers", "warn", "No nameservers found", &format!("{domain} has no DNS zone we can find. Check the spelling, and that the domain is registered and its nameservers are set at the registrar."))),
        Answer::Failed => w.push(warning("dns-unreachable", "info", "DNS did not answer", "We could not reach the domain's nameservers just now. We will keep trying.")),
        Answer::Found(_) => {}
    }
    if let Some(j) = judged.iter().find(|j| j.rec.group == "mx") {
        if j.status == St::Conflict {
            w.push(warning("mx-existing", "warn", "Your mail is delivered somewhere else today", &format!("{}. Don't change the MX record yet: copy the existing mailboxes in first, then switch (see Cut-over). Until you switch, nothing breaks.", j.detail)));
        }
    }
    if let Some(j) = judged.iter().find(|j| j.rec.group == "spf") {
        match j.status {
            St::Conflict => w.push(warning("spf-existing", "warn", "Merge SPF, don't add a second record", &format!("A domain may have only one SPF record. Edit the existing one so it reads: {}", j.rec.value))),
            St::Ok => {}
            _ => {}
        }
    }
    if let Some(l) = lookups {
        if l.count > spf::MAX_LOOKUPS {
            w.push(warning("spf-lookups", "warn", "SPF is over the 10-lookup limit", &format!("With Compact added this SPF record needs {} DNS lookups. Receivers stop at 10 and treat the record as broken. Remove an include you no longer use, or flatten one.", l.count)));
        } else if l.count == spf::MAX_LOOKUPS {
            w.push(warning("spf-lookups", "info", "SPF is at the 10-lookup limit", "Adding anything else to the SPF record would break it."));
        }
    }
    if !cf_proxied.is_empty() {
        w.push(warning("cloudflare-proxy", "warn", "Cloudflare proxy is on for mail hostnames", &format!("{} answer from Cloudflare's proxy (orange cloud). Mail apps, MTA-STS and autoconfig cannot connect through it. Set these records to DNS only (grey cloud).", cf_proxied.join(", "))));
    }
    w
}

/* ---------------- running a check ---------------- */

pub struct Checked {
    pub report: Value,
    pub verified: bool,
    pub records_ready: bool,
    pub mx_ok: bool,
    pub mx_elsewhere: bool,
    pub nameservers: Vec<String>,
}

fn st_label(s: St) -> &'static str {
    match s {
        St::Ok => "ok",
        St::Missing => "missing",
        St::Conflict => "conflict",
        St::Unknown => "unknown",
    }
}

/// Look at the domain's authoritative DNS and build the full report (not stored).
pub async fn check(state: &AppState, domain: &str, primary: bool, token: &str, trusted: bool) -> Result<Checked, ApiError> {
    let sw = admin::stalwart(state);
    let zone = sw.domain_zone(domain).await?.ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "unknown_domain", "Stalwart does not know this domain"))?;
    let rua = crate::dmarc::mailbox_for(state, domain)?.unwrap_or_else(|| format!("postmaster@{domain}"));
    let plan = plan(domain, &zone, (!primary).then_some(token), &rua);
    let delegation = state.auth_dns.delegation(domain).await;
    let nameservers = match &delegation {
        Answer::Found(d) => d.hosts.clone(),
        _ => Vec::new(),
    };
    let reg = registrar::detect(&nameservers);
    let (obs, delegated) = match &delegation {
        Answer::Found(d) => (observe(state.auth_dns.as_ref(), d, &plan, domain, reg.is_some_and(|r| r.id == "cloudflare")).await, true),
        Answer::Empty => (Observed::default(), false),
        Answer::Failed => (Observed::default(), true),
    };
    let mut judged = judge(&plan, &obs, delegated);
    if trusted {
        for j in judged.iter_mut().filter(|j| j.rec.group == "verify") {
            j.status = St::Ok;
            j.detail = "Trusted in this development environment".into();
        }
    }
    let lookups = if delegated && matches!(delegation, Answer::Found(_)) { spf_lookups(state.dns.as_ref(), &judged).await } else { None };
    let proxied: Vec<String> = judged.iter().filter(|j| j.rec.kind == "CNAME" && j.detail.starts_with("Proxied")).map(|j| j.rec.name.clone()).collect();
    let warns = warnings(&judged, &delegation, lookups.as_ref(), domain, &proxied);

    let ok = |g: &str| judged.iter().filter(|j| j.rec.group == g).all(|j| j.status == St::Ok);
    let verified = primary || ok("verify");
    let records_ready = judged.iter().filter(|j| j.rec.required && j.rec.group != "mx").all(|j| j.status == St::Ok);
    let mx = judged.iter().find(|j| j.rec.group == "mx");
    let mx_ok = mx.is_some_and(|j| j.status == St::Ok);
    let mx_elsewhere = mx.is_some_and(|j| j.status == St::Conflict);
    let status = if !verified {
        "pending"
    } else if records_ready && mx_ok {
        "live"
    } else if records_ready {
        "records_ready"
    } else {
        "verified"
    };
    let (mx_hosts, mx_ttl) = match &obs.get(domain, RType::Mx) {
        Answer::Found(v) => (v.iter().filter_map(|r| r.value.split_whitespace().nth(1).map(str::to_string)).collect::<Vec<_>>(), v.iter().map(|r| r.ttl).min()),
        _ => (Vec::new(), None),
    };
    let reg_json = reg.map(|r| json!({"id": r.id, "name": r.name, "url": r.url, "steps": r.steps, "notes": r.notes, "oneClick": r.one_click}));
    let verification = judged.iter().find(|j| j.rec.group == "verify").map(|j| json!({"name": j.rec.name, "value": j.rec.value, "status": st_label(j.status), "detail": j.detail}));
    let records: Vec<Value> = judged
        .iter()
        .map(|j| json!({
            "id": j.rec.id, "group": j.rec.group, "type": j.rec.kind, "name": j.rec.name, "value": j.rec.value,
            "purpose": j.rec.purpose, "required": j.rec.required, "status": st_label(j.status), "detail": j.detail, "found": j.found,
        }))
        .collect();
    let report = json!({
        "domain": domain, "primary": primary, "status": status, "verified": verified, "recordsReady": records_ready,
        "verification": verification,
        "nameservers": nameservers, "delegated": match delegation { Answer::Found(_) => json!(true), Answer::Empty => json!(false), Answer::Failed => Value::Null },
        "registrar": reg_json, "genericSteps": registrar::generic_steps(),
        "records": records, "warnings": warns, "mailHost": plan.mail_host,
        "mx": {"hosts": mx_hosts, "ttl": mx_ttl, "ours": mx_ok, "elsewhere": mx_elsewhere},
        "spfLookups": lookups.as_ref().map(|l| json!({"count": l.count, "limit": spf::MAX_LOOKUPS, "incomplete": l.incomplete})),
    });
    Ok(Checked { report, verified, records_ready, mx_ok, mx_elsewhere, nameservers })
}

fn iso(ts: i64) -> String {
    format_utc(ts.max(0) as u64)
}

pub fn check_interval_secs() -> i64 {
    std::env::var("FLLARE_DOMAIN_CHECK_MINUTES").ok().and_then(|v| v.parse::<i64>().ok()).filter(|m| *m >= 1).unwrap_or(5) * 60
}

/// Check an added domain now, store the result, and send the "ready" email once.
pub async fn run_check(state: &AppState, row: &Row) -> Result<Value, ApiError> {
    let c = check(state, &row.domain, false, &row.token, dev_trusted(state, &row.domain)).await?;
    let now = db::now();
    let reg = registrar::detect(&c.nameservers).map(|r| r.id.to_string());
    {
        let report = c.report.to_string();
        let conn = state.db.c();
        conn.execute(
            "UPDATE workspace_domains SET last_check_at = ?2, last_report = ?3, registrar = COALESCE(?4, registrar),
               verified_at = COALESCE(verified_at, CASE WHEN ?5 THEN ?2 END), mx_live_at = COALESCE(mx_live_at, CASE WHEN ?6 THEN ?2 END)
             WHERE domain = ?1",
            params![row.domain, now, report, reg, c.verified, c.mx_ok],
        )
        .map_err(internal)?;
    }
    state.domain_cache.invalidate();
    if c.verified && row.domain == row.workspace {
        // A signup workspace's own domain: its claim is now proven.
        if let Ok(Some(ws)) = crate::workspaces::mark_proven(&state.db, &row.domain, "dns") {
            crate::security::record_in(state, Some(&ws.id), "system", "domain.proven", &row.domain, "ok", "");
            for a in crate::workspaces::admins_of(state, &row.domain) {
                if let Err(e) = crate::security::sync_credentials(state, &a).await {
                    tracing::warn!(error = %e.message, "could not lift the pending-domain restriction");
                }
            }
        }
    }
    notify_if_ready(state, row, &c).await;
    let fresh = get_row(&state.db, &row.domain)?.unwrap_or_else(|| row.clone());
    Ok(decorate(state, &fresh, &c.report))
}

/// Add the row-level facts (when added, next check, whether the email went out) to a stored report.
fn decorate(state: &AppState, row: &Row, report: &Value) -> Value {
    let mut v = report.clone();
    v["addedAt"] = json!(iso(row.added_at));
    v["checkedAt"] = json!(row.last_check_at.map(iso));
    v["nextCheckAt"] = json!(row.last_check_at.map(|t| iso(t + check_interval_secs())));
    v["notified"] = json!(row.ready_notified_at.is_some());
    v["devTrusted"] = json!(dev_trusted(state, &row.domain));
    v
}

async fn notify_if_ready(state: &AppState, row: &Row, c: &Checked) {
    if !c.verified || !c.records_ready || row.live_notified_at.is_some() {
        return;
    }
    let live = c.mx_ok;
    if row.ready_notified_at.is_some() && !live {
        return;
    }
    if !live && !c.mx_elsewhere {
        return;
    }
    let (subject, body) = if live {
        (
            format!("{} is set up and receiving mail at Compact", row.domain),
            format!("Every DNS record for {d} is in place and mail now arrives at Compact.\n\nOpen Admin > Domains > {d} to see the live status, and Cut-over to finish moving over any old mail.\n", d = row.domain),
        )
    } else {
        (
            format!("{}: records are ready, mail still goes to your old provider", row.domain),
            format!("The ownership, SPF, DKIM and DMARC records for {d} are all in place.\n\nMail is still delivered to your old provider ({mx}). Nothing has changed for your people. When you are ready, copy the old mail in with Admin > Import, then follow Cut-over to switch the MX record.\n", d = row.domain, mx = c.report.pointer("/mx/hosts").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(", ")).unwrap_or_default()),
        )
    };
    let now = db::now();
    match send_mail(state, &row.added_by, std::slice::from_ref(&row.added_by), &subject, &body).await {
        Ok(()) => {
            let _ = state.db.c().execute(
                "UPDATE workspace_domains SET ready_notified_at = COALESCE(ready_notified_at, ?2), live_notified_at = CASE WHEN ?3 THEN ?2 ELSE live_notified_at END WHERE domain = ?1",
                params![row.domain, now, live],
            );
            tracing::info!(domain = %row.domain, live, "domain setup email sent");
        }
        Err(e) => tracing::warn!(domain = %row.domain, error = %e.message, "could not send the domain setup email"),
    }
}

/// Is `_fllare-verify.<domain>` = `fllare-verification=<token>` published on
/// every answering authoritative nameserver? `ok`, `missing` or `unknown`
/// (no nameservers answered). Used to prove a domain before a workspace
/// exists for it (a contested signup claim).
pub async fn txt_proof(state: &AppState, domain: &str, token: &str) -> &'static str {
    if dev_trusted(state, domain) {
        return "ok";
    }
    let want = format!("{VERIFY_PREFIX}{token}");
    let d = match state.auth_dns.delegation(domain).await {
        Answer::Found(d) => d,
        Answer::Empty => return "missing",
        Answer::Failed => return "unknown",
    };
    match state.auth_dns.query(&d, &format!("{VERIFY_LABEL}.{domain}"), RType::Txt).await {
        Answer::Found(v) if v.iter().any(|r| r.value.trim() == want) => "ok",
        Answer::Failed => "unknown",
        _ => "missing",
    }
}

/// The ownership record a contested signup publishes.
pub fn verify_record(domain: &str, token: &str) -> Value {
    json!({"type": "TXT", "name": format!("{VERIFY_LABEL}.{domain}"), "value": format!("{VERIFY_PREFIX}{token}")})
}

pub fn new_verify_token() -> String {
    new_token()
}

/* ---------------- sending mail as a person ---------------- */

/// Send a plain-text email from `from` (a real mailbox, through Stalwart's
/// submission as that person), so it appears in their Sent folder.
pub async fn send_mail(state: &AppState, from: &str, to: &[String], subject: &str, text: &str) -> Result<(), ApiError> {
    send_mail_ex(state, from, to, subject, text, None).await
}

/// Thread headers for a message that continues an email conversation (ids without angle brackets).
#[derive(Debug, Clone, Default)]
pub struct Threading {
    pub message_id: String,
    pub in_reply_to: Option<String>,
    pub references: Vec<String>,
}

/// `send_mail` with an optional `Message-ID`, `In-Reply-To` and `References` (standard JMAP Email properties).
pub async fn send_mail_ex(state: &AppState, from: &str, to: &[String], subject: &str, text: &str, thread: Option<&Threading>) -> Result<(), ApiError> {
    let sw = admin::stalwart(state);
    let acct = sw.user_account(from).await?;
    let setup = sw
        .user_call(from, &MAIL_SUBMIT, json!([
            ["Identity/get", {"accountId": acct, "properties": ["id", "email"]}, "i"],
            ["Mailbox/get", {"accountId": acct, "properties": ["role"]}, "m"]
        ]))
        .await?;
    let identity = setup[0][1]["list"].as_array().and_then(|l| l.iter().find(|i| i["email"].as_str().is_some_and(|e| e.eq_ignore_ascii_case(from))).or_else(|| l.first())).and_then(|i| i["id"].as_str()).map(str::to_string);
    let role = |r: &str| setup[1][1]["list"].as_array().and_then(|l| l.iter().find(|m| m["role"].as_str() == Some(r))).and_then(|m| m["id"].as_str()).map(str::to_string);
    let (Some(identity), Some(drafts)) = (identity, role("drafts")) else {
        return Err(ApiError::upstream("the sender has no mail identity or Drafts folder"));
    };
    let sent = role("sent");
    // Stalwart caps how many submission records an account may keep; ours are bookkeeping, so clear them.
    let _ = sw
        .user_call(from, &MAIL_SUBMIT, json!([
            ["EmailSubmission/query", {"accountId": acct}, "q"],
            ["EmailSubmission/set", {"accountId": acct, "#destroy": {"resultOf": "q", "name": "EmailSubmission/query", "path": "/ids"}}, "d"]
        ]))
        .await;
    let rcpts: Vec<Value> = to.iter().map(|e| json!({"email": e})).collect();
    let mut on_success = json!({"keywords/$draft": null});
    if let Some(s) = &sent {
        on_success["mailboxIds"] = json!({ s: true });
    }
    let mut email = json!({
        "mailboxIds": {drafts: true}, "keywords": {"$draft": true, "$seen": true},
        "from": [{"email": from}], "to": rcpts, "subject": subject,
        "bodyStructure": {"type": "text/plain", "partId": "1"},
        "bodyValues": {"1": {"value": text}}
    });
    if let Some(t) = thread {
        email["messageId"] = json!([t.message_id]);
        if let Some(r) = &t.in_reply_to {
            email["inReplyTo"] = json!([r]);
        }
        if !t.references.is_empty() {
            email["references"] = json!(t.references);
        }
    }
    let r = sw
        .user_call(from, &MAIL_SUBMIT, json!([
            ["Email/set", {"accountId": acct, "create": {"m": email}}, "e"],
            ["EmailSubmission/set", {"accountId": acct, "create": {"s": {"identityId": identity, "emailId": "#m"}},
                "onSuccessUpdateEmail": {"#s": on_success}}, "s"]
        ]))
        .await?;
    if let Some(e) = r[0][1].pointer("/notCreated/m") {
        return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "rejected", format!("the message was refused: {}", e["type"].as_str().unwrap_or("unknown"))));
    }
    if let Some(e) = r[1][1].pointer("/notCreated/s") {
        let why = e["description"].as_str().or_else(|| e["type"].as_str()).unwrap_or("unknown");
        return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "not_sent", format!("the message could not be sent: {why}")));
    }
    Ok(())
}

/// "Send steps" is capped per admin so the button cannot be used to mail strangers in bulk.
const SENDS_PER_HOUR: usize = 10;

fn may_send(admin: &str) -> bool {
    static SENDS: std::sync::OnceLock<std::sync::Mutex<HashMap<String, Vec<i64>>>> = std::sync::OnceLock::new();
    let now = db::now();
    let mut m = SENDS.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner());
    let q = m.entry(admin.to_string()).or_default();
    q.retain(|t| now - t < 3600);
    if q.len() >= SENDS_PER_HOUR {
        return false;
    }
    q.push(now);
    true
}

/// The plain-text instructions an IT person needs.
pub fn steps_text(report: &Value, note: &str, admin_email: &str) -> String {
    let domain = report["domain"].as_str().unwrap_or("");
    let mut t = format!("Hello,\n\n{admin_email} is moving mail for {domain} to Compact and needs these DNS records added at the DNS host for {domain}.\n");
    if !note.trim().is_empty() {
        t.push_str(&format!("\nNote from {admin_email}: {}\n", note.trim()));
    }
    if let Some(r) = report.get("registrar").filter(|r| !r.is_null()) {
        t.push_str(&format!("\nThe domain's DNS appears to be at {} ({}).\n", r["name"].as_str().unwrap_or(""), r["url"].as_str().unwrap_or("")));
    }
    t.push_str("\nAdd these records exactly as shown (type, host, value). Leave the TTL on automatic or 300.\n\nREQUIRED\n");
    let recs = report["records"].as_array().cloned().unwrap_or_default();
    for pass in [true, false] {
        if !pass {
            t.push_str("\nRECOMMENDED (mail apps, encrypted delivery)\n");
        }
        for r in recs.iter().filter(|r| r["required"].as_bool() == Some(pass)) {
            t.push_str(&format!("\n{}  {}\n{}\n", r["type"].as_str().unwrap_or(""), r["name"].as_str().unwrap_or(""), r["value"].as_str().unwrap_or("")));
        }
    }
    t.push_str("\nIMPORTANT\n- Do not change the existing MX record until we say so; mail is being copied over first.\n- A domain can have only one SPF record. If one exists already, edit it to the value above instead of adding a second.\n- If the DNS is on Cloudflare, set every mail record to DNS only (grey cloud).\n\nCompact checks the domain's nameservers every few minutes and will email the admin when everything is in place.\n");
    t
}

/* ---------------- API ---------------- */

fn not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such domain in this workspace")
}

/// A domain of the admin's workspace: its row, or None for an operator-provisioned primary domain.
async fn scoped(state: &AppState, admin: &Admin, domain: &str) -> Result<Option<Row>, ApiError> {
    let d = domain.trim().to_ascii_lowercase();
    if d == admin.domain {
        // A signup workspace's primary domain has a row (it must be proven like any other).
        return get_row(&state.db, &d);
    }
    match get_row(&state.db, &d)? {
        Some(r) if r.workspace == admin.domain => Ok(Some(r)),
        _ => Err(not_found()),
    }
}

async fn people_on(state: &AppState, domain: &str) -> Result<usize, ApiError> {
    Ok(admin::stalwart(state).list_managed().await?.iter().filter(|a| admin::domain_of(&a.email) == domain && !admin::is_hidden(state, a)).count())
}

fn summary_of(row: Option<&Row>, domain: &str, primary: bool, people: usize) -> Value {
    let report: Option<Value> = row.and_then(|r| r.last_report.as_deref()).and_then(|s| serde_json::from_str(s).ok());
    let recs = report.as_ref().and_then(|r| r["records"].as_array()).cloned().unwrap_or_default();
    let required: Vec<&Value> = recs.iter().filter(|r| r["required"].as_bool() == Some(true)).collect();
    json!({
        "domain": domain, "primary": primary, "people": people,
        "status": if primary { json!("live") } else { report.as_ref().map_or(json!("pending"), |r| r["status"].clone()) },
        "verified": primary || row.is_some_and(|r| r.verified_at.is_some()),
        "registrar": report.as_ref().and_then(|r| r["registrar"]["name"].as_str().map(str::to_string)),
        "records": {"ok": required.iter().filter(|r| r["status"] == "ok").count(), "total": required.len()},
        "addedAt": row.map(|r| iso(r.added_at)),
        "checkedAt": row.and_then(|r| r.last_check_at).map(iso),
    })
}

/// `GET /api/v1/admin/domains`
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let accounts = admin::stalwart(&state).list_managed().await?;
    let count = |d: &str| accounts.iter().filter(|a| admin::domain_of(&a.email) == d && !admin::is_hidden(&state, a)).count();
    let primary_row = get_row(&state.db, &admin.domain)?;
    let mut out = vec![summary_of(primary_row.as_ref(), &admin.domain, primary_row.is_none(), count(&admin.domain))];
    if let Some(p) = out.first_mut() {
        p["primary"] = json!(true);
    }
    for r in rows(&state.db, &admin.domain)?.into_iter().filter(|r| r.domain != admin.domain) {
        out.push(summary_of(Some(&r), &r.domain, false, count(&r.domain)));
    }
    Ok(Json(json!({"primary": admin.domain, "domains": out})))
}

#[derive(Deserialize)]
struct AddBody {
    domain: String,
}

/// `POST /api/v1/admin/domains {domain}`
pub async fn add(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let AddBody { domain } = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"domain\"}"))?;
    let domain = domain.trim().trim_end_matches('.').to_ascii_lowercase();
    let result = add_inner(&state, &admin, &domain).await;
    admin::audit(&state, &admin, "domain.add", &domain, result.as_ref().map(|_| ()));
    Ok((StatusCode::CREATED, Json(result?)))
}

async fn add_inner(state: &AppState, admin: &Admin, domain: &str) -> Result<Value, ApiError> {
    let unprocessable = |code: &'static str, msg: &str| ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, msg);
    if !valid_domain(domain) {
        return Err(unprocessable("invalid_domain", "enter a domain like example.com (letters, numbers and dashes, no spaces or https://)"));
    }
    let conflict = |msg: &str| ApiError::new(StatusCode::CONFLICT, "already_exists", msg);
    if domain == admin.domain {
        return Err(conflict("that is already your workspace's main domain"));
    }
    if let Some(r) = get_row(&state.db, domain)? {
        return Err(conflict(if r.workspace == admin.domain { "that domain is already added to this workspace" } else { "that domain belongs to another workspace" }));
    }
    if crate::workspaces::by_primary(&state.db, domain)?.is_some() {
        return Err(conflict("that domain belongs to another workspace"));
    }
    let sw = admin::stalwart(state);
    if sw.find_domain(domain).await?.is_some() {
        return Err(conflict("that domain already exists on this server"));
    }
    let row = register(state, &admin.domain, &admin.email, domain).await?;
    run_check(state, &row).await
}

/// Create `domain` in Stalwart (DKIM keys), record it for the workspace whose
/// primary domain is `workspace` with a fresh ownership token, and create its
/// DMARC report mailbox. Undone if any step fails. No DNS check is taken.
pub async fn register(state: &AppState, workspace: &str, added_by: &str, domain: &str) -> Result<Row, ApiError> {
    register_with(state, workspace, added_by, domain, None).await
}

/// `register` with a given ownership token (one a signup already published and proved).
pub async fn register_with(state: &AppState, workspace: &str, added_by: &str, domain: &str, token: Option<String>) -> Result<Row, ApiError> {
    let sw = admin::stalwart(state);
    let id = sw.ensure_domain(domain).await?;
    let token = token.unwrap_or_else(new_token);
    let now = db::now();
    let row = Row {
        domain: domain.to_string(), workspace: workspace.to_string(), added_by: added_by.to_string(), added_at: now, token,
        verified_at: dev_trusted(state, domain).then_some(now), registrar: None, last_check_at: None, last_report: None,
        ready_notified_at: None, live_notified_at: None, mx_live_at: None,
    };
    if let Err(e) = insert_row(&state.db, &row) {
        let _ = sw.delete_domain(&id).await;
        return Err(e);
    }
    // Stalwart makes the Ed25519 key at once and the RSA key a moment later; wait so the record set is complete.
    for _ in 0..16 {
        if sw.dkim_key_count(&id).await.unwrap_or(0) >= 2 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
    }
    // The mailbox DMARC reports are sent to.
    let local = "dmarc";
    let pw = admin::temp_password();
    match sw.create_account(&format!("{local}@{domain}"), &pw, Some("DMARC reports")).await {
        Ok(_) => {}
        Err(e) if e.code == "conflict" => {}
        Err(e) => {
            let _ = delete_row(&state.db, domain);
            let _ = sw.delete_domain(&id).await;
            return Err(e);
        }
    }
    state.db.set_org_setting(domain, crate::dmarc::SETTING_MAILBOX, local, added_by, now)?;
    state.domain_cache.invalidate();
    Ok(row)
}

/// `GET /api/v1/admin/domains/{domain}`
pub async fn detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(domain): Path<String>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let domain = domain.to_ascii_lowercase();
    match scoped(&state, &admin, &domain).await? {
        None => {
            let mut r = check(&state, &domain, true, "", false).await?.report;
            r["checkedAt"] = json!(iso(db::now()));
            r["people"] = json!(people_on(&state, &domain).await?);
            Ok(Json(r))
        }
        Some(row) => match row.last_report.as_deref().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
            Some(rep) => Ok(Json(decorate(&state, &row, &rep))),
            None => Ok(Json(run_check(&state, &row).await?)),
        },
    }
}

/// `POST /api/v1/admin/domains/{domain}/check`
pub async fn check_now(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(domain): Path<String>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let domain = domain.to_ascii_lowercase();
    let result = match scoped(&state, &admin, &domain).await? {
        None => check(&state, &domain, true, "", false).await.map(|c| {
            let mut r = c.report;
            r["checkedAt"] = json!(iso(db::now()));
            r
        }),
        Some(row) => run_check(&state, &row).await,
    };
    admin::audit(&state, &admin, "domain.check", &domain, result.as_ref().map(|_| ()));
    Ok(Json(result?))
}

/// `DELETE /api/v1/admin/domains/{domain}` with `x-fllare-confirm: <domain>`
pub async fn remove(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(domain): Path<String>) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let domain = domain.to_ascii_lowercase();
    let result = async {
        if domain == admin.domain {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "primary_domain", "the main domain cannot be removed"));
        }
        let Some(_row) = scoped(&state, &admin, &domain).await? else {
            return Err(not_found());
        };
        let confirm = headers.get(admin::CONFIRM_HEADER).and_then(|v| v.to_str().ok()).map(|v| v.trim().to_ascii_lowercase());
        if confirm.as_deref() != Some(domain.as_str()) {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "confirm_mismatch", "x-fllare-confirm must be the domain name"));
        }
        let sw = admin::stalwart(&state);
        let accounts = sw.list_managed().await?;
        let on: Vec<_> = accounts.iter().filter(|a| admin::domain_of(&a.email) == domain).collect();
        let people = on.iter().filter(|a| a.email != format!("dmarc@{domain}")).count();
        if people > 0 {
            return Err(ApiError::new(StatusCode::CONFLICT, "has_people", format!("{people} {} still use this domain. Remove or move them first", if people == 1 { "person" } else { "people" })));
        }
        for a in on {
            sw.delete_account(&a.id).await?;
        }
        if let Some(id) = sw.find_domain(&domain).await? {
            sw.delete_domain(&id).await?;
        }
        delete_row(&state.db, &domain)?;
        state.domain_cache.invalidate();
        for k in [crate::dmarc::SETTING_MAILBOX, crate::dmarc::SETTING_POLLED, crate::dmarc::SETTING_ERROR] {
            state.db.delete_org_setting(&domain, k)?;
        }
        state.db.clear_dmarc(&domain)?;
        state.directory.invalidate(&domain);
        Ok(())
    }
    .await;
    admin::audit(&state, &admin, "domain.remove", &domain, result.as_ref().copied());
    result.map(|()| StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct StepsBody {
    to: Vec<String>,
    #[serde(default)]
    note: String,
}

/// `POST /api/v1/admin/domains/{domain}/send-steps {to: [email], note}`
pub async fn send_steps(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(domain): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let domain = domain.to_ascii_lowercase();
    let b: StepsBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"to\": [\"email\"], \"note\"}"))?;
    let result = async {
        let row = scoped(&state, &admin, &domain).await?;
        let to: Vec<String> = b.to.iter().map(|e| e.trim().to_ascii_lowercase()).filter(|e| !e.is_empty()).collect();
        if to.is_empty() || to.len() > 3 {
            return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid_recipients", "enter one to three email addresses"));
        }
        for e in &to {
            let ok = crate::stalwart::split_email(e).is_ok_and(|(_, d)| d.contains('.')) && !e.contains(['<', '>', ',', ';', '"']) && e.len() <= 254;
            if !ok {
                return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid_recipients", format!("{e} is not an email address")));
            }
        }
        if !may_send(&admin.email) {
            return Err(ApiError::new(StatusCode::TOO_MANY_REQUESTS, "rate_limited", "you have sent a lot of setup emails in the last hour; try again later"));
        }
        if b.note.chars().count() > 1000 {
            return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "note_too_long", "keep the note under 1000 characters"));
        }
        let report = match row {
            Some(r) => match r.last_report.as_deref().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
                Some(v) => v,
                None => run_check(&state, &r).await?,
            },
            None => check(&state, &domain, true, "", false).await?.report,
        };
        let text = steps_text(&report, &b.note, &admin.email);
        send_mail(&state, &admin.email, &to, &format!("DNS records to add for {domain}"), &text).await?;
        Ok(to)
    }
    .await;
    admin::audit(&state, &admin, "domain.send_steps", &domain, result.as_ref().map(|_| ()));
    Ok(Json(json!({"sentTo": result?})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CfBody {
    token: String,
    #[serde(default)]
    include_mx: bool,
}

fn cf_client(state: &AppState, token: &str) -> Result<Cloudflare, ApiError> {
    let t = token.trim();
    if t.len() < 20 || t.len() > 200 || t.contains(char::is_whitespace) {
        return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid_token", "paste the whole API token (no spaces)"));
    }
    let base = crate::authdns::dev_cloudflare_api(state.config.production).unwrap_or_else(cloudflare::api_base);
    Ok(Cloudflare::new(state.http.clone(), &base, t))
}

fn cf_error(e: cloudflare::CfError) -> ApiError {
    let status = match e {
        cloudflare::CfError::BadToken => StatusCode::UNAUTHORIZED,
        cloudflare::CfError::Forbidden(_) => StatusCode::FORBIDDEN,
        cloudflare::CfError::NoZone => StatusCode::NOT_FOUND,
        cloudflare::CfError::Other(_) => StatusCode::BAD_GATEWAY,
    };
    // 401 from here is about Cloudflare's token, not the person's session, so use a distinct code.
    ApiError::new(if status == StatusCode::UNAUTHORIZED { StatusCode::UNPROCESSABLE_ENTITY } else { status }, "cloudflare_error", e.message())
}

/// `POST /api/v1/admin/domains/{domain}/cloudflare/verify {token}`: is the token good, and which zone is it?
pub async fn cloudflare_verify(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(domain): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let domain = domain.to_ascii_lowercase();
    scoped(&state, &admin, &domain).await?;
    let b: CfBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"token\"}"))?;
    let cf = cf_client(&state, &b.token)?;
    let result = async {
        cf.verify().await.map_err(cf_error)?;
        cf.find_zone(&domain).await.map_err(cf_error)
    }
    .await;
    admin::audit(&state, &admin, "domain.cloudflare_verify", &domain, result.as_ref().map(|_| ()));
    let zone = result?;
    Ok(Json(json!({"ok": true, "zone": zone})))
}

/// The records Compact writes for a plan (MX only when `include_mx`).
fn wants(plan: &Plan, include_mx: bool) -> Vec<(Rec, Option<Want>)> {
    plan.records
        .iter()
        .map(|r| {
            let w = match &r.how {
                How::Mx(host) => include_mx.then(|| Want { kind: "MX", name: r.name.clone(), content: host.clone(), priority: Some(10), srv: None }),
                How::Spf(_) => None,
                How::Srv(pr, wt, port, target) => Some(Want { kind: "SRV", name: r.name.clone(), content: String::new(), priority: Some(*pr), srv: Some((*wt, *port, target.clone())) }),
                How::Cname(t) => Some(Want { kind: "CNAME", name: r.name.clone(), content: t.clone(), priority: None, srv: None }),
                _ => Some(Want { kind: "TXT", name: r.name.clone(), content: r.value.clone(), priority: None, srv: None }),
            };
            (r.clone(), w)
        })
        .collect()
}

/// `POST /api/v1/admin/domains/{domain}/cloudflare/apply {token, includeMx}`
///
/// The token is used for this request only: it is not stored, logged or put in the audit trail.
pub async fn cloudflare_apply(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(domain): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let domain = domain.to_ascii_lowercase();
    let row = scoped(&state, &admin, &domain).await?;
    let b: CfBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"token\", \"includeMx\"}"))?;
    let cf = cf_client(&state, &b.token)?;
    let result = async {
        cf.verify().await.map_err(cf_error)?;
        let zone = cf.find_zone(&domain).await.map_err(cf_error)?;
        let zone_text = admin::stalwart(&state).domain_zone(&domain).await?.ok_or_else(not_found)?;
        let rua = crate::dmarc::mailbox_for(&state, &domain)?.unwrap_or_else(|| format!("postmaster@{domain}"));
        let token = row.as_ref().map(|r| r.token.clone());
        let plan = plan(&domain, &zone_text, token.as_deref(), &rua);
        let mut written: Vec<Written> = Vec::new();
        for (rec, want) in wants(&plan, b.include_mx) {
            let w = match (&rec.how, want) {
                (How::Spf(m), _) => cf.ensure_spf(&zone, &rec.name, m).await,
                (How::Mx(_), None) => Written { kind: "MX".into(), name: rec.name.clone(), outcome: Outcome::Kept, detail: "Not changed: switch MX at Cut-over, after your old mail is copied".into() },
                (How::Mx(_), Some(w)) => cf.switch_mx(&zone, &w).await,
                (How::Prefix(p), Some(w)) if *p == "v=dmarc1" => cf.ensure_dmarc(&zone, &w).await,
                (_, Some(w)) => cf.ensure(&zone, &w).await,
                (_, None) => continue,
            };
            written.push(w);
        }
        Ok::<_, ApiError>((zone, written))
    }
    .await;
    admin::audit(&state, &admin, "domain.cloudflare_apply", &format!("{domain}{}", if b.include_mx { " (with MX)" } else { "" }), result.as_ref().map(|_| ()));
    let (zone, written) = result?;
    // Re-check at the authoritative nameservers right away.
    let report = match row {
        Some(r) => run_check(&state, &r).await?,
        None => check(&state, &domain, true, "", false).await?.report,
    };
    let failed = written.iter().filter(|w| w.outcome == Outcome::Failed).count();
    Ok(Json(json!({"zone": zone, "written": written, "failed": failed, "tokenStored": false, "report": report})))
}

/// `GET /api/v1/admin/domains/{domain}/cutover`
pub async fn cutover(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(domain): Path<String>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let domain = domain.to_ascii_lowercase();
    let row = scoped(&state, &admin, &domain).await?;
    let report = match &row {
        Some(r) => match r.last_report.as_deref().and_then(|s| serde_json::from_str::<Value>(s).ok()) {
            Some(v) => v,
            None => run_check(&state, r).await?,
        },
        None => check(&state, &domain, true, "", false).await?.report,
    };
    let imports = crate::import::domain_summary(&state, &domain)?;
    Ok(Json(cutover_steps(&report, &imports, row.as_ref().and_then(|r| r.mx_live_at))))
}

/// The cut-over checklist, from live facts. Pure so it is tested.
pub fn cutover_steps(report: &Value, imports: &crate::import::DomainImports, mx_live_at: Option<i64>) -> Value {
    let recs = report["records"].as_array().cloned().unwrap_or_default();
    let others_ok = recs.iter().filter(|r| r["required"] == true && r["group"] != "mx").all(|r| r["status"] == "ok");
    let mx_ours = report["mx"]["ours"].as_bool() == Some(true);
    let elsewhere = report["mx"]["elsewhere"].as_bool() == Some(true);
    let ttl = report["mx"]["ttl"].as_u64();
    let hosts: Vec<String> = report["mx"]["hosts"].as_array().map(|a| a.iter().filter_map(|h| h.as_str().map(str::to_string)).collect()).unwrap_or_default();
    let step = |id: &str, title: &str, status: &str, detail: String| json!({"id": id, "title": title, "status": status, "detail": detail});
    let ttl_done = mx_ours || ttl.is_some_and(|t| t <= 300);
    let copied = imports.jobs > 0 && imports.first_pass_done;
    let caught_up = mx_ours && mx_live_at.is_some_and(|t| imports.last_sync_at.is_some_and(|s| s >= t));
    let steps = vec![
        step("records", "Publish the records", if others_ok { "done" } else { "todo" }, if others_ok { "Ownership, SPF, DKIM and DMARC are in place.".into() } else { "Some records are still missing. Finish the setup first.".to_string() }),
        step("ttl", "Lower the MX TTL to 5 minutes", if ttl_done { "done" } else if elsewhere { "todo" } else { "waiting" }, match (mx_ours, ttl) {
            (true, _) => "MX already points to Compact.".to_string(),
            (_, Some(t)) if t <= 300 => format!("The MX record's TTL is {t} seconds. Wait at least the old TTL before switching."),
            (_, Some(t)) => format!("The MX record's TTL is {t} seconds. Set it to 300 at your DNS host, then wait {} before switching so caches expire.", human_secs(t)),
            _ => "There is no MX record to lower yet.".to_string(),
        }),
        step("import", "Copy your existing mail", if copied { "done" } else if imports.jobs > 0 { "doing" } else if mx_ours { "skipped" } else { "todo" }, if copied { format!("{} import{} finished its first pass.", imports.jobs, if imports.jobs == 1 { "" } else { "s" }) } else if imports.jobs > 0 { "An import is running.".to_string() } else { "Start an import from Admin > Import (Gmail, Outlook or any IMAP server).".to_string() }),
        step("mx", "Switch the MX record to Compact", if mx_ours { "done" } else if others_ok { "todo" } else { "waiting" }, if mx_ours { "New mail now arrives at Compact.".to_string() } else if hosts.is_empty() { format!("Add an MX record: 10 {}.", report["mailHost"].as_str().unwrap_or("")) } else { format!("MX is {} today. Replace it with 10 {}.", hosts.join(", "), report["mailHost"].as_str().unwrap_or("")) }),
        step("catchup", "Run the final catch-up sync", if caught_up { "done" } else if mx_ours && imports.jobs > 0 { "todo" } else if imports.jobs == 0 { "skipped" } else { "waiting" }, if caught_up { "Mail that arrived at the old provider before the switch has been copied.".to_string() } else if imports.jobs == 0 { "No import to catch up.".to_string() } else { "After the switch, press Sync again on each import to copy what arrived in between.".to_string() }),
        step("verify", "Verify", if report["status"] == "live" && (caught_up || imports.jobs == 0) { "done" } else { "waiting" }, "Every required record passes at the authoritative nameservers and mail arrives at Compact.".to_string()),
    ];
    let current = steps.iter().position(|s| matches!(s["status"].as_str(), Some("todo" | "doing"))).map(|i| steps[i]["id"].clone()).unwrap_or(Value::Null);
    json!({"domain": report["domain"], "steps": steps, "current": current, "mx": report["mx"], "mailHost": report["mailHost"], "imports": {"jobs": imports.jobs, "firstPassDone": imports.first_pass_done, "lastSyncAt": imports.last_sync_at.map(iso)}})
}

fn human_secs(t: u64) -> String {
    if t >= 86_400 {
        format!("{} day{}", t / 86_400, if t / 86_400 == 1 { "" } else { "s" })
    } else if t >= 3600 {
        format!("{} hour{}", t / 3600, if t / 3600 == 1 { "" } else { "s" })
    } else {
        format!("{} minutes", t / 60)
    }
}

/* ---------------- background ---------------- */

/// Re-check every added domain that is not fully set up, and read each added domain's DMARC mailbox.
pub fn spawn_worker(state: AppState) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(60));
        let mut n: u64 = 0;
        tokio::time::sleep(std::time::Duration::from_secs(20)).await;
        loop {
            tick.tick().await;
            n += 1;
            let Ok(all) = all_rows(&state.db) else { continue };
            crate::operator_api::job_ran(&state.db, "domain_checks", Ok(()));
            let now = db::now();
            for row in all {
                let settled = row.live_notified_at.is_some();
                // New domains every few minutes; after a day, hourly; settled ones are left to Deliverability.
                let every = if now - row.added_at > 86_400 { 3600 } else { check_interval_secs() };
                let due = !settled && row.last_check_at.is_none_or(|t| now - t >= every);
                if due {
                    match run_check(&state, &row).await {
                        Ok(_) => tracing::info!(domain = %row.domain, "domain check done"),
                        Err(e) => tracing::warn!(domain = %row.domain, error = %e.message, "domain check failed"),
                    }
                }
                if row.verified_at.is_some() && n % 10 == 3 {
                    if let Err(e) = crate::dmarc::poll(&state, &row.domain).await {
                        tracing::warn!(domain = %row.domain, error = %e.message, "DMARC mailbox read failed");
                    }
                }
                if settled && row.verified_at.is_some() && state.db.last_dns_check(&row.domain).ok().flatten().is_none_or(|t| now - t >= crate::deliverability::check_interval().as_secs() as i64) {
                    let _ = crate::deliverability::run_check(&state, &row.domain).await;
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const ZONE: &str = r#"v1-ed25519-20261130._domainkey.acme.test. IN TXT "v=DKIM1; k=ed25519; h=sha256; p=d6OcnDza7uyfnKl8TQX33TiVyX9Ij+HdYFAcF7REo2U="
v1-rsa-20261130._domainkey.acme.test. IN TXT (
    "v=DKIM1; k=rsa; h=sha256; p=MIIBIjAN"
    "BgkqhkiG9w0B"
)
acme.test. IN TXT "v=spf1 mx -all"
acme.test. IN MX 10 mail.runcompact.com.
_dmarc.acme.test. IN TXT "v=DMARC1; p=reject; rua=mailto:postmaster@acme.test"
_imaps._tcp.acme.test. IN SRV 0 1 993 mail.runcompact.com.
_submissions._tcp.acme.test. IN SRV 0 1 465 mail.runcompact.com.
mta-sts.acme.test. IN CNAME mail.runcompact.com.
_mta-sts.acme.test. IN TXT "v=STSv1; id=8092992710007845213"
_smtp._tls.acme.test. IN TXT "v=TLSRPTv1; rua=mailto:postmaster@acme.test"
ua-auto-config.acme.test. IN CNAME mail.runcompact.com.
_ua-auto-config.acme.test. IN TXT "v=UAAC1; a=sha256; d=x"
autoconfig.acme.test. IN CNAME mail.runcompact.com.
autodiscover.acme.test. IN CNAME mail.runcompact.com.
"#;

    fn p() -> Plan {
        plan("acme.test", ZONE, Some("tok123"), "dmarc@acme.test")
    }

    #[test]
    fn domain_names() {
        for ok in ["example.com", "a-b.co.uk", "x.test", "xn--bcher-kva.example"] {
            assert!(valid_domain(ok), "{ok}");
        }
        for bad in ["", "localhost", "https://x.com", "a b.com", "-a.com", "a-.com", "a..com", "A.com", "1.2.3.4", "a_b.com", &format!("{}.com", "a".repeat(64))] {
            assert!(!valid_domain(bad), "{bad}");
        }
    }

    #[test]
    fn plan_has_the_full_record_set_with_safe_defaults() {
        let plan = p();
        assert_eq!(plan.mail_host, "mail.runcompact.com");
        assert_eq!(plan.spf_mechanism, "mx");
        let by = |id: &str| plan.records.iter().find(|r| r.id == id).unwrap_or_else(|| panic!("no {id}"));
        assert_eq!(by("verify").name, "_fllare-verify.acme.test");
        assert_eq!(by("verify").value, "fllare-verification=tok123");
        assert_eq!(by("mx").value, "10 mail.runcompact.com");
        assert_eq!(by("spf").value, "v=spf1 mx ~all");
        assert_eq!(by("dmarc").value, "v=DMARC1; p=none; rua=mailto:dmarc@acme.test", "DMARC starts at none and reports to the DMARC mailbox");
        assert!(by("dkim:v1-rsa-20261130").value.ends_with("p=MIIBIjANBgkqhkiG9w0B"));
        assert!(plan.records.iter().filter(|r| r.group == "dkim").count() == 2);
        for id in ["mta_sts_txt", "mta_sts_host", "tls_rpt", "autoconfig", "autodiscover", "srv:_imaps", "srv:_submissions"] {
            assert!(!by(id).required, "{id} is recommended, not required");
        }
        assert!(plan.records.iter().all(|r| !r.name.contains("ua-auto-config")), "legacy UAAC pair is left out");
        assert!(plan.records.iter().filter(|r| r.required).all(|r| ["verify", "mx", "spf", "dkim", "dmarc"].contains(&r.group)));
    }

    #[test]
    fn the_primary_domain_has_no_verification_record() {
        assert!(plan("acme.test", ZONE, None, "x@acme.test").records.iter().all(|r| r.group != "verify"));
    }

    fn rr(v: &str) -> Rr {
        Rr { value: v.into(), ttl: 300 }
    }

    fn obs(entries: &[(&str, RType, Answer<Vec<Rr>>)]) -> Observed {
        Observed { map: entries.iter().map(|(n, t, a)| ((n.to_string(), *t), a.clone())).collect() }
    }

    fn status(j: &[Judged], id: &str) -> (St, String) {
        let x = j.iter().find(|j| j.rec.id == id).unwrap();
        (x.status, x.detail.clone())
    }

    #[test]
    fn judging_covers_ok_missing_conflict_and_unknown() {
        let plan = p();
        let dkim_rsa = "v=DKIM1; k=rsa; h=sha256; p=MIIBIjAN BgkqhkiG9w0B";
        let o = obs(&[
            ("_fllare-verify.acme.test", RType::Txt, Answer::Found(vec![rr("fllare-verification=tok123")])),
            ("acme.test", RType::Mx, Answer::Found(vec![rr("10 mail.runcompact.com")])),
            ("acme.test", RType::Txt, Answer::Found(vec![rr("v=spf1 include:_spf.google.com ~all")])),
            ("v1-rsa-20261130._domainkey.acme.test", RType::Txt, Answer::Found(vec![rr(dkim_rsa)])),
            ("v1-ed25519-20261130._domainkey.acme.test", RType::Txt, Answer::Found(vec![rr("v=DKIM1; k=ed25519; p=OTHERKEY")])),
            ("_dmarc.acme.test", RType::Txt, Answer::Found(vec![rr("v=DMARC1; p=quarantine; rua=mailto:boss@acme.test")])),
            ("autoconfig.acme.test", RType::Cname, Answer::Found(vec![rr("old.example.net")])),
            ("autodiscover.acme.test", RType::Cname, Answer::Empty),
        ]);
        let j = judge(&plan, &o, true);
        assert_eq!(status(&j, "verify").0, St::Ok);
        assert_eq!(status(&j, "mx").0, St::Ok);
        let spf = status(&j, "spf");
        assert_eq!(spf.0, St::Conflict, "an existing SPF without Compact is a conflict, never a second record");
        assert_eq!(j.iter().find(|x| x.rec.id == "spf").unwrap().rec.value, "v=spf1 include:_spf.google.com mx ~all");
        assert_eq!(status(&j, "dkim:v1-rsa-20261130").0, St::Ok);
        assert_eq!(status(&j, "dkim:v1-ed25519-20261130").0, St::Conflict);
        let dmarc = status(&j, "dmarc");
        assert_eq!(dmarc.0, St::Ok);
        assert!(dmarc.1.contains("p=quarantine") && dmarc.1.contains("different address"), "{}", dmarc.1);
        assert_eq!(status(&j, "autoconfig").0, St::Conflict);
        assert_eq!(status(&j, "autodiscover").0, St::Missing);
        assert_eq!(status(&j, "tls_rpt").0, St::Unknown, "no answer recorded means unknown");
    }

    #[test]
    fn existing_mx_elsewhere_is_a_conflict_with_the_cutover_explanation() {
        let plan = p();
        let o = obs(&[("acme.test", RType::Mx, Answer::Found(vec![rr("1 aspmx.l.google.com"), rr("5 alt1.aspmx.l.google.com")]))]);
        let j = judge(&plan, &o, true);
        let (st, d) = status(&j, "mx");
        assert_eq!(st, St::Conflict);
        assert!(d.contains("aspmx.l.google.com"));
        let w = warnings(&j, &Answer::Found(Delegation { zone: "acme.test".into(), hosts: vec![], ips: vec![] }), None, "acme.test", &[]);
        assert!(w.iter().any(|w| w["id"] == "mx-existing" && w["body"].as_str().unwrap().contains("Cut-over")));
    }

    #[test]
    fn multiple_spf_records_are_flagged() {
        let plan = p();
        let o = obs(&[("acme.test", RType::Txt, Answer::Found(vec![rr("v=spf1 a -all"), rr("v=spf1 include:x.test -all")]))]);
        let j = judge(&plan, &o, true);
        let (st, d) = status(&j, "spf");
        assert_eq!(st, St::Conflict);
        assert!(d.starts_with("2 SPF records"));
    }

    #[test]
    fn no_nameservers_means_everything_is_missing_and_says_so() {
        let plan = p();
        let j = judge(&plan, &Observed::default(), false);
        assert!(j.iter().all(|j| j.status == St::Missing));
        let w = warnings(&j, &Answer::Empty, None, "acme.test", &[]);
        assert!(w.iter().any(|w| w["id"] == "no-nameservers"));
        let j = judge(&plan, &Observed::default(), true);
        assert!(j.iter().all(|j| j.status == St::Unknown), "a failed lookup is unknown, not missing");
    }

    #[test]
    fn spf_lookup_and_proxy_warnings() {
        let j = judge(&p(), &Observed::default(), true);
        let w = warnings(&j, &Answer::Failed, Some(&spf::Lookups { count: 12, incomplete: false }), "acme.test", &["autoconfig.acme.test".into()]);
        assert!(w.iter().any(|w| w["id"] == "spf-lookups" && w["level"] == "warn"));
        assert!(w.iter().any(|w| w["id"] == "cloudflare-proxy"));
        assert!(w.iter().any(|w| w["id"] == "dns-unreachable"));
    }

    #[test]
    fn cloudflare_ranges() {
        assert!(is_cloudflare_ip("104.21.5.9"));
        assert!(is_cloudflare_ip("172.67.1.1"));
        assert!(is_cloudflare_ip("188.114.97.3"));
        assert!(!is_cloudflare_ip("8.8.8.8"));
        assert!(!is_cloudflare_ip("203.0.113.5"));
        assert!(!is_cloudflare_ip("not an ip"));
    }

    #[test]
    fn steps_email_lists_every_record_and_the_warnings() {
        let report = json!({"domain": "acme.test", "registrar": {"name": "GoDaddy", "url": "https://dcc.godaddy.com"},
            "records": [{"type": "TXT", "name": "_fllare-verify.acme.test", "value": "fllare-verification=t", "required": true},
                        {"type": "CNAME", "name": "autoconfig.acme.test", "value": "mail.runcompact.com", "required": false}]});
        let t = steps_text(&report, "Please do this today", "amara@acme.test");
        for needle in ["acme.test", "GoDaddy", "fllare-verification=t", "autoconfig.acme.test", "Please do this today", "only one SPF", "DNS only", "Do not change the existing MX"] {
            assert!(t.contains(needle), "missing {needle}: {t}");
        }
    }

    #[test]
    fn cutover_walks_through_the_steps() {
        let report = |status: &str, mx_ours: bool, elsewhere: bool, ttl: Option<u32>| {
            json!({"domain": "acme.test", "status": status, "mailHost": "mail.runcompact.com",
                "records": [{"required": true, "group": "spf", "status": "ok"}, {"required": true, "group": "mx", "status": if mx_ours { "ok" } else { "conflict" }}],
                "mx": {"ours": mx_ours, "elsewhere": elsewhere, "ttl": ttl, "hosts": if mx_ours { vec!["mail.runcompact.com"] } else { vec!["aspmx.l.google.com"] }}})
        };
        let none = crate::import::DomainImports::default();
        let s = cutover_steps(&report("records_ready", false, true, Some(3600)), &none, None);
        let st = |s: &Value, id: &str| s["steps"].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap()["status"].as_str().unwrap().to_string();
        assert_eq!(st(&s, "records"), "done");
        assert_eq!(st(&s, "ttl"), "todo");
        assert!(s["steps"][1]["detail"].as_str().unwrap().contains("3600"));
        assert_eq!(st(&s, "import"), "todo");
        assert_eq!(st(&s, "mx"), "todo");
        assert_eq!(s["current"], "ttl");
        let low = cutover_steps(&report("records_ready", false, true, Some(300)), &none, None);
        assert_eq!(st(&low, "ttl"), "done");
        let imp = crate::import::DomainImports { jobs: 1, first_pass_done: true, last_sync_at: Some(100) };
        let switched = cutover_steps(&report("live", true, false, Some(300)), &imp, Some(200));
        assert_eq!(st(&switched, "mx"), "done");
        assert_eq!(st(&switched, "catchup"), "todo", "the last sync is older than the switch");
        let done = cutover_steps(&report("live", true, false, Some(300)), &crate::import::DomainImports { last_sync_at: Some(300), ..imp }, Some(200));
        assert_eq!(st(&done, "catchup"), "done");
        assert_eq!(st(&done, "verify"), "done");
        assert_eq!(done["current"], Value::Null);
    }
}

#[cfg(test)]
mod suffix_tests {
    use super::*;

    #[test]
    fn real_and_test_suffixes_pass_typos_fail() {
        assert!(valid_domain("kyndro.app"));
        assert!(valid_domain("acme.co.uk"));
        assert!(valid_domain("signup-123.test"));
        assert!(!valid_domain("kyndro.appp"));
        assert!(!valid_domain("acme.comm"));
    }

    #[test]
    fn suggests_the_likely_domain() {
        assert_eq!(suggest_domain("kyndro.appp").as_deref(), Some("kyndro.app"));
        assert_eq!(suggest_domain("acme.comm").as_deref(), Some("acme.com"));
        assert_eq!(suggest_domain("acme.cmo").as_deref(), Some("acme.com"));
        assert_eq!(suggest_domain("acme.zzzzqq"), None);
    }
}
