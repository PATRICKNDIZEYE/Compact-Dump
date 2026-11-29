pub mod accounts;
pub mod admin;
pub mod audit;
pub mod auth;
pub mod config;
pub mod directory;
pub mod dns;
pub mod error;
pub mod middleware;
pub mod proxy;
pub mod ratelimit;
pub mod session;
pub mod stalwart;

use std::{sync::Arc, time::Duration};

use axum::{extract::State, middleware::from_fn, routing::any, routing::delete, routing::get, routing::post, Json, Router};
use serde_json::{json, Value};
use tower_http::{
    cors::CorsLayer,
    limit::RequestBodyLimitLayer,
    services::{ServeDir, ServeFile},
};

use config::Config;
use directory::DirectoryCache;
use error::ApiError;
use ratelimit::{AuthLimiter, SystemClock};
use session::SessionStore;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub http: reqwest::Client,
    pub limiter: Arc<AuthLimiter>,
    pub sessions: Arc<SessionStore>,
    /// Replaceable in tests to inject a manual clock.
    pub directory: Arc<DirectoryCache>,
}

impl AppState {
    pub fn new(config: Config) -> Result<Self, reqwest::Error> {
        // FLLARE_AUTH_MAX_FAILURES raises the per-IP sign-in failure limit (dev and test runs only;
        // production keeps the default of 10 in 10 minutes).
        let max = std::env::var("FLLARE_AUTH_MAX_FAILURES").ok().and_then(|v| v.parse().ok())
            .unwrap_or(ratelimit::DEFAULT_MAX_FAILURES);
        let limiter = AuthLimiter::with_policy(Arc::new(SystemClock), max, ratelimit::DEFAULT_WINDOW, ratelimit::DEFAULT_LOCKOUT);
        Self::with_limiter(config, limiter)
    }

    /// Build with a custom limiter (tests inject a manual clock this way).
    pub fn with_limiter(config: Config, limiter: AuthLimiter) -> Result<Self, reqwest::Error> {
        Self::with_parts(config, limiter, SessionStore::new(Arc::new(SystemClock)))
    }

    /// Build with a custom limiter and session store (tests inject clocks).
    pub fn with_parts(config: Config, limiter: AuthLimiter, sessions: SessionStore) -> Result<Self, reqwest::Error> {
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .build()?;
        let directory = Arc::new(DirectoryCache::new(Arc::new(SystemClock)));
        Ok(Self { config: Arc::new(config), http, limiter: Arc::new(limiter), sessions: Arc::new(sessions), directory })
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

async fn api_not_found() -> ApiError {
    ApiError::new(axum::http::StatusCode::NOT_FOUND, "not_found", "no such API route")
}

pub fn build_router(state: AppState) -> Router {
    let index = state.config.web_dist.join("index.html");
    let static_files = ServeDir::new(&state.config.web_dist).fallback(ServeFile::new(index));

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
        .route("/api/v1/admin/me", get(admin::me))
        .route("/api/v1/admin/users", get(admin::list_users).post(admin::create_user))
        .route("/api/v1/admin/users/{id}", delete(admin::delete_user))
        .route("/api/v1/admin/users/{id}/reset-password", post(admin::reset_password))
        .route("/api/v1/admin/dns", get(admin::dns_records))
        .route("/api/v1/directory", get(directory::list))
        .route("/api/{*rest}", any(api_not_found))
        .layer(RequestBodyLimitLayer::new(middleware::API_LIMIT));

    Router::new()
        .route("/health", get(health))
        .merge(jmap)
        .merge(upload)
        .merge(api)
        .fallback_service(static_files)
        .layer(from_fn(middleware::security_headers))
        .layer(from_fn(middleware::access_log))
        .layer(CorsLayer::permissive())
        .with_state(state)
}
