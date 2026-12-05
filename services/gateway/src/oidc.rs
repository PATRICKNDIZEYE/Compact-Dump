//! OpenID Connect relying party: "Sign in with Google / Microsoft / your
//! company" (authorization code flow with PKCE, `state` and `nonce`).
//!
//! This module only speaks the protocol: it discovers a provider, builds the
//! authorization URL, exchanges the code and validates the ID token (signature
//! against the provider's JWKS, `iss`, `aud`, `azp`, `exp`, `nonce`), then
//! applies the provider-specific rules:
//!
//! - **Google**: `email_verified` must be true and `hd` (the Google Workspace
//!   domain) must equal the workspace's configured Workspace domain. Consumer
//!   Gmail accounts never match. Identity key: `sub`.
//! - **Microsoft** (multi-tenant app on the `organizations` authority):
//!   personal Microsoft accounts (tenant `9188040d-…`) are refused, the issuer
//!   must be exactly `https://login.microsoftonline.com/{tid}/v2.0` for the
//!   token's own `tid`, and `tid` must equal the tenant the workspace pinned.
//!   Identity key: `tid` + `oid`.
//! - **Company connector** (generic OIDC: Okta, Entra, Google Workspace,
//!   JumpCloud, Ping, Keycloak…): issuer must equal the discovered issuer;
//!   `email_verified=false` is refused. Identity key: `iss` + `sub`.
//!
//! Linking to a mailbox, suspension and the second step live in `sso.rs`.

use std::{
    collections::HashMap,
    net::IpAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use openidconnect::{
    core::{CoreAuthenticationFlow, CoreClient, CoreJsonWebKeySet, CoreProviderMetadata},
    AuthorizationCode, ClientId, ClientSecret, CsrfToken, IssuerUrl, Nonce, PkceCodeChallenge, PkceCodeVerifier, RedirectUrl, Scope,
    TokenResponse,
};
use secrecy::{ExposeSecret, SecretString};
use serde_json::Value;

/// Microsoft's tenant id for personal (consumer) accounts.
pub const MSA_TENANT: &str = "9188040d-6c67-4c5b-b112-36a304b66dad";
pub const GOOGLE_ISSUER: &str = "https://accounts.google.com";
pub const MICROSOFT_AUTHORITY: &str = "https://login.microsoftonline.com/organizations/v2.0";
/// How long a sign-in may sit at the identity provider.
pub const PENDING_TTL: Duration = Duration::from_secs(10 * 60);
pub const MAX_PENDING: usize = 10_000;
const META_TTL: Duration = Duration::from_secs(60 * 60);
const FETCH_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_DOC: usize = 512 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Kind {
    Google,
    Microsoft,
    /// The workspace's own company connector.
    Oidc,
}

impl Kind {
    pub fn id(self) -> &'static str {
        match self {
            Kind::Google => "google",
            Kind::Microsoft => "microsoft",
            Kind::Oidc => "oidc",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "google" => Some(Kind::Google),
            "microsoft" => Some(Kind::Microsoft),
            "oidc" => Some(Kind::Oidc),
            _ => None,
        }
    }
}

/// One registered OAuth application (ours at Google or Microsoft).
#[derive(Clone)]
pub struct ProviderApp {
    pub client_id: String,
    pub client_secret: SecretString,
    /// Google: the issuer. Microsoft: the multi-tenant authority.
    pub issuer: String,
}

impl std::fmt::Debug for ProviderApp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ProviderApp").field("client_id", &self.client_id).field("issuer", &self.issuer).finish_non_exhaustive()
    }
}

/// Server-wide sign-in settings from the environment.
#[derive(Clone, Debug, Default)]
pub struct SsoSettings {
    /// Public origin the identity providers redirect back to
    /// (`FLLARE_OIDC_REDIRECT_BASE`, e.g. `https://mail.runcompact.com`). The callback is
    /// `{base}/api/v1/auth/sso/callback`. Without it no provider is offered.
    pub redirect_base: Option<String>,
    pub google: Option<ProviderApp>,
    pub microsoft: Option<ProviderApp>,
    /// Allow company connectors on private or loopback addresses and plain
    /// http (development and tests only; never in production).
    pub allow_private_issuers: bool,
}

pub const CALLBACK_PATH: &str = "/api/v1/auth/sso/callback";

impl SsoSettings {
    pub fn from_env(production: bool, bind: &str) -> Self {
        let get = |k: &str| std::env::var(k).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        let app = |id: &str, secret: &str, issuer_key: &str, default_issuer: &str| -> Option<ProviderApp> {
            Some(ProviderApp {
                client_id: get(id)?,
                client_secret: SecretString::from(get(secret)?),
                issuer: get(issuer_key).unwrap_or_else(|| default_issuer.to_string()).trim_end_matches('/').to_string(),
            })
        };
        let redirect_base = get("FLLARE_OIDC_REDIRECT_BASE")
            .or_else(|| (!production).then(|| format!("http://{bind}")))
            .map(|b| b.trim_end_matches('/').to_string());
        Self {
            redirect_base,
            google: app("FLLARE_OIDC_GOOGLE_CLIENT_ID", "FLLARE_OIDC_GOOGLE_CLIENT_SECRET", "FLLARE_OIDC_GOOGLE_ISSUER", GOOGLE_ISSUER),
            microsoft: app(
                "FLLARE_OIDC_MICROSOFT_CLIENT_ID",
                "FLLARE_OIDC_MICROSOFT_CLIENT_SECRET",
                "FLLARE_OIDC_MICROSOFT_AUTHORITY",
                MICROSOFT_AUTHORITY,
            ),
            allow_private_issuers: !production,
        }
    }

    pub fn redirect_uri(&self) -> Option<String> {
        self.redirect_base.as_ref().map(|b| format!("{b}{CALLBACK_PATH}"))
    }

    pub fn app(&self, kind: Kind) -> Option<&ProviderApp> {
        match kind {
            Kind::Google => self.google.as_ref(),
            Kind::Microsoft => self.microsoft.as_ref(),
            Kind::Oidc => None,
        }
    }
}

/* ---------------- errors ---------------- */

/// Why a sign-in was refused. `code` is shown to the sign-in page (fixed
/// strings only, never provider text).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OidcError {
    pub code: &'static str,
    /// Detail for the server log and the admin's test button.
    pub detail: String,
}

impl OidcError {
    pub fn new(code: &'static str, detail: impl Into<String>) -> Self {
        Self { code, detail: detail.into() }
    }
}

type Res<T> = Result<T, OidcError>;

/* ---------------- what a provider looks like ---------------- */

/// Everything needed to talk to one provider for one sign-in.
#[derive(Clone)]
pub struct Provider {
    pub kind: Kind,
    /// Google issuer, Microsoft authority, or the company connector's issuer.
    pub issuer: String,
    pub client_id: String,
    pub client_secret: SecretString,
    /// Company connector only: which claim holds the email (default `email`).
    pub email_claim: String,
    /// Which claim holds the display name (default `name`).
    pub name_claim: String,
    /// Google: the required `hd`. Microsoft: the required `tid`.
    pub restriction: String,
}

/// A provider's discovery document and signing keys.
pub struct Discovered {
    pub metadata: CoreProviderMetadata,
    /// The issuer exactly as the discovery document states it (Microsoft's
    /// multi-tenant one contains the `{tenantid}` placeholder).
    pub issuer: String,
    pub authorization_endpoint: String,
    pub token_endpoint: String,
    pub jwks_keys: usize,
}

/// Discovery documents and keys, cached for an hour (re-fetched at once when
/// a token is signed with a key we have not seen: key rotation).
#[derive(Default)]
pub struct MetaCache {
    map: Mutex<HashMap<String, (Instant, Arc<Discovered>)>>,
}

impl MetaCache {
    fn get(&self, issuer: &str) -> Option<Arc<Discovered>> {
        let m = self.map.lock().unwrap_or_else(|e| e.into_inner());
        m.get(issuer).filter(|(at, _)| at.elapsed() < META_TTL).map(|(_, d)| d.clone())
    }
    fn put(&self, issuer: &str, d: Arc<Discovered>) {
        let mut m = self.map.lock().unwrap_or_else(|e| e.into_inner());
        if m.len() > 1000 {
            m.retain(|_, (at, _)| at.elapsed() < META_TTL);
        }
        m.insert(issuer.to_string(), (Instant::now(), d));
    }
    pub fn forget(&self, issuer: &str) {
        self.map.lock().unwrap_or_else(|e| e.into_inner()).remove(issuer);
    }
}

/// HTTP client for identity providers: no redirects (SSRF), short timeouts.
pub fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(FETCH_TIMEOUT)
        .build()
        .expect("static client configuration")
}

fn private_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let o = v.octets();
            v.is_loopback() || v.is_private() || v.is_link_local() || v.is_unspecified() || v.is_broadcast() || v.is_documentation()
                || o[0] == 0 || (o[0] == 100 && (64..128).contains(&o[1])) || (o[0] == 198 && (o[1] == 18 || o[1] == 19)) || o[0] >= 240
        }
        IpAddr::V6(v) => {
            let s = v.segments();
            v.is_loopback() || v.is_unspecified() || (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xffc0) == 0xfe80
                || v.to_ipv4_mapped().is_some_and(|m| private_ip(IpAddr::V4(m)))
        }
    }
}

/// Refuse URLs an admin could use to make the gateway probe internal
/// services: anything but https to a public address (unless private
/// issuers are allowed, i.e. not production).
pub async fn check_url(url: &str, allow_private: bool) -> Res<()> {
    let u = reqwest::Url::parse(url).map_err(|_| OidcError::new("invalid_url", format!("{url} is not a URL")))?;
    if allow_private {
        return if matches!(u.scheme(), "https" | "http") { Ok(()) } else { Err(OidcError::new("invalid_url", "use an https:// URL")) };
    }
    if u.scheme() != "https" {
        return Err(OidcError::new("invalid_url", "use an https:// URL"));
    }
    let host = u.host_str().ok_or_else(|| OidcError::new("invalid_url", "the URL has no host"))?;
    let port = u.port_or_known_default().unwrap_or(443);
    let addrs: Vec<_> = tokio::time::timeout(Duration::from_secs(5), tokio::net::lookup_host((host, port)))
        .await
        .map_err(|_| OidcError::new("unreachable", format!("{host} did not resolve in time")))?
        .map_err(|_| OidcError::new("unreachable", format!("{host} does not resolve")))?
        .collect();
    if addrs.is_empty() || addrs.iter().any(|a| private_ip(a.ip())) {
        return Err(OidcError::new("invalid_url", format!("{host} is not a public address")));
    }
    Ok(())
}

async fn fetch_json(http: &reqwest::Client, url: &str, allow_private: bool) -> Res<Value> {
    check_url(url, allow_private).await?;
    let resp = http
        .get(url)
        .header("accept", "application/json")
        .send()
        .await
        .map_err(|e| OidcError::new("unreachable", format!("cannot reach {url}: {}", e.without_url())))?;
    if !resp.status().is_success() {
        return Err(OidcError::new("unreachable", format!("{url} answered HTTP {}", resp.status().as_u16())));
    }
    if resp.content_length().is_some_and(|n| n as usize > MAX_DOC) {
        return Err(OidcError::new("bad_metadata", format!("{url} is too large")));
    }
    let bytes = resp.bytes().await.map_err(|e| OidcError::new("unreachable", format!("reading {url}: {}", e.without_url())))?;
    if bytes.len() > MAX_DOC {
        return Err(OidcError::new("bad_metadata", format!("{url} is too large")));
    }
    serde_json::from_slice(&bytes).map_err(|_| OidcError::new("bad_metadata", format!("{url} is not JSON")))
}

fn trim_slash(s: &str) -> &str {
    s.trim_end_matches('/')
}

/// Fetch and check a provider's discovery document and keys (no cache).
/// For Microsoft the document's issuer must be the `{tenantid}` template;
/// for everyone else it must equal the configured issuer.
pub async fn discover(http: &reqwest::Client, kind: Kind, issuer: &str, allow_private: bool) -> Res<Discovered> {
    let issuer = trim_slash(issuer);
    let url = format!("{issuer}/.well-known/openid-configuration");
    let mut doc = fetch_json(http, &url, allow_private).await?;
    let doc_issuer = doc.get("issuer").and_then(Value::as_str).unwrap_or("").to_string();
    match kind {
        Kind::Microsoft => {
            if !doc_issuer.contains("{tenantid}") {
                return Err(OidcError::new("bad_metadata", format!("expected a multi-tenant issuer, found {doc_issuer}")));
            }
            // The template is not a valid URL; the issuer is checked by hand per token.
            doc["issuer"] = Value::String(issuer.to_string());
        }
        _ => {
            if trim_slash(&doc_issuer) != issuer {
                return Err(OidcError::new("issuer_mismatch", format!("the discovery document says its issuer is {doc_issuer}, not {issuer}")));
            }
        }
    }
    let metadata: CoreProviderMetadata =
        serde_json::from_value(doc.clone()).map_err(|e| OidcError::new("bad_metadata", format!("discovery document: {e}")))?;
    let token_endpoint = metadata
        .token_endpoint()
        .map(|u| u.url().to_string())
        .ok_or_else(|| OidcError::new("bad_metadata", "the provider has no token endpoint"))?;
    let jwks_uri = metadata.jwks_uri().url().to_string();
    let jwks_doc = fetch_json(http, &jwks_uri, allow_private).await?;
    let jwks: CoreJsonWebKeySet = serde_json::from_value(jwks_doc).map_err(|e| OidcError::new("bad_metadata", format!("signing keys: {e}")))?;
    let jwks_keys = jwks.keys().len();
    if jwks_keys == 0 {
        return Err(OidcError::new("bad_metadata", "the provider publishes no signing keys"));
    }
    let authorization_endpoint = metadata.authorization_endpoint().url().to_string();
    let metadata = metadata.set_jwks(jwks);
    Ok(Discovered { metadata, issuer: doc_issuer, authorization_endpoint, token_endpoint, jwks_keys })
}

async fn discovered(cache: &MetaCache, http: &reqwest::Client, p: &Provider, allow_private: bool, fresh: bool) -> Res<Arc<Discovered>> {
    let key = format!("{}|{}", p.kind.id(), p.issuer);
    if !fresh {
        if let Some(d) = cache.get(&key) {
            return Ok(d);
        }
    }
    let d = Arc::new(discover(http, p.kind, &p.issuer, allow_private).await?);
    cache.put(&key, d.clone());
    Ok(d)
}

/* ---------------- pending sign-ins ---------------- */

/// A sign-in that went to the identity provider and has not come back yet.
#[derive(Clone)]
pub struct Pending {
    pub kind: Kind,
    pub domain: String,
    pub email_hint: String,
    pub nonce: String,
    pub pkce_verifier: String,
    pub return_to: String,
    /// The session this sign-in confirms (re-authentication): replaced on success.
    pub replaces: Option<String>,
    created: Instant,
}

/// In memory: a restart asks people to start again.
#[derive(Default)]
pub struct PendingStore {
    map: Mutex<HashMap<String, Pending>>,
}

impl PendingStore {
    /// Remember a sign-in under its `state` (from `session::new_id`, 256
    /// random bits). False when the store is full.
    pub fn insert(&self, state: &str, p: PendingInput) -> bool {
        let mut m = self.map.lock().unwrap_or_else(|e| e.into_inner());
        m.retain(|_, v| v.created.elapsed() < PENDING_TTL);
        if m.len() >= MAX_PENDING {
            return false;
        }
        m.insert(
            state.to_string(),
            Pending {
                kind: p.kind,
                domain: p.domain,
                email_hint: p.email_hint,
                nonce: p.nonce,
                pkce_verifier: p.pkce_verifier,
                return_to: p.return_to,
                replaces: p.replaces,
                created: Instant::now(),
            },
        );
        true
    }

    /// Remove and return a live pending sign-in (each `state` works once).
    pub fn take(&self, state: &str) -> Option<Pending> {
        let p = self.map.lock().unwrap_or_else(|e| e.into_inner()).remove(state)?;
        (p.created.elapsed() < PENDING_TTL).then_some(p)
    }
}

pub struct PendingInput {
    pub kind: Kind,
    pub domain: String,
    pub email_hint: String,
    pub nonce: String,
    pub pkce_verifier: String,
    pub return_to: String,
    pub replaces: Option<String>,
}

/* ---------------- the flow ---------------- */

/// The authorization URL to send the browser to, plus what to remember.
pub struct Start {
    pub url: String,
    pub nonce: String,
    pub pkce_verifier: String,
    pub csrf: String,
}

/// Build the authorization request. `state` is supplied by the caller (it
/// is the key of the pending store), so it is generated before this call.
pub async fn start(
    cache: &MetaCache,
    http: &reqwest::Client,
    p: &Provider,
    redirect_uri: &str,
    state: &str,
    login_hint: &str,
    allow_private: bool,
) -> Res<Start> {
    let d = discovered(cache, http, p, allow_private, false).await?;
    let client = CoreClient::from_provider_metadata(
        d.metadata.clone(),
        ClientId::new(p.client_id.clone()),
        Some(ClientSecret::new(p.client_secret.expose_secret().to_string())),
    )
    .set_redirect_uri(RedirectUrl::new(redirect_uri.to_string()).map_err(|_| OidcError::new("misconfigured", "bad redirect URI"))?);
    let (challenge, verifier) = PkceCodeChallenge::new_random_sha256();
    let state_owned = state.to_string();
    let mut req = client
        .authorize_url(CoreAuthenticationFlow::AuthorizationCode, move || CsrfToken::new(state_owned), Nonce::new_random)
        .add_scope(Scope::new("email".into()))
        .add_scope(Scope::new("profile".into()))
        .set_pkce_challenge(challenge);
    if !login_hint.is_empty() {
        req = req.add_extra_param("login_hint", login_hint.to_string());
    }
    if p.kind == Kind::Google && !p.restriction.is_empty() {
        // A hint only (Google shows that Workspace's accounts); enforced on the token.
        req = req.add_extra_param("hd", p.restriction.clone());
    }
    if p.kind == Kind::Microsoft {
        req = req.add_extra_param("prompt", "select_account");
    }
    let (url, csrf, nonce) = req.url();
    Ok(Start { url: url.to_string(), nonce: nonce.secret().clone(), pkce_verifier: verifier.secret().clone(), csrf: csrf.secret().clone() })
}

/// A validated outside identity.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Verified {
    pub kind: Kind,
    /// The token's issuer (Microsoft: the tenant-specific one).
    pub issuer: String,
    /// Microsoft `tid`; empty for others.
    pub tenant: String,
    /// Immutable subject: Google `sub`, Microsoft `oid`, company `sub`.
    pub subject: String,
    /// Lower-cased email the provider asserts (may be empty).
    pub email: String,
    pub name: String,
    /// `amr` if the token carried one.
    pub amr: Option<Vec<String>>,
}

/// Did the provider say the person used more than one factor?
pub fn amr_shows_mfa(amr: &[String]) -> bool {
    let set: std::collections::BTreeSet<&str> = amr.iter().map(String::as_str).collect();
    set.contains("mfa") || set.contains("mca") || set.len() >= 2
}

fn payload_of(jwt: &str) -> Res<Value> {
    let part = jwt.split('.').nth(1).ok_or_else(|| OidcError::new("bad_token", "malformed ID token"))?;
    let bytes = URL_SAFE_NO_PAD.decode(part.trim_end_matches('=')).map_err(|_| OidcError::new("bad_token", "malformed ID token"))?;
    serde_json::from_slice(&bytes).map_err(|_| OidcError::new("bad_token", "malformed ID token"))
}

fn claim_str(v: &Value, k: &str) -> String {
    v.get(k).and_then(Value::as_str).unwrap_or("").trim().to_string()
}

/// `email_verified` as a bool (some providers send the string "true").
fn claim_bool(v: &Value, k: &str) -> Option<bool> {
    match v.get(k)? {
        Value::Bool(b) => Some(*b),
        Value::String(s) => Some(s.eq_ignore_ascii_case("true")),
        _ => None,
    }
}

/// Exchange the code, validate the ID token and apply the provider's rules.
#[allow(clippy::too_many_arguments)]
pub async fn finish(
    cache: &MetaCache,
    http: &reqwest::Client,
    p: &Provider,
    redirect_uri: &str,
    code: &str,
    pkce_verifier: &str,
    nonce: &str,
    allow_private: bool,
) -> Res<Verified> {
    let d = discovered(cache, http, p, allow_private, false).await?;
    check_url(&d.token_endpoint, allow_private || p.kind != Kind::Oidc).await?;
    let client = CoreClient::from_provider_metadata(
        d.metadata.clone(),
        ClientId::new(p.client_id.clone()),
        Some(ClientSecret::new(p.client_secret.expose_secret().to_string())),
    )
    .set_redirect_uri(RedirectUrl::new(redirect_uri.to_string()).map_err(|_| OidcError::new("misconfigured", "bad redirect URI"))?);
    let token = client
        .exchange_code(AuthorizationCode::new(code.to_string()))
        .map_err(|e| OidcError::new("misconfigured", format!("token endpoint: {e}")))?
        .set_pkce_verifier(PkceCodeVerifier::new(pkce_verifier.to_string()))
        .request_async(http)
        .await
        .map_err(|e| OidcError::new("token_exchange_failed", format!("code exchange: {e}")))?;
    let id_token = token.id_token().ok_or_else(|| OidcError::new("bad_token", "the provider returned no ID token"))?;
    let nonce = Nonce::new(nonce.to_string());

    // Validate; on an unknown signing key, refresh the keys once and retry.
    let check = |d: &Discovered| -> Result<(String, String), String> {
        let c = CoreClient::from_provider_metadata(
            d.metadata.clone(),
            ClientId::new(p.client_id.clone()),
            Some(ClientSecret::new(p.client_secret.expose_secret().to_string())),
        );
        let verifier = c.id_token_verifier().require_issuer_match(p.kind != Kind::Microsoft);
        let claims = id_token.claims(&verifier, &nonce).map_err(|e| e.to_string())?;
        Ok((claims.issuer().url().to_string(), claims.subject().as_str().to_string()))
    };
    let (iss_url, sub) = match check(&d) {
        Ok(v) => v,
        Err(e) if e.contains("key") || e.contains("signature") => {
            let fresh = discovered(cache, http, p, allow_private, true).await?;
            check(&fresh).map_err(|e| OidcError::new("bad_token", format!("ID token: {e}")))?
        }
        Err(e) => {
            let code = if e.contains("nonce") { "nonce_mismatch" } else if e.contains("ssuer") { "issuer_mismatch" } else { "bad_token" };
            return Err(OidcError::new(code, format!("ID token: {e}")));
        }
    };
    let payload = payload_of(&id_token.to_string())?;
    let raw_iss = claim_str(&payload, "iss");
    let _ = iss_url;
    let email_claim = if p.email_claim.is_empty() { "email" } else { p.email_claim.as_str() };
    let name_claim = if p.name_claim.is_empty() { "name" } else { p.name_claim.as_str() };
    let amr = payload.get("amr").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(str::to_string).collect());
    let name = claim_str(&payload, name_claim);
    match p.kind {
        Kind::Google => {
            if claim_bool(&payload, "email_verified") != Some(true) {
                return Err(OidcError::new("email_unverified", "Google says this email address is not verified"));
            }
            let hd = claim_str(&payload, "hd").to_ascii_lowercase();
            if hd.is_empty() || hd != p.restriction.to_ascii_lowercase() {
                return Err(OidcError::new("wrong_workspace_domain", format!("Google account belongs to '{hd}', expected '{}'", p.restriction)));
            }
            Ok(Verified { kind: p.kind, issuer: raw_iss, tenant: String::new(), subject: sub, email: claim_str(&payload, "email").to_ascii_lowercase(), name, amr })
        }
        Kind::Microsoft => {
            let tid = claim_str(&payload, "tid");
            if tid.eq_ignore_ascii_case(MSA_TENANT) {
                return Err(OidcError::new("personal_account", "personal Microsoft accounts cannot sign in to a workspace"));
            }
            if tid.is_empty() {
                return Err(OidcError::new("bad_token", "the token has no tenant id"));
            }
            let expected = d.issuer.replace("{tenantid}", &tid);
            if raw_iss != expected {
                return Err(OidcError::new("issuer_mismatch", format!("issuer {raw_iss} does not match tenant {tid}")));
            }
            if !tid.eq_ignore_ascii_case(&p.restriction) {
                return Err(OidcError::new("wrong_tenant", format!("tenant {tid} is not the workspace's Microsoft tenant")));
            }
            let oid = claim_str(&payload, "oid");
            if oid.is_empty() {
                return Err(OidcError::new("bad_token", "the token has no object id (oid)"));
            }
            let email = match claim_str(&payload, "email") {
                e if !e.is_empty() => e,
                _ => claim_str(&payload, "preferred_username"),
            };
            Ok(Verified { kind: p.kind, issuer: raw_iss, tenant: tid.to_ascii_lowercase(), subject: oid, email: email.to_ascii_lowercase(), name, amr })
        }
        Kind::Oidc => {
            if claim_bool(&payload, "email_verified") == Some(false) {
                return Err(OidcError::new("email_unverified", "your company's sign-in says this email address is not verified"));
            }
            Ok(Verified { kind: p.kind, issuer: raw_iss, tenant: String::new(), subject: sub, email: claim_str(&payload, email_claim).to_ascii_lowercase(), name, amr })
        }
    }
}

/// What the admin's "Test connection" button reports.
pub async fn test_connection(http: &reqwest::Client, issuer: &str, allow_private: bool) -> Res<Discovered> {
    IssuerUrl::new(issuer.to_string()).map_err(|_| OidcError::new("invalid_url", "the issuer is not a URL"))?;
    discover(http, Kind::Oidc, issuer, allow_private).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mfa_from_amr() {
        let v = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(amr_shows_mfa(&v(&["pwd", "mfa"])));
        assert!(amr_shows_mfa(&v(&["mfa"])));
        assert!(amr_shows_mfa(&v(&["pwd", "otp"])));
        assert!(!amr_shows_mfa(&v(&["pwd"])));
        assert!(!amr_shows_mfa(&v(&["pwd", "pwd"])));
        assert!(!amr_shows_mfa(&[]));
    }

    #[test]
    fn private_addresses_are_refused() {
        for ip in ["127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.1", "169.254.169.254", "100.64.0.1", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1", "0.0.0.0"] {
            assert!(private_ip(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "1.1.1.1", "2606:4700::1111"] {
            assert!(!private_ip(ip.parse().unwrap()), "{ip}");
        }
    }

    #[tokio::test]
    async fn production_urls_must_be_https_and_public() {
        assert_eq!(check_url("http://example.com", false).await.unwrap_err().code, "invalid_url");
        assert_eq!(check_url("https://127.0.0.1/x", false).await.unwrap_err().code, "invalid_url");
        assert_eq!(check_url("https://localhost/x", false).await.unwrap_err().code, "invalid_url");
        assert!(check_url("http://127.0.0.1:9/x", true).await.is_ok());
        assert_eq!(check_url("file:///etc/passwd", true).await.unwrap_err().code, "invalid_url");
    }

    #[test]
    fn pending_sign_ins_work_once() {
        let s = PendingStore::default();
        let input = || PendingInput {
            kind: Kind::Google,
            domain: "x.test".into(),
            email_hint: "a@x.test".into(),
            nonce: "n".into(),
            pkce_verifier: "v".into(),
            return_to: "/".into(),
            replaces: None,
        };
        let st = crate::session::new_id();
        assert!(s.insert(&st, input()));
        assert!(s.take(&st).is_some());
        assert!(s.take(&st).is_none(), "replayed state is refused");
        assert!(s.take("nope").is_none());
    }

    #[test]
    fn bool_claims_accept_strings() {
        let v = serde_json::json!({"a": true, "b": "true", "c": "False", "d": 1});
        assert_eq!(claim_bool(&v, "a"), Some(true));
        assert_eq!(claim_bool(&v, "b"), Some(true));
        assert_eq!(claim_bool(&v, "c"), Some(false));
        assert_eq!(claim_bool(&v, "d"), None);
        assert_eq!(claim_bool(&v, "e"), None);
    }
}
