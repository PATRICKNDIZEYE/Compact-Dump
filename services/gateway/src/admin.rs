//! Workspace admin API (`/api/v1/admin/*`), see CONTRACT.md.
//!
//! Authorisation: a valid cookie session (401 otherwise), the CSRF header on
//! non-GET requests, and an email listed in `FLLARE_ORG_ADMINS` (403
//! `not_admin` otherwise). An admin manages only plain user accounts on the
//! domain of their own address; accounts with a privileged Stalwart role
//! (such as the server `admin`) are invisible here, so they cannot be reset
//! or deleted through this API. Accounts outside the scope answer 404, the
//! same as accounts that do not exist.

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use rand::{rngs::OsRng, seq::SliceRandom};
use serde::Deserialize;
use serde_json::{json, Value};
use zeroize::Zeroizing;

use crate::{
    audit,
    auth::{csrf_rejected, session_expired},
    dns,
    error::ApiError,
    session,
    stalwart::{ManagedAccount, Stalwart},
    AppState,
};

pub const CONFIRM_HEADER: &str = "x-fllare-confirm";
/// Unambiguous characters: no `0 O 1 l I`.
pub const TEMP_ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
pub const TEMP_LEN: usize = 20;

/// A temporary password: `TEMP_LEN` characters drawn uniformly from
/// `TEMP_ALPHABET` with the OS CSPRNG (about 116 bits).
pub fn temp_password() -> Zeroizing<String> {
    let mut rng = OsRng;
    Zeroizing::new(
        (0..TEMP_LEN)
            .map(|_| *TEMP_ALPHABET.choose(&mut rng).expect("alphabet is not empty") as char)
            .collect(),
    )
}

/// `a-z 0-9 . _ -`, 1 to 64 characters, no leading or trailing dot.
pub fn valid_local_part(s: &str) -> bool {
    (1..=64).contains(&s.len())
        && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
        && !s.starts_with('.')
        && !s.ends_with('.')
}

/// The signed-in admin making the request.
pub(crate) struct Admin {
    pub email: String,
    /// The workspace's primary domain (its key for older per-workspace settings).
    pub domain: String,
    /// The connecting IP, for the audit trail.
    pub ip: String,
    /// The workspace id ('' for a domain without a workspace).
    pub workspace: String,
    pub role: crate::workspaces::Role,
}

impl Admin {
    /// An actor that is not a signed-in person (SCIM, SSO just-in-time creation), acting in the
    /// workspace whose primary domain is `domain`.
    pub fn system(state: &AppState, email: String, domain: &str, ip: String) -> Self {
        let workspace = crate::workspaces::by_primary(&state.db, domain).ok().flatten().map(|w| w.id).unwrap_or_default();
        Admin { email, domain: domain.to_string(), ip, workspace, role: crate::workspaces::Role::Admin }
    }

    /// The admin's workspace, read fresh.
    pub fn ws(&self, state: &AppState) -> Result<crate::workspaces::Workspace, ApiError> {
        crate::workspaces::get(&state.db, &self.workspace)?.ok_or_else(not_admin)
    }
}

fn not_admin() -> ApiError {
    ApiError::new(StatusCode::FORBIDDEN, "not_admin", "workspace admins only")
}

pub(crate) fn not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such user")
}

pub(crate) fn domain_of(email: &str) -> &str {
    email.rsplit_once('@').map_or("", |(_, d)| d)
}

/// Lower-cased email of the cookie session, or 401.
pub(crate) fn signed_in(state: &AppState, headers: &HeaderMap) -> Result<String, ApiError> {
    let id = session::cookie_from_headers(headers).ok_or_else(|| ApiError::unauthorized("not signed in"))?;
    let creds = state.sessions.get(id).ok_or_else(session_expired)?;
    crate::auth::federated_alive(state, id, &creds)?;
    Ok(creds.email.trim().to_ascii_lowercase())
}

pub(crate) fn workspace_suspended() -> ApiError {
    ApiError::new(StatusCode::FORBIDDEN, "workspace_suspended", "this workspace is suspended; contact Compact support")
}

/// Why a workspace refuses sign-in: an operator suspended it, or its unproven domain claim lapsed.
pub(crate) fn workspace_closed(ws: &crate::workspaces::Workspace) -> ApiError {
    if ws.claim_expired() {
        return ApiError::new(
            StatusCode::FORBIDDEN,
            "claim_expired",
            format!("this workspace is closed because {} was not proven in time. Publish its ownership record (_fllare-verify.{}) and it reopens on its own, or contact Compact support", ws.primary_domain, ws.primary_domain),
        );
    }
    if ws.deleted() {
        return ApiError::new(StatusCode::FORBIDDEN, "workspace_deleted", "this workspace has been deleted; contact Compact support");
    }
    workspace_suspended()
}

/// An owner or admin of the caller's own workspace. The workspace comes from
/// the caller's address (its domain belongs to exactly one workspace), never
/// from the request, so an admin can only ever act inside their own.
pub(crate) fn require_admin(state: &AppState, method: &Method, headers: &HeaderMap) -> Result<Admin, ApiError> {
    let email = signed_in(state, headers)?;
    if !session::csrf_ok(method, headers) {
        return Err(csrf_rejected());
    }
    let ws = crate::workspaces::for_email(state, &email)?.ok_or_else(not_admin)?;
    if ws.blocked() {
        return Err(workspace_closed(&ws));
    }
    let role = crate::workspaces::role_in(state, &ws, &email);
    if !role.is_admin() {
        return Err(not_admin());
    }
    Ok(Admin { email, domain: ws.primary_domain, ip: crate::security::peer(headers), workspace: ws.id, role })
}

pub(crate) fn stalwart(state: &AppState) -> Stalwart<'_> {
    Stalwart { http: &state.http, config: &state.config }
}

/// A privileged Stalwart role, or the gateway's own Stalwart admin login.
pub(crate) fn is_hidden(state: &AppState, a: &ManagedAccount) -> bool {
    let local = a.email.rsplit_once('@').map_or("", |(l, _)| l);
    a.privileged
        || a.email.eq_ignore_ascii_case(&state.config.admin_user)
        || local.eq_ignore_ascii_case(&state.config.admin_user)
        || state.tenancy.settings.system_from.as_deref().is_some_and(|s| a.email.eq_ignore_ascii_case(s))
        || state.support.settings.support_from.as_deref().is_some_and(|s| a.email.eq_ignore_ascii_case(s))
}

/// Plain user on the admin's domain, and not the gateway's own Stalwart
/// admin login.
pub(crate) fn in_scope(state: &AppState, admin: &Admin, a: &ManagedAccount) -> bool {
    crate::domains_setup::workspace_domains(state, &admin.domain).iter().any(|d| d == domain_of(&a.email)) && !is_hidden(state, a)
}

pub(crate) async fn scoped_account(state: &AppState, admin: &Admin, id: &str) -> Result<ManagedAccount, ApiError> {
    match stalwart(state).get_managed(id).await? {
        Some(a) if in_scope(state, admin, &a) => Ok(a),
        _ => Err(not_found()),
    }
}

/// Security state for a set of people (one DB pass per list).
#[derive(Default)]
pub(crate) struct PeopleCtx {
    pub suspended: std::collections::HashSet<String>,
    pub two_factor: std::collections::HashSet<String>,
    pub last_signin: std::collections::HashMap<String, i64>,
}

impl PeopleCtx {
    /// Security state for everyone on every domain of the workspace.
    pub fn load_all(state: &AppState, domains: &[String]) -> Result<Self, ApiError> {
        let mut ctx = Self::default();
        for d in domains {
            let one = Self::load(state, d)?;
            ctx.suspended.extend(one.suspended);
            ctx.two_factor.extend(one.two_factor);
            ctx.last_signin.extend(one.last_signin);
        }
        Ok(ctx)
    }

    pub fn load(state: &AppState, domain: &str) -> Result<Self, ApiError> {
        Ok(Self {
            suspended: state.db.suspended_on(domain)?.into_iter().collect(),
            two_factor: state.db.mfa_enabled(domain)?.into_iter().collect(),
            last_signin: state.db.last_signins(domain)?.into_iter().collect(),
        })
    }
}

pub(crate) fn user_json(state: &AppState, a: &ManagedAccount, ctx: &PeopleCtx) -> Value {
    let (local, domain) = a.email.rsplit_once('@').unwrap_or((a.email.as_str(), ""));
    let mut v = json!({
        "id": a.id,
        "email": a.email,
        "name": a.display_name.as_deref().unwrap_or(local),
        "status": if ctx.suspended.contains(&a.email) { "suspended" } else { "active" },
        "role": role_label(state, &a.email),
        "twoFactor": ctx.two_factor.contains(&a.email),
        "lastSignIn": ctx.last_signin.get(&a.email).map(|t| audit::format_utc((*t).max(0) as u64)),
        "aliases": a.aliases.iter().map(|l| format!("{l}@{domain}")).collect::<Vec<_>>(),
    });
    if let Some(u) = a.used_bytes {
        v["usedBytes"] = json!(u);
    }
    if let Some(q) = a.quota_bytes {
        v["quotaBytes"] = json!(q);
    }
    if let Some(c) = &a.created_at {
        v["createdAt"] = json!(c);
    }
    v
}

/// `owner`, `admin` or `member` in the person's workspace.
pub(crate) fn role_label(state: &AppState, email: &str) -> &'static str {
    match crate::workspaces::for_email(state, email) {
        Ok(Some(ws)) => crate::workspaces::role_in(state, &ws, email).as_str(),
        _ => "member",
    }
}

/// JSON body that must never be cached (it carries a temporary password).
pub(crate) fn no_store(status: StatusCode, body: Value) -> Response {
    let mut resp = (status, Json(body)).into_response();
    resp.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    resp
}

pub(crate) fn audit(state: &AppState, admin: &Admin, action: &str, target: &str, result: Result<(), &ApiError>) {
    let outcome = match result {
        Ok(()) => "ok",
        Err(e) => e.code,
    };
    crate::security::record_in(state, Some(&admin.workspace).filter(|w| !w.is_empty()).map(String::as_str), &admin.email, action, target, outcome, &admin.ip);
}

/// `GET /api/v1/admin/me`
pub async fn me(State(state): State<AppState>, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let email = signed_in(&state, &headers)?;
    let Some(ws) = crate::workspaces::for_email(&state, &email)? else {
        return Ok(Json(json!({"isAdmin": false, "domain": domain_of(&email), "role": "member", "workspace": null})));
    };
    let role = crate::workspaces::role_in(&state, &ws, &email);
    let workspace = json!({"id": ws.id, "name": ws.name, "primaryDomain": ws.primary_domain, "status": ws.status});
    if role.is_admin() && !ws.blocked() {
        let domains = crate::domains_setup::workspace_domains(&state, &ws.primary_domain);
        return Ok(Json(json!({"isAdmin": true, "domain": ws.primary_domain, "domains": domains, "role": role.as_str(), "workspace": workspace})));
    }
    Ok(Json(json!({"isAdmin": false, "domain": ws.primary_domain, "role": role.as_str(), "workspace": workspace})))
}

/// `GET /api/v1/admin/users`
pub async fn list_users(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let mut users: Vec<ManagedAccount> = stalwart(&state)
        .list_managed()
        .await?
        .into_iter()
        .filter(|a| in_scope(&state, &admin, a))
        .collect();
    users.sort_by(|a, b| a.email.cmp(&b.email));
    let ctx = PeopleCtx::load_all(&state, &crate::domains_setup::workspace_domains(&state, &admin.domain))?;
    Ok(Json(Value::Array(users.iter().map(|u| user_json(&state, u, &ctx)).collect())))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateBody {
    local_part: String,
    #[serde(default)]
    name: Option<String>,
    /// One of the workspace's verified domains; the primary when omitted.
    #[serde(default)]
    domain: Option<String>,
}

/// `POST /api/v1/admin/users`
pub async fn create_user(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let CreateBody { local_part, name, domain } = serde_json::from_slice(&body)
        .map_err(|_| ApiError::bad_request("expected {\"localPart\",\"name\"}"))?;
    let domain = domain.map(|d| d.trim().to_ascii_lowercase()).filter(|d| !d.is_empty()).unwrap_or_else(|| admin.domain.clone());
    let target = format!("{local_part}@{domain}");
    let result = create_on(&state, &admin, &domain, &local_part, name.as_deref().map(str::trim)).await;
    if result.is_ok() {
        state.directory.invalidate(&domain);
        mark_new_user(&state, &target);
    }
    audit(&state, &admin, "user.create", &target, result.as_ref().map(|_| ()));
    let (account, password) = result?;
    Ok(no_store(
        StatusCode::CREATED,
        json!({"user": user_json(&state, &account, &PeopleCtx::default()), "tempPassword": password.as_str()}),
    ))
}

/// A person an admin just added gets the welcome flow once, at their first sign-in. The web app
/// reads the `onboarding` preference and writes `{"state":"done"}` or `{"state":"skipped"}` when
/// they finish; people who existed before it was introduced have no such preference.
pub(crate) fn mark_new_user(state: &AppState, email: &str) {
    let now = crate::db::now();
    if let Err(e) = state.db.put_pref(email, ONBOARDING_PREF, r#"{"state":"pending"}"#, crate::prefs::MAX_KEYS, now) {
        tracing::warn!(error = %e.message, "could not queue the welcome flow for a new person");
    }
}

pub const ONBOARDING_PREF: &str = "onboarding";

pub(crate) async fn create_inner(
    state: &AppState,
    admin: &Admin,
    local_part: &str,
    name: Option<&str>,
) -> Result<(ManagedAccount, Zeroizing<String>), ApiError> {
    create_on(state, admin, &admin.domain, local_part, name).await
}

/// Create a person on `domain`, which must be one of the workspace's verified domains.
pub(crate) async fn create_on(
    state: &AppState,
    admin: &Admin,
    domain: &str,
    local_part: &str,
    name: Option<&str>,
) -> Result<(ManagedAccount, Zeroizing<String>), ApiError> {
    if crate::workspaces::pending_by_primary(&state.db, &admin.domain) {
        return Err(crate::workspaces::domain_unproven("you can add people"));
    }
    if !crate::domains_setup::workspace_domains(state, &admin.domain).iter().any(|d| d == domain) {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "unknown_domain",
            "that domain is not verified for this workspace yet",
        ));
    }
    if !valid_local_part(local_part) {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_local_part",
            "use 1-64 characters from a-z 0-9 . _ - with no leading or trailing dot",
        ));
    }
    if name.is_some_and(|n| n.chars().count() > 128) {
        return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid_name", "name is too long"));
    }
    let email = format!("{local_part}@{domain}");
    let conflict = || ApiError::new(StatusCode::CONFLICT, "already_exists", "that address is already taken");
    let sw = stalwart(state);
    if sw.list_managed().await?.iter().any(|a| a.email == email) {
        return Err(conflict());
    }
    let password = temp_password();
    let created = sw.create_account(&email, &password, name).await.map_err(|e| {
        if e.status == StatusCode::CONFLICT {
            conflict()
        } else {
            e
        }
    })?;
    // Every mailbox gets the workspace's default storage limit, so quota
    // reporting (JMAP Quota/get, the storage meters) has a real limit.
    let quota = crate::console::default_quota(state, &admin.domain)?;
    if let Err(e) = sw.patch_account(&created.id, json!({"quotas/maxDiskQuota": quota})).await {
        tracing::warn!(error = %e.message, "could not set the default quota on a new account");
    }
    let account = ManagedAccount {
        id: created.id,
        email,
        display_name: name.filter(|n| !n.is_empty()).map(str::to_string),
        used_bytes: None,
        quota_bytes: Some(quota),
        privileged: false,
        aliases: Vec::new(),
        created_at: None,
    };
    Ok((account, password))
}

/// `POST /api/v1/admin/users/{id}/reset-password`
pub async fn reset_password(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let result = async {
        let account = scoped_account(&state, &admin, &id).await?;
        let password = temp_password();
        stalwart(&state).set_password(&account.id, &password).await?;
        // Sessions holding the old password would only fail upstream now.
        state.sessions.remove_by_email(&account.email);
        Ok::<_, ApiError>((account, password))
    }
    .await;
    let target = result.as_ref().map_or(id.clone(), |(a, _)| a.email.clone());
    audit(&state, &admin, "user.reset_password", &target, result.as_ref().map(|_| ()));
    let (_, password) = result?;
    Ok(no_store(StatusCode::OK, json!({"tempPassword": password.as_str()})))
}

/// `DELETE /api/v1/admin/users/{id}`
pub async fn delete_user(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let confirm = headers
        .get(CONFIRM_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.trim().to_ascii_lowercase());
    let mut target = id.clone();
    let result = async {
        let account = scoped_account(&state, &admin, &id).await?;
        target = account.email.clone();
        if account.email == admin.email {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "cannot_delete_self", "you cannot delete your own account"));
        }
        if confirm.as_deref() != Some(account.email.as_str()) {
            return Err(ApiError::new(
                StatusCode::BAD_REQUEST,
                "confirm_mismatch",
                "x-fllare-confirm must be the user's email address",
            ));
        }
        stalwart(&state).delete_account(&account.id).await?;
        state.directory.invalidate(&admin.domain);
        state.sessions.remove_by_email(&account.email);
        state.db.forget_account(&account.email)?;
        crate::workspaces::forget_member(&state.db, &account.email)?;
        Ok(())
    }
    .await;
    audit(&state, &admin, "user.delete", &target, result.as_ref().copied());
    result.map(|()| StatusCode::NO_CONTENT)
}

/// `GET /api/v1/admin/dns`
pub async fn dns_records(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let zone = stalwart(&state)
        .domain_zone(&admin.domain)
        .await?
        .ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "unknown_domain", "Stalwart does not know this domain"))?;
    let mut records = dns::wanted_records(&zone, &admin.domain);
    dns::check_all(&mut records).await;
    Ok(Json(json!({"domain": admin.domain, "records": records})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn temp_passwords_use_the_alphabet() {
        for _ in 0..200 {
            let p = temp_password();
            assert_eq!(p.len(), TEMP_LEN);
            assert!(p.bytes().all(|b| TEMP_ALPHABET.contains(&b)), "{}", p.as_str());
        }
        for bad in b"0O1lI" {
            assert!(!TEMP_ALPHABET.contains(bad));
        }
        assert_ne!(temp_password().as_str(), temp_password().as_str());
    }

    #[test]
    fn local_part_rules() {
        for ok in ["a", "qa-temp-1", "first.last", "x_y", &"a".repeat(64)] {
            assert!(valid_local_part(ok), "{ok}");
        }
        for bad in ["", ".a", "a.", "A", "a b", "a@b", "é", &"a".repeat(65), "a+b"] {
            assert!(!valid_local_part(bad), "{bad}");
        }
    }
}
