//! Single sign-on: "Continue with Google / Microsoft / your company", the
//! per-workspace settings behind it, and the admin API (see CONTRACT.md).
//!
//! Rules (the protocol checks are in `oidc.rs`):
//! - Settings belong to a workspace (keyed by its primary domain) and apply
//!   to every domain the workspace has verified (`domains_setup`: the primary
//!   domain is provisioned by the operator; added domains are proven with a
//!   `_fllare-verify` TXT record). A provider is offered only when the server
//!   has that app configured (env) and the workspace enabled it. Unknown or
//!   unverified domains get password sign-in only.
//! - An outside identity is keyed on its immutable id (Google `sub`,
//!   Microsoft `tid`+`oid`, company `iss`+`sub`). The first sign-in links it
//!   to the mailbox with the asserted email, which must be on the workspace
//!   domain and must already exist (admin-created or SCIM) unless the
//!   workspace turned on just-in-time creation. A mailbox that already has a
//!   linked identity is never linked to another one by email.
//! - The session is a normal gateway session; Stalwart is reached with the
//!   master-user login, so no mailbox password is needed. Suspension is
//!   respected. The second step (TOTP) follows the usual rules unless the
//!   workspace trusts its identity provider's MFA (checked against `amr`
//!   when the token carries one).
//! - "SSO only" refuses password sign-in for the domain, except for the
//!   break-glass owners (password plus two-step, always), refuses the
//!   password at the JMAP proxy, and (with `FLLARE_GATEWAY_EGRESS`) restricts
//!   everyone else's mailbox password to the gateway's address, so mail apps
//!   need app passwords.

use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use secrecy::SecretString;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{
    admin::{self, domain_of, require_admin, Admin},
    audit::format_utc,
    crypto, db,
    error::ApiError,
    oidc::{self, Kind, OidcError, PendingInput, PendingStore, Provider, SsoSettings, Verified},
    security,
    session::{self, ChallengeKind, Credentials},
    sso_store::IdentityKey,
    AppState,
};

pub const STATE_COOKIE: &str = "fllare_sso";
const COOKIE_PATH: &str = "/api/v1/auth/sso";
/// An SSO session may make sensitive changes (app passwords, turning off
/// two-step) for this long after the identity provider confirmed the person.
pub const REAUTH_WINDOW: i64 = 10 * 60;
const HANDOFF_TTL: Duration = Duration::from_secs(120);
const MAX_BREAK_GLASS: usize = 5;

/* ---------------- runtime ---------------- */

/// Single sign-on state shared by the handlers.
pub struct SsoRuntime {
    pub settings: SsoSettings,
    pub http: reqwest::Client,
    pub meta: oidc::MetaCache,
    pub pending: PendingStore,
    pub handoffs: HandoffStore,
}

impl SsoRuntime {
    pub fn new(settings: SsoSettings) -> Self {
        Self { settings, http: oidc::http_client(), meta: oidc::MetaCache::default(), pending: PendingStore::default(), handoffs: HandoffStore::default() }
    }
}

/// A second step waiting to be picked up by the sign-in page after the
/// identity provider sent the browser back. Bound to the browser by the
/// `fllare_sso` cookie; works once.
struct Handoff {
    binding: String,
    body: Value,
    created: Instant,
}

#[derive(Default)]
pub struct HandoffStore {
    map: Mutex<HashMap<String, Handoff>>,
}

impl HandoffStore {
    fn put(&self, binding: &str, body: Value) -> String {
        let mut m = self.map.lock().unwrap_or_else(|e| e.into_inner());
        m.retain(|_, h| h.created.elapsed() < HANDOFF_TTL);
        let id = session::new_id();
        m.insert(id.clone(), Handoff { binding: binding.to_string(), body, created: Instant::now() });
        id
    }
    fn take(&self, id: &str, binding: &str) -> Option<Value> {
        let mut m = self.map.lock().unwrap_or_else(|e| e.into_inner());
        let ok = m.get(id).is_some_and(|h| h.created.elapsed() < HANDOFF_TTL && crypto::digest_eq(&h.binding, binding));
        if ok {
            m.remove(id).map(|h| h.body)
        } else {
            None
        }
    }
}

/* ---------------- workspace settings ---------------- */

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct GoogleCfg {
    pub enabled: bool,
    /// The Google Workspace primary domain (`hd`); empty = the workspace domain.
    pub hosted_domain: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct MicrosoftCfg {
    pub enabled: bool,
    /// The Entra tenant id the workspace signs in from (required).
    pub tenant_id: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct OidcCfg {
    pub enabled: bool,
    /// Shown as "Continue with <name>".
    pub name: String,
    pub issuer: String,
    pub client_id: String,
    pub email_claim: String,
    pub name_claim: String,
}

/// One workspace's sign-in settings (stored as JSON in `sso_config`).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct WorkspaceSso {
    pub google: GoogleCfg,
    pub microsoft: MicrosoftCfg,
    pub oidc: OidcCfg,
    pub sso_only: bool,
    pub break_glass: Vec<String>,
    pub jit: bool,
    pub trust_idp_mfa: bool,
}

pub struct Loaded {
    pub cfg: WorkspaceSso,
    pub sealed_secret: Option<Vec<u8>>,
}

pub fn load(state: &AppState, domain: &str) -> Result<Loaded, ApiError> {
    Ok(match state.db.sso_config(domain)? {
        Some((json, sealed)) => Loaded {
            cfg: serde_json::from_str(&json).unwrap_or_else(|e| {
                tracing::error!(%domain, error = %e, "unreadable SSO settings; treating SSO as off");
                WorkspaceSso::default()
            }),
            sealed_secret: sealed,
        },
        None => Loaded { cfg: WorkspaceSso::default(), sealed_secret: None },
    })
}

fn secret_aad(domain: &str) -> String {
    format!("sso-secret:{domain}")
}

/// The workspace (primary domain) a domain belongs to, if it is the primary
/// domain of a workspace (an org admin is on it) or a verified added domain.
pub fn workspace_of(state: &AppState, domain: &str) -> Result<Option<String>, ApiError> {
    Ok(crate::workspaces::by_domain(state, domain)?.map(|w| w.primary_domain))
}

/// Every domain of workspace `ws` that SSO may attach identities on: only
/// proven ones (a primary domain from signup counts once its TXT is seen).
pub fn verified_domains(state: &AppState, ws: &str) -> Vec<String> {
    crate::domains_setup::verified_domains(state, ws)
}

/// The provider definition for one sign-in, or why it is not available.
fn provider_for(state: &AppState, domain: &str, l: &Loaded, kind: Kind) -> Result<Provider, &'static str> {
    let s = &state.sso.settings;
    match kind {
        Kind::Google => {
            let app = s.google.as_ref().ok_or("not_configured")?;
            if !l.cfg.google.enabled {
                return Err("not_enabled");
            }
            let hd = if l.cfg.google.hosted_domain.is_empty() { domain.to_string() } else { l.cfg.google.hosted_domain.clone() };
            Ok(Provider {
                kind,
                issuer: app.issuer.clone(),
                client_id: app.client_id.clone(),
                client_secret: app.client_secret.clone(),
                email_claim: "email".into(),
                name_claim: "name".into(),
                restriction: hd,
            })
        }
        Kind::Microsoft => {
            let app = s.microsoft.as_ref().ok_or("not_configured")?;
            if !l.cfg.microsoft.enabled {
                return Err("not_enabled");
            }
            if l.cfg.microsoft.tenant_id.is_empty() {
                return Err("not_configured");
            }
            Ok(Provider {
                kind,
                issuer: app.issuer.clone(),
                client_id: app.client_id.clone(),
                client_secret: app.client_secret.clone(),
                email_claim: "email".into(),
                name_claim: "name".into(),
                restriction: l.cfg.microsoft.tenant_id.clone(),
            })
        }
        Kind::Oidc => {
            let c = &l.cfg.oidc;
            if !c.enabled {
                return Err("not_enabled");
            }
            if c.issuer.is_empty() || c.client_id.is_empty() {
                return Err("not_configured");
            }
            let keys = state.keys.as_deref().ok_or("not_configured")?;
            let sealed = l.sealed_secret.as_deref().ok_or("not_configured")?;
            let secret = keys.open(&secret_aad(domain), sealed).ok_or("not_configured")?;
            let secret = String::from_utf8(secret.to_vec()).map_err(|_| "not_configured")?;
            Ok(Provider {
                kind,
                issuer: c.issuer.clone(),
                client_id: c.client_id.clone(),
                client_secret: SecretString::from(secret),
                email_claim: if c.email_claim.is_empty() { "email".into() } else { c.email_claim.clone() },
                name_claim: if c.name_claim.is_empty() { "name".into() } else { c.name_claim.clone() },
                restriction: String::new(),
            })
        }
    }
}

fn label(kind: Kind, cfg: &WorkspaceSso) -> String {
    match kind {
        Kind::Google => "Google".into(),
        Kind::Microsoft => "Microsoft".into(),
        Kind::Oidc => if cfg.oidc.name.trim().is_empty() { "your company".into() } else { cfg.oidc.name.trim().to_string() },
    }
}

/// Providers people in workspace `ws` can use right now, in display order.
pub fn usable(state: &AppState, ws: &str, l: &Loaded) -> Result<Vec<Kind>, ApiError> {
    if state.sso.settings.redirect_uri().is_none() || ws.is_empty() {
        return Ok(Vec::new());
    }
    Ok([Kind::Oidc, Kind::Microsoft, Kind::Google].into_iter().filter(|k| provider_for(state, ws, l, *k).is_ok()).collect())
}

/// How password sign-in applies to one person.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PasswordRule {
    Allowed,
    /// SSO only: refused.
    Blocked,
    /// SSO only, but a break-glass owner: password plus two-step.
    BreakGlass,
}

pub fn password_rule(state: &AppState, email: &str) -> Result<PasswordRule, ApiError> {
    let Some(ws) = workspace_of(state, domain_of(email))? else { return Ok(PasswordRule::Allowed) };
    let l = load(state, &ws)?;
    Ok(rule_for(&l.cfg, email))
}

fn rule_for(cfg: &WorkspaceSso, email: &str) -> PasswordRule {
    if !cfg.sso_only {
        PasswordRule::Allowed
    } else if cfg.break_glass.iter().any(|b| b.eq_ignore_ascii_case(email)) {
        PasswordRule::BreakGlass
    } else {
        PasswordRule::Blocked
    }
}

pub fn sso_required() -> ApiError {
    ApiError::new(StatusCode::FORBIDDEN, "sso_required", "your workspace signs in with single sign-on")
}

/* ---------------- identifier-first discovery ---------------- */

#[derive(Deserialize)]
pub struct DiscoverQuery {
    #[serde(default)]
    email: String,
}

/// `GET /api/v1/auth/discover?email=` → which sign-in methods apply. The
/// answer depends only on the domain, so it never reveals whether a person
/// exists (unknown people on a domain get exactly the same answer).
pub async fn discover(State(state): State<AppState>, Query(q): Query<DiscoverQuery>) -> Result<Response, ApiError> {
    let email = q.email.trim().to_ascii_lowercase();
    let domain = match email.rsplit_once('@') {
        Some((l, d)) if !l.is_empty() && d.contains('.') && !d.contains(char::is_whitespace) && d.len() <= 253 => d.to_string(),
        _ => return Err(ApiError::bad_request("enter a full email address")),
    };
    let ws = workspace_of(&state, &domain)?;
    let l = match &ws {
        Some(ws) => load(&state, ws)?,
        None => Loaded { cfg: WorkspaceSso::default(), sealed_secret: None },
    };
    let providers = usable(&state, ws.as_deref().unwrap_or(""), &l)?;
    let list: Vec<Value> = providers
        .iter()
        .map(|k| json!({"id": k.id(), "name": label(*k, &l.cfg), "label": format!("Continue with {}", label(*k, &l.cfg))}))
        .collect();
    let mut resp = Json(json!({
        "domain": domain,
        "password": !l.cfg.sso_only,
        "ssoOnly": l.cfg.sso_only,
        "providers": list,
    }))
    .into_response();
    resp.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(resp)
}

/* ---------------- start ---------------- */

#[derive(Deserialize)]
pub struct StartQuery {
    #[serde(default)]
    provider: String,
    #[serde(default)]
    email: String,
    #[serde(default, rename = "return")]
    return_to: String,
}

/// Only same-origin paths (no scheme, no `//host`, no backslashes).
pub fn safe_return(r: &str) -> String {
    safe_return_with_default(r, "/")
}

pub fn safe_return_with_default(r: &str, default: &str) -> String {
    let ok = r.starts_with('/')
        && !r.starts_with("//")
        && !r.contains('\\')
        && r.len() <= 200
        && r.chars().all(|c| c.is_ascii_alphanumeric() || "/#?=&._-".contains(c));
    if ok { r.to_string() } else { default.to_string() }
}

fn state_cookie(value: &str, max_age: u64, secure: bool) -> String {
    let secure = if secure { "; Secure" } else { "" };
    // Lax (not Strict): the identity provider's redirect back is a cross-site navigation.
    format!("{STATE_COOKIE}={value}; HttpOnly; SameSite=Lax; Path={COOKIE_PATH}; Max-Age={max_age}{secure}")
}

fn cookie_value<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|p| p.trim().split_once('='))
        .find(|(n, _)| *n == name)
        .map(|(_, v)| v.trim())
}

fn redirect(location: &str, cookies: &[String]) -> Response {
    let mut resp = StatusCode::SEE_OTHER.into_response();
    let h = resp.headers_mut();
    if let Ok(v) = HeaderValue::from_str(location) {
        h.insert(header::LOCATION, v);
    }
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    for c in cookies {
        if let Ok(v) = HeaderValue::from_str(c) {
            h.append(header::SET_COOKIE, v);
        }
    }
    resp
}

fn error_redirect(root: &str, code: &str, secure: bool) -> Response {
    redirect(&format!("{root}#sso_error={code}"), &[state_cookie("", 0, secure)])
}

/// `GET /api/v1/auth/sso/start?provider=&email=&return=`: a top-level
/// navigation from the sign-in page. Redirects to the identity provider.
pub async fn start(State(state): State<AppState>, headers: HeaderMap, Query(q): Query<StartQuery>) -> Response {
    let secure = state.config.cookie_secure;
    let root = state.app_root();
    let email = q.email.trim().to_ascii_lowercase();
    let Some(kind) = Kind::parse(&q.provider) else { return error_redirect(root, "unavailable", secure) };
    let domain = match workspace_of(&state, domain_of(&email)) {
        Ok(Some(ws)) => ws,
        Ok(None) => return error_redirect(root, "unavailable", secure),
        Err(_) => return error_redirect(root, "server_error", secure),
    };
    let Some(redirect_uri) = state.sso.settings.redirect_uri() else { return error_redirect(root, "unavailable", secure) };
    let l = match load(&state, &domain) {
        Ok(l) => l,
        Err(_) => return error_redirect(root, "server_error", secure),
    };
    if !matches!(usable(&state, &domain, &l), Ok(v) if v.contains(&kind)) {
        return error_redirect(root, "unavailable", secure);
    }
    let Ok(provider) = provider_for(&state, &domain, &l, kind) else { return error_redirect(root, "unavailable", secure) };
    let st = session::new_id();
    let s = &state.sso;
    let started = oidc::start(&s.meta, &s.http, &provider, &redirect_uri, &st, &email, s.settings.allow_private_issuers).await;
    let started = match started {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!(provider = kind.id(), %domain, code = e.code, detail = %e.detail, "cannot start single sign-on");
            return error_redirect(root, "provider_unreachable", secure);
        }
    };
    debug_assert_eq!(started.csrf, st);
    // A sign-in from inside a session (re-confirming identity) replaces that session on success.
    let replaces = session::cookie_from_headers(&headers)
        .filter(|id| state.sessions.get(id).is_some_and(|c| c.email.eq_ignore_ascii_case(&email)))
        .map(str::to_string);
    let stored = s.pending.insert(
        &st,
        PendingInput {
            kind,
            domain,
            email_hint: email,
            nonce: started.nonce,
            pkce_verifier: started.pkce_verifier,
            return_to: safe_return_with_default(&q.return_to, root),
            replaces,
        },
    );
    if !stored {
        return error_redirect(root, "busy", secure);
    }
    redirect(&started.url, &[state_cookie(&st, oidc::PENDING_TTL.as_secs(), secure)])
}

/* ---------------- callback ---------------- */

#[derive(Deserialize)]
pub struct CallbackQuery {
    #[serde(default)]
    state: String,
    #[serde(default)]
    code: String,
    #[serde(default)]
    error: String,
}

/// Find (or link, or create) the mailbox for a verified identity.
async fn resolve_mailbox(state: &AppState, domain: &str, l: &Loaded, v: &Verified) -> Result<(String, &'static str), OidcError> {
    let key = IdentityKey { provider: v.kind.id().into(), issuer: v.issuer.clone(), tenant: v.tenant.clone(), subject: v.subject.clone() };
    let internal = |e: ApiError| OidcError::new("server_error", e.message);
    let sw = admin::stalwart(state);
    let accounts = sw.list_managed().await.map_err(internal)?;
    let usable_mailbox = |email: &str| accounts.iter().find(|a| a.email == email).filter(|a| !admin::is_hidden(state, a)).is_some();
    if let Some(row) = state.db.identity_by_key(&key).map_err(internal)? {
        if row.domain != domain {
            return Err(OidcError::new("wrong_workspace", format!("identity is linked to {} in {}", row.email, row.domain)));
        }
        if !usable_mailbox(&row.email) {
            return Err(OidcError::new("no_account", format!("linked mailbox {} no longer exists", row.email)));
        }
        state.db.touch_identity(row.id, db::now()).map_err(internal)?;
        return Ok((row.email, "linked"));
    }
    let claimed = v.email.clone();
    let mail_domain = domain_of(&claimed).to_string();
    if claimed.is_empty() || !verified_domains(state, domain).contains(&mail_domain) {
        return Err(OidcError::new("email_domain_mismatch", format!("the identity's email '{claimed}' is not on a verified domain of {domain}")));
    }
    let mut how = "first_link";
    if !usable_mailbox(&claimed) {
        if accounts.iter().any(|a| a.email == claimed) || !l.cfg.jit {
            return Err(OidcError::new("no_account", format!("no Compact mailbox for {claimed}")));
        }
        let local = claimed.rsplit_once('@').map_or("", |(l, _)| l);
        let actor = Admin::system(state, format!("sso:{}", v.kind.id()), domain, String::new());
        let name = (!v.name.is_empty()).then_some(v.name.as_str());
        let r = admin::create_on(state, &actor, &mail_domain, local, name).await;
        security::record(state, &actor.email, "user.create_jit", &claimed, if r.is_ok() { "ok" } else { r.as_ref().err().map_or("error", |e| e.code) }, "");
        r.map_err(|e| OidcError::new("jit_failed", e.message))?;
        state.directory.invalidate(&mail_domain);
        admin::mark_new_user(state, &claimed);
        how = "jit";
    }
    let linked = state.db.link_identity_if_unlinked(&key, domain, &claimed, &v.email, &format!("sso:{}", v.kind.id()), db::now()).map_err(internal)?;
    if !linked {
        return Err(OidcError::new("already_linked", format!("{claimed} is already linked to another sign-in identity")));
    }
    Ok((claimed, how))
}

/// `GET /api/v1/auth/sso/callback?code=&state=`: where the identity provider
/// sends the browser back. Ends in a redirect: into the app with a session,
/// to the sign-in page's second step, or to the sign-in page with an error.
pub async fn callback(State(state): State<AppState>, headers: HeaderMap, Query(q): Query<CallbackQuery>) -> Response {
    let secure = state.config.cookie_secure;
    let root = state.app_root();
    let o = security::origin(&headers);
    let ip: std::net::IpAddr = o.ip.parse().unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED));
    if let Err(retry) = state.limiter.check(ip) {
        let _ = retry;
        return error_redirect(root, "too_many_attempts", secure);
    }
    // The state must be the one this browser started (login CSRF) and unused (replay).
    let bound = cookie_value(&headers, STATE_COOKIE).unwrap_or("");
    if q.state.is_empty() || !crypto::digest_eq(bound, &q.state) {
        state.limiter.record_failure(ip);
        security::record(&state, "sso", "auth.sso_login", "unknown", "state_mismatch", &o.ip);
        return error_redirect(root, "state_mismatch", secure);
    }
    let Some(p) = state.sso.pending.take(&q.state) else {
        security::record(&state, "sso", "auth.sso_login", "unknown", "state_expired", &o.ip);
        return error_redirect(root, "expired", secure);
    };
    let fail = |target: &str, email: Option<&str>, code: &'static str, detail: &str| {
        tracing::info!(provider = p.kind.id(), domain = %p.domain, code, detail, "single sign-on refused");
        security::record(&state, email.unwrap_or("sso"), "auth.sso_login", &format!("{target} via {}", p.kind.id()), code, &o.ip);
        if let Some(e) = email {
            let _ = state.db.add_signin(db::now(), e, &o.ip, &o.agent, &format!("sso_{code}"));
        }
        error_redirect(root, code, secure)
    };
    let hint = format!("{} ({})", p.email_hint, p.domain);
    if !q.error.is_empty() {
        let code = if q.error == "access_denied" { "cancelled" } else { "provider_error" };
        return fail(&hint, None, code, "the provider returned an error");
    }
    if q.code.is_empty() {
        return fail(&hint, None, "provider_error", "no code");
    }
    let Some(redirect_uri) = state.sso.settings.redirect_uri() else { return fail(&hint, None, "unavailable", "no redirect URI") };
    let l = match load(&state, &p.domain) {
        Ok(l) => l,
        Err(_) => return fail(&hint, None, "server_error", "settings unreadable"),
    };
    // Re-check: the admin may have turned the provider off while the person was away.
    if !matches!(usable(&state, &p.domain, &l), Ok(v) if v.contains(&p.kind)) {
        return fail(&hint, None, "unavailable", "provider no longer enabled");
    }
    let Ok(provider) = provider_for(&state, &p.domain, &l, p.kind) else { return fail(&hint, None, "unavailable", "provider not configured") };
    let s = &state.sso;
    let verified = oidc::finish(&s.meta, &s.http, &provider, &redirect_uri, &q.code, &p.pkce_verifier, &p.nonce, s.settings.allow_private_issuers).await;
    let v = match verified {
        Ok(v) => v,
        Err(e) => {
            state.limiter.record_failure(ip);
            return fail(&hint, None, e.code, &e.detail);
        }
    };
    let (email, how) = match resolve_mailbox(&state, &p.domain, &l, &v).await {
        Ok(x) => x,
        Err(e) => {
            let who = if v.email.is_empty() { hint.clone() } else { v.email.clone() };
            let known = !v.email.is_empty() && verified_domains(&state, &p.domain).iter().any(|d| d == domain_of(&v.email));
            return fail(&who, known.then_some(v.email.as_str()), e.code, &e.detail);
        }
    };
    if how != "linked" {
        security::record(&state, &email, "sso.link", &format!("{email} via {} ({})", p.kind.id(), how), "ok", &o.ip);
    }
    match state.db.suspended(&email) {
        Ok(false) => {}
        Ok(true) => return fail(&email, Some(&email), "suspended", "account suspended"),
        Err(_) => return fail(&email, Some(&email), "server_error", "suspension unreadable"),
    }
    state.limiter.record_success(ip);
    let creds = Credentials::federated(email.clone(), &state.config.admin_user, &state.config.admin_password, p.kind.id());
    let trust_mfa = l.cfg.trust_idp_mfa && v.amr.as_deref().is_none_or(oidc::amr_shows_mfa);
    let second = if trust_mfa {
        None
    } else {
        match (security::two_factor_on(&state, &email), security::two_factor_required(&state, &email)) {
            (Ok(true), _) => Some(ChallengeKind::Verify),
            (Ok(false), Ok(true)) => match state.keys.as_deref() {
                Some(k) => {
                    let secret = crypto::new_secret();
                    let sealed = k.seal(&email, &secret);
                    Some(ChallengeKind::Setup { sealed })
                }
                None => return fail(&email, Some(&email), "server_error", "two-step required but FLLARE_SECRET_KEY missing"),
            },
            (Ok(false), Ok(false)) => None,
            _ => return fail(&email, Some(&email), "server_error", "two-step state unreadable"),
        }
    };
    let target = format!("{email} via {}", p.kind.id());
    if let Some(kind) = second {
        let body = match &kind {
            ChallengeKind::Verify => json!({"twoFactor": "verify"}),
            ChallengeKind::Setup { sealed } => {
                let secret = state.keys.as_deref().and_then(|k| k.open(&email, sealed));
                let Some(secret) = secret else { return fail(&email, Some(&email), "server_error", "cannot open new secret") };
                json!({"twoFactor": "setup", "secret": crypto::base32(&secret), "otpauth": crypto::otpauth_uri(&email, &secret)})
            }
        };
        let challenge = state.challenges.create(creds, kind, o.clone());
        let mut body = body;
        body["challenge"] = json!(challenge);
        body["email"] = json!(email);
        body["provider"] = json!(p.kind.id());
        let binding = session::new_id();
        let id = state.sso.handoffs.put(&binding, body);
        let _ = state.db.add_signin(db::now(), &email, &o.ip, &o.agent, "password_ok");
        security::record(&state, &email, "auth.sso_login", &target, "second_step", &o.ip);
        return redirect(&format!("{root}#sso={id}"), &[state_cookie(&binding, HANDOFF_TTL.as_secs(), secure)]);
    }
    // Confirm the master login works for this mailbox before handing out a session.
    if let Err(e) = crate::auth::jmap_session(&state, &creds).await {
        return fail(&email, Some(&email), "server_error", &e.message);
    }
    if let Some(old) = &p.replaces {
        state.sessions.remove(old);
    }
    let id = state.sessions.create_from(creds, o.clone());
    let _ = state.db.add_signin(db::now(), &email, &o.ip, &o.agent, "ok");
    security::record(&state, &email, "auth.sso_login", &target, "ok", &o.ip);
    redirect(&p.return_to, &[session::session_cookie(&id, secure), state_cookie("", 0, secure)])
}

#[derive(Deserialize)]
struct HandoffBody {
    id: String,
}

/// `POST /api/v1/auth/sso/handoff {id}`: the sign-in page collects the
/// second step it was sent to (`/#sso=<id>`). Needs the browser's
/// `fllare_sso` cookie; works once.
pub async fn handoff(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    let HandoffBody { id } = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"id\"}"))?;
    let binding = cookie_value(&headers, STATE_COOKIE).unwrap_or("");
    let v = state
        .sso
        .handoffs
        .take(&id, binding)
        .ok_or_else(|| ApiError::new(StatusCode::UNAUTHORIZED, "challenge_expired", "sign in again"))?;
    let mut resp = admin::no_store(StatusCode::OK, v);
    if let Ok(c) = HeaderValue::from_str(&state_cookie("", 0, state.config.cookie_secure)) {
        resp.headers_mut().append(header::SET_COOKIE, c);
    }
    Ok(resp)
}

/* ---------------- admin API ---------------- */

fn unprocessable(code: &'static str, msg: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, msg)
}

fn identity_json(i: &crate::sso_store::Identity) -> Value {
    json!({
        "id": i.id,
        "email": i.email,
        "provider": i.provider,
        "issuer": i.issuer,
        "tenant": i.tenant,
        "subject": i.subject,
        "claimedEmail": i.claimed_email,
        "createdAt": format_utc(i.created_at.max(0) as u64),
        "lastUsed": i.last_used.map(|t| format_utc(t.max(0) as u64)),
    })
}

/// Org admins on the workspace domain (the only people who can be break-glass owners).
fn domain_admins(state: &AppState, domain: &str) -> Vec<String> {
    crate::workspaces::admins_of(state, domain)
}

fn settings_json(state: &AppState, admin: &Admin) -> Result<Value, ApiError> {
    let l = load(state, &admin.domain)?;
    let c = &l.cfg;
    let s = &state.sso.settings;
    let scim = state.db.scim_token_info(&admin.domain)?;
    let admins: Vec<Value> = domain_admins(state, &admin.domain)
        .iter()
        .map(|e| json!({"email": e, "twoFactor": security::two_factor_on(state, e).unwrap_or(false)}))
        .collect();
    let base = s.redirect_base.clone().unwrap_or_default();
    Ok(json!({
        "domain": admin.domain,
        "domains": verified_domains(state, &admin.domain),
        "redirectUri": s.redirect_uri(),
        "available": {
            "google": s.google.is_some(),
            "microsoft": s.microsoft.is_some(),
            "secretKey": state.keys.is_some(),
            "redirect": s.redirect_uri().is_some(),
            // With FLLARE_GATEWAY_EGRESS set, SSO only also stops the mailbox password in mail apps.
            "protectsMailApps": !state.config.gateway_egress.is_empty(),
        },
        "config": {
            "google": c.google,
            "microsoft": c.microsoft,
            "oidc": {
                "enabled": c.oidc.enabled, "name": c.oidc.name, "issuer": c.oidc.issuer, "clientId": c.oidc.client_id,
                "emailClaim": if c.oidc.email_claim.is_empty() { "email" } else { c.oidc.email_claim.as_str() },
                "nameClaim": if c.oidc.name_claim.is_empty() { "name" } else { c.oidc.name_claim.as_str() },
                "hasSecret": l.sealed_secret.is_some(),
            },
            "ssoOnly": c.sso_only,
            "breakGlass": c.break_glass,
            "jit": c.jit,
            "trustIdpMfa": c.trust_idp_mfa,
        },
        "active": usable(state, &admin.domain, &l)?.iter().map(|k| k.id()).collect::<Vec<_>>(),
        "admins": admins,
        "scim": {
            "enabled": scim.is_some(),
            "baseUrl": format!("{base}/scim/v2"),
            "hint": scim.as_ref().map(|t| t.hint.clone()),
            "createdAt": scim.as_ref().map(|t| format_utc(t.created_at.max(0) as u64)),
            "createdBy": scim.as_ref().map(|t| t.created_by.clone()),
            "lastUsed": scim.as_ref().and_then(|t| t.last_used).map(|t| format_utc(t.max(0) as u64)),
        },
        "identities": state.db.identities(&admin.domain, "")?.len(),
    }))
}

/// `GET /api/v1/admin/sso`
pub async fn admin_get(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    Ok(Json(settings_json(&state, &admin)?))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct OidcPatch {
    enabled: Option<bool>,
    name: Option<String>,
    issuer: Option<String>,
    client_id: Option<String>,
    client_secret: Option<String>,
    /// Forget the stored client secret (the connector must then be off).
    clear_secret: bool,
    email_claim: Option<String>,
    name_claim: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct SsoPatch {
    google: Option<GoogleCfg>,
    microsoft: Option<MicrosoftCfg>,
    oidc: Option<OidcPatch>,
    sso_only: Option<bool>,
    break_glass: Option<Vec<String>>,
    jit: Option<bool>,
    trust_idp_mfa: Option<bool>,
}

fn is_guid(s: &str) -> bool {
    let parts: Vec<&str> = s.split('-').collect();
    parts.len() == 5
        && [8, 4, 4, 4, 12].iter().zip(&parts).all(|(n, p)| p.len() == *n && p.chars().all(|c| c.is_ascii_hexdigit()))
}

fn valid_domain(d: &str) -> bool {
    d.len() <= 253 && d.contains('.') && d.split('.').all(|l| !l.is_empty() && l.len() <= 63 && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
}

fn valid_claim(c: &str) -> bool {
    !c.is_empty() && c.len() <= 64 && c.chars().all(|ch| ch.is_ascii_alphanumeric() || "_-.:/".contains(ch))
}

/// `PUT /api/v1/admin/sso` with any subset of the settings. Each change is
/// validated and audited.
pub async fn admin_put(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let p: SsoPatch = serde_json::from_slice(&body).map_err(|e| ApiError::bad_request(format!("invalid settings: {e}")))?;
    let old = load(&state, &admin.domain)?;
    let mut c = old.cfg.clone();
    let mut new_secret: Option<Option<Vec<u8>>> = None;
    let mut changes: Vec<(String, String)> = Vec::new();
    let result: Result<(), ApiError> = async {
        if let Some(g) = p.google {
            let hd = g.hosted_domain.trim().to_ascii_lowercase();
            if !hd.is_empty() && !valid_domain(&hd) {
                return Err(unprocessable("invalid_domain", "the Google Workspace domain is not a domain name"));
            }
            if g.enabled && state.sso.settings.google.is_none() {
                return Err(unprocessable("not_configured", "Google sign-in is not set up on this server yet"));
            }
            c.google = GoogleCfg { enabled: g.enabled, hosted_domain: hd };
        }
        if let Some(m) = p.microsoft {
            let tid = m.tenant_id.trim().to_ascii_lowercase();
            if m.enabled && state.sso.settings.microsoft.is_none() {
                return Err(unprocessable("not_configured", "Microsoft sign-in is not set up on this server yet"));
            }
            if !tid.is_empty() && !is_guid(&tid) {
                return Err(unprocessable("invalid_tenant", "the tenant ID is a GUID like 72f988bf-86f1-41af-91ab-2d7cd011db47"));
            }
            if tid == oidc::MSA_TENANT {
                return Err(unprocessable("invalid_tenant", "that is Microsoft's tenant for personal accounts"));
            }
            if m.enabled && tid.is_empty() {
                return Err(unprocessable("tenant_required", "enter your Microsoft Entra tenant ID; only that tenant's accounts can sign in"));
            }
            c.microsoft = MicrosoftCfg { enabled: m.enabled, tenant_id: tid };
        }
        if let Some(o) = p.oidc {
            if let Some(v) = o.name {
                let v = v.trim().to_string();
                if v.chars().count() > 40 {
                    return Err(unprocessable("invalid_name", "the button name is at most 40 characters"));
                }
                c.oidc.name = v;
            }
            if let Some(v) = o.issuer {
                let v = v.trim().trim_end_matches('/').to_string();
                if !v.is_empty() {
                    oidc::check_url(&v, state.sso.settings.allow_private_issuers).await.map_err(|e| unprocessable(e.code, e.detail))?;
                }
                c.oidc.issuer = v;
            }
            if let Some(v) = o.client_id {
                let v = v.trim().to_string();
                if v.len() > 256 || v.contains(char::is_whitespace) {
                    return Err(unprocessable("invalid_client_id", "the client ID looks wrong"));
                }
                c.oidc.client_id = v;
            }
            for (field, val) in [("emailClaim", o.email_claim), ("nameClaim", o.name_claim)] {
                if let Some(v) = val {
                    let v = v.trim().to_string();
                    if !v.is_empty() && !valid_claim(&v) {
                        return Err(unprocessable("invalid_claim", format!("{field} must be a claim name such as email or preferred_username")));
                    }
                    if field == "emailClaim" { c.oidc.email_claim = v } else { c.oidc.name_claim = v }
                }
            }
            if let Some(secret) = o.client_secret.filter(|s| !s.trim().is_empty()) {
                let keys = state.keys.as_deref().ok_or_else(|| {
                    ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "secret_key_missing", "storing a client secret needs FLLARE_SECRET_KEY on the server")
                })?;
                if secret.len() > 1024 {
                    return Err(unprocessable("invalid_secret", "the client secret is too long"));
                }
                new_secret = Some(Some(keys.seal(&secret_aad(&admin.domain), secret.trim().as_bytes())));
                changes.push(("sso.oidc_secret".into(), "replaced".into()));
            }
            if o.clear_secret && new_secret.is_none() && old.sealed_secret.is_some() {
                new_secret = Some(None);
                changes.push(("sso.oidc_secret".into(), "cleared".into()));
            }
            if let Some(e) = o.enabled {
                c.oidc.enabled = e;
            }
            if c.oidc.enabled {
                if c.oidc.issuer.is_empty() || c.oidc.client_id.is_empty() || c.oidc.name.is_empty() {
                    return Err(unprocessable("incomplete", "enter a name, the issuer URL and the client ID first"));
                }
                if matches!(new_secret, Some(None)) || (new_secret.is_none() && old.sealed_secret.is_none()) {
                    return Err(unprocessable("incomplete", "enter the client secret first"));
                }
                // A real discovery fetch: never enable a connector that cannot work.
                if c.oidc.issuer != old.cfg.oidc.issuer || !old.cfg.oidc.enabled {
                    oidc::test_connection(&state.sso.http, &c.oidc.issuer, state.sso.settings.allow_private_issuers)
                        .await
                        .map_err(|e| unprocessable("connection_failed", format!("{} ({})", e.detail, e.code)))?;
                    state.sso.meta.forget(&format!("oidc|{}", c.oidc.issuer));
                }
            }
        }
        if let Some(b) = p.break_glass {
            let admins = domain_admins(&state, &admin.domain);
            let mut list: Vec<String> = b.iter().map(|e| e.trim().to_ascii_lowercase()).filter(|e| !e.is_empty()).collect();
            list.sort();
            list.dedup();
            if list.len() > MAX_BREAK_GLASS {
                return Err(unprocessable("too_many", "at most 5 break-glass owners"));
            }
            if let Some(bad) = list.iter().find(|e| !admins.contains(e)) {
                return Err(unprocessable("not_admin", format!("{bad} is not a workspace admin on {}", admin.domain)));
            }
            c.break_glass = list;
        }
        if let Some(v) = p.jit {
            c.jit = v;
        }
        if let Some(v) = p.trust_idp_mfa {
            c.trust_idp_mfa = v;
        }
        if let Some(v) = p.sso_only {
            c.sso_only = v;
        }
        let any_enabled = c.google.enabled || c.microsoft.enabled || c.oidc.enabled;
        if c.sso_only {
            if !any_enabled {
                return Err(unprocessable("no_provider", "turn on at least one sign-in provider before requiring single sign-on"));
            }
            if c.break_glass.is_empty() {
                return Err(unprocessable("break_glass_required", "choose at least one break-glass owner who can still sign in with a password and two-step code"));
            }
            if state.keys.is_none() {
                return Err(ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "secret_key_missing", "break-glass sign-in needs two-step sign-in, which needs FLLARE_SECRET_KEY"));
            }
        }
        Ok(())
    }
    .await;
    if let Err(e) = &result {
        security::record(&state, &admin.email, "sso.config", &format!("{}: rejected", admin.domain), e.code, &admin.ip);
        return Err(result.unwrap_err());
    }
    let o = &old.cfg;
    let onoff = |b: bool| if b { "on" } else { "off" }.to_string();
    if c.google != o.google {
        changes.push(("sso.google".into(), format!("{} (workspace domain {})", onoff(c.google.enabled), if c.google.hosted_domain.is_empty() { &admin.domain } else { &c.google.hosted_domain })));
    }
    if c.microsoft != o.microsoft {
        changes.push(("sso.microsoft".into(), format!("{} (tenant {})", onoff(c.microsoft.enabled), c.microsoft.tenant_id)));
    }
    if c.oidc != o.oidc {
        changes.push(("sso.oidc".into(), format!("{} ({} at {})", onoff(c.oidc.enabled), c.oidc.name, c.oidc.issuer)));
    }
    if c.sso_only != o.sso_only {
        changes.push(("sso.sso_only".into(), onoff(c.sso_only)));
    }
    if c.break_glass != o.break_glass {
        changes.push(("sso.break_glass".into(), c.break_glass.join(", ")));
    }
    if c.jit != o.jit {
        changes.push(("sso.jit".into(), onoff(c.jit)));
    }
    if c.trust_idp_mfa != o.trust_idp_mfa {
        changes.push(("sso.trust_idp_mfa".into(), onoff(c.trust_idp_mfa)));
    }
    let json = serde_json::to_string(&c).map_err(|_| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "internal", "cannot save"))?;
    state.db.put_sso_config(&admin.domain, &json, new_secret.as_ref().map(|s| s.as_deref()), &admin.email, db::now())?;
    for (action, detail) in &changes {
        security::record(&state, &admin.email, action, &format!("{}: {detail}", admin.domain), "ok", &admin.ip);
    }
    let mut out = settings_json(&state, &admin)?;
    // SSO only (or its break-glass list) changed: bring every mailbox password in line.
    if c.sso_only != o.sso_only || (c.sso_only && c.break_glass != o.break_glass) {
        let (ok, failed) = resync_domain(&state, &admin.domain).await;
        security::record(&state, &admin.email, "sso.credential_sync", &format!("{}: {ok} updated, {failed} failed", admin.domain), if failed == 0 { "ok" } else { "partial" }, &admin.ip);
        out["credentialSync"] = json!({"updated": ok, "failed": failed});
    }
    Ok(Json(out))
}

/// Re-apply `security::sync_credentials` to every person on the domain.
pub async fn resync_domain(state: &AppState, domain: &str) -> (usize, usize) {
    let accounts = match admin::stalwart(state).list_managed().await {
        Ok(a) => a,
        Err(e) => {
            tracing::error!(error = %e.message, "cannot list accounts for the credential sync");
            return (0, 1);
        }
    };
    let (mut ok, mut failed) = (0, 0);
    let domains = verified_domains(state, domain);
    for a in accounts.iter().filter(|a| domains.iter().any(|d| d == domain_of(&a.email)) && !admin::is_hidden(state, a)) {
        match security::sync_credentials(state, &a.email).await {
            Ok(()) => ok += 1,
            Err(e) => {
                tracing::warn!(user = %a.email, error = %e.message, "credential sync failed");
                failed += 1;
            }
        }
    }
    (ok, failed)
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct TestBody {
    issuer: String,
}

/// `POST /api/v1/admin/sso/test {issuer?}`: a real discovery fetch of the
/// company connector (the saved issuer when none is given).
pub async fn test(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: TestBody = if body.is_empty() { TestBody::default() } else { serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"issuer\"}"))? };
    let issuer = if b.issuer.trim().is_empty() { load(&state, &admin.domain)?.cfg.oidc.issuer } else { b.issuer.trim().trim_end_matches('/').to_string() };
    if issuer.is_empty() {
        return Err(unprocessable("incomplete", "enter the issuer URL first"));
    }
    let r = oidc::test_connection(&state.sso.http, &issuer, state.sso.settings.allow_private_issuers).await;
    security::record(&state, &admin.email, "sso.test_connection", &format!("{}: {issuer}", admin.domain), r.as_ref().map_or_else(|e| e.code, |_| "ok"), &admin.ip);
    Ok(Json(match r {
        Ok(d) => json!({
            "ok": true, "issuer": d.issuer, "authorizationEndpoint": d.authorization_endpoint, "tokenEndpoint": d.token_endpoint, "signingKeys": d.jwks_keys,
        }),
        Err(e) => json!({"ok": false, "code": e.code, "message": e.detail}),
    }))
}

/// `GET /api/v1/admin/sso/identities?email=`
pub async fn identities(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(q): Query<HashMap<String, String>>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let email = q.get("email").map(|e| e.trim().to_ascii_lowercase()).unwrap_or_default();
    let list = state.db.identities(&admin.domain, &email)?;
    Ok(Json(Value::Array(list.iter().map(identity_json).collect())))
}

/// `DELETE /api/v1/admin/sso/identities/{id}`: unlink. The person's SSO
/// sessions end; their next SSO sign-in links again by the usual rules.
pub async fn unlink(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<i64>) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let gone = state.db.unlink_identity(&admin.domain, id)?;
    let target = gone.as_ref().map_or_else(|| format!("identity {id}"), |i| format!("{} via {} ({})", i.email, i.provider, i.subject));
    security::record(&state, &admin.email, "sso.unlink", &target, if gone.is_some() { "ok" } else { "not_found" }, &admin.ip);
    let i = gone.ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such linked identity"))?;
    state.sessions.remove_federated(&i.email);
    Ok(StatusCode::NO_CONTENT)
}

/// The linked identities a person can see about themselves (Settings › Security).
pub fn my_identities(state: &AppState, email: &str) -> Result<Value, ApiError> {
    let list = state.db.identities_of(email)?;
    Ok(Value::Array(
        list.iter()
            .map(|i| json!({"provider": i.provider, "createdAt": format_utc(i.created_at.max(0) as u64), "lastUsed": i.last_used.map(|t| format_utc(t.max(0) as u64))}))
            .collect(),
    ))
}

/// Sign-in facts for Settings › Security: how this session signed in and
/// what the workspace allows.
pub fn session_facts(state: &AppState, creds: &Credentials) -> Result<Value, ApiError> {
    let email = creds.email.trim().to_ascii_lowercase();
    let ws = workspace_of(state, domain_of(&email))?.unwrap_or_default();
    let l = load(state, &ws)?;
    let providers: Vec<Value> = usable(state, &ws, &l)?
        .iter()
        .map(|k| json!({"id": k.id(), "name": label(*k, &l.cfg)}))
        .collect();
    let now = db::now();
    Ok(json!({
        "signedInWith": creds.provider(),
        "signedInWithName": creds.provider().and_then(Kind::parse).map(|k| label(k, &l.cfg)),
        "confirmedAt": format_utc(creds.authenticated_at.max(0) as u64),
        "reauthLeft": if creds.is_federated() { (REAUTH_WINDOW - (now - creds.authenticated_at)).max(0) } else { 0 },
        "ssoOnly": l.cfg.sso_only,
        "breakGlass": rule_for(&l.cfg, &email) == PasswordRule::BreakGlass,
        "providers": providers,
        "identities": my_identities(state, &email)?,
    }))
}

/// For an SSO session (no password to re-enter): has the identity provider
/// confirmed the person recently enough for a sensitive change?
pub fn recently_confirmed(creds: &Credentials) -> Result<(), ApiError> {
    if db::now() - creds.authenticated_at <= REAUTH_WINDOW {
        return Ok(());
    }
    Err(ApiError::new(
        StatusCode::FORBIDDEN,
        "reauth_required",
        format!("confirm it's you with {} again first", creds.provider().unwrap_or("your sign-in provider")),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn return_paths_stay_on_this_site() {
        assert_eq!(safe_return("/"), "/");
        assert_eq!(safe_return("/#settings/security"), "/#settings/security");
        for bad in ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "", "/a b", "/<x>"] {
            assert_eq!(safe_return(bad), "/", "{bad}");
        }
    }

    #[test]
    fn tenant_ids_are_guids() {
        assert!(is_guid("72f988bf-86f1-41af-91ab-2d7cd011db47"));
        assert!(!is_guid("72f988bf86f141af91ab2d7cd011db47"));
        assert!(!is_guid("contoso.onmicrosoft.com"));
    }

    #[test]
    fn password_rules() {
        let mut c = WorkspaceSso::default();
        assert_eq!(rule_for(&c, "a@x.test"), PasswordRule::Allowed);
        c.sso_only = true;
        c.break_glass = vec!["owner@x.test".into()];
        assert_eq!(rule_for(&c, "a@x.test"), PasswordRule::Blocked);
        assert_eq!(rule_for(&c, "Owner@x.test"), PasswordRule::BreakGlass);
    }

    #[test]
    fn handoffs_need_the_binding_and_work_once() {
        let h = HandoffStore::default();
        let id = h.put("bind", json!({"a": 1}));
        assert!(h.take(&id, "other").is_none());
        assert_eq!(h.take(&id, "bind"), Some(json!({"a": 1})));
        assert!(h.take(&id, "bind").is_none());
    }

    #[test]
    fn settings_round_trip_with_defaults() {
        let c: WorkspaceSso = serde_json::from_str(r#"{"google":{"enabled":true}}"#).unwrap();
        assert!(c.google.enabled && c.google.hosted_domain.is_empty() && !c.sso_only);
        let back: WorkspaceSso = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
        assert_eq!(back, c);
    }
}
