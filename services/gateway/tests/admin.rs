//! Integration tests for the workspace admin API against a stateful mock of
//! Stalwart's JMAP management API (`x:Account/*`, `x:Domain/*`).

use std::{
    net::SocketAddr,
    path::PathBuf,
    sync::{Arc, Mutex},
};

use axum::{
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use fllare_gateway::{
    admin::{TEMP_ALPHABET, TEMP_LEN},
    build_router,
    config::Config,
    directory::DirectoryCache,
    ratelimit::ManualClock,
    AppState,
};
use serde_json::{json, Value};
use tokio::net::TcpListener;

const PW: &str = "fllare-dev-1";
const ZONE: &str = "v1-rsa-20261128._domainkey.fllare.test. IN TXT (\n  \"v=DKIM1; k=rsa; h=sha256; p=MIIB\"\n  \"AQAB\"\n)\nfllare.test. IN TXT \"v=spf1 mx -all\"\nfllare.test. IN MX 10 mail.runcompact.com.\n_dmarc.fllare.test. IN TXT \"v=DMARC1; p=reject\"\n_jmap._tcp.fllare.test. IN SRV 0 1 443 mail.runcompact.com.\n";

#[derive(Clone, Debug)]
struct Acct {
    id: String,
    email: String,
    password: String,
    description: Option<String>,
    role: &'static str,
}

#[derive(Default)]
struct World {
    accounts: Vec<Acct>,
    next_id: u32,
}

type Shared = Arc<Mutex<World>>;

fn seed() -> World {
    let a = |id: &str, email: &str, desc: Option<&str>, role| Acct {
        id: id.into(),
        email: email.into(),
        password: PW.into(),
        description: desc.map(str::to_string),
        role,
    };
    World {
        accounts: vec![
            a("b", "admin@fllare.test", Some("System administrator"), "Admin"),
            a("c", "amara@fllare.test", Some("Amara Okafor"), "User"),
            a("d", "kwame@fllare.test", None, "User"),
            a("o", "bob@other.test", Some("Bob"), "User"),
        ],
        next_id: 100,
    }
}

fn basic(user: &str, pw: &str) -> String {
    format!("Basic {}", STANDARD.encode(format!("{user}:{pw}")))
}

fn domain_id(name: &str) -> Option<&'static str> {
    match name {
        "fllare.test" => Some("b"),
        "other.test" => Some("o"),
        _ => None,
    }
}

fn account_json(a: &Acct) -> Value {
    json!({
        "id": a.id, "@type": "User", "name": a.email.split('@').next().unwrap(),
        "emailAddress": a.email, "description": a.description, "usedDiskQuota": 1234,
        "quotas": if a.id == "c" { json!({"maxDiskQuota": 5_000_000}) } else { json!({}) },
        "roles": {"@type": a.role},
        "credentials": {"0": {"@type": "Password", "secret": "****"}},
    })
}

fn jmap(world: &Shared, body: &Value) -> Value {
    let mut w = world.lock().unwrap();
    let mut out = Vec::new();
    for call in body["methodCalls"].as_array().unwrap() {
        let (name, args, tag) = (call[0].as_str().unwrap(), &call[1], call[2].clone());
        let resp = match name {
            "x:Account/query" => json!({"ids": w.accounts.iter().map(|a| a.id.clone()).collect::<Vec<_>>()}),
            "x:Account/get" => {
                let ids: Vec<String> = match args.get("ids") {
                    Some(ids) => ids.as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_string()).collect(),
                    None => w.accounts.iter().map(|a| a.id.clone()).collect(),
                };
                let list: Vec<Value> =
                    ids.iter().filter_map(|id| w.accounts.iter().find(|a| &a.id == id)).map(account_json).collect();
                let not_found: Vec<&String> = ids.iter().filter(|id| !w.accounts.iter().any(|a| &a.id == *id)).collect();
                json!({"list": list, "notFound": not_found})
            }
            "x:Account/set" => {
                let mut r = json!({});
                if let Some(create) = args.get("create").and_then(Value::as_object) {
                    for (k, u) in create {
                        let dom = match u["domainId"].as_str() {
                            Some("b") => "fllare.test",
                            _ => "other.test",
                        };
                        let email = format!("{}@{dom}", u["name"].as_str().unwrap());
                        if w.accounts.iter().any(|a| a.email == email) {
                            r["notCreated"][k] = json!({"type": "primaryKeyViolation", "properties": ["email"]});
                            continue;
                        }
                        w.next_id += 1;
                        let id = format!("n{}", w.next_id);
                        w.accounts.push(Acct {
                            id: id.clone(),
                            email,
                            password: u["credentials"]["0"]["secret"].as_str().unwrap().to_string(),
                            description: u["description"].as_str().map(str::to_string),
                            role: "User",
                        });
                        r["created"][k] = json!({"id": id});
                    }
                }
                if let Some(update) = args.get("update").and_then(Value::as_object) {
                    for (id, patch) in update {
                        match w.accounts.iter_mut().find(|a| &a.id == id) {
                            Some(a) => {
                                if let Some(pw) = patch.get("credentials/0/secret").and_then(Value::as_str) {
                                    a.password = pw.to_string();
                                }
                                r["updated"][id] = Value::Null;
                            }
                            None => r["notUpdated"][id] = json!({"type": "notFound"}),
                        }
                    }
                }
                if let Some(destroy) = args.get("destroy").and_then(Value::as_array) {
                    for id in destroy.iter().map(|v| v.as_str().unwrap()) {
                        let before = w.accounts.len();
                        w.accounts.retain(|a| a.id != id);
                        if w.accounts.len() < before {
                            r["destroyed"] = json!([id]);
                        } else {
                            r["notDestroyed"][id] = json!({"type": "notFound"});
                        }
                    }
                }
                r
            }
            "x:Domain/query" => {
                let ids: Vec<&str> = domain_id(args["filter"]["name"].as_str().unwrap()).into_iter().collect();
                json!({"ids": ids})
            }
            "x:Domain/get" => json!({"list": [{"id": "b", "name": "fllare.test", "dnsZoneFile": ZONE}]}),
            other => panic!("mock does not support {other}"),
        };
        out.push(json!([name, resp, tag]));
    }
    json!({"methodResponses": out})
}

async fn serve(app: Router) -> String {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, app.into_make_service_with_connect_info::<SocketAddr>()).await.unwrap() });
    format!("http://{addr}")
}

async fn mock_stalwart() -> (String, Shared) {
    let world: Shared = Arc::new(Mutex::new(seed()));
    let (w1, w2) = (world.clone(), world.clone());
    let app = Router::new()
        .route(
            "/jmap/session",
            get(move |h: HeaderMap| {
                let w = w1.clone();
                async move {
                    let auth = h.get("authorization").and_then(|v| v.to_str().ok()).unwrap_or("");
                    let user = w.lock().unwrap().accounts.iter().find(|a| basic(&a.email, &a.password) == auth).cloned();
                    match user {
                        Some(a) => Json(json!({"username": a.email})).into_response(),
                        None => StatusCode::UNAUTHORIZED.into_response(),
                    }
                }
            }),
        )
        .route(
            "/jmap/",
            post(move |h: HeaderMap, Json(body): Json<Value>| {
                let w = w2.clone();
                async move {
                    if h.get("authorization").and_then(|v| v.to_str().ok()) != Some(&basic("admin", "pw")) {
                        return StatusCode::UNAUTHORIZED.into_response();
                    }
                    Json(jmap(&w, &body)).into_response()
                }
            }),
        );
    (serve(app).await, world)
}

struct T {
    gw: String,
    world: Shared,
    audit: PathBuf,
    http: reqwest::Client,
    clock: Arc<ManualClock>,
}

async fn setup() -> T {
    let (upstream, world) = mock_stalwart().await;
    let audit = std::env::temp_dir().join(format!("fllare-audit-{}.log", fllare_gateway::session::new_id()));
    let config = Config {
        stalwart_url: upstream,
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: None,
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: fllare_gateway::config::parse_admins(" Amara@fllare.test, bob@other.test "),
        audit_log: audit.clone(),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: Vec::new(),
        production: false,
        backup_marker: None,
    };
    let mut state = AppState::new(config).unwrap();
    let clock = Arc::new(ManualClock::new());
    state.directory = Arc::new(DirectoryCache::new(clock.clone()));
    T { gw: serve(build_router(state)).await, world, audit, http: reqwest::Client::new(), clock }
}

impl T {
    async fn login(&self, email: &str, pw: &str) -> Option<String> {
        let r = self
            .http
            .post(format!("{}/api/v1/auth/login", self.gw))
            .json(&json!({"email": email, "password": pw}))
            .send()
            .await
            .unwrap();
        if r.status() != 200 {
            return None;
        }
        let c = r.headers()["set-cookie"].to_str().unwrap();
        Some(c.split(';').next().unwrap().to_string())
    }

    async fn cookie(&self, email: &str) -> String {
        self.login(email, PW).await.expect("login")
    }

    fn req(&self, method: reqwest::Method, path: &str, cookie: Option<&str>) -> reqwest::RequestBuilder {
        let mut b = self.http.request(method.clone(), format!("{}/api/v1/admin{path}", self.gw));
        if let Some(c) = cookie {
            b = b.header("cookie", c);
        }
        if method != reqwest::Method::GET {
            b = b.header("x-fllare-request", "1");
        }
        b
    }

    async fn get(&self, path: &str, cookie: Option<&str>) -> (u16, Value) {
        let r = self.req(reqwest::Method::GET, path, cookie).send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }

    async fn create(&self, cookie: &str, local: &str) -> (u16, Value) {
        let r = self
            .req(reqwest::Method::POST, "/users", Some(cookie))
            .json(&json!({"localPart": local, "name": "QA Temp"}))
            .send()
            .await
            .unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }

    async fn reset(&self, cookie: &str, id: &str) -> (u16, Value) {
        let r = self.req(reqwest::Method::POST, &format!("/users/{id}/reset-password"), Some(cookie)).send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }

    async fn delete(&self, cookie: &str, id: &str, confirm: Option<&str>) -> (u16, Value) {
        let mut b = self.req(reqwest::Method::DELETE, &format!("/users/{id}"), Some(cookie));
        if let Some(c) = confirm {
            b = b.header("x-fllare-confirm", c);
        }
        let r = b.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }

    async fn directory(&self, cookie: Option<&str>) -> (u16, Value) {
        let mut b = self.http.get(format!("{}/api/v1/directory", self.gw));
        if let Some(c) = cookie {
            b = b.header("cookie", c);
        }
        let r = b.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }

    fn add_account(&self, id: &str, email: &str, desc: Option<&str>, role: &'static str) {
        self.world.lock().unwrap().accounts.push(Acct {
            id: id.into(),
            email: email.into(),
            password: PW.into(),
            description: desc.map(str::to_string),
            role,
        });
    }

    fn exists(&self, id: &str) -> bool {
        self.world.lock().unwrap().accounts.iter().any(|a| a.id == id)
    }

    fn audit_lines(&self) -> Vec<Value> {
        std::fs::read_to_string(&self.audit)
            .unwrap_or_default()
            .lines()
            .map(|l| serde_json::from_str(l).expect("audit line is JSON"))
            .collect()
    }
}

fn code(v: &Value) -> &str {
    v["error"]["code"].as_str().unwrap_or("")
}

fn assert_temp_password(v: &Value) -> String {
    let p = v["tempPassword"].as_str().expect("tempPassword").to_string();
    assert_eq!(p.len(), TEMP_LEN);
    assert!(p.bytes().all(|b| TEMP_ALPHABET.contains(&b)), "{p}");
    assert!(!p.contains(['0', 'O', '1', 'l', 'I']));
    p
}

#[tokio::test]
async fn no_session_is_401_and_non_admin_is_403() {
    let t = setup().await;
    for path in ["/me", "/users", "/dns"] {
        assert_eq!(t.get(path, None).await.0, 401, "{path}");
    }
    assert_eq!(t.get("/users", Some("fllare_session=bogus")).await.0, 401);
    let r = t.http.post(format!("{}/api/v1/admin/users", t.gw)).header("x-fllare-request", "1").send().await.unwrap();
    assert_eq!(r.status(), 401);

    let kwame = t.cookie("kwame@fllare.test").await;
    let (s, me) = t.get("/me", Some(&kwame)).await;
    assert_eq!(s, 200);
    assert_eq!((me["isAdmin"].clone(), me["domain"].clone(), me["role"].clone()), (json!(false), json!("fllare.test"), json!("member")));
    assert_eq!(me["workspace"]["primaryDomain"], "fllare.test");
    for path in ["/users", "/dns"] {
        let (s, v) = t.get(path, Some(&kwame)).await;
        assert_eq!((s, code(&v)), (403, "not_admin"), "{path}");
    }
    let (s, v) = t.create(&kwame, "sneaky").await;
    assert_eq!((s, code(&v)), (403, "not_admin"));
    let (s, v) = t.reset(&kwame, "c").await;
    assert_eq!((s, code(&v)), (403, "not_admin"));
    let (s, v) = t.delete(&kwame, "c", Some("amara@fllare.test")).await;
    assert_eq!((s, code(&v)), (403, "not_admin"));
    assert!(t.exists("c"));
    assert!(t.audit_lines().is_empty(), "denied requests are not mutations");

    let amara = t.cookie("amara@fllare.test").await;
    let me = t.get("/me", Some(&amara)).await.1;
    assert_eq!((me["isAdmin"].clone(), me["domain"].clone(), me["domains"].clone()), (json!(true), json!("fllare.test"), json!(["fllare.test"])));
    assert_eq!(me["role"], "owner", "the first FLLARE_ORG_ADMINS address owns the bootstrap workspace");
}

#[tokio::test]
async fn csrf_header_is_required_for_mutations() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let r = t
        .http
        .post(format!("{}/api/v1/admin/users", t.gw))
        .header("cookie", &amara)
        .json(&json!({"localPart": "x"}))
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 403);
    assert_eq!(code(&r.json().await.unwrap()), "csrf_header_required");
}

#[tokio::test]
async fn lists_only_plain_users_on_own_domain_sorted() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let (s, v) = t.get("/users", Some(&amara)).await;
    assert_eq!(s, 200);
    let last = v[0]["lastSignIn"].as_str().expect("amara's sign-in above was recorded").to_string();
    assert!(last.ends_with('Z'));
    assert_eq!(
        v,
        json!([
            {"id": "c", "email": "amara@fllare.test", "name": "Amara Okafor", "usedBytes": 1234, "quotaBytes": 5_000_000,
             "status": "active", "role": "owner", "twoFactor": false, "lastSignIn": last, "aliases": []},
            {"id": "d", "email": "kwame@fllare.test", "name": "kwame", "usedBytes": 1234,
             "status": "active", "role": "member", "twoFactor": false, "lastSignIn": null, "aliases": []},
        ])
    );
}

#[tokio::test]
async fn create_returns_temp_password_and_validates() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let (s, v) = t.create(&amara, "qa-temp.1").await;
    assert_eq!(s, 201, "{v}");
    assert_eq!(v["user"]["email"], "qa-temp.1@fllare.test");
    assert_eq!(v["user"]["name"], "QA Temp");
    let pw = assert_temp_password(&v);
    assert!(t.login("qa-temp.1@fllare.test", &pw).await.is_some(), "new user can sign in");

    let (s, v) = t.create(&amara, "qa-temp.1").await;
    assert_eq!((s, code(&v)), (409, "already_exists"));
    // The server admin exists but is hidden; its address is still taken.
    assert_eq!(t.create(&amara, "admin").await.0, 409);

    for bad in ["", "Upper", ".lead", "trail.", "a@b", "sp ace", "plus+tag", &"a".repeat(65)] {
        let (s, v) = t.create(&amara, bad).await;
        assert_eq!((s, code(&v)), (422, "invalid_local_part"), "{bad:?}");
    }
    assert_eq!(t.create(&amara, &"a".repeat(64)).await.0, 201);
}

#[tokio::test]
async fn cross_domain_and_privileged_accounts_are_out_of_scope() {
    let t = setup().await;
    let bob = t.cookie("bob@other.test").await;
    let (s, v) = t.get("/users", Some(&bob)).await;
    assert_eq!(s, 200);
    assert_eq!(v.as_array().unwrap().len(), 1);
    assert_eq!(v[0]["email"], "bob@other.test");

    let (s, v) = t.reset(&bob, "c").await;
    assert_eq!((s, code(&v)), (404, "not_found"));
    assert_eq!(t.delete(&bob, "c", Some("amara@fllare.test")).await.0, 404);
    assert!(t.exists("c"));
    let (s, v) = t.create(&bob, "newbie").await;
    assert_eq!((s, v["user"]["email"].as_str()), (201, Some("newbie@other.test")));

    let amara = t.cookie("amara@fllare.test").await;
    assert_eq!(t.reset(&amara, "o").await.0, 404, "bob is on another domain");
    assert_eq!(t.reset(&amara, "b").await.0, 404, "server admin is privileged");
    assert_eq!(t.delete(&amara, "b", Some("admin@fllare.test")).await.0, 404);
    assert_eq!(t.reset(&amara, "nope").await.0, 404);
    assert!(t.exists("b") && t.exists("o"));
}

#[tokio::test]
async fn delete_needs_matching_confirm_and_refuses_self() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let (_, v) = t.create(&amara, "doomed").await;
    let id = v["user"]["id"].as_str().unwrap().to_string();

    let (s, v) = t.delete(&amara, &id, None).await;
    assert_eq!((s, code(&v)), (400, "confirm_mismatch"));
    let (s, v) = t.delete(&amara, &id, Some("kwame@fllare.test")).await;
    assert_eq!((s, code(&v)), (400, "confirm_mismatch"));
    assert!(t.exists(&id));

    let (s, v) = t.delete(&amara, "c", Some("amara@fllare.test")).await;
    assert_eq!((s, code(&v)), (400, "cannot_delete_self"));
    assert!(t.exists("c"));

    assert_eq!(t.delete(&amara, &id, Some("Doomed@fllare.test")).await.0, 204);
    assert!(!t.exists(&id));
    assert_eq!(t.delete(&amara, &id, Some("doomed@fllare.test")).await.0, 404);
}

#[tokio::test]
async fn reset_returns_new_password_and_ends_sessions() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let kwame = t.cookie("kwame@fllare.test").await;
    let (s, v) = t.reset(&amara, "d").await;
    assert_eq!(s, 200, "{v}");
    let pw = assert_temp_password(&v);
    assert!(t.login("kwame@fllare.test", PW).await.is_none(), "old password is dead");
    assert!(t.login("kwame@fllare.test", &pw).await.is_some(), "new password works");
    assert_eq!(t.get("/me", Some(&kwame)).await.0, 401, "kwame's old session was dropped");
    let (_, v2) = t.reset(&amara, "d").await;
    assert_ne!(assert_temp_password(&v2), pw);
}

#[tokio::test]
async fn audit_lines_are_written_without_secrets() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let (_, created) = t.create(&amara, "audited").await;
    let id = created["user"]["id"].as_str().unwrap().to_string();
    let (_, reset) = t.reset(&amara, &id).await;
    t.create(&amara, "audited").await; // 409
    t.delete(&amara, &id, Some("wrong@fllare.test")).await;
    t.delete(&amara, &id, Some("audited@fllare.test")).await;

    let lines = t.audit_lines();
    let summary: Vec<(&str, &str, &str)> = lines
        .iter()
        .map(|l| (l["action"].as_str().unwrap(), l["target"].as_str().unwrap(), l["result"].as_str().unwrap()))
        .collect();
    assert_eq!(
        summary,
        vec![
            ("user.create", "audited@fllare.test", "ok"),
            ("user.reset_password", "audited@fllare.test", "ok"),
            ("user.create", "audited@fllare.test", "already_exists"),
            ("user.delete", "audited@fllare.test", "confirm_mismatch"),
            ("user.delete", "audited@fllare.test", "ok"),
        ]
    );
    for l in &lines {
        assert_eq!(l["actor"], "amara@fllare.test");
        assert!(l["ts"].as_str().unwrap().ends_with('Z'));
        let keys: Vec<&String> = l.as_object().unwrap().keys().collect();
        assert_eq!(keys.len(), 5, "{l}");
    }
    let raw = std::fs::read_to_string(&t.audit).unwrap();
    for secret in [created["tempPassword"].as_str().unwrap(), reset["tempPassword"].as_str().unwrap(), PW] {
        assert!(!raw.contains(secret), "audit log leaked a password");
    }
    assert!(!raw.to_lowercase().contains("password\":"));
    let _ = std::fs::remove_file(&t.audit);
}

#[tokio::test]
async fn dns_lists_records_from_stalwart_zone() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let started = std::time::Instant::now();
    let (s, v) = t.get("/dns", Some(&amara)).await;
    assert_eq!(s, 200, "{v}");
    assert!(started.elapsed() < std::time::Duration::from_secs(8));
    assert_eq!(v["domain"], "fllare.test");
    let recs = v["records"].as_array().unwrap();
    let kinds: Vec<(&str, &str)> =
        recs.iter().map(|r| (r["type"].as_str().unwrap(), r["name"].as_str().unwrap())).collect();
    assert_eq!(
        kinds,
        vec![
            ("TXT", "v1-rsa-20261128._domainkey.fllare.test"),
            ("TXT", "fllare.test"),
            ("MX", "fllare.test"),
            ("TXT", "_dmarc.fllare.test"),
        ]
    );
    assert_eq!(recs[0]["value"], "v=DKIM1; k=rsa; h=sha256; p=MIIBAQAB");
    for r in recs {
        assert!(r["purpose"].as_str().is_some_and(|p| !p.is_empty()));
        // fllare.test is not a real domain: never "ok".
        assert!(matches!(r["status"].as_str(), Some("missing" | "unknown")), "{r}");
    }
}

#[tokio::test]
async fn directory_needs_a_session() {
    let t = setup().await;
    assert_eq!(t.directory(None).await.0, 401);
    assert_eq!(t.directory(Some("fllare_session=bogus")).await.0, 401);
}

#[tokio::test]
async fn directory_lists_own_domain_for_non_admins() {
    let t = setup().await;
    // A second Admin-role account and a plain user named to sort before Amara.
    t.add_account("x", "ops@fllare.test", Some("Ops"), "Admin");
    t.add_account("y", "zed@fllare.test", Some("amara okafor"), "User");
    let kwame = t.cookie("kwame@fllare.test").await;
    let (s, v) = t.directory(Some(&kwame)).await;
    assert_eq!(s, 200);
    assert_eq!(
        v,
        json!([
            {"name": "Amara Okafor", "email": "amara@fllare.test"},
            {"name": "amara okafor", "email": "zed@fllare.test"},
            {"name": "kwame", "email": "kwame@fllare.test"},
        ])
    );
    for entry in v.as_array().unwrap() {
        let mut keys: Vec<&String> = entry.as_object().unwrap().keys().collect();
        keys.sort();
        assert_eq!(keys, ["email", "name"]);
    }

    let bob = t.cookie("bob@other.test").await;
    assert_eq!(t.directory(Some(&bob)).await.1, json!([{"name": "Bob", "email": "bob@other.test"}]));
}

#[tokio::test]
async fn directory_is_cached_and_invalidated_by_admin_changes() {
    let t = setup().await;
    let kwame = t.cookie("kwame@fllare.test").await;
    let emails = |v: &Value| -> Vec<String> {
        v.as_array().unwrap().iter().map(|e| e["email"].as_str().unwrap().to_string()).collect()
    };
    assert_eq!(emails(&t.directory(Some(&kwame)).await.1), ["amara@fllare.test", "kwame@fllare.test"]);

    // Changed behind the gateway's back: the cache still answers within 60 s.
    t.add_account("z", "zara@fllare.test", None, "User");
    t.clock.advance(std::time::Duration::from_secs(59));
    assert_eq!(emails(&t.directory(Some(&kwame)).await.1), ["amara@fllare.test", "kwame@fllare.test"]);
    t.clock.advance(std::time::Duration::from_secs(1));
    assert_eq!(
        emails(&t.directory(Some(&kwame)).await.1),
        ["amara@fllare.test", "kwame@fllare.test", "zara@fllare.test"]
    );

    // A create through the admin API shows up immediately.
    let amara = t.cookie("amara@fllare.test").await;
    let (s, created) = t.create(&amara, "newbie").await;
    assert_eq!(s, 201);
    let v = t.directory(Some(&kwame)).await.1;
    assert!(emails(&v).contains(&"newbie@fllare.test".to_string()), "{v}");

    // So does a delete.
    let id = created["user"]["id"].as_str().unwrap();
    assert_eq!(t.delete(&amara, id, Some("newbie@fllare.test")).await.0, 204);
    let v = t.directory(Some(&kwame)).await.1;
    assert!(!emails(&v).contains(&"newbie@fllare.test".to_string()), "{v}");
}
