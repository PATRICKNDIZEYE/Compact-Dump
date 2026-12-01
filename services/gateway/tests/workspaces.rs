//! Workspaces, self-serve signup, invitations, the operator page and tenant
//! isolation, against a stateful mock of Stalwart (domains, accounts, lists,
//! groups, outgoing mail) and scripted DNS.

use std::{
    net::{IpAddr, SocketAddr},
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
    authdns::{AuthDns, Delegation, RType, Rr},
    build_router,
    config::Config,
    crypto,
    deliverability::{Answer, BoxFut, DnsSource},
    workspaces::{Runtime, Settings, SignupMode},
    AppState,
};
use serde_json::{json, Value};
use tokio::net::TcpListener;

const PW: &str = "fllare-dev-1";
const OWNER_PW: &str = "Blue-harbour-lantern-42";

/* ---------------- mock Stalwart ---------------- */

#[derive(Clone)]
struct Acct {
    id: String,
    email: String,
    password: String,
    kind: &'static str,
    role: &'static str,
    groups: Vec<String>,
}

#[derive(Default)]
struct World {
    domains: Vec<(String, String)>,
    accounts: Vec<Acct>,
    lists: Vec<(String, String)>, // id, address
    dkim: Vec<(String, String)>,
    /// (sender, created email)
    sent: Vec<(String, Value)>,
    next: u32,
}
type Shared = Arc<Mutex<World>>;

fn basic(user: &str, pw: &str) -> String {
    format!("Basic {}", STANDARD.encode(format!("{user}:{pw}")))
}

fn zone(d: &str) -> String {
    format!(
        "v1-ed25519-20261130._domainkey.{d}. IN TXT \"v=DKIM1; k=ed25519; h=sha256; p=ED{d}\"\n{d}. IN TXT \"v=spf1 mx -all\"\n{d}. IN MX 10 mail.fllare.com.\n"
    )
}

fn acct(id: &str, email: &str, kind: &'static str, role: &'static str) -> Acct {
    Acct { id: id.into(), email: email.into(), password: PW.into(), kind, role, groups: vec![] }
}

fn jmap(w: &mut World, user: Option<&str>, body: &Value) -> Value {
    let mut out = Vec::new();
    for call in body["methodCalls"].as_array().unwrap() {
        let (name, args, tag) = (call[0].as_str().unwrap(), &call[1], call[2].clone());
        let resp = match (name, user) {
            ("x:Domain/query", None) => {
                let want = args["filter"]["name"].as_str();
                json!({"ids": w.domains.iter().filter(|(_, n)| want.is_none_or(|x| x == n)).map(|(i, _)| i.clone()).collect::<Vec<_>>()})
            }
            ("x:Domain/get", None) => {
                let ids: Option<Vec<String>> = args.get("ids").and_then(Value::as_array).map(|v| v.iter().map(|x| x.as_str().unwrap().to_string()).collect());
                json!({"list": w.domains.iter().filter(|(i, _)| ids.as_ref().is_none_or(|l| l.contains(i))).map(|(i, n)| json!({"id": i, "name": n, "dnsZoneFile": zone(n)})).collect::<Vec<_>>()})
            }
            ("x:Domain/set", None) => {
                let mut r = json!({});
                if let Some(c) = args.get("create").and_then(Value::as_object) {
                    for (k, v) in c {
                        w.next += 1;
                        let id = format!("dom{}", w.next);
                        w.domains.push((id.clone(), v["name"].as_str().unwrap().to_string()));
                        w.dkim.push((format!("k{}a", w.next), id.clone()));
                        w.dkim.push((format!("k{}b", w.next), id.clone()));
                        r["created"][k] = json!({"id": id});
                    }
                }
                if let Some(d) = args.get("destroy").and_then(Value::as_array) {
                    for id in d.iter().map(|x| x.as_str().unwrap()) {
                        w.domains.retain(|(i, _)| i != id);
                        w.dkim.retain(|(_, dm)| dm != id);
                        r["destroyed"] = json!([id]);
                    }
                }
                r
            }
            ("x:DkimSignature/query", None) => json!({"ids": w.dkim.iter().map(|(i, _)| i.clone()).collect::<Vec<_>>()}),
            ("x:DkimSignature/get", None) => json!({"list": w.dkim.iter().map(|(i, d)| json!({"id": i, "domainId": d})).collect::<Vec<_>>()}),
            ("x:Account/query", None) => json!({"ids": w.accounts.iter().map(|a| a.id.clone()).collect::<Vec<_>>()}),
            ("x:Account/get", None) => {
                let ids: Option<Vec<String>> = args.get("ids").and_then(Value::as_array).map(|v| v.iter().map(|x| x.as_str().unwrap().to_string()).collect());
                json!({"list": w.accounts.iter().filter(|a| ids.as_ref().is_none_or(|l| l.contains(&a.id))).map(|a| {
                    let groups: serde_json::Map<String, Value> = a.groups.iter().map(|g| (g.clone(), json!(true))).collect();
                    json!({"id": a.id, "@type": a.kind, "name": a.email.split('@').next().unwrap(), "emailAddress": a.email,
                           "roles": {"@type": a.role}, "quotas": {}, "aliases": {}, "memberGroupIds": groups,
                           "credentials": {"0": {"@type": "Password", "secret": "****", "allowedIps": {}}}})
                }).collect::<Vec<_>>()})
            }
            ("x:Account/set", None) => {
                let mut r = json!({});
                if let Some(c) = args.get("create").and_then(Value::as_object) {
                    for (k, u) in c {
                        let dom = w.domains.iter().find(|(i, _)| Some(i.as_str()) == u["domainId"].as_str()).map(|(_, n)| n.clone()).unwrap_or_default();
                        let email = format!("{}@{dom}", u["name"].as_str().unwrap());
                        if w.accounts.iter().any(|a| a.email == email) {
                            r["notCreated"][k] = json!({"type": "primaryKeyViolation"});
                            continue;
                        }
                        w.next += 1;
                        let id = format!("a{}", w.next);
                        let mut a = acct(&id, &email, if u["@type"] == "Group" { "Group" } else { "User" }, "User");
                        a.password = u["credentials"]["0"]["secret"].as_str().unwrap_or("").to_string();
                        w.accounts.push(a);
                        r["created"][k] = json!({"id": id});
                    }
                }
                if let Some(u) = args.get("update").and_then(Value::as_object) {
                    for (id, patch) in u {
                        if let Some(a) = w.accounts.iter_mut().find(|a| &a.id == id) {
                            if let Some(p) = patch.get("credentials/0/secret").and_then(Value::as_str) {
                                a.password = p.to_string();
                            }
                        }
                        r["updated"][id] = Value::Null;
                    }
                }
                if let Some(d) = args.get("destroy").and_then(Value::as_array) {
                    for id in d.iter().map(|x| x.as_str().unwrap()) {
                        w.accounts.retain(|a| a.id != id);
                        r["destroyed"] = json!([id]);
                    }
                }
                r
            }
            ("x:MailingList/query", None) => json!({"ids": w.lists.iter().map(|(i, _)| i.clone()).collect::<Vec<_>>()}),
            ("x:MailingList/get", None) => json!({"list": w.lists.iter().map(|(i, e)| json!({"id": i, "emailAddress": e, "description": "List", "recipients": {}, "aliases": {}})).collect::<Vec<_>>()}),
            ("Identity/get", Some(u)) => json!({"list": [{"id": "idn", "email": u}]}),
            ("Mailbox/get", Some(_)) => json!({"list": [{"id": "mb-d", "role": "drafts"}, {"id": "mb-s", "role": "sent"}]}),
            ("Email/set", Some(u)) => {
                w.sent.push((u.to_string(), args["create"]["m"].clone()));
                json!({"created": {"m": {"id": "em1"}}})
            }
            ("EmailSubmission/set", Some(_)) => json!({"created": {"s": {"id": "sub1"}}}),
            // Everything else (mail statistics, app passwords...) answers empty.
            _ => json!({"ids": [], "list": [], "total": 0}),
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

/// Who the Authorization header is: Ok(Some(user)) for a person or master login, Ok(None) for the admin.
fn who(w: &World, h: &HeaderMap) -> Result<Option<String>, StatusCode> {
    let auth = h.get("authorization").and_then(|v| v.to_str().ok()).unwrap_or("");
    if auth == basic("admin", "pw") {
        return Ok(None);
    }
    for a in &w.accounts {
        if auth == basic(&format!("{}%admin", a.email), "pw") || auth == basic(&a.email, &a.password) {
            return Ok(Some(a.email.clone()));
        }
    }
    Err(StatusCode::UNAUTHORIZED)
}

async fn mock_stalwart() -> (String, Shared) {
    let mut a_group = acct("g1", "help@fllare.test", "Group", "User");
    a_group.password = String::new();
    let mut kwame = acct("d", "kwame@fllare.test", "User", "User");
    kwame.groups = vec!["g1".into()];
    let world: Shared = Arc::new(Mutex::new(World {
        domains: vec![("b".into(), "fllare.test".into())],
        accounts: vec![
            acct("adm", "admin@fllare.test", "User", "Admin"),
            acct("c", "amara@fllare.test", "User", "User"),
            kwame,
            acct("sys", "noreply@fllare.test", "User", "User"),
            a_group,
        ],
        lists: vec![("l1".into(), "team@fllare.test".into())],
        next: 100,
        ..Default::default()
    }));
    let (w1, w2) = (world.clone(), world.clone());
    let app = Router::new()
        .route(
            "/jmap/session",
            get(move |h: HeaderMap| {
                let w = w1.clone();
                async move {
                    let w = w.lock().unwrap();
                    match who(&w, &h) {
                        Ok(Some(u)) => Json(json!({"username": u, "primaryAccounts": {"urn:ietf:params:jmap:mail": format!("acc-{u}")}})).into_response(),
                        Ok(None) => Json(json!({"username": "admin"})).into_response(),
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
                    let mut w = w.lock().unwrap();
                    match who(&w, &h) {
                        Ok(u) => Json(jmap(&mut w, u.as_deref(), &body)).into_response(),
                        Err(s) => s.into_response(),
                    }
                }
            }),
        );
    (serve(app).await, world)
}

/* ---------------- scripted DNS (only TXT records tests publish) ---------------- */

#[derive(Default)]
struct Dns {
    /// Published TXT records: name → values. A domain is delegated once anything under it is published.
    txt: Mutex<std::collections::HashMap<String, Vec<String>>>,
}

impl Dns {
    fn publish(&self, name: &str, value: &str) {
        self.txt.lock().unwrap().entry(name.to_string()).or_default().push(value.to_string());
    }
}

impl AuthDns for Dns {
    fn delegation<'a>(&'a self, domain: &'a str) -> BoxFut<'a, Answer<Delegation>> {
        let known = self.txt.lock().unwrap().keys().any(|k| k.ends_with(domain));
        Box::pin(async move {
            if known {
                Answer::Found(Delegation { zone: domain.to_string(), hosts: vec!["ns1.example.net".into()], ips: vec![] })
            } else {
                Answer::Empty
            }
        })
    }
    fn query<'a>(&'a self, _d: &'a Delegation, name: &'a str, t: RType) -> BoxFut<'a, Answer<Vec<Rr>>> {
        let v = if t == RType::Txt { self.txt.lock().unwrap().get(name).cloned() } else { None };
        Box::pin(async move {
            match v {
                Some(v) => Answer::Found(v.into_iter().map(|value| Rr { value, ttl: 300 }).collect()),
                None => Answer::Empty,
            }
        })
    }
}

impl DnsSource for Dns {
    fn txt<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async { Answer::Empty })
    }
    fn mx<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async { Answer::Empty })
    }
    fn ips<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<IpAddr>>> {
        Box::pin(async { Answer::Empty })
    }
    fn ptr<'a>(&'a self, _: IpAddr) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async { Answer::Empty })
    }
}

/* ---------------- harness ---------------- */

struct T {
    gw: String,
    world: Shared,
    state: AppState,
    http: reqwest::Client,
    dns: Arc<Dns>,
    /// The Operator API on its own listener.
    op: String,
    status_dir: std::path::PathBuf,
}

const ADMIN_ORIGIN: &str = "http://admin.fllare.test:5180";
const RUNNING_DIGEST: &str = "sha256:ed3153af935f0125ed0424b2a6d7d5891915a9249189dda76860a27f906b64ea";

fn operator_settings(status_dir: &std::path::Path) -> fllare_gateway::operator_api::Settings {
    fllare_gateway::operator_api::Settings {
        bind: "127.0.0.1:0".into(),
        origin: Some(ADMIN_ORIGIN.into()),
        idle: 30 * 60,
        absolute: 12 * 3600,
        engine_pin_file: std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../deploy/ENGINE_VERSION"),
        engine_running_digest: Some(RUNNING_DIGEST.into()),
        status_dir: Some(status_dir.to_path_buf()),
    }
}

fn settings(mode: SignupMode) -> Settings {
    Settings {
        signup_mode: mode,
        operators: vec!["amara@fllare.test".into()],
        system_from: Some("noreply@fllare.test".into()),
        dev_codes: false,
        unverified_daily_sends: 2,
        public_url: Some("https://app.fllare.example".into()),
        production: false,
    }
}

fn config(upstream: String, db: &str) -> Config {
    Config {
        stalwart_url: upstream,
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: None,
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: fllare_gateway::config::parse_admins("amara@fllare.test"),
        audit_log: std::env::temp_dir().join(format!("fllare-ws-audit-{}.log", fllare_gateway::session::new_id())),
        db_path: db.into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: Vec::new(),
        production: false,
        backup_marker: None,
    }
}

async fn setup_mode(mode: SignupMode) -> T {
    let (upstream, world) = mock_stalwart().await;
    let mut state = AppState::new(config(upstream, ":memory:")).unwrap();
    let dns = Arc::new(Dns::default());
    state.auth_dns = dns.clone();
    state.dns = Arc::new(Dns::default());
    state.tenancy = Arc::new(Runtime::new(settings(mode)));
    let status_dir = std::env::temp_dir().join(format!("fllare-status-{}", fllare_gateway::session::new_id()));
    std::fs::create_dir_all(&status_dir).unwrap();
    state.operator = Arc::new(fllare_gateway::operator_api::Runtime::new(operator_settings(&status_dir)));
    let op = serve(fllare_gateway::operator_api::router(state.clone())).await;
    T { gw: serve(build_router(state.clone())).await, world, state, http: reqwest::Client::new(), dns, op, status_dir }
}

async fn setup() -> T {
    setup_mode(SignupMode::Open).await
}

fn code_of(v: &Value) -> &str {
    v["error"]["code"].as_str().unwrap_or("")
}

fn cookie_of(r: &reqwest::Response) -> Option<String> {
    r.headers().get("set-cookie").map(|c| c.to_str().unwrap().split(';').next().unwrap().to_string())
}

impl T {
    async fn req(&self, method: reqwest::Method, path: &str, cookie: Option<&str>, signup: Option<&str>, body: Option<Value>) -> (u16, Value, Option<String>) {
        let mut b = self.http.request(method, format!("{}{path}", self.gw)).header("x-fllare-request", "1");
        if let Some(c) = cookie {
            b = b.header("cookie", c);
        }
        if let Some(s) = signup {
            b = b.header("x-fllare-signup", s);
        }
        if let Some(j) = body {
            b = b.json(&j);
        }
        let r = b.send().await.unwrap();
        let c = cookie_of(&r);
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null), c)
    }
    async fn get(&self, path: &str, cookie: &str) -> (u16, Value) {
        let (s, v, _) = self.req(reqwest::Method::GET, path, Some(cookie), None, None).await;
        (s, v)
    }
    async fn send(&self, method: reqwest::Method, path: &str, cookie: &str, body: Value) -> (u16, Value) {
        let (s, v, _) = self.req(method, path, Some(cookie), None, Some(body)).await;
        (s, v)
    }
    async fn s(&self, method: reqwest::Method, path: &str, token: &str, body: Option<Value>) -> (u16, Value, Option<String>) {
        self.req(method, path, None, Some(token), body).await
    }
    async fn login(&self, email: &str, pw: &str) -> (u16, Value, Option<String>) {
        self.req(reqwest::Method::POST, "/api/v1/auth/login", None, None, Some(json!({"email": email, "password": pw}))).await
    }
    async fn cookie(&self, email: &str) -> String {
        let (s, v, c) = self.login(email, PW).await;
        assert_eq!(s, 200, "{v}");
        c.unwrap()
    }
    /// The last code mailed to `to` by the system sender.
    fn last_code(&self, to: &str) -> String {
        let w = self.world.lock().unwrap();
        let (_, m) = w.sent.iter().rev().find(|(from, m)| from == "noreply@fllare.test" && m["to"][0]["email"] == to).expect("a code email");
        let text = m["bodyValues"]["1"]["value"].as_str().unwrap();
        text.split_whitespace().find(|t| t.len() == 6 && t.bytes().all(|b| b.is_ascii_digit())).unwrap().to_string()
    }
    /// An Operator API call with the operator cookie and the CSRF header.
    async fn op(&self, method: reqwest::Method, path: &str, cookie: &str, body: Option<Value>) -> (u16, Value) {
        let mut b = self.http.request(method, format!("{}{path}", self.op)).header("cookie", cookie).header("x-fllare-op", "1");
        if let Some(j) = body {
            b = b.json(&j);
        }
        let r = b.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }
    async fn op_login(&self, email: &str, pw: &str, code: &str) -> (u16, Value, Option<String>) {
        let r = self.http.post(format!("{}/op/v1/auth/login", self.op)).header("x-fllare-op", "1").json(&json!({"email": email, "password": pw, "code": code})).send().await.unwrap();
        let c = r.headers().get("set-cookie").map(|c| c.to_str().unwrap().to_string());
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null), c)
    }
    /// amara with two-step sign-in on, signed in to the Operator API: the cookie.
    async fn operator(&self) -> String {
        let code = enrol_operator(&self.state, "amara@fllare.test");
        let (s, v, c) = self.op_login("amara@fllare.test", PW, &code).await;
        assert_eq!(s, 200, "{v}");
        c.unwrap().split(';').next().unwrap().to_string()
    }
    fn exists(&self, email: &str) -> bool {
        self.world.lock().unwrap().accounts.iter().any(|a| a.email == email)
    }
}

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

fn about(email: &str) -> Value {
    json!({"name": "Grace Uwase", "email": email, "title": "Founder", "phone": "+44 20 7946 0958"})
}

fn company() -> Value {
    json!({"companyName": "Acme Corp", "website": "acmecorp.co", "size": "10-49", "industry": "Technology", "currentProvider": "google", "plannedMailboxes": 12})
}

/// Steps 1–3 for `email` (path a, the work address is the contact address); returns the draft token.
async fn verified_draft(t: &T, email: &str) -> String {
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about(email))).await;
    assert_eq!(s, 201, "{v}");
    let token = v["token"].as_str().unwrap().to_string();
    let (s, v, _) = t.s(reqwest::Method::PUT, "/api/v1/signup/draft/company", &token, Some(company())).await;
    assert_eq!(s, 200, "{v}");
    let (s, v, _) = t.s(reqwest::Method::PUT, "/api/v1/signup/draft/domain", &token, Some(json!({"choice": "email"}))).await;
    assert_eq!((s, v["step"].as_str()), (200, Some("verify")), "{v}");
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/code", &token, None).await;
    assert_eq!((s, v["delivery"].as_str()), (200, Some("sent")), "{v}");
    let code = t.last_code(email);
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/verify", &token, Some(json!({"code": code}))).await;
    assert_eq!((s, v["verified"].as_bool()), (200, Some(true)), "{v}");
    token
}

/// A whole signup; returns the owner's session cookie.
async fn sign_up(t: &T, email: &str) -> String {
    let token = verified_draft(t, email).await;
    let (s, v, c) = t
        .s(reqwest::Method::POST, "/api/v1/signup/create", &token, Some(json!({"password": OWNER_PW, "acceptTerms": true, "termsVersion": fllare_gateway::signup::TERMS_VERSION})))
        .await;
    assert_eq!(s, 201, "{v}");
    c.expect("signed in after signup")
}

/* ---------------- tests ---------------- */

#[tokio::test]
async fn existing_dev_data_becomes_the_fllare_dev_workspace() {
    let (upstream, _world) = mock_stalwart().await;
    let path = std::env::temp_dir().join(format!("fllare-ws-{}.db", fllare_gateway::session::new_id()));
    let p = path.to_str().unwrap().to_string();
    // An audit event from before workspaces existed.
    {
        let db = fllare_gateway::db::Db::open(&path).unwrap();
        db.add_audit(1, "amara@fllare.test", "user.create", "kwame@fllare.test", "ok", "").unwrap();
    }
    for _ in 0..2 {
        let state = AppState::new(config(upstream.clone(), &p)).unwrap();
        let all = fllare_gateway::workspaces::all(&state.db).unwrap();
        assert_eq!(all.len(), 1, "bootstrapped once, not again on restart");
        assert_eq!((all[0].name.as_str(), all[0].primary_domain.as_str(), all[0].owner.as_str()), ("Fllare dev", "fllare.test", "amara@fllare.test"));
    }
    let mut state = AppState::new(config(upstream, &p)).unwrap();
    state.tenancy = Arc::new(Runtime::new(settings(SignupMode::Open)));
    let status_dir = std::env::temp_dir();
    let op = serve(fllare_gateway::operator_api::router(state.clone())).await;
    let t = T { gw: serve(build_router(state.clone())).await, world: _world, state, http: reqwest::Client::new(), dns: Arc::new(Dns::default()), op, status_dir };
    let amara = t.cookie("amara@fllare.test").await;
    let (_, me) = t.get("/api/v1/admin/me", &amara).await;
    assert_eq!((me["role"].as_str(), me["workspace"]["name"].as_str()), (Some("owner"), Some("Fllare dev")));
    let kwame = t.cookie("kwame@fllare.test").await;
    assert_eq!(t.get("/api/v1/admin/me", &kwame).await.1["role"], "member");
    let (_, ob) = t.get("/api/v1/onboarding", &amara).await;
    assert_eq!(ob["complete"], true, "the existing workspace skips first-run setup");
    let (_, audit) = t.get("/api/v1/admin/audit?limit=50", &amara).await;
    assert!(audit["events"].as_array().unwrap().iter().any(|e| e["action"] == "user.create" && e["target"] == "kwame@fllare.test"), "old events still show");
    let _ = std::fs::remove_file(&path);
}

#[tokio::test]
async fn signup_happy_path_creates_workspace_domain_mailbox_and_session() {
    let t = setup().await;
    let (s, cfg, _) = t.req(reqwest::Method::GET, "/api/v1/signup/config", None, None, None).await;
    assert_eq!((s, cfg["mode"].as_str()), (200, Some("open")));

    // Step 1 validation.
    let a = about("not-an-address");
    assert_eq!(code_of(&t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(a)).await.1), "invalid_email");
    let mut a = about("grace@acmecorp.co");
    a["title"] = json!("");
    assert_eq!(code_of(&t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(a)).await.1), "title_required");
    let mut a = about("grace@acmecorp.co");
    a["phone"] = json!("0207 946");
    assert_eq!(code_of(&t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(a)).await.1), "invalid_phone");
    let (s, _, _) = t.http.post(format!("{}/api/v1/signup/start", t.gw)).json(&about("grace@acmecorp.co")).send().await.map(|r| (r.status().as_u16(), (), ())).unwrap();
    assert_eq!(s, 403, "writes need the CSRF header");

    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about("Grace@AcmeCorp.co"))).await;
    assert_eq!(s, 201, "{v}");
    let token = v["token"].as_str().unwrap().to_string();
    assert_eq!((v["draft"]["step"].as_str(), v["draft"]["suggested"]["domain"].as_str()), (Some("company"), Some("acmecorp.co")));
    assert_eq!(v["draft"]["suggested"]["workspaceName"], "Acmecorp");
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/code", &token, None).await;
    assert_eq!((s, code_of(&v)), (422, "company_required"));
    let mut bad = company();
    bad["size"] = json!("lots");
    assert_eq!(code_of(&t.s(reqwest::Method::PUT, "/api/v1/signup/draft/company", &token, Some(bad)).await.1), "size_required");
    let (s, v, _) = t.s(reqwest::Method::PUT, "/api/v1/signup/draft/company", &token, Some(company())).await;
    assert_eq!((s, v["step"].as_str()), (200, Some("company")), "the domain question is still open");
    let (s, v, _) = t.s(reqwest::Method::PUT, "/api/v1/signup/draft/domain", &token, Some(json!({"choice": "email", "workEmail": "grace@gmail.com"}))).await;
    assert_eq!((s, code_of(&v)), (422, "free_mail"), "a personal address is never a workspace domain");
    let (s, v, _) = t.s(reqwest::Method::PUT, "/api/v1/signup/draft/domain", &token, Some(json!({"choice": "email"}))).await;
    assert_eq!((s, v["step"].as_str(), v["mailbox"].as_str(), v["work"]["needed"].as_bool()), (200, Some("verify"), Some("grace@acmecorp.co"), Some(false)), "{v}");
    // Resumable: the draft comes back from its token.
    let (s, v, _) = t.s(reqwest::Method::GET, "/api/v1/signup/draft", &token, None).await;
    assert_eq!((s, v["company"]["companyName"].as_str(), v["about"]["phone"].as_str()), (200, Some("Acme Corp"), Some("+442079460958")));

    let (s, _, _) = t.s(reqwest::Method::POST, "/api/v1/signup/code", &token, None).await;
    assert_eq!(s, 200);
    let code = t.last_code("grace@acmecorp.co");
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/2fa/setup", &token, None).await;
    assert_eq!((s, code_of(&v)), (403, "not_verified"));
    let wrong = if code == "000000" { "111111" } else { "000000" };
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/verify", &token, Some(json!({"code": wrong}))).await;
    assert_eq!((s, code_of(&v)), (422, "wrong_code"));
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/verify", &token, Some(json!({"code": code}))).await;
    assert_eq!((s, v["step"].as_str()), (200, Some("secure")));

    // Step 4: two-step sign-in.
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/2fa/setup", &token, None).await;
    assert_eq!(s, 200, "{v}");
    let secret = b32decode(v["secret"].as_str().unwrap());
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
    let totp = format!("{:06}", crypto::totp_at(&secret, crypto::step_of(now)));
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/2fa/enable", &token, Some(json!({"code": totp}))).await;
    assert_eq!((s, v["recoveryCodes"].as_array().map(Vec::len)), (200, Some(10)), "{v}");

    let create = |pw: &str, terms: bool| json!({"password": pw, "acceptTerms": terms, "termsVersion": fllare_gateway::signup::TERMS_VERSION});
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/create", &token, Some(create(OWNER_PW, false))).await;
    assert_eq!((s, code_of(&v)), (422, "terms_required"));
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/create", &token, Some(create("short", true))).await;
    assert_eq!((s, code_of(&v)), (422, "weak_password"));
    let (s, v, c) = t.s(reqwest::Method::POST, "/api/v1/signup/create", &token, Some(create(OWNER_PW, true))).await;
    assert_eq!(s, 201, "{v}");
    assert_eq!(v["username"], "grace@acmecorp.co");
    let grace = c.unwrap();
    assert!(t.exists("grace@acmecorp.co"), "the owner's mailbox is created at the same address");
    assert!(t.exists("dmarc@acmecorp.co"));
    // The draft is spent.
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/create", &token, Some(create(OWNER_PW, true))).await;
    assert_eq!((s, code_of(&v)), (409, "signup_complete"));

    let (_, me) = t.get("/api/v1/admin/me", &grace).await;
    assert_eq!((me["role"].as_str(), me["workspace"]["name"].as_str()), (Some("owner"), Some("Acme Corp")));
    let (_, ws) = t.get("/api/v1/admin/workspace", &grace).await;
    assert_eq!((ws["profile"]["industry"].as_str(), ws["profile"]["ownerTitle"].as_str()), (Some("Technology"), Some("Founder")));
    let (_, d) = t.get("/api/v1/admin/domains", &grace).await;
    assert_eq!((d["domains"][0]["domain"].as_str(), d["domains"][0]["status"].as_str(), d["domains"][0]["verified"].as_bool()), (Some("acmecorp.co"), Some("pending"), Some(false)));
    let (_, ob) = t.get("/api/v1/onboarding", &grace).await;
    assert_eq!((ob["complete"].as_bool(), ob["domain"]["verified"].as_bool(), ob["currentProvider"].as_str()), (Some(false), Some(false), Some("google")));
    let (s, ob) = t.send(reqwest::Method::PUT, "/api/v1/onboarding", &grace, json!({"step": "domain", "state": "later"})).await;
    assert_eq!((s, ob["steps"]["domain"].as_str()), (200, Some("later")));
    let (_, audit) = t.get("/api/v1/admin/audit?limit=100", &grace).await;
    let actions: Vec<&str> = audit["events"].as_array().unwrap().iter().map(|e| e["action"].as_str().unwrap()).collect();
    for a in ["signup.create", "legal.accept", "account.2fa_enable"] {
        assert!(actions.contains(&a), "{a} in {actions:?}");
    }
    // Two-step sign-in is on: a password alone is not enough.
    let (s, v, _) = t.login("grace@acmecorp.co", OWNER_PW).await;
    assert_eq!((s, v["twoFactor"].as_str()), (200, Some("verify")));
    // SSO does not trust the unproven domain yet.
    let (_, sso) = t.get("/api/v1/admin/sso", &grace).await;
    assert_eq!(sso["domains"], json!([]));
}

#[tokio::test]
async fn claimed_domains_are_refused() {
    let t = setup().await;
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about("someone@fllare.test"))).await;
    assert_eq!((s, code_of(&v)), (409, "domain_taken"));
    assert!(v["error"]["message"].as_str().unwrap().contains("Ask your admin for an invite"));
    sign_up(&t, "grace@acmecorp.co").await;
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about("other@acmecorp.co"))).await;
    assert_eq!((s, code_of(&v)), (409, "domain_taken"));
    // Two drafts for one domain: the second to finish is refused.
    let a = verified_draft(&t, "x@beta.co").await;
    let b = verified_draft(&t, "y@beta.co").await;
    let body = json!({"password": OWNER_PW, "acceptTerms": true, "termsVersion": fllare_gateway::signup::TERMS_VERSION});
    assert_eq!(t.s(reqwest::Method::POST, "/api/v1/signup/create", &a, Some(body.clone())).await.0, 201);
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/create", &b, Some(body)).await;
    assert_eq!((s, code_of(&v)), (409, "domain_taken"));
}

#[tokio::test]
async fn codes_expire_and_wrong_guesses_run_out() {
    let t = setup().await;
    let (_, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about("grace@acmecorp.co"))).await;
    let token = v["token"].as_str().unwrap().to_string();
    t.s(reqwest::Method::PUT, "/api/v1/signup/draft/company", &token, Some(company())).await;
    assert_eq!(t.s(reqwest::Method::POST, "/api/v1/signup/code", &token, None).await.0, 200);
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/code", &token, None).await;
    assert_eq!((s, code_of(&v)), (429, "resend_wait"), "resend has a cooldown");
    let code = t.last_code("grace@acmecorp.co");
    let wrong = if code == "000000" { "111111" } else { "000000" };
    for _ in 0..5 {
        assert_eq!(t.s(reqwest::Method::POST, "/api/v1/signup/verify", &token, Some(json!({"code": wrong}))).await.0, 422);
    }
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/verify", &token, Some(json!({"code": code}))).await;
    assert_eq!((s, code_of(&v)), (429, "too_many_attempts"), "even the right code after five wrong ones");
    // A new code (after the cooldown) works again, but not once it has expired.
    t.state.db.exec_for_tests("UPDATE signup_drafts SET code_sent_at = code_sent_at - 60").unwrap();
    assert_eq!(t.s(reqwest::Method::POST, "/api/v1/signup/code", &token, None).await.0, 200);
    let code = t.last_code("grace@acmecorp.co");
    t.state.db.exec_for_tests("UPDATE signup_drafts SET code_expires = code_expires - 3600").unwrap();
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/verify", &token, Some(json!({"code": code}))).await;
    assert_eq!((s, code_of(&v)), (410, "code_expired"));
    // Unknown or malformed tokens.
    let (s, v, _) = t.s(reqwest::Method::GET, "/api/v1/signup/draft", &"0".repeat(64), None).await;
    assert_eq!((s, code_of(&v)), (404, "signup_expired"));
}

#[tokio::test]
async fn signups_are_rate_limited_per_domain_and_per_ip() {
    let t = setup().await;
    for i in 0..5 {
        let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about(&format!("p{i}@samedomain.co")))).await;
        assert_eq!(s, 201, "{v}");
    }
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about("p9@samedomain.co"))).await;
    assert_eq!((s, code_of(&v)), (429, "rate_limited"), "five a domain per hour");
    for i in 0..5 {
        assert_eq!(t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about(&format!("a@d{i}.co")))).await.0, 201);
    }
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about("a@another.co"))).await;
    assert_eq!((s, code_of(&v)), (429, "rate_limited"), "ten an address per hour");
}

#[tokio::test]
async fn closed_mode_refuses_everyone() {
    let t = setup_mode(SignupMode::Closed).await;
    let (_, cfg, _) = t.req(reqwest::Method::GET, "/api/v1/signup/config", None, None, None).await;
    assert_eq!(cfg["mode"], "closed");
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about("grace@acmecorp.co"))).await;
    assert_eq!((s, code_of(&v)), (403, "signup_closed"));
}

#[tokio::test]
async fn invite_mode_needs_a_one_time_code_from_an_operator() {
    let t = setup_mode(SignupMode::Invite).await;
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about("grace@acmecorp.co"))).await;
    assert_eq!((s, code_of(&v)), (403, "invite_required"));
    let mut a = about("grace@acmecorp.co");
    a["inviteCode"] = json!("AAAA-BBBB-CCCC");
    assert_eq!(code_of(&t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(a)).await.1), "invalid_invite");

    let amara = t.operator().await;
    let (s, v) = t.op(reqwest::Method::POST, "/op/v1/invites", &amara, Some(json!({"note": "pilot"}))).await;
    assert_eq!(s, 201, "{v}");
    let code = v["code"].as_str().unwrap().to_ascii_lowercase();
    let mut a = about("grace@acmecorp.co");
    a["inviteCode"] = json!(code);
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(a)).await;
    assert_eq!(s, 201, "{v}");
    let token = v["token"].as_str().unwrap().to_string();
    t.s(reqwest::Method::PUT, "/api/v1/signup/draft/company", &token, Some(company())).await;
    t.s(reqwest::Method::PUT, "/api/v1/signup/draft/domain", &token, Some(json!({"choice": "email"}))).await;
    t.s(reqwest::Method::POST, "/api/v1/signup/code", &token, None).await;
    let c = t.last_code("grace@acmecorp.co");
    t.s(reqwest::Method::POST, "/api/v1/signup/verify", &token, Some(json!({"code": c}))).await;
    let body = json!({"password": OWNER_PW, "acceptTerms": true, "termsVersion": fllare_gateway::signup::TERMS_VERSION});
    assert_eq!(t.s(reqwest::Method::POST, "/api/v1/signup/create", &token, Some(body)).await.0, 201);
    // Used once only.
    let mut a = about("x@beta.co");
    a["inviteCode"] = json!(code);
    assert_eq!(code_of(&t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(a)).await.1), "invalid_invite");
    let (_, list) = t.op(reqwest::Method::GET, "/op/v1/invites", &amara, None).await;
    assert_eq!((list["invites"][0]["usedBy"].as_str(), list["invites"][0]["status"].as_str()), (Some("grace@acmecorp.co"), Some("used")));
}

#[tokio::test]
async fn an_admin_never_sees_or_touches_another_workspace() {
    use reqwest::Method as M;
    let t = setup().await;
    let amara = t.cookie("amara@fllare.test").await;
    // Workspace A (fllare.test) data: a policy, an added domain row, an audit event.
    assert_eq!(t.send(M::PUT, "/api/v1/admin/security", &amara, json!({"twoFactor": "admins", "minPasswordLength": 12})).await.0, 200);
    let grace = sign_up(&t, "grace@acmecorp.co").await;

    let (_, users) = t.get("/api/v1/admin/users", &grace).await;
    let emails: Vec<&str> = users.as_array().unwrap().iter().map(|u| u["email"].as_str().unwrap()).collect();
    assert_eq!(emails, ["dmarc@acmecorp.co", "grace@acmecorp.co"], "nobody from other workspaces");
    let (_, users) = t.get("/api/v1/admin/users", &amara).await;
    assert!(users.as_array().unwrap().iter().all(|u| u["email"].as_str().unwrap().ends_with("@fllare.test")));

    // Every per-person action on A's people answers 404 for B's owner.
    for (m, path, body) in [
        (M::GET, "/api/v1/admin/users/c", None),
        (M::PATCH, "/api/v1/admin/users/c", Some(json!({"name": "x"}))),
        (M::DELETE, "/api/v1/admin/users/d", None),
        (M::POST, "/api/v1/admin/users/d/reset-password", Some(json!({}))),
        (M::POST, "/api/v1/admin/users/d/suspend", Some(json!({}))),
        (M::POST, "/api/v1/admin/users/d/unsuspend", Some(json!({}))),
        (M::POST, "/api/v1/admin/users/d/sign-out", Some(json!({}))),
        (M::POST, "/api/v1/admin/users/d/reset-2fa", Some(json!({}))),
        (M::PUT, "/api/v1/admin/users/d/aliases", Some(json!({"aliases": ["kw"]}))),
        (M::PUT, "/api/v1/admin/users/d/role", Some(json!({"role": "admin"}))),
        (M::PUT, "/api/v1/admin/groups/l1", Some(json!({"name": "x", "members": []}))),
        (M::DELETE, "/api/v1/admin/groups/l1", None),
        (M::DELETE, "/api/v1/admin/shared-inboxes/g1", None),
        (M::PUT, "/api/v1/admin/shared-inboxes/g1/members", Some(json!({"members": []}))),
        (M::GET, "/api/v1/admin/domains/fllare.test", None),
        (M::POST, "/api/v1/admin/domains/fllare.test/check", Some(json!({}))),
        (M::DELETE, "/api/v1/admin/domains/fllare.test", None),
        (M::GET, "/api/v1/admin/domains/fllare.test/cutover", None),
        (M::POST, "/api/v1/admin/domains/fllare.test/send-steps", Some(json!({"to": ["it@acmecorp.co"]}))),
        (M::POST, "/api/v1/admin/domains/fllare.test/cloudflare/verify", Some(json!({"token": "x"}))),
    ] {
        let (s, v, _) = t.req(m.clone(), path, Some(&grace), None, body).await;
        assert!(matches!(s, 400 | 404 | 422), "{m} {path}: {s} {v}");
        assert!(!matches!(code_of(&v), "" | "ok"), "{m} {path}: {v}");
    }
    assert!(t.exists("kwame@fllare.test"));
    // Lists only show B's own objects.
    for path in ["/api/v1/admin/groups", "/api/v1/admin/shared-inboxes", "/api/v1/admin/sessions", "/api/v1/admin/import/jobs", "/api/v1/admin/invites"] {
        let (s, v) = t.get(path, &grace).await;
        assert_eq!(s, 200, "{path}: {v}");
        assert!(!v.to_string().contains("fllare.test"), "{path} leaks workspace A: {v}");
    }
    let (_, signins) = t.get("/api/v1/admin/signins", &grace).await;
    assert!(!signins.to_string().contains("fllare.test"));
    let (_, v) = t.get("/api/v1/admin/signins?email=amara@fllare.test", &grace).await;
    assert_eq!(v, json!([]), "another workspace's person has no history here");
    let (_, audit) = t.get("/api/v1/admin/audit?limit=200", &grace).await;
    assert!(!audit["events"].to_string().contains("@fllare.test"), "{audit}");
    let (_, audit) = t.get("/api/v1/admin/audit?limit=200", &amara).await;
    assert!(!audit["events"].to_string().contains("acmecorp.co"), "{audit}");
    // Settings are per workspace.
    let (_, sec) = t.get("/api/v1/admin/security", &grace).await;
    assert_eq!((sec["twoFactor"].as_str(), sec["minPasswordLength"].as_u64()), (Some("off"), Some(10)));
    let (_, ov) = t.get("/api/v1/admin/overview", &grace).await;
    assert_eq!((ov["domain"].as_str(), ov["users"]["total"].as_u64()), (Some("acmecorp.co"), Some(2)), "the owner and the DMARC report mailbox");
    let (_, ws) = t.get("/api/v1/admin/workspace", &grace).await;
    assert_eq!(ws["primaryDomain"], "acmecorp.co");
    // Creating people or invitations on A's domain is refused.
    let (s, v) = t.send(M::POST, "/api/v1/admin/users", &grace, json!({"localPart": "sneaky", "domain": "fllare.test"})).await;
    assert_eq!((s, code_of(&v)), (422, "unknown_domain"));
    let (_, v) = t.send(M::POST, "/api/v1/admin/invites", &grace, json!({"people": [{"email": "sneaky@fllare.test"}]})).await;
    assert_eq!(v["results"][0]["error"], "wrong_domain");
    assert!(!t.exists("sneaky@fllare.test"));
    // Server-wide health is not for signup workspaces.
    assert_eq!(t.get("/api/v1/admin/system", &grace).await.0, 404, "system health is not in the customer API");
    assert_eq!(t.get("/api/v1/operator/workspaces", &grace).await.0, 404, "neither is the old operator page");
    // A cannot reach B either.
    let (s, _) = t.get("/api/v1/admin/domains/acmecorp.co", &amara).await;
    assert_eq!(s, 404);
}

#[tokio::test]
async fn invitations_create_mailboxes_and_join_links() {
    let t = setup().await;
    let grace = sign_up(&t, "grace@acmecorp.co").await;
    let (s, v) = t.send(reqwest::Method::POST, "/api/v1/admin/invites", &grace, json!({"people": [{"email": "Ada@acmecorp.co", "name": "Ada"}, {"email": "grace@acmecorp.co"}]})).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!((v["results"][0]["status"].as_str(), v["results"][0]["delivery"].as_str()), (Some("invited"), Some("sent")));
    assert_eq!(v["results"][1]["status"], "exists");
    let link = v["results"][0]["link"].as_str().unwrap();
    assert!(link.starts_with("https://app.fllare.example/join#t="), "{link}");
    let token = link.split("#t=").nth(1).unwrap();
    assert!(t.exists("ada@acmecorp.co"));
    {
        let w = t.world.lock().unwrap();
        let (_, m) = w.sent.iter().rev().find(|(_, m)| m["to"][0]["email"] == "ada@acmecorp.co").unwrap();
        assert!(m["bodyValues"]["1"]["value"].as_str().unwrap().contains(link));
    }
    let (_, list) = t.get("/api/v1/admin/invites", &grace).await;
    assert_eq!(list[0]["status"], "pending");

    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/join/lookup", None, None, Some(json!({"token": token}))).await;
    assert_eq!((s, v["email"].as_str(), v["workspace"].as_str()), (200, Some("ada@acmecorp.co"), Some("Acme Corp")));
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/join/accept", None, None, Some(json!({"token": token, "password": "ada"}))).await;
    assert_eq!((s, code_of(&v)), (422, "weak_password"));
    let (s, v, c) = t.req(reqwest::Method::POST, "/api/v1/join/accept", None, None, Some(json!({"token": token, "password": "Quiet-river-stone-7"}))).await;
    assert_eq!(s, 200, "{v}");
    let ada = c.unwrap();
    let (_, me) = t.get("/api/v1/admin/me", &ada).await;
    assert_eq!((me["isAdmin"].as_bool(), me["role"].as_str()), (Some(false), Some("member")));
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/join/accept", None, None, Some(json!({"token": token, "password": "Quiet-river-stone-7"}))).await;
    assert_eq!((s, code_of(&v)), (410, "invite_used"));
    assert_eq!(t.login("ada@acmecorp.co", "Quiet-river-stone-7").await.0, 200);
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/join/lookup", None, None, Some(json!({"token": "nope"}))).await;
    assert_eq!((s, code_of(&v)), (404, "invalid_invite"));

    // The owner can make Ada an admin; Ada cannot change the owner.
    let ada_id = t.world.lock().unwrap().accounts.iter().find(|a| a.email == "ada@acmecorp.co").unwrap().id.clone();
    let (s, v) = t.send(reqwest::Method::PUT, &format!("/api/v1/admin/users/{ada_id}/role"), &grace, json!({"role": "admin"})).await;
    assert_eq!((s, v["role"].as_str()), (200, Some("admin")));
    let grace_id = t.world.lock().unwrap().accounts.iter().find(|a| a.email == "grace@acmecorp.co").unwrap().id.clone();
    let (s, v) = t.send(reqwest::Method::PUT, &format!("/api/v1/admin/users/{grace_id}/role"), &ada, json!({"role": "member"})).await;
    assert_eq!((s, code_of(&v)), (400, "owner_role"));
}

#[tokio::test]
async fn operators_list_and_suspend_workspaces() {
    use reqwest::Method as M;
    let t = setup().await;
    let grace = sign_up(&t, "grace@acmecorp.co").await;
    let amara = t.operator().await;
    let (s, v) = t.op(M::GET, "/op/v1/workspaces", &amara, None).await;
    assert_eq!(s, 200, "{v}");
    let list = v["workspaces"].as_array().unwrap();
    assert_eq!(list.len(), 2);
    let acme = list.iter().find(|w| w["primaryDomain"] == "acmecorp.co").unwrap();
    assert_eq!((acme["users"].as_u64(), acme["domain"]["proof"].as_str(), acme["status"].as_str()), (Some(1), Some("email"), Some("active")), "{acme}");
    let id = acme["id"].as_str().unwrap().to_string();
    let dev = list.iter().find(|w| w["primaryDomain"] == "fllare.test").unwrap()["id"].as_str().unwrap().to_string();
    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{dev}/suspend"), &amara, Some(json!({}))).await;
    assert_eq!((s, code_of(&v)), (400, "own_workspace"));

    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/suspend"), &amara, Some(json!({"reason": "abuse report"}))).await;
    assert_eq!((s, v["workspace"]["status"].as_str(), v["sessionsEnded"].as_u64()), (200, Some("suspended"), Some(1)), "{v}");
    assert_eq!(t.get("/api/v1/onboarding", &grace).await.0, 401, "sessions ended");
    let (s, v, _) = t.login("grace@acmecorp.co", OWNER_PW).await;
    assert_eq!((s, code_of(&v)), (403, "workspace_suspended"));
    let (s, _) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/restore"), &amara, Some(json!({}))).await;
    assert_eq!(s, 200);
    let grace = t.login("grace@acmecorp.co", OWNER_PW).await.2.unwrap();
    let (_, audit) = t.get("/api/v1/admin/audit?action=workspace&limit=20", &grace).await;
    let acts: Vec<&str> = audit["events"].as_array().unwrap().iter().map(|e| e["action"].as_str().unwrap()).collect();
    assert_eq!(acts, ["workspace.restore", "workspace.suspend"], "the customer sees what was done to their workspace");
    let (_, audit) = t.op(M::GET, "/op/v1/audit?action=workspace", &amara, None).await;
    let acts: Vec<&str> = audit["events"].as_array().unwrap().iter().map(|e| e["action"].as_str().unwrap()).collect();
    assert_eq!(acts, ["workspace.restore", "workspace.suspend", "workspace.suspend"], "and the platform trail records every attempt");
}

#[tokio::test]
async fn unproven_domains_have_a_daily_sending_limit() {
    let t = setup().await;
    let grace = sign_up(&t, "grace@acmecorp.co").await;
    let submit = json!({"using": [], "methodCalls": [["EmailSubmission/set", {"create": {"s": {"identityId": "x", "emailId": "y"}}}, "0"]]});
    for _ in 0..2 {
        let (s, v) = t.send(reqwest::Method::POST, "/jmap/", &grace, submit.clone()).await;
        assert_eq!(s, 200, "{v}");
    }
    let (s, v) = t.send(reqwest::Method::POST, "/jmap/", &grace, submit.clone()).await;
    assert_eq!((s, code_of(&v)), (429, "sending_limit"));
    // Reading mail is never limited, nor is the proven dev workspace.
    let (s, _) = t.send(reqwest::Method::POST, "/jmap/", &grace, json!({"using": [], "methodCalls": [["Mailbox/get", {}, "0"]]})).await;
    assert_eq!(s, 200);
    let kwame = t.cookie("kwame@fllare.test").await;
    for _ in 0..3 {
        assert_eq!(t.send(reqwest::Method::POST, "/jmap/", &kwame, submit.clone()).await.0, 200);
    }
}

#[tokio::test]
async fn discovery_resolves_the_workspace_by_domain() {
    let t = setup().await;
    sign_up(&t, "grace@acmecorp.co").await;
    let (s, v, _) = t.req(reqwest::Method::GET, "/api/v1/auth/discover?email=someone@acmecorp.co", None, None, None).await;
    assert_eq!((s, v["domain"].as_str(), v["password"].as_bool()), (200, Some("acmecorp.co"), Some(true)));
    let ws = fllare_gateway::workspaces::by_domain(&t.state, "acmecorp.co").unwrap().unwrap();
    assert_eq!(ws.name, "Acme Corp");
    assert!(fllare_gateway::workspaces::by_domain(&t.state, "unknown.co").unwrap().is_none());
}

/* ---------------- signup without a business email ---------------- */

fn create_body() -> Value {
    json!({"password": OWNER_PW, "acceptTerms": true, "termsVersion": fllare_gateway::signup::TERMS_VERSION})
}

/// Start with `contact`, answer the company step and the domain question, confirm the contact code.
async fn draft_with(t: &T, contact: &str, domain: Value) -> (String, Value) {
    let (s, v, _) = t.req(reqwest::Method::POST, "/api/v1/signup/start", None, None, Some(about(contact))).await;
    assert_eq!(s, 201, "{v}");
    let token = v["token"].as_str().unwrap().to_string();
    assert_eq!(t.s(reqwest::Method::PUT, "/api/v1/signup/draft/company", &token, Some(company())).await.0, 200);
    let (s, v, _) = t.s(reqwest::Method::PUT, "/api/v1/signup/draft/domain", &token, Some(domain)).await;
    assert_eq!(s, 200, "{v}");
    if v["step"] == "no_domain" {
        return (token, v);
    }
    assert_eq!(t.s(reqwest::Method::POST, "/api/v1/signup/code", &token, None).await.0, 200);
    let code = t.last_code(contact);
    let (s, v, _) = t.s(reqwest::Method::POST, "/api/v1/signup/verify", &token, Some(json!({"code": code}))).await;
    assert_eq!(s, 200, "{v}");
    (token, v)
}

/// A path-b workspace (domain without email): returns the owner's cookie.
async fn pending_workspace(t: &T, contact: &str, domain: &str, local: &str) -> String {
    let (token, v) = draft_with(t, contact, json!({"choice": "no_email", "domain": domain, "localPart": local})).await;
    assert_eq!(v["step"], "secure", "{v}");
    let (s, v, c) = t.s(reqwest::Method::POST, "/api/v1/signup/create", &token, Some(create_body())).await;
    assert_eq!(s, 201, "{v}");
    assert_eq!(v["username"].as_str(), Some(format!("{local}@{domain}").as_str()));
    c.unwrap()
}

fn row_token(t: &T, domain: &str) -> String {
    fllare_gateway::domains_setup::get_row(&t.state.db, domain).unwrap().unwrap().token
}

#[tokio::test]
async fn personal_contact_and_a_domain_without_email_make_a_pending_workspace() {
    use reqwest::Method as M;
    let t = setup().await;
    // Gmail is fine as the contact address, never as the workspace domain.
    let (token, _) = draft_with(&t, "grace.u@gmail.com", json!({"choice": "none"})).await;
    for (body, code) in [
        (json!({"choice": "no_email", "domain": "gmail.com"}), "free_mail"),
        (json!({"choice": "no_email", "domain": "not a domain"}), "invalid_domain"),
        (json!({"choice": "no_email", "domain": "fllare.test"}), "domain_taken"),
        (json!({"choice": "no_email", "domain": "acme-b.co", "localPart": "postmaster"}), "reserved_local_part"),
        (json!({"choice": "maybe"}), "choice_required"),
    ] {
        assert_eq!(code_of(&t.s(M::PUT, "/api/v1/signup/draft/domain", &token, Some(body.clone())).await.1), code, "{body}");
    }
    let (_, v, _) = t.s(M::PUT, "/api/v1/signup/draft/domain", &token, Some(json!({"choice": "no_email", "domain": "https://www.Acme-B.co/"}))).await;
    assert_eq!((v["domain"].as_str(), v["localPart"].as_str(), v["mailbox"].as_str()), (Some("acme-b.co"), Some("grace"), Some("grace@acme-b.co")), "the name defaults from the person's name");

    let owner = pending_workspace(&t, "ama@outlook.com", "acme-c.co", "ama").await;
    let (_, ob) = t.get("/api/v1/onboarding", &owner).await;
    assert_eq!((ob["claim"]["pending"].as_bool(), ob["claim"]["daysLeft"].as_i64()), (Some(true), Some(14)), "{ob}");
    // Locked until proven: adding people, mail apps, mail outside the workspace.
    let (s, v) = t.send(M::POST, "/api/v1/admin/invites", &owner, json!({"people": [{"email": "ben@acme-c.co"}]})).await;
    assert_eq!((s, code_of(&v)), (403, "domain_unproven"));
    let (s, v) = t.send(M::POST, "/api/v1/admin/users", &owner, json!({"localPart": "ben"})).await;
    assert_eq!((s, code_of(&v)), (403, "domain_unproven"));
    assert!(!t.exists("ben@acme-c.co"));
    let (s, v) = t.send(M::POST, "/api/v1/account/app-passwords", &owner, json!({"name": "Phone", "password": OWNER_PW})).await;
    assert_eq!((s, code_of(&v)), (403, "domain_unproven"));
    let mail = |to: &str| json!({"using": [], "methodCalls": [
        ["Email/set", {"create": {"m": {"to": [{"email": to}], "subject": "hi"}}}, "0"],
        ["EmailSubmission/set", {"create": {"s": {"identityId": "x", "emailId": "#m"}}}, "1"]]});
    let (s, v) = t.send(M::POST, "/jmap/", &owner, mail("someone@elsewhere.com")).await;
    assert_eq!((s, code_of(&v)), (403, "domain_unproven"));
    let (s, v) = t.send(M::POST, "/jmap/", &owner, mail("ama@acme-c.co")).await;
    assert_eq!(s, 200, "mail inside the workspace works: {v}");
    let opaque = json!({"using": [], "methodCalls": [["EmailSubmission/set", {"create": {"s": {"identityId": "x", "emailId": "existing"}}}, "0"]]});
    assert_eq!(t.send(M::POST, "/jmap/", &owner, opaque).await.0, 403, "unknown recipients count as outside");
    // Both addresses sign in.
    let (s, v, _) = t.login("AMA@outlook.com", OWNER_PW).await;
    assert_eq!((s, v["username"].as_str()), (200, Some("ama@acme-c.co")), "{v}");
    assert_eq!(t.login("ama@acme-c.co", OWNER_PW).await.0, 200);
    assert_eq!(fllare_gateway::signup::contact_of(&t.state.db, "ama@acme-c.co").as_deref(), Some("ama@outlook.com"));

    // The DNS record proves it: everything unlocks.
    t.dns.publish("_fllare-verify.acme-c.co", &format!("fllare-verification={}", row_token(&t, "acme-c.co")));
    let (s, v) = t.send(M::POST, "/api/v1/admin/domains/acme-c.co/check", &owner, json!({})).await;
    assert_eq!((s, v["verified"].as_bool()), (200, Some(true)), "{v}");
    let ws = fllare_gateway::workspaces::by_primary(&t.state.db, "acme-c.co").unwrap().unwrap();
    assert_eq!((ws.domain_proof.as_deref(), ws.claim_expires_at), (Some("dns"), None));
    let (s, v) = t.send(M::POST, "/api/v1/admin/invites", &owner, json!({"people": [{"email": "ben@acme-c.co"}]})).await;
    assert_eq!((s, v["results"][0]["status"].as_str()), (200, Some("invited")), "{v}");
    assert_eq!(t.send(M::POST, "/jmap/", &owner, mail("someone@elsewhere.com")).await.0, 200);
}

#[tokio::test]
async fn a_work_address_other_than_the_contact_needs_its_own_code() {
    use reqwest::Method as M;
    let t = setup().await;
    let (token, v) = draft_with(&t, "grace.u@gmail.com", json!({"choice": "email", "workEmail": "grace@work-a.co"})).await;
    assert_eq!((v["step"].as_str(), v["work"]["needed"].as_bool(), v["work"]["verified"].as_bool()), (Some("verify"), Some(true), Some(false)), "{v}");
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/create", &token, Some(create_body())).await;
    assert_eq!((s, code_of(&v)), (403, "work_not_verified"));
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/code", &token, Some(json!({"target": "work"}))).await;
    assert_eq!(s, 200, "{v}");
    let code = t.last_code("grace@work-a.co");
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/verify", &token, Some(json!({"target": "work", "code": code}))).await;
    assert_eq!((s, v["step"].as_str(), v["proof"].as_str()), (200, Some("secure"), Some("email")), "{v}");
    let (s, v, c) = t.s(M::POST, "/api/v1/signup/create", &token, Some(create_body())).await;
    assert_eq!((s, v["username"].as_str()), (201, Some("grace@work-a.co")), "{v}");
    let ws = fllare_gateway::workspaces::by_primary(&t.state.db, "work-a.co").unwrap().unwrap();
    assert_eq!((ws.domain_proof.as_deref(), ws.contact_email.as_deref()), (Some("email"), Some("grace.u@gmail.com")));
    // Proven by email: nothing is locked.
    let (s, _) = t.send(M::POST, "/api/v1/admin/invites", &c.unwrap(), json!({"people": [{"email": "ben@work-a.co"}]})).await;
    assert_eq!(s, 200);
}

#[tokio::test]
async fn the_first_to_prove_an_unproven_domain_wins() {
    use reqwest::Method as M;
    let t = setup().await;
    let squatter = pending_workspace(&t, "first@outlook.com", "contested.co", "boss").await;
    // A contact address on a pending domain cannot receive codes from here.
    let (s, v, _) = t.req(M::POST, "/api/v1/signup/start", None, None, Some(about("x@contested.co"))).await;
    assert_eq!((s, code_of(&v)), (409, "domain_pending"));
    // The real owner signs up for the same domain: they must prove it by DNS before creating.
    let (token, v) = draft_with(&t, "real.owner@gmail.com", json!({"choice": "no_email", "domain": "contested.co", "localPart": "owner"})).await;
    assert_eq!((v["step"].as_str(), v["contested"].as_bool()), (Some("prove"), Some(true)), "{v}");
    let rec = v["dnsRecord"].clone();
    assert_eq!(rec["name"], "_fllare-verify.contested.co");
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/create", &token, Some(create_body())).await;
    assert_eq!((s, code_of(&v)), (409, "domain_contested"));
    let (_, v, _) = t.s(M::POST, "/api/v1/signup/domain/check", &token, None).await;
    assert_eq!(v["dnsStatus"], "missing");
    t.dns.publish("_fllare-verify.contested.co", rec["value"].as_str().unwrap());
    let (_, v, _) = t.s(M::POST, "/api/v1/signup/domain/check", &token, None).await;
    assert_eq!((v["dnsStatus"].as_str(), v["step"].as_str(), v["proof"].as_str()), (Some("ok"), Some("secure"), Some("dns")), "{v}");
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/create", &token, Some(create_body())).await;
    assert_eq!(s, 201, "{v}");
    // The unproven claim is gone, with its mailbox; its owner was told.
    assert!(!t.exists("boss@contested.co"));
    assert!(t.exists("owner@contested.co"));
    let ws = fllare_gateway::workspaces::by_primary(&t.state.db, "contested.co").unwrap().unwrap();
    assert_eq!((ws.owner.as_str(), ws.domain_proof.as_deref()), ("owner@contested.co", Some("dns")));
    assert!(fllare_gateway::domains_setup::get_row(&t.state.db, "contested.co").unwrap().unwrap().verified_at.is_some());
    assert_eq!(t.get("/api/v1/onboarding", &squatter).await.0, 401, "the loser's sessions ended");
    assert!(t.world.lock().unwrap().sent.iter().any(|(_, m)| m["to"][0]["email"] == "first@outlook.com" && m["subject"].as_str().unwrap_or("").contains("released")));

    // The other way round: the first claimant proves first, the challenger's check then fails.
    let first = pending_workspace(&t, "a1@outlook.com", "race.co", "a1").await;
    let (token, _) = draft_with(&t, "b1@gmail.com", json!({"choice": "no_email", "domain": "race.co"})).await;
    t.dns.publish("_fllare-verify.race.co", &format!("fllare-verification={}", row_token(&t, "race.co")));
    assert_eq!(t.send(M::POST, "/api/v1/admin/domains/race.co/check", &first, json!({})).await.0, 200);
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/domain/check", &token, None).await;
    assert_eq!((s, code_of(&v)), (409, "domain_taken"));
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/create", &token, Some(create_body())).await;
    assert_eq!((s, code_of(&v)), (409, "domain_taken"));
}

#[tokio::test]
async fn unproven_claims_expire_after_fourteen_days_and_reopen_when_proven() {
    let t = setup().await;
    let owner = pending_workspace(&t, "late@outlook.com", "slow.co", "late").await;
    let now = fllare_gateway::db::now();
    assert_eq!(fllare_gateway::signup::expire_claims(&t.state, now + 13 * 86_400).await, 0, "not yet");
    assert_eq!(fllare_gateway::signup::expire_claims(&t.state, now + 15 * 86_400).await, 1);
    assert_eq!(fllare_gateway::signup::expire_claims(&t.state, now + 16 * 86_400).await, 0, "only once");
    assert_eq!(t.get("/api/v1/onboarding", &owner).await.0, 401, "sessions ended");
    let (s, v, _) = t.login("late@slow.co", OWNER_PW).await;
    assert_eq!((s, code_of(&v)), (403, "claim_expired"));
    assert!(t.exists("late@slow.co"), "nothing is deleted");
    // Publishing the record later reopens it (the domain worker keeps checking).
    t.dns.publish("_fllare-verify.slow.co", &format!("fllare-verification={}", row_token(&t, "slow.co")));
    let row = fllare_gateway::domains_setup::get_row(&t.state.db, "slow.co").unwrap().unwrap();
    fllare_gateway::domains_setup::run_check(&t.state, &row).await.unwrap();
    let (s, v, _) = t.login("late@slow.co", OWNER_PW).await;
    assert_eq!(s, 200, "{v}");
    // Operators can extend a claim instead.
    pending_workspace(&t, "x@outlook.com", "ext.co", "x").await;
    fllare_gateway::signup::expire_claims(&t.state, now + 15 * 86_400).await;
    let ws = fllare_gateway::workspaces::by_primary(&t.state.db, "ext.co").unwrap().unwrap();
    assert!(ws.claim_expired());
    assert!(fllare_gateway::workspaces::extend_claim(&t.state.db, &ws.id, now + 30 * 86_400).unwrap());
    assert_eq!(t.login("x@ext.co", OWNER_PW).await.0, 200);
}

#[tokio::test]
async fn a_signup_without_a_domain_is_saved_and_resumed_from_an_emailed_link() {
    use reqwest::Method as M;
    let t = setup().await;
    let (token, v) = draft_with(&t, "nodomain@gmail.com", json!({"choice": "none"})).await;
    assert_eq!(v["step"], "no_domain");
    let (_, cfg, _) = t.req(M::GET, "/api/v1/signup/config", None, None, None).await;
    assert!(cfg["noDomain"]["registrars"].as_array().unwrap().len() >= 5);
    assert_eq!((cfg["noDomain"]["purchase"].clone(), cfg["noDomain"]["temporaryAddress"].clone()), (Value::Null, Value::Null));
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/create", &token, Some(create_body())).await;
    assert!(matches!((s, code_of(&v)), (403, "not_verified") | (422, "domain_required")), "{s} {v}");
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/resume-link", &token, None).await;
    assert_eq!((s, v["sentTo"].as_str()), (200, Some("nodomain@gmail.com")), "{v}");
    let link = {
        let w = t.world.lock().unwrap();
        let (_, m) = w.sent.iter().rev().find(|(_, m)| m["to"][0]["email"] == "nodomain@gmail.com").unwrap();
        let text = m["bodyValues"]["1"]["value"].as_str().unwrap().to_string();
        text.split_whitespace().find(|x| x.contains("#resume=")).unwrap().to_string()
    };
    assert!(link.starts_with("https://app.fllare.example/signup#resume="), "{link}");
    let rt = link.split("#resume=").nth(1).unwrap();
    let (s, v, _) = t.req(M::POST, "/api/v1/signup/resume", None, None, Some(json!({"token": rt}))).await;
    assert_eq!(s, 200, "{v}");
    let fresh = v["token"].as_str().unwrap().to_string();
    assert_eq!(v["draft"]["company"]["companyName"], "Acme Corp", "progress kept");
    assert_eq!(t.s(M::GET, "/api/v1/signup/draft", &token, None).await.0, 404, "the old token stops working");
    let (s, v, _) = t.req(M::POST, "/api/v1/signup/resume", None, None, Some(json!({"token": rt}))).await;
    assert_eq!((s, code_of(&v)), (404, "invalid_resume"), "the link works once");
    // They come back with a domain and finish.
    let (_, v, _) = t.s(M::PUT, "/api/v1/signup/draft/domain", &fresh, Some(json!({"choice": "no_email", "domain": "fresh-co.co"}))).await;
    assert_eq!(v["step"], "verify", "{v}");
    assert_eq!(t.s(M::POST, "/api/v1/signup/code", &fresh, None).await.0, 200);
    let code = t.last_code("nodomain@gmail.com");
    let (_, v, _) = t.s(M::POST, "/api/v1/signup/verify", &fresh, Some(json!({"code": code}))).await;
    assert_eq!(v["step"], "secure", "{v}");
    let (s, v, _) = t.s(M::POST, "/api/v1/signup/create", &fresh, Some(create_body())).await;
    assert_eq!((s, v["username"].as_str()), (201, Some("grace@fresh-co.co")), "{v}");
}

/* ---------------- the Operator API ---------------- */

#[tokio::test]
async fn operator_api_needs_an_operator_with_two_step_sign_in() {
    use reqwest::Method as M;
    let t = setup().await;
    let customer = t.cookie("amara@fllare.test").await;
    // Not an operator, or a wrong password: the same answer.
    let (s, v, _) = t.op_login("kwame@fllare.test", PW, "123456").await;
    assert_eq!((s, code_of(&v)), (401, "invalid_credentials"));
    let (s, v, _) = t.op_login("amara@fllare.test", "wrong-password", "123456").await;
    assert_eq!((s, code_of(&v)), (401, "invalid_credentials"));
    // An operator without two-step sign-in must enrol first.
    let (s, v, c) = t.op_login("amara@fllare.test", PW, "").await;
    assert_eq!((s, code_of(&v), c), (403, "two_factor_enrolment_required", None));
    let code = enrol_operator(&t.state, "amara@fllare.test");
    let (s, v, _) = t.op_login("amara@fllare.test", PW, "").await;
    assert_eq!((s, code_of(&v)), (401, "two_factor_required"));
    let wrong = if code == "000000" { "111111" } else { "000000" };
    assert_eq!(t.op_login("amara@fllare.test", PW, wrong).await.0, 401);
    // The CSRF header is required to sign in too.
    let r = t.http.post(format!("{}/op/v1/auth/login", t.op)).json(&json!({"email": "amara@fllare.test", "password": PW, "code": code})).send().await.unwrap();
    assert_eq!(r.status(), 403);
    let (s, v, c) = t.op_login("amara@fllare.test", PW, &code).await;
    assert_eq!((s, v["email"].as_str(), v["idleTimeout"].as_i64()), (200, Some("amara@fllare.test"), Some(1800)), "{v}");
    let set = c.unwrap();
    for part in ["__Host-fllare_op=", "Path=/", "HttpOnly", "Secure", "SameSite=Strict"] {
        assert!(set.contains(part), "{part} in {set}");
    }
    let op = set.split(';').next().unwrap().to_string();
    let (s, v) = t.op(M::GET, "/op/v1/auth/me", &op, None).await;
    assert_eq!((s, v["email"].as_str()), (200, Some("amara@fllare.test")));

    // Writes need the CSRF header.
    let r = t.http.put(format!("{}/op/v1/settings/signup-mode", t.op)).header("cookie", &op).json(&json!({"mode": "closed"})).send().await.unwrap();
    assert_eq!(r.status(), 403);
    // Customer sessions mean nothing here (an operator's or a workspace admin's).
    let grace = sign_up(&t, "grace@acmecorp.co").await;
    for c in [&customer, &grace] {
        let (s, v) = t.op(M::GET, "/op/v1/overview", c, None).await;
        assert_eq!((s, code_of(&v)), (401, "not_signed_in"));
    }
    // The operator cookie means nothing on the public listener, and the Operator API is not mounted there.
    let r = t.http.get(format!("{}/api/v1/admin/me", t.gw)).header("cookie", &op).send().await.unwrap();
    assert_eq!(r.status(), 401);
    let r = t.http.get(format!("{}/op/v1/overview", t.gw)).header("cookie", &op).send().await.unwrap();
    assert_ne!(r.status(), 200);
    let r = t.http.get(format!("{}/api/v1/operator/workspaces", t.gw)).header("cookie", &customer).send().await.unwrap();
    assert_eq!(r.status(), 404, "the old operator endpoints are gone");

    // CORS and the Origin check: only the admin app.
    let r = t.http.request(M::OPTIONS, format!("{}/op/v1/overview", t.op)).header("origin", ADMIN_ORIGIN).header("access-control-request-method", "GET").send().await.unwrap();
    assert_eq!(r.headers().get("access-control-allow-origin").and_then(|v| v.to_str().ok()), Some(ADMIN_ORIGIN));
    assert_eq!(r.headers().get("access-control-allow-credentials").and_then(|v| v.to_str().ok()), Some("true"));
    let r = t.http.request(M::OPTIONS, format!("{}/op/v1/overview", t.op)).header("origin", "https://evil.example").header("access-control-request-method", "GET").send().await.unwrap();
    assert!(r.headers().get("access-control-allow-origin").and_then(|v| v.to_str().ok()).is_none_or(|o| o == ADMIN_ORIGIN), "never another origin");
    let r = t.http.get(format!("{}/op/v1/overview", t.op)).header("cookie", &op).header("origin", "https://evil.example").send().await.unwrap();
    assert_eq!(r.status(), 403);
    let r = t.http.get(format!("{}/op/v1/auth/me", t.op)).header("cookie", &op).header("origin", ADMIN_ORIGIN).send().await.unwrap();
    assert_eq!(r.status(), 200);

    // Idle for more than 30 minutes: signed out.
    t.state.operator.sessions.backdate_all_for_tests(31 * 60);
    let (s, v) = t.op(M::GET, "/op/v1/auth/me", &op, None).await;
    assert_eq!((s, code_of(&v)), (401, "session_expired"));
    // Turning two-step sign-in off ends operator sessions too.
    let code = enrol_operator(&t.state, "amara@fllare.test");
    let op = t.op_login("amara@fllare.test", PW, &code).await.2.unwrap().split(';').next().unwrap().to_string();
    t.state.db.mfa_clear("amara@fllare.test").unwrap();
    assert_eq!(t.op(M::GET, "/op/v1/auth/me", &op, None).await.0, 401);
    let op = t.operator().await;
    let (s, _) = t.op(M::POST, "/op/v1/auth/logout", &op, None).await;
    assert_eq!(s, 204);
    assert_eq!(t.op(M::GET, "/op/v1/auth/me", &op, None).await.0, 401);

    // Everything above is in the platform audit trail, not in a workspace's.
    let op = t.operator().await;
    let (_, a) = t.op(M::GET, "/op/v1/audit?action=auth.login", &op, None).await;
    let results: Vec<&str> = a["events"].as_array().unwrap().iter().map(|e| e["result"].as_str().unwrap()).collect();
    for r in ["not_operator", "invalid_credentials", "two_factor_enrolment_required", "two_factor_required", "invalid_code", "ok"] {
        assert!(results.contains(&r), "{r} in {results:?}");
    }
    let (_, a) = t.op(M::GET, "/op/v1/audit?includeRequests=true&action=request", &op, None).await;
    let e = &a["events"][0];
    assert!(e["target"].as_str().unwrap().starts_with("GET /op/v1/"), "{e}");
    assert_eq!(e["operator"], "amara@fllare.test");
    let r = t.http.get(format!("{}/op/v1/audit.csv", t.op)).header("cookie", &op).send().await.unwrap();
    assert!(r.headers()["content-type"].to_str().unwrap().starts_with("text/csv"));
    assert!(r.text().await.unwrap().starts_with("id,at,operator,role,ip,action,target_type,target,result,reason,detail,before,after,request_id"));
    let (_, w) = t.get("/api/v1/admin/audit?limit=200", &customer).await;
    assert!(!w["events"].to_string().contains("auth.login\",\"result\":\"two_factor"), "workspace audit stays separate");
}

#[tokio::test]
async fn operator_api_overview_and_signups() {
    use reqwest::Method as M;
    let t = setup().await;
    let op = t.operator().await;
    let (s, before) = t.op(M::GET, "/op/v1/overview", &op, None).await;
    assert_eq!(s, 200, "{before}");
    let n = |v: &Value, id: &str| v["funnel"].as_array().unwrap().iter().find(|f| f["id"] == id).unwrap()["count"].as_u64().unwrap();
    assert_eq!(before["engine"], Value::Null);
    sign_up(&t, "grace@acmecorp.co").await;
    // One abandoned (no activity for three days), one in progress.
    let (tok, _) = draft_with(&t, "left@gmail.com", json!({"choice": "none"})).await;
    t.state.db.exec_for_tests("UPDATE signup_drafts SET updated_at = updated_at - 259200 WHERE email = 'left@gmail.com'").unwrap();
    let (_, _, _) = t.req(M::POST, "/api/v1/signup/start", None, None, Some(about("busy@outlook.com"))).await;
    let (_, after) = t.op(M::GET, "/op/v1/overview", &op, None).await;
    assert_eq!(after["signups"]["today"].as_u64().unwrap(), before["signups"]["today"].as_u64().unwrap() + 3, "{after}");
    assert_eq!(n(&after, "workspace_created"), n(&before, "workspace_created") + 1);
    assert_eq!(n(&after, "domain_proven"), n(&before, "domain_proven") + 1, "proven by the work-address code");
    assert!(after["mailboxes"].as_u64().unwrap() >= 3);
    assert!(after["alerts"].is_array());
    assert_eq!(after["signups"]["perDay"].as_array().unwrap().len(), 30);

    let (_, list) = t.op(M::GET, "/op/v1/signups", &op, None).await;
    let st = |c: &str| list["signups"].as_array().unwrap().iter().find(|r| r["contact"] == c).unwrap().clone();
    assert_eq!((st("left@gmail.com")["status"].as_str(), st("left@gmail.com")["step"].as_str(), st("left@gmail.com")["domainChoice"].as_str()), (Some("abandoned"), Some("no_domain"), Some("none")));
    assert_eq!(st("busy@outlook.com")["status"], "in_progress");
    assert_eq!(st("grace@acmecorp.co")["status"], "completed");
    assert!(st("left@gmail.com").get("ip").is_none(), "IP addresses are kept for abuse handling only, never shown");
    assert_eq!(st("left@gmail.com")["company"]["companyName"], "Acme Corp");
    let (_, f) = t.op(M::GET, "/op/v1/signups?status=abandoned", &op, None).await;
    assert_eq!(f["total"], 1);
    let (_, f) = t.op(M::GET, "/op/v1/signups?q=OUTLOOK", &op, None).await;
    assert_eq!(f["total"], 1);
    let (_, f) = t.op(M::GET, "/op/v1/signups?choice=email", &op, None).await;
    assert_eq!(f["total"], 1);
    let r = t.http.get(format!("{}/op/v1/signups.csv?status=abandoned", t.op)).header("cookie", &op).send().await.unwrap();
    let csv = r.text().await.unwrap();
    assert!(csv.lines().count() == 2 && csv.contains("left@gmail.com"), "{csv}");
    let id = st("left@gmail.com")["id"].as_str().unwrap().to_string();
    let (s, d) = t.op(M::GET, &format!("/op/v1/signups/{id}"), &op, None).await;
    assert_eq!(s, 200);
    assert!(d["events"].as_array().unwrap().iter().any(|e| e["action"] == "signup.start"));

    // Resend: a fresh link to continue, by email; the old browser's draft still works until it is used.
    let (s, v) = t.op(M::POST, &format!("/op/v1/signups/{id}/resend"), &op, None).await;
    assert_eq!((s, v["sentTo"].as_str()), (200, Some("left@gmail.com")), "{v}");
    assert!(t.world.lock().unwrap().sent.iter().any(|(_, m)| m["to"][0]["email"] == "left@gmail.com" && m["bodyValues"]["1"]["value"].as_str().unwrap().contains("#resume=")));
    assert_eq!(t.s(M::GET, "/api/v1/signup/draft", &tok, None).await.0, 200);
    // Block the address: it cannot start again.
    let (s, _) = t.op(M::POST, &format!("/op/v1/signups/{id}/block"), &op, Some(json!({"kind": "email"}))).await;
    assert_eq!(s, 200);
    let (s, v, _) = t.req(M::POST, "/api/v1/signup/start", None, None, Some(about("left@gmail.com"))).await;
    assert_eq!((s, code_of(&v)), (403, "blocked"));
    let (s, v) = t.op(M::POST, &format!("/op/v1/signups/{id}/block"), &op, Some(json!({"kind": "domain"}))).await;
    assert_eq!((s, code_of(&v)), (422, "free_mail_domain"), "a consumer provider is never blocked whole");
}

#[tokio::test]
async fn operator_api_settings_invites_waitlist_and_blocklist() {
    use reqwest::Method as M;
    let t = setup().await;
    let op = t.operator().await;
    let (_, st) = t.op(M::GET, "/op/v1/settings", &op, None).await;
    assert_eq!((st["signupMode"]["effective"].as_str(), st["operators"][0]["email"].as_str(), st["operators"][0]["twoFactor"].as_bool()), (Some("open"), Some("amara@fllare.test"), Some(true)), "{st}");
    // Invite mode by override: a request without a code joins the waitlist.
    let (s, st) = t.op(M::PUT, "/op/v1/settings/signup-mode", &op, Some(json!({"mode": "invite"}))).await;
    assert_eq!((s, st["signupMode"]["effective"].as_str(), st["signupMode"]["override"].as_str()), (200, Some("invite"), Some("invite")));
    let (s, v, _) = t.req(M::POST, "/api/v1/signup/start", None, None, Some(about("wait@outlook.com"))).await;
    assert_eq!((s, code_of(&v)), (403, "invite_required"));
    let (_, w) = t.op(M::GET, "/op/v1/signups?status=waitlist", &op, None).await;
    assert_eq!((w["total"].as_u64(), w["signups"][0]["contact"].as_str()), (Some(1), Some("wait@outlook.com")));
    let id = w["signups"][0]["id"].as_str().unwrap().to_string();
    let (s, v) = t.op(M::POST, &format!("/op/v1/signups/{id}/approve"), &op, None).await;
    assert_eq!(s, 200, "{v}");
    let code = v["code"].as_str().unwrap().to_string();
    assert!(t.world.lock().unwrap().sent.iter().any(|(_, m)| m["to"][0]["email"] == "wait@outlook.com" && m["bodyValues"]["1"]["value"].as_str().unwrap().contains(&code)));
    let mut a = about("wait@outlook.com");
    a["inviteCode"] = json!(code);
    assert_eq!(t.req(M::POST, "/api/v1/signup/start", None, None, Some(a)).await.0, 201, "the emailed code works");
    let (_, w) = t.op(M::GET, "/op/v1/signups?status=approved", &op, None).await;
    assert_eq!(w["total"], 1);
    // Invite codes: create (optionally emailed), list, revoke.
    let (s, v) = t.op(M::POST, "/op/v1/invites", &op, Some(json!({"note": "pilot", "days": 7, "email": "pilot@outlook.com"}))).await;
    assert_eq!((s, v["delivery"].as_str()), (201, Some("sent")), "{v}");
    let code2 = v["code"].as_str().unwrap().to_string();
    let (_, l) = t.op(M::GET, "/op/v1/invites", &op, None).await;
    let inv = l["invites"].as_array().unwrap().iter().find(|i| i["sentTo"] == "pilot@outlook.com").unwrap().clone();
    assert_eq!(inv["status"], "active");
    let (s, _) = t.op(M::DELETE, &format!("/op/v1/invites/{}", inv["id"].as_str().unwrap()), &op, None).await;
    assert_eq!(s, 204);
    let mut a = about("pilot@outlook.com");
    a["inviteCode"] = json!(code2);
    assert_eq!(code_of(&t.req(M::POST, "/api/v1/signup/start", None, None, Some(a)).await.1), "invalid_invite", "a revoked code stops working");
    let (s, st) = t.op(M::PUT, "/op/v1/settings/signup-mode", &op, Some(json!({"mode": null}))).await;
    assert_eq!((s, st["signupMode"]["effective"].as_str()), (200, Some("open")));

    // Blocklist and the consumer-mail list, overriding the defaults.
    let (s, _) = t.op(M::POST, "/op/v1/blocklist", &op, Some(json!({"kind": "free_mail", "value": "mailbox-provider.co", "note": "consumer"}))).await;
    assert_eq!(s, 201);
    let (s, _) = t.op(M::POST, "/op/v1/blocklist", &op, Some(json!({"kind": "domain", "value": "spammy.co"}))).await;
    assert_eq!(s, 201);
    assert_eq!(t.op(M::POST, "/op/v1/blocklist", &op, Some(json!({"kind": "nope", "value": "x.co"}))).await.0, 422);
    let (tok, _) = draft_with(&t, "x@outlook.com", json!({"choice": "none"})).await;
    let (s, v, _) = t.s(M::PUT, "/api/v1/signup/draft/domain", &tok, Some(json!({"choice": "no_email", "domain": "mailbox-provider.co"}))).await;
    assert_eq!((s, code_of(&v)), (422, "free_mail"), "the added provider counts as free mail at once");
    let (s, v, _) = t.s(M::PUT, "/api/v1/signup/draft/domain", &tok, Some(json!({"choice": "no_email", "domain": "spammy.co"}))).await;
    assert_eq!((s, code_of(&v)), (403, "blocked"));
    let (_, b) = t.op(M::GET, "/op/v1/blocklist", &op, None).await;
    assert_eq!(b["entries"].as_array().unwrap().len(), 2);
    assert!(b["freeMailDefaults"].as_array().unwrap().iter().any(|d| d == "gmail.com"));
    assert_eq!(t.op(M::DELETE, "/op/v1/blocklist/free_mail/mailbox-provider.co", &op, None).await.0, 204);
    let (s, _, _) = t.s(M::PUT, "/api/v1/signup/draft/domain", &tok, Some(json!({"choice": "no_email", "domain": "mailbox-provider.co"}))).await;
    assert_eq!(s, 200, "removing the entry takes effect at once");
    let (_, a) = t.op(M::GET, "/op/v1/audit?action=blocklist", &op, None).await;
    assert_eq!(a["events"].as_array().unwrap().len(), 4, "{a}");
}

#[tokio::test]
async fn operator_api_workspace_detail_and_actions() {
    use reqwest::Method as M;
    let t = setup().await;
    let grace = sign_up(&t, "grace@acmecorp.co").await;
    let (s, _) = t.send(M::POST, "/api/v1/admin/invites", &grace, json!({"people": [{"email": "ada@acmecorp.co"}]})).await;
    assert_eq!(s, 200);
    let op = t.operator().await;
    let id = fllare_gateway::workspaces::by_primary(&t.state.db, "acmecorp.co").unwrap().unwrap().id;
    let (s, d) = t.op(M::GET, &format!("/op/v1/workspaces/{id}"), &op, None).await;
    assert_eq!(s, 200, "{d}");
    assert_eq!((d["users"].as_u64(), d["profile"]["industry"].as_str(), d["signup"]["contact"].as_str()), (Some(2), Some("Technology"), Some("grace@acmecorp.co")));
    assert_eq!(d["domains"][0]["domain"], "acmecorp.co");
    let people: Vec<&str> = d["people"].as_array().unwrap().iter().map(|p| p["email"].as_str().unwrap()).collect();
    assert_eq!(people.len(), 2);
    assert!(d["people"].as_array().unwrap().iter().any(|p| p["email"] == "grace@acmecorp.co" && p["role"] == "owner"));
    // Notes (internal) and the timeline.
    assert_eq!(t.op(M::POST, &format!("/op/v1/workspaces/{id}/notes"), &op, Some(json!({"text": ""}))).await.0, 422);
    let (s, n) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/notes"), &op, Some(json!({"text": "Called the owner about DNS."}))).await;
    assert_eq!((s, n["notes"][0]["author"].as_str()), (201, Some("amara@fllare.test")));
    let (_, tl) = t.op(M::GET, &format!("/op/v1/workspaces/{id}/timeline"), &op, None).await;
    let acts: Vec<&str> = tl["events"].as_array().unwrap().iter().map(|e| e["action"].as_str().unwrap()).collect();
    for a in ["signup.create", "domain.proven", "user.invite", "workspace.note", "signup.started"] {
        assert!(acts.contains(&a), "{a} in {acts:?}");
    }
    // Reset the owner's access: a password link to the contact address.
    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/reset-owner-access"), &op, Some(json!({"resetTwoFactor": true}))).await;
    assert_eq!((s, v["sentTo"].as_str(), v["twoFactorReset"].as_bool()), (200, Some("grace@acmecorp.co"), Some(true)), "{v}");
    assert_eq!(t.get("/api/v1/onboarding", &grace).await.0, 401, "the owner's sessions ended");
    let link = {
        let w = t.world.lock().unwrap();
        let (_, m) = w.sent.iter().rev().find(|(_, m)| m["subject"] == "Reset your Fllare access").unwrap();
        m["bodyValues"]["1"]["value"].as_str().unwrap().split_whitespace().find(|x| x.contains("/join#t=")).unwrap().to_string()
    };
    let token = link.split("#t=").nth(1).unwrap();
    let (s, v, _) = t.req(M::POST, "/api/v1/join/accept", None, None, Some(json!({"token": token, "password": "Fresh-copper-kettle-88"}))).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(t.login("grace@acmecorp.co", "Fresh-copper-kettle-88").await.0, 200);
    // Transfer ownership to Ada.
    // Transfer and delete need a second Owner's approval (four eyes): kwame joins the staff as an Owner.
    let (s, v) = t.op(M::POST, "/op/v1/staff", &op, Some(json!({"email": "kwame@fllare.test", "role": "owner"}))).await;
    assert_eq!(s, 201, "{v}");
    let code = enrol_operator(&t.state, "kwame@fllare.test");
    let op2 = t.op_login("kwame@fllare.test", PW, &code).await.2.unwrap().split(';').next().unwrap().to_string();
    let approve = |v: &Value| {
        let a = v["approval"]["id"].as_str().unwrap().to_string();
        let (t, op2) = (&t, op2.clone());
        async move { t.op(M::POST, &format!("/op/v1/approvals/{a}/approve"), &op2, Some(json!({}))).await }
    };
    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/transfer-ownership"), &op, Some(json!({"email": "nobody@acmecorp.co", "reason": "owner left"}))).await;
    assert_eq!((s, code_of(&v)), (422, "not_a_member"));
    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/transfer-ownership"), &op, Some(json!({"email": "ada@acmecorp.co", "reason": "owner left"}))).await;
    assert_eq!((s, v["approval"]["status"].as_str()), (202, Some("pending")), "{v}");
    let (s, v) = approve(&v).await;
    assert_eq!((s, v["approval"]["result"]["owner"].as_str(), v["approval"]["result"]["previousOwner"].as_str()), (200, Some("ada@acmecorp.co"), Some("grace@acmecorp.co")), "{v}");
    let ws = fllare_gateway::workspaces::get(&t.state.db, &id).unwrap().unwrap();
    assert_eq!(fllare_gateway::workspaces::role_in(&t.state, &ws, "grace@acmecorp.co").as_str(), "admin");
    // Soft-delete needs the exact name; sign-in is refused; undelete; delete again and purge after 30 days.
    let r = t.http.delete(format!("{}/op/v1/workspaces/{id}", t.op)).header("cookie", &op).header("x-fllare-op", "1").header("x-fllare-confirm", "acme corp").send().await.unwrap();
    assert_eq!(r.status(), 400);
    let r = t.http.delete(format!("{}/op/v1/workspaces/{id}", t.op)).header("cookie", &op).header("x-fllare-op", "1").header("x-fllare-confirm", "Acme Corp").json(&json!({"reason": "closing"})).send().await.unwrap();
    assert_eq!(r.status(), 202);
    let (s, v) = approve(&r.json::<Value>().await.unwrap()).await;
    assert_eq!((s, v["approval"]["status"].as_str()), (200, Some("approved")), "{v}");
    let (s, v, _) = t.login("grace@acmecorp.co", "Fresh-copper-kettle-88").await;
    assert_eq!((s, code_of(&v)), (403, "workspace_deleted"));
    let (_, l) = t.op(M::GET, "/op/v1/workspaces?status=deleted", &op, None).await;
    assert_eq!(l["total"], 1);
    let csv = t.http.get(format!("{}/op/v1/workspaces.csv?status=deleted", t.op)).header("cookie", &op).send().await.unwrap().text().await.unwrap();
    assert!(csv.starts_with("id,name,domain,proof,") && csv.lines().count() == 2 && csv.contains("acmecorp.co"), "{csv}");
    assert_eq!(t.op(M::POST, &format!("/op/v1/workspaces/{id}/undelete"), &op, None).await.0, 200);
    assert_eq!(t.login("grace@acmecorp.co", "Fresh-copper-kettle-88").await.0, 200);
    let r = t.http.delete(format!("{}/op/v1/workspaces/{id}", t.op)).header("cookie", &op).header("x-fllare-op", "1").header("x-fllare-confirm", "Acme Corp").json(&json!({"reason": "closing again"})).send().await.unwrap();
    assert_eq!(r.status(), 202);
    assert_eq!(approve(&r.json::<Value>().await.unwrap()).await.0, 200);
    let now = fllare_gateway::db::now();
    assert_eq!(fllare_gateway::operator_api::tenants::purge_deleted(&t.state, now + 29 * 86_400).await.unwrap(), 0, "kept for 30 days");
    assert_eq!(fllare_gateway::operator_api::tenants::purge_deleted(&t.state, now + 31 * 86_400).await.unwrap(), 1);
    assert!(fllare_gateway::workspaces::get(&t.state.db, &id).unwrap().is_none());
    assert!(!t.exists("grace@acmecorp.co") && !t.exists("ada@acmecorp.co"), "mailboxes purged");
    let (_, a) = t.op(M::GET, "/op/v1/audit?action=workspace", &op, None).await;
    let acts: Vec<&str> = a["events"].as_array().unwrap().iter().map(|e| e["action"].as_str().unwrap()).collect();
    for x in ["workspace.purge", "workspace.delete", "workspace.undelete", "workspace.transfer_ownership", "workspace.reset_owner_access", "workspace.note"] {
        assert!(acts.contains(&x), "{x} in {acts:?}");
    }
    // The server's own workspace cannot be deleted from here.
    let dev = fllare_gateway::workspaces::by_primary(&t.state.db, "fllare.test").unwrap().unwrap();
    let r = t.http.delete(format!("{}/op/v1/workspaces/{}", t.op, dev.id)).header("cookie", &op).header("x-fllare-op", "1").header("x-fllare-confirm", "Fllare dev").send().await.unwrap();
    assert_eq!(r.status(), 400);
}

#[tokio::test]
async fn operator_api_extends_claims_and_reports_system_health() {
    use reqwest::Method as M;
    let t = setup().await;
    pending_workspace(&t, "late@outlook.com", "slow.co", "late").await;
    let op = t.operator().await;
    let ws = fllare_gateway::workspaces::by_primary(&t.state.db, "slow.co").unwrap().unwrap();
    let (_, l) = t.op(M::GET, "/op/v1/workspaces?status=pending", &op, None).await;
    assert_eq!((l["total"].as_u64(), l["workspaces"][0]["domain"]["proof"].as_str()), (Some(1), Some("pending")));
    fllare_gateway::signup::expire_claims(&t.state, fllare_gateway::db::now() + 15 * 86_400).await;
    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{}/restore", ws.id), &op, None).await;
    assert_eq!((s, code_of(&v)), (409, "claim_expired"), "a lapsed claim is extended, not restored");
    assert_eq!(t.op(M::POST, &format!("/op/v1/workspaces/{}/extend-claim", ws.id), &op, Some(json!({"days": 99}))).await.0, 422);
    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{}/extend-claim", ws.id), &op, Some(json!({"days": 7}))).await;
    assert_eq!((s, v["workspace"]["status"].as_str()), (200, Some("active")), "{v}");
    assert_eq!(t.login("late@slow.co", OWNER_PW).await.0, 200);

    // System health: engine pin against the running digest, jobs, restore test and contract suite results.
    std::fs::write(t.status_dir.join("restore_test.json"), r#"{"ok":true,"at":"2026-12-01T00:40:00Z","seconds":9}"#).unwrap();
    fllare_gateway::operator_api::job_ran(&t.state.db, "maintenance", Ok(()));
    fllare_gateway::operator_api::job_ran(&t.state.db, "purge", Err("disk full".into()));
    let (s, h) = t.op(M::GET, "/op/v1/system", &op, None).await;
    assert_eq!(s, 200, "{h}");
    assert_eq!((h["engine"]["pinnedVersion"].as_str(), h["engine"]["matchesPin"].as_bool()), (Some("v1.2.1"), Some(true)), "{}", h["engine"]);
    assert_eq!((h["restoreTest"]["available"].as_bool(), h["restoreTest"]["ok"].as_bool()), (Some(true), Some(true)));
    assert_eq!(h["contractSuite"]["available"], false);
    let job = |id: &str| h["jobs"].as_array().unwrap().iter().find(|j| j["id"] == id).unwrap().clone();
    assert_eq!((job("maintenance")["status"].as_str(), job("purge")["status"].as_str(), job("dmarc")["status"].as_str()), (Some("ok"), Some("failing"), Some("not_run")));
    let (_, o) = t.op(M::GET, "/op/v1/overview", &op, None).await;
    assert!(o["alerts"].as_array().unwrap().iter().any(|a| a["kind"] == "job"), "{}", o["alerts"]);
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
