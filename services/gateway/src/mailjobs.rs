//! Server-side snooze and "Remind me if no reply" (`/api/v1/mail/snooze`,
//! `/api/v1/mail/remind`), see CONTRACT.md.
//!
//! The client does the visible part of a snooze itself (archive + `$snoozed`)
//! and registers the return time here. A worker in the gateway wakes due
//! items every `WORKER_EVERY`, whether or not the user is signed in, acting
//! in the user's mailbox through Stalwart's master-user login (see
//! `Stalwart::user_call`):
//!
//! - snooze: every listed email still carrying `$snoozed` goes back to the
//!   Inbox (leaving Archive), loses `$snoozed`, and the newest one loses
//!   `$seen` so the conversation shows as unread. Emails whose `$snoozed`
//!   was removed in the meantime are left alone.
//! - reminder: if someone other than the user (any of their identities) has
//!   written in the thread after the sent message, the reminder is cancelled
//!   (`$remind` removed). Otherwise the sent message is also filed in the
//!   Inbox, marked unread and tagged `$reminder` (and `$remind` removed).
//!   Pending reminders are also scanned for replies every `REPLY_SCAN_EVERY`
//!   ticks so the Reminders view empties as soon as someone answers.
//! - discovery: the composer marks a sent message `$remind` ("Remind me if no
//!   reply"). Every `DISCOVER_EVERY` passes, for each user with a live session,
//!   messages with `$remind` and no schedule yet get one at `receivedAt` plus the
//!   user's `mail.remind.hours` preference (default 72 hours). So a reminder
//!   is scheduled server-side within about two minutes of sending, from any app.
//! - rules repair: Stalwart keeps out-of-office in its own Sieve script
//!   ("managed") and allows one active script, so turning auto-reply on or
//!   off deactivates the user's rules script ("fllare", which includes
//!   "managed"). On the same cadence as discovery, for signed-in users with
//!   enabled rules, an inactive "fllare" script is activated again.

use std::{collections::BTreeMap, time::Duration};

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::{audit::format_utc, auth::require_session, db, error::ApiError, stalwart::Stalwart, AppState};

pub const WORKER_EVERY: Duration = Duration::from_secs(30);
/// Every this many ticks the worker checks pending reminders for replies.
pub const REPLY_SCAN_EVERY: u64 = 10;
/// Every this many ticks the worker looks for new `$remind` messages. Each
/// scan uses the user's own Stalwart request quota, so not every tick.
pub const DISCOVER_EVERY: u64 = 4;
pub const MAX_IDS_PER_CALL: usize = 500;
pub const MAX_SNOOZES: i64 = 5000;
pub const MAX_REMINDERS: i64 = 1000;
/// How far ahead a schedule may be set.
pub const MAX_AHEAD: i64 = 366 * 24 * 60 * 60;
/// Failed items are retried with a linear backoff, then dropped.
pub const MAX_ATTEMPTS: i64 = 30;
const BATCH: i64 = 200;
/// Default delay of "Remind me if no reply", overridable per user with the
/// `mail.remind.hours` preference (1 to 720).
pub const DEFAULT_REMIND_HOURS: i64 = 72;
pub const REMIND_HOURS_PREF: &str = "mail.remind.hours";
pub const RULES_PREF: &str = "mail.rules";
pub const RULES_SCRIPT: &str = "fllare";
const SIEVE: [&str; 2] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:sieve"];

const MAIL: [&str; 2] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"];
const MAIL_SUBMIT: [&str; 3] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail", "urn:ietf:params:jmap:submission"];

/// JMAP ids: 1-255 characters from the URL-safe base64 alphabet.
pub fn valid_id(s: &str) -> bool {
    (1..=255).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// RFC 3339 → Unix seconds.
pub fn parse_time(s: &str) -> Option<i64> {
    time::OffsetDateTime::parse(s.trim(), &time::format_description::well_known::Rfc3339)
        .ok()
        .map(|t| t.unix_timestamp())
}

fn rfc3339(secs: i64) -> String {
    format_utc(secs.max(0) as u64)
}

fn user_of(state: &AppState, method: &Method, headers: &HeaderMap) -> Result<String, ApiError> {
    Ok(require_session(state, method, headers)?.email.trim().to_ascii_lowercase())
}

fn invalid(code: &'static str, msg: &str) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, msg)
}

fn until_of(raw: &str, now: i64) -> Result<i64, ApiError> {
    let t = parse_time(raw).ok_or_else(|| invalid("invalid_until", "until must be an RFC 3339 date-time"))?;
    if t > now + MAX_AHEAD {
        return Err(invalid("invalid_until", "until is more than a year away"));
    }
    Ok(t)
}

fn stalwart(state: &AppState) -> Stalwart<'_> {
    Stalwart { http: &state.http, config: &state.config }
}

/* ---------------- snooze API ---------------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SnoozeBody {
    email_ids: Vec<String>,
    until: String,
    /// A shared account the emails live in; omitted for the user's own.
    #[serde(default)]
    account_id: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountQuery {
    #[serde(default)]
    account_id: Option<String>,
}

/// `''` for the user's own account, else a shared account that must be in
/// the caller's JMAP session (404 otherwise).
async fn account_of(state: &AppState, creds: &crate::session::Credentials, raw: Option<String>) -> Result<String, ApiError> {
    let Some(a) = raw.filter(|a| !a.is_empty()) else { return Ok(String::new()) };
    let missing = || ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such account");
    if !valid_id(&a) {
        return Err(missing());
    }
    let session = crate::auth::jmap_session(state, creds).await?;
    match session.pointer(&format!("/accounts/{a}/isPersonal")).and_then(Value::as_bool) {
        Some(false) => Ok(a),
        Some(true) => Ok(String::new()),
        None => Err(missing()),
    }
}

/// `POST /api/v1/mail/snooze {emailIds, until}`
pub async fn snooze(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, ApiError> {
    let creds = require_session(&state, &method, &headers)?;
    let user = creds.email.trim().to_ascii_lowercase();
    let SnoozeBody { email_ids, until, account_id } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"emailIds\":[…],\"until\"}"))?;
    let now = db::now();
    let until = until_of(&until, now)?;
    let mut ids = email_ids;
    ids.sort();
    ids.dedup();
    if ids.is_empty() || ids.len() > MAX_IDS_PER_CALL || !ids.iter().all(|i| valid_id(i)) {
        return Err(invalid("invalid_ids", "emailIds must be 1-500 JMAP ids"));
    }
    if state.db.snooze_count(&user)? + ids.len() as i64 > MAX_SNOOZES {
        return Err(invalid("too_many", "too many snoozed messages"));
    }
    let account = account_of(&state, &creds, account_id).await?;
    state.db.add_snoozes(&user, &account, &ids, until, now)?;
    Ok((StatusCode::OK, Json(json!({"count": ids.len(), "until": rfc3339(until)}))))
}

/// `GET /api/v1/mail/snooze[?accountId=]` → `{emailId: until}`
pub async fn snoozes(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Query(q): Query<AccountQuery>,
) -> Result<Json<Value>, ApiError> {
    let creds = require_session(&state, &method, &headers)?;
    let user = creds.email.trim().to_ascii_lowercase();
    let account = account_of(&state, &creds, q.account_id).await?;
    let map: Map<String, Value> =
        state.db.snoozes(&user, &account)?.into_iter().map(|(id, t)| (id, json!(rfc3339(t)))).collect();
    Ok(Json(Value::Object(map)))
}

/// `DELETE /api/v1/mail/snooze/{emailId}[?accountId=]`. Idempotent.
pub async fn unsnooze(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(id): Path<String>,
    Query(q): Query<AccountQuery>,
) -> Result<StatusCode, ApiError> {
    let creds = require_session(&state, &method, &headers)?;
    let user = creds.email.trim().to_ascii_lowercase();
    if !valid_id(&id) {
        return Err(invalid("invalid_ids", "not a JMAP id"));
    }
    let account = account_of(&state, &creds, q.account_id).await?;
    state.db.remove_snooze(&user, &account, &id)?;
    Ok(StatusCode::NO_CONTENT)
}

/* ---------------- reminder API ---------------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RemindBody {
    email_id: String,
    thread_id: String,
    until: String,
}

fn reminder_json(r: &db::Reminder) -> Value {
    json!({"emailId": r.email_id, "threadId": r.thread_id, "until": rfc3339(r.until)})
}

/// `POST /api/v1/mail/remind {emailId, threadId, until}`
pub async fn remind(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, ApiError> {
    let user = user_of(&state, &method, &headers)?;
    let RemindBody { email_id, thread_id, until } = serde_json::from_slice(&body)
        .map_err(|_| ApiError::bad_request("expected {\"emailId\",\"threadId\",\"until\"}"))?;
    let now = db::now();
    let until = until_of(&until, now)?;
    if !valid_id(&email_id) || !valid_id(&thread_id) {
        return Err(invalid("invalid_ids", "emailId and threadId must be JMAP ids"));
    }
    let existing = state.db.reminders(&user)?;
    if !existing.iter().any(|r| r.email_id == email_id) && existing.len() as i64 >= MAX_REMINDERS {
        return Err(invalid("too_many", "too many pending reminders"));
    }
    state.db.add_reminder(&user, &email_id, &thread_id, until, now)?;
    let r = db::Reminder { email_id, thread_id, until };
    Ok((StatusCode::CREATED, Json(reminder_json(&r))))
}

/// `GET /api/v1/mail/remind` → `[{emailId, threadId, until}]`
pub async fn reminders(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let user = user_of(&state, &method, &headers)?;
    Ok(Json(Value::Array(state.db.reminders(&user)?.iter().map(reminder_json).collect())))
}

/// `DELETE /api/v1/mail/remind/{emailId}`. Idempotent.
pub async fn unremind(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let creds = require_session(&state, &method, &headers)?;
    let user = creds.email.trim().to_ascii_lowercase();
    if !valid_id(&id) {
        return Err(invalid("invalid_ids", "not a JMAP id"));
    }
    state.db.remove_reminder(&user, &id)?;
    // Drop the `$remind` keyword too, or discovery would schedule it again.
    let sw = stalwart(&state);
    if let Ok(v) = crate::auth::jmap_session(&state, &creds).await {
        if let Some(acct) = v.pointer("/primaryAccounts/urn:ietf:params:jmap:mail").and_then(Value::as_str) {
            let _ = sw
                .call_as(creds.basic_auth(), &MAIL, json!([["Email/set", {"accountId": acct, "update": {&id: {"keywords/$remind": null}}}, "u"]]))
                .await;
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

/* ---------------- worker ---------------- */

fn list_of<'a>(r: &'a [Value], tag: &str) -> &'a [Value] {
    r.iter()
        .find(|m| m.get(2).and_then(Value::as_str) == Some(tag))
        .and_then(|m| m.pointer("/1/list"))
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or(&[])
}

fn role_id(boxes: &[Value], role: &str) -> Option<String> {
    boxes
        .iter()
        .find(|b| b.get("role").and_then(Value::as_str) == Some(role))
        .and_then(|b| b.get("id"))
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn set_failures(r: &[Value]) -> Option<String> {
    r.iter()
        .filter(|m| m.get(0).and_then(Value::as_str) == Some("Email/set"))
        .find_map(|m| m.pointer("/1/notUpdated").and_then(Value::as_object).filter(|o| !o.is_empty()))
        .map(|o| Value::Object(o.clone()).to_string())
}

/// Bring snoozed emails back. `account` is a shared account id, or empty
/// for the user's own. Returns how many were changed.
pub async fn wake_snoozed(sw: &Stalwart<'_>, user: &str, account: &str, ids: &[String]) -> Result<usize, ApiError> {
    let acct = if account.is_empty() { sw.user_account(user).await? } else { account.to_string() };
    let r = sw
        .user_call(
            user,
            &MAIL,
            json!([
                ["Mailbox/get", {"accountId": acct, "properties": ["role"]}, "m"],
                ["Email/get", {"accountId": acct, "ids": ids, "properties": ["mailboxIds", "keywords", "receivedAt"]}, "e"]
            ]),
        )
        .await?;
    let boxes = list_of(&r, "m");
    let inbox = role_id(boxes, "inbox").ok_or_else(|| ApiError::upstream("account has no Inbox"))?;
    let archive = role_id(boxes, "archive");
    let snoozed: Vec<&Value> = list_of(&r, "e")
        .iter()
        .filter(|e| e.pointer("/keywords/$snoozed").and_then(Value::as_bool) == Some(true))
        .collect();
    if snoozed.is_empty() {
        return Ok(0);
    }
    let newest = snoozed
        .iter()
        .max_by(|a, b| {
            let t = |e: &Value| e.get("receivedAt").and_then(Value::as_str).unwrap_or("").to_string();
            t(a).cmp(&t(b))
        })
        .and_then(|e| e.get("id"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let mut update = Map::new();
    for e in &snoozed {
        let Some(id) = e.get("id").and_then(Value::as_str) else { continue };
        let mut p = Map::new();
        p.insert("keywords/$snoozed".into(), Value::Null);
        p.insert(format!("mailboxIds/{inbox}"), json!(true));
        if let Some(a) = archive.as_deref().filter(|a| e.pointer(&format!("/mailboxIds/{a}")).is_some()) {
            p.insert(format!("mailboxIds/{a}"), Value::Null);
        }
        if id == newest {
            p.insert("keywords/$seen".into(), Value::Null);
        }
        update.insert(id.to_string(), Value::Object(p));
    }
    let n = update.len();
    let r = sw
        .user_call(user, &MAIL, json!([["Email/set", {"accountId": acct, "update": update}, "u"]]))
        .await?;
    if let Some(f) = set_failures(&r) {
        return Err(ApiError::upstream(format!("Stalwart refused unsnooze: {f}")));
    }
    Ok(n)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RemindOutcome {
    /// Nobody answered: the thread is back in the Inbox, unread, `$reminder`.
    Fired,
    /// Someone answered: reminder cancelled.
    Replied,
    /// Not due and no reply yet (reply scan only).
    Pending,
    /// The sent email no longer exists.
    Gone,
}

/// Check one reminder; with `fire`, act on it if nobody has replied.
pub async fn check_reminder(sw: &Stalwart<'_>, user: &str, email_id: &str, fire: bool) -> Result<RemindOutcome, ApiError> {
    let acct = sw.user_account(user).await?;
    let r = sw
        .user_call(
            user,
            &MAIL_SUBMIT,
            json!([
                ["Mailbox/get", {"accountId": acct, "properties": ["role"]}, "m"],
                ["Identity/get", {"accountId": acct, "properties": ["email"]}, "i"],
                ["Email/get", {"accountId": acct, "ids": [email_id], "properties": ["threadId", "receivedAt", "keywords"]}, "e"],
                ["Thread/get", {"accountId": acct, "#ids": {"resultOf": "e", "name": "Email/get", "path": "/list/*/threadId"}}, "t"],
                ["Email/get", {"accountId": acct, "#ids": {"resultOf": "t", "name": "Thread/get", "path": "/list/*/emailIds"},
                    "properties": ["from", "receivedAt"]}, "a"]
            ]),
        )
        .await?;
    let Some(sent) = list_of(&r, "e").first() else { return Ok(RemindOutcome::Gone) };
    let sent_at = sent.get("receivedAt").and_then(Value::as_str).unwrap_or("").to_string();
    let mut mine: Vec<String> = list_of(&r, "i")
        .iter()
        .filter_map(|i| i.get("email").and_then(Value::as_str))
        .map(str::to_ascii_lowercase)
        .collect();
    mine.push(user.to_ascii_lowercase());
    let replied = list_of(&r, "a").iter().any(|e| {
        let id = e.get("id").and_then(Value::as_str).unwrap_or("");
        let at = e.get("receivedAt").and_then(Value::as_str).unwrap_or("");
        let from = e.pointer("/from/0/email").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
        // RFC 3339 UTC strings from one server compare correctly as text.
        id != email_id && at > sent_at.as_str() && !from.is_empty() && !mine.contains(&from)
    });
    let patch = if replied {
        json!({"keywords/$remind": null})
    } else if fire {
        let inbox = role_id(list_of(&r, "m"), "inbox").ok_or_else(|| ApiError::upstream("account has no Inbox"))?;
        json!({
            format!("mailboxIds/{inbox}"): true,
            "keywords/$seen": null,
            "keywords/$remind": null,
            "keywords/$reminder": true,
        })
    } else {
        return Ok(RemindOutcome::Pending);
    };
    let r = sw
        .user_call(user, &MAIL, json!([["Email/set", {"accountId": acct, "update": {email_id: patch}}, "u"]]))
        .await?;
    if let Some(f) = set_failures(&r) {
        return Err(ApiError::upstream(format!("Stalwart refused reminder update: {f}")));
    }
    Ok(if replied { RemindOutcome::Replied } else { RemindOutcome::Fired })
}

fn remind_hours(state: &AppState, user: &str) -> i64 {
    state
        .db
        .prefs(user)
        .ok()
        .and_then(|p| p.into_iter().find(|(k, _)| k == REMIND_HOURS_PREF))
        .and_then(|(_, v)| v.parse::<i64>().ok())
        .filter(|h| (1..=720).contains(h))
        .unwrap_or(DEFAULT_REMIND_HOURS)
}

/// Schedule every `$remind` message of `user` that has no schedule yet.
/// Returns how many were added.
pub async fn discover_reminders(state: &AppState, user: &str, now: i64) -> Result<usize, ApiError> {
    let sw = stalwart(state);
    let acct = sw.user_account(user).await?;
    let r = sw
        .user_call(
            user,
            &MAIL,
            json!([
                ["Email/query", {"accountId": acct, "filter": {"hasKeyword": "$remind"}, "limit": 100}, "q"],
                ["Email/get", {"accountId": acct, "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"},
                    "properties": ["threadId", "receivedAt"]}, "g"]
            ]),
        )
        .await?;
    let known: Vec<String> = state.db.reminders(user)?.into_iter().map(|r| r.email_id).collect();
    let delay = remind_hours(state, user) * 3600;
    let mut added = 0;
    for e in list_of(&r, "g") {
        let (Some(id), Some(thread)) = (e.get("id").and_then(Value::as_str), e.get("threadId").and_then(Value::as_str)) else {
            continue;
        };
        if known.iter().any(|k| k == id) || !valid_id(id) || !valid_id(thread) {
            continue;
        }
        let sent = e.get("receivedAt").and_then(Value::as_str).and_then(parse_time).unwrap_or(now);
        if known.len() as i64 + added as i64 >= MAX_REMINDERS {
            break;
        }
        state.db.add_reminder(user, id, thread, sent + delay, now)?;
        added += 1;
    }
    Ok(added)
}

fn has_enabled_rules(state: &AppState, user: &str) -> bool {
    state
        .db
        .prefs(user)
        .ok()
        .and_then(|p| p.into_iter().find(|(k, _)| k == RULES_PREF))
        .and_then(|(_, v)| serde_json::from_str::<Vec<Value>>(&v).ok())
        .is_some_and(|rules| rules.iter().any(|r| r.get("enabled").and_then(Value::as_bool) == Some(true)))
}

/// Activate the user's rules script again if it exists but is inactive.
/// Returns whether it had to.
pub async fn repair_rules(state: &AppState, user: &str) -> Result<bool, ApiError> {
    if !has_enabled_rules(state, user) {
        return Ok(false);
    }
    let sw = stalwart(state);
    let acct = sw.user_account(user).await?;
    let r = sw
        .user_call(user, &SIEVE, json!([["SieveScript/get", {"accountId": acct, "properties": ["name", "isActive"]}, "g"]]))
        .await?;
    let Some(script) = list_of(&r, "g").iter().find(|s| s.get("name").and_then(Value::as_str) == Some(RULES_SCRIPT)) else {
        return Ok(false);
    };
    if script.get("isActive").and_then(Value::as_bool) == Some(true) {
        return Ok(false);
    }
    let id = script.get("id").and_then(Value::as_str).unwrap_or_default();
    sw.user_call(user, &SIEVE, json!([["SieveScript/set", {"accountId": acct, "onSuccessActivateScript": id}, "s"]]))
        .await?;
    Ok(true)
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct TickReport {
    pub repaired: usize,
    pub discovered: usize,
    pub woken: usize,
    pub fired: usize,
    pub cancelled: usize,
    pub failed: usize,
}

fn backoff(now: i64, attempts: i64) -> i64 {
    now + 60 * (attempts + 1)
}

/// One worker pass at time `now`. With `scan_replies`, pending reminders
/// that are not yet due are checked for replies too.
pub async fn tick(state: &AppState, now: i64, scan_replies: bool) -> Result<TickReport, ApiError> {
    tick_with(state, now, scan_replies, true).await
}

/// `tick` with discovery of new `$remind` messages optional.
pub async fn tick_with(state: &AppState, now: i64, scan_replies: bool, discover: bool) -> Result<TickReport, ApiError> {
    let sw = stalwart(state);
    let mut rep = TickReport::default();

    let users = if discover { state.sessions.active_emails() } else { Vec::new() };
    let mut accounts: Option<Vec<String>> = None;
    for user in users {
        match discover_reminders(state, &user, now).await {
            Ok(n) => rep.discovered += n,
            Err(e) => {
                // A mailbox removed outside the gateway leaves sessions behind; signing in as it every few
                // minutes would make Stalwart ban the gateway's address for authentication failures.
                if e.message.contains("HTTP 401") {
                    if accounts.is_none() {
                        accounts = sw.list_managed().await.ok().map(|l| l.into_iter().map(|a| a.email).collect());
                    }
                    if accounts.as_ref().is_some_and(|l| !l.iter().any(|a| a.eq_ignore_ascii_case(&user))) {
                        let n = state.sessions.remove_by_email(&user);
                        tracing::info!(target: "worker", user = %user, sessions = n, "mailbox no longer exists; its sessions ended");
                        continue;
                    }
                }
                tracing::warn!(target: "worker", user = %user, error = %e.message, "reminder discovery failed")
            }
        }
        match repair_rules(state, &user).await {
            Ok(true) => rep.repaired += 1,
            Ok(false) => {}
            Err(e) => tracing::warn!(target: "worker", user = %user, error = %e.message, "rules repair failed"),
        }
    }

    let mut by_user: BTreeMap<(String, String), Vec<db::Due>> = BTreeMap::new();
    for d in state.db.due_snoozes(now, BATCH)? {
        by_user.entry((d.user.clone(), d.account.clone())).or_default().push(d);
    }
    for ((user, account), items) in by_user {
        let ids: Vec<String> = items.iter().map(|d| d.email_id.clone()).collect();
        match wake_snoozed(&sw, &user, &account, &ids).await {
            Ok(n) => {
                rep.woken += n;
                for id in &ids {
                    state.db.remove_snooze(&user, &account, id)?;
                }
                tracing::info!(target: "worker", user = %user, emails = n, "snooze woke");
            }
            Err(e) => {
                rep.failed += items.len();
                tracing::warn!(target: "worker", user = %user, error = %e.message, "snooze wake failed");
                for d in &items {
                    if d.attempts + 1 >= MAX_ATTEMPTS {
                        tracing::error!(target: "worker", user = %user, email = %d.email_id, "snooze dropped after retries");
                        state.db.remove_snooze(&user, &account, &d.email_id)?;
                    } else {
                        state.db.retry_snooze(&user, &account, &d.email_id, backoff(now, d.attempts))?;
                    }
                }
            }
        }
    }

    let horizon = if scan_replies { i64::MAX } else { now };
    for d in state.db.due_reminders(horizon, BATCH)? {
        // Rows whose `until` passed are fired; later ones are only checked.
        let due = d.until <= now;
        match check_reminder(&sw, &d.user, &d.email_id, due).await {
            Ok(RemindOutcome::Pending) => {}
            Ok(o) => {
                match o {
                    RemindOutcome::Fired => rep.fired += 1,
                    _ => rep.cancelled += 1,
                }
                state.db.remove_reminder(&d.user, &d.email_id)?;
                tracing::info!(target: "worker", user = %d.user, outcome = ?o, "reminder resolved");
            }
            Err(e) => {
                rep.failed += 1;
                tracing::warn!(target: "worker", user = %d.user, error = %e.message, "reminder check failed");
                if due {
                    if d.attempts + 1 >= MAX_ATTEMPTS {
                        state.db.remove_reminder(&d.user, &d.email_id)?;
                    } else {
                        state.db.retry_reminder(&d.user, &d.email_id, backoff(now, d.attempts))?;
                    }
                }
            }
        }
    }
    Ok(rep)
}

/// Run `tick` every `WORKER_EVERY` for the life of the process.
pub fn spawn_worker(state: AppState) {
    tokio::spawn(async move {
        let mut every = tokio::time::interval(WORKER_EVERY);
        every.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut n: u64 = 0;
        loop {
            every.tick().await;
            n += 1;
            match tick_with(&state, db::now(), n.is_multiple_of(REPLY_SCAN_EVERY), n % DISCOVER_EVERY == 1).await {
                Ok(r) if r != TickReport::default() => {
                    tracing::info!(target: "worker", repaired = r.repaired, discovered = r.discovered, woken = r.woken, fired = r.fired, cancelled = r.cancelled, failed = r.failed, "mail worker pass");
                }
                Ok(_) => {}
                Err(e) => tracing::error!(target: "worker", error = %e.message, "mail worker pass failed"),
            }
            crate::operator_api::job_ran(&state.db, "mail_scheduler", Ok(()));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_and_times() {
        assert!(valid_id("eaaaaab"));
        assert!(valid_id("a-b_C9"));
        for bad in ["", "a b", "a/b", "é", &"a".repeat(256)] {
            assert!(!valid_id(bad), "{bad}");
        }
        assert_eq!(parse_time("2026-11-28T00:30:45Z"), Some(1_795_825_845));
        assert_eq!(parse_time("2026-11-28T02:30:45+02:00"), Some(1_795_825_845));
        assert_eq!(parse_time("2026-11-28"), None);
        assert_eq!(rfc3339(1_795_825_845), "2026-11-28T00:30:45Z");
    }

    #[test]
    fn until_bounds() {
        let now = 1_795_825_845;
        assert!(until_of("2026-11-28T00:30:00Z", now).is_ok(), "past is fine: wakes on the next pass");
        assert_eq!(until_of("2028-01-01T00:00:00Z", now).unwrap_err().code, "invalid_until");
        assert_eq!(until_of("tomorrow", now).unwrap_err().code, "invalid_until");
    }
}
