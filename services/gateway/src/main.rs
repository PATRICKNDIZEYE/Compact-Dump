use std::{future::IntoFuture, net::SocketAddr, time::Duration};

use fllare_gateway::{build_router, config, AppState};
use tracing_subscriber::EnvFilter;

/// How long in-flight requests (including open event streams) get to finish.
const DRAIN_TIMEOUT: Duration = Duration::from_secs(10);
/// How often expired sessions are swept from memory.
const SESSION_PURGE_EVERY: Duration = Duration::from_secs(10 * 60);

#[tokio::main]
async fn main() {
    config::load_dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .with_ansi(std::io::IsTerminal::is_terminal(&std::io::stdout()))
        // A safety net: API keys are masked in every log line, whatever logged them.
        .with_writer(fllare_gateway::support::redact::RedactingStdout)
        .init();

    if let Err(e) = run().await {
        tracing::error!(error = %e, "fatal");
        std::process::exit(1);
    }
}

async fn run() -> Result<(), fllare_gateway::InitError> {
    let cfg = config::Config::from_env();
    // `fllare-gateway invite-code [--days N] [note…]`: print a one-time signup invite code and exit.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.first().map(String::as_str) == Some("invite-code") {
        let mut days = 30;
        let mut note = Vec::new();
        let mut it = args.iter().skip(1);
        while let Some(a) = it.next() {
            if a == "--days" {
                days = it.next().and_then(|d| d.parse().ok()).ok_or("--days needs a number")?;
            } else {
                note.push(a.clone());
            }
        }
        let db = fllare_gateway::db::Db::open(&cfg.db_path)?;
        let code = fllare_gateway::signup::create_invite(&db, &note.join(" "), days, "cli").map_err(|e| e.message)?;
        println!("{code}");
        return Ok(());
    }
    if cfg.production {
        let problems = config::production_problems(&|k| std::env::var(k).ok());
        if !problems.is_empty() {
            for p in &problems {
                tracing::error!("production configuration: {p}");
            }
            return Err(format!("refusing to start with FLLARE_ENV=production: {} problem(s) in the configuration", problems.len()).into());
        }
    }
    if cfg.admin_token.is_none() {
        tracing::warn!("FLLARE_ADMIN_TOKEN unset: /api/v1/accounts is disabled");
    }
    if cfg.admin_password.is_empty() {
        tracing::warn!("STALWART_ADMIN_PASSWORD unset: account management will fail");
    }
    tracing::info!(stalwart = %cfg.stalwart_url, dist = %cfg.web_dist.display(), bind = %cfg.bind, "starting fllare-gateway");
    let listener = tokio::net::TcpListener::bind(&cfg.bind).await?;
    let state = AppState::new(cfg)?;
    tracing::info!(mode = state.tenancy.settings.signup_mode.as_str(), "signup");
    fllare_gateway::signup::ensure_system_mailbox(&state).await;
    fllare_gateway::mailjobs::spawn_worker(state.clone());
    fllare_gateway::ops::spawn_maintenance(state.clone());
    fllare_gateway::deliverability::spawn_worker(state.clone());
    fllare_gateway::domains_setup::spawn_worker(state.clone());
    fllare_gateway::import::spawn_worker(state.clone());
    fllare_gateway::operator_api::spawn_workers(state.clone());
    fllare_gateway::support::spawn_retention(state.clone());
    let sessions = state.sessions.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(SESSION_PURGE_EVERY);
        loop {
            tick.tick().await;
            let n = sessions.purge_expired();
            if n > 0 {
                tracing::info!(removed = n, "purged expired sessions");
            }
        }
    });
    // The Operator API: its own listener, never the public one.
    let op_bind = state.operator.settings.bind.clone();
    if op_bind == cfg_bind(&state) {
        return Err("FLLARE_OPERATOR_BIND must not be the public address (FLLARE_GATEWAY_BIND)".into());
    }
    match tokio::net::TcpListener::bind(&op_bind).await {
        Ok(l) => {
            tracing::info!(bind = %op_bind, origin = ?state.operator.settings.origin, "operator API listening");
            let op_app = fllare_gateway::operator_api::router(state.clone()).into_make_service_with_connect_info::<SocketAddr>();
            tokio::spawn(async move {
                if let Err(e) = axum::serve(l, op_app).await {
                    tracing::error!(error = %e, "operator API stopped");
                }
            });
        }
        // Production refuses to start without it; a development machine keeps the mail side running.
        Err(e) if state.config.production => return Err(format!("cannot listen for the operator API on {op_bind}: {e}").into()),
        Err(e) => tracing::error!(bind = %op_bind, error = %e, "cannot listen for the operator API (set FLLARE_OPERATOR_BIND); continuing without it"),
    }
    let app = build_router(state).into_make_service_with_connect_info::<SocketAddr>();

    let (stop_tx, stop_rx) = tokio::sync::oneshot::channel::<()>();
    let server = axum::serve(listener, app).with_graceful_shutdown(async {
        let _ = stop_rx.await;
    });
    let mut server = std::pin::pin!(server.into_future());
    tokio::select! {
        res = &mut server => res?,
        sig = shutdown_signal() => {
            tracing::info!(signal = sig, "shutting down; draining connections");
            let _ = stop_tx.send(());
            match tokio::time::timeout(DRAIN_TIMEOUT, server).await {
                Ok(res) => res?,
                Err(_) => tracing::warn!("drain timed out; closing remaining connections"),
            }
        }
    }
    tracing::info!("stopped");
    Ok(())
}

fn cfg_bind(state: &AppState) -> String {
    state.config.bind.clone()
}

async fn shutdown_signal() -> &'static str {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
        "SIGINT"
    };
    #[cfg(unix)]
    let term = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut s) => {
                s.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
        "SIGTERM"
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<&'static str>();
    tokio::select! {
        s = ctrl_c => s,
        s = term => s,
    }
}
