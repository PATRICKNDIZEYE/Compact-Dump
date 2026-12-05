//! SCIM 2.0 provisioning server (RFC 7643 / 7644), the subset Okta and
//! Microsoft Entra use: `/scim/v2/Users` and `/scim/v2/Groups` with create,
//! get, list (filter `userName eq`, `externalId eq`, `displayName eq`),
//! replace (PUT), patch and delete, plus the discovery endpoints.
//!
//! - Authentication: `Authorization: Bearer <token>`, one token per workspace,
//!   generated in Admin › Security › Single sign-on and stored as a SHA-256
//!   digest. Wrong tokens count toward the per-address lockout.
//! - Users are the workspace's plain mailboxes (`id` is the Stalwart account
//!   id). Creating one makes a mailbox with a random password nobody knows
//!   (people sign in with SSO). `active: false` suspends (web, password and
//!   app passwords stop working, sessions end; mail keeps arriving).
//!   DELETE also suspends: mail is never destroyed by provisioning. A deleted
//!   user disappears from SCIM (404) and comes back if the IdP creates it again.
//! - Groups are Stalwart groups (shared mailboxes whose members get access),
//!   only the ones SCIM created. Deleting one removes its members and hides
//!   it; the group's mail stays.
//! - Quirks handled: Entra's capitalised ops (`Replace`) and string booleans
//!   (`"False"`), path-less replace with dotted keys (`name.givenName`),
//!   Okta's `members[value eq "id"]` removal path, PUT for updates (Okta).
//! - Break-glass owners cannot be deactivated through SCIM, so a compromised
//!   identity provider cannot lock the workspace out.

use std::collections::{BTreeSet, HashMap};

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    routing::{any, get},
    Router,
};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};

use crate::{
    admin::{self, domain_of, require_admin, Admin},
    audit::format_utc,
    db,
    error::ApiError,
    security,
    sso::{self, PasswordRule},
    stalwart::{ManagedAccount, Principal},
    AppState,
};

const USER_SCHEMA: &str = "urn:ietf:params:scim:schemas:core:2.0:User";
const GROUP_SCHEMA: &str = "urn:ietf:params:scim:schemas:core:2.0:Group";
const LIST_SCHEMA: &str = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const ERROR_SCHEMA: &str = "urn:ietf:params:scim:api:messages:2.0:Error";
const PATCH_SCHEMA: &str = "urn:ietf:params:scim:api:messages:2.0:PatchOp";
const MAX_COUNT: usize = 200;
pub const TOKEN_PREFIX: &str = "fllare_scim_";
const BODY_LIMIT: usize = 1024 * 1024;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/scim/v2/ServiceProviderConfig", get(service_provider_config))
        .route("/scim/v2/ResourceTypes", get(resource_types))
        .route("/scim/v2/Schemas", get(schemas))
        .route("/scim/v2/Users", get(list_users).post(create_user))
        .route("/scim/v2/Users/{id}", get(get_user).put(put_user).patch(patch_user).delete(delete_user))
        .route("/scim/v2/Groups", get(list_groups).post(create_group))
        .route("/scim/v2/Groups/{id}", get(get_group).put(put_group).patch(patch_group).delete(delete_group))
        .route("/scim/{*rest}", any(not_found_route))
        .layer(tower_http::limit::RequestBodyLimitLayer::new(BODY_LIMIT))
}

/* ---------------- errors and responses ---------------- */

/// A SCIM error (`application/scim+json`, RFC 7644 §3.12).
#[derive(Debug)]
pub struct ScimError {
    status: StatusCode,
    scim_type: Option<&'static str>,
    detail: String,
}

impl ScimError {
    fn new(status: StatusCode, scim_type: Option<&'static str>, detail: impl Into<String>) -> Self {
        Self { status, scim_type, detail: detail.into() }
    }
    fn not_found(what: &str) -> Self {
        Self::new(StatusCode::NOT_FOUND, None, format!("{what} not found"))
    }
    fn bad(scim_type: &'static str, detail: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, Some(scim_type), detail)
    }
}

impl From<ApiError> for ScimError {
    fn from(e: ApiError) -> Self {
        let scim_type = match e.status {
            StatusCode::CONFLICT => Some("uniqueness"),
            StatusCode::BAD_REQUEST | StatusCode::UNPROCESSABLE_ENTITY => Some("invalidValue"),
            _ => None,
        };
        let status = if e.status == StatusCode::UNPROCESSABLE_ENTITY { StatusCode::BAD_REQUEST } else { e.status };
        Self { status, scim_type, detail: e.message }
    }
}

impl IntoResponse for ScimError {
    fn into_response(self) -> Response {
        let mut body = json!({"schemas": [ERROR_SCHEMA], "status": self.status.as_u16().to_string(), "detail": self.detail});
        if let Some(t) = self.scim_type {
            body["scimType"] = json!(t);
        }
        scim_json(self.status, body)
    }
}

fn scim_json(status: StatusCode, body: Value) -> Response {
    let mut resp = (status, serde_json::to_vec(&body).unwrap_or_default()).into_response();
    let h = resp.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/scim+json"));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    resp
}

type SR = Result<Response, ScimError>;

async fn not_found_route() -> ScimError {
    ScimError::not_found("resource")
}

/* ---------------- authentication ---------------- */

pub fn token_hash(token: &str) -> String {
    Sha256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// The workspace a bearer token belongs to.
struct Scim {
    domain: String,
    ip: String,
    base: String,
}

fn authenticate(state: &AppState, headers: &HeaderMap) -> Result<Scim, ScimError> {
    let ip = security::peer(headers);
    let addr: std::net::IpAddr = ip.parse().unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED));
    if state.limiter.check(addr).is_err() {
        return Err(ScimError::new(StatusCode::TOO_MANY_REQUESTS, None, "too many failed attempts; try again later"));
    }
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer ").or_else(|| v.strip_prefix("bearer ")))
        .map(str::trim)
        .unwrap_or("");
    let domain = if token.starts_with(TOKEN_PREFIX) { state.db.scim_domain_for(&token_hash(token), db::now())? } else { None };
    let Some(domain) = domain else {
        state.limiter.record_failure(addr);
        security::record(state, "scim", "scim.auth_failed", "unknown token", "unauthorized", &ip);
        return Err(ScimError::new(StatusCode::UNAUTHORIZED, None, "missing or invalid bearer token"));
    };
    let base = format!("{}/scim/v2", state.sso.settings.redirect_base.clone().unwrap_or_default());
    Ok(Scim { domain, ip, base })
}

fn audit(state: &AppState, s: &Scim, action: &str, target: &str, r: Result<(), &ScimError>) {
    let outcome = match r {
        Ok(()) => "ok".to_string(),
        Err(e) => e.scim_type.map_or_else(|| e.status.as_u16().to_string(), str::to_string),
    };
    security::record(state, &format!("scim@{}", s.domain), action, target, &outcome, &s.ip);
}

/* ---------------- discovery ---------------- */

async fn service_provider_config(State(state): State<AppState>, headers: HeaderMap) -> SR {
    let s = authenticate(&state, &headers)?;
    Ok(scim_json(StatusCode::OK, json!({
        "schemas": ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
        "documentationUri": "https://mail.runcompact.com/developers#scim",
        "patch": {"supported": true},
        "bulk": {"supported": false, "maxOperations": 0, "maxPayloadSize": 0},
        "filter": {"supported": true, "maxResults": MAX_COUNT},
        "changePassword": {"supported": false},
        "sort": {"supported": false},
        "etag": {"supported": false},
        "authenticationSchemes": [{"type": "oauthbearertoken", "name": "Bearer token", "description": "Token from Admin › Security › Single sign-on", "primary": true}],
        "meta": {"resourceType": "ServiceProviderConfig", "location": format!("{}/ServiceProviderConfig", s.base)},
    })))
}

async fn resource_types(State(state): State<AppState>, headers: HeaderMap) -> SR {
    let s = authenticate(&state, &headers)?;
    let rt = |id: &str, ep: &str, schema: &str| json!({
        "schemas": ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"], "id": id, "name": id, "endpoint": ep, "schema": schema,
        "meta": {"resourceType": "ResourceType", "location": format!("{}/ResourceTypes/{id}", s.base)},
    });
    let list = vec![rt("User", "/Users", USER_SCHEMA), rt("Group", "/Groups", GROUP_SCHEMA)];
    Ok(scim_json(StatusCode::OK, json!({"schemas": [LIST_SCHEMA], "totalResults": 2, "itemsPerPage": 2, "startIndex": 1, "Resources": list})))
}

async fn schemas(State(state): State<AppState>, headers: HeaderMap) -> SR {
    authenticate(&state, &headers)?;
    let attr = |name: &str, ty: &str, required: bool, mutability: &str| json!({"name": name, "type": ty, "multiValued": false, "required": required, "caseExact": false, "mutability": mutability, "returned": "default", "uniqueness": if name == "userName" { "server" } else { "none" }});
    let user = json!({"id": USER_SCHEMA, "name": "User", "attributes": [
        attr("userName", "string", true, "readWrite"), attr("displayName", "string", false, "readWrite"),
        attr("active", "boolean", false, "readWrite"), attr("externalId", "string", false, "readWrite"),
        {"name": "name", "type": "complex", "multiValued": false, "required": false, "subAttributes": [
            attr("formatted", "string", false, "readWrite"), attr("givenName", "string", false, "readWrite"), attr("familyName", "string", false, "readWrite")]},
        {"name": "emails", "type": "complex", "multiValued": true, "required": false, "mutability": "readOnly"},
    ]});
    let group = json!({"id": GROUP_SCHEMA, "name": "Group", "attributes": [
        attr("displayName", "string", true, "readWrite"), attr("externalId", "string", false, "readWrite"),
        {"name": "members", "type": "complex", "multiValued": true, "required": false, "mutability": "readWrite"},
    ]});
    Ok(scim_json(StatusCode::OK, json!({"schemas": [LIST_SCHEMA], "totalResults": 2, "itemsPerPage": 2, "startIndex": 1, "Resources": [user, group]})))
}

/* ---------------- filters and paging ---------------- */

/// `attr eq "value"` (the only filter form Okta and Entra send for lookups).
fn parse_filter(f: &str) -> Result<Option<(String, String)>, ScimError> {
    let f = f.trim();
    if f.is_empty() {
        return Ok(None);
    }
    let bad = || ScimError::bad("invalidFilter", format!("unsupported filter: {f}"));
    let mut parts = f.splitn(3, char::is_whitespace);
    let (attr, op, rest) = (parts.next().ok_or_else(bad)?, parts.next().ok_or_else(bad)?, parts.next().ok_or_else(bad)?.trim());
    if !op.eq_ignore_ascii_case("eq") {
        return Err(bad());
    }
    let value = rest.strip_prefix('"').and_then(|r| r.strip_suffix('"')).ok_or_else(bad)?.replace("\\\"", "\"");
    Ok(Some((attr.to_ascii_lowercase(), value)))
}

fn paging(q: &HashMap<String, String>) -> (usize, usize) {
    let start = q.get("startIndex").and_then(|v| v.parse::<usize>().ok()).unwrap_or(1).max(1);
    let count = q.get("count").and_then(|v| v.parse::<usize>().ok()).unwrap_or(100).min(MAX_COUNT);
    (start, count)
}

fn list_response(all: Vec<Value>, start: usize, count: usize) -> Response {
    let total = all.len();
    let page: Vec<Value> = all.into_iter().skip(start - 1).take(count).collect();
    scim_json(StatusCode::OK, json!({"schemas": [LIST_SCHEMA], "totalResults": total, "itemsPerPage": page.len(), "startIndex": start, "Resources": page}))
}

/* ---------------- users ---------------- */

fn ts(t: i64) -> String {
    format_utc(t.max(0) as u64)
}

fn split_name(full: &str) -> (String, String) {
    let full = full.trim();
    match full.split_once(' ') {
        Some((g, f)) => (g.to_string(), f.trim().to_string()),
        None => (full.to_string(), String::new()),
    }
}

struct Ctx {
    accounts: Vec<ManagedAccount>,
    suspended: BTreeSet<String>,
    objects: HashMap<String, crate::sso_store::ScimObject>,
}

async fn ctx(state: &AppState, domain: &str) -> Result<Ctx, ScimError> {
    let domains = sso::verified_domains(state, domain);
    let accounts: Vec<ManagedAccount> = admin::stalwart(state)
        .list_managed()
        .await?
        .into_iter()
        .filter(|a| domains.iter().any(|d| d == domain_of(&a.email)) && !admin::is_hidden(state, a))
        .collect();
    let mut suspended = BTreeSet::new();
    for d in &domains {
        suspended.extend(state.db.suspended_on(d)?);
    }
    let objects = state.db.scim_objects(domain, "User")?.into_iter().map(|o| (o.object_id.clone(), o)).collect();
    Ok(Ctx { accounts, suspended, objects })
}

impl Ctx {
    /// A user visible to SCIM (exists, on the domain, not SCIM-deleted).
    fn user(&self, id: &str) -> Option<&ManagedAccount> {
        self.accounts.iter().find(|a| a.id == id).filter(|a| !self.objects.get(&a.id).is_some_and(|o| o.deleted))
    }
}

fn user_json(s: &Scim, a: &ManagedAccount, c: &Ctx) -> Value {
    let o = c.objects.get(&a.id);
    let local = a.email.split('@').next().unwrap_or("");
    let display = a.display_name.clone().unwrap_or_else(|| local.to_string());
    let (given, family) = split_name(&display);
    let created = o.map(|o| ts(o.created_at)).or_else(|| a.created_at.clone()).unwrap_or_else(|| ts(0));
    let modified = o.map(|o| ts(o.updated_at)).unwrap_or_else(|| created.clone());
    let mut v = json!({
        "schemas": [USER_SCHEMA],
        "id": a.id,
        "userName": a.email,
        "name": {"formatted": display, "givenName": given, "familyName": family},
        "displayName": display,
        "emails": [{"value": a.email, "type": "work", "primary": true}],
        "active": !c.suspended.contains(&a.email),
        "meta": {"resourceType": "User", "created": created, "lastModified": modified, "location": format!("{}/Users/{}", s.base, a.id)},
    });
    if let Some(x) = o.and_then(|o| o.external_id.clone()) {
        v["externalId"] = json!(x);
    }
    v
}

async fn list_users(State(state): State<AppState>, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> SR {
    let s = authenticate(&state, &headers)?;
    let filter = parse_filter(q.get("filter").map(String::as_str).unwrap_or(""))?;
    let c = ctx(&state, &s.domain).await?;
    let mut out = Vec::new();
    for a in c.accounts.iter().filter(|a| c.user(&a.id).is_some()) {
        let keep = match &filter {
            None => true,
            Some((attr, v)) => match attr.as_str() {
                "username" | "emails.value" | "emails[type eq \"work\"].value" => a.email.eq_ignore_ascii_case(v),
                "externalid" => c.objects.get(&a.id).and_then(|o| o.external_id.as_deref()) == Some(v.as_str()),
                "id" => a.id == *v,
                _ => return Err(ScimError::bad("invalidFilter", format!("cannot filter users on {attr}"))),
            },
        };
        if keep {
            out.push(user_json(&s, a, &c));
        }
    }
    let (start, count) = paging(&q);
    Ok(list_response(out, start, count))
}

async fn get_user(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>) -> SR {
    let s = authenticate(&state, &headers)?;
    let c = ctx(&state, &s.domain).await?;
    let a = c.user(&id).ok_or_else(|| ScimError::not_found("user"))?;
    Ok(scim_json(StatusCode::OK, user_json(&s, a, &c)))
}

/// What a create, PUT or PATCH asks for.
#[derive(Default, Debug)]
struct UserChange {
    user_name: Option<String>,
    display: Option<String>,
    given: Option<String>,
    family: Option<String>,
    formatted: Option<String>,
    active: Option<bool>,
    external_id: Option<Option<String>>,
}

fn as_bool(v: &Value) -> Option<bool> {
    match v {
        Value::Bool(b) => Some(*b),
        Value::String(s) if s.eq_ignore_ascii_case("true") => Some(true),
        Value::String(s) if s.eq_ignore_ascii_case("false") => Some(false),
        _ => None,
    }
}

fn as_text(v: &Value) -> Option<String> {
    v.as_str().map(|s| s.trim().to_string())
}

/// Apply one attribute (path like `name.givenName`, case-insensitive).
fn apply_user_attr(ch: &mut UserChange, path: &str, v: &Value) -> Result<(), ScimError> {
    let p = path.trim().to_ascii_lowercase();
    let p = p.strip_prefix(&format!("{}:", USER_SCHEMA.to_ascii_lowercase())).unwrap_or(&p).to_string();
    match p.as_str() {
        "active" => ch.active = Some(as_bool(v).ok_or_else(|| ScimError::bad("invalidValue", "active must be true or false"))?),
        "username" => ch.user_name = as_text(v),
        "displayname" => ch.display = as_text(v),
        "externalid" => ch.external_id = Some(as_text(v).filter(|s| !s.is_empty())),
        "name.givenname" => ch.given = as_text(v),
        "name.familyname" => ch.family = as_text(v),
        "name.formatted" => ch.formatted = as_text(v),
        "name" => {
            if let Some(o) = v.as_object() {
                for (k, x) in o {
                    apply_user_attr(ch, &format!("name.{k}"), x)?;
                }
            }
        }
        // Everything else (emails, title, phone numbers, enterprise extension…) is accepted and ignored:
        // Compact stores only the address, the name and whether the person is active.
        _ => {}
    }
    Ok(())
}

fn user_change_from_object(o: &Map<String, Value>) -> Result<UserChange, ScimError> {
    let mut ch = UserChange::default();
    for (k, v) in o {
        if k == "schemas" || k == "id" || k == "meta" {
            continue;
        }
        apply_user_attr(&mut ch, k, v)?;
    }
    Ok(ch)
}

impl UserChange {
    /// The full name this change implies, if it implies one.
    fn name(&self, current: &str) -> Option<String> {
        if let Some(d) = self.display.as_ref().filter(|d| !d.is_empty()) {
            return Some(d.clone());
        }
        if let Some(f) = self.formatted.as_ref().filter(|d| !d.is_empty()) {
            return Some(f.clone());
        }
        if self.given.is_some() || self.family.is_some() {
            let (g0, f0) = split_name(current);
            let g = self.given.clone().unwrap_or(g0);
            let f = self.family.clone().unwrap_or(f0);
            let n = format!("{g} {f}").trim().to_string();
            return (!n.is_empty()).then_some(n);
        }
        None
    }
}

/// Suspend or reactivate one person, as the admin console does.
async fn set_active(state: &AppState, s: &Scim, email: &str, active: bool) -> Result<bool, ScimError> {
    let was_suspended = state.db.suspended(email)?;
    if was_suspended != active {
        return Ok(false);
    }
    if !active && sso::password_rule(state, email)? == PasswordRule::BreakGlass {
        return Err(ScimError::bad("mutability", format!("{email} is a break-glass owner and cannot be deactivated by provisioning")));
    }
    let actor = format!("scim@{}", s.domain);
    state.db.set_suspended(email, !active, &actor, db::now())?;
    if let Err(e) = security::sync_credentials(state, email).await {
        state.db.set_suspended(email, was_suspended, &actor, db::now())?;
        return Err(e.into());
    }
    if !active {
        state.sessions.remove_by_email(email);
    }
    Ok(true)
}

fn email_from_user_name(state: &AppState, s: &Scim, user_name: &str) -> Result<(String, String), ScimError> {
    let email = user_name.trim().to_ascii_lowercase();
    let (local, domain) = email.rsplit_once('@').ok_or_else(|| ScimError::bad("invalidValue", format!("userName must be an email address on {}", s.domain)))?;
    if !sso::verified_domains(state, &s.domain).iter().any(|d| d == domain) {
        return Err(ScimError::bad("invalidValue", format!("userName must be on a verified domain of this workspace (got {domain})")));
    }
    if !admin::valid_local_part(local) {
        return Err(ScimError::bad("invalidValue", format!("{local} is not a valid mailbox name (a-z 0-9 . _ -)")));
    }
    Ok((local.to_string(), email.clone()))
}

async fn create_user(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> SR {
    let s = authenticate(&state, &headers)?;
    let v: Value = serde_json::from_slice(&body).map_err(|_| ScimError::bad("invalidSyntax", "the body is not JSON"))?;
    let o = v.as_object().ok_or_else(|| ScimError::bad("invalidSyntax", "expected a User object"))?;
    let ch = user_change_from_object(o)?;
    let user_name = ch.user_name.clone().unwrap_or_default();
    let mut target = user_name.clone();
    let r: Result<Response, ScimError> = async {
        let (local, email) = email_from_user_name(&state, &s, &user_name)?;
        target = email.clone();
        let c = ctx(&state, &s.domain).await?;
        let now = db::now();
        let name = ch.name("");
        if let Some(existing) = c.accounts.iter().find(|a| a.email == email) {
            // Re-provisioning a user the IdP deleted earlier: bring it back.
            let deleted = c.objects.get(&existing.id).is_some_and(|o| o.deleted);
            if !deleted {
                return Err(ScimError::new(StatusCode::CONFLICT, Some("uniqueness"), format!("{email} already exists")));
            }
            if let Some(n) = &name {
                admin::stalwart(&state).patch_account(&existing.id, json!({"description": n})).await?;
            }
            let ext = ch.external_id.clone().unwrap_or_else(|| c.objects.get(&existing.id).and_then(|o| o.external_id.clone()));
            state.db.put_scim_object(&s.domain, "User", &existing.id, &email, ext.as_deref(), name.as_deref(), false, now)?;
            set_active(&state, &s, &email, ch.active.unwrap_or(true)).await?;
            let c = ctx(&state, &s.domain).await?;
            let a = c.user(&existing.id).ok_or_else(|| ScimError::not_found("user"))?;
            return Ok(scim_json(StatusCode::CREATED, user_json(&s, a, &c)));
        }
        let actor = Admin::system(&state, format!("scim@{}", s.domain), &s.domain, s.ip.clone());
        let (account, _password) = admin::create_on(&state, &actor, domain_of(&email), &local, name.as_deref()).await?;
        state.directory.invalidate(domain_of(&email));
        admin::mark_new_user(&state, &email);
        state.db.put_scim_object(&s.domain, "User", &account.id, &email, ch.external_id.clone().flatten().as_deref(), name.as_deref(), false, now)?;
        if ch.active == Some(false) {
            set_active(&state, &s, &email, false).await?;
        }
        let c = ctx(&state, &s.domain).await?;
        let a = c.user(&account.id).ok_or_else(|| ScimError::not_found("user"))?;
        Ok(scim_json(StatusCode::CREATED, user_json(&s, a, &c)))
    }
    .await;
    audit(&state, &s, "scim.user_create", &target, r.as_ref().map(|_| ()));
    r
}

/// Apply a change to an existing user; returns the fresh resource.
async fn update_user(state: &AppState, s: &Scim, id: &str, ch: UserChange, replace: bool) -> Result<Value, ScimError> {
    let c = ctx(state, &s.domain).await?;
    let a = c.user(id).ok_or_else(|| ScimError::not_found("user"))?.clone();
    if let Some(u) = &ch.user_name {
        if !u.eq_ignore_ascii_case(&a.email) {
            return Err(ScimError::bad("mutability", "userName (the mailbox address) cannot be changed"));
        }
    }
    let current = a.display_name.clone().unwrap_or_default();
    if let Some(n) = ch.name(&current).filter(|n| *n != current) {
        if n.chars().count() > 128 {
            return Err(ScimError::bad("invalidValue", "name is too long"));
        }
        admin::stalwart(state).patch_account(&a.id, json!({"description": n})).await?;
        state.directory.invalidate(&s.domain);
    }
    let o = c.objects.get(&a.id);
    let ext = match &ch.external_id {
        Some(x) => x.clone(),
        None if replace => None,
        None => o.and_then(|o| o.external_id.clone()),
    };
    state.db.put_scim_object(&s.domain, "User", &a.id, &a.email, ext.as_deref(), ch.name(&current).as_deref().or(o.and_then(|o| o.display_name.as_deref())), false, db::now())?;
    let active = if replace { Some(ch.active.unwrap_or(true)) } else { ch.active };
    if let Some(on) = active {
        if set_active(state, s, &a.email, on).await? {
            audit(state, s, if on { "scim.user_reactivate" } else { "scim.user_suspend" }, &a.email, Ok(()));
        }
    }
    let c = ctx(state, &s.domain).await?;
    let a = c.user(id).ok_or_else(|| ScimError::not_found("user"))?;
    Ok(user_json(s, a, &c))
}

async fn put_user(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> SR {
    let s = authenticate(&state, &headers)?;
    let v: Value = serde_json::from_slice(&body).map_err(|_| ScimError::bad("invalidSyntax", "the body is not JSON"))?;
    let o = v.as_object().ok_or_else(|| ScimError::bad("invalidSyntax", "expected a User object"))?;
    let ch = user_change_from_object(o)?;
    let r = update_user(&state, &s, &id, ch, true).await;
    audit(&state, &s, "scim.user_update", &target_of(&state, &s, "User", &id), r.as_ref().map(|_| ()));
    Ok(scim_json(StatusCode::OK, r?))
}

/// The PATCH operations of a request (RFC 7644 §3.5.2).
fn operations(v: &Value) -> Result<Vec<(String, Option<String>, Value)>, ScimError> {
    let ops = v.get("Operations").or_else(|| v.get("operations")).and_then(Value::as_array).ok_or_else(|| ScimError::bad("invalidSyntax", "expected Operations"))?;
    let _ = PATCH_SCHEMA;
    ops.iter()
        .map(|op| {
            let name = op.get("op").and_then(Value::as_str).ok_or_else(|| ScimError::bad("invalidSyntax", "each operation needs op"))?.to_ascii_lowercase();
            if !matches!(name.as_str(), "add" | "replace" | "remove") {
                return Err(ScimError::bad("invalidSyntax", format!("unknown op {name}")));
            }
            let path = op.get("path").and_then(Value::as_str).map(str::to_string).filter(|p| !p.is_empty());
            Ok((name, path, op.get("value").cloned().unwrap_or(Value::Null)))
        })
        .collect()
}

async fn patch_user(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> SR {
    let s = authenticate(&state, &headers)?;
    let v: Value = serde_json::from_slice(&body).map_err(|_| ScimError::bad("invalidSyntax", "the body is not JSON"))?;
    let r: Result<Value, ScimError> = async {
        let mut ch = UserChange::default();
        for (op, path, value) in operations(&v)? {
            match (op.as_str(), path) {
                ("remove", Some(p)) if p.eq_ignore_ascii_case("externalId") => ch.external_id = Some(None),
                ("remove", _) => {}
                (_, Some(p)) => apply_user_attr(&mut ch, &p, &value)?,
                (_, None) => {
                    let o = value.as_object().ok_or_else(|| ScimError::bad("invalidValue", "a path-less operation needs an object value"))?;
                    let more = user_change_from_object(o)?;
                    ch = merge(ch, more);
                }
            }
        }
        update_user(&state, &s, &id, ch, false).await
    }
    .await;
    audit(&state, &s, "scim.user_update", &target_of(&state, &s, "User", &id), r.as_ref().map(|_| ()));
    Ok(scim_json(StatusCode::OK, r?))
}

fn merge(a: UserChange, b: UserChange) -> UserChange {
    UserChange {
        user_name: b.user_name.or(a.user_name),
        display: b.display.or(a.display),
        given: b.given.or(a.given),
        family: b.family.or(a.family),
        formatted: b.formatted.or(a.formatted),
        active: b.active.or(a.active),
        external_id: b.external_id.or(a.external_id),
    }
}

/// The email (or group address) behind an id, for the audit trail.
fn target_of(state: &AppState, s: &Scim, kind: &str, id: &str) -> String {
    state.db.scim_object(&s.domain, kind, id).ok().flatten().map(|o| o.email).unwrap_or_else(|| format!("{kind} {id} on {}", s.domain))
}

/// DELETE: suspend, never destroy; the user then answers 404 to SCIM.
async fn delete_user(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>) -> Result<StatusCode, ScimError> {
    let s = authenticate(&state, &headers)?;
    let mut target = format!("User {id} on {}", s.domain);
    let r: Result<(), ScimError> = async {
        let c = ctx(&state, &s.domain).await?;
        let a = c.user(&id).ok_or_else(|| ScimError::not_found("user"))?.clone();
        target = a.email.clone();
        set_active(&state, &s, &a.email, false).await?;
        let o = c.objects.get(&a.id);
        state.db.put_scim_object(&s.domain, "User", &a.id, &a.email, o.and_then(|o| o.external_id.as_deref()), o.and_then(|o| o.display_name.as_deref()), true, db::now())?;
        Ok(())
    }
    .await;
    audit(&state, &s, "scim.user_delete", &target, r.as_ref().copied());
    r.map(|()| StatusCode::NO_CONTENT)
}

/* ---------------- groups ---------------- */

struct GCtx {
    principals: Vec<Principal>,
    users: Vec<ManagedAccount>,
    groups: Vec<crate::sso_store::ScimObject>,
}

async fn gctx(state: &AppState, domain: &str) -> Result<GCtx, ScimError> {
    let sw = admin::stalwart(state);
    let principals = sw.principals().await?;
    let domains = sso::verified_domains(state, domain);
    let users = sw.list_managed().await?.into_iter().filter(|a| domains.iter().any(|d| d == domain_of(&a.email)) && !admin::is_hidden(state, a)).collect();
    let groups = state.db.scim_objects(domain, "Group")?.into_iter().filter(|g| !g.deleted).collect();
    Ok(GCtx { principals, users, groups })
}

impl GCtx {
    fn group(&self, id: &str) -> Option<&crate::sso_store::ScimObject> {
        self.groups.iter().find(|g| g.object_id == id).filter(|g| self.principals.iter().any(|p| p.id == g.object_id && p.kind == "Group"))
    }
    fn members(&self, gid: &str) -> Vec<&ManagedAccount> {
        self.users.iter().filter(|u| self.principals.iter().any(|p| p.id == u.id && p.groups.iter().any(|g| g == gid))).collect()
    }
}

fn group_json(s: &Scim, g: &crate::sso_store::ScimObject, c: &GCtx) -> Value {
    let members: Vec<Value> = c.members(&g.object_id).iter().map(|u| json!({"value": u.id, "display": u.email, "$ref": format!("{}/Users/{}", s.base, u.id)})).collect();
    let mut v = json!({
        "schemas": [GROUP_SCHEMA],
        "id": g.object_id,
        "displayName": g.display_name.clone().unwrap_or_else(|| g.email.clone()),
        "members": members,
        "meta": {"resourceType": "Group", "created": ts(g.created_at), "lastModified": ts(g.updated_at), "location": format!("{}/Groups/{}", s.base, g.object_id)},
    });
    if let Some(x) = &g.external_id {
        v["externalId"] = json!(x);
    }
    v
}

async fn list_groups(State(state): State<AppState>, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> SR {
    let s = authenticate(&state, &headers)?;
    let filter = parse_filter(q.get("filter").map(String::as_str).unwrap_or(""))?;
    let c = gctx(&state, &s.domain).await?;
    let excluded = q.get("excludedAttributes").is_some_and(|e| e.to_ascii_lowercase().contains("members"));
    let mut out = Vec::new();
    for g in c.groups.iter().filter(|g| c.group(&g.object_id).is_some()) {
        let keep = match &filter {
            None => true,
            Some((attr, v)) => match attr.as_str() {
                "displayname" => g.display_name.as_deref().is_some_and(|d| d.eq_ignore_ascii_case(v)),
                "externalid" => g.external_id.as_deref() == Some(v.as_str()),
                "id" => g.object_id == *v,
                _ => return Err(ScimError::bad("invalidFilter", format!("cannot filter groups on {attr}"))),
            },
        };
        if keep {
            let mut j = group_json(&s, g, &c);
            if excluded {
                j.as_object_mut().map(|o| o.remove("members"));
            }
            out.push(j);
        }
    }
    let (start, count) = paging(&q);
    Ok(list_response(out, start, count))
}

async fn get_group(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>) -> SR {
    let s = authenticate(&state, &headers)?;
    let c = gctx(&state, &s.domain).await?;
    let g = c.group(&id).ok_or_else(|| ScimError::not_found("group"))?;
    Ok(scim_json(StatusCode::OK, group_json(&s, g, &c)))
}

/// A mailbox name from a display name: "Sales Team (EU)" → "sales-team-eu".
fn slug(name: &str) -> String {
    let mut out = String::new();
    for ch in name.trim().to_ascii_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
        } else if !out.ends_with('-') && !out.is_empty() {
            out.push('-');
        }
    }
    let out: String = out.trim_matches('-').chars().take(56).collect();
    let out = out.trim_matches('-').to_string();
    if out.is_empty() { "group".into() } else { out }
}

fn member_ids(v: &Value) -> Vec<String> {
    v.as_array()
        .map(|a| a.iter().filter_map(|m| m.get("value").and_then(Value::as_str).map(str::to_string)).collect())
        .unwrap_or_default()
}

/// Set group membership to exactly `want` (user ids), touching only changes.
async fn set_members(state: &AppState, c: &GCtx, gid: &str, want: &BTreeSet<String>) -> Result<(), ScimError> {
    for id in want {
        if !c.users.iter().any(|u| &u.id == id) {
            return Err(ScimError::bad("invalidValue", format!("member {id} is not a user in this workspace")));
        }
    }
    let have: BTreeSet<String> = c.members(gid).iter().map(|u| u.id.clone()).collect();
    let mut updates = Map::new();
    for id in want.difference(&have) {
        updates.insert(id.clone(), json!({ format!("memberGroupIds/{gid}"): true }));
    }
    for id in have.difference(want) {
        updates.insert(id.clone(), json!({ format!("memberGroupIds/{gid}"): null }));
    }
    admin::stalwart(state).update_accounts(Value::Object(updates)).await?;
    Ok(())
}

async fn create_group(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> SR {
    let s = authenticate(&state, &headers)?;
    let v: Value = serde_json::from_slice(&body).map_err(|_| ScimError::bad("invalidSyntax", "the body is not JSON"))?;
    let display = v.get("displayName").and_then(Value::as_str).map(str::trim).unwrap_or("").to_string();
    let mut target = format!("{display} on {}", s.domain);
    let r: Result<Response, ScimError> = async {
        if display.is_empty() || display.chars().count() > 128 {
            return Err(ScimError::bad("invalidValue", "displayName is required (at most 128 characters)"));
        }
        let c = gctx(&state, &s.domain).await?;
        if c.groups.iter().any(|g| g.display_name.as_deref().is_some_and(|d| d.eq_ignore_ascii_case(&display))) {
            return Err(ScimError::new(StatusCode::CONFLICT, Some("uniqueness"), format!("a group named {display} exists")));
        }
        let sw = admin::stalwart(&state);
        let base = slug(&display);
        let mut gid = None;
        let mut email = String::new();
        for n in 0..10 {
            let local = if n == 0 { base.clone() } else { format!("{base}-{}", n + 1) };
            email = format!("{local}@{}", s.domain);
            let taken = c.principals.iter().any(|p| p.email == email) || c.users.iter().any(|u| u.aliases.iter().any(|a| format!("{a}@{}", s.domain) == email));
            if taken {
                continue;
            }
            match sw.create_group(&email, &display).await {
                Ok(id) => {
                    gid = Some(id);
                    break;
                }
                Err(e) if e.status == StatusCode::CONFLICT => continue,
                Err(e) => return Err(e.into()),
            }
        }
        let gid = gid.ok_or_else(|| ScimError::new(StatusCode::CONFLICT, Some("uniqueness"), "no free address for this group"))?;
        target = email.clone();
        let ext = v.get("externalId").and_then(Value::as_str);
        state.db.put_scim_object(&s.domain, "Group", &gid, &email, ext, Some(&display), false, db::now())?;
        let c = gctx(&state, &s.domain).await?;
        let want: BTreeSet<String> = member_ids(v.get("members").unwrap_or(&Value::Null)).into_iter().collect();
        if !want.is_empty() {
            set_members(&state, &c, &gid, &want).await?;
        }
        let c = gctx(&state, &s.domain).await?;
        let g = c.group(&gid).ok_or_else(|| ScimError::not_found("group"))?;
        Ok(scim_json(StatusCode::CREATED, group_json(&s, g, &c)))
    }
    .await;
    audit(&state, &s, "scim.group_create", &target, r.as_ref().map(|_| ()));
    r
}

async fn rename_group(state: &AppState, s: &Scim, g: &crate::sso_store::ScimObject, display: Option<&str>, ext: Option<Option<&str>>) -> Result<(), ScimError> {
    let mut name = g.display_name.clone();
    if let Some(d) = display.map(str::trim).filter(|d| !d.is_empty()) {
        if d.chars().count() > 128 {
            return Err(ScimError::bad("invalidValue", "displayName is too long"));
        }
        if Some(d) != g.display_name.as_deref() {
            admin::stalwart(state).patch_account(&g.object_id, json!({"description": d})).await?;
            name = Some(d.to_string());
        }
    }
    let ext = match ext {
        Some(x) => x.map(str::to_string),
        None => g.external_id.clone(),
    };
    state.db.put_scim_object(&s.domain, "Group", &g.object_id, &g.email, ext.as_deref(), name.as_deref(), false, db::now())?;
    Ok(())
}

async fn put_group(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> SR {
    let s = authenticate(&state, &headers)?;
    let v: Value = serde_json::from_slice(&body).map_err(|_| ScimError::bad("invalidSyntax", "the body is not JSON"))?;
    let r: Result<Value, ScimError> = async {
        let c = gctx(&state, &s.domain).await?;
        let g = c.group(&id).ok_or_else(|| ScimError::not_found("group"))?.clone();
        rename_group(&state, &s, &g, v.get("displayName").and_then(Value::as_str), Some(v.get("externalId").and_then(Value::as_str))).await?;
        let want: BTreeSet<String> = member_ids(v.get("members").unwrap_or(&Value::Null)).into_iter().collect();
        set_members(&state, &c, &id, &want).await?;
        let c = gctx(&state, &s.domain).await?;
        Ok(group_json(&s, c.group(&id).ok_or_else(|| ScimError::not_found("group"))?, &c))
    }
    .await;
    audit(&state, &s, "scim.group_update", &target_of(&state, &s, "Group", &id), r.as_ref().map(|_| ()));
    Ok(scim_json(StatusCode::OK, r?))
}

/// `members[value eq "id"]` → `id`.
fn member_filter(path: &str) -> Option<String> {
    let inner = path.trim().strip_prefix("members[")?.strip_suffix(']')?;
    match parse_filter(inner) {
        Ok(Some((attr, v))) if attr == "value" => Some(v),
        _ => None,
    }
}

async fn patch_group(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Response, ScimError> {
    let s = authenticate(&state, &headers)?;
    let v: Value = serde_json::from_slice(&body).map_err(|_| ScimError::bad("invalidSyntax", "the body is not JSON"))?;
    let r: Result<(), ScimError> = async {
        let c = gctx(&state, &s.domain).await?;
        let g = c.group(&id).ok_or_else(|| ScimError::not_found("group"))?.clone();
        let mut want: BTreeSet<String> = c.members(&id).iter().map(|u| u.id.clone()).collect();
        let mut display: Option<String> = None;
        let mut ext: Option<Option<String>> = None;
        for (op, path, value) in operations(&v)? {
            let p = path.as_deref().map(|p| p.to_ascii_lowercase());
            match (op.as_str(), p.as_deref()) {
                ("add", Some("members")) => want.extend(member_ids(&value)),
                ("replace", Some("members")) => want = member_ids(&value).into_iter().collect(),
                ("remove", Some("members")) => {
                    let ids = member_ids(&value);
                    if ids.is_empty() {
                        want.clear();
                    } else {
                        for i in ids {
                            want.remove(&i);
                        }
                    }
                }
                ("remove", Some(pp)) if pp.starts_with("members[") => {
                    let i = member_filter(path.as_deref().unwrap_or("")).ok_or_else(|| ScimError::bad("invalidPath", format!("unsupported path {pp}")))?;
                    want.remove(&i);
                }
                ("add" | "replace", Some("displayname")) => display = value.as_str().map(str::to_string),
                ("add" | "replace", Some("externalid")) => ext = Some(value.as_str().map(str::to_string)),
                ("remove", Some("externalid")) => ext = Some(None),
                ("add" | "replace", None) => {
                    if let Some(d) = value.get("displayName").and_then(Value::as_str) {
                        display = Some(d.to_string());
                    }
                    if let Some(x) = value.get("externalId") {
                        ext = Some(x.as_str().map(str::to_string));
                    }
                    if let Some(m) = value.get("members") {
                        if op == "replace" {
                            want = member_ids(m).into_iter().collect();
                        } else {
                            want.extend(member_ids(m));
                        }
                    }
                }
                (_, other) => return Err(ScimError::bad("invalidPath", format!("unsupported path {}", other.unwrap_or("")))),
            }
        }
        rename_group(&state, &s, &g, display.as_deref(), ext.as_ref().map(|x| x.as_deref())).await?;
        set_members(&state, &c, &id, &want).await
    }
    .await;
    audit(&state, &s, "scim.group_update", &target_of(&state, &s, "Group", &id), r.as_ref().copied());
    r?;
    // Entra and Okta accept 204 for PATCH; it also avoids echoing large member lists.
    Ok(StatusCode::NO_CONTENT.into_response())
}

/// DELETE: members lose access and the group disappears from SCIM; its
/// mailbox (and mail) stays for an admin to decide.
async fn delete_group(State(state): State<AppState>, headers: HeaderMap, Path(id): Path<String>) -> Result<StatusCode, ScimError> {
    let s = authenticate(&state, &headers)?;
    let target = target_of(&state, &s, "Group", &id);
    let r: Result<(), ScimError> = async {
        let c = gctx(&state, &s.domain).await?;
        let g = c.group(&id).ok_or_else(|| ScimError::not_found("group"))?.clone();
        set_members(&state, &c, &id, &BTreeSet::new()).await?;
        state.db.put_scim_object(&s.domain, "Group", &g.object_id, &g.email, g.external_id.as_deref(), g.display_name.as_deref(), true, db::now())?;
        Ok(())
    }
    .await;
    audit(&state, &s, "scim.group_delete", &target, r.as_ref().copied());
    r.map(|()| StatusCode::NO_CONTENT)
}

/* ---------------- token management (admin) ---------------- */

/// `POST /api/v1/admin/sso/scim-token` → 201 `{token, baseUrl}`; the token is
/// shown once and replaces any earlier one.
pub async fn create_token(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Response, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let had = state.db.scim_token_info(&admin.domain)?.is_some();
    let token = format!("{TOKEN_PREFIX}{}", crate::session::new_id());
    let hint = format!("…{}", &token[token.len() - 4..]);
    let r = state.db.set_scim_token(&admin.domain, &token_hash(&token), &hint, &admin.email, db::now());
    security::record(&state, &admin.email, if had { "sso.scim_token_replace" } else { "sso.scim_token_create" }, &admin.domain, if r.is_ok() { "ok" } else { "error" }, &admin.ip);
    r?;
    let base = format!("{}/scim/v2", state.sso.settings.redirect_base.clone().unwrap_or_default());
    Ok(admin::no_store(StatusCode::CREATED, json!({"token": token, "baseUrl": base, "hint": hint})))
}

/// `DELETE /api/v1/admin/sso/scim-token`: provisioning stops at once.
pub async fn delete_token(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let gone = state.db.delete_scim_token(&admin.domain)?;
    security::record(&state, &admin.email, "sso.scim_token_revoke", &admin.domain, if gone { "ok" } else { "not_found" }, &admin.ip);
    if gone { Ok(StatusCode::NO_CONTENT) } else { Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "no provisioning token")) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters() {
        assert_eq!(parse_filter(r#"userName eq "kwame@x.test""#).unwrap(), Some(("username".into(), "kwame@x.test".into())));
        assert_eq!(parse_filter(r#"externalId EQ "a b""#).unwrap(), Some(("externalid".into(), "a b".into())));
        assert_eq!(parse_filter("").unwrap(), None);
        assert!(parse_filter(r#"userName sw "k""#).is_err());
        assert!(parse_filter("userName eq kwame").is_err());
        assert_eq!(member_filter(r#"members[value eq "n12"]"#).as_deref(), Some("n12"));
        assert_eq!(member_filter("members"), None);
    }

    #[test]
    fn slugs_and_names() {
        assert_eq!(slug("Sales Team (EU)"), "sales-team-eu");
        assert_eq!(slug("!!!"), "group");
        assert_eq!(split_name("Kwame Mensah Jr"), ("Kwame".into(), "Mensah Jr".into()));
        let mut ch = UserChange::default();
        apply_user_attr(&mut ch, "name.givenName", &json!("Ama")).unwrap();
        assert_eq!(ch.name("Kwame Mensah").as_deref(), Some("Ama Mensah"));
        apply_user_attr(&mut ch, "active", &json!("False")).unwrap();
        assert_eq!(ch.active, Some(false));
        assert!(apply_user_attr(&mut ch, "active", &json!("nope")).is_err());
        apply_user_attr(&mut ch, &format!("{USER_SCHEMA}:displayName"), &json!("A B")).unwrap();
        assert_eq!(ch.display.as_deref(), Some("A B"));
    }

    #[test]
    fn token_hash_is_hex_sha256() {
        assert_eq!(token_hash("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }
}
