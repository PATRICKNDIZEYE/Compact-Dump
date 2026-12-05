//! Email as a channel of a support conversation (the store stays the source of truth).
//!
//! - From `FLLARE_SUPPORT_FROM` (default `FLLARE_SYSTEM_FROM`), through the
//!   same system-mail path as signup codes (`domains_setup::send_mail_ex`).
//! - Threaded: every email of a conversation has a `Message-ID` of the form
//!   `support.<conversation>.<n>.<tag>@<support domain>`, where `<tag>` is a
//!   keyed signature of the conversation id (the reply token a phase-2 inbound
//!   reader will verify), plus `In-Reply-To` and `References` to the earlier ones.
//! - Replies by email are not read back into the conversation yet (phase 2),
//!   and the emails say so.

use serde_json::{json, Value};

use super::store;
use crate::{domains_setup::Threading, error::ApiError, AppState};

pub fn from_address(state: &AppState) -> Option<String> {
    state.support.settings.support_from.clone().or_else(|| state.tenancy.settings.system_from.clone())
}

/// The signed reply token of a conversation (`None` without `FLLARE_SECRET_KEY`).
pub fn reply_token(state: &AppState, conv: &str) -> Option<String> {
    state.keys.as_ref().map(|k| k.tag("fllare/support-reply/v1", conv, 16))
}

/// Does `message_id` (no angle brackets) carry a valid reply token, and for which conversation?
pub fn verify_message_id(state: &AppState, message_id: &str) -> Option<String> {
    let local = message_id.trim_matches(['<', '>']).split('@').next()?;
    let mut parts = local.split('.');
    if parts.next()? != "support" {
        return None;
    }
    let conv = parts.next()?;
    let _n = parts.next()?;
    let tag = parts.next()?;
    let want = reply_token(state, conv)?;
    crate::crypto::digest_eq(&want, tag).then(|| conv.to_string())
}

fn link(state: &AppState, c: &store::Conversation, base: &str) -> String {
    if c.actor_kind == "visitor" {
        format!("{base}/signup?support={}", c.id)
    } else {
        format!("{base}{}?support={}", state.app_root(), c.id)
    }
}

/// Send one email in the conversation's thread and remember its id. Returns `sent`, or why not.
async fn send_threaded(state: &AppState, c: &store::Conversation, subject: &str, text: &str) -> Result<&'static str, ApiError> {
    let Some(from) = from_address(state) else {
        return Err(ApiError::new(axum::http::StatusCode::SERVICE_UNAVAILABLE, "support_mail_missing", "no support address is configured (FLLARE_SUPPORT_FROM)"));
    };
    let domain = from.rsplit('@').next().unwrap_or("fllare.invalid").to_string();
    let refs: Vec<String> = c.thread_refs.split_whitespace().map(str::to_string).collect();
    let tag = reply_token(state, &c.id).unwrap_or_else(|| "unsigned".into());
    let message_id = format!("support.{}.{}.{}@{}", c.id, refs.len() + 1, tag, domain);
    let thread = Threading { message_id: message_id.clone(), in_reply_to: refs.last().cloned(), references: refs.clone() };
    domains_setup_send(state, &from, &c.email, subject, text, &thread).await?;
    let mut all = refs;
    all.push(message_id);
    // Keep the last 20 ids (References stays short).
    let keep = all.len().saturating_sub(20);
    let joined = all[keep..].join(" ");
    store::update(&state.db, &c.id, "thread_refs = ?1", &[&joined])?;
    Ok("sent")
}

async fn domains_setup_send(state: &AppState, from: &str, to: &str, subject: &str, text: &str, thread: &Threading) -> Result<(), ApiError> {
    crate::domains_setup::send_mail_ex(state, from, &[to.to_string()], subject, text, Some(thread)).await
}

fn subject_of(c: &store::Conversation) -> String {
    let s = if c.subject.is_empty() { "Your question".to_string() } else { c.subject.chars().take(70).collect() };
    format!("Compact support: {s}")
}

const FOOTER: &str = "Please reply in Compact, using the link above: replies to this email do not reach the conversation yet.\n\n-- \nCompact support\n";

/// A staff reply, by email. Returns what to record on the message (`{status, messageId?, error?}`).
pub async fn notify_reply(state: &AppState, c: &store::Conversation, body: &str) -> Value {
    let base = crate::signup::public_base(state);
    let hello = if c.name.trim().is_empty() { "Hello,".to_string() } else { format!("Hello {},", c.name.trim()) };
    let text = format!("{hello}\n\nCompact support replied to your conversation:\n\n{body}\n\nContinue the conversation: {}\n\n{FOOTER}", link(state, c, &base));
    match send_threaded(state, c, &subject_of(c), &text).await {
        Ok(s) => json!({"status": s}),
        Err(e) => {
            tracing::warn!(conversation = %c.id, error = %super::redact::for_log(&e.message), "support reply email not sent");
            json!({"status": "failed", "error": e.code})
        }
    }
}

/// The whole visible conversation, emailed to its owner.
pub async fn transcript(state: &AppState, c: &store::Conversation, base: &str) -> Result<&'static str, ApiError> {
    let msgs = store::messages(&state.db, &c.id)?;
    let mut t = format!("Your conversation with Compact support, as of {}.\n\n", crate::audit::rfc3339_now());
    for m in msgs.iter().filter(|m| m.kind != "note") {
        let who = match m.author.as_str() {
            "customer" => "You",
            "assistant" => "Compact assistant (AI)",
            "staff" => "Compact support",
            _ => "Compact",
        };
        let body = if m.kind == "share" {
            format!("Shared a message: {:?} / {:?}", m.meta["share"]["subject"].as_str().unwrap_or(""), m.meta["share"]["snippet"].as_str().unwrap_or(""))
        } else {
            m.body.clone()
        };
        t.push_str(&format!("{who}, {}:\n{body}\n\n", crate::audit::format_utc(m.created_at.max(0) as u64)));
    }
    t.push_str(&format!("Open it in Compact: {}\n\n{FOOTER}", link(state, c, base)));
    send_threaded(state, c, &subject_of(c), &t).await
}
