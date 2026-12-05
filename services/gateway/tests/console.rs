//! Integration tests for the admin console and account security endpoints
//! (two-step sign-in, password change, suspension, groups, aliases, sessions,
//! audit, reports) against a stateful mock of Stalwart.

use std::{
    net::SocketAddr,
    sync::{Arc, Mutex},
};

use axum::{
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use fllare_gateway::{build_router, config::Config, crypto, AppState};
use serde_json::{json, Map, Value};
use tokio::net::TcpListener;

const PW: &str = "fllare-dev-1";

#[derive(Clone, Debug)]
struct App {
    id: String,
    desc: String,
    secret: String,
    ips: Vec<String>,
}

#[derive(Clone, Debug)]
struct Acct {
    id: String,
    email: String,
    password: String,
    description: Option<String>,
    role: &'static str,
    kind: &'static str,
    aliases: Vec<String>,
    quota: Option<u64>,
    ips: Vec<String>,
    groups: Vec<String>,
    apps: Vec<App>,
}

#[derive(Clone, Debug)]
struct List {
    id: String,
    email: String,
    description: Option<String>,
    recipients: Vec<String>,
}

#[derive(Default)]
struct World {
    accounts: Vec<Acct>,
    lists: Vec<List>,
    next: u32,
}

type Shared = Arc<Mutex<World>>;

fn acct(id: &str, email: &str, desc: Option<&str>, role: &'static str) -> Acct {
    Acct {
        id: id.into(),
        email: email.into(),
        password: PW.into(),
        description: desc.map(str::to_string),
        role,
        kind: "User",
        aliases: vec![],
        quota: None,
        ips: vec![],
        groups: vec![],
        apps: vec![],
    }
}

fn seed() -> World {
    World {
        accounts: vec![
            acct("b", "admin@fllare.test", Some("System administrator"), "Admin"),
            acct("c", "amara@fllare.test", Some("Amara Okafor"), "User"),
            acct("d", "kwame@fllare.test", Some("Kwame Mensah"), "User"),
            acct("o", "bob@other.test", Some("Bob"), "User"),
        ],
        lists: vec![],
        next: 100,
    }
}

fn basic(user: &str, pw: &str) -> String {
    format!("Basic {}", STANDARD.encode(format!("{user}:{pw}")))
}

fn decode(h: &HeaderMap) -> Option<(String, String)> {
    let v = h.get("authorization")?.to_str().ok()?.strip_prefix("Basic ")?;
    let raw = String::from_utf8(STANDARD.decode(v).ok()?).ok()?;
    let (u, p) = raw.split_once(':')?;
    Some((u.to_string(), p.to_string()))
}

fn ips_ok(ips: &[String]) -> bool {
    ips.is_empty() || ips.iter().any(|i| i == "127.0.0.1")
}

/// Who a request authenticates as: Ok(email) or the HTTP status to answer.
fn who(w: &World, h: &HeaderMap) -> Result<String, StatusCode> {
    let (u, p) = decode(h).ok_or(StatusCode::UNAUTHORIZED)?;
    if let Some(user) = u.strip_suffix("%admin") {
        return if p == "pw" { Ok(user.to_string()) } else { Err(StatusCode::UNAUTHORIZED) };
    }
    let a = w.accounts.iter().find(|a| a.email == u).ok_or(StatusCode::UNAUTHORIZED)?;
    if a.password == p {
        return if ips_ok(&a.ips) { Ok(a.email.clone()) } else { Err(StatusCode::FORBIDDEN) };
    }
    if let Some(app) = a.apps.iter().find(|x| x.secret == p) {
        return if ips_ok(&app.ips) { Ok(a.email.clone()) } else { Err(StatusCode::FORBIDDEN) };
    }
    Err(StatusCode::UNAUTHORIZED)
}

fn account_json(a: &Acct) -> Value {
    let aliases: Map<String, Value> =
        a.aliases.iter().enumerate().map(|(i, n)| (i.to_string(), json!({"name": n, "domainId": "b", "enable": true}))).collect();
    let ips: Map<String, Value> = a.ips.iter().map(|i| (i.clone(), json!(true))).collect();
    let groups: Map<String, Value> = a.groups.iter().map(|g| (g.clone(), json!(true))).collect();
    json!({
        "id": a.id, "@type": a.kind, "name": a.email.split('@').next().unwrap(), "emailAddress": a.email,
        "description": a.description, "usedDiskQuota": 4_000_000u64,
        "quotas": match a.quota { Some(q) => json!({"maxDiskQuota": q}), None => json!({}) },
        "roles": {"@type": a.role}, "aliases": aliases, "memberGroupIds": groups,
        "credentials": {"0": {"@type": "Password", "secret": "****", "allowedIps": ips}},
        "createdAt": "2026-11-28T00:00:00Z",
    })
}

fn list_json(l: &List) -> Value {
    let rec: Map<String, Value> = l.recipients.iter().map(|r| (r.clone(), json!(true))).collect();
    json!({"id": l.id, "emailAddress": l.email, "description": l.description, "recipients": rec, "aliases": {}})
}

fn jmap(world: &Shared, user: Option<&str>, body: &Value) -> Value {
    let mut w = world.lock().unwrap();
    let mut out = Vec::new();
    for call in body["methodCalls"].as_array().unwrap() {
        let (name, args, tag) = (call[0].as_str().unwrap(), &call[1], call[2].clone());
        let resp = match (name, user) {
            ("x:Account/query", None) => json!({"ids": w.accounts.iter().map(|a| a.id.clone()).collect::<Vec<_>>()}),
            ("x:Account/get", None) => {
                let ids: Vec<String> = match args.get("ids") {
                    Some(ids) => ids.as_array().unwrap().iter().map(|v| v.as_str().unwrap().to_string()).collect(),
                    None => w.accounts.iter().map(|a| a.id.clone()).collect(),
                };
                json!({"list": ids.iter().filter_map(|id| w.accounts.iter().find(|a| &a.id == id)).map(account_json).collect::<Vec<_>>()})
            }
            ("x:Account/set", None) => {
                let mut r = json!({});
                if let Some(create) = args.get("create").and_then(Value::as_object) {
                    for (k, u) in create {
                        let email = format!("{}@fllare.test", u["name"].as_str().unwrap());
                        if w.accounts.iter().any(|a| a.email == email) {
                            r["notCreated"][k] = json!({"type": "primaryKeyViolation"});
                            continue;
                        }
                        w.next += 1;
                        let id = format!("n{}", w.next);
                        let mut a = acct(&id, &email, u["description"].as_str(), "User");
                        a.password = u["credentials"]["0"]["secret"].as_str().unwrap_or("").to_string();
                        if u["@type"] == "Group" {
                            a.kind = "Group";
                        }
                        w.accounts.push(a);
                        r["created"][k] = json!({"id": id});
                    }
                }
                if let Some(update) = args.get("update").and_then(Value::as_object) {
                    for (id, patch) in update {
                        let Some(a) = w.accounts.iter_mut().find(|a| &a.id == id) else {
                            r["notUpdated"][id] = json!({"type": "notFound"});
                            continue;
                        };
                        for (k, v) in patch.as_object().unwrap() {
                            match k.as_str() {
                                "credentials/0/secret" => a.password = v.as_str().unwrap().to_string(),
                                "credentials/0/allowedIps" => a.ips = v.as_object().unwrap().keys().cloned().collect(),
                                "description" => a.description = v.as_str().map(str::to_string),
                                "quotas/maxDiskQuota" => a.quota = v.as_u64(),
                                "aliases" => a.aliases = v.as_object().unwrap().values().map(|x| x["name"].as_str().unwrap().to_string()).collect(),
                                k if k.starts_with("memberGroupIds/") => {
                                    let g = k.trim_start_matches("memberGroupIds/").to_string();
                                    a.groups.retain(|x| x != &g);
                                    if v.as_bool() == Some(true) {
                                        a.groups.push(g);
                                    }
                                }
                                other => panic!("mock cannot patch {other}"),
                            }
                        }
                        r["updated"][id] = Value::Null;
                    }
                }
                if let Some(destroy) = args.get("destroy").and_then(Value::as_array) {
                    for id in destroy.iter().map(|v| v.as_str().unwrap()) {
                        w.accounts.retain(|a| a.id != id);
                        r["destroyed"] = json!([id]);
                    }
                }
                r
            }
            ("x:Domain/query", None) => json!({"ids": if args["filter"]["name"] == "fllare.test" { json!(["b"]) } else { json!(["o"]) }}),
            ("x:Domain/get", None) => json!({"list": [{"id": "b", "name": "fllare.test", "dnsZoneFile": "fllare.test. IN MX 10 mail.runcompact.com.\n"}]}),
            ("x:MailingList/query", None) => json!({"ids": w.lists.iter().map(|l| l.id.clone()).collect::<Vec<_>>()}),
            ("x:MailingList/get", None) => json!({"list": w.lists.iter().map(list_json).collect::<Vec<_>>()}),
            ("x:MailingList/set", None) => {
                let mut r = json!({});
                if let Some(create) = args.get("create").and_then(Value::as_object) {
                    for (k, l) in create {
                        w.next += 1;
                        let id = format!("l{}", w.next);
                        w.lists.push(List {
                            id: id.clone(),
                            email: format!("{}@fllare.test", l["name"].as_str().unwrap()),
                            description: l["description"].as_str().map(str::to_string),
                            recipients: l["recipients"].as_object().unwrap().keys().cloned().collect(),
                        });
                        r["created"][k] = json!({"id": id});
                    }
                }
                if let Some(update) = args.get("update").and_then(Value::as_object) {
                    for (id, patch) in update {
                        let l = w.lists.iter_mut().find(|l| &l.id == id).unwrap();
                        if let Some(d) = patch.get("description") {
                            l.description = d.as_str().map(str::to_string);
                        }
                        if let Some(rc) = patch.get("recipients") {
                            l.recipients = rc.as_object().unwrap().keys().cloned().collect();
                        }
                        r["updated"][id] = Value::Null;
                    }
                }
                if let Some(destroy) = args.get("destroy").and_then(Value::as_array) {
                    let id = destroy[0].as_str().unwrap();
                    w.lists.retain(|l| l.id != id);
                    r["destroyed"] = json!([id]);
                }
                r
            }
            ("x:AppPassword/query", Some(u)) => {
                let a = w.accounts.iter().find(|a| a.email == u).unwrap();
                json!({"ids": a.apps.iter().map(|x| x.id.clone()).collect::<Vec<_>>()})
            }
            ("x:AppPassword/get", Some(u)) => {
                let a = w.accounts.iter().find(|a| a.email == u).unwrap();
                json!({"list": a.apps.iter().map(|x| json!({"id": x.id, "description": x.desc, "createdAt": "2026-11-30T00:00:00Z", "expiresAt": null})).collect::<Vec<_>>()})
            }
            ("x:AppPassword/set", Some(u)) => {
                w.next += 1;
                let n = w.next;
                let a = w.accounts.iter_mut().find(|a| a.email == u).unwrap();
                let mut r = json!({});
                if let Some(create) = args.get("create").and_then(Value::as_object) {
                    for (k, c) in create {
                        let app = App { id: format!("p{n}"), desc: c["description"].as_str().unwrap().into(), secret: format!("app_secret{n}"), ips: vec![] };
                        r["created"][k] = json!({"id": app.id, "secret": app.secret});
                        a.apps.push(app);
                    }
                }
                if let Some(update) = args.get("update").and_then(Value::as_object) {
                    for (id, patch) in update {
                        if let Some(x) = a.apps.iter_mut().find(|x| &x.id == id) {
                            x.ips = patch["allowedIps"].as_object().unwrap().keys().cloned().collect();
                        }
                    }
                }
                if let Some(destroy) = args.get("destroy").and_then(Value::as_array) {
                    let id = destroy[0].as_str().unwrap();
                    let before = a.apps.len();
                    a.apps.retain(|x| x.id != id);
                    r["destroyed"] = if a.apps.len() < before { json!([id]) } else { json!([]) };
                }
                r
            }
            ("Mailbox/get", Some(_)) => json!({"list": [{"id": "i", "role": "inbox"}, {"id": "s", "role": "sent"}, {"id": "dr", "role": "drafts"}]}),
            ("Email/query", Some(_)) => {
                let n = if args["filter"].get("inMailbox").is_some() { 1 } else { 2 };
                json!({"ids": [], "total": n})
            }
            (other, u) => panic!("mock does not support {other} as {u:?}"),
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
                    let g = w.lock().unwrap();
                    match who(&g, &h) {
                        Ok(email) => {
                            let id = g.accounts.iter().find(|a| a.email == email).map(|a| a.id.clone()).unwrap_or_default();
                            Json(json!({"username": email, "primaryAccounts": {"urn:ietf:params:jmap:mail": id}})).into_response()
                        }
                        Err(s) => s.into_response(),
                    }
                }
            }),
        )
        .route(
            "/jmap/",
            post(move |h: HeaderMap, Json(body): Json<Value>| {
                let w = w2.clone();
                async move {
                    if h.get("authorization").and_then(|v| v.to_str().ok()) == Some(&basic("admin", "pw")) {
                        return Json(jmap(&w, None, &body)).into_response();
                    }
                    let user = { who(&w.lock().unwrap(), &h) };
                    match user {
                        Ok(u) if decode(&h).is_some_and(|(n, _)| n.contains('%')) => Json(jmap(&w, Some(&u), &body)).into_response(),
                        Ok(_) => Json(json!({"methodResponses": []})).into_response(),
                        Err(s) => s.into_response(),
                    }
                }
            }),
        );
    (serve(app).await, world)
}

struct T {
    gw: String,
    world: Shared,
    http: reqwest::Client,
    state: AppState,
}

async fn setup() -> T {
    setup_with(None).await
}

async fn setup_with(dns: Option<Arc<dyn fllare_gateway::deliverability::DnsSource>>) -> T {
    let (upstream, world) = mock_stalwart().await;
    let config = Config {
        stalwart_url: upstream,
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: None,
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: fllare_gateway::config::parse_admins("amara@fllare.test"),
        audit_log: std::env::temp_dir().join(format!("fllare-console-audit-{}.log", fllare_gateway::session::new_id())),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: vec!["127.0.0.1".into()],
        production: false,
        backup_marker: None,
    };
    let mut state = AppState::new(config).unwrap();
    if let Some(d) = dns {
        state.dns = d;
    }
    T { gw: serve(build_router(state.clone())).await, world, http: reqwest::Client::new(), state }
}

fn code_of(v: &Value) -> &str {
    v["error"]["code"].as_str().unwrap_or("")
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64
}

/// The 6-digit code for a base32 secret at `now + offset` steps.
fn totp(secret_b32: &str, offset: i64) -> String {
    let bytes = b32decode(secret_b32);
    format!("{:06}", crypto::totp_at(&bytes, crypto::step_of(now()) + offset))
}

fn b32decode(s: &str) -> Vec<u8> {
    let alpha = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let (mut buf, mut bits, mut out) = (0u32, 0u32, Vec::new());
    for c in s.bytes() {
        buf = (buf << 5) | alpha.iter().position(|&x| x == c).unwrap() as u32;
        bits += 5;
        if bits >= 8 {
            out.push((buf >> (bits - 8)) as u8);
            bits -= 8;
        }
    }
    out
}

impl T {
    async fn login_raw(&self, email: &str, pw: &str) -> (u16, Value, Option<String>) {
        let r = self.http.post(format!("{}/api/v1/auth/login", self.gw)).json(&json!({"email": email, "password": pw})).send().await.unwrap();
        let cookie = r.headers().get("set-cookie").map(|c| c.to_str().unwrap().split(';').next().unwrap().to_string());
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null), cookie)
    }

    async fn cookie(&self, email: &str) -> String {
        let (s, v, c) = self.login_raw(email, PW).await;
        assert_eq!(s, 200, "{v}");
        c.expect("cookie")
    }

    async fn verify(&self, challenge: &str, code: &str) -> (u16, Value, Option<String>) {
        let r = self.http.post(format!("{}/api/v1/auth/login/verify", self.gw)).json(&json!({"challenge": challenge, "code": code})).send().await.unwrap();
        let cookie = r.headers().get("set-cookie").map(|c| c.to_str().unwrap().split(';').next().unwrap().to_string());
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null), cookie)
    }

    async fn call(&self, method: reqwest::Method, path: &str, cookie: &str, body: Option<Value>) -> (u16, Value) {
        let mut b = self.http.request(method.clone(), format!("{}{path}", self.gw)).header("cookie", cookie);
        if method != reqwest::Method::GET {
            b = b.header("x-fllare-request", "1");
        }
        if let Some(body) = body {
            b = b.json(&body);
        }
        let r = b.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }

    async fn get(&self, path: &str, cookie: &str) -> (u16, Value) {
        self.call(reqwest::Method::GET, path, cookie, None).await
    }
    async fn post(&self, path: &str, cookie: &str, body: Value) -> (u16, Value) {
        self.call(reqwest::Method::POST, path, cookie, Some(body)).await
    }
    async fn put(&self, path: &str, cookie: &str, body: Value) -> (u16, Value) {
        self.call(reqwest::Method::PUT, path, cookie, Some(body)).await
    }

    async fn audit_actions(&self, admin: &str) -> Vec<(String, String)> {
        let (_, v) = self.get("/api/v1/admin/audit?limit=200", admin).await;
        v["events"].as_array().unwrap().iter().map(|e| (e["action"].as_str().unwrap().to_string(), e["result"].as_str().unwrap().to_string())).collect()
    }

    fn acct(&self, email: &str) -> Acct {
        self.world.lock().unwrap().accounts.iter().find(|a| a.email == email).unwrap().clone()
    }

    async fn proxy_status(&self, user: &str, pw: &str) -> u16 {
        self.http
            .post(format!("{}/jmap/", self.gw))
            .header("authorization", basic(user, pw))
            .json(&json!({"using": [], "methodCalls": []}))
            .send()
            .await
            .unwrap()
            .status()
            .as_u16()
    }
}

/// Turn two-step sign-in on for `email`; returns (secret, recovery codes).
async fn enrol(t: &T, cookie: &str) -> (String, Vec<String>) {
    let (s, v) = t.post("/api/v1/account/2fa/setup", cookie, json!({})).await;
    assert_eq!(s, 200, "{v}");
    let secret = v["secret"].as_str().unwrap().to_string();
    assert!(v["otpauth"].as_str().unwrap().starts_with("otpauth://totp/Compact:"));
    let (s, v) = t.post("/api/v1/account/2fa/enable", cookie, json!({"code": "000000"})).await;
    // A random secret could match 000000 one time in a million; the real code always works.
    if s != 200 {
        assert_eq!((s, code_of(&v)), (401, "invalid_code"));
        let (s, v) = t.post("/api/v1/account/2fa/enable", cookie, json!({"code": totp(&secret, 0)})).await;
        assert_eq!(s, 200, "{v}");
        return (secret, v["recoveryCodes"].as_array().unwrap().iter().map(|c| c.as_str().unwrap().to_string()).collect());
    }
    (secret, v["recoveryCodes"].as_array().unwrap().iter().map(|c| c.as_str().unwrap().to_string()).collect())
}

#[tokio::test]
async fn two_factor_enrol_login_replay_recovery_and_disable() {
    let t = setup().await;
    let kwame = t.cookie("kwame@fllare.test").await;
    let (s, v) = t.get("/api/v1/account/security", &kwame).await;
    assert_eq!((s, v["twoFactor"]["enabled"].as_bool()), (200, Some(false)));

    let (secret, codes) = enrol(&t, &kwame).await;
    assert_eq!(codes.len(), 10);
    let (_, v) = t.get("/api/v1/account/security", &kwame).await;
    assert_eq!(v["twoFactor"]["enabled"], true);
    assert_eq!(v["twoFactor"]["recoveryCodesLeft"], 10);
    assert_eq!(t.acct("kwame@fllare.test").ips, vec!["127.0.0.1"], "password restricted to the gateway");
    let (s, v) = t.post("/api/v1/account/2fa/setup", &kwame, json!({})).await;
    assert_eq!((s, code_of(&v)), (409, "already_enabled"));

    // The password alone no longer creates a session.
    let (s, v, cookie) = t.login_raw("kwame@fllare.test", PW).await;
    assert_eq!((s, v["twoFactor"].as_str()), (200, Some("verify")));
    assert!(cookie.is_none());
    let ch = v["challenge"].as_str().unwrap().to_string();
    let (s, v, _) = t.verify(&ch, "123456x").await;
    assert_eq!((s, code_of(&v), v["error"]["attemptsLeft"].as_u64()), (401, "invalid_code", Some(4)));
    let code = totp(&secret, 1);
    let (s, v, cookie) = t.verify(&ch, &code).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["session"]["username"], "kwame@fllare.test");
    let second = cookie.expect("session cookie after the second step");
    assert_eq!(t.get("/api/v1/account/security", &second).await.0, 200);
    let (_, _, again) = t.verify(&ch, &code).await;
    assert!(again.is_none(), "a challenge is single use");

    // Replay: the same code in a new sign-in is refused.
    let (_, v, _) = t.login_raw("kwame@fllare.test", PW).await;
    let ch = v["challenge"].as_str().unwrap().to_string();
    let (s, v, _) = t.verify(&ch, &code).await;
    assert_eq!((s, code_of(&v)), (401, "code_used"));

    // A recovery code works once.
    let (s, v, c) = t.verify(&ch, &codes[0].to_uppercase()).await;
    assert_eq!((s, v["factor"].as_str(), v["recoveryCodesLeft"].as_u64()), (200, Some("recovery"), Some(9)), "{v}");
    assert!(c.is_some());
    let (_, v, _) = t.login_raw("kwame@fllare.test", PW).await;
    let (s, _, _) = t.verify(v["challenge"].as_str().unwrap(), &codes[0]).await;
    assert_eq!(s, 401, "recovery codes are single use");

    // The proxy refuses the bare password, but app passwords work.
    assert_eq!(t.proxy_status("kwame@fllare.test", PW).await, 401);
    let (s, v) = t.post("/api/v1/account/app-passwords", &kwame, json!({"name": "Thunderbird", "password": "wrong"})).await;
    assert_eq!((s, code_of(&v)), (403, "wrong_password"));
    let (s, v) = t.post("/api/v1/account/app-passwords", &kwame, json!({"name": "Thunderbird", "password": PW})).await;
    assert_eq!(s, 201, "{v}");
    let app = v["secret"].as_str().unwrap().to_string();
    assert_eq!(t.proxy_status("kwame@fllare.test", &app).await, 200);
    let (_, list) = t.get("/api/v1/account/app-passwords", &kwame).await;
    assert_eq!(list[0]["name"], "Thunderbird");
    assert!(list[0].get("secret").is_none());

    // New recovery codes need a current code.
    let (s, _) = t.post("/api/v1/account/2fa/recovery-codes", &kwame, json!({"code": codes[1]})).await;
    assert_eq!(s, 401, "a recovery code cannot mint new recovery codes");

    // Turning it off needs the password and a second factor.
    let (s, v) = t.post("/api/v1/account/2fa/disable", &kwame, json!({"password": "nope", "code": codes[1]})).await;
    assert_eq!((s, code_of(&v)), (403, "wrong_password"));
    let (s, v) = t.post("/api/v1/account/2fa/disable", &kwame, json!({"password": PW, "code": "999999x"})).await;
    assert_eq!((s, code_of(&v)), (401, "invalid_code"));
    let (s, v) = t.post("/api/v1/account/2fa/disable", &kwame, json!({"password": PW, "code": codes[1]})).await;
    assert_eq!(s, 204, "{v}");
    assert!(t.acct("kwame@fllare.test").ips.is_empty(), "restriction lifted");
    let (s, _, c) = t.login_raw("kwame@fllare.test", PW).await;
    assert!(s == 200 && c.is_some(), "plain sign-in again");
    assert_eq!(t.proxy_status("kwame@fllare.test", PW).await, 200);

    let amara = t.cookie("amara@fllare.test").await;
    let acts = t.audit_actions(&amara).await;
    for want in ["account.2fa_enable", "account.2fa_disable", "account.recovery_code_used", "account.app_password_create"] {
        assert!(acts.iter().any(|(a, r)| a == want && r == "ok"), "missing {want}: {acts:?}");
    }
    let (_, signins) = t.get("/api/v1/account/signins", &kwame).await;
    let results: Vec<&str> = signins.as_array().unwrap().iter().map(|s| s["result"].as_str().unwrap()).collect();
    assert!(results.contains(&"invalid_code") && results.contains(&"password_ok") && results.contains(&"ok"), "{results:?}");
}

#[tokio::test]
async fn challenge_dies_after_five_wrong_codes() {
    let t = setup().await;
    let kwame = t.cookie("kwame@fllare.test").await;
    let (secret, _) = enrol(&t, &kwame).await;
    let (_, v, _) = t.login_raw("kwame@fllare.test", PW).await;
    let ch = v["challenge"].as_str().unwrap().to_string();
    for left in (0..5).rev() {
        let (_, v, _) = t.verify(&ch, "abcdef").await;
        assert_eq!(v["error"]["attemptsLeft"].as_u64(), Some(left));
    }
    let (s, v, _) = t.verify(&ch, &totp(&secret, 1)).await;
    assert_eq!((s, code_of(&v)), (401, "challenge_expired"));
}

#[tokio::test]
async fn policy_requires_setup_at_sign_in_and_blocks_disable() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let kwame = t.cookie("kwame@fllare.test").await;
    let (s, v) = t.put("/api/v1/admin/security", &kwame, json!({"twoFactor": "everyone"})).await;
    assert_eq!((s, code_of(&v)), (403, "not_admin"));
    let (s, v) = t.put("/api/v1/admin/security", &amara, json!({"twoFactor": "sometimes"})).await;
    assert_eq!((s, code_of(&v)), (422, "invalid_policy"));
    let (s, v) = t.put("/api/v1/admin/security", &amara, json!({"minPasswordLength": 5})).await;
    assert_eq!((s, code_of(&v)), (422, "invalid_length"));
    let (s, v) = t.put("/api/v1/admin/security", &amara, json!({"twoFactor": "everyone", "minPasswordLength": 12})).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!((v["twoFactor"].as_str(), v["minPasswordLength"].as_u64()), (Some("everyone"), Some(12)));
    assert_eq!(v["withoutTwoFactor"].as_array().unwrap().len(), 2);

    let (s, v, cookie) = t.login_raw("kwame@fllare.test", PW).await;
    assert_eq!((s, v["twoFactor"].as_str()), (200, Some("setup")));
    assert!(cookie.is_none());
    let secret = v["secret"].as_str().unwrap().to_string();
    let (s, v, c) = t.verify(v["challenge"].as_str().unwrap(), &totp(&secret, 0)).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["recoveryCodes"].as_array().unwrap().len(), 10);
    let k2 = c.unwrap();
    let (_, v) = t.get("/api/v1/account/security", &k2).await;
    assert_eq!((v["twoFactor"]["enabled"].as_bool(), v["twoFactor"]["required"].as_bool()), (Some(true), Some(true)));
    let (s, v) = t.post("/api/v1/account/2fa/disable", &k2, json!({"password": PW, "code": totp(&secret, 1)})).await;
    assert_eq!((s, code_of(&v)), (403, "required_by_policy"));

    // Admins-only: kwame (a member) is no longer required, amara is.
    t.put("/api/v1/admin/security", &amara, json!({"twoFactor": "admins"})).await;
    let (_, v) = t.get("/api/v1/account/security", &k2).await;
    assert_eq!(v["twoFactor"]["required"], false);
    let (_, v, _) = t.login_raw("amara@fllare.test", PW).await;
    assert_eq!(v["twoFactor"], "setup");
    // The old session cookie of kwame stays valid (the rule applies at sign-in).
    assert_eq!(t.get("/api/v1/account/security", &kwame).await.0, 200);
    let acts = t.audit_actions(&amara).await;
    assert!(acts.contains(&("security.two_factor_policy".into(), "ok".into())));
    assert!(acts.contains(&("security.two_factor_policy".into(), "invalid_policy".into())));
    assert!(acts.contains(&("security.password_policy".into(), "ok".into())));
}

#[tokio::test]
async fn change_password_checks_current_and_policy() {
    let t = setup().await;
    let k1 = t.cookie("kwame@fllare.test").await;
    let k2 = t.cookie("kwame@fllare.test").await;
    let p = "/api/v1/account/password";
    let (s, v) = t.post(p, &k1, json!({"current": "wrong", "next": "a-new-password-1"})).await;
    assert_eq!((s, code_of(&v)), (403, "wrong_password"));
    let (s, v) = t.post(p, &k1, json!({"current": PW, "next": "short"})).await;
    assert_eq!((s, code_of(&v)), (422, "password_too_short"));
    let (s, v) = t.post(p, &k1, json!({"current": PW, "next": PW})).await;
    assert_eq!((s, code_of(&v)), (422, "password_unchanged"));
    let (s, v) = t.post(p, &k1, json!({"current": PW, "next": "a-new-password-1"})).await;
    assert_eq!(s, 204, "{v}");
    assert_eq!(t.acct("kwame@fllare.test").password, "a-new-password-1");
    assert_eq!(t.get("/api/v1/auth/session", &k1).await.0, 200, "this session continues with the new password");
    assert_eq!(t.get("/api/v1/auth/session", &k2).await.0, 401, "other sessions are signed out");
    assert_eq!(t.login_raw("kwame@fllare.test", PW).await.0, 401);
    assert_eq!(t.login_raw("kwame@fllare.test", "a-new-password-1").await.0, 200);
    let (s, _) = t.post(p, &k1, json!({"current": "a-new-password-1", "next": PW})).await;
    assert_eq!(s, 204, "and back");
    let amara = t.cookie("amara@fllare.test").await;
    let acts = t.audit_actions(&amara).await;
    assert_eq!(acts.iter().filter(|(a, r)| a == "account.password_change" && r == "ok").count(), 2);
    assert!(acts.contains(&("account.password_change".into(), "wrong_password".into())));
}

#[tokio::test]
async fn suspend_blocks_every_way_in_and_unsuspend_restores() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let kwame = t.cookie("kwame@fllare.test").await;
    let (s, v) = t.post("/api/v1/account/app-passwords", &kwame, json!({"name": "Phone", "password": PW})).await;
    assert_eq!(s, 201);
    let app = v["secret"].as_str().unwrap().to_string();

    let (s, v) = t.post("/api/v1/admin/users/c/suspend", &amara, json!({})).await;
    assert_eq!((s, code_of(&v)), (400, "cannot_suspend_self"));
    let (s, v) = t.post("/api/v1/admin/users/d/suspend", &kwame, json!({})).await;
    assert_eq!((s, code_of(&v)), (403, "not_admin"));
    let (s, v) = t.post("/api/v1/admin/users/d/suspend", &amara, json!({})).await;
    assert_eq!((s, v["signedOut"].as_u64()), (200, Some(1)), "{v}");

    assert_eq!(t.get("/api/v1/auth/session", &kwame).await.0, 401, "session ended");
    let (s, v, _) = t.login_raw("kwame@fllare.test", PW).await;
    assert_eq!((s, code_of(&v)), (403, "account_suspended"));
    let k = t.acct("kwame@fllare.test");
    assert_eq!(k.ips, vec!["192.0.2.1"], "Stalwart password locked");
    assert!(k.apps.iter().all(|a| a.ips == vec!["192.0.2.1"]), "app passwords locked");
    assert_eq!(t.proxy_status("kwame@fllare.test", &app).await, 403);
    let (_, users) = t.get("/api/v1/admin/users", &amara).await;
    assert_eq!(users.as_array().unwrap().iter().find(|u| u["id"] == "d").unwrap()["status"], "suspended");

    let (s, _) = t.post("/api/v1/admin/users/d/unsuspend", &amara, json!({})).await;
    assert_eq!(s, 200);
    let k = t.acct("kwame@fllare.test");
    assert!(k.ips.is_empty() && k.apps.iter().all(|a| a.ips.is_empty()));
    assert_eq!(t.login_raw("kwame@fllare.test", PW).await.0, 200);
    assert_eq!(t.proxy_status("kwame@fllare.test", &app).await, 200);

    let (_, s) = t.get("/api/v1/admin/signins?email=kwame@fllare.test", &amara).await;
    assert!(s.as_array().unwrap().iter().any(|x| x["result"] == "suspended"));
    let acts = t.audit_actions(&amara).await;
    for want in [("user.suspend", "ok"), ("user.unsuspend", "ok"), ("user.suspend", "cannot_suspend_self")] {
        assert!(acts.contains(&(want.0.into(), want.1.into())), "{want:?} in {acts:?}");
    }
}

#[tokio::test]
async fn groups_are_mailing_lists_scoped_and_audited() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let kwame = t.cookie("kwame@fllare.test").await;
    assert_eq!(t.get("/api/v1/admin/groups", &kwame).await.0, 403);
    let body = json!({"localPart": "team", "name": "Team", "members": ["Kwame@fllare.test", "amara@fllare.test"]});
    let (s, g) = t.post("/api/v1/admin/groups", &amara, body.clone()).await;
    assert_eq!(s, 201, "{g}");
    assert_eq!(g["email"], "team@fllare.test");
    assert_eq!(g["members"], json!(["amara@fllare.test", "kwame@fllare.test"]));
    let (s, v) = t.post("/api/v1/admin/groups", &amara, body).await;
    assert_eq!((s, code_of(&v)), (409, "already_exists"));
    let (s, v) = t.post("/api/v1/admin/groups", &amara, json!({"localPart": "kwame", "members": []})).await;
    assert_eq!((s, code_of(&v)), (409, "already_exists"), "a person's address");
    let (s, v) = t.post("/api/v1/admin/groups", &amara, json!({"localPart": "x", "members": ["not-an-email"]})).await;
    assert_eq!((s, code_of(&v)), (422, "invalid_member"));
    let id = g["id"].as_str().unwrap();
    let (s, g) = t.put(&format!("/api/v1/admin/groups/{id}"), &amara, json!({"name": "Everyone", "members": ["kwame@fllare.test"]})).await;
    assert_eq!((s, g["name"].as_str(), g["members"].as_array().unwrap().len()), (200, Some("Everyone"), 1));
    let (_, list) = t.get("/api/v1/admin/groups", &amara).await;
    assert_eq!(list.as_array().unwrap().len(), 1);
    let (_, d) = t.get("/api/v1/admin/users/d", &amara).await;
    assert_eq!(d["groups"][0]["email"], "team@fllare.test", "user detail lists the group");
    let del = |c: &str| t.http.delete(format!("{}/api/v1/admin/groups/{id}", t.gw)).header("cookie", &amara).header("x-fllare-request", "1").header("x-fllare-confirm", c.to_string()).send();
    assert_eq!(del("wrong@fllare.test").await.unwrap().status(), 400);
    assert_eq!(del("team@fllare.test").await.unwrap().status(), 204);
    assert!(t.world.lock().unwrap().lists.is_empty());
    let acts = t.audit_actions(&amara).await;
    for want in ["group.create", "group.update", "group.delete"] {
        assert!(acts.contains(&(want.into(), "ok".into())), "{want}");
    }
}

#[tokio::test]
async fn aliases_quota_and_detail() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let (s, v) = t.put("/api/v1/admin/users/d/aliases", &amara, json!({"aliases": ["k.mensah", "sales@fllare.test"]})).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["aliases"], json!(["k.mensah@fllare.test", "sales@fllare.test"]));
    let (s, v) = t.put("/api/v1/admin/users/c/aliases", &amara, json!({"aliases": ["sales"]})).await;
    assert_eq!((s, code_of(&v)), (409, "already_exists"), "kwame owns that alias");
    let (s, v) = t.put("/api/v1/admin/users/c/aliases", &amara, json!({"aliases": ["kwame"]})).await;
    assert_eq!((s, code_of(&v)), (409, "already_exists"), "a person's address");
    let (s, v) = t.put("/api/v1/admin/users/c/aliases", &amara, json!({"aliases": ["x@other.test"]})).await;
    assert_eq!((s, code_of(&v)), (422, "wrong_domain"));
    assert_eq!(t.put("/api/v1/admin/users/o/aliases", &amara, json!({"aliases": []})).await.0, 404, "other domain");

    let patch = |b: Value| t.call(reqwest::Method::PATCH, "/api/v1/admin/users/d", &amara, Some(b));
    let (s, v) = patch(json!({"quotaBytes": 5_000_000_000u64, "name": "Kwame M."})).await;
    assert_eq!((s, v["quotaBytes"].as_u64(), v["name"].as_str()), (200, Some(5_000_000_000), Some("Kwame M.")), "{v}");
    let (s, v) = patch(json!({"quotaBytes": 10})).await;
    assert_eq!((s, code_of(&v)), (422, "invalid_quota"));
    let (s, v) = patch(json!({"quotaBytes": null})).await;
    assert_eq!(s, 200);
    assert!(v.get("quotaBytes").is_none(), "limit removed");

    let (s, d) = t.get("/api/v1/admin/users/d", &amara).await;
    assert_eq!(s, 200);
    assert_eq!(d["email"], "kwame@fllare.test");
    assert!(d["sessions"].is_array() && d["signins"].is_array() && d["sharedInboxes"].is_array());
    assert_eq!(d["isYou"], false);
    let acts = t.audit_actions(&amara).await;
    assert!(acts.contains(&("user.aliases".into(), "ok".into())) && acts.contains(&("user.update".into(), "ok".into())));
}

#[tokio::test]
async fn sessions_can_be_listed_and_revoked() {
    let t = setup().await;
    let k1 = t.cookie("kwame@fllare.test").await;
    let k2 = t.cookie("kwame@fllare.test").await;
    let k3 = t.cookie("kwame@fllare.test").await;
    let (_, list) = t.get("/api/v1/account/sessions", &k1).await;
    let list = list.as_array().unwrap().clone();
    assert_eq!(list.len(), 3);
    assert_eq!(list.iter().filter(|s| s["current"] == true).count(), 1);
    assert!(list.iter().all(|s| s["ip"] == "127.0.0.1"), "{list:?}");
    let other = list.iter().find(|s| s["current"] == false).unwrap()["id"].as_str().unwrap().to_string();
    assert_eq!(t.call(reqwest::Method::DELETE, &format!("/api/v1/account/sessions/{other}"), &k1, None).await.0, 204);
    assert_eq!(t.get("/api/v1/account/sessions", &k1).await.1.as_array().unwrap().len(), 2);
    let (s, v) = t.post("/api/v1/account/sessions/revoke-others", &k1, json!({})).await;
    assert_eq!((s, v["count"].as_u64()), (200, Some(1)));
    assert_eq!(t.get("/api/v1/account/sessions", &k2).await.0 + t.get("/api/v1/account/sessions", &k3).await.0, 401 * 2);

    let amara = t.cookie("amara@fllare.test").await;
    assert_eq!(t.get("/api/v1/admin/sessions", &k1).await.0, 403);
    let (_, all) = t.get("/api/v1/admin/sessions", &amara).await;
    let kw = all.as_array().unwrap().iter().find(|s| s["email"] == "kwame@fllare.test").unwrap()["id"].as_str().unwrap().to_string();
    assert_eq!(t.call(reqwest::Method::DELETE, &format!("/api/v1/admin/sessions/{kw}"), &amara, None).await.0, 204);
    assert_eq!(t.get("/api/v1/account/sessions", &k1).await.0, 401);
    assert!(t.audit_actions(&amara).await.contains(&("session.revoke".into(), "ok".into())));
}

#[tokio::test]
async fn audit_log_filters_and_pages() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    for l in ["a1", "a2", "a3"] {
        t.post("/api/v1/admin/users", &amara, json!({"localPart": l, "name": l})).await;
    }
    t.post("/api/v1/admin/users/d/sign-out", &amara, json!({})).await;
    let (s, v) = t.get("/api/v1/admin/audit?action=user.create&limit=2", &amara).await;
    assert_eq!(s, 200);
    let ev = v["events"].as_array().unwrap();
    assert_eq!(ev.len(), 2);
    assert_eq!(ev[0]["target"], "a3@fllare.test", "newest first");
    assert_eq!(ev[0]["ip"], "127.0.0.1");
    let next = v["nextBefore"].as_i64().unwrap();
    let (_, v2) = t.get(&format!("/api/v1/admin/audit?action=user.create&limit=2&before={next}"), &amara).await;
    assert_eq!(v2["events"][0]["target"], "a1@fllare.test");
    let (_, v3) = t.get("/api/v1/admin/audit?action=user", &amara).await;
    assert_eq!(v3["events"].as_array().unwrap().len(), 4, "prefix match");
    let (_, v4) = t.get(&format!("/api/v1/admin/audit?from={}&actor=kwame", now() - 60), &amara).await;
    assert!(v4["events"].as_array().unwrap().is_empty());
    assert!(v["actions"].as_array().unwrap().iter().any(|a| a == "user.sign_out"));
}

#[tokio::test]
async fn overview_reports_and_import_use_real_sources() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let (s, v) = t.get("/api/v1/admin/overview", &amara).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["users"]["total"], 2);
    assert_eq!(v["storage"]["usedBytes"], 8_000_000);
    let days = v["mail"]["days"].as_array().unwrap();
    assert_eq!(days.len(), 7);
    assert_eq!((days[6]["received"].as_i64(), days[6]["sent"].as_i64()), (Some(4), Some(2)), "two mailboxes, per-day counts");
    assert_eq!(v["mail"]["totals"]["bounced"], 4);
    assert!(v["dns"]["records"].is_array());

    let (s, v) = t.get("/api/v1/admin/reports?days=30", &amara).await;
    assert_eq!((s, v["mail"]["days"].as_array().unwrap().len()), (200, 30));
    assert_eq!(v["storage"].as_array().unwrap().len(), 2);

    let (s, v) = t.post("/api/v1/admin/users/import", &amara, json!({"users": [
        {"localPart": "grace", "name": "Grace"}, {"localPart": "Bad Name", "name": "x"}, {"localPart": "kwame", "name": "dup"}
    ]})).await;
    assert_eq!(s, 200, "{v}");
    let r = v["results"].as_array().unwrap();
    assert_eq!(r[0]["status"], "created");
    assert_eq!(r[0]["tempPassword"].as_str().unwrap().len(), 20);
    assert_eq!(r[1]["status"], "invalid_local_part");
    assert_eq!(r[2]["status"], "already_exists");
    let (s, v) = t.post("/api/v1/admin/users/import", &amara, json!({"users": []})).await;
    assert_eq!((s, code_of(&v)), (422, "invalid_batch"));
    assert_eq!(t.acct("grace@fllare.test").quota, Some(15 * 1024 * 1024 * 1024), "new people get the default limit");

    // Storage defaults: change it, then give it to everyone without a limit.
    let (s, v) = t.get("/api/v1/admin/storage", &amara).await;
    assert_eq!((s, v["withoutLimit"].as_array().unwrap().len()), (200, 2), "{v}");
    let (s, v) = t.put("/api/v1/admin/storage", &amara, json!({"defaultQuotaBytes": 1})).await;
    assert_eq!((s, code_of(&v)), (422, "invalid_quota"));
    let (s, v) = t.put("/api/v1/admin/storage", &amara, json!({"defaultQuotaBytes": 5u64 << 30, "applyToUnlimited": true})).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!((v["defaultQuotaBytes"].as_u64(), v["withoutLimit"].as_array().unwrap().len()), (Some(5 << 30), 0));
    assert_eq!(t.acct("kwame@fllare.test").quota, Some(5 << 30));
    assert_eq!(t.acct("grace@fllare.test").quota, Some(15 << 30), "existing limits are kept");
}

#[tokio::test]
async fn new_routes_need_a_session_and_csrf() {
    let t = setup().await;
    for p in ["/api/v1/account/security", "/api/v1/account/sessions", "/api/v1/admin/overview", "/api/v1/admin/audit", "/api/v1/admin/groups"] {
        assert_eq!(t.http.get(format!("{}{p}", t.gw)).send().await.unwrap().status(), 401, "{p}");
    }
    let kwame = t.cookie("kwame@fllare.test").await;
    let r = t.http.post(format!("{}/api/v1/account/2fa/setup", t.gw)).header("cookie", &kwame).send().await.unwrap();
    assert_eq!(r.status(), 403, "CSRF header required");
    let amara = t.cookie("amara@fllare.test").await;
    let r = t.http.post(format!("{}/api/v1/admin/users/d/suspend", t.gw)).header("cookie", &amara).send().await.unwrap();
    assert_eq!(r.status(), 403);
    assert_eq!(t.acct("kwame@fllare.test").ips.len(), 0);
}


/* ---------------- launch readiness: error reports, health, 2FA cancel, deliverability ---------------- */

/// Turn two-step sign-in on for `email` straight in the store; returns a code valid now.
fn enrol_operator(state: &AppState, email: &str) -> String {
    let k = crypto::Keys::from_secret("test-secret-key-0123456789").unwrap();
    let secret = crypto::new_secret();
    let now = fllare_gateway::db::now();
    state.db.mfa_clear(email).unwrap();
    state.db.mfa_begin(email, &k.seal(email, &secret), now).unwrap();
    state.db.mfa_accept_step(email, crypto::step_of(now) - 3, true, now).unwrap();
    format!("{:06}", crypto::totp_at(&secret, crypto::step_of(now)))
}

/// The Operator API on its own listener (amara an operator with two-step on): its URL and an operator cookie.
async fn operator(t: &T) -> (String, String) {
    let mut st = t.state.clone();
    let mut s = st.tenancy.settings.clone();
    s.operators = vec!["amara@fllare.test".into()];
    st.tenancy = Arc::new(fllare_gateway::workspaces::Runtime::new(s));
    let url = serve(fllare_gateway::operator_api::router(st.clone())).await;
    let code = enrol_operator(&st, "amara@fllare.test");
    let r = t.http.post(format!("{url}/op/v1/auth/login")).header("x-fllare-op", "1")
        .json(&json!({"email": "amara@fllare.test", "password": "fllare-dev-1", "code": code})).send().await.unwrap();
    assert_eq!(r.status(), 200);
    let c = r.headers().get("set-cookie").unwrap().to_str().unwrap().split(';').next().unwrap().to_string();
    (url, c)
}

async fn op_get(t: &T, url: &str, cookie: &str, path: &str) -> (u16, Value) {
    let r = t.http.get(format!("{url}{path}")).header("cookie", cookie).send().await.unwrap();
    (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
}

async fn report(t: &T, cookie: Option<&str>, body: Value) -> (u16, Value) {
    let mut b = t.http.post(format!("{}/api/v1/client-errors", t.gw)).header("x-fllare-request", "1").json(&body);
    if let Some(c) = cookie {
        b = b.header("cookie", c);
    }
    let r = b.send().await.unwrap();
    (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
}

#[tokio::test]
async fn client_errors_are_stored_deduped_scrubbed_and_admin_only() {
    let t = setup().await;
    let kwame = t.cookie("kwame@fllare.test").await;
    let amara = t.cookie("amara@fllare.test").await;

    // The CSRF header is required, an empty report is refused.
    let r = t.http.post(format!("{}/api/v1/client-errors", t.gw)).json(&json!({"message": "x"})).send().await.unwrap();
    assert_eq!(r.status(), 403);
    assert_eq!(report(&t, None, json!({"message": "  "})).await.0, 400);

    let stack = "TypeError: boom for 3 items\n    at renderList (https://x/assets/index-AAA.js:10:5)\n    at run (https://x/assets/index-AAA.js:2:1)";
    let (s, _) = report(&t, Some(&kwame), json!({"message": "boom for 3 items to kwame@fllare.test", "stack": stack, "route": "/#/mail/inbox?q=secret", "version": "0.0.1+abc", "kind": "error"})).await;
    assert_eq!(s, 204);
    // The same fault from another build and another count: one group.
    let stack2 = "TypeError: boom for 40 items\n    at renderList (https://x/assets/index-BBB.js:99:7)\n    at run (https://x/assets/index-BBB.js:5:5)";
    assert_eq!(report(&t, None, json!({"message": "boom for 40 items to amara@fllare.test", "stack": stack2, "route": "/", "kind": "error"})).await.0, 204);
    // A different fault, and one the screen could not survive.
    assert_eq!(report(&t, None, json!({"message": "other", "kind": "unhandledrejection"})).await.0, 204);
    assert_eq!(report(&t, None, json!({"message": "tree fell", "kind": "boundary"})).await.0, 204);

    // Reports are read in the Operator API only; the customer Admin no longer has System health.
    assert_eq!(t.get("/api/v1/admin/system", &kwame).await.0, 404);
    assert_eq!(t.get("/api/v1/admin/system", &amara).await.0, 404, "not even the server's own admins");
    let (op, oc) = operator(&t).await;
    let (s, v) = op_get(&t, &op, &oc, "/op/v1/system").await;
    assert_eq!(s, 200, "{v}");
    let groups = v["errors"]["groups"].as_array().unwrap();
    assert_eq!(groups.len(), 3, "{groups:?}");
    let g = groups.iter().find(|g| g["message"].as_str().unwrap().starts_with("boom")).unwrap();
    assert_eq!(g["count"], 2);
    assert_eq!(g["source"], "client");
    let text = g.to_string();
    assert!(!text.contains("@fllare.test"), "email addresses are masked: {text}");
    assert!(g["message"].as_str().unwrap().contains("<email>"));
    assert!(!g["route"].as_str().unwrap().contains("secret"), "query strings are dropped: {}", g["route"]);
    assert!(g["user"].as_str().unwrap().is_empty() || g["user"].as_str().unwrap().starts_with("u_"));
    assert!(groups.iter().any(|g| g["message"].as_str().unwrap().starts_with("[screen crashed]")));
    assert!(groups.iter().any(|g| g["message"].as_str().unwrap().starts_with("[unhandled promise]")));
    assert_eq!(v["errors"]["client"]["last24h"], 4, "four reports in three groups");

    // Dismiss one group.
    let fp = g["fingerprint"].as_str().unwrap().to_string();
    let r = t.http.delete(format!("{op}/op/v1/system/errors/{fp}")).header("cookie", &oc).header("x-fllare-op", "1").send().await.unwrap();
    assert_eq!(r.status(), 204);
    let (_, v) = op_get(&t, &op, &oc, "/op/v1/system").await;
    assert_eq!(v["errors"]["groups"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn client_errors_are_rate_limited_per_sender() {
    let t = setup().await;
    let mut last = 0;
    for i in 0..(fllare_gateway::ops::PER_IP_PER_MINUTE + 3) {
        last = report(&t, None, json!({"message": format!("flood {i}")})).await.0;
        if i < fllare_gateway::ops::PER_IP_PER_MINUTE {
            assert_eq!(last, 204, "report {i}");
        }
    }
    assert_eq!(last, 429);
}

#[tokio::test]
async fn system_health_reports_gateway_stalwart_queue_and_backup() {
    let dir = std::env::temp_dir().join(format!("fllare-health-{}", fllare_gateway::session::new_id()));
    std::fs::create_dir_all(&dir).unwrap();
    let marker = dir.join("last_backup.json");
    let t = setup().await;
    let (op, oc) = operator(&t).await;
    let (s, v) = op_get(&t, &op, &oc, "/op/v1/system").await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["gateway"]["version"], fllare_gateway::ops::VERSION);
    assert!(v["gateway"]["uptimeSeconds"].as_i64().unwrap() >= 0);
    assert_eq!(v["engine"]["reachable"], true);
    assert_eq!(v["queue"]["available"], false, "the mock has no queue: reported as unavailable, not as zero");
    assert_eq!(v["backup"]["configured"], false);

    // The marker file: what the backup script writes.
    let st = fllare_gateway::ops::backup_status(Some(&marker), fllare_gateway::db::now());
    assert_eq!(st["found"], false);
    std::fs::write(&marker, r#"{"at":"2026-11-30T02:00:00Z","file":"b.tar.gz","bytes":123,"encrypted":true,"verified":true,"ok":true}"#).unwrap();
    let st = fllare_gateway::ops::backup_status(Some(&marker), fllare_gateway::mailjobs::parse_time("2026-11-30T03:30:00Z").unwrap());
    assert_eq!((st["ok"].clone(), st["ageHours"].clone(), st["encrypted"].clone()), (json!(true), json!(1.5), json!(true)));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test]
async fn gateway_5xx_answers_are_recorded_like_client_errors() {
    // A gateway whose Stalwart is not there: signing in answers 502.
    let config = Config {
        stalwart_url: "http://127.0.0.1:1".into(),
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: None,
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: Vec::new(),
        audit_log: std::env::temp_dir().join(format!("fllare-5xx-audit-{}.log", fllare_gateway::session::new_id())),
        db_path: ":memory:".into(),
        secret_key: None,
        gateway_egress: Vec::new(),
        production: false,
        backup_marker: None,
    };
    let state = AppState::new(config).unwrap();
    let gw = serve(build_router(state.clone())).await;
    let http = reqwest::Client::new();
    for _ in 0..2 {
        let r = http.post(format!("{gw}/api/v1/auth/login")).json(&json!({"email": "a@b.test", "password": "pw"})).send().await.unwrap();
        assert!(r.status().is_server_error(), "{}", r.status());
    }
    let groups = state.db.error_groups(10).unwrap();
    assert_eq!(groups.len(), 1, "{groups:?}");
    assert_eq!((groups[0].sample.source.as_str(), groups[0].count), ("server", 2));
    assert!(groups[0].sample.message.contains("/api/v1/auth/login"), "{}", groups[0].sample.message);
}

#[tokio::test]
async fn pending_two_factor_setup_can_be_cancelled() {
    let t = setup().await;
    let kwame = t.cookie("kwame@fllare.test").await;
    // Nothing pending: still fine.
    assert_eq!(t.post("/api/v1/account/2fa/cancel", &kwame, json!({})).await.0, 204);
    let (s, v) = t.post("/api/v1/account/2fa/setup", &kwame, json!({})).await;
    assert_eq!(s, 200, "{v}");
    let secret = v["secret"].as_str().unwrap().to_string();
    assert!(t.state.db.mfa("kwame@fllare.test").unwrap().is_some_and(|m| !m.enabled));
    assert_eq!(t.post("/api/v1/account/2fa/cancel", &kwame, json!({})).await.0, 204);
    assert!(t.state.db.mfa("kwame@fllare.test").unwrap().is_none(), "the pending secret is gone");
    // The old secret can no longer be confirmed.
    let (s, v) = t.post("/api/v1/account/2fa/enable", &kwame, json!({"code": totp(&secret, 0)})).await;
    assert_eq!((s, code_of(&v)), (422, "no_pending_setup"));
    assert!(t.audit_actions(&t.cookie("amara@fllare.test").await).await.iter().any(|(a, r)| a == "account.2fa_setup_cancel" && r == "ok"));
    // A setup that is already on is not cancelled this way.
    enrol(&t, &kwame).await;
    let (s, v) = t.post("/api/v1/account/2fa/cancel", &kwame, json!({})).await;
    assert_eq!((s, code_of(&v)), (409, "already_enabled"));
    assert!(t.state.db.mfa("kwame@fllare.test").unwrap().is_some_and(|m| m.enabled), "still on");
    // CSRF and session are required.
    let r = t.http.post(format!("{}/api/v1/account/2fa/cancel", t.gw)).header("cookie", &kwame).send().await.unwrap();
    assert_eq!(r.status(), 403);
    assert_eq!(t.http.post(format!("{}/api/v1/account/2fa/cancel", t.gw)).header("x-fllare-request", "1").send().await.unwrap().status(), 401);
}

/// DNS that says what the test tells it to.
#[derive(Default)]
struct ScriptedDns {
    txt: Mutex<std::collections::HashMap<String, Vec<String>>>,
    mx: Mutex<Vec<String>>,
}

impl ScriptedDns {
    fn set_txt(&self, name: &str, v: &[&str]) {
        self.txt.lock().unwrap().insert(name.to_string(), v.iter().map(|s| s.to_string()).collect());
    }
    fn drop_txt(&self, name: &str) {
        self.txt.lock().unwrap().remove(name);
    }
}

impl fllare_gateway::deliverability::DnsSource for ScriptedDns {
    fn txt<'a>(&'a self, name: &'a str) -> fllare_gateway::deliverability::BoxFut<'a, fllare_gateway::deliverability::Answer<Vec<String>>> {
        use fllare_gateway::deliverability::Answer;
        Box::pin(async move { self.txt.lock().unwrap().get(name).cloned().map_or(Answer::Empty, Answer::Found) })
    }
    fn mx<'a>(&'a self, _: &'a str) -> fllare_gateway::deliverability::BoxFut<'a, fllare_gateway::deliverability::Answer<Vec<String>>> {
        use fllare_gateway::deliverability::Answer;
        Box::pin(async move {
            let m = self.mx.lock().unwrap().clone();
            if m.is_empty() { Answer::Empty } else { Answer::Found(m) }
        })
    }
    fn ips<'a>(&'a self, _: &'a str) -> fllare_gateway::deliverability::BoxFut<'a, fllare_gateway::deliverability::Answer<Vec<std::net::IpAddr>>> {
        Box::pin(async move { fllare_gateway::deliverability::Answer::Empty })
    }
    fn ptr<'a>(&'a self, _: std::net::IpAddr) -> fllare_gateway::deliverability::BoxFut<'a, fllare_gateway::deliverability::Answer<Vec<String>>> {
        Box::pin(async move { fllare_gateway::deliverability::Answer::Empty })
    }
}

#[tokio::test]
async fn deliverability_keeps_history_and_flags_a_regression_on_the_overview() {
    let dns = Arc::new(ScriptedDns::default());
    dns.mx.lock().unwrap().push("mail.runcompact.com".into());
    dns.set_txt("_dmarc.fllare.test", &["v=DMARC1; p=reject"]);
    let t = setup_with(Some(dns.clone())).await;
    let amara = t.cookie("amara@fllare.test").await;
    let kwame = t.cookie("kwame@fllare.test").await;
    assert_eq!(t.post("/api/v1/admin/deliverability/check", &kwame, json!({})).await.0, 403);

    let (s, v) = t.get("/api/v1/admin/deliverability", &amara).await;
    assert_eq!(s, 200, "{v}");
    assert!(v["checkedAt"].is_null(), "nothing has run yet");

    let (s, v) = t.post("/api/v1/admin/deliverability/check", &amara, json!({})).await;
    assert_eq!(s, 200, "{v}");
    let status = |v: &Value, id: &str| v["checks"].as_array().unwrap().iter().find(|c| c["id"] == id).unwrap()["status"].as_str().unwrap().to_string();
    assert_eq!(status(&v, "mx"), "ok");
    assert_eq!(status(&v, "dmarc"), "ok");
    assert_eq!(status(&v, "spf"), "fail", "not published in the scripted DNS");
    assert!(v["checkedAt"].is_string() && v["nextCheckAt"].is_string());
    let (_, o) = t.get("/api/v1/admin/overview", &amara).await;
    assert_eq!(o["deliverability"]["regressions"].as_array().unwrap().len(), 0, "never passing is setup work, not a regression");

    // DMARC disappears: it passed before and does not now.
    dns.drop_txt("_dmarc.fllare.test");
    let (_, v) = t.post("/api/v1/admin/deliverability/check", &amara, json!({})).await;
    assert_eq!(status(&v, "dmarc"), "fail");
    let d = v["checks"].as_array().unwrap().iter().find(|c| c["id"] == "dmarc").unwrap();
    assert_eq!(d["regressed"], true);
    assert_eq!(d["history"].as_array().unwrap().len(), 2);
    assert_eq!(v["changes"][0]["id"], "dmarc");
    assert_eq!((v["changes"][0]["from"].as_str(), v["changes"][0]["to"].as_str()), (Some("ok"), Some("fail")));
    let (_, o) = t.get("/api/v1/admin/overview", &amara).await;
    let reg = o["deliverability"]["regressions"].as_array().unwrap();
    assert_eq!(reg.len(), 1, "{reg:?}");
    assert_eq!(reg[0]["id"], "dmarc");

    // Fixed again: the regression clears and the history keeps both events.
    dns.set_txt("_dmarc.fllare.test", &["v=DMARC1; p=quarantine"]);
    let (_, v) = t.post("/api/v1/admin/deliverability/check", &amara, json!({})).await;
    assert_eq!(status(&v, "dmarc"), "ok");
    assert_eq!(v["changes"].as_array().unwrap().len(), 2);
    let (_, o) = t.get("/api/v1/admin/overview", &amara).await;
    assert_eq!(o["deliverability"]["regressions"].as_array().unwrap().len(), 0);
    assert!(t.audit_actions(&amara).await.iter().any(|(a, _)| a == "domain.dns_check"));
}

#[tokio::test]
async fn dmarc_collection_creates_one_mailbox_and_can_be_turned_off() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let (_, v) = t.get("/api/v1/admin/deliverability", &amara).await;
    assert_eq!((v["dmarc"]["enabled"].clone(), v["dmarc"]["suggestedAddress"].clone()), (json!(false), json!("dmarc@fllare.test")));
    let (s, v) = t.put("/api/v1/admin/dmarc", &amara, json!({})).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!((v["enabled"].clone(), v["address"].clone(), v["reports"].clone()), (json!(true), json!("dmarc@fllare.test"), json!(0)));
    assert_eq!(v["rua"], "mailto:dmarc@fllare.test");
    assert!(t.world.lock().unwrap().accounts.iter().any(|a| a.email == "dmarc@fllare.test"));
    let (s, v) = t.put("/api/v1/admin/dmarc", &amara, json!({})).await;
    assert_eq!((s, code_of(&v)), (409, "already_enabled"));
    // Reports stored for the domain are listed per sending address.
    let rep = fllare_gateway::db::DmarcReport {
        domain: "fllare.test".into(), org: "google.com".into(), report_id: "r1".into(), begin: fllare_gateway::db::now() - 100, end: fllare_gateway::db::now(),
        policy: "none".into(),
        rows: vec![
            fllare_gateway::db::DmarcRow { source_ip: "203.0.113.5".into(), count: 10, disposition: "none".into(), dkim: "pass".into(), spf: "pass".into(), header_from: "fllare.test".into() },
            fllare_gateway::db::DmarcRow { source_ip: "198.51.100.9".into(), count: 4, disposition: "quarantine".into(), dkim: "fail".into(), spf: "fail".into(), header_from: "fllare.test".into() },
        ],
    };
    assert!(t.state.db.add_dmarc_report(&rep, fllare_gateway::db::now()).unwrap());
    assert!(!t.state.db.add_dmarc_report(&rep, fllare_gateway::db::now()).unwrap(), "the same report is stored once");
    let (_, v) = t.get("/api/v1/admin/deliverability", &amara).await;
    let src = v["dmarc"]["sources"].as_array().unwrap();
    assert_eq!(src.len(), 2);
    assert_eq!((src[0]["ip"].as_str(), src[0]["messages"].as_i64(), src[0]["failed"].as_i64()), (Some("203.0.113.5"), Some(10), Some(0)));
    assert_eq!((src[1]["messages"].as_i64(), src[1]["failed"].as_i64(), src[1]["actioned"].as_i64()), (Some(4), Some(4), Some(4)));
    assert_eq!(v["dmarc"]["reports"], 1);
    // Off: the stored reports go with it.
    let (s, _) = t.call(reqwest::Method::DELETE, "/api/v1/admin/dmarc", &amara, None).await;
    assert_eq!(s, 204);
    let (_, v) = t.get("/api/v1/admin/deliverability", &amara).await;
    assert_eq!(v["dmarc"]["enabled"], false);
    assert_eq!(t.state.db.dmarc_report_stats("fllare.test").unwrap().0, 0);
}

#[tokio::test]
async fn people_added_by_an_admin_get_the_welcome_flow_once() {
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    let (s, v) = t.post("/api/v1/admin/users", &amara, json!({"localPart": "newbie", "name": "New Person"})).await;
    assert_eq!(s, 201, "{v}");
    let (s, _) = t.post("/api/v1/admin/users/import", &amara, json!({"users": [{"localPart": "bulk1", "name": "B"}]})).await;
    assert_eq!(s, 200);
    for who in ["newbie", "bulk1"] {
        let prefs = t.state.db.prefs(&format!("{who}@fllare.test")).unwrap();
        assert_eq!(prefs, vec![("onboarding".to_string(), r#"{"state":"pending"}"#.to_string())], "{who}");
    }
    // Existing people, and the DMARC mailbox, are not welcomed.
    assert!(t.state.db.prefs("kwame@fllare.test").unwrap().is_empty());
    let (s, _) = t.put("/api/v1/admin/dmarc", &amara, json!({})).await;
    assert_eq!(s, 200);
    assert!(t.state.db.prefs("dmarc@fllare.test").unwrap().is_empty());
}
