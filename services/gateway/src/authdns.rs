//! Questions asked to a domain's *authoritative* nameservers.
//!
//! A cached resolver can keep answering with the old records for the length of
//! the previous TTL. The setup wizard asks the nameservers the domain is
//! delegated to instead, so a record you just added shows up at once and a
//! record you removed is really gone. A value counts only when every
//! nameserver that answered has it, so a half-synced zone reads as missing
//! rather than as done.

use std::{net::IpAddr, sync::Arc, time::Duration};

use hickory_resolver::{
    config::{ConnectionConfig, NameServerConfig, ResolverConfig, ResolverOpts},
    net::runtime::TokioRuntimeProvider,
    proto::rr::{RData, RecordType},
    TokioResolver,
};

use crate::deliverability::{Answer, BoxFut};

const TIMEOUT: Duration = Duration::from_secs(3);
const MAX_SERVERS: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RType {
    Txt,
    Mx,
    Cname,
    Srv,
    A,
}

/// One record: its value in a normal text form and its TTL as the server sent it.
///
/// Text forms: TXT is the joined strings, MX `"10 host"`, CNAME the target,
/// SRV `"priority weight port target"`, A the address. Hosts are lower case with no trailing dot.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rr {
    pub value: String,
    pub ttl: u32,
}

/// Where a domain is delegated: the zone apex and its nameserver hosts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Delegation {
    pub zone: String,
    pub hosts: Vec<String>,
    /// The nameservers' addresses (at most four), resolved once per check.
    pub ips: Vec<IpAddr>,
}

pub trait AuthDns: Send + Sync {
    /// The nameservers `domain` (or the closest parent zone) is delegated to.
    /// `Empty` when no zone exists (an unregistered or misspelled name).
    fn delegation<'a>(&'a self, domain: &'a str) -> BoxFut<'a, Answer<Delegation>>;
    /// Ask the delegation's nameservers directly.
    fn query<'a>(&'a self, d: &'a Delegation, name: &'a str, t: RType) -> BoxFut<'a, Answer<Vec<Rr>>>;
}

pub struct SystemAuthDns;

pub fn system() -> Arc<dyn AuthDns> {
    Arc::new(SystemAuthDns)
}

/* ---------------- development override ---------------- */

/// A JSON file that scripts what a domain's authoritative nameservers say, so the whole setup flow can be
/// exercised for reserved `.test` domains that cannot exist in real DNS. Development only: never read when
/// `FLLARE_ENV=production`. Default path `dev/dns.json` (or `FLLARE_DEV_DNS_FILE`); absent file means "use real DNS".
///
/// ```json
/// {"cloudflareApi": "http://127.0.0.1:4555",
///  "domains": {"acme.test": {"ns": ["a.ns.cloudflare.com"], "ttl": 300,
///                            "records": {"acme.test|MX": ["10 mail.runcompact.com"], "_dmarc.acme.test|TXT": ["v=DMARC1; p=none"]}}}}
/// ```
#[derive(serde::Deserialize, Default)]
struct DevFile {
    #[serde(default)]
    domains: std::collections::HashMap<String, DevZone>,
    #[serde(default, rename = "cloudflareApi")]
    cloudflare_api: Option<String>,
}

#[derive(serde::Deserialize)]
struct DevZone {
    ns: Vec<String>,
    #[serde(default = "dev_ttl")]
    ttl: u32,
    #[serde(default)]
    records: std::collections::HashMap<String, Vec<String>>,
}

fn dev_ttl() -> u32 {
    300
}

fn dev_path() -> std::path::PathBuf {
    std::env::var("FLLARE_DEV_DNS_FILE")
        .ok()
        .filter(|v| !v.is_empty())
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../dev/dns.json"))
}

fn read_dev(path: &std::path::Path) -> Option<DevFile> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

/// The Cloudflare API base the dev file asks for (development only).
pub fn dev_cloudflare_api(production: bool) -> Option<String> {
    if production {
        return None;
    }
    read_dev(&dev_path()).and_then(|f| f.cloudflare_api).filter(|u| !u.is_empty())
}

pub struct DevAuthDns {
    path: std::path::PathBuf,
}

/// The source the gateway uses: real nameservers, with the development file layered on top outside production.
pub fn for_config(production: bool) -> Arc<dyn AuthDns> {
    if production {
        system()
    } else {
        Arc::new(DevAuthDns { path: dev_path() })
    }
}

impl DevAuthDns {
    pub fn at(path: std::path::PathBuf) -> Self {
        Self { path }
    }
}

impl AuthDns for DevAuthDns {
    fn delegation<'a>(&'a self, domain: &'a str) -> BoxFut<'a, Answer<Delegation>> {
        Box::pin(async move {
            if let Some(f) = read_dev(&self.path) {
                let mut name = domain.trim_end_matches('.').to_ascii_lowercase();
                loop {
                    if let Some(z) = f.domains.get(&name) {
                        return Answer::Found(Delegation { zone: name, hosts: z.ns.clone(), ips: vec![] });
                    }
                    match name.split_once('.') {
                        Some((_, rest)) if rest.contains('.') => name = rest.to_string(),
                        _ => break,
                    }
                }
            }
            SystemAuthDns.delegation(domain).await
        })
    }

    fn query<'a>(&'a self, d: &'a Delegation, name: &'a str, t: RType) -> BoxFut<'a, Answer<Vec<Rr>>> {
        Box::pin(async move {
            if d.ips.is_empty() {
                if let Some(z) = read_dev(&self.path).and_then(|mut f| f.domains.remove(&d.zone)) {
                    let key = format!("{}|{}", name.trim_end_matches('.').to_ascii_lowercase(), match t { RType::Txt => "TXT", RType::Mx => "MX", RType::Cname => "CNAME", RType::Srv => "SRV", RType::A => "A" });
                    return match z.records.get(&key) {
                        Some(v) if !v.is_empty() => Answer::Found(v.iter().map(|value| Rr { value: value.clone(), ttl: z.ttl }).collect()),
                        _ => Answer::Empty,
                    };
                }
            }
            SystemAuthDns.query(d, name, t).await
        })
    }
}

fn host(n: &impl ToString) -> String {
    n.to_string().trim_end_matches('.').to_ascii_lowercase()
}

fn opts(authoritative: bool) -> ResolverOpts {
    let mut o = ResolverOpts::default();
    o.timeout = TIMEOUT;
    o.attempts = 1;
    o.cache_size = 0;
    o.use_hosts_file = hickory_resolver::config::ResolveHosts::Never;
    if authoritative {
        o.recursion_desired = false;
    }
    o
}

fn build(servers: Vec<NameServerConfig>, authoritative: bool) -> Option<TokioResolver> {
    TokioResolver::builder_with_config(ResolverConfig::from_name_servers(servers), TokioRuntimeProvider::default())
        .with_options(opts(authoritative))
        .build()
        .ok()
}

fn to_rr(r: &hickory_resolver::proto::rr::Record) -> Option<Rr> {
    let value = match &r.data {
        RData::TXT(t) => t.txt_data.iter().map(|b| String::from_utf8_lossy(b)).collect::<String>(),
        RData::MX(m) => format!("{} {}", m.preference, host(&m.exchange)),
        RData::CNAME(c) => host(&c.0),
        RData::SRV(s) => format!("{} {} {} {}", s.priority, s.weight, s.port, host(&s.target)),
        RData::A(a) => a.0.to_string(),
        _ => return None,
    };
    Some(Rr { value, ttl: r.ttl })
}

fn rtype(t: RType) -> RecordType {
    match t {
        RType::Txt => RecordType::TXT,
        RType::Mx => RecordType::MX,
        RType::Cname => RecordType::CNAME,
        RType::Srv => RecordType::SRV,
        RType::A => RecordType::A,
    }
}

async fn server_ips(hosts: &[String]) -> Vec<IpAddr> {
    let Some(r) = crate::dns::resolver() else { return Vec::new() };
    let mut out = Vec::new();
    for h in hosts.iter().take(MAX_SERVERS) {
        if let Ok(Ok(l)) = tokio::time::timeout(TIMEOUT, r.lookup_ip(format!("{h}."))).await {
            if let Some(ip) = l.iter().find(|i| i.is_ipv4()).or_else(|| l.iter().next()) {
                if !out.contains(&ip) {
                    out.push(ip);
                }
            }
        }
    }
    out
}

/// Names that RFC 2606 and RFC 6761 reserve: they never exist in public DNS, so there is nothing to ask.
pub fn is_reserved(domain: &str) -> bool {
    let d = domain.trim_end_matches('.').to_ascii_lowercase();
    ["test", "example", "invalid", "localhost"].iter().any(|t| d == *t || d.ends_with(&format!(".{t}")))
        || ["example.com", "example.net", "example.org"].iter().any(|t| d == *t || d.ends_with(&format!(".{t}")))
}

impl AuthDns for SystemAuthDns {
    fn delegation<'a>(&'a self, domain: &'a str) -> BoxFut<'a, Answer<Delegation>> {
        Box::pin(async move {
            if is_reserved(domain) {
                return Answer::Empty;
            }
            let Some(r) = crate::dns::resolver() else { return Answer::Failed };
            let mut name = domain.trim_end_matches('.').to_ascii_lowercase();
            let mut failed = false;
            while name.contains('.') {
                match tokio::time::timeout(TIMEOUT, r.lookup(format!("{name}."), RecordType::NS)).await {
                    Ok(Ok(l)) => {
                        let mut hosts: Vec<String> = l
                            .answers()
                            .iter()
                            .filter_map(|a| match &a.data {
                                RData::NS(ns) => Some(host(&ns.0)),
                                _ => None,
                            })
                            .collect();
                        hosts.sort();
                        hosts.dedup();
                        if !hosts.is_empty() {
                            let ips = server_ips(&hosts).await;
                            return Answer::Found(Delegation { zone: name, hosts, ips });
                        }
                    }
                    Ok(Err(e)) if e.is_nx_domain() || e.is_no_records_found() => {}
                    _ => failed = true,
                }
                match name.split_once('.') {
                    Some((_, rest)) => name = rest.to_string(),
                    None => break,
                }
            }
            if failed { Answer::Failed } else { Answer::Empty }
        })
    }

    fn query<'a>(&'a self, d: &'a Delegation, name: &'a str, t: RType) -> BoxFut<'a, Answer<Vec<Rr>>> {
        Box::pin(async move {
            let ips = &d.ips;
            if ips.is_empty() {
                return Answer::Failed;
            }
            let fqdn = format!("{}.", name.trim_end_matches('.'));
            let asks = ips.iter().filter_map(|ip| {
                let mut cfg = NameServerConfig::udp_and_tcp(*ip);
                cfg.connections.retain(|c: &ConnectionConfig| c.port == 53);
                build(vec![cfg], true).map(|r| (r, fqdn.clone()))
            });
            let results = futures_util::future::join_all(asks.map(|(r, f)| async move {
                tokio::time::timeout(TIMEOUT, r.lookup(f, rtype(t))).await
            }))
            .await;
            let mut answered: Vec<Vec<Rr>> = Vec::new();
            for res in results {
                match res {
                    Ok(Ok(l)) => answered.push(l.answers().iter().filter_map(to_rr).collect()),
                    Ok(Err(e)) if e.is_nx_domain() || e.is_no_records_found() => answered.push(Vec::new()),
                    _ => {}
                }
            }
            intersect(answered)
        })
    }
}

/// Values every answering server agrees on (TTL: the lowest seen).
pub fn intersect(answered: Vec<Vec<Rr>>) -> Answer<Vec<Rr>> {
    let Some(first) = answered.first() else { return Answer::Failed };
    let common: Vec<Rr> = first
        .iter()
        .filter(|rr| answered.iter().all(|a| a.iter().any(|o| o.value == rr.value)))
        .map(|rr| Rr {
            value: rr.value.clone(),
            ttl: answered.iter().filter_map(|a| a.iter().find(|o| o.value == rr.value)).map(|o| o.ttl).min().unwrap_or(rr.ttl),
        })
        .collect();
    if common.is_empty() { Answer::Empty } else { Answer::Found(common) }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Needs the internet: `cargo test -p fllare-gateway live_ -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore]
    async fn live_authoritative_lookup_of_a_real_domain() {
        let d = SystemAuthDns.delegation("cloudflare.com").await;
        let Answer::Found(del) = d else { panic!("no delegation: {d:?}") };
        println!("zone {} hosts {:?} ips {:?}", del.zone, del.hosts, del.ips);
        assert!(!del.ips.is_empty());
        let mx = SystemAuthDns.query(&del, "cloudflare.com", RType::Mx).await;
        println!("MX {mx:?}");
        let txt = SystemAuthDns.query(&del, "cloudflare.com", RType::Txt).await;
        println!("TXT {txt:?}");
        assert!(matches!(txt, Answer::Found(_)));
        let none = SystemAuthDns.query(&del, "no-such-label.cloudflare.com", RType::Txt).await;
        assert!(matches!(none, Answer::Empty), "{none:?}");
        assert!(matches!(SystemAuthDns.delegation("example-fllare-test.test").await, Answer::Empty));
    }

    fn rr(v: &str, ttl: u32) -> Rr {
        Rr { value: v.into(), ttl }
    }

    #[tokio::test]
    async fn the_dev_file_scripts_a_zone_and_falls_back_to_real_dns_otherwise() {
        let p = std::env::temp_dir().join(format!("fllare-devdns-{}.json", std::process::id()));
        std::fs::write(&p, r#"{"domains": {"acme.test": {"ns": ["a.ns.cloudflare.com"], "ttl": 60, "records": {"acme.test|MX": ["10 mail.x.test"], "x.acme.test|TXT": ["hello"]}}}}"#).unwrap();
        let dns = DevAuthDns::at(p.clone());
        let Answer::Found(d) = dns.delegation("sub.acme.test").await else { panic!("no delegation") };
        assert_eq!((d.zone.as_str(), d.hosts.as_slice()), ("acme.test", &["a.ns.cloudflare.com".to_string()][..]));
        assert_eq!(dns.query(&d, "acme.test", RType::Mx).await, Answer::Found(vec![rr("10 mail.x.test", 60)]));
        assert_eq!(dns.query(&d, "x.acme.test", RType::Txt).await, Answer::Found(vec![rr("hello", 60)]));
        assert_eq!(dns.query(&d, "acme.test", RType::Txt).await, Answer::Empty);
        // A missing file means real DNS, and a reserved name has none.
        std::fs::remove_file(&p).unwrap();
        assert_eq!(dns.delegation("acme.test").await, Answer::Empty);
    }

    #[test]
    fn reserved_names_are_recognised() {
        for d in ["x.test", "example-fllare-test.test", "a.b.invalid", "example.com", "www.example.org", "localhost"] {
            assert!(is_reserved(d), "{d}");
        }
        for d in ["acme.com", "notexample.com", "testing.io", "contest.dev"] {
            assert!(!is_reserved(d), "{d}");
        }
    }

    #[test]
    fn only_values_every_server_has_count() {
        let a = vec![rr("x", 300), rr("y", 300)];
        let b = vec![rr("x", 60)];
        assert_eq!(intersect(vec![a.clone(), b]), Answer::Found(vec![rr("x", 60)]));
        assert_eq!(intersect(vec![a.clone(), vec![]]), Answer::Empty);
        assert_eq!(intersect(vec![]), Answer::Failed);
        assert_eq!(intersect(vec![a.clone()]), Answer::Found(a));
    }
}
