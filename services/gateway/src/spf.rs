//! SPF helpers for the domain wizard: merge Compact's mechanism into an
//! existing record (a domain may have only one), and count the DNS lookups a
//! record costs (receivers stop at 10 and treat the record as an error).

use std::collections::HashSet;

use crate::deliverability::{Answer, DnsSource};

pub const MAX_LOOKUPS: usize = 10;

/// The SPF records among a name's TXT values.
pub fn spf_records(txt: &[String]) -> Vec<&String> {
    txt.iter().filter(|t| is_spf(t)).collect()
}

pub fn is_spf(t: &str) -> bool {
    let t = t.trim_start().to_ascii_lowercase();
    t == "v=spf1" || t.starts_with("v=spf1 ")
}

/// Like `is_spf`, for a value a provider returned with its quotes.
pub fn is_spf_quoted(t: &str) -> bool {
    is_spf(t.trim().trim_matches('"'))
}

/// A record that already contains `mechanism` (compared case-insensitively).
pub fn has_mechanism(record: &str, mechanism: &str) -> bool {
    record.split_whitespace().skip(1).any(|t| t.trim_start_matches('+').eq_ignore_ascii_case(mechanism))
}

/// Add `mechanism` to `existing` before its closing `all` (or `redirect=`),
/// keeping everything else. With no existing record, a fresh one that ends
/// in `~all` (soft fail, the safe start; Admin > Deliverability nudges to `-all`).
pub fn merge(existing: Option<&str>, mechanism: &str) -> String {
    let Some(existing) = existing.filter(|e| is_spf(e)) else {
        return format!("v=spf1 {mechanism} ~all");
    };
    if has_mechanism(existing, mechanism) {
        return existing.split_whitespace().collect::<Vec<_>>().join(" ");
    }
    let mut parts: Vec<&str> = existing.split_whitespace().collect();
    let at = parts
        .iter()
        .position(|t| {
            let l = t.to_ascii_lowercase();
            l == "all" || l.ends_with("all") && matches!(l.as_bytes().first(), Some(b'+' | b'-' | b'~' | b'?')) && l.len() == 4 || l.starts_with("redirect=")
        })
        .unwrap_or(parts.len());
    parts.insert(at, mechanism);
    parts.join(" ")
}

fn modifier_target<'a>(tok: &'a str, key: &str) -> Option<&'a str> {
    let l = tok.to_ascii_lowercase();
    if l.starts_with(&format!("{key}=")) || l.starts_with(&format!("+{key}:")) || l.starts_with(&format!("{key}:")) {
        tok.split_once(['=', ':']).map(|(_, t)| t)
    } else {
        None
    }
}

/// The result of walking a record's `include:`/`redirect=` tree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lookups {
    pub count: usize,
    /// A nested record could not be read (DNS failure or missing record).
    pub incomplete: bool,
}

/// Count the DNS-querying terms (`include`, `a`, `mx`, `ptr`, `exists`,
/// `redirect`) in `record` and in every record it includes, as RFC 7208 §4.6.4
/// does. Stops early past the limit, and never revisits a domain.
pub async fn count_lookups(src: &dyn DnsSource, record: &str) -> Lookups {
    let mut count = 0usize;
    let mut incomplete = false;
    let mut seen: HashSet<String> = HashSet::new();
    let mut queue: Vec<String> = vec![record.to_string()];
    while let Some(rec) = queue.pop() {
        for tok in rec.split_whitespace().skip(1) {
            let bare = tok.trim_start_matches(['+', '-', '~', '?']);
            let l = bare.to_ascii_lowercase();
            let is_term = l == "a" || l == "mx" || l == "ptr" || l.starts_with("a:") || l.starts_with("a/") || l.starts_with("mx:") || l.starts_with("mx/") || l.starts_with("ptr:") || l.starts_with("exists:");
            if is_term {
                count += 1;
            }
            let inc = modifier_target(bare, "include").or_else(|| modifier_target(bare, "redirect"));
            if let Some(target) = inc {
                count += 1;
                let target = target.trim_end_matches('.').to_ascii_lowercase();
                if count > MAX_LOOKUPS + 5 {
                    return Lookups { count, incomplete };
                }
                if seen.insert(target.clone()) {
                    match src.txt(&target).await {
                        Answer::Found(v) => match v.into_iter().find(|t| is_spf(t)) {
                            Some(r) => queue.push(r),
                            None => incomplete = true,
                        },
                        _ => incomplete = true,
                    }
                }
            }
        }
    }
    Lookups { count, incomplete }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::deliverability::BoxFut;
    use std::{collections::HashMap, net::IpAddr};

    #[test]
    fn merges_before_the_closing_all() {
        assert_eq!(merge(None, "mx"), "v=spf1 mx ~all");
        assert_eq!(merge(Some("v=spf1 include:_spf.google.com ~all"), "mx"), "v=spf1 include:_spf.google.com mx ~all");
        assert_eq!(merge(Some("v=spf1 include:a.test -all"), "mx"), "v=spf1 include:a.test mx -all");
        assert_eq!(merge(Some("v=spf1 ip4:1.2.3.4"), "mx"), "v=spf1 ip4:1.2.3.4 mx");
        assert_eq!(merge(Some("v=spf1 redirect=_spf.big.test"), "mx"), "v=spf1 mx redirect=_spf.big.test");
        assert_eq!(merge(Some("v=spf1   mx   -all"), "mx"), "v=spf1 mx -all", "already there: unchanged");
        assert_eq!(merge(Some("not spf"), "mx"), "v=spf1 mx ~all");
    }

    #[test]
    fn finds_spf_among_other_txt() {
        let v = vec!["google-site-verification=abc".to_string(), "v=spf1 mx -all".to_string(), "V=SPF1 -all".to_string()];
        assert_eq!(spf_records(&v).len(), 2);
        assert!(!is_spf("v=spf10 x"));
    }

    struct Txt(HashMap<&'static str, &'static str>);
    impl DnsSource for Txt {
        fn txt<'a>(&'a self, name: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
            Box::pin(async move { self.0.get(name).map_or(Answer::Empty, |v| Answer::Found(vec![v.to_string()])) })
        }
        fn mx<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
            Box::pin(async { Answer::Failed })
        }
        fn ips<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<IpAddr>>> {
            Box::pin(async { Answer::Failed })
        }
        fn ptr<'a>(&'a self, _: IpAddr) -> BoxFut<'a, Answer<Vec<String>>> {
            Box::pin(async { Answer::Failed })
        }
    }

    #[tokio::test]
    async fn counts_nested_lookups() {
        let dns = Txt(HashMap::from([
            ("_spf.big.test", "v=spf1 include:a.big.test include:b.big.test mx -all"),
            ("a.big.test", "v=spf1 a ip4:1.1.1.1 -all"),
            ("b.big.test", "v=spf1 a mx exists:%{i}.x.test -all"),
        ]));
        // include (1) + a.big (1) + b.big (1) + a (1) + mx (1) + a (1) + mx (1) + exists (1) + own mx (1)... see below
        let l = count_lookups(&dns, "v=spf1 include:_spf.big.test mx ~all").await;
        assert_eq!(l, Lookups { count: 9, incomplete: false });
        let l = count_lookups(&dns, "v=spf1 ip4:1.2.3.4 -all").await;
        assert_eq!(l.count, 0);
        let l = count_lookups(&dns, "v=spf1 include:missing.test -all").await;
        assert_eq!(l, Lookups { count: 1, incomplete: true });
    }

    #[tokio::test]
    async fn a_chain_over_ten_is_counted_past_the_limit() {
        let dns = Txt(HashMap::new());
        let rec = format!("v=spf1 {} -all", (0..12).map(|i| format!("include:n{i}.test")).collect::<Vec<_>>().join(" "));
        let l = count_lookups(&dns, &rec).await;
        assert!(l.count > MAX_LOOKUPS);
    }
}
