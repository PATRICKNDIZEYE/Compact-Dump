use fllare_gateway::{build_router, config, AppState};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() {
    config::load_dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,tower_http=info".into()))
        .init();

    if let Err(e) = run().await {
        tracing::error!(error = %e, "fatal");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), Box<dyn std::error::Error>> {
    let cfg = config::Config::from_env();
    if cfg.admin_token.is_none() {
        tracing::warn!("FLLARE_ADMIN_TOKEN unset: /api/v1/accounts is disabled");
    }
    if cfg.admin_password.is_empty() {
        tracing::warn!("STALWART_ADMIN_PASSWORD unset: account management will fail");
    }
    tracing::info!(stalwart = %cfg.stalwart_url, dist = %cfg.web_dist.display(), bind = %cfg.bind, "starting fllare-gateway");
    let listener = tokio::net::TcpListener::bind(&cfg.bind).await?;
    let app = build_router(AppState::new(cfg)?);
    axum::serve(listener, app).await?;
    Ok(())
}
