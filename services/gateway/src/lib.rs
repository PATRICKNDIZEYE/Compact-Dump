pub mod accounts;
pub mod admin;
pub mod audit;
pub mod authdns;
pub mod auth;
pub mod cloudflare;
pub mod config;
pub mod console;
pub mod crypto;
pub mod db;
pub mod deliverability;
pub mod directory;
pub mod dmarc;
pub mod dns;
pub mod domains_setup;
pub mod engine_events;
pub mod error;
pub mod imapc;
pub mod import;
pub mod mailjobs;
pub mod middleware;
pub mod oidc;
pub mod ops;
pub mod operator_api;
pub mod prefs;
pub mod proxy;
pub mod registrar;
pub mod ratelimit;
pub mod scim;
pub mod security;
pub mod session;
pub mod shared;
pub mod signup;
pub mod spf;
pub mod sso;
pub mod sso_store;
pub mod stalwart;
pub mod support;
pub mod workspaces;

use std::{sync::Arc, time::Duration};

use axum::{extract::State, middleware::from_fn, routing::any, routing::delete, routing::get, routing::post, routing::put, Json, Router};
use serde_json::{json, Value};
use tower_http::{
    compression::CompressionLayer,
    cors::CorsLayer,
    limit::RequestBodyLimitLayer,
    services::{ServeDir, ServeFile},
};

use config::Config;
use db::Db;
use directory::DirectoryCache;
use error::ApiError;
use ratelimit::{AuthLimiter, SystemClock};
use session::{ChallengeStore, SessionStore};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub http: reqwest::Client,
    pub limiter: Arc<AuthLimiter>,
    pub sessions: Arc<SessionStore>,
    /// Replaceable in tests to inject a manual clock.
    pub directory: Arc<DirectoryCache>,
    /// Preferences, schedules and shared-inbox state (`FLLARE_DB`).
    pub db: Arc<Db>,
    /// Sign-ins waiting for their second step.
    pub challenges: Arc<ChallengeStore>,
    /// Keys derived from `FLLARE_SECRET_KEY` (None when unset).
    pub keys: Option<Arc<crypto::Keys>>,
    /// Short-lived caches for the admin console's expensive reads.
    pub console_cache: Arc<console::Cache>,
    /// Where DNS answers come from (tests script it).
    pub dns: Arc<dyn deliverability::DnsSource>,
    /// Questions to a domain's authoritative nameservers (tests script it).
    pub auth_dns: Arc<dyn authdns::AuthDns>,
    /// Verified domains per workspace, briefly remembered.
    pub domain_cache: Arc<domains_setup::DomainCache>,
    /// Budget for `POST /api/v1/client-errors`.
    pub report_limiter: Arc<ops::ReportLimiter>,
    /// Unix seconds when this process started.
    pub started_at: i64,
    /// Single sign-on settings, provider metadata and pending sign-ins (tests replace it).
    pub sso: Arc<sso::SsoRuntime>,
    /// Signup mode, operators, system mail and their limits (tests replace it).
    pub tenancy: Arc<workspaces::Runtime>,
    /// The Operator API's settings and its operator sessions (tests replace it).
    pub operator: Arc<operator_api::Runtime>,
    /// The "Need a hand?" assistant: settings, the model provider and limits (tests replace it).
    pub support: Arc<support::Runtime>,
    /// Optional mount prefix for the web workspace (`FLLARE_APP_PATH`, e.g. `/app`; empty = `/`).
    pub app_path: String,
}

impl AppState {
    /// Root path of the web workspace (`/` by default, or `/app` when mounted beside the marketing site).
    pub fn app_root(&self) -> &str {
        if self.app_path.is_empty() { "/" } else { &self.app_path }
    }
}

pub type InitError = Box<dyn std::error::Error + Send + Sync>;

impl AppState {
    pub fn new(config: Config) -> Result<Self, InitError> {
        // FLLARE_AUTH_MAX_FAILURES raises the per-IP sign-in failure limit (dev and test runs only;
        // production keeps the default of 10 in 10 minutes).
        let max = std::env::var("FLLARE_AUTH_MAX_FAILURES").ok().and_then(|v| v.parse().ok())
            .unwrap_or(ratelimit::DEFAULT_MAX_FAILURES);
        let limiter = AuthLimiter::with_policy(Arc::new(SystemClock), max, ratelimit::DEFAULT_WINDOW, ratelimit::DEFAULT_LOCKOUT);
        Self::with_limiter(config, limiter)
    }

    /// Build with a custom limiter (tests inject a manual clock this way).
    pub fn with_limiter(config: Config, limiter: AuthLimiter) -> Result<Self, InitError> {
        Self::with_parts(config, limiter, SessionStore::new(Arc::new(SystemClock)))
    }

    /// Build with a custom limiter and session store (tests inject clocks).
    pub fn with_parts(config: Config, limiter: AuthLimiter, sessions: SessionStore) -> Result<Self, InitError> {
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .build()?;
        let directory = Arc::new(DirectoryCache::new(Arc::new(SystemClock)));
        let db = Arc::new(Db::open(&config.db_path)?);
        domains_setup::init(&db)?;
        import::init(&db)?;
        support::init(&db)?;
        match db.import_audit_file(&config.audit_log) {
            Ok(n) if n > 0 => tracing::info!(lines = n, "imported the audit file into the database"),
            Ok(_) => {}
            Err(e) => tracing::warn!(error = %e.message, "could not import the audit file"),
        }
        let production = config.production;
        let keys = config.secret_key.as_deref().and_then(crypto::Keys::from_secret).map(Arc::new);
        if config.secret_key.is_some() && keys.is_none() {
            tracing::warn!("FLLARE_SECRET_KEY is shorter than 16 characters; two-step sign-in is disabled");
        }
        let sso = Arc::new(sso::SsoRuntime::new(oidc::SsoSettings::from_env(config.production, &config.bind)));
        let tenancy = Arc::new(workspaces::Runtime::new(workspaces::Settings::from_env(config.production)));
        let operator = Arc::new(operator_api::Runtime::new(operator_api::Settings::from_env(config.production)));
        let support = Arc::new(support::Runtime::new(support::Settings::from_env(config.production)));
        let state = Self {
            config: Arc::new(config),
            http,
            limiter: Arc::new(limiter),
            sessions: Arc::new(sessions),
            directory,
            db,
            challenges: Arc::new(ChallengeStore::new(Arc::new(SystemClock))),
            keys,
            console_cache: Arc::new(console::Cache::default()),
            dns: deliverability::system_dns(),
            auth_dns: authdns::for_config(production),
            domain_cache: Arc::new(domains_setup::DomainCache::default()),
            report_limiter: Arc::new(ops::ReportLimiter::default()),
            started_at: db::now(),
            sso,
            tenancy,
            operator,
            support,
            app_path: config::app_path_from_env(),
        };
        // The workspaces FLLARE_ORG_ADMINS implies (the existing dev data lands in "Meridian").
        workspaces::bootstrap(&state).map_err(|e| format!("cannot create the bootstrap workspaces: {}", e.message))?;
        Ok(state)
    }
}

async fn health(State(state): State<AppState>) -> Json<Value> {
    let url = format!("{}/.well-known/jmap", state.config.stalwart_url);
    // Any HTTP answer (even 401) means Stalwart is up.
    let up = state
        .http
        .get(url)
        .timeout(Duration::from_secs(2))
        .send()
        .await
        .is_ok();
    Json(json!({"status": "ok", "stalwart": up}))
}

/// Vite emits content-hashed files under /assets/, so they never change; everything else must revalidate.
async fn static_cache_headers(req: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    let immutable = req.uri().path().starts_with("/assets/");
    let mut res = next.run(req).await;
    let value = if immutable { "public, max-age=31536000, immutable" } else { "no-cache" };
    res.headers_mut().insert(axum::http::header::CACHE_CONTROL, axum::http::HeaderValue::from_static(value));
    res
}

async fn api_not_found() -> ApiError {
    ApiError::new(axum::http::StatusCode::NOT_FOUND, "not_found", "no such API route")
}

pub fn build_router(state: AppState) -> Router {
    let index = state.config.web_dist.join("index.html");
    // Web app: compressed (gzip/br), hashed assets cached for a year, index.html always revalidated.
    let static_files = Router::new()
        .fallback_service(ServeDir::new(&state.config.web_dist).fallback(ServeFile::new(index)))
        .layer(from_fn(static_cache_headers))
        .layer(CompressionLayer::new());

    // Body limits are per sub-router so each applies only to its own routes.
    let jmap = Router::new()
        .route("/.well-known/jmap", any(proxy::handler))
        .route("/jmap", any(proxy::handler))
        .route("/jmap/", any(proxy::handler))
        .route("/jmap/{*rest}", any(proxy::handler))
        .layer(RequestBodyLimitLayer::new(middleware::JMAP_LIMIT));
    let upload = Router::new()
        .route("/jmap/upload/{*rest}", any(proxy::handler))
        .layer(RequestBodyLimitLayer::new(middleware::UPLOAD_LIMIT));
    let api = Router::new()
        .route("/api/v1/accounts", get(accounts::list).post(accounts::create))
        .route("/api/v1/auth/login", post(auth::login))
        .route("/api/v1/auth/session", get(auth::current))
        .route("/api/v1/auth/logout", post(auth::logout))
        .route("/api/v1/auth/login/verify", post(security::login_verify))
        .route("/api/v1/auth/discover", get(sso::discover))
        .route("/api/v1/auth/sso/start", get(sso::start))
        .route("/api/v1/auth/sso/callback", get(sso::callback))
        .route("/api/v1/auth/sso/handoff", post(sso::handoff))
        .route("/api/v1/admin/sso", get(sso::admin_get).put(sso::admin_put))
        .route("/api/v1/admin/sso/test", post(sso::test))
        .route("/api/v1/admin/sso/identities", get(sso::identities))
        .route("/api/v1/admin/sso/identities/{id}", delete(sso::unlink))
        .route("/api/v1/admin/sso/scim-token", post(scim::create_token).delete(scim::delete_token))
        .route("/api/v1/account/security", get(security::overview))
        .route("/api/v1/account/password", post(security::change_password))
        .route("/api/v1/account/2fa/setup", post(security::twofa_setup))
        .route("/api/v1/account/2fa/enable", post(security::twofa_enable))
        .route("/api/v1/account/2fa/cancel", post(security::twofa_cancel))
        .route("/api/v1/account/2fa/disable", post(security::twofa_disable))
        .route("/api/v1/account/2fa/recovery-codes", post(security::twofa_recovery))
        .route("/api/v1/account/sessions", get(security::sessions))
        .route("/api/v1/account/sessions/revoke-others", post(security::revoke_others))
        .route("/api/v1/account/sessions/{id}", delete(security::revoke_session))
        .route("/api/v1/account/signins", get(security::signins))
        .route("/api/v1/account/app-passwords", get(security::app_passwords).post(security::create_app_password))
        .route("/api/v1/account/app-passwords/{id}", delete(security::delete_app_password))
        .route("/api/v1/admin/overview", get(console::overview))
        .route("/api/v1/admin/users/import", post(console::import))
        .route("/api/v1/admin/users/{id}/suspend", post(console::suspend))
        .route("/api/v1/admin/users/{id}/unsuspend", post(console::unsuspend))
        .route("/api/v1/admin/users/{id}/sign-out", post(console::sign_out))
        .route("/api/v1/admin/users/{id}/reset-2fa", post(console::reset_two_factor))
        .route("/api/v1/admin/users/{id}/aliases", put(console::set_aliases))
        .route("/api/v1/admin/groups", get(console::groups).post(console::create_group))
        .route("/api/v1/admin/groups/{id}", put(console::update_group).delete(console::delete_group))
        .route("/api/v1/admin/security", get(console::security_get).put(console::security_put))
        .route("/api/v1/admin/signins", get(console::signins))
        .route("/api/v1/admin/sessions", get(console::sessions))
        .route("/api/v1/admin/sessions/{id}", delete(console::revoke_session))
        .route("/api/v1/admin/audit", get(console::audit_log))
        .route("/api/v1/admin/reports", get(console::reports))
        .route("/api/v1/admin/storage", get(console::storage_get).put(console::storage_put))
        .route("/api/v1/admin/deliverability", get(deliverability::get))
        .route("/api/v1/admin/deliverability/check", post(deliverability::check_now))
        .route("/api/v1/admin/dmarc", put(dmarc::enable).delete(dmarc::disable))
        .route("/api/v1/admin/dmarc/fetch", post(dmarc::fetch))
        .route("/api/v1/client-errors", post(ops::client_error))
        .route("/api/v1/admin/me", get(admin::me))
        .route("/api/v1/admin/users", get(admin::list_users).post(admin::create_user))
        .route("/api/v1/admin/users/{id}", get(console::user_detail).patch(console::patch_user).delete(admin::delete_user))
        .route("/api/v1/admin/users/{id}/reset-password", post(admin::reset_password))
        .route("/api/v1/admin/dns", get(admin::dns_records))
        .route("/api/v1/admin/domains", get(domains_setup::list).post(domains_setup::add))
        .route("/api/v1/admin/domains/{domain}", get(domains_setup::detail).delete(domains_setup::remove))
        .route("/api/v1/admin/domains/{domain}/check", post(domains_setup::check_now))
        .route("/api/v1/admin/domains/{domain}/send-steps", post(domains_setup::send_steps))
        .route("/api/v1/admin/domains/{domain}/cloudflare/verify", post(domains_setup::cloudflare_verify))
        .route("/api/v1/admin/domains/{domain}/cloudflare/apply", post(domains_setup::cloudflare_apply))
        .route("/api/v1/admin/domains/{domain}/cutover", get(domains_setup::cutover))
        .route("/api/v1/admin/import/jobs", get(import::admin_list).post(import::admin_create))
        .route("/api/v1/admin/import/jobs/{id}", get(import::admin_get).delete(import::admin_delete))
        .route("/api/v1/admin/import/jobs/{id}/sync", post(import::admin_sync))
        .route("/api/v1/admin/import/test", post(import::admin_test))
        .route("/api/v1/admin/import/presets", get(import::presets))
        .route("/api/v1/import/jobs", get(import::my_list).post(import::my_create))
        .route("/api/v1/import/jobs/{id}", get(import::my_get).delete(import::my_delete))
        .route("/api/v1/import/jobs/{id}/sync", post(import::my_sync))
        .route("/api/v1/import/test", post(import::my_test))
        .route("/api/v1/import/contacts", post(import::my_contacts))
        .route("/api/v1/import/calendar", post(import::my_calendar))
        .route("/api/v1/directory", get(directory::list))
        .route("/api/v1/prefs", get(prefs::list))
        .route("/api/v1/mail/snooze", get(mailjobs::snoozes).post(mailjobs::snooze))
        .route("/api/v1/mail/snooze/{id}", delete(mailjobs::unsnooze))
        .route("/api/v1/mail/remind", get(mailjobs::reminders).post(mailjobs::remind))
        .route("/api/v1/mail/remind/{id}", delete(mailjobs::unremind))
        .route("/api/v1/admin/shared-inboxes", get(shared::admin_list).post(shared::admin_create))
        .route("/api/v1/admin/shared-inboxes/{id}", delete(shared::admin_delete))
        .route("/api/v1/admin/shared-inboxes/{id}/members", put(shared::admin_set_members))
        .route("/api/v1/shared/{account}/members", get(shared::members))
        .route("/api/v1/shared/{account}/assignments", get(shared::assignments))
        .route("/api/v1/shared/{account}/threads/{thread}", get(shared::get_thread).put(shared::put_thread))
        .route("/api/v1/shared/{account}/threads/{thread}/notes", post(shared::add_note))
        .route("/api/v1/shared/{account}/threads/{thread}/notes/{note}", delete(shared::delete_note))
        .route("/api/v1/signup/config", get(signup::config))
        .route("/api/v1/signup/start", post(signup::start))
        .route("/api/v1/signup/draft", get(signup::draft))
        .route("/api/v1/signup/draft/about", put(signup::put_about))
        .route("/api/v1/signup/draft/company", put(signup::put_company))
        .route("/api/v1/signup/draft/domain", put(signup::put_domain))
        .route("/api/v1/signup/domain/check", post(signup::domain_check))
        .route("/api/v1/signup/resume-link", post(signup::resume_link))
        .route("/api/v1/signup/resume", post(signup::resume))
        .route("/api/v1/signup/code", post(signup::send_code))
        .route("/api/v1/signup/verify", post(signup::verify))
        .route("/api/v1/signup/2fa/setup", post(signup::twofa_setup))
        .route("/api/v1/signup/2fa/enable", post(signup::twofa_enable))
        .route("/api/v1/signup/2fa/remove", post(signup::twofa_remove))
        .route("/api/v1/signup/create", post(signup::create))
        .route("/api/v1/join/lookup", post(signup::join_lookup))
        .route("/api/v1/join/accept", post(signup::join_accept))
        .route("/api/v1/onboarding", get(workspaces::onboarding_get).put(workspaces::onboarding_put))
        .route("/api/v1/admin/workspace", get(workspaces::settings_get).put(workspaces::settings_put))
        .route("/api/v1/admin/users/{id}/role", put(workspaces::set_user_role))
        .route("/api/v1/admin/invites", get(signup::list_team_invites).post(signup::invite_team))
        .route("/api/v1/support/status", get(support::status))
        .route("/api/v1/support/help", get(support::help_search))
        .route("/api/v1/support/help/{id}", get(support::help_article))
        .route("/api/v1/support/unread", get(support::unread))
        .route("/api/v1/support/conversations", get(support::list).post(support::create))
        .route("/api/v1/support/conversations/{id}", get(support::get))
        .route("/api/v1/support/conversations/{id}/messages", post(support::post_message))
        .route("/api/v1/support/conversations/{id}/handoff", post(support::request_human))
        .route("/api/v1/support/conversations/{id}/rate", post(support::rate))
        .route("/api/v1/support/conversations/{id}/transcript", post(support::transcript))
        .route("/api/v1/support/conversations/{id}/share", post(support::share))
        .route("/api/v1/support/conversations/{id}/read", post(support::read))
        .route("/api/v1/support/actions/{id}/confirm", post(support::confirm))
        .route("/api/v1/support/actions/{id}/cancel", post(support::cancel))
        .route("/api/{*rest}", any(api_not_found))
        .layer(RequestBodyLimitLayer::new(middleware::API_LIMIT));
    // Delivery events from the mail engine (signed; absent without FLLARE_ENGINE_EVENTS_SECRET).
    let engine = Router::new()
        .route(engine_events::PATH, post(engine_events::receive))
        .layer(RequestBodyLimitLayer::new(engine_events::BODY_LIMIT));
    // Preference values may be up to 64 KB.
    let prefs = Router::new()
        .route("/api/v1/prefs/{key}", put(prefs::put).delete(prefs::delete))
        .layer(RequestBodyLimitLayer::new(prefs::MAX_VALUE));

    Router::new()
        .route("/health", get(health))
        .merge(jmap)
        .merge(upload)
        .merge(prefs)
        .merge(engine)
        .merge(api)
        .merge(scim::router())
        .fallback_service(static_files)
        .layer(from_fn(security::peer_layer))
        .layer(axum::middleware::from_fn_with_state(state.clone(), ops::capture_5xx))
        .layer(axum::middleware::from_fn_with_state(state.config.cookie_secure, middleware::hsts))
        .layer(from_fn(middleware::security_headers))
        .layer(from_fn(middleware::access_log))
        .layer(CorsLayer::permissive())
        .with_state(state)
}
