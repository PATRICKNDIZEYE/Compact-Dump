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
            ("x:Domain/get", None) => json!({"list": [{"id": "b", "name": "fllare.test", "dnsZoneFile": "fllare.test. IN MX 10 mail.fllare.com.\n"}]}),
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
}

async fn setup() -> T {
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
    };
    let state = AppState::new(config).unwrap();
    T { gw: serve(build_router(state)).await, world, http: reqwest::Client::new() }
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
    assert!(v["otpauth"].as_str().unwrap().starts_with("otpauth://totp/Fllare:"));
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
