//! Integration tests for security headers, body limits and sign-in lockout.

use std::{
    net::SocketAddr,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    time::Duration,
};

use axum::{
    body::Bytes,
    extract::DefaultBodyLimit,
    http::{HeaderMap, StatusCode},
    routing::{any, get},
    Router,
};
use fllare_gateway::{
    build_router,
    config::Config,
    middleware::{API_LIMIT, CSP, JMAP_LIMIT, UPLOAD_LIMIT},
    ratelimit::{AuthLimiter, ManualClock},
    AppState,
};
use tokio::net::TcpListener;

async fn serve(app: Router) -> String {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, app.into_make_service_with_connect_info::<SocketAddr>()).await.unwrap() });
    format!("http://{addr}")
}

fn cfg(upstream: &str) -> Config {
    Config {
        stalwart_url: upstream.to_string(),
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: Some("tok".into()),
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: Vec::new(),
        audit_log: std::env::temp_dir().join("fllare-test-audit.log"),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: Vec::new(),
        production: false,
        backup_marker: None,
    }
}

async fn gateway_with_clock(upstream: &str) -> (String, Arc<ManualClock>) {
    let clock = Arc::new(ManualClock::new());
    let state = AppState::with_limiter(cfg(upstream), AuthLimiter::new(clock.clone())).unwrap();
    (serve(build_router(state)).await, clock)
}

#[tokio::test]
async fn hsts_only_when_the_operator_says_tls_terminates_in_front() {
    let plain = serve(build_router(AppState::new(cfg("http://127.0.0.1:1")).unwrap())).await;
    let r = reqwest::get(format!("{plain}/health")).await.unwrap();
    assert!(r.headers().get("strict-transport-security").is_none(), "no HSTS on a plain-HTTP deployment");
    let mut c = cfg("http://127.0.0.1:1");
    c.cookie_secure = true;
    let tls = serve(build_router(AppState::new(c).unwrap())).await;
    let r = reqwest::get(format!("{tls}/health")).await.unwrap();
    assert_eq!(r.headers()["strict-transport-security"], "max-age=31536000");
    let r = reqwest::get(format!("{tls}/api/nope")).await.unwrap();
    assert_eq!(r.headers()["strict-transport-security"], "max-age=31536000");
}

/// Upstream that echoes the received body length on any /jmap path.
async fn echo_upstream() -> String {
    let echo = |body: Bytes| async move { body.len().to_string() };
    serve(
        Router::new()
            .route("/jmap/", any(echo))
            .route("/jmap/{*rest}", any(echo))
            .route("/.well-known/jmap", get(|| async { "{}" }))
            .layer(DefaultBodyLimit::disable()),
    )
    .await
}

// ---------- security headers ----------

#[tokio::test]
async fn app_responses_carry_security_headers() {
    let (gw, _) = gateway_with_clock("http://127.0.0.1:1").await;
    for path in ["/health", "/", "/some/spa/route", "/api/nope"] {
        let r = reqwest::get(format!("{gw}{path}")).await.unwrap();
        let h = r.headers();
        assert_eq!(h["content-security-policy"], CSP, "{path}");
        assert_eq!(h["x-content-type-options"], "nosniff", "{path}");
        assert_eq!(h["referrer-policy"], "no-referrer", "{path}");
        assert_eq!(h["x-frame-options"], "DENY", "{path}");
        let pp = h["permissions-policy"].to_str().unwrap();
        for f in ["camera=()", "microphone=()", "geolocation=()"] {
            assert!(pp.contains(f), "{path}: {pp}");
        }
    }
}

#[tokio::test]
async fn proxied_responses_get_nosniff_but_no_csp() {
    let up = echo_upstream().await;
    let (gw, _) = gateway_with_clock(&up).await;
    let r = reqwest::get(format!("{gw}/.well-known/jmap")).await.unwrap();
    assert_eq!(r.status(), 200);
    assert_eq!(r.headers()["x-content-type-options"], "nosniff");
    assert!(r.headers().get("content-security-policy").is_none());

    // Even the gateway's own 502 for an unreachable upstream gets nosniff.
    let (gw2, _) = gateway_with_clock("http://127.0.0.1:1").await;
    let r = reqwest::get(format!("{gw2}/jmap/session")).await.unwrap();
    assert_eq!(r.status(), 502);
    assert_eq!(r.headers()["x-content-type-options"], "nosniff");
}

#[tokio::test]
async fn upstream_cannot_turn_off_nosniff() {
    let up = serve(Router::new().route(
        "/jmap/x",
        get(|| async { ([("x-content-type-options", "sniff-please")], "hi") }),
    ))
    .await;
    let (gw, _) = gateway_with_clock(&up).await;
    let r = reqwest::get(format!("{gw}/jmap/x")).await.unwrap();
    assert_eq!(r.headers()["x-content-type-options"], "nosniff");
}

// ---------- body limits ----------

async fn post_len(url: String, len: usize) -> reqwest::Response {
    reqwest::Client::new().post(url).body(vec![b'a'; len]).send().await.unwrap()
}

/// Announce a body of `len` bytes but send none, and return the status code.
/// The gateway must reject on Content-Length alone; a real client streaming
/// the body would see the connection closed once the 413 is sent.
async fn status_for_declared_len(gw: &str, path: &str, len: usize) -> u16 {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let addr = gw.trim_start_matches("http://");
    let mut s = tokio::net::TcpStream::connect(addr).await.unwrap();
    let req = format!(
        "POST {path} HTTP/1.1\r\nHost: {addr}\r\nx-fllare-admin-token: tok\r\n\
         content-type: application/json\r\nContent-Length: {len}\r\n\r\n"
    );
    s.write_all(req.as_bytes()).await.unwrap();
    let mut buf = [0u8; 64];
    let n = tokio::time::timeout(Duration::from_secs(3), s.read(&mut buf)).await.unwrap().unwrap();
    let line = String::from_utf8_lossy(&buf[..n]);
    line.split_whitespace().nth(1).unwrap().parse().unwrap()
}

#[tokio::test]
async fn jmap_body_limit_is_1mb() {
    let up = echo_upstream().await;
    let (gw, _) = gateway_with_clock(&up).await;
    let r = post_len(format!("{gw}/jmap/"), JMAP_LIMIT).await;
    assert_eq!(r.status(), 200);
    assert_eq!(r.text().await.unwrap(), JMAP_LIMIT.to_string());
    assert_eq!(status_for_declared_len(&gw, "/jmap/", JMAP_LIMIT + 1).await, 413);
    assert_eq!(status_for_declared_len(&gw, "/jmap/other", JMAP_LIMIT + 1).await, 413);
    assert_eq!(status_for_declared_len(&gw, "/jmap", JMAP_LIMIT + 1).await, 413);
}

#[tokio::test]
async fn upload_body_limit_is_50mb() {
    let up = echo_upstream().await;
    let (gw, _) = gateway_with_clock(&up).await;
    let r = post_len(format!("{gw}/jmap/upload/acc1/"), 5 * 1024 * 1024).await;
    assert_eq!(r.status(), 200);
    assert_eq!(r.text().await.unwrap(), (5 * 1024 * 1024).to_string());
    assert_eq!(status_for_declared_len(&gw, "/jmap/upload/acc1/", UPLOAD_LIMIT + 1).await, 413);
}

#[tokio::test]
async fn chunked_upload_over_limit_is_cut_off() {
    // No Content-Length: the limit is enforced while streaming.
    let up = echo_upstream().await;
    let (gw, _) = gateway_with_clock(&up).await;
    let chunks = futures_util::stream::iter(
        (0..3).map(|_| Ok::<_, std::io::Error>(Bytes::from(vec![b'a'; JMAP_LIMIT / 2 + 1]))),
    );
    let r = reqwest::Client::new()
        .post(format!("{gw}/jmap/"))
        .body(reqwest::Body::wrap_stream(chunks))
        .send()
        .await;
    // Either an error status or a closed connection; never a success.
    if let Ok(r) = r {
        assert!(!r.status().is_success(), "got {}", r.status());
    }
}

#[tokio::test]
async fn api_body_limit_is_16kb() {
    let (gw, _) = gateway_with_clock("http://127.0.0.1:1").await;
    assert_eq!(status_for_declared_len(&gw, "/api/v1/accounts", API_LIMIT + 1).await, 413);
    assert_eq!(status_for_declared_len(&gw, "/api/other", API_LIMIT + 1).await, 413);
    // A small body passes the limit (and then fails on the unreachable upstream).
    let r = reqwest::Client::new()
        .post(format!("{gw}/api/v1/accounts"))
        .header("x-fllare-admin-token", "tok")
        .json(&serde_json::json!({"email": "a@fllare.test", "password": "pw"}))
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 502);
}

// ---------- sign-in lockout ----------

/// Upstream session endpoint: 200 for `Basic good`, 401 otherwise. Counts hits.
async fn auth_upstream() -> (String, Arc<AtomicUsize>) {
    let hits = Arc::new(AtomicUsize::new(0));
    let h = hits.clone();
    let url = serve(Router::new().route(
        "/.well-known/jmap",
        get(move |headers: HeaderMap| {
            let h = h.clone();
            async move {
                h.fetch_add(1, Ordering::SeqCst);
                match headers.get("authorization").and_then(|v| v.to_str().ok()) {
                    Some("Basic good") => (StatusCode::OK, "{}"),
                    _ => (StatusCode::UNAUTHORIZED, "{}"),
                }
            }
        }),
    ))
    .await;
    (url, hits)
}

async fn session(gw: &str, auth: Option<&str>) -> reqwest::Response {
    let mut rb = reqwest::Client::new().get(format!("{gw}/.well-known/jmap"));
    if let Some(a) = auth {
        rb = rb.header("authorization", a);
    }
    rb.send().await.unwrap()
}

#[tokio::test]
async fn ten_failures_lock_out_without_contacting_upstream() {
    let (up, hits) = auth_upstream().await;
    let (gw, clock) = gateway_with_clock(&up).await;
    for _ in 0..10 {
        assert_eq!(session(&gw, Some("Basic bad")).await.status(), 401);
    }
    assert_eq!(hits.load(Ordering::SeqCst), 10);

    let r = session(&gw, Some("Basic good")).await;
    assert_eq!(r.status(), 429);
    assert_eq!(r.headers()["retry-after"], "600");
    assert_eq!(r.headers()["x-content-type-options"], "nosniff");
    let v: serde_json::Value = r.json().await.unwrap();
    assert_eq!(v["error"]["code"], "too_many_attempts");
    // Any proxied request from the IP is refused, not just sign-in.
    assert_eq!(reqwest::get(format!("{gw}/jmap/")).await.unwrap().status(), 429);
    assert_eq!(hits.load(Ordering::SeqCst), 10, "upstream must not be contacted while locked");

    clock.advance(Duration::from_secs(300));
    let r = session(&gw, Some("Basic good")).await;
    assert_eq!(r.headers()["retry-after"], "300");

    clock.advance(Duration::from_secs(300));
    assert_eq!(session(&gw, Some("Basic good")).await.status(), 200);
}

#[tokio::test]
async fn success_resets_the_counter() {
    let (up, _) = auth_upstream().await;
    let (gw, _) = gateway_with_clock(&up).await;
    for _ in 0..9 {
        assert_eq!(session(&gw, Some("Basic bad")).await.status(), 401);
    }
    assert_eq!(session(&gw, Some("Basic good")).await.status(), 200);
    for _ in 0..9 {
        assert_eq!(session(&gw, Some("Basic bad")).await.status(), 401);
    }
    assert_eq!(session(&gw, Some("Basic good")).await.status(), 200);
}

#[tokio::test]
async fn failures_expire_after_the_window() {
    let (up, _) = auth_upstream().await;
    let (gw, clock) = gateway_with_clock(&up).await;
    for _ in 0..9 {
        session(&gw, Some("Basic bad")).await;
    }
    clock.advance(Duration::from_secs(10 * 60));
    for _ in 0..9 {
        assert_eq!(session(&gw, Some("Basic bad")).await.status(), 401);
    }
    assert_eq!(session(&gw, Some("Basic good")).await.status(), 200);
}

#[tokio::test]
async fn unauthenticated_401s_do_not_count() {
    let (up, _) = auth_upstream().await;
    let (gw, _) = gateway_with_clock(&up).await;
    for _ in 0..15 {
        assert_eq!(session(&gw, None).await.status(), 401);
    }
    assert_eq!(session(&gw, Some("Basic good")).await.status(), 200);
}
