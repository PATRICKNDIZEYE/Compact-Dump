pub mod accounts;
pub mod config;
pub mod error;
pub mod middleware;
pub mod proxy;
pub mod ratelimit;
pub mod stalwart;

use std::{sync::Arc, time::Duration};

use axum::{extract::State, middleware::from_fn, routing::any, routing::get, Json, Router};
use serde_json::{json, Value};
use tower_http::{
    cors::CorsLayer,
    limit::RequestBodyLimitLayer,
    services::{ServeDir, ServeFile},
};

use config::Config;
use error::ApiError;
use ratelimit::{AuthLimiter, SystemClock};

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub http: reqwest::Client,
    pub limiter: Arc<AuthLimiter>,
}

impl AppState {
    pub fn new(config: Config) -> Result<Self, reqwest::Error> {
        Self::with_limiter(config, AuthLimiter::new(Arc::new(SystemClock)))
    }

    /// Build with a custom limiter (tests inject a manual clock this way).
    pub fn with_limiter(config: Config, limiter: AuthLimiter) -> Result<Self, reqwest::Error> {
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .build()?;
        Ok(Self { config: Arc::new(config), http, limiter: Arc::new(limiter) })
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
