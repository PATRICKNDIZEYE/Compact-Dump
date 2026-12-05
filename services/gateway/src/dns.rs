//! DNS records for the domain setup wizard.
//!
//! The expected records come from Stalwart's `dnsZoneFile` (see
//! `stalwart::Stalwart::domain_zone`), which already contains the domain's
//! MX, SPF, DMARC and DKIM public keys. Each one is then checked against live
//! DNS with a 3-second budget; anything that is not a clear answer is
//! `unknown`.

use std::time::Duration;

use hickory_resolver::{
    config::{ResolverConfig, ResolverOpts, CLOUDFLARE},
    net::runtime::TokioRuntimeProvider,
    proto::rr::RData,
    TokioResolver,
};
use serde::Serialize;

pub const LOOKUP_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Ok,
    Missing,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DnsRecord {
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub value: String,
    pub purpose: String,
    pub status: Status,
}

/// Pick MX, SPF, DMARC and DKIM records for `domain` out of a zone file.
pub fn wanted_records(zone: &str, domain: &str) -> Vec<DnsRecord> {
    let domain = domain.trim_end_matches('.').to_ascii_lowercase();
    let dmarc = format!("_dmarc.{domain}");
    let mut out = Vec::new();
    for (name, kind, value) in parse_zone(zone) {
        let purpose = match kind.as_str() {
            "MX" if name == domain => "Receive mail: route incoming mail to Compact".to_string(),
            "TXT" if name == domain && value.starts_with("v=spf1") => {
                "SPF: authorise Compact to send mail for this domain".to_string()
            }
            "TXT" if name == dmarc && value.starts_with("v=DMARC1") => {
                "DMARC: tell receivers what to do with mail that fails checks".to_string()
            }
            "TXT" if name.ends_with(&format!("._domainkey.{domain}")) && value.starts_with("v=DKIM1") => {
                let algo = value
                    .split(';')
                    .filter_map(|p| p.trim().strip_prefix("k="))
                    .next()
                    .unwrap_or("rsa")
                    .to_string();
                format!("DKIM: public key for signing outgoing mail ({algo})")
            }
            _ => continue,
        };
        out.push(DnsRecord { kind, name, value, purpose, status: Status::Unknown });
    }
    out
}

/// Minimal zone-file reader: `(owner, TYPE, rdata)` per record, owner
/// lower-cased without the trailing dot, TXT strings concatenated and
/// parenthesised continuations joined.
pub fn parse_zone(zone: &str) -> Vec<(String, String, String)> {
    let mut logical = Vec::new();
    let mut buf = String::new();
    let mut depth = 0i32;
    for line in zone.lines() {
        let line = strip_comment(line);
        depth += line.matches('(').count() as i32 - line.matches(')').count() as i32;
        buf.push(' ');
        buf.push_str(line);
        if depth <= 0 {
            if !buf.trim().is_empty() {
                logical.push(buf.replace(['(', ')'], " "));
            }
            buf.clear();
            depth = 0;
        }
    }
    logical.iter().filter_map(|l| parse_record(l)).collect()
}

fn strip_comment(line: &str) -> &str {
    let mut in_quote = false;
    for (i, c) in line.char_indices() {
        match c {
            '"' => in_quote = !in_quote,
            ';' if !in_quote => return &line[..i],
            _ => {}
        }
    }
    line
}

fn parse_record(line: &str) -> Option<(String, String, String)> {
    fn next_token(s: &str) -> (&str, &str) {
        let s = s.trim_start();
        s.find(char::is_whitespace).map_or((s, ""), |i| (&s[..i], &s[i..]))
    }
    let (owner, mut rest) = next_token(line);
    if owner.is_empty() {
        return None;
    }
    // Skip the optional TTL and class, in either order.
    let kind = loop {
        let (tok, r) = next_token(rest);
        if tok.is_empty() {
            return None;
        }
        rest = r;
        if !(tok.chars().all(|c| c.is_ascii_digit()) || tok.eq_ignore_ascii_case("IN")) {
            break tok.to_ascii_uppercase();
        }
    };
    let value = if kind == "TXT" { join_txt(rest) } else { rest.split_whitespace().collect::<Vec<_>>().join(" ") };
    let owner = owner.trim_end_matches('.').to_ascii_lowercase();
    let value = value.trim_end_matches('.').to_string();
    Some((owner, kind, value))
}

fn join_txt(s: &str) -> String {
    let mut out = String::new();
    let mut in_quote = false;
    let mut escaped = false;
    for c in s.chars() {
        match (in_quote, escaped, c) {
            (true, false, '\\') => escaped = true,
            (true, false, '"') => in_quote = false,
            (true, _, c) => {
                out.push(c);
                escaped = false;
            }
            (false, _, '"') => in_quote = true,
            _ => {}
        }
    }
    out
}

/// Whitespace-insensitive comparison for TXT values.
fn norm(s: &str) -> String {
    s.chars().filter(|c| !c.is_whitespace()).collect::<String>().trim_end_matches(';').to_string()
}

pub(crate) fn resolver() -> Option<TokioResolver> {
    let builder = TokioResolver::builder_tokio().unwrap_or_else(|_| {
        TokioResolver::builder_with_config(ResolverConfig::udp_and_tcp(&CLOUDFLARE), TokioRuntimeProvider::default())
    });
    let mut opts = ResolverOpts::default();
    opts.timeout = LOOKUP_TIMEOUT;
    opts.attempts = 1;
    builder.with_options(opts).build().ok()
}

/// Fill in `status` for every record, looking them up concurrently.
pub async fn check_all(records: &mut [DnsRecord]) {
    let Some(r) = resolver() else { return };
    let checks = records.iter().map(|rec| check_one(&r, rec));
    let statuses = futures_util::future::join_all(checks).await;
    for (rec, s) in records.iter_mut().zip(statuses) {
        rec.status = s;
    }
}

async fn check_one(r: &TokioResolver, rec: &DnsRecord) -> Status {
    let fqdn = format!("{}.", rec.name);
    let lookup = match rec.kind.as_str() {
        "MX" => tokio::time::timeout(LOOKUP_TIMEOUT, r.mx_lookup(fqdn)).await,
        "TXT" => tokio::time::timeout(LOOKUP_TIMEOUT, r.txt_lookup(fqdn)).await,
        _ => return Status::Unknown,
    };
    let lookup = match lookup {
        Err(_) => return Status::Unknown,
        Ok(Err(e)) if e.is_nx_domain() || e.is_no_records_found() => return Status::Missing,
        Ok(Err(_)) => return Status::Unknown,
        Ok(Ok(l)) => l,
    };
    let found = lookup.answers().iter().any(|a| match &a.data {
        RData::MX(mx) => {
            let want = rec.value.rsplit(' ').next().unwrap_or_default().to_ascii_lowercase();
            mx.exchange.to_ascii().trim_end_matches('.').eq_ignore_ascii_case(&want)
        }
        RData::TXT(txt) => {
            let got: String = txt.txt_data.iter().map(|b| String::from_utf8_lossy(b)).collect();
            norm(&got) == norm(&rec.value)
        }
        _ => false,
    });
    if found {
        Status::Ok
    } else {
        Status::Missing
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ZONE: &str = r#"v1-ed25519-20261128._domainkey.fllare.test. IN TXT "v=DKIM1; k=ed25519; h=sha256; p=M8/3CPmY="
v1-rsa-20261128._domainkey.fllare.test. IN TXT (
    "v=DKIM1; k=rsa; h=sha256; p=MIIBIjAN"
    "JE7dvy5/T/wv"
)
fllare.test. IN TXT "v=spf1 mx -all"
fllare.test. IN MX 10 mail.runcompact.com.
_dmarc.fllare.test. IN TXT "v=DMARC1; p=reject; rua=mailto:postmaster@fllare.test"
_imaps._tcp.fllare.test. IN SRV 0 1 993 mail.runcompact.com.
_smtp._tls.fllare.test. IN TXT "v=TLSRPTv1; rua=mailto:postmaster@fllare.test"
autoconfig.fllare.test. IN CNAME mail.runcompact.com.
"#;

    #[test]
    fn picks_mx_spf_dmarc_dkim() {
        let recs = wanted_records(ZONE, "fllare.test");
        let summary: Vec<(&str, &str)> = recs.iter().map(|r| (r.kind.as_str(), r.name.as_str())).collect();
        assert_eq!(
            summary,
            vec![
                ("TXT", "v1-ed25519-20261128._domainkey.fllare.test"),
                ("TXT", "v1-rsa-20261128._domainkey.fllare.test"),
                ("TXT", "fllare.test"),
                ("MX", "fllare.test"),
                ("TXT", "_dmarc.fllare.test"),
            ]
        );
        assert_eq!(recs[1].value, "v=DKIM1; k=rsa; h=sha256; p=MIIBIjANJE7dvy5/T/wv");
        assert!(recs[1].purpose.contains("rsa"));
        assert_eq!(recs[3].value, "10 mail.runcompact.com");
        assert_eq!(recs[2].value, "v=spf1 mx -all");
        assert!(recs.iter().all(|r| r.status == Status::Unknown));
    }

    #[test]
    fn handles_ttl_and_comments() {
        let z = "x.test. 3600 IN TXT \"a;b\" ; trailing comment\n; whole line\nx.test. IN 300 MX 5 mx.x.test.";
        let recs = parse_zone(z);
        assert_eq!(recs[0], ("x.test".into(), "TXT".into(), "a;b".into()));
        assert_eq!(recs[1], ("x.test".into(), "MX".into(), "5 mx.x.test".into()));
    }

    #[test]
    fn status_serialises_lowercase() {
        assert_eq!(serde_json::to_string(&Status::Missing).unwrap(), "\"missing\"");
    }
}
