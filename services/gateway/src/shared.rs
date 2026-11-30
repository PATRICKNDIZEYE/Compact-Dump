//! Shared inboxes (support@, sales@ …), see CONTRACT.md.
//!
//! A shared inbox is a Stalwart **Group** principal with its own address and
//! mailbox. Users become members through their `memberGroupIds`; Stalwart then
//! lists the group as an extra, non-personal JMAP account in each member's
//! session, with full mail and submission rights and the group's identity, so
//! members read and send from it through the normal `/jmap/` proxy.
//!
//! The gateway adds what Stalwart has no model for:
//! - admin endpoints to create, list, re-member and delete shared inboxes
//!   (`/api/v1/admin/shared-inboxes`);
//! - per-thread assignment (SQLite) and Open/Done status (JMAP keywords
//!   `$fllare_open` / `$fllare_done` on every email of the thread, written
//!   with the member's own credentials), plus internal notes (SQLite), under
//!   `/api/v1/shared/{accountId}/…`. A thread with no `$fllare_done` on its
//!   newest email counts as open, so a new reply reopens a Done thread.
//!
//! Members are authorised by their own JMAP session: the account must appear
//! there as a non-personal account. Anything else is a 404.

use std::collections::BTreeSet;

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};

use crate::{
    admin::{self, domain_of, require_admin, valid_local_part, Admin},
    auth::{jmap_session, require_session},
    db,
    error::ApiError,
    mailjobs::valid_id,
    session::Credentials,
    stalwart::Principal,
    AppState,
};

pub const KW_OPEN: &str = "$fllare_open";
pub const KW_DONE: &str = "$fllare_done";
pub const MAX_NOTE_CHARS: usize = 4000;
pub const MAX_NOTES_PER_THREAD: i64 = 500;
pub const MAX_MEMBERS: usize = 200;

const MAIL: [&str; 2] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"];

fn not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such shared inbox")
}

fn unprocessable(code: &'static str, msg: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, msg)
}

/// A plain user the admin API may manage (same rule as `admin::is_hidden`).
fn plain_user(state: &AppState, p: &Principal) -> bool {
    let local = p.email.rsplit_once('@').map_or("", |(l, _)| l);
    p.kind == "User"
        && !p.privileged
        && !p.email.eq_ignore_ascii_case(&state.config.admin_user)
        && !local.eq_ignore_ascii_case(&state.config.admin_user)
}

fn members_of<'a>(state: &AppState, all: &'a [Principal], gid: &str) -> Vec<&'a Principal> {
    let mut m: Vec<&Principal> = all.iter().filter(|p| plain_user(state, p) && p.groups.iter().any(|g| g == gid)).collect();
    m.sort_by(|a, b| a.email.cmp(&b.email));
    m
}

fn inbox_json(state: &AppState, all: &[Principal], g: &Principal) -> Value {
    let local = g.email.rsplit_once('@').map_or(g.email.as_str(), |(l, _)| l);
    json!({
        "id": g.id,
        "email": g.email,
        "name": g.description.as_deref().unwrap_or(local),
        "members": members_of(state, all, &g.id).iter().map(|p| p.email.clone()).collect::<Vec<_>>(),
    })
}

fn scoped_group<'a>(all: &'a [Principal], admin: &Admin, id: &str) -> Result<&'a Principal, ApiError> {
    all.iter()
        .find(|p| p.id == id && p.kind == "Group" && domain_of(&p.email) == admin.domain)
        .ok_or_else(not_found)
}

/// Resolve member emails to in-scope user ids, or 422 naming the first
/// unknown address.
fn resolve_members(state: &AppState, all: &[Principal], admin: &Admin, emails: &[String]) -> Result<BTreeSet<String>, ApiError> {
    if emails.len() > MAX_MEMBERS {
        return Err(unprocessable("too_many_members", "at most 200 members"));
    }
    let mut ids = BTreeSet::new();
    for e in emails {
        let e = e.trim().to_ascii_lowercase();
        let p = all
            .iter()
            .find(|p| p.email == e && plain_user(state, p) && domain_of(&p.email) == admin.domain)
            .ok_or_else(|| unprocessable("unknown_member", format!("{e} is not a user in this workspace")))?;
        ids.insert(p.id.clone());
    }
    Ok(ids)
}

/// Make exactly `want` (user ids) the members of group `gid`.
async fn apply_members(state: &AppState, all: &[Principal], gid: &str, want: &BTreeSet<String>) -> Result<(), ApiError> {
    let have: BTreeSet<String> = members_of(state, all, gid).iter().map(|p| p.id.clone()).collect();
    let mut updates = Map::new();
    for id in want.difference(&have) {
        updates.insert(id.clone(), json!({ format!("memberGroupIds/{gid}"): true }));
    }
    for id in have.difference(want) {
        updates.insert(id.clone(), json!({ format!("memberGroupIds/{gid}"): null }));
    }
    admin::stalwart(state).update_accounts(Value::Object(updates)).await
}

/* ---------------- admin ---------------- */

/// `GET /api/v1/admin/shared-inboxes`
pub async fn admin_list(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let all = admin::stalwart(&state).principals().await?;
    let mut groups: Vec<&Principal> =
        all.iter().filter(|p| p.kind == "Group" && domain_of(&p.email) == admin.domain).collect();
    groups.sort_by(|a, b| a.email.cmp(&b.email));
    Ok(Json(Value::Array(groups.iter().map(|g| inbox_json(&state, &all, g)).collect())))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateBody {
    local_part: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    members: Vec<String>,
}

/// `POST /api/v1/admin/shared-inboxes {localPart, name, members[]}`
pub async fn admin_create(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Result<impl IntoResponse, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let CreateBody { local_part, name, members } = serde_json::from_slice(&body)
        .map_err(|_| ApiError::bad_request("expected {\"localPart\",\"name\",\"members\"}"))?;
    let email = format!("{local_part}@{}", admin.domain);
    let result = async {
        if !valid_local_part(&local_part) {
            return Err(unprocessable("invalid_local_part", "use 1-64 characters from a-z 0-9 . _ - with no leading or trailing dot"));
        }
        let name = name.as_deref().map(str::trim).unwrap_or("").to_string();
        if name.chars().count() > 128 {
            return Err(unprocessable("invalid_name", "name is too long"));
        }
        let sw = admin::stalwart(&state);
        let all = sw.principals().await?;
        if all.iter().any(|p| p.email == email) {
            return Err(ApiError::new(StatusCode::CONFLICT, "already_exists", "that address is already taken"));
        }
        let want = resolve_members(&state, &all, &admin, &members)?;
        let gid = sw.create_group(&email, &name).await?;
        if let Err(e) = apply_members(&state, &all, &gid, &want).await {
            // Do not leave a half-made inbox behind.
            let _ = sw.delete_account(&gid).await;
            return Err(e);
        }
        let all = sw.principals().await?;
        let g = all.iter().find(|p| p.id == gid).ok_or_else(|| ApiError::upstream("group vanished"))?;
        Ok(inbox_json(&state, &all, g))
    }
    .await;
    if result.is_ok() {
        state.directory.invalidate(&admin.domain);
    }
    admin::audit(&state, &admin, "shared_inbox.create", &email, result.as_ref().map(|_| ()));
    Ok((StatusCode::CREATED, Json(result?)))
}

#[derive(Deserialize)]
struct MembersBody {
    members: Vec<String>,
}

/// `PUT /api/v1/admin/shared-inboxes/{id}/members {members[]}`: replace the
/// member list.
pub async fn admin_set_members(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let MembersBody { members } =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"members\":[…]}"))?;
    let mut target = id.clone();
    let result = async {
        let sw = admin::stalwart(&state);
        let all = sw.principals().await?;
        let g = scoped_group(&all, &admin, &id)?;
        target = g.email.clone();
        let want = resolve_members(&state, &all, &admin, &members)?;
        apply_members(&state, &all, &g.id, &want).await?;
        let all = sw.principals().await?;
        let g = scoped_group(&all, &admin, &id)?;
        Ok(inbox_json(&state, &all, g))
    }
    .await;
    admin::audit(&state, &admin, "shared_inbox.members", &target, result.as_ref().map(|_| ()));
    result.map(Json)
}

/// `DELETE /api/v1/admin/shared-inboxes/{id}` with `x-fllare-confirm: <address>`.
/// Deletes the group and its mail.
pub async fn admin_delete(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let confirm = headers
        .get(admin::CONFIRM_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.trim().to_ascii_lowercase());
    let mut target = id.clone();
    let result = async {
        let sw = admin::stalwart(&state);
        let all = sw.principals().await?;
        let g = scoped_group(&all, &admin, &id)?;
        target = g.email.clone();
        if confirm.as_deref() != Some(g.email.as_str()) {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "confirm_mismatch", "x-fllare-confirm must be the inbox address"));
        }
        // Stalwart refuses to destroy a group that still has members
        // (`objectIsLinked`), so detach them first.
        apply_members(&state, &all, &g.id, &BTreeSet::new()).await?;
        sw.delete_account(&g.id).await?;
        state.db.purge_shared(&g.id)?;
        state.directory.invalidate(&admin.domain);
        Ok(())
    }
    .await;
    admin::audit(&state, &admin, "shared_inbox.delete", &target, result.as_ref().copied());
    result.map(|()| StatusCode::NO_CONTENT)
}

/* ---------------- members ---------------- */

/// The caller's credentials and lower-cased email, after checking that
/// `account` is a shared (non-personal) account in their JMAP session.
async fn member(state: &AppState, method: &Method, headers: &HeaderMap, account: &str) -> Result<(Credentials, String), ApiError> {
    let creds = require_session(state, method, headers)?;
    if !valid_id(account) {
        return Err(not_found());
    }
    let session = jmap_session(state, &creds).await?;
    let shared = session
        .pointer(&format!("/accounts/{account}/isPersonal"))
        .and_then(Value::as_bool)
        == Some(false);
    if !shared {
        return Err(not_found());
    }
    let email = creds.email.trim().to_ascii_lowercase();
    Ok((creds, email))
}

fn thread_id_ok(t: &str) -> Result<(), ApiError> {
    if valid_id(t) {
        Ok(())
    } else {
        Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such thread"))
    }
}

/// Emails of a thread in a shared account (ids and keywords), read with the
/// member's own credentials. 404 if the thread does not exist.
async fn thread_emails(state: &AppState, creds: &Credentials, account: &str, thread: &str) -> Result<Vec<Value>, ApiError> {
    let r = admin::stalwart(state)
        .call_as(
            creds.basic_auth(),
            &MAIL,
            json!([
                ["Thread/get", {"accountId": account, "ids": [thread]}, "t"],
                ["Email/get", {"accountId": account,
                    "#ids": {"resultOf": "t", "name": "Thread/get", "path": "/list/*/emailIds"},
                    "properties": ["keywords", "receivedAt"]}, "e"]
            ]),
        )
        .await?;
    let found = r
        .iter()
        .find(|m| m.get(2).and_then(Value::as_str) == Some("t"))
        .and_then(|m| m.pointer("/1/list"))
        .and_then(Value::as_array)
        .is_some_and(|l| !l.is_empty());
    if !found {
        return Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such thread"));
    }
    Ok(r.iter()
        .find(|m| m.get(2).and_then(Value::as_str) == Some("e"))
        .and_then(|m| m.pointer("/1/list"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default())
}

/// Done when the newest email of the thread carries `$fllare_done`.
pub fn status_of(emails: &[Value]) -> &'static str {
    let newest = emails.iter().max_by(|a, b| {
        let t = |e: &Value| e.get("receivedAt").and_then(Value::as_str).unwrap_or("").to_string();
        t(a).cmp(&t(b))
    });
    match newest.and_then(|e| e.pointer(&format!("/keywords/{KW_DONE}"))).and_then(Value::as_bool) {
        Some(true) => "done",
        _ => "open",
    }
}

async fn group_members(state: &AppState, gid: &str) -> Result<Vec<Principal>, ApiError> {
    let all = admin::stalwart(state).principals().await?;
    Ok(members_of(state, &all, gid).into_iter().cloned().collect())
}

fn notes_json(notes: &[db::Note]) -> Value {
    Value::Array(
        notes
            .iter()
            .map(|n| json!({"id": n.id, "author": n.author, "body": n.body, "createdAt": crate::audit::format_utc(n.created_at.max(0) as u64)}))
            .collect(),
    )
}

/// `GET /api/v1/shared/{accountId}/members` → `[{email, name}]`
pub async fn members(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(account): Path<String>,
) -> Result<Json<Value>, ApiError> {
    member(&state, &method, &headers, &account).await?;
    let list = group_members(&state, &account).await?;
    Ok(Json(Value::Array(
        list.iter()
            .map(|p| json!({"email": p.email, "name": p.description.as_deref().unwrap_or(&p.email)}))
            .collect(),
    )))
}

/// `GET /api/v1/shared/{accountId}/assignments` → `{threadId: assignee}`
pub async fn assignments(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(account): Path<String>,
) -> Result<Json<Value>, ApiError> {
    member(&state, &method, &headers, &account).await?;
    let map: Map<String, Value> = state.db.assignments(&account)?.into_iter().map(|(t, a)| (t, json!(a))).collect();
    Ok(Json(Value::Object(map)))
}

async fn thread_json(state: &AppState, creds: &Credentials, account: &str, thread: &str) -> Result<Value, ApiError> {
    let emails = thread_emails(state, creds, account, thread).await?;
    let a = state.db.assignment(account, thread)?;
    Ok(json!({
        "accountId": account,
        "threadId": thread,
        "status": status_of(&emails),
        "assignee": a.as_ref().and_then(|a| a.assignee.clone()),
        "updatedBy": a.as_ref().map(|a| a.updated_by.clone()),
        "updatedAt": a.as_ref().map(|a| crate::audit::format_utc(a.updated_at.max(0) as u64)),
        "notes": notes_json(&state.db.notes(account, thread)?),
    }))
}

/// `GET /api/v1/shared/{accountId}/threads/{threadId}`
pub async fn get_thread(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path((account, thread)): Path<(String, String)>,
) -> Result<Json<Value>, ApiError> {
    let (creds, _) = member(&state, &method, &headers, &account).await?;
    thread_id_ok(&thread)?;
    Ok(Json(thread_json(&state, &creds, &account, &thread).await?))
}

/// `PUT /api/v1/shared/{accountId}/threads/{threadId} {assignee?, status?}`.
/// `assignee` is a member's email or `null`; `status` is `open` or `done`.
pub async fn put_thread(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path((account, thread)): Path<(String, String)>,
    body: Bytes,
) -> Result<Json<Value>, ApiError> {
    let (creds, me) = member(&state, &method, &headers, &account).await?;
    thread_id_ok(&thread)?;
    let body: Map<String, Value> =
        serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"assignee\"?,\"status\"?}"))?;
    let status = match body.get("status") {
        None => None,
        Some(Value::String(s)) if s == "open" || s == "done" => Some(s.clone()),
        Some(_) => return Err(unprocessable("invalid_status", "status is \"open\" or \"done\"")),
    };
    let assignee = match body.get("assignee") {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::String(s)) => Some(Some(s.trim().to_ascii_lowercase())),
        Some(_) => return Err(unprocessable("invalid_assignee", "assignee is a member's email or null")),
    };
    let emails = thread_emails(&state, &creds, &account, &thread).await?;
    if let Some(Some(a)) = &assignee {
        if !group_members(&state, &account).await?.iter().any(|p| &p.email == a) {
            return Err(unprocessable("invalid_assignee", format!("{a} is not a member of this inbox")));
        }
    }
    if let Some(s) = &status {
        let done = s == "done";
        let mut update = Map::new();
        for e in &emails {
            if let Some(id) = e.get("id").and_then(Value::as_str) {
                update.insert(
                    id.to_string(),
                    json!({
                        format!("keywords/{KW_DONE}"): if done { json!(true) } else { Value::Null },
                        format!("keywords/{KW_OPEN}"): if done { Value::Null } else { json!(true) },
                    }),
                );
            }
        }
        let r = admin::stalwart(&state)
            .call_as(creds.basic_auth(), &MAIL, json!([["Email/set", {"accountId": account, "update": update}, "u"]]))
            .await?;
        let refused = r
            .first()
            .and_then(|m| m.pointer("/1/notUpdated"))
            .and_then(Value::as_object)
            .is_some_and(|o| !o.is_empty());
        if refused {
            return Err(ApiError::new(StatusCode::FORBIDDEN, "forbidden", "you cannot change this thread"));
        }
    }
    if let Some(a) = &assignee {
        state.db.set_assignment(&account, &thread, a.as_deref(), &me, db::now())?;
    }
    Ok(Json(thread_json(&state, &creds, &account, &thread).await?))
}

#[derive(Deserialize)]
struct NoteBody {
    body: String,
}

/// `POST /api/v1/shared/{accountId}/threads/{threadId}/notes {body}`
pub async fn add_note(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path((account, thread)): Path<(String, String)>,
    body: Bytes,
) -> Result<impl IntoResponse, ApiError> {
    let (creds, me) = member(&state, &method, &headers, &account).await?;
    thread_id_ok(&thread)?;
    let NoteBody { body } = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"body\"}"))?;
    let body = body.trim();
    if body.is_empty() || body.chars().count() > MAX_NOTE_CHARS {
        return Err(unprocessable("invalid_note", "notes are 1-4000 characters"));
    }
    if state.db.note_count(&account, &thread)? >= MAX_NOTES_PER_THREAD {
        return Err(unprocessable("too_many_notes", "this thread has too many notes"));
    }
    thread_emails(&state, &creds, &account, &thread).await?;
    let n = state.db.add_note(&account, &thread, &me, body, db::now())?;
    Ok((StatusCode::CREATED, Json(notes_json(&[n])[0].clone())))
}

/// `DELETE /api/v1/shared/{accountId}/threads/{threadId}/notes/{noteId}`:
/// authors only.
pub async fn delete_note(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path((account, thread, note)): Path<(String, String, i64)>,
) -> Result<StatusCode, ApiError> {
    let (_, me) = member(&state, &method, &headers, &account).await?;
    match state.db.delete_note(&account, &thread, note, &me)? {
        None => Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such note")),
        Some(false) => Err(ApiError::new(StatusCode::FORBIDDEN, "not_author", "only the author can delete a note")),
        Some(true) => Ok(StatusCode::NO_CONTENT),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_follows_newest_email() {
        let e = |at: &str, done: bool| json!({"receivedAt": at, "keywords": if done { json!({KW_DONE: true}) } else { json!({}) }});
        assert_eq!(status_of(&[]), "open");
        assert_eq!(status_of(&[e("2026-01-01T00:00:00Z", true)]), "done");
        assert_eq!(status_of(&[e("2026-01-01T00:00:00Z", true), e("2026-01-02T00:00:00Z", false)]), "open", "a new reply reopens");
    }
}
