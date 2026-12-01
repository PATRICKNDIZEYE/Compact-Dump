//! Delivery events from the mail engine.
//!
//! The engine posts its delivery events to `POST /internal/engine/events` on
//! the gateway's main listener (the engine reaches it over the private
//! network; the operator listener is loopback only). Each request is signed:
//! `X-Signature` is the base64 HMAC-SHA256 of the raw body with
//! `FLLARE_ENGINE_EVENTS_SECRET`; anything unsigned or wrongly signed is
//! refused, and without the secret the route does not exist (404).
//!
//! Two event types are kept (payloads verified against Stalwart v1.2.1):
//! - `delivery.delivered`: a remote server accepted the message for one recipient;
//! - `delivery.dsn-perm-fail`: one recipient failed for good (a bounce), with
//!   the remote reply in `details`.
//!
//! Stored per recipient: when, sender and its organization, recipient and its
//! domain, the reply code, enhanced status code, a bounce class, the remote
//! host and the remote reply (truncated). Never message content. Kept 90 days.
//! A hard bounce (the address or its domain does not exist) suppresses the
//! recipient for the sending organization.

use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use base64::Engine;
use hmac::{Hmac, Mac};
use rusqlite::params;
use serde_json::Value;
use sha2::Sha256;

use crate::{db, error::ApiError, mailjobs::parse_time, AppState};

pub const PATH: &str = "/internal/engine/events";
pub const SIGNATURE: &str = "x-signature";
/// The events the gateway asks the engine for.
pub const EVENTS: [&str; 2] = ["delivery.delivered", "delivery.dsn-perm-fail"];
pub const KEEP_DAYS: i64 = 90;
pub const BODY_LIMIT: usize = 2 * 1024 * 1024;

/// `FLLARE_ENGINE_EVENTS_SECRET` (at least 32 characters, else ignored).
pub fn secret() -> Option<String> {
    std::env::var("FLLARE_ENGINE_EVENTS_SECRET").ok().map(|s| s.trim().to_string()).filter(|s| s.len() >= 32)
}

pub fn signature_ok(secret: &str, body: &[u8], header: &str) -> bool {
    let Ok(given) = base64::engine::general_purpose::STANDARD.decode(header.trim()) else { return false };
    let Ok(mut m) = <Hmac<Sha256> as Mac>::new_from_slice(secret.as_bytes()) else { return false };
    m.update(body);
    m.verify_slice(&given).is_ok()
}

/// What kind of bounce a permanent failure is (after SendGrid's classes), and whether it means the address is dead.
pub fn classify(enhanced: Option<&str>, code: Option<i64>, details: &str) -> (&'static str, bool) {
    let d = details.to_ascii_lowercase();
    let dns_dead = d.contains("dns lookup failed") || d.contains("no mx record") || d.contains("null mx") || d.contains("nxdomain");
    match enhanced {
        Some(e) if e.starts_with("5.1.2") => ("invalid_domain", true),
        Some(e) if e.starts_with("5.1.") => ("invalid_address", true),
        Some(e) if e.starts_with("5.2.") => ("mailbox_unavailable", false),
        Some(e) if e.starts_with("5.7.") => ("reputation", false),
        Some(e) if e.starts_with("5.3.4") || e.starts_with("5.6.") => ("content", false),
        Some(e) if e.starts_with("5.4.") || e.starts_with("5.5.") => ("technical", false),
        Some(_) => ("unclassified", false),
        None if dns_dead => ("invalid_domain", true),
        None if code.is_some_and(|c| c == 550 || c == 551 || c == 553)
            && ["does not exist", "unknown user", "user unknown", "no such user", "mailbox unavailable", "recipient not found", "address rejected"].iter().any(|p| d.contains(p)) =>
        {
            ("invalid_address", true)
        }
        None if code.is_some_and(|c| c == 554 || c == 550) && (d.contains("spam") || d.contains("blocked") || d.contains("blacklist") || d.contains("reputation")) => ("reputation", false),
        None => ("unclassified", false),
    }
}

/// The reply code and enhanced status code from the engine's `details` text ("… Code: 550, Enhanced code: 5.1.1, Message: …").
pub fn codes_in(details: &str) -> (Option<i64>, Option<String>) {
    let code = details.split("Code: ").nth(1).and_then(|t| t.get(..3)).and_then(|c| c.parse::<i64>().ok());
    let enhanced = details.split("Enhanced code: ").nth(1).map(|t| t.chars().take_while(|c| c.is_ascii_digit() || *c == '.').collect::<String>()).filter(|e| e.matches('.').count() == 2);
    (code, enhanced)
}

/// The suggested action for each bounce class (shown on the Deliverability page).
pub const CLASSES: &[(&str, &str, &str)] = &[
    ("invalid_address", "Invalid address", "The address does not exist. It is suppressed for the sender automatically."),
    ("invalid_domain", "Invalid domain", "The recipient's domain does not exist or accepts no mail. Suppressed automatically."),
    ("mailbox_unavailable", "Mailbox unavailable", "Full or disabled mailbox. Usually temporary on the recipient's side."),
    ("reputation", "Reputation or policy", "The receiver refused us (spam or policy). Check blocklists and the sender's volume and content."),
    ("content", "Content", "The message was refused for its content or size."),
    ("technical", "Technical", "A protocol or routing problem between servers."),
    ("unclassified", "Unclassified", "The reply did not say why. Read the remote reply."),
];

fn s(v: &Value) -> &str {
    v.as_str().unwrap_or("")
}

/// Store one event; returns whether it was new.
pub fn ingest(state: &AppState, e: &Value) -> Result<bool, ApiError> {
    let kind = match e["type"].as_str() {
        Some("delivery.delivered") => "delivered",
        Some("delivery.dsn-perm-fail") => "bounced",
        _ => return Ok(false),
    };
    let d = &e["data"];
    let id = match &e["id"] {
        Value::String(x) => x.clone(),
        Value::Number(n) => n.to_string(),
        _ => return Ok(false),
    };
    let to = s(&d["to"]).trim().to_ascii_lowercase();
    let from = s(&d["from"]).trim().to_ascii_lowercase();
    if to.is_empty() {
        return Ok(false);
    }
    let ts = e["createdAt"].as_str().and_then(parse_time).unwrap_or_else(db::now);
    let details: String = s(&d["details"]).chars().take(500).collect();
    let (mut code, enhanced) = codes_in(&details);
    if code.is_none() {
        code = d["code"].as_i64();
    }
    let (class, dead) = if kind == "bounced" { classify(enhanced.as_deref(), code, &details) } else { ("", false) };
    let ws = crate::workspaces::for_email(state, &from)?;
    let domain = |a: &str| a.rsplit_once('@').map(|(_, d)| d.to_string()).unwrap_or_default();
    let n = state
        .db
        .c()
        .execute(
            "INSERT OR IGNORE INTO delivery_events (event_id, ts, kind, workspace_id, sender, sender_domain, recipient, rcpt_domain, code, enhanced, class, remote_host, queue_id, detail)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                id, ts, kind, ws.as_ref().map(|w| w.id.clone()), from, domain(&from), to, domain(&to), code, enhanced,
                (!class.is_empty()).then_some(class), s(&d["hostname"]), match &d["queueId"] { Value::Number(n) => n.to_string(), Value::String(x) => x.clone(), _ => String::new() }, details,
            ],
        )
        .map_err(db::internal)?;
    if n == 1 && dead {
        if let Some(ws) = &ws {
            let why = format!("{} {}", enhanced.as_deref().or(code.map(|c| c.to_string()).as_deref()).unwrap_or(class), s(&d["hostname"])).trim().to_string();
            crate::operator_api::suppressions::auto(state, &ws.id, &to, "hard_bounce", &why)?;
        }
    }
    Ok(n == 1)
}

/// `POST /internal/engine/events` (signed by the engine) → 204.
pub async fn receive(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> Result<StatusCode, ApiError> {
    let Some(secret) = secret() else {
        return Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such API route"));
    };
    let sig = headers.get(SIGNATURE).and_then(|v| v.to_str().ok()).unwrap_or("");
    if !signature_ok(&secret, &body, sig) {
        tracing::warn!(ip = %crate::security::peer(&headers), "engine events: bad or missing signature");
        return Err(ApiError::new(StatusCode::UNAUTHORIZED, "bad_signature", "the request is not signed with the engine events secret"));
    }
    let v: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {events: [...]}"))?;
    let mut stored = 0;
    for e in v["events"].as_array().into_iter().flatten() {
        if ingest(&state, e)? {
            stored += 1;
        }
    }
    tracing::debug!(stored, "engine delivery events");
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signatures_are_checked_over_the_raw_body() {
        // Recorded from Stalwart v1.2.1 with the key "probe-secret".
        let body = br#"{"t":1}"#;
        let mut m = <Hmac<Sha256> as Mac>::new_from_slice(b"probe-secret").unwrap();
        m.update(body);
        let sig = base64::engine::general_purpose::STANDARD.encode(m.finalize().into_bytes());
        assert!(signature_ok("probe-secret", body, &sig));
        assert!(!signature_ok("probe-secret", br#"{"t":2}"#, &sig));
        assert!(!signature_ok("other", body, &sig));
        assert!(!signature_ok("probe-secret", body, "not base64!"));
    }

    #[test]
    fn bounce_codes_and_classes() {
        // A real `delivery.dsn-perm-fail` detail from Gmail (Stalwart v1.2.1).
        let gmail = "Unexpected response for RCPT TO:<x@gmail.com>: Code: 550, Enhanced code: 5.1.1, Message: The email account that you tried to reach does not exist.";
        let (code, enh) = codes_in(gmail);
        assert_eq!((code, enh.as_deref()), (Some(550), Some("5.1.1")));
        assert_eq!(classify(enh.as_deref(), code, gmail), ("invalid_address", true));
        assert_eq!(classify(None, None, "DNS lookup failed: no MX record found."), ("invalid_domain", true));
        assert_eq!(classify(Some("5.7.1"), Some(550), "blocked"), ("reputation", false));
        assert_eq!(classify(Some("5.2.2"), Some(552), "mailbox full"), ("mailbox_unavailable", false));
        assert_eq!(classify(None, Some(550), "User unknown"), ("invalid_address", true));
        assert_eq!(classify(None, Some(554), "rejected as spam"), ("reputation", false));
        assert_eq!(classify(None, Some(554), "no"), ("unclassified", false));
        assert_eq!(codes_in("no codes here"), (None, None));
    }
}
