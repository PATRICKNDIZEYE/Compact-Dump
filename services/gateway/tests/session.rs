//! Integration tests for cookie sessions against a mock Stalwart.

use std::{
    net::SocketAddr,
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    },
    time::Duration,
};

use axum::{
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{any, get},
    Json, Router,
};
use fllare_gateway::{
    build_router,
    config::Config,
    ratelimit::{AuthLimiter, ManualClock},
    session::SessionStore,
    AppState,
};
use serde_json::{json, Value};
use tokio::net::TcpListener;

/// `amara@fllare.test:fllare-dev-1`
const GOOD_AUTH: &str = "Basic YW1hcmFAZmxsYXJlLnRlc3Q6ZmxsYXJlLWRldi0x";

async fn serve(app: Router) -> String {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, app.into_make_service_with_connect_info::<SocketAddr>()).await.unwrap() });
    format!("http://{addr}")
}

fn cfg(upstream: &str, cookie_secure: bool) -> Config {
    Config {
        stalwart_url: upstream.to_string(),
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: Some("tok".into()),
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure,
        org_admins: Vec::new(),
        audit_log: std::env::temp_dir().join("fllare-test-audit.log"),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: Vec::new(),
        production: false,
        backup_marker: None,
    }
}

struct Mock {
    url: String,
    session_hits: Arc<AtomicUsize>,
    jmap_hits: Arc<AtomicUsize>,
}

fn session_json() -> Value {
    json!({"username": "amara@fllare.test", "apiUrl": "http://mail.example/jmap/", "state": "s1"})
}

/// Mock Stalwart: `/jmap/session` accepts only amara's password; `/jmap/`
/// echoes the Authorization and Cookie headers it received.
async fn mock_stalwart() -> Mock {
    let session_hits = Arc::new(AtomicUsize::new(0));
    let jmap_hits = Arc::new(AtomicUsize::new(0));
    let (sh, jh) = (session_hits.clone(), jmap_hits.clone());
    let app = Router::new()
        .route(
            "/jmap/session",
            get(move |h: HeaderMap| {
                let sh = sh.clone();
                async move {
                    sh.fetch_add(1, Ordering::SeqCst);
                    if h.get("authorization").is_some_and(|v| v == GOOD_AUTH) {
                        Json(session_json()).into_response()
                    } else {
                        StatusCode::UNAUTHORIZED.into_response()
                    }
                }
            }),
        )
        .route(
            "/jmap/",
            any(move |h: HeaderMap| {
                let jh = jh.clone();
                async move {
                    jh.fetch_add(1, Ordering::SeqCst);
                    let auth = h.get("authorization").map(|v| v.to_str().unwrap().to_string());
                    if auth.as_deref() != Some(GOOD_AUTH) {
                        return StatusCode::UNAUTHORIZED.into_response();
                    }
                    Json(json!({"seenAuth": auth, "seenCookie": h.contains_key("cookie")})).into_response()
                }
            }),
        );
    Mock { url: serve(app).await, session_hits, jmap_hits }
}

struct Gw {
    url: String,
    clock: Arc<ManualClock>,
    state: AppState,
}

async fn gateway(upstream: &str, cookie_secure: bool) -> Gw {
    let clock = Arc::new(ManualClock::new());
    let state = AppState::with_parts(
        cfg(upstream, cookie_secure),
        AuthLimiter::new(clock.clone()),
        SessionStore::new(clock.clone()),
    )
    .unwrap();
    Gw { url: serve(build_router(state.clone())).await, clock, state }
}

fn client() -> reqwest::Client {
    reqwest::Client::new()
}

async fn login(gw: &str, password: &str) -> reqwest::Response {
    client()
        .post(format!("{gw}/api/v1/auth/login"))
        .json(&json!({"email": "amara@fllare.test", "password": password}))
        .send()
        .await
        .unwrap()
}

/// Log in and return the `fllare_session=<id>` pair for a Cookie header.
async fn login_cookie(gw: &str) -> String {
    let r = login(gw, "fllare-dev-1").await;
    assert_eq!(r.status(), 200);
    let sc = r.headers()["set-cookie"].to_str().unwrap();
    sc.split(';').next().unwrap().to_string()
}

async fn jmap_post(gw: &str, cookie: &str, csrf: bool) -> reqwest::Response {
    let mut rb = client()
        .post(format!("{gw}/jmap/"))
        .header("cookie", cookie)
        .header("content-type", "application/json")
        .body(r#"{"using":["urn:ietf:params:jmap:core"],"methodCalls":[]}"#);
    if csrf {
        rb = rb.header("x-fllare-request", "1");
    }
    rb.send().await.unwrap()
}

async fn error_code(r: reqwest::Response) -> String {
    let v: Value = r.json().await.unwrap();
    v["error"]["code"].as_str().unwrap().to_string()
}

#[tokio::test]
async fn login_sets_cookie_and_returns_session_json() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    let r = login(&gw.url, "fllare-dev-1").await;
    assert_eq!(r.status(), 200);
    let sc = r.headers()["set-cookie"].to_str().unwrap().to_string();
    let id = sc.strip_prefix("fllare_session=").unwrap().split(';').next().unwrap();
    assert_eq!(id.len(), 43);
    assert_eq!(
        sc.strip_prefix("fllare_session=").unwrap().strip_prefix(id).unwrap(),
        "; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800"
    );
    assert_eq!(r.headers()["cache-control"], "no-store");
    let body: Value = r.json().await.unwrap();
    assert_eq!(body, session_json());
    assert_eq!(gw.state.sessions.len(), 1);
}

#[tokio::test]
async fn secure_flag_when_configured() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, true).await;
    let r = login(&gw.url, "fllare-dev-1").await;
    assert!(r.headers()["set-cookie"].to_str().unwrap().ends_with("; Max-Age=604800; Secure"));
}

#[tokio::test]
async fn proxy_injects_authorization_from_cookie() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    let cookie = login_cookie(&gw.url).await;
    let r = jmap_post(&gw.url, &cookie, true).await;
    assert_eq!(r.status(), 200);
    let body: Value = r.json().await.unwrap();
    assert_eq!(body["seenAuth"], GOOD_AUTH);
    assert_eq!(body["seenCookie"], false, "the cookie is never forwarded upstream");
}

#[tokio::test]
async fn get_session_returns_fresh_jmap_session() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    let cookie = login_cookie(&gw.url).await;
    let before = m.session_hits.load(Ordering::SeqCst);
    let r = client().get(format!("{}/api/v1/auth/session", gw.url)).header("cookie", &cookie).send().await.unwrap();
    assert_eq!(r.status(), 200);
    assert_eq!(r.json::<Value>().await.unwrap(), session_json());
    assert_eq!(m.session_hits.load(Ordering::SeqCst), before + 1);

    let r = client().get(format!("{}/api/v1/auth/session", gw.url)).send().await.unwrap();
    assert_eq!(r.status(), 401, "no cookie");
}

#[tokio::test]
async fn missing_csrf_header_is_403() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    let cookie = login_cookie(&gw.url).await;
    let r = jmap_post(&gw.url, &cookie, false).await;
    assert_eq!(r.status(), 403);
    assert_eq!(m.jmap_hits.load(Ordering::SeqCst), 0, "upstream not contacted");
    // GET needs no header.
    let r = client().get(format!("{}/jmap/", gw.url)).header("cookie", &cookie).send().await.unwrap();
    assert_eq!(r.status(), 200);
    // Logout is cookie-authenticated too.
    let r = client().post(format!("{}/api/v1/auth/logout", gw.url)).header("cookie", &cookie).send().await.unwrap();
    assert_eq!(r.status(), 403);
    assert_eq!(gw.state.sessions.len(), 1);
}

#[tokio::test]
async fn logout_invalidates_session() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    let cookie = login_cookie(&gw.url).await;
    let r = client()
        .post(format!("{}/api/v1/auth/logout", gw.url))
        .header("cookie", &cookie)
        .header("x-fllare-request", "1")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 204);
    assert_eq!(
        r.headers()["set-cookie"],
        "fllare_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
    );
    assert!(gw.state.sessions.is_empty());

    let r = jmap_post(&gw.url, &cookie, true).await;
    assert_eq!(r.status(), 401);
    assert_eq!(error_code(r).await, "session_expired");
    let r = client().get(format!("{}/api/v1/auth/session", gw.url)).header("cookie", &cookie).send().await.unwrap();
    assert_eq!(r.status(), 401);

    // Logout without a cookie still answers 204.
    let r = client().post(format!("{}/api/v1/auth/logout", gw.url)).send().await.unwrap();
    assert_eq!(r.status(), 204);
}

#[tokio::test]
async fn expired_session_is_401() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    let cookie = login_cookie(&gw.url).await;
    gw.clock.advance(Duration::from_secs(8 * 60 * 60));
    let r = jmap_post(&gw.url, &cookie, true).await;
    assert_eq!(r.status(), 401);
    assert_eq!(error_code(r).await, "session_expired");
    assert_eq!(m.jmap_hits.load(Ordering::SeqCst), 0);

    let r = jmap_post(&gw.url, "fllare_session=made-up", true).await;
    assert_eq!(r.status(), 401);
    assert_eq!(error_code(r).await, "session_expired");
}

#[tokio::test]
async fn authorization_header_still_passes_through() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    // A stale cookie is ignored when the request brings its own credentials,
    // and no CSRF header is needed.
    let r = client()
        .post(format!("{}/jmap/", gw.url))
        .header("authorization", GOOD_AUTH)
        .header("cookie", "fllare_session=stale")
        .body("{}")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200);
    assert_eq!(r.json::<Value>().await.unwrap()["seenAuth"], GOOD_AUTH);
}

#[tokio::test]
async fn wrong_password_is_401_and_feeds_lockout() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    for _ in 0..10 {
        let r = login(&gw.url, "wrong").await;
        assert_eq!(r.status(), 401);
        assert!(r.headers().get("set-cookie").is_none());
        assert_eq!(error_code(r).await, "invalid_credentials");
    }
    let r = login(&gw.url, "fllare-dev-1").await;
    assert_eq!(r.status(), 429, "locked out, even with the right password");
    assert!(r.headers().contains_key("retry-after"));
    assert_eq!(error_code(r).await, "too_many_attempts");
    assert_eq!(m.session_hits.load(Ordering::SeqCst), 10, "Stalwart not contacted while locked");
    assert!(gw.state.sessions.is_empty());

    // The lockout covers the proxy too.
    let r = client().get(format!("{}/jmap/", gw.url)).header("authorization", GOOD_AUTH).send().await.unwrap();
    assert_eq!(r.status(), 429);

    gw.clock.advance(Duration::from_secs(10 * 60));
    assert_eq!(login(&gw.url, "fllare-dev-1").await.status(), 200);
}

#[tokio::test]
async fn successful_login_resets_failures() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    for _ in 0..9 {
        assert_eq!(login(&gw.url, "wrong").await.status(), 401);
    }
    assert_eq!(login(&gw.url, "fllare-dev-1").await.status(), 200);
    for _ in 0..9 {
        assert_eq!(login(&gw.url, "wrong").await.status(), 401);
    }
    assert_eq!(login(&gw.url, "fllare-dev-1").await.status(), 200);
}

#[tokio::test]
async fn malformed_login_body_is_400() {
    let m = mock_stalwart().await;
    let gw = gateway(&m.url, false).await;
    let r = client().post(format!("{}/api/v1/auth/login", gw.url)).body("nope").send().await.unwrap();
    assert_eq!(r.status(), 400);
    assert_eq!(m.session_hits.load(Ordering::SeqCst), 0);
}
