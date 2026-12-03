//! A small Cloudflare DNS client for the "paste a token" one-click setup.
//!
//! Why the gateway writes the records itself instead of handing the token to
//! Stalwart's built-in Cloudflare provider (`x:DnsServer`, which exists in
//! 1.2.1): Stalwart would keep the token in its own store, publish on its own
//! schedule and give us no per-record result. Here the token lives in memory
//! for one request, every record gets a visible result, existing records are
//! merged rather than clobbered (SPF) or kept (DMARC), and the whole client
//! runs against a mock server in tests. The token is never stored or logged.
//!
//! Needed token permissions: Zone > DNS > Edit on the one zone. Zone > Zone >
//! Read helps (it makes zone lookup reliable) but is not required when the
//! token is limited to a single zone.

use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};

pub const DEFAULT_API: &str = "https://api.cloudflare.com/client/v4";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CfError {
    /// 401, or Cloudflare said the token is not valid.
    BadToken,
    /// 403: the token is valid but may not do this.
    Forbidden(String),
    /// The domain is not a zone this token can see.
    NoZone,
    /// Anything else (network, 5xx, unexpected body).
    Other(String),
}

impl CfError {
    pub fn message(&self) -> String {
        match self {
            CfError::BadToken => "Cloudflare did not accept this token. Create it again with Zone > DNS > Edit and paste the whole token.".into(),
            CfError::Forbidden(w) => format!("This token is not allowed to {w}. It needs Zone > DNS > Edit on this domain's zone."),
            CfError::NoZone => "This token cannot see a Cloudflare zone for the domain. Check the domain is on this Cloudflare account and the token is scoped to it.".into(),
            CfError::Other(m) => format!("Cloudflare said: {m}"),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Zone {
    pub id: String,
    pub name: String,
}

/// A record to publish. `content` is the text value; MX uses `priority`, SRV
/// carries its fields in `srv`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Want {
    pub kind: &'static str,
    /// Fully qualified name.
    pub name: String,
    pub content: String,
    pub priority: Option<u16>,
    /// `(weight, port, target)` for SRV; `priority` holds the priority.
    pub srv: Option<(u16, u16, String)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Outcome {
    Created,
    Updated,
    Unchanged,
    /// Left alone on purpose (for example an existing DMARC policy).
    Kept,
    Failed,
}

#[derive(Debug, Clone, Serialize)]
pub struct Written {
    #[serde(rename = "type")]
    pub kind: String,
    pub name: String,
    pub outcome: Outcome,
    pub detail: String,
}

#[derive(Clone)]
pub struct Cloudflare {
    http: reqwest::Client,
    base: String,
    token: String,
}

impl std::fmt::Debug for Cloudflare {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Cloudflare").field("base", &self.base).field("token", &"<redacted>").finish()
    }
}

fn norm(s: &str) -> String {
    s.trim().trim_matches('"').split_whitespace().collect::<Vec<_>>().join(" ").trim_end_matches('.').to_ascii_lowercase()
}

/// The api base from `FLLARE_CLOUDFLARE_API` (tests and proxies), else Cloudflare's.
pub fn api_base() -> String {
    std::env::var("FLLARE_CLOUDFLARE_API").ok().filter(|v| !v.is_empty()).unwrap_or_else(|| DEFAULT_API.to_string())
}

impl Cloudflare {
    pub fn new(http: reqwest::Client, base: &str, token: &str) -> Self {
        Self { http, base: base.trim_end_matches('/').to_string(), token: token.trim().to_string() }
    }

    async fn send(&self, method: reqwest::Method, path: &str, body: Option<Value>) -> Result<Value, CfError> {
        let mut req = self.http.request(method, format!("{}{path}", self.base)).bearer_auth(&self.token).timeout(Duration::from_secs(20));
        if let Some(b) = body {
            req = req.json(&b);
        }
        let resp = req.send().await.map_err(|e| CfError::Other(format!("cannot reach Cloudflare ({})", e.without_url())))?;
        let status = resp.status();
        let v: Value = resp.json().await.unwrap_or(Value::Null);
        if status.is_success() && v.get("success").and_then(Value::as_bool) != Some(false) {
            return Ok(v);
        }
        let msg = v.pointer("/errors/0/message").and_then(Value::as_str).unwrap_or("request failed").to_string();
        Err(match status.as_u16() {
            401 => CfError::BadToken,
            403 => CfError::Forbidden("do that".into()),
            _ => CfError::Other(format!("{msg} (HTTP {})", status.as_u16())),
        })
    }

    /// Is this token alive? User tokens answer `/user/tokens/verify`; account
    /// tokens do not, so only a 401 counts as a bad token here.
    pub async fn verify(&self) -> Result<(), CfError> {
        match self.send(reqwest::Method::GET, "/user/tokens/verify", None).await {
            Err(CfError::BadToken) => Err(CfError::BadToken),
            Ok(v) if v.pointer("/result/status").and_then(Value::as_str).is_some_and(|s| s != "active") => Err(CfError::BadToken),
            _ => Ok(()),
        }
    }

    /// The zone that serves `domain`: the domain itself or its closest parent
    /// the token can see.
    pub async fn find_zone(&self, domain: &str) -> Result<Zone, CfError> {
        let mut name = domain.trim_end_matches('.').to_ascii_lowercase();
        while name.contains('.') {
            let v = self.send(reqwest::Method::GET, &format!("/zones?name={name}&per_page=5"), None).await?;
            if let Some(z) = v.get("result").and_then(Value::as_array).and_then(|a| a.iter().find(|z| z["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case(&name)))) {
                if let (Some(id), Some(n)) = (z["id"].as_str(), z["name"].as_str()) {
                    return Ok(Zone { id: id.to_string(), name: n.to_ascii_lowercase() });
                }
            }
            match name.split_once('.') {
                Some((_, rest)) => name = rest.to_string(),
                None => break,
            }
        }
        Err(CfError::NoZone)
    }

    async fn existing(&self, zone: &Zone, name: &str, kind: &str) -> Result<Vec<Value>, CfError> {
        let v = self
            .send(reqwest::Method::GET, &format!("/zones/{}/dns_records?name={name}&type={kind}&per_page=100", zone.id), None)
            .await
            .map_err(|e| if let CfError::Forbidden(_) = e { CfError::Forbidden("read DNS records".into()) } else { e })?;
        Ok(v.get("result").and_then(Value::as_array).cloned().unwrap_or_default())
    }

    fn body(&self, w: &Want) -> Value {
        let mut b = json!({"type": w.kind, "name": w.name, "ttl": 1, "proxied": false});
        match (&w.srv, w.kind) {
            (Some((weight, port, target)), "SRV") => {
                b["data"] = json!({"priority": w.priority.unwrap_or(0), "weight": weight, "port": port, "target": target});
            }
            _ => {
                b["content"] = json!(w.content);
                if let Some(p) = w.priority {
                    b["priority"] = json!(p);
                }
            }
        }
        b
    }

    fn matches(w: &Want, rec: &Value) -> bool {
        match w.kind {
            "SRV" => match (&w.srv, rec.get("data")) {
                (Some((weight, port, target)), Some(d)) => {
                    d["port"].as_u64() == Some(*port as u64)
                        && d["weight"].as_u64() == Some(*weight as u64)
                        && d["priority"].as_u64() == Some(w.priority.unwrap_or(0) as u64)
                        && d["target"].as_str().is_some_and(|t| norm(t) == norm(target))
                }
                _ => false,
            },
            "MX" => rec["content"].as_str().is_some_and(|c| norm(c) == norm(&w.content)) && rec["priority"].as_u64() == w.priority.map(|p| p as u64),
            _ => rec["content"].as_str().is_some_and(|c| norm(c) == norm(&w.content)),
        }
    }

    /// Make `w` exist. TXT records are only added next to other values
    /// (DKIM selectors and verification tokens are unique names); a CNAME at
    /// the same name is replaced because a name can hold only one.
    pub async fn ensure(&self, zone: &Zone, w: &Want) -> Written {
        let done = |outcome, detail: &str| Written { kind: w.kind.into(), name: w.name.clone(), outcome, detail: detail.into() };
        let found = match self.existing(zone, &w.name, w.kind).await {
            Ok(f) => f,
            Err(e) => return done(Outcome::Failed, &e.message()),
        };
        if found.iter().any(|r| Self::matches(w, r)) {
            return done(Outcome::Unchanged, "Already published");
        }
        let single = matches!(w.kind, "CNAME");
        if single {
            if let Some(id) = found.first().and_then(|r| r["id"].as_str()) {
                return match self.send(reqwest::Method::PUT, &format!("/zones/{}/dns_records/{id}", zone.id), Some(self.body(w))).await {
                    Ok(_) => done(Outcome::Updated, "Replaced the old target"),
                    Err(e) => done(Outcome::Failed, &e.message()),
                };
            }
        }
        match self.send(reqwest::Method::POST, &format!("/zones/{}/dns_records", zone.id), Some(self.body(w))).await {
            Ok(_) => done(Outcome::Created, "Added"),
            Err(CfError::Forbidden(_)) => done(Outcome::Failed, &CfError::Forbidden("edit DNS records".into()).message()),
            Err(e) => done(Outcome::Failed, &e.message()),
        }
    }

    /// Publish the SPF record: merge `mechanism` into the single existing
    /// record in place (never a second record), or add a fresh one.
    pub async fn ensure_spf(&self, zone: &Zone, name: &str, mechanism: &str) -> Written {
        let done = |outcome, detail: &str| Written { kind: "TXT".into(), name: name.to_string(), outcome, detail: detail.into() };
        let found = match self.existing(zone, name, "TXT").await {
            Ok(f) => f,
            Err(e) => return done(Outcome::Failed, &e.message()),
        };
        let spf: Vec<&Value> = found.iter().filter(|r| r["content"].as_str().is_some_and(crate::spf::is_spf_quoted)).collect();
        if spf.len() > 1 {
            return done(Outcome::Failed, "There are several SPF records. Delete the extra ones in Cloudflare, then try again.");
        }
        let current = spf.first().and_then(|r| r["content"].as_str()).map(|c| c.trim().trim_matches('"').to_string());
        let merged = crate::spf::merge(current.as_deref(), mechanism);
        let want = Want { kind: "TXT", name: name.to_string(), content: merged, priority: None, srv: None };
        match spf.first() {
            Some(r) if Self::matches(&want, r) => done(Outcome::Unchanged, "Already published"),
            Some(r) => match r["id"].as_str() {
                Some(id) => match self.send(reqwest::Method::PUT, &format!("/zones/{}/dns_records/{id}", zone.id), Some(self.body(&want))).await {
                    Ok(_) => done(Outcome::Updated, "Merged Compact into your existing SPF record"),
                    Err(e) => done(Outcome::Failed, &e.message()),
                },
                None => done(Outcome::Failed, "Cloudflare returned a record without an id"),
            },
            None => match self.send(reqwest::Method::POST, &format!("/zones/{}/dns_records", zone.id), Some(self.body(&want))).await {
                Ok(_) => done(Outcome::Created, "Added"),
                Err(e) => done(Outcome::Failed, &e.message()),
            },
        }
    }

    /// Publish DMARC unless a DMARC policy already exists (it is someone's decision, not ours).
    pub async fn ensure_dmarc(&self, zone: &Zone, w: &Want) -> Written {
        match self.existing(zone, &w.name, "TXT").await {
            Ok(f) if f.iter().any(|r| r["content"].as_str().is_some_and(|c| norm(c).starts_with("v=dmarc1"))) => {
                Written { kind: "TXT".into(), name: w.name.clone(), outcome: Outcome::Kept, detail: "You already have a DMARC policy; it was left as it is".into() }
            }
            Ok(_) => self.ensure(zone, w).await,
            Err(e) => Written { kind: "TXT".into(), name: w.name.clone(), outcome: Outcome::Failed, detail: e.message() },
        }
    }

    /// Point the domain's mail at `w` (cut-over): remove other MX records at the name, add ours.
    pub async fn switch_mx(&self, zone: &Zone, w: &Want) -> Written {
        let found = match self.existing(zone, &w.name, "MX").await {
            Ok(f) => f,
            Err(e) => return Written { kind: "MX".into(), name: w.name.clone(), outcome: Outcome::Failed, detail: e.message() },
        };
        let mut removed = 0;
        for r in found.iter().filter(|r| !Self::matches(w, r)) {
            if let Some(id) = r["id"].as_str() {
                match self.send(reqwest::Method::DELETE, &format!("/zones/{}/dns_records/{id}", zone.id), None).await {
                    Ok(_) => removed += 1,
                    Err(e) => return Written { kind: "MX".into(), name: w.name.clone(), outcome: Outcome::Failed, detail: e.message() },
                }
            }
        }
        let mut out = self.ensure(zone, w).await;
        if removed > 0 && out.outcome != Outcome::Failed {
            out.outcome = Outcome::Updated;
            out.detail = format!("Removed {removed} old MX record{} and added Compact's", if removed == 1 { "" } else { "s" });
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn debug_never_prints_the_token() {
        let c = Cloudflare::new(reqwest::Client::new(), "http://x", "super-secret-token");
        assert!(!format!("{c:?}").contains("super-secret"));
    }

    #[test]
    fn normalisation_ignores_case_quotes_and_dots() {
        assert_eq!(norm("\"V=SPF1  mx -all\""), "v=spf1 mx -all");
        assert_eq!(norm("Mail.Example.COM."), "mail.example.com");
    }
}
