//! The admin console's API beyond the v1 user/DNS routes (see CONTRACT.md):
//! overview, people detail and lifecycle (suspend, aliases, quota, sign out,
//! reset two-step), CSV import, distribution groups (Stalwart mailing lists),
//! security policy, sign-in history, sessions, the audit log and reports.
//!
//! Same rules as `admin.rs`: cookie session, CSRF on writes, org admin only,
//! own domain only, every mutation audited.

use std::{
    collections::{BTreeSet, HashMap},
    sync::Mutex,
    time::{Duration, Instant},
};

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    response::Response,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::{
    admin::{self, audit, domain_of, in_scope, no_store, require_admin, scoped_account, user_json, valid_local_part, Admin, PeopleCtx},
    audit::format_utc,
    db, dns,
    error::ApiError,
    security::{self, TwoFactorPolicy},
    stalwart::ManagedAccount,
    AppState,
};

pub const CACHE_TTL: Duration = Duration::from_secs(5 * 60);
pub const MAX_IMPORT: usize = 100;
pub const MAX_GROUP_MEMBERS: usize = 500;
pub const MAX_ALIASES: usize = 20;
const MAIL: [&str; 2] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"];

/// Results that are expensive to compute (per-mailbox counts, live DNS).
#[derive(Default)]
pub struct Cache {
    mail: Mutex<HashMap<(String, i64), (Instant, Value)>>,
    dns: Mutex<HashMap<String, (Instant, Value)>>,
}

fn unprocessable(code: &'static str, msg: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, msg)
}

async fn people(state: &AppState, admin: &Admin) -> Result<Vec<ManagedAccount>, ApiError> {
    let mut users: Vec<ManagedAccount> =
        admin::stalwart(state).list_managed().await?.into_iter().filter(|a| in_scope(state, admin, a)).collect();
    users.sort_by(|a, b| a.email.cmp(&b.email));
    Ok(users)
}

/* ---------------- mail volume (real counts from each mailbox) ---------------- */

/// Per-day received and sent counts for every person on the domain, read
/// from their mailboxes with the master login. Days are UTC.
async fn mail_stats(state: &AppState, admin: &Admin, days: i64, fresh: bool) -> Result<Value, ApiError> {
    let key = (admin.domain.clone(), days);
    if !fresh {
        if let Some((at, v)) = state.console_cache.mail.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
            if at.elapsed() < CACHE_TTL {
                return Ok(v.clone());
            }
        }
    }
    let users = people(state, admin).await?;
    let now = db::now();
    let today = now - now.rem_euclid(86_400);
    let start = today - (days - 1) * 86_400;
    let jobs = users.iter().map(|u| user_mail_counts(state, &u.email, start, days));
    let results = futures_util::future::join_all(jobs).await;
    let mut received = vec![0i64; days as usize];
    let mut sent = vec![0i64; days as usize];
    let mut bounced = 0i64;
    let mut unavailable = 0;
    let mut per_user = Vec::new();
    for (u, r) in users.iter().zip(results) {
        match r {
            Ok((rec, snt, b)) => {
                for i in 0..days as usize {
                    received[i] += rec[i];
                    sent[i] += snt[i];
                }
                bounced += b;
                per_user.push(json!({"email": u.email, "received": rec.iter().sum::<i64>(), "sent": snt.iter().sum::<i64>()}));
            }
            Err(e) => {
                tracing::warn!(user = %u.email, error = %e.message, "mail counts unavailable");
                unavailable += 1;
            }
        }
    }
    let day_rows: Vec<Value> = (0..days as usize)
        .map(|i| {
            let d = start + i as i64 * 86_400;
            json!({"date": &format_utc(d.max(0) as u64)[..10], "received": received[i], "sent": sent[i]})
        })
        .collect();
    let v = json!({
        "days": day_rows,
        "totals": {"received": received.iter().sum::<i64>(), "sent": sent.iter().sum::<i64>(), "bounced": bounced},
        "users": per_user,
        "mailboxes": users.len(),
        "unavailable": unavailable,
        "generatedAt": format_utc(now.max(0) as u64),
    });
    state.console_cache.mail.lock().unwrap_or_else(|e| e.into_inner()).insert(key, (Instant::now(), v.clone()));
    Ok(v)
}

fn total(r: &[Value], id: &str) -> i64 {
    r.iter().find(|m| m.get(2).and_then(Value::as_str) == Some(id)).and_then(|m| m.pointer("/1/total")).and_then(Value::as_i64).unwrap_or(0)
}

async fn user_mail_counts(state: &AppState, email: &str, start: i64, days: i64) -> Result<(Vec<i64>, Vec<i64>, i64), ApiError> {
    let sw = admin::stalwart(state);
    let acct = sw.user_account(email).await?;
    let r = sw
        .user_call(email, &MAIL, json!([["Mailbox/get", {"accountId": acct, "properties": ["role"]}, "m"]]))
        .await?;
    let boxes = r.first().and_then(|m| m.pointer("/1/list")).and_then(Value::as_array).cloned().unwrap_or_default();
    let role = |want: &str| -> Vec<String> {
        boxes
            .iter()
            .filter(|b| b.get("role").and_then(Value::as_str) == Some(want))
            .filter_map(|b| b.get("id").and_then(Value::as_str).map(str::to_string))
            .collect()
    };
    let sent_ids = role("sent");
    let mut outgoing = sent_ids.clone();
    outgoing.extend(role("drafts"));
    let ts = |t: i64| format_utc(t.max(0) as u64);
    let mut calls = Vec::new();
    for i in 0..days {
        let (a, b) = (ts(start + i * 86_400), ts(start + (i + 1) * 86_400));
        calls.push(json!(["Email/query", {"accountId": acct, "filter": {"after": a, "before": b, "inMailboxOtherThan": outgoing}, "calculateTotal": true, "limit": 1}, format!("r{i}")]));
        if let Some(sent) = sent_ids.first() {
            calls.push(json!(["Email/query", {"accountId": acct, "filter": {"after": a, "before": b, "inMailbox": sent}, "calculateTotal": true, "limit": 1}, format!("s{i}")]));
        }
    }
    calls.push(json!(["Email/query", {"accountId": acct, "filter": {"operator": "AND", "conditions": [
        {"after": ts(start)},
        {"operator": "OR", "conditions": [{"from": "mailer-daemon"}, {"from": "postmaster"}]}
    ]}, "calculateTotal": true, "limit": 1}, "b"]));
    let r = sw.user_call(email, &MAIL, Value::Array(calls)).await?;
    let rec = (0..days).map(|i| total(&r, &format!("r{i}"))).collect();
    let snt = (0..days).map(|i| total(&r, &format!("s{i}"))).collect();
    Ok((rec, snt, total(&r, "b")))
}

async fn dns_cached(state: &AppState, domain: &str) -> Result<Value, ApiError> {
    if let Some((at, v)) = state.console_cache.dns.lock().unwrap_or_else(|e| e.into_inner()).get(domain) {
        if at.elapsed() < CACHE_TTL {
            return Ok(v.clone());
        }
    }
    let Some(zone) = admin::stalwart(state).domain_zone(domain).await? else {
        return Ok(json!({"records": [], "ok": 0, "total": 0}));
    };
    let mut records = dns::wanted_records(&zone, domain);
    dns::check_all(&mut records).await;
    let records = serde_json::to_value(&records).unwrap_or(Value::Null);
    let list = records.as_array().cloned().unwrap_or_default();
    let ok = list.iter().filter(|r| r.get("status").and_then(Value::as_str) == Some("ok")).count();
    let v = json!({"records": list, "ok": ok, "total": list.len(), "checkedAt": format_utc(db::now().max(0) as u64)});
    state.console_cache.dns.lock().unwrap_or_else(|e| e.into_inner()).insert(domain.to_string(), (Instant::now(), v.clone()));
    Ok(v)
}

fn q_bool(q: &HashMap<String, String>, k: &str) -> bool {
    q.get(k).is_some_and(|v| v == "1" || v == "true")
}

/// `GET /api/v1/admin/overview`
pub async fn overview(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let users = people(&state, &admin).await?;
    let ctx = PeopleCtx::load_all(&state, &crate::domains_setup::workspace_domains(&state, &admin.domain))?;
    let sw = admin::stalwart(&state);
    let lists = sw.lists().await?;
    let groups = lists.iter().filter(|l| list_domain(l) == admin.domain).count();
    let shared = sw.principals().await?.iter().filter(|p| p.kind == "Group" && domain_of(&p.email) == admin.domain).count();
    let (mail, dnsv) = tokio::join!(mail_stats(&state, &admin, 7, q_bool(&q, "refresh")), dns_cached(&state, &admin.domain));
    let policy = security::two_factor_policy(&state, &admin.domain)?;
    let required = |e: &str| match policy {
        TwoFactorPolicy::Off => false,
        TwoFactorPolicy::Admins => security::is_org_admin(&state, e),
        TwoFactorPolicy::Everyone => true,
    };
    let without: Vec<&str> = users.iter().filter(|u| !ctx.two_factor.contains(&u.email)).map(|u| u.email.as_str()).collect();
    let required_without: Vec<&str> = without.iter().copied().filter(|e| required(e)).collect();
    let near: Vec<Value> = users
        .iter()
        .filter_map(|u| match (u.used_bytes, u.quota_bytes) {
            (Some(used), Some(quota)) if quota > 0 && used * 10 >= quota * 9 => {
                Some(json!({"id": u.id, "email": u.email, "usedBytes": used, "quotaBytes": quota}))
            }
            _ => None,
        })
        .collect();
    let used: u64 = users.iter().filter_map(|u| u.used_bytes).sum();
    let quota: u64 = users.iter().filter_map(|u| u.quota_bytes).sum();
    let unlimited = users.iter().filter(|u| u.quota_bytes.is_none()).count();
    let suspended = users.iter().filter(|u| ctx.suspended.contains(&u.email)).count();
    let admins = users.iter().filter(|u| security::is_org_admin(&state, &u.email)).count();
    Ok(Json(json!({
        "domain": admin.domain,
        "domains": crate::domains_setup::workspace_domains(&state, &admin.domain).len(),
        "users": {"total": users.len(), "active": users.len() - suspended, "suspended": suspended, "admins": admins,
                  "twoFactor": users.len() - without.len()},
        "storage": {"usedBytes": used, "quotaBytes": quota, "unlimited": unlimited},
        "groups": groups,
        "sharedInboxes": shared,
        "mail": mail.unwrap_or_else(|e| json!({"error": e.message})),
        "dns": dnsv.unwrap_or_else(|e| json!({"error": e.message, "records": []})),
        "twoFactorPolicy": policy.as_str(),
        "requiredWithoutTwoFactor": required_without,
        "nearQuota": near,
        "deliverability": {"regressions": crate::deliverability::regressions(&state, &admin.domain)?},
        "dmarcCollecting": crate::dmarc::mailbox_for(&state, &admin.domain)?.is_some(),
    })))
}

/* ---------------- people ---------------- */

async fn user_groups(state: &AppState, email: &str, domain: &str) -> Result<(Vec<Value>, Vec<Value>), ApiError> {
    let sw = admin::stalwart(state);
    let lists = sw
        .lists()
        .await?
        .into_iter()
        .filter(|l| list_domain(l) == domain && list_members(l).iter().any(|m| m == email))
        .map(|l| group_json(&l))
        .collect();
    let all = sw.principals().await?;
    let me = all.iter().find(|p| p.email == email);
    let shared = all
        .iter()
        .filter(|g| g.kind == "Group" && domain_of(&g.email) == domain && me.is_some_and(|m| m.groups.contains(&g.id)))
        .map(|g| json!({"id": g.id, "email": g.email, "name": g.description.clone().unwrap_or_else(|| g.email.clone())}))
        .collect();
    Ok((lists, shared))
}

/// `GET /api/v1/admin/users/{id}`: everything the user detail page shows.
pub async fn user_detail(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let a = scoped_account(&state, &admin, &id).await?;
    let ctx = PeopleCtx::load_all(&state, &crate::domains_setup::workspace_domains(&state, &admin.domain))?;
    let mut v = user_json(&state, &a, &ctx);
    let (groups, shared) = user_groups(&state, &a.email, &admin.domain).await?;
    let sessions = state.sessions.list(|e| e == a.email);
    let signins = state.db.signins(&a.email, &admin.domain, 0, 20)?;
    v["groups"] = json!(groups);
    v["sharedInboxes"] = json!(shared);
    v["sessions"] = Value::Array(sessions.iter().map(|s| security::session_json(s, None)).collect());
    v["signins"] = Value::Array(signins.iter().map(security::signin_json).collect());
    v["twoFactorRequired"] = json!(security::two_factor_required(&state, &a.email)?);
    v["isYou"] = json!(a.email == admin.email);
    Ok(Json(v))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PatchUser {
    #[serde(default)]
    name: Option<String>,
    /// Bytes; `null` removes the limit. Absent leaves it unchanged.
    #[serde(default, deserialize_with = "some_value")]
    quota_bytes: Option<Value>,
}

fn some_value<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    Value::deserialize(d).map(Some)
}

/// `PATCH /api/v1/admin/users/{id} {name?, quotaBytes?}`
pub async fn patch_user(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let p: PatchUser = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"name\"?,\"quotaBytes\"?}"))?;
    let mut target = id.clone();
    let result = async {
        let a = scoped_account(&state, &admin, &id).await?;
        target = a.email.clone();
        let mut patch = Map::new();
        if let Some(n) = &p.name {
            let n = n.trim();
            if n.is_empty() || n.chars().count() > 128 {
                return Err(unprocessable("invalid_name", "names are 1-128 characters"));
            }
            patch.insert("description".into(), json!(n));
        }
        match &p.quota_bytes {
            None => {}
            Some(Value::Null) => {
                patch.insert("quotas/maxDiskQuota".into(), Value::Null);
            }
            Some(v) => {
                let q = v.as_u64().filter(|q| *q >= 1024 * 1024).ok_or_else(|| unprocessable("invalid_quota", "quota is a number of bytes, at least 1 MB"))?;
                patch.insert("quotas/maxDiskQuota".into(), json!(q));
            }
        }
        if patch.is_empty() {
            return Err(ApiError::bad_request("nothing to change"));
        }
        admin::stalwart(&state).patch_account(&a.id, Value::Object(patch)).await?;
        state.directory.invalidate(&admin.domain);
        let a = scoped_account(&state, &admin, &id).await?;
        Ok(user_json(&state, &a, &PeopleCtx::load_all(&state, &crate::domains_setup::workspace_domains(&state, &admin.domain))?))
    }
    .await;
    audit(&state, &admin, "user.update", &target, result.as_ref().map(|_| ()));
    result.map(Json)
}

#[derive(Deserialize)]
struct AliasesBody {
    aliases: Vec<String>,
}

/// `PUT /api/v1/admin/users/{id}/aliases {aliases: ["sales" | "sales@domain"]}`
pub async fn set_aliases(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let AliasesBody { aliases } = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"aliases\":[…]}"))?;
    let mut target = id.clone();
    let result = async {
        let a = scoped_account(&state, &admin, &id).await?;
        target = a.email.clone();
        if aliases.len() > MAX_ALIASES {
            return Err(unprocessable("too_many_aliases", "at most 20 aliases"));
        }
        let mut locals = BTreeSet::new();
        for raw in &aliases {
            let raw = raw.trim().to_ascii_lowercase();
            let local = match raw.rsplit_once('@') {
                Some((l, d)) if d == admin.domain => l.to_string(),
                Some(_) => return Err(unprocessable("wrong_domain", format!("aliases must be on {}", admin.domain))),
                None => raw.clone(),
            };
            if !valid_local_part(&local) {
                return Err(unprocessable("invalid_local_part", format!("{local} is not a valid address")));
            }
            locals.insert(local);
        }
        // An alias must not be someone else's address, alias or group.
        let sw = admin::stalwart(&state);
        let taken: BTreeSet<String> = {
            let mut t: BTreeSet<String> = sw.principals().await?.into_iter().filter(|p| p.id != a.id).map(|p| p.email).collect();
            for u in sw.list_managed().await?.into_iter().filter(|u| u.id != a.id) {
                let d = domain_of(&u.email).to_string();
                t.extend(u.aliases.iter().map(|l| format!("{l}@{d}")));
            }
            t.extend(sw.lists().await?.iter().filter_map(|l| l.get("emailAddress").and_then(Value::as_str)).map(str::to_ascii_lowercase));
            t
        };
        for l in &locals {
            let full = format!("{l}@{}", admin.domain);
            if taken.contains(&full) || full == a.email {
                return Err(ApiError::new(StatusCode::CONFLICT, "already_exists", format!("{full} is already in use")));
            }
        }
        let domain_id = sw.ensure_domain(&admin.domain).await?;
        let map: Map<String, Value> = locals
            .iter()
            .enumerate()
            .map(|(i, l)| (i.to_string(), json!({"name": l, "domainId": domain_id, "enable": true})))
            .collect();
        sw.patch_account(&a.id, json!({"aliases": map})).await?;
        let a = scoped_account(&state, &admin, &id).await?;
        Ok(user_json(&state, &a, &PeopleCtx::load_all(&state, &crate::domains_setup::workspace_domains(&state, &admin.domain))?))
    }
    .await;
    audit(&state, &admin, "user.aliases", &target, result.as_ref().map(|_| ()));
    result.map(Json)
}

async fn lifecycle(state: &AppState, admin: &Admin, id: &str, action: &'static str) -> Result<(String, Value), ApiError> {
    let a = scoped_account(state, admin, id).await?;
    let email = a.email.clone();
    let mut out = json!({});
    match action {
        "user.suspend" | "user.unsuspend" => {
            let on = action == "user.suspend";
            if on && email == admin.email {
                return Err(ApiError::new(StatusCode::BAD_REQUEST, "cannot_suspend_self", "you cannot suspend your own account"));
            }
            let was = state.db.suspended(&email)?;
            state.db.set_suspended(&email, on, &admin.email, db::now())?;
            if let Err(e) = security::sync_credentials(state, &email).await {
                state.db.set_suspended(&email, was, &admin.email, db::now())?;
                return Err(e);
            }
            if on {
                out["signedOut"] = json!(state.sessions.remove_by_email(&email));
            }
        }
        "user.sign_out" => {
            out["signedOut"] = json!(state.sessions.remove_by_email(&email));
        }
        "user.reset_2fa" => {
            if !security::two_factor_on(state, &email)? {
                return Err(unprocessable("not_enabled", "this person does not use two-step sign-in"));
            }
            state.db.mfa_clear(&email)?;
            security::sync_credentials(state, &email).await?;
            out["signedOut"] = json!(state.sessions.remove_by_email(&email));
        }
        _ => unreachable!("known actions only"),
    }
    Ok((email, out))
}

async fn run_lifecycle(state: AppState, method: Method, headers: HeaderMap, id: String, action: &'static str) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let r = lifecycle(&state, &admin, &id, action).await;
    let target = r.as_ref().map_or(id.clone(), |(e, _)| e.clone());
    audit(&state, &admin, action, &target, r.as_ref().map(|_| ()));
    r.map(|(_, v)| Json(v))
}

/// `POST /api/v1/admin/users/{id}/suspend`: blocks web sign-in, the
/// password and every app password in Stalwart, and ends all sessions.
/// Mail keeps arriving.
pub async fn suspend(State(s): State<AppState>, m: Method, h: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    run_lifecycle(s, m, h, id, "user.suspend").await
}
/// `POST /api/v1/admin/users/{id}/unsuspend`
pub async fn unsuspend(State(s): State<AppState>, m: Method, h: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    run_lifecycle(s, m, h, id, "user.unsuspend").await
}
/// `POST /api/v1/admin/users/{id}/sign-out`: end every web session.
pub async fn sign_out(State(s): State<AppState>, m: Method, h: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    run_lifecycle(s, m, h, id, "user.sign_out").await
}
/// `POST /api/v1/admin/users/{id}/reset-2fa`: for a lost phone.
pub async fn reset_two_factor(State(s): State<AppState>, m: Method, h: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    run_lifecycle(s, m, h, id, "user.reset_2fa").await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImportRow {
    local_part: String,
    #[serde(default)]
    name: Option<String>,
}

#[derive(Deserialize)]
struct ImportBody {
    users: Vec<ImportRow>,
}

/// `POST /api/v1/admin/users/import {users: [{localPart, name}]}` (≤ 100):
/// creates each with a temporary password; per-row results.
pub async fn import(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let ImportBody { users } = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"users\":[{\"localPart\",\"name\"}]}"))?;
    if users.is_empty() || users.len() > MAX_IMPORT {
        return Err(unprocessable("invalid_batch", "import 1-100 people at a time"));
    }
    let mut out = Vec::new();
    for row in users {
        let local = row.local_part.trim().to_ascii_lowercase();
        let email = format!("{local}@{}", admin.domain);
        let r = admin::create_inner(&state, &admin, &local, row.name.as_deref().map(str::trim)).await;
        audit(&state, &admin, "user.create", &email, r.as_ref().map(|_| ()));
        if r.is_ok() {
            admin::mark_new_user(&state, &email);
        }
        out.push(match r {
            Ok((a, pw)) => json!({"email": a.email, "id": a.id, "status": "created", "tempPassword": pw.as_str()}),
            Err(e) => json!({"email": email, "status": e.code, "message": e.message}),
        });
    }
    state.directory.invalidate(&admin.domain);
    Ok(no_store(StatusCode::OK, json!({"results": out})))
}

/* ---------------- distribution groups (Stalwart mailing lists) ---------------- */

fn list_domain(l: &Value) -> String {
    l.get("emailAddress").and_then(Value::as_str).map(|e| domain_of(&e.to_ascii_lowercase()).to_string()).unwrap_or_default()
}

fn list_members(l: &Value) -> Vec<String> {
    let mut m: Vec<String> = l
        .get("recipients")
        .and_then(Value::as_object)
        .map(|o| o.iter().filter(|(_, on)| on.as_bool() != Some(false)).map(|(k, _)| k.to_ascii_lowercase()).collect())
        .unwrap_or_default();
    m.sort();
    m
}

fn group_json(l: &Value) -> Value {
    let email = l.get("emailAddress").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
    let local = email.split('@').next().unwrap_or("").to_string();
    json!({
        "id": l.get("id"),
        "email": email,
        "name": l.get("description").and_then(Value::as_str).filter(|s| !s.is_empty()).unwrap_or(&local),
        "members": list_members(l),
    })
}

fn valid_email(e: &str) -> bool {
    let Some((l, d)) = e.split_once('@') else { return false };
    !l.is_empty() && l.len() <= 64 && d.contains('.') && !d.starts_with('.') && !d.ends_with('.') && !e.contains(char::is_whitespace) && !d.contains('@') && e.len() <= 254
}

fn clean_members(members: &[String]) -> Result<Vec<String>, ApiError> {
    if members.len() > MAX_GROUP_MEMBERS {
        return Err(unprocessable("too_many_members", "at most 500 members"));
    }
    let mut out = BTreeSet::new();
    for m in members {
        let m = m.trim().to_ascii_lowercase();
        if !valid_email(&m) {
            return Err(unprocessable("invalid_member", format!("{m} is not an email address")));
        }
        out.insert(m);
    }
    Ok(out.into_iter().collect())
}

async fn scoped_list(state: &AppState, admin: &Admin, id: &str) -> Result<Value, ApiError> {
    admin::stalwart(state)
        .lists()
        .await?
        .into_iter()
        .find(|l| l.get("id").and_then(Value::as_str) == Some(id) && list_domain(l) == admin.domain)
        .ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such group"))
}

/// `GET /api/v1/admin/groups`
pub async fn groups(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let mut l: Vec<Value> = admin::stalwart(&state).lists().await?.iter().filter(|l| list_domain(l) == admin.domain).map(group_json).collect();
    l.sort_by(|a, b| a["email"].as_str().cmp(&b["email"].as_str()));
    Ok(Json(Value::Array(l)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewGroup {
    local_part: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    members: Vec<String>,
}

/// `POST /api/v1/admin/groups {localPart, name, members}` → 201
pub async fn create_group(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let NewGroup { local_part, name, members } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"localPart\",\"name\",\"members\"}"))?;
    let local = local_part.trim().to_ascii_lowercase();
    let email = format!("{local}@{}", admin.domain);
    let result = async {
        if !valid_local_part(&local) {
            return Err(unprocessable("invalid_local_part", "use 1-64 characters from a-z 0-9 . _ - with no leading or trailing dot"));
        }
        let name = name.as_deref().map(str::trim).unwrap_or("").to_string();
        if name.chars().count() > 128 {
            return Err(unprocessable("invalid_name", "name is too long"));
        }
        let members = clean_members(&members)?;
        let sw = admin::stalwart(&state);
        let taken = sw.principals().await?.iter().any(|p| p.email == email)
            || sw.list_managed().await?.iter().any(|u| u.aliases.iter().any(|a| format!("{a}@{}", admin.domain) == email))
            || sw.lists().await?.iter().any(|l| l.get("emailAddress").and_then(Value::as_str).is_some_and(|e| e.eq_ignore_ascii_case(&email)));
        if taken {
            return Err(ApiError::new(StatusCode::CONFLICT, "already_exists", "that address is already taken"));
        }
        let id = sw.create_list(&local, &admin.domain, &name, &members).await?;
        Ok(group_json(&scoped_list(&state, &admin, &id).await?))
    }
    .await;
    audit(&state, &admin, "group.create", &email, result.as_ref().map(|_| ()));
    result.map(|v| (StatusCode::CREATED, Json(v)))
}

#[derive(Deserialize)]
struct PatchGroup {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    members: Option<Vec<String>>,
}

/// `PUT /api/v1/admin/groups/{id} {name?, members?}`
pub async fn update_group(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let p: PatchGroup = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"name\"?,\"members\"?}"))?;
    let mut target = id.clone();
    let result = async {
        let l = scoped_list(&state, &admin, &id).await?;
        target = group_json(&l)["email"].as_str().unwrap_or("").to_string();
        let mut patch = Map::new();
        if let Some(n) = &p.name {
            if n.trim().chars().count() > 128 {
                return Err(unprocessable("invalid_name", "name is too long"));
            }
            patch.insert("description".into(), json!(n.trim()));
        }
        if let Some(m) = &p.members {
            let rec: Map<String, Value> = clean_members(m)?.into_iter().map(|e| (e, json!(true))).collect();
            patch.insert("recipients".into(), Value::Object(rec));
        }
        if patch.is_empty() {
            return Err(ApiError::bad_request("nothing to change"));
        }
        admin::stalwart(&state).update_list(&id, Value::Object(patch)).await?;
        Ok(group_json(&scoped_list(&state, &admin, &id).await?))
    }
    .await;
    audit(&state, &admin, "group.update", &target, result.as_ref().map(|_| ()));
    result.map(Json)
}

/// `DELETE /api/v1/admin/groups/{id}` with `x-fllare-confirm: <address>`
pub async fn delete_group(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let confirm = headers.get(admin::CONFIRM_HEADER).and_then(|v| v.to_str().ok()).map(|v| v.trim().to_ascii_lowercase());
    let mut target = id.clone();
    let result = async {
        let l = scoped_list(&state, &admin, &id).await?;
        let email = group_json(&l)["email"].as_str().unwrap_or("").to_string();
        target = email.clone();
        if confirm.as_deref() != Some(email.as_str()) {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "confirm_mismatch", "x-fllare-confirm must be the group address"));
        }
        admin::stalwart(&state).delete_list(&id).await
    }
    .await;
    audit(&state, &admin, "group.delete", &target, result.as_ref().copied());
    result.map(|()| StatusCode::NO_CONTENT)
}

/* ---------------- security policy, sign-ins, sessions ---------------- */

/// `GET /api/v1/admin/security`
pub async fn security_get(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let users = people(&state, &admin).await?;
    let ctx = PeopleCtx::load_all(&state, &crate::domains_setup::workspace_domains(&state, &admin.domain))?;
    let without: Vec<&str> = users.iter().filter(|u| !ctx.two_factor.contains(&u.email)).map(|u| u.email.as_str()).collect();
    Ok(Json(json!({
        "twoFactor": security::two_factor_policy(&state, &admin.domain)?.as_str(),
        "minPasswordLength": security::min_password(&state, &admin.domain)?,
        "available": state.keys.is_some(),
        "protectsMailApps": !state.config.gateway_egress.is_empty(),
        "people": users.len(),
        "withoutTwoFactor": without,
        "adminsWithoutTwoFactor": without.iter().filter(|e| security::is_org_admin(&state, e)).collect::<Vec<_>>(),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SecurityBody {
    #[serde(default)]
    two_factor: Option<String>,
    #[serde(default)]
    min_password_length: Option<usize>,
}

/// `PUT /api/v1/admin/security {twoFactor?, minPasswordLength?}`. The
/// two-step rule applies at each person's next sign-in.
pub async fn security_put(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: SecurityBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"twoFactor\"?,\"minPasswordLength\"?}"))?;
    if let Some(p) = &b.two_factor {
        let r = (|| {
            let policy = TwoFactorPolicy::parse(p).ok_or_else(|| unprocessable("invalid_policy", "use off, admins or everyone"))?;
            if policy != TwoFactorPolicy::Off && state.keys.is_none() {
                return Err(ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "secret_key_missing", "two-step sign-in needs FLLARE_SECRET_KEY on the server"));
            }
            state.db.set_org_setting(&admin.domain, security::KEY_TWO_FACTOR, policy.as_str(), &admin.email, db::now())
        })();
        audit(&state, &admin, "security.two_factor_policy", &format!("{}: {p}", admin.domain), r.as_ref().copied());
        r?;
    }
    if let Some(n) = b.min_password_length {
        let r = if (8..=128).contains(&n) {
            state.db.set_org_setting(&admin.domain, security::KEY_MIN_PASSWORD, &n.to_string(), &admin.email, db::now())
        } else {
            Err(unprocessable("invalid_length", "minimum length is 8-128 characters"))
        };
        audit(&state, &admin, "security.password_policy", &format!("{}: min {n}", admin.domain), r.as_ref().copied());
        r?;
    }
    security_get(State(state), Method::GET, headers).await
}

/// `GET /api/v1/admin/signins?email=&days=30`
pub async fn signins(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let email = q.get("email").map(|e| e.trim().to_ascii_lowercase()).unwrap_or_default();
    if !email.is_empty() && domain_of(&email) != admin.domain {
        return Ok(Json(json!([])));
    }
    let days: i64 = q.get("days").and_then(|d| d.parse().ok()).unwrap_or(30).clamp(1, 365);
    let list = state.db.signins(&email, &admin.domain, db::now() - days * 86_400, 500)?;
    Ok(Json(Value::Array(list.iter().map(security::signin_json).collect())))
}

/// `GET /api/v1/admin/sessions`: every live web session on the domain.
pub async fn sessions(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let mine = crate::session::cookie_from_headers(&headers).and_then(|id| state.sessions.handle_of(id));
    let list = state.sessions.list(|e| domain_of(e) == admin.domain);
    Ok(Json(Value::Array(list.iter().map(|s| security::session_json(s, mine.as_deref())).collect())))
}

/// `DELETE /api/v1/admin/sessions/{id}`
pub async fn revoke_session(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(handle): Path<String>) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let gone = state.sessions.remove_handle(&handle, |e| domain_of(e) == admin.domain);
    let r = gone.clone().ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such session"));
    audit(&state, &admin, "session.revoke", gone.as_deref().unwrap_or(&handle), r.as_ref().map(|_| ()));
    r.map(|_| StatusCode::NO_CONTENT)
}

/* ---------------- storage defaults ---------------- */

pub const KEY_DEFAULT_QUOTA: &str = "storage.default_quota";
/// 15 GiB per mailbox unless the organisation chooses otherwise.
pub const DEFAULT_QUOTA: u64 = 15 * 1024 * 1024 * 1024;

pub fn default_quota(state: &AppState, domain: &str) -> Result<u64, ApiError> {
    Ok(state.db.org_setting(domain, KEY_DEFAULT_QUOTA)?.and_then(|v| v.parse().ok()).unwrap_or(DEFAULT_QUOTA))
}

/// `GET /api/v1/admin/storage` → `{defaultQuotaBytes, withoutLimit: [email]}`
pub async fn storage_get(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let users = people(&state, &admin).await?;
    let without: Vec<&str> = users.iter().filter(|u| u.quota_bytes.is_none()).map(|u| u.email.as_str()).collect();
    Ok(Json(json!({"defaultQuotaBytes": default_quota(&state, &admin.domain)?, "withoutLimit": without})))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StorageBody {
    #[serde(default)]
    default_quota_bytes: Option<u64>,
    /// Give everyone without a limit the default now.
    #[serde(default)]
    apply_to_unlimited: bool,
}

/// `PUT /api/v1/admin/storage {defaultQuotaBytes?, applyToUnlimited?}`.
/// New people always get the default.
pub async fn storage_put(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: StorageBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"defaultQuotaBytes\"?,\"applyToUnlimited\"?}"))?;
    if let Some(q) = b.default_quota_bytes {
        let r = if (100 * 1024 * 1024..=10 * 1024u64.pow(4)).contains(&q) {
            state.db.set_org_setting(&admin.domain, KEY_DEFAULT_QUOTA, &q.to_string(), &admin.email, db::now())
        } else {
            Err(unprocessable("invalid_quota", "the default is between 100 MB and 10 TB"))
        };
        audit(&state, &admin, "storage.default_quota", &format!("{}: {q}", admin.domain), r.as_ref().copied());
        r?;
    }
    if b.apply_to_unlimited {
        let q = default_quota(&state, &admin.domain)?;
        let sw = admin::stalwart(&state);
        let mut updates = Map::new();
        for u in people(&state, &admin).await?.iter().filter(|u| u.quota_bytes.is_none()) {
            updates.insert(u.id.clone(), json!({"quotas/maxDiskQuota": q}));
        }
        let n = updates.len();
        let r = sw.update_accounts(Value::Object(updates)).await;
        audit(&state, &admin, "storage.apply_default", &format!("{}: {n} people", admin.domain), r.as_ref().copied());
        r?;
    }
    storage_get(State(state), Method::GET, headers).await
}

/* ---------------- audit log ---------------- */

/// `GET /api/v1/admin/audit?actor=&action=&target=&from=&to=&before=&limit=`
/// (`from`/`to` are Unix seconds; `before` is the cursor from `nextBefore`).
pub async fn audit_log(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let s = |k: &str| q.get(k).map(|v| v.trim().to_string()).unwrap_or_default();
    let n = |k: &str| q.get(k).and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
    let limit = q.get("limit").and_then(|v| v.parse().ok()).unwrap_or(100);
    let f = db::AuditFilter { actor: s("actor"), action: s("action"), target: s("target"), from: n("from"), to: n("to"), before: n("before"), limit, domain: admin.domain.clone(), workspace: admin.workspace.clone() };
    let events = state.db.audit(&f)?;
    let next = if events.len() as i64 >= f.limit.clamp(1, 500) { events.last().map(|e| e.id) } else { None };
    Ok(Json(json!({
        "events": events.iter().map(|e| json!({
            "id": e.id, "at": format_utc(e.ts.max(0) as u64), "actor": e.actor, "action": e.action,
            "target": e.target, "result": e.result, "ip": e.ip,
        })).collect::<Vec<_>>(),
        "actions": state.db.audit_actions(&admin.domain, &admin.workspace)?,
        "nextBefore": next,
    })))
}

/* ---------------- reports ---------------- */

/// `GET /api/v1/admin/reports?days=7|14|30&refresh=1`
pub async fn reports(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let days: i64 = q.get("days").and_then(|d| d.parse().ok()).filter(|d| matches!(d, 7 | 14 | 30)).unwrap_or(7);
    let users = people(&state, &admin).await?;
    let mut storage: Vec<Value> = users
        .iter()
        .map(|u| json!({"id": u.id, "email": u.email, "name": u.display_name.clone().unwrap_or_else(|| u.email.clone()), "usedBytes": u.used_bytes.unwrap_or(0), "quotaBytes": u.quota_bytes}))
        .collect();
    storage.sort_by(|a, b| b["usedBytes"].as_u64().cmp(&a["usedBytes"].as_u64()));
    let mail = mail_stats(&state, &admin, days, q_bool(&q, "refresh")).await?;
    let signins = state.db.signins("", &admin.domain, db::now() - days * 86_400, 1000)?;
    let ok = signins.iter().filter(|s| s.result == "ok").count();
    Ok(Json(json!({
        "days": days,
        "mail": mail,
        "storage": storage,
        "signins": {"ok": ok, "failed": signins.len() - ok},
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn member_addresses() {
        assert!(valid_email("a@b.co"));
        for bad in ["", "a", "a@b", "@b.co", "a b@c.d", "a@.b", "a@b.", "a@b@c.d"] {
            assert!(!valid_email(bad), "{bad}");
        }
        assert_eq!(clean_members(&[" B@x.io ".into(), "b@x.io".into(), "a@x.io".into()]).unwrap(), vec!["a@x.io", "b@x.io"]);
        assert!(clean_members(&["nope".into()]).is_err());
    }

    #[test]
    fn group_json_shape() {
        let l = json!({"id": "b", "emailAddress": "Team@x.io", "description": "", "recipients": {"z@x.io": true, "a@x.io": true}});
        assert_eq!(group_json(&l), json!({"id": "b", "email": "team@x.io", "name": "team", "members": ["a@x.io", "z@x.io"]}));
    }
}
