pub mod accounts;
pub mod config;
pub mod error;
pub mod proxy;
pub mod stalwart;

use std::{sync::Arc, time::Duration};

use axum::{extract::State, routing::get, routing::any, Json, Router};
use serde_json::{json, Value};
use tower_http::{
    cors::CorsLayer,
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};

use config::Config;
use error::ApiError;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub http: reqwest::Client,
}

impl AppState {
    pub fn new(config: Config) -> Result<Self, reqwest::Error> {
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .build()?;
        Ok(Self { config: Arc::new(config), http })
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

    Router::new()
        .route("/health", get(health))
        .route("/.well-known/jmap", any(proxy::handler))
        .route("/jmap", any(proxy::handler))
        .route("/jmap/", any(proxy::handler))
        .route("/jmap/{*rest}", any(proxy::handler))
        .route("/api/v1/accounts", get(accounts::list).post(accounts::create))
        .route("/api/{*rest}", any(api_not_found))
        .fallback_service(static_files)
        .layer(TraceLayer::new_for_http())
        .layer(CorsLayer::permissive())
        .with_state(state)
}
