use std::{sync::Arc, time::Duration};

use axum::{
    body::Body,
    http::{HeaderMap, StatusCode},
    response::Response,
    routing::{any, get},
    Router,
};
use fllare_gateway::{build_router, config::Config, AppState};
use futures_util::stream;
use tokio::{net::TcpListener, sync::Notify};

async fn serve(app: Router) -> String {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(l, app.into_make_service_with_connect_info::<std::net::SocketAddr>()).await.unwrap()
    });
    format!("http://{addr}")
}

fn cfg(upstream: &str, token: Option<&str>) -> Config {
    Config {
        stalwart_url: upstream.to_string(),
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: token.map(str::to_string),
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

async fn gateway(upstream: &str, token: Option<&str>) -> String {
    serve(build_router(AppState::new(cfg(upstream, token)).unwrap())).await
}

#[tokio::test]
async fn forwards_authorization_and_body() {
    let mock = Router::new().route(
        "/jmap/echo",
        any(|headers: HeaderMap, body: String| async move {
            let auth = headers.get("authorization").map(|v| v.to_str().unwrap().to_string()).unwrap_or_default();
            let cookie = headers.contains_key("cookie");
            Response::builder()
                .status(StatusCode::CREATED)
                .header("x-seen-auth", auth)
                .header("x-seen-cookie", cookie.to_string())
                .body(Body::from(format!("got:{body}")))
                .unwrap()
        }),
    );
    let up = serve(mock).await;
    let gw = gateway(&up, None).await;

    let r = reqwest::Client::new()
        .post(format!("{gw}/jmap/echo?x=1"))
        .header("authorization", "Basic YTpi")
        .header("cookie", "a=b")
        .body("hello")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 201);
    assert_eq!(r.headers()["x-seen-auth"], "Basic YTpi");
    assert_eq!(r.headers()["x-seen-cookie"], "false");
    assert_eq!(r.text().await.unwrap(), "got:hello");
}

#[tokio::test]
async fn streams_response_without_buffering() {
    let gate = Arc::new(Notify::new());
    let g2 = gate.clone();
    let mock = Router::new().route(
        "/jmap/eventsource",
        get(move || {
            let g = g2.clone();
            async move {
                // The second chunk is only produced after the client saw the first.
                let s = stream::unfold(0u8, move |i| {
                    let g = g.clone();
                    async move {
                        match i {
                            0 => Some((Ok::<_, std::io::Error>("data: one\n\n".into()), 1)),
                            1 => {
                                g.notified().await;
                                Some((Ok("data: two\n\n".into()), 2))
                            }
                            _ => None,
                        }
                    }
                });
                Response::builder()
                    .header("content-type", "text/event-stream")
                    .body(Body::from_stream(s.map_ok_bytes()))
                    .unwrap()
            }
        }),
    );
    let up = serve(mock).await;
    let gw = gateway(&up, None).await;

    let mut r = reqwest::get(format!("{gw}/jmap/eventsource")).await.unwrap();
    assert_eq!(r.headers()["content-type"], "text/event-stream");
    let first = tokio::time::timeout(Duration::from_secs(3), r.chunk())
        .await
        .expect("first chunk should arrive before upstream finishes")
        .unwrap()
        .unwrap();
    assert_eq!(&first[..], b"data: one\n\n");
    gate.notify_one();
    let second = tokio::time::timeout(Duration::from_secs(3), r.chunk()).await.unwrap().unwrap().unwrap();
    assert_eq!(&second[..], b"data: two\n\n");
}

trait MapBytes: futures_util::Stream<Item = Result<String, std::io::Error>> + Sized {
    fn map_ok_bytes(self) -> futures_util::stream::MapOk<Self, fn(String) -> axum::body::Bytes> {
        use futures_util::TryStreamExt;
        fn conv(s: String) -> axum::body::Bytes {
            axum::body::Bytes::from(s)
        }
        self.map_ok(conv as fn(String) -> axum::body::Bytes)
    }
}
impl<S: futures_util::Stream<Item = Result<String, std::io::Error>>> MapBytes for S {}

#[tokio::test]
async fn health_reports_stalwart_state() {
    let up = serve(Router::new().route("/.well-known/jmap", get(|| async { StatusCode::UNAUTHORIZED }))).await;
    let gw = gateway(&up, None).await;
    let v: serde_json::Value = reqwest::get(format!("{gw}/health")).await.unwrap().json().await.unwrap();
    assert_eq!(v["status"], "ok");
    assert_eq!(v["stalwart"], true);

    let gw2 = gateway("http://127.0.0.1:1", None).await;
    let v: serde_json::Value = reqwest::get(format!("{gw2}/health")).await.unwrap().json().await.unwrap();
    assert_eq!(v["stalwart"], false);
}

#[tokio::test]
async fn accounts_require_admin_token() {
    let gw = gateway("http://127.0.0.1:1", Some("tok")).await;
    let c = reqwest::Client::new();
    let r = c.get(format!("{gw}/api/v1/accounts")).send().await.unwrap();
    assert_eq!(r.status(), 401);
    let v: serde_json::Value = r.json().await.unwrap();
    assert_eq!(v["error"]["code"], "unauthorized");
    let r = c
        .get(format!("{gw}/api/v1/accounts"))
        .header("x-fllare-admin-token", "tok")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 502); // authorized, but Stalwart unreachable
}

#[tokio::test]
async fn create_account_talks_jmap_with_basic_auth() {
    let mock = Router::new().route(
        "/jmap/",
        any(|headers: HeaderMap, body: String| async move {
            assert!(headers["authorization"].to_str().unwrap().starts_with("Basic "));
            let v: serde_json::Value = serde_json::from_str(&body).unwrap();
            let method = v["methodCalls"][0][0].as_str().unwrap().to_string();
            let resp = match method.as_str() {
                "x:Domain/query" => serde_json::json!([["x:Domain/query", {"ids": ["d1"]}, "q"]]),
                _ => serde_json::json!([["x:Account/set", {"created": {"u": {"id": "u1"}}}, "c"]]),
            };
            axum::Json(serde_json::json!({"methodResponses": resp}))
        }),
    );
    let up = serve(mock).await;
    let gw = gateway(&up, Some("tok")).await;
    let r = reqwest::Client::new()
        .post(format!("{gw}/api/v1/accounts"))
        .header("x-fllare-admin-token", "tok")
        .json(&serde_json::json!({"email": "amara@fllare.test", "password": "pw", "name": "Amara"}))
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 201);
    let v: serde_json::Value = r.json().await.unwrap();
    assert_eq!(v["email"], "amara@fllare.test");
    assert_eq!(v["id"], "u1");
}
