//! Operator API v2: staff and roles (every route × every role), four-eyes approvals, the audit trail's
//! before/after values and retention, People and Domains, the queue, delivery events and bounces,
//! suppressions and sending limits enforced on sends, DNS blocklists with a scripted resolver,
//! complaints, abuse cases (manual and from the abuse mailbox), incidents, jobs, engine and backups.
//! Against a stateful mock of the engine's JMAP management API.

use std::{
    collections::HashMap,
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
use hmac::{Hmac, Mac};
use reqwest::Method as M;
use serde_json::{json, Value};
use sha2::Sha256;
use tokio::net::TcpListener;

const PW: &str = "fllare-dev-1";
const OWNER_PW: &str = "Blue-harbour-lantern-42";
const EVENTS_SECRET: &str = "test-engine-events-secret-0123456789abcdef";
const ADMIN_ORIGIN: &str = "http://admin.fllare.test:5180";

/* ---------------- mock engine ---------------- */

#[derive(Clone)]
struct Acct {
    id: String,
    email: String,
    password: String,
    kind: &'static str,
}

#[derive(Default)]
struct World {
    domains: Vec<(String, String)>,
    accounts: Vec<Acct>,
    sent: Vec<(String, Value)>,
    /// Existing emails people can submit by id: id → to.
    emails: HashMap<String, Vec<String>>,
    queue: Vec<Value>,
    arf: Vec<Value>,
    webhooks: Vec<Value>,
    reloads: u32,
    /// The abuse mailbox's messages (with `keywords`).
    abuse: Vec<Value>,
    next: u32,
}
type Shared = Arc<Mutex<World>>;

fn basic(user: &str, pw: &str) -> String {
    format!("Basic {}", STANDARD.encode(format!("{user}:{pw}")))
}

fn acct(id: &str, email: &str) -> Acct {
    Acct { id: id.into(), email: email.into(), password: PW.into(), kind: "User" }
}

fn ids_of(args: &Value) -> Option<Vec<String>> {
    args.get("ids").and_then(Value::as_array).map(|v| v.iter().map(|x| x.as_str().unwrap().to_string()).collect())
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
            ("x:Domain/get", None) => json!({"list": w.domains.iter().map(|(i, n)| json!({"id": i, "name": n, "dnsZoneFile": ""})).collect::<Vec<_>>()}),
            ("x:Domain/set", None) => {
                let mut r = json!({});
                for (k, v) in args.get("create").and_then(Value::as_object).into_iter().flatten() {
                    w.next += 1;
                    let id = format!("dom{}", w.next);
                    w.domains.push((id.clone(), v["name"].as_str().unwrap().to_string()));
                    r["created"][k] = json!({"id": id});
                }
                r
            }
            ("x:Account/query", None) => json!({"ids": w.accounts.iter().map(|a| a.id.clone()).collect::<Vec<_>>()}),
            ("x:Account/get", None) => {
                let ids = ids_of(args);
                json!({"list": w.accounts.iter().filter(|a| ids.as_ref().is_none_or(|l| l.contains(&a.id))).map(|a| json!({
                    "id": a.id, "@type": a.kind, "name": a.email.split('@').next().unwrap(), "emailAddress": a.email,
                    "roles": {"@type": "User"}, "quotas": {}, "aliases": {}, "memberGroupIds": {},
                    "credentials": {"0": {"@type": "Password", "secret": "****", "allowedIps": {}}}
                })).collect::<Vec<_>>()})
            }
            ("x:Account/set", None) => {
                let mut r = json!({});
                for (k, u) in args.get("create").and_then(Value::as_object).into_iter().flatten() {
                    let dom = w.domains.iter().find(|(i, _)| Some(i.as_str()) == u["domainId"].as_str()).map(|(_, n)| n.clone()).unwrap_or_default();
                    let email = format!("{}@{dom}", u["name"].as_str().unwrap());
                    w.next += 1;
                    let id = format!("a{}", w.next);
                    let mut a = acct(&id, &email);
                    a.password = u["credentials"]["0"]["secret"].as_str().unwrap_or("").to_string();
                    w.accounts.push(a);
                    r["created"][k] = json!({"id": id});
                }
                for (id, patch) in args.get("update").and_then(Value::as_object).into_iter().flatten() {
                    if let Some(a) = w.accounts.iter_mut().find(|a| &a.id == id) {
                        if let Some(p) = patch.get("credentials/0/secret").and_then(Value::as_str) {
                            a.password = p.to_string();
                        }
                    }
                    r["updated"][id] = Value::Null;
                }
                r
            }
            // The outbound queue.
            ("x:QueuedMessage/query", None) => json!({"ids": w.queue.iter().map(|m| m["id"].clone()).collect::<Vec<_>>(), "total": w.queue.len()}),
            ("x:QueuedMessage/get", None) => {
                let ids = args.get("ids").and_then(Value::as_array).map(|v| v.iter().map(|x| x.as_str().unwrap().to_string()).collect::<Vec<_>>());
                json!({"list": w.queue.iter().filter(|m| ids.as_ref().is_none_or(|l| l.iter().any(|i| m["id"] == i.as_str()))).cloned().collect::<Vec<_>>()})
            }
            ("x:QueuedMessage/set", None) => {
                let mut r = json!({});
                for (id, patch) in args.get("update").and_then(Value::as_object).into_iter().flatten() {
                    if let Some(m) = w.queue.iter_mut().find(|m| m["id"] == id.as_str()) {
                        m["nextRetry"] = patch["nextRetry"].clone();
                        r["updated"][id] = Value::Null;
                    } else {
                        r["notUpdated"][id] = json!({"type": "notFound"});
                    }
                }
                for id in args.get("destroy").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
                    // The engine refuses while it is delivering (recorded from v1.2.1).
                    if w.queue.iter().any(|m| m["id"] == id && m["busy"] == true) {
                        r["notDestroyed"][id] = json!({"type": "forbidden", "description": "The message is being delivered or modified, retry later."});
                    } else if w.queue.iter().any(|m| m["id"] == id) {
                        w.queue.retain(|m| m["id"] != id);
                        r["destroyed"] = json!([id]);
                    } else {
                        r["notDestroyed"][id] = json!({"type": "notFound"});
                    }
                }
                r
            }
            ("x:ArfExternalReport/query", None) => json!({"ids": w.arf.iter().map(|m| m["id"].clone()).collect::<Vec<_>>()}),
            ("x:ArfExternalReport/get", None) => json!({"list": w.arf.clone()}),
            ("x:WebHook/query", None) => json!({"ids": w.webhooks.iter().map(|h| h["id"].clone()).collect::<Vec<_>>()}),
            ("x:WebHook/get", None) => {
                let ids = ids_of(args);
                json!({"list": w.webhooks.iter().filter(|h| ids.as_ref().is_none_or(|l| l.iter().any(|i| h["id"] == i.as_str()))).cloned().collect::<Vec<_>>()})
            }
            ("x:WebHook/set", None) => {
                let mut r = json!({});
                for (k, h) in args.get("create").and_then(Value::as_object).into_iter().flatten() {
                    w.next += 1;
                    let mut h = h.clone();
                    h["id"] = json!(format!("wh{}", w.next));
                    r["created"][k] = json!({"id": h["id"]});
                    w.webhooks.push(h);
                }
                for (id, h) in args.get("update").and_then(Value::as_object).into_iter().flatten() {
                    if let Some(x) = w.webhooks.iter_mut().find(|x| x["id"] == id.as_str()) {
                        let mut h = h.clone();
                        h["id"] = json!(id);
                        *x = h;
                        r["updated"][id] = Value::Null;
                    }
                }
                if let Some(d) = args.get("destroy").and_then(Value::as_array) {
                    w.webhooks.retain(|h| !d.contains(&h["id"]));
                    r["destroyed"] = d.clone().into();
                }
                r
            }
            ("x:Action/set", None) => {
                w.reloads += 1;
                json!({"created": {"a": {"id": "act"}}})
            }
            // People's own JMAP.
            ("Identity/get", Some(u)) => json!({"list": [{"id": "idn", "email": u}]}),
            ("Mailbox/get", Some(_)) => json!({"list": [{"id": "mb-d", "role": "drafts"}, {"id": "mb-s", "role": "sent"}]}),
            ("Email/set", Some("abuse@fllare.test")) => {
                for (id, patch) in args["update"].as_object().into_iter().flatten() {
                    if let Some(m) = w.abuse.iter_mut().find(|m| m["id"] == id.as_str()) {
                        for (k, v) in patch.as_object().unwrap() {
                            if let Some(kw) = k.strip_prefix("keywords/") {
                                m["keywords"][kw] = v.clone();
                            }
                        }
                    }
                }
                json!({"updated": {}})
            }
            ("Email/query", Some("abuse@fllare.test")) => {
                let kw = args["filter"]["notKeyword"].as_str().unwrap_or("");
                json!({"ids": w.abuse.iter().filter(|m| m["keywords"][kw] != true).map(|m| m["id"].clone()).collect::<Vec<_>>()})
            }
            ("Email/get", Some("abuse@fllare.test")) => {
                let kw = "$fllare-abuse";
                json!({"list": w.abuse.iter().filter(|m| m["keywords"][kw] != true).cloned().collect::<Vec<_>>()})
            }
            ("Email/get", Some(_)) => {
                let ids = ids_of(args).unwrap_or_default();
                json!({"list": ids.iter().filter_map(|i| w.emails.get(i).map(|to| json!({"id": i, "to": to.iter().map(|a| json!({"email": a})).collect::<Vec<_>>()}))).collect::<Vec<_>>()})
            }
            ("Email/set", Some(u)) => {
                w.sent.push((u.to_string(), args["create"].as_object().and_then(|o| o.values().next()).cloned().unwrap_or_default()));
                json!({"created": {"m": {"id": "em1"}}})
            }
            ("EmailSubmission/set", Some(_)) => json!({"created": {"s": {"id": "sub1"}}}),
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

const STAFF: [&str; 5] = ["amara@fllare.test", "owner2@fllare.test", "ops@fllare.test", "support@fllare.test", "reader@fllare.test"];

async fn mock_engine() -> (String, Shared) {
    let mut accounts: Vec<Acct> = STAFF.iter().enumerate().map(|(i, e)| acct(&format!("s{i}"), e)).collect();
    accounts.push(acct("k", "kwame@fllare.test"));
    accounts.push(acct("sys", "noreply@fllare.test"));
    accounts.push(acct("abu", "abuse@fllare.test"));
    let world: Shared = Arc::new(Mutex::new(World { domains: vec![("b".into(), "fllare.test".into())], accounts, next: 100, ..Default::default() }));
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
        )
        .route("/.well-known/jmap", get(|| async { StatusCode::UNAUTHORIZED }));
    (serve(app).await, world)
}

/* ---------------- scripted DNS ---------------- */

#[derive(Default)]
struct Dns {
    /// A records by name (blocklist answers).
    a: Mutex<HashMap<String, Answer<Vec<IpAddr>>>>,
    asked: Mutex<Vec<String>>,
}

impl AuthDns for Dns {
    fn delegation<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Delegation>> {
        Box::pin(async { Answer::Empty })
    }
    fn query<'a>(&'a self, _d: &'a Delegation, _: &'a str, _: RType) -> BoxFut<'a, Answer<Vec<Rr>>> {
        Box::pin(async { Answer::Empty })
    }
}

impl DnsSource for Dns {
    fn txt<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async { Answer::Empty })
    }
    fn mx<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async { Answer::Empty })
    }
    fn ips<'a>(&'a self, host: &'a str) -> BoxFut<'a, Answer<Vec<IpAddr>>> {
        self.asked.lock().unwrap().push(host.to_string());
        let a = match self.a.lock().unwrap().get(host) {
            Some(Answer::Found(v)) => Answer::Found(v.clone()),
            Some(Answer::Failed) => Answer::Failed,
            _ => Answer::Empty,
        };
        Box::pin(async move { a })
    }
    fn ptr<'a>(&'a self, _: IpAddr) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async { Answer::Empty })
    }
}

/* ---------------- harness ---------------- */

struct T {
    gw: String,
    op: String,
    world: Shared,
    state: AppState,
    dns: Arc<Dns>,
    http: reqwest::Client,
}

fn code_of(v: &Value) -> &str {
    v["error"]["code"].as_str().unwrap_or("")
}

async fn setup_with(backup_marker: Option<std::path::PathBuf>) -> T {
    // Environment shared by every test in this file (same values everywhere).
    std::env::set_var("FLLARE_ENGINE_EVENTS_SECRET", EVENTS_SECRET);
    std::env::set_var("FLLARE_SENDING_IPS", "192.0.2.10");
    std::env::set_var("FLLARE_ABUSE_MAILBOX", "abuse@fllare.test");
    let (upstream, world) = mock_engine().await;
    let config = Config {
        stalwart_url: upstream,
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: None,
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: fllare_gateway::config::parse_admins("amara@fllare.test"),
        audit_log: std::env::temp_dir().join(format!("fllare-op2-audit-{}.log", fllare_gateway::session::new_id())),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: Vec::new(),
        production: false,
        backup_marker,
    };
    let mut state = AppState::new(config).unwrap();
    let dns = Arc::new(Dns::default());
    state.auth_dns = dns.clone();
    state.dns = dns.clone();
    state.tenancy = Arc::new(Runtime::new(Settings {
        signup_mode: SignupMode::Open,
        operators: vec!["amara@fllare.test".into()],
        system_from: Some("noreply@fllare.test".into()),
        dev_codes: false,
        unverified_daily_sends: 2,
        public_url: Some("https://app.fllare.example".into()),
        production: false,
    }));
    let status_dir = std::env::temp_dir().join(format!("fllare-op2-status-{}", fllare_gateway::session::new_id()));
    std::fs::create_dir_all(&status_dir).unwrap();
    state.operator = Arc::new(fllare_gateway::operator_api::Runtime::new(fllare_gateway::operator_api::Settings {
        bind: "127.0.0.1:0".into(),
        origin: Some(ADMIN_ORIGIN.into()),
        idle: 30 * 60,
        absolute: 12 * 3600,
        engine_pin_file: std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../deploy/ENGINE_VERSION"),
        engine_running_digest: None,
        status_dir: Some(status_dir),
    }));
    let op = serve(fllare_gateway::operator_api::router(state.clone())).await;
    T { gw: serve(build_router(state.clone())).await, op, world, state, dns, http: reqwest::Client::new() }
}

async fn setup() -> T {
    setup_with(None).await
}

fn enrol(state: &AppState, email: &str) -> String {
    let k = crypto::Keys::from_secret("test-secret-key-0123456789").unwrap();
    let secret = crypto::new_secret();
    let now = fllare_gateway::db::now();
    state.db.mfa_clear(email).unwrap();
    state.db.mfa_begin(email, &k.seal(email, &secret), now).unwrap();
    state.db.mfa_accept_step(email, crypto::step_of(now) - 3, true, now).unwrap();
    format!("{:06}", crypto::totp_at(&secret, crypto::step_of(now)))
}

impl T {
    async fn req(&self, base: &str, method: M, path: &str, cookie: Option<&str>, body: Option<Value>, extra: &[(&str, &str)]) -> (u16, Value, HeaderMap) {
        let mut b = self.http.request(method, format!("{base}{path}")).header("x-fllare-op", "1").header("x-fllare-request", "1");
        if let Some(c) = cookie {
            b = b.header("cookie", c);
        }
        for (k, v) in extra {
            b = b.header(*k, *v);
        }
        if let Some(j) = body {
            b = b.json(&j);
        }
        let r = b.send().await.unwrap();
        let s = r.status().as_u16();
        let h = r.headers().clone();
        let text = r.text().await.unwrap_or_default();
        (s, serde_json::from_str(&text).unwrap_or(Value::Null), h)
    }
    async fn op(&self, method: M, path: &str, cookie: &str, body: Option<Value>) -> (u16, Value) {
        let (s, v, _) = self.req(&self.op, method, path, Some(cookie), body, &[]).await;
        (s, v)
    }
    /// Staff member `email` (already on the staff) signs in with two-step sign-in: the operator cookie.
    async fn staff(&self, email: &str) -> String {
        let code = enrol(&self.state, email);
        let r = self.http.post(format!("{}/op/v1/auth/login", self.op)).header("x-fllare-op", "1").json(&json!({"email": email, "password": PW, "code": code})).send().await.unwrap();
        assert_eq!(r.status(), 200, "{email}: {}", r.text().await.unwrap());
        r.headers().get("set-cookie").unwrap().to_str().unwrap().split(';').next().unwrap().to_string()
    }
    /// amara (Owner from FLLARE_OPERATORS) adds the other four, and everyone signs in.
    async fn team(&self) -> HashMap<&'static str, String> {
        let owner = self.staff("amara@fllare.test").await;
        for (e, role) in [("owner2@fllare.test", "owner"), ("ops@fllare.test", "operations"), ("support@fllare.test", "support"), ("reader@fllare.test", "read_only")] {
            let (s, v) = self.op(M::POST, "/op/v1/staff", &owner, Some(json!({"email": e, "role": role}))).await;
            assert_eq!(s, 201, "{v}");
        }
        let mut m = HashMap::new();
        m.insert("owner", owner);
        m.insert("owner2", self.staff("owner2@fllare.test").await);
        m.insert("operations", self.staff("ops@fllare.test").await);
        m.insert("support", self.staff("support@fllare.test").await);
        m.insert("read_only", self.staff("reader@fllare.test").await);
        m
    }
    async fn customer(&self, email: &str, pw: &str) -> String {
        let (s, v, h) = self.req(&self.gw, M::POST, "/api/v1/auth/login", None, Some(json!({"email": email, "password": pw})), &[]).await;
        assert_eq!(s, 200, "{v}");
        h.get("set-cookie").unwrap().to_str().unwrap().split(';').next().unwrap().to_string()
    }
    async fn jmap(&self, cookie: &str, calls: Value) -> (u16, Value) {
        let (s, v, _) = self.req(&self.gw, M::POST, "/jmap/", Some(cookie), Some(json!({"using": [], "methodCalls": calls})), &[]).await;
        (s, v)
    }
    fn audit(&self, action: &str) -> Vec<Value> {
        let rows = self.state.db.c_for_tests(&format!(
            "SELECT json_object('operator', operator, 'role', actor_role, 'action', action, 'targetType', target_type, 'target', target, 'result', result, 'reason', reason, 'detail', detail, 'before', before_value, 'after', after_value, 'requestId', request_id) FROM platform_audit WHERE action = '{action}' ORDER BY id"
        ));
        rows.into_iter().map(|r| serde_json::from_str(&r).unwrap()).collect()
    }
}

/// A whole signup (grace@acmecorp.co, Acme Corp): the workspace id and the owner's cookie.
async fn acme(t: &T) -> (String, String) {
    let about = json!({"name": "Grace Uwase", "email": "grace@acmecorp.co", "title": "Founder", "phone": "+44 20 7946 0958"});
    let (s, v, _) = t.req(&t.gw, M::POST, "/api/v1/signup/start", None, Some(about), &[]).await;
    assert_eq!(s, 201, "{v}");
    let tok = v["token"].as_str().unwrap().to_string();
    let h = [("x-fllare-signup", tok.as_str())];
    let company = json!({"companyName": "Acme Corp", "website": "acmecorp.co", "size": "10-49", "industry": "Technology", "currentProvider": "google", "plannedMailboxes": 12});
    assert_eq!(t.req(&t.gw, M::PUT, "/api/v1/signup/draft/company", None, Some(company), &h).await.0, 200);
    assert_eq!(t.req(&t.gw, M::PUT, "/api/v1/signup/draft/domain", None, Some(json!({"choice": "email"})), &h).await.0, 200);
    assert_eq!(t.req(&t.gw, M::POST, "/api/v1/signup/code", None, None, &h).await.0, 200);
    let code = {
        let w = t.world.lock().unwrap();
        let (_, m) = w.sent.iter().rev().find(|(from, m)| from == "noreply@fllare.test" && m["to"][0]["email"] == "grace@acmecorp.co").unwrap();
        m["bodyValues"]["1"]["value"].as_str().unwrap().split_whitespace().find(|t| t.len() == 6 && t.bytes().all(|b| b.is_ascii_digit())).unwrap().to_string()
    };
    assert_eq!(t.req(&t.gw, M::POST, "/api/v1/signup/verify", None, Some(json!({"code": code})), &h).await.0, 200);
    let (s, v, hd) = t
        .req(&t.gw, M::POST, "/api/v1/signup/create", None, Some(json!({"password": OWNER_PW, "acceptTerms": true, "termsVersion": fllare_gateway::signup::TERMS_VERSION})), &h)
        .await;
    assert_eq!(s, 201, "{v}");
    let cookie = hd.get("set-cookie").unwrap().to_str().unwrap().split(';').next().unwrap().to_string();
    let id = fllare_gateway::workspaces::by_primary(&t.state.db, "acmecorp.co").unwrap().unwrap().id;
    (id, cookie)
}

/* ---------------- staff, roles and the permission matrix ---------------- */

#[tokio::test]
async fn staff_and_roles_with_every_route_for_every_role() {
    let t = setup().await;
    let team = t.team().await;
    let (s, me) = t.op(M::GET, "/op/v1/auth/me", &team["owner"], None).await;
    assert_eq!((s, me["role"].as_str()), (200, Some("owner")), "{me}");
    assert!(me["permissions"].as_array().unwrap().iter().any(|p| p == "staff.manage"));
    let (_, me) = t.op(M::GET, "/op/v1/auth/me", &team["support"], None).await;
    assert_eq!(me["role"], "support");
    assert!(!me["permissions"].as_array().unwrap().iter().any(|p| p == "organizations.suspend"));

    // Adding staff: an existing mailbox, a known role, once.
    let o = &team["owner"];
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/staff", o, Some(json!({"email": "nobody@fllare.test", "role": "support"}))).await.1), "no_mailbox");
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/staff", o, Some(json!({"email": "kwame@fllare.test", "role": "admin"}))).await.1), "invalid_role");
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/staff", o, Some(json!({"email": "ops@fllare.test", "role": "support"}))).await.1), "already_staff");
    let (_, l) = t.op(M::GET, "/op/v1/staff", o, None).await;
    assert_eq!((l["staff"].as_array().unwrap().len(), l["activeOwners"].as_i64()), (5, Some(2)));
    let (_, roles) = t.op(M::GET, "/op/v1/staff/roles", &team["read_only"], None).await;
    assert_eq!(roles["roles"].as_array().unwrap().len(), 4);
    assert_eq!(roles["fourEyes"].as_array().unwrap().len(), 2);

    // Every route × every role: a role without the route's permission gets 403 insufficient_role, a role with it never does.
    let sample = |p: &str| p.replace("{id}", "nope").replace("{email}", "nobody@fllare.test").replace("{kind}", "email").replace("{value}", "x@y.co").replace("{fingerprint}", "abc").replace("{workspace}", "nope").replace("{address}", "x@y.co");
    let mut checked = 0;
    for (method, path, perm) in fllare_gateway::operator_api::RULES {
        let path = sample(path);
        for role in ["owner", "operations", "support", "read_only"] {
            let r = fllare_gateway::operator_api::staff::Role::parse(role).unwrap();
            let m = M::from_bytes(method.as_bytes()).unwrap();
            let body = if *method == "GET" { None } else { Some(json!({})) };
            let (s, v) = t.op(m, &path, &team[role], body).await;
            if r.has(*perm) {
                assert!(!(s == 403 && code_of(&v) == "insufficient_role"), "{role} must be able to call {method} {path}: {s} {v}");
                assert_ne!(s, 405, "{method} {path} is not routed");
                assert!(!(s == 404 && code_of(&v) == "not_found" && v["error"]["message"] == "no such Operator API route"), "{method} {path} is not routed");
            } else {
                assert_eq!((s, code_of(&v)), (403, "insufficient_role"), "{role} must not call {method} {path}: {v}");
            }
            checked += 1;
        }
    }
    assert!(checked >= 4 * 80, "{checked}");
    let denied = t.audit("access.denied");
    assert!(denied.iter().any(|e| e["operator"] == "reader@fllare.test" && e["result"] == "denied" && e["role"] == "read_only"), "denied attempts are audited");

    // A role change applies to the next request; the last change is audited with before and after.
    let (s, v) = t.op(M::PUT, "/op/v1/staff/support@fllare.test", o, Some(json!({"role": "read_only", "reason": "moved to finance"}))).await;
    assert_eq!((s, v["member"]["role"].as_str()), (200, Some("read_only")), "{v}");
    let (_, me) = t.op(M::GET, "/op/v1/auth/me", &team["support"], None).await;
    assert_eq!(me["role"], "read_only");
    let e = t.audit("staff.role").pop().unwrap();
    assert_eq!((e["before"].as_str(), e["after"].as_str(), e["reason"].as_str()), (Some(r#"{"role":"support"}"#), Some(r#"{"role":"read_only"}"#), Some("moved to finance")));
    // Nobody changes or removes themselves; Owners only.
    assert_eq!(code_of(&t.op(M::PUT, "/op/v1/staff/amara@fllare.test", o, Some(json!({"role": "support"}))).await.1), "own_role");
    assert_eq!(code_of(&t.op(M::DELETE, "/op/v1/staff/amara@fllare.test", o, None).await.1), "own_access");
    assert_eq!(code_of(&t.op(M::PUT, "/op/v1/staff/reader@fllare.test", &team["operations"], Some(json!({"role": "owner"}))).await.1), "insufficient_role");
    // Removing someone ends their sessions at once and they cannot sign in.
    assert_eq!(t.op(M::DELETE, "/op/v1/staff/reader@fllare.test", o, Some(json!({"reason": "left"}))).await.0, 204);
    assert_eq!(code_of(&t.op(M::GET, "/op/v1/auth/me", &team["read_only"], None).await.1), "session_expired");
    let code = enrol(&t.state, "reader@fllare.test");
    let (s, v, _) = t.req(&t.op, M::POST, "/op/v1/auth/login", None, Some(json!({"email": "reader@fllare.test", "password": PW, "code": code})), &[]).await;
    assert_eq!((s, code_of(&v)), (401, "invalid_credentials"));
    // The second Owner demoted: amara stays the last Owner and cannot be removed by anyone.
    assert_eq!(t.op(M::PUT, "/op/v1/staff/owner2@fllare.test", o, Some(json!({"role": "operations"}))).await.0, 200);
    let (_, l) = t.op(M::GET, "/op/v1/staff", o, None).await;
    assert_eq!(l["activeOwners"], 1);
    // Support (now read-only) reads only its own audit entries… a fresh support member:
    assert_eq!(t.op(M::POST, "/op/v1/staff", o, Some(json!({"email": "kwame@fllare.test", "role": "support"}))).await.0, 201);
    let kw = t.staff("kwame@fllare.test").await;
    let (_, a) = t.op(M::GET, "/op/v1/audit?operator=amara@fllare.test", &kw, None).await;
    assert_eq!(a["scope"], "own");
    assert!(a["events"].as_array().unwrap().iter().all(|e| e["operator"] == "kwame@fllare.test"), "{a}");
    let (_, a) = t.op(M::GET, "/op/v1/audit?operator=kwame@fllare.test", o, None).await;
    assert_eq!(a["scope"], "all");
}

/* ---------------- four eyes ---------------- */

#[tokio::test]
async fn deleting_and_transferring_an_organization_needs_a_second_owner() {
    let t = setup().await;
    let (id, grace) = acme(&t).await;
    // Ada joins Acme (an invitation creates her mailbox).
    let (s, v, _) = t.req(&t.gw, M::POST, "/api/v1/admin/invites", Some(&grace), Some(json!({"people": [{"email": "ada@acmecorp.co"}]})), &[]).await;
    assert_eq!(s, 200, "{v}");
    let team = t.team().await;
    let (o1, o2, ops) = (&team["owner"], &team["owner2"], &team["operations"]);
    let del = |cookie: &str, confirm: &str, reason: Option<&str>| {
        let (cookie, confirm, reason) = (cookie.to_string(), confirm.to_string(), reason.map(str::to_string));
        let t = &t;
        let id = id.clone();
        async move { let (s, v, _) = t.req(&t.op, M::DELETE, &format!("/op/v1/workspaces/{id}"), Some(&cookie), reason.map(|r| json!({"reason": r})), &[("x-fllare-confirm", &confirm)]).await; (s, v) }
    };
    assert_eq!(code_of(&del(ops, "Acme Corp", Some("x")).await.1), "insufficient_role", "Operations cannot ask");
    assert_eq!(code_of(&del(o1, "acme corp", Some("closing")).await.1), "confirm_mismatch");
    assert_eq!(code_of(&del(o1, "Acme Corp", None).await.1), "reason_required");
    let (s, v) = del(o1, "Acme Corp", Some("Customer asked to close the account (ticket 812)")).await;
    assert_eq!((s, v["approval"]["status"].as_str(), v["approval"]["approversAvailable"].as_u64()), (202, Some("pending"), Some(1)), "{v}");
    let a1 = v["approval"]["id"].as_str().unwrap().to_string();
    assert_eq!(code_of(&del(o1, "Acme Corp", Some("again")).await.1), "approval_pending");
    // Nothing happened yet.
    assert_eq!(fllare_gateway::workspaces::get(&t.state.db, &id).unwrap().unwrap().status, "active");
    t.customer("grace@acmecorp.co", OWNER_PW).await;
    // Not by the requester, not by a role without the permission.
    assert_eq!(code_of(&t.op(M::POST, &format!("/op/v1/approvals/{a1}/approve"), o1, Some(json!({}))).await.1), "self_approval");
    assert_eq!(code_of(&t.op(M::POST, &format!("/op/v1/approvals/{a1}/approve"), ops, Some(json!({}))).await.1), "insufficient_role");
    let (_, l) = t.op(M::GET, "/op/v1/approvals", o2, None).await;
    assert_eq!((l["approvals"][0]["id"].as_str(), l["approvals"][0]["youCanDecide"].as_bool()), (Some(a1.as_str()), Some(true)));
    let (_, d) = t.op(M::GET, &format!("/op/v1/workspaces/{id}"), o2, None).await;
    assert_eq!(d["pendingApprovals"][0]["id"], a1.as_str());
    // The second Owner approves: it happens.
    let (s, v) = t.op(M::POST, &format!("/op/v1/approvals/{a1}/approve"), o2, Some(json!({"note": "checked the ticket"}))).await;
    assert_eq!((s, v["approval"]["status"].as_str(), v["approval"]["decidedBy"].as_str()), (200, Some("approved"), Some("owner2@fllare.test")), "{v}");
    assert!(v["approval"]["result"]["purgeAfter"].is_string());
    let (s, v, _) = t.req(&t.gw, M::POST, "/api/v1/auth/login", None, Some(json!({"email": "grace@acmecorp.co", "password": OWNER_PW})), &[]).await;
    assert_eq!((s, code_of(&v)), (403, "workspace_deleted"));
    assert_eq!(code_of(&t.op(M::POST, &format!("/op/v1/approvals/{a1}/approve"), o2, None).await.1), "not_pending");
    let e = t.audit("workspace.delete").pop().unwrap();
    assert_eq!((e["operator"].as_str(), e["target"].as_str(), e["reason"].as_str()), (Some("owner2@fllare.test"), Some(id.as_str()), Some("Customer asked to close the account (ticket 812)")));
    assert!(e["detail"].as_str().unwrap().contains("requested by amara@fllare.test"));
    assert!(e["before"].as_str().unwrap().contains("\"active\"") && e["after"].as_str().unwrap().contains("\"deleted\""), "{e}");
    assert_eq!(t.audit("approval.request").len(), 1 + 3, "the refused requests are audited too");

    // Transfer: requested, rejected; requested, expired; requested, approved.
    assert_eq!(t.op(M::POST, &format!("/op/v1/workspaces/{id}/undelete"), ops, Some(json!({"reason": "mistake"}))).await.0, 200);
    let transfer = |cookie: &str| {
        let (t, id, cookie) = (&t, id.clone(), cookie.to_string());
        async move { t.op(M::POST, &format!("/op/v1/workspaces/{id}/transfer-ownership"), &cookie, Some(json!({"email": "ada@acmecorp.co", "reason": "Grace left the company"}))).await }
    };
    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/transfer-ownership"), o1, Some(json!({"email": "nobody@acmecorp.co", "reason": "x"}))).await;
    assert_eq!((s, code_of(&v)), (422, "not_a_member"));
    let (s, v) = transfer(o1).await;
    assert_eq!((s, v["approval"]["params"]["newOwner"].as_str()), (202, Some("ada@acmecorp.co")), "{v}");
    let a2 = v["approval"]["id"].as_str().unwrap().to_string();
    assert_eq!(code_of(&t.op(M::POST, &format!("/op/v1/approvals/{a2}/cancel"), o2, None).await.1), "not_requester");
    let (s, v) = t.op(M::POST, &format!("/op/v1/approvals/{a2}/reject"), o2, Some(json!({"note": "ask Grace first"}))).await;
    assert_eq!((s, v["approval"]["status"].as_str()), (200, Some("rejected")));
    assert_eq!(fllare_gateway::workspaces::get(&t.state.db, &id).unwrap().unwrap().owner, "grace@acmecorp.co");
    let (_, v) = transfer(o1).await;
    let a3 = v["approval"]["id"].as_str().unwrap().to_string();
    t.state.db.exec_for_tests(&format!("UPDATE approvals SET expires_at = 1 WHERE id = '{a3}'")).unwrap();
    assert_eq!(code_of(&t.op(M::POST, &format!("/op/v1/approvals/{a3}/approve"), o2, None).await.1), "approval_expired", "24 hours are over");
    let (_, l) = t.op(M::GET, "/op/v1/approvals?status=expired", o2, None).await;
    assert_eq!(l["approvals"][0]["id"], a3.as_str());
    let (_, v) = transfer(o1).await;
    let a4 = v["approval"]["id"].as_str().unwrap().to_string();
    let (s, v) = t.op(M::POST, &format!("/op/v1/approvals/{a4}/approve"), o2, None).await;
    assert_eq!((s, v["approval"]["status"].as_str(), v["approval"]["result"]["owner"].as_str()), (200, Some("approved"), Some("ada@acmecorp.co")), "{v}");
    assert_eq!(fllare_gateway::workspaces::get(&t.state.db, &id).unwrap().unwrap().owner, "ada@acmecorp.co");
    // A request can be cancelled by its requester.
    let (_, v) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/transfer-ownership"), o2, Some(json!({"email": "grace@acmecorp.co", "reason": "back"}))).await;
    let a5 = v["approval"]["id"].as_str().unwrap().to_string();
    let (s, v) = t.op(M::POST, &format!("/op/v1/approvals/{a5}/cancel"), o2, None).await;
    assert_eq!((s, v["approval"]["status"].as_str()), (200, Some("cancelled")));
    let (_, tl) = t.op(M::GET, &format!("/op/v1/workspaces/{id}/timeline"), o1, None).await;
    let acts: Vec<&str> = tl["events"].as_array().unwrap().iter().map(|e| e["action"].as_str().unwrap()).collect();
    for a in ["approval.request", "approval.approve", "approval.reject", "approval.expire", "approval.cancel", "workspace.transfer_ownership", "workspace.delete"] {
        assert!(acts.contains(&a), "{a} on the organization's timeline: {acts:?}");
    }
}

/* ---------------- audit ---------------- */

#[tokio::test]
async fn the_audit_trail_records_who_with_which_role_what_changed_and_keeps_it() {
    let t = setup().await;
    let (id, _) = acme(&t).await;
    let team = t.team().await;
    let (o, ops) = (&team["owner"], &team["operations"]);
    let (s, _, h) = t.req(&t.op, M::PUT, "/op/v1/settings/signup-mode", Some(o), Some(json!({"mode": "invite", "reason": "private beta"})), &[]).await;
    assert_eq!(s, 200);
    let rid = h.get("x-request-id").unwrap().to_str().unwrap().to_string();
    let (_, a) = t.op(M::GET, &format!("/op/v1/audit?requestId={rid}&includeRequests=true"), o, None).await;
    let ev: Vec<&Value> = a["events"].as_array().unwrap().iter().collect();
    let change = ev.iter().find(|e| e["action"] == "settings.signup_mode").expect("the change carries the request id");
    assert_eq!((change["role"].as_str(), change["targetType"].as_str(), change["reason"].as_str()), (Some("owner"), Some("settings"), Some("private beta")));
    assert_eq!((change["before"]["effective"].as_str(), change["after"]["effective"].as_str()), (Some("open"), Some("invite")), "{change}");
    assert!(ev.iter().any(|e| e["action"] == "request"), "and so does the request row");

    // Suspension: a reason is required and stored on the organization.
    assert_eq!(code_of(&t.op(M::POST, &format!("/op/v1/workspaces/{id}/suspend"), ops, Some(json!({}))).await.1), "reason_required");
    let (s, v) = t.op(M::POST, &format!("/op/v1/workspaces/{id}/suspend"), ops, Some(json!({"reason": "Phishing reported by Microsoft"}))).await;
    assert_eq!(s, 200, "{v}");
    let (_, d) = t.op(M::GET, &format!("/op/v1/workspaces/{id}"), o, None).await;
    assert_eq!((d["suspension"]["reason"].as_str(), d["suspension"]["by"].as_str()), (Some("Phishing reported by Microsoft"), Some("ops@fllare.test")), "{}", d["suspension"]);
    assert!(d["suspension"]["at"].is_string());
    let (_, r) = t.op(M::GET, "/op/v1/restrictions", &team["read_only"], None).await;
    assert_eq!(r["suspendedOrganizations"][0]["suspension"]["reason"], "Phishing reported by Microsoft");
    let (_, a) = t.op(M::GET, "/op/v1/audit?action=workspace.suspend&result=ok&role=operations&targetType=organization", o, None).await;
    let e = &a["events"][0];
    assert_eq!((e["before"]["status"].as_str(), e["after"]["status"].as_str(), e["after"]["suspendReason"].as_str()), (Some("active"), Some("suspended"), Some("Phishing reported by Microsoft")), "{a}");
    let (_, a) = t.op(M::GET, "/op/v1/audit?action=workspace.suspend&result=reason_required", o, None).await;
    assert_eq!((a["events"][0]["after"].is_null(), a["events"].as_array().unwrap().len()), (true, 1), "a refused change changed nothing");
    t.op(M::POST, &format!("/op/v1/workspaces/{id}/restore"), ops, Some(json!({"reason": "cleaned up"}))).await;
    let (_, d) = t.op(M::GET, &format!("/op/v1/workspaces/{id}"), o, None).await;
    assert!(d["suspension"].is_null());

    // Append-only: no update, no delete inside the retention period.
    assert!(t.state.db.exec_for_tests("UPDATE platform_audit SET operator = 'x'").is_err());
    assert!(t.state.db.exec_for_tests("DELETE FROM platform_audit").is_err());
    // Retention: 6 to 120 months, with a reason; the purge removes only older entries.
    assert_eq!(code_of(&t.op(M::PUT, "/op/v1/settings/audit-retention", o, Some(json!({"months": 5, "reason": "x"}))).await.1), "invalid_months");
    assert_eq!(code_of(&t.op(M::PUT, "/op/v1/settings/audit-retention", o, Some(json!({"months": 12}))).await.1), "reason_required");
    assert_eq!(code_of(&t.op(M::PUT, "/op/v1/settings/audit-retention", ops, Some(json!({"months": 12, "reason": "x"}))).await.1), "insufficient_role");
    let (s, v) = t.op(M::PUT, "/op/v1/settings/audit-retention", o, Some(json!({"months": 12, "reason": "legal advice"}))).await;
    assert_eq!((s, v["months"].as_i64()), (200, Some(12)));
    t.state.db.exec_for_tests("INSERT INTO platform_audit (ts, operator, action) VALUES (1000, 'old@x', 'workspace.note')").unwrap();
    let total = |t: &T| t.state.db.c_for_tests("SELECT COUNT(*) FROM platform_audit")[0].parse::<i64>().unwrap();
    let before = total(&t);
    assert_eq!(fllare_gateway::operator_api::retention(&t.state, fllare_gateway::db::now()).unwrap(), 1);
    assert_eq!(total(&t), before - 1);
    assert!(t.state.db.exec_for_tests("DELETE FROM platform_audit").is_err(), "recent rows stay protected after a purge");
    let r = t.http.get(format!("{}/op/v1/audit.csv", t.op)).header("cookie", o).send().await.unwrap();
    assert!(r.text().await.unwrap().starts_with("id,at,operator,role,ip,action,target_type,target,result,reason,detail,before,after,request_id"));
}

/* ---------------- customers ---------------- */

#[tokio::test]
async fn people_and_domains_across_organizations() {
    let t = setup().await;
    let (id, _) = acme(&t).await;
    let team = t.team().await;
    let r = &team["read_only"];
    let (s, p) = t.op(M::GET, "/op/v1/people?q=acmecorp", r, None).await;
    assert_eq!(s, 200, "{p}");
    let g = &p["people"][0];
    assert_eq!((g["email"].as_str(), g["role"].as_str(), g["status"].as_str(), g["organization"]["id"].as_str()), (Some("grace@acmecorp.co"), Some("owner"), Some("active"), Some(id.as_str())));
    assert!(g["lastSignInAt"].is_string(), "signed in at signup");
    let (_, p) = t.op(M::GET, "/op/v1/people?twoFactor=true", r, None).await;
    assert!(p["people"].as_array().unwrap().iter().all(|x| x["twoFactor"] == true));
    assert!(p["people"].as_array().unwrap().iter().any(|x| x["email"] == "amara@fllare.test"));
    let (_, p) = t.op(M::GET, &format!("/op/v1/people?workspace={id}"), r, None).await;
    assert_eq!(p["total"], 1);
    let (s, d) = t.op(M::GET, "/op/v1/domains", r, None).await;
    assert_eq!(s, 200);
    let acme = d["domains"].as_array().unwrap().iter().find(|x| x["domain"] == "acmecorp.co").unwrap();
    assert_eq!((acme["proof"].as_str(), acme["organization"]["id"].as_str()), (Some("email"), Some(id.as_str())), "{acme}");
    let (_, d) = t.op(M::GET, "/op/v1/domains?proof=operator", r, None).await;
    assert_eq!(d["domains"][0]["domain"], "fllare.test");
}

/* ---------------- suppressions and limits on sends ---------------- */

fn send(to: &str) -> Value {
    json!([["Email/set", {"accountId": "a", "create": {"m": {"to": [{"email": to}], "subject": "hi"}}}, "0"], ["EmailSubmission/set", {"accountId": "a", "create": {"s": {"identityId": "idn", "emailId": "#m"}}}, "1"]])
}

#[tokio::test]
async fn suppressed_recipients_are_refused_on_send() {
    let t = setup().await;
    let (id, grace) = acme(&t).await;
    let team = t.team().await;
    let ops = &team["operations"];
    assert_eq!(t.op(M::PUT, &format!("/op/v1/workspaces/{id}/limits"), ops, Some(json!({"daily": 100, "hourly": 100, "reason": "test"}))).await.0, 200);
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/suppressions", &team["support"], Some(json!({"workspaceId": id, "address": "x@gmail.com", "reason": "r"}))).await.1), "insufficient_role");
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/suppressions", ops, Some(json!({"workspaceId": id, "address": "x@gmail.com"}))).await.1), "reason_required");
    let (s, v) = t.op(M::POST, "/op/v1/suppressions", ops, Some(json!({"workspaceId": id, "address": "X@gmail.com", "reason": "Recipient asked by phone"}))).await;
    assert_eq!((s, v["suppression"]["address"].as_str()), (201, Some("x@gmail.com")), "{v}");
    // Refused before it reaches the engine: in the request's own Email/set, in the envelope, or an existing draft.
    let sent_before = t.world.lock().unwrap().sent.len();
    let (s, v) = t.jmap(&grace, send("x@gmail.com")).await;
    assert_eq!((s, code_of(&v)), (422, "recipient_suppressed"), "{v}");
    assert!(v["error"]["message"].as_str().unwrap().contains("x@gmail.com"));
    let (s, _) = t.jmap(&grace, json!([["EmailSubmission/set", {"accountId": "a", "create": {"s": {"emailId": "e1", "envelope": {"mailFrom": {"email": "grace@acmecorp.co"}, "rcptTo": [{"email": "x@gmail.com"}]}}}}, "1"]])).await;
    assert_eq!(s, 422);
    t.world.lock().unwrap().emails.insert("draft9".into(), vec!["x@gmail.com".into()]);
    let (s, _) = t.jmap(&grace, json!([["EmailSubmission/set", {"accountId": "acc-grace@acmecorp.co", "create": {"s": {"emailId": "draft9"}}}, "1"]])).await;
    assert_eq!(s, 422, "an existing draft's recipients are read with the sender's credentials");
    assert_eq!(t.world.lock().unwrap().sent.len(), sent_before, "nothing reached the engine");
    // Other recipients, other organizations, reading mail: not affected.
    assert_eq!(t.jmap(&grace, send("y@gmail.com")).await.0, 200);
    let kwame = t.customer("kwame@fllare.test", PW).await;
    assert_eq!(t.jmap(&kwame, send("x@gmail.com")).await.0, 200, "suppressions are per organization");
    let (_, l) = t.op(M::GET, &format!("/op/v1/suppressions?workspace={id}"), &team["read_only"], None).await;
    assert_eq!((l["total"].as_u64(), l["counts"]["manual"].as_u64()), (Some(1), Some(1)));
    // Removal needs a reason; then it sends.
    assert_eq!(code_of(&t.op(M::DELETE, &format!("/op/v1/suppressions/{id}/x@gmail.com"), ops, None).await.1), "reason_required");
    assert_eq!(t.op(M::DELETE, &format!("/op/v1/suppressions/{id}/x@gmail.com"), ops, Some(json!({"reason": "confirmed by email"}))).await.0, 204);
    assert_eq!(t.jmap(&grace, send("x@gmail.com")).await.0, 200);
    let e = t.audit("suppression.remove").pop().unwrap();
    assert!(e["before"].as_str().unwrap().contains("manual"));
}

#[tokio::test]
async fn sending_limits_by_tier_and_override_are_enforced() {
    let t = setup().await;
    let (id, grace) = acme(&t).await;
    let team = t.team().await;
    let ops = &team["operations"];
    // Grace's domain is not verified by DNS yet: the unverified tier (2 a day in this test).
    let (_, l) = t.op(M::GET, &format!("/op/v1/workspaces/{id}/limits"), &team["support"], None).await;
    assert_eq!((l["limits"]["tier"].as_str(), l["limits"]["daily"].as_i64(), l["limits"]["hourly"].as_i64()), (Some("unverified"), Some(2), Some(2)), "{l}");
    for _ in 0..2 {
        assert_eq!(t.jmap(&grace, send("a@b.co")).await.0, 200);
    }
    let (s, v) = t.jmap(&grace, send("a@b.co")).await;
    assert_eq!((s, code_of(&v)), (429, "sending_limit"));
    // An override with a reason lifts it; hourly and daily both count.
    assert_eq!(code_of(&t.op(M::PUT, &format!("/op/v1/workspaces/{id}/limits"), ops, Some(json!({"daily": 5}))).await.1), "reason_required");
    assert_eq!(code_of(&t.op(M::PUT, &format!("/op/v1/workspaces/{id}/limits"), ops, Some(json!({"daily": -1, "reason": "x"}))).await.1), "invalid_limit");
    let (s, v) = t.op(M::PUT, &format!("/op/v1/workspaces/{id}/limits"), ops, Some(json!({"daily": 10, "hourly": 3, "reason": "Pilot customer, domain checked by phone"}))).await;
    assert_eq!((s, v["limits"]["daily"].as_i64(), v["limits"]["usage"]["last24h"].as_i64()), (200, Some(10), Some(2)), "{v}");
    assert_eq!(t.jmap(&grace, send("a@b.co")).await.0, 200);
    let (s, v) = t.jmap(&grace, send("a@b.co")).await;
    assert_eq!((s, code_of(&v)), (429, "sending_limit"));
    assert!(v["error"]["message"].as_str().unwrap().contains("3 messages an hour"), "{v}");
    let (_, all) = t.op(M::GET, "/op/v1/limits", &team["read_only"], None).await;
    let row = all["organizations"].as_array().unwrap().iter().find(|o| o["id"] == id.as_str()).unwrap();
    assert_eq!(row["limits"]["override"]["reason"], "Pilot customer, domain checked by phone");
    let (_, r) = t.op(M::GET, "/op/v1/restrictions", &team["read_only"], None).await;
    assert_eq!(r["sendingLimitOverrides"][0]["id"], id.as_str());
    let e = t.audit("limits.set").pop().unwrap();
    assert!(e["before"].as_str().unwrap().contains("\"daily\":2") && e["after"].as_str().unwrap().contains("\"daily\":10"), "{e}");
    // Back to the defaults, which Operations can change with a reason.
    assert_eq!(t.op(M::DELETE, &format!("/op/v1/workspaces/{id}/limits"), ops, Some(json!({"reason": "pilot over"}))).await.0, 200);
    assert_eq!(code_of(&t.op(M::PUT, "/op/v1/limits/defaults", ops, Some(json!({"unverified": {"daily": 6, "hourly": 6}}))).await.1), "reason_required");
    let (s, v) = t.op(M::PUT, "/op/v1/limits/defaults", ops, Some(json!({"unverified": {"daily": 6, "hourly": 6}, "reason": "fewer support tickets"}))).await;
    assert_eq!((s, v["defaults"]["unverified"]["daily"].as_i64()), (200, Some(6)));
    assert_eq!(t.jmap(&grace, send("a@b.co")).await.0, 200, "4 of 6 used");
    // The proven dev workspace (a new organization here) is far from its limit.
    let kwame = t.customer("kwame@fllare.test", PW).await;
    for _ in 0..3 {
        assert_eq!(t.jmap(&kwame, send("a@b.co")).await.0, 200);
    }
    let (_, l) = t.op(M::GET, "/op/v1/limits", &team["read_only"], None).await;
    let dev = l["organizations"].as_array().unwrap().iter().find(|o| o["primaryDomain"] == "fllare.test").unwrap();
    assert_eq!((dev["limits"]["tier"].as_str(), dev["limits"]["usage"]["lastHour"].as_i64()), (Some("new"), Some(3)));
}

/* ---------------- delivery events, bounces, complaints ---------------- */

fn sign(body: &[u8]) -> String {
    let mut m = <Hmac<Sha256> as Mac>::new_from_slice(EVENTS_SECRET.as_bytes()).unwrap();
    m.update(body);
    STANDARD.encode(m.finalize().into_bytes())
}

#[tokio::test]
async fn engine_delivery_events_feed_rates_and_suppress_hard_bounces() {
    let t = setup().await;
    let (id, grace) = acme(&t).await;
    let team = t.team().await;
    // Recorded from Stalwart v1.2.1 (addresses changed).
    let body = json!({"events": [
        {"id": "17961170772820", "createdAt": "2026-12-01T09:24:37Z", "type": "delivery.dsn-perm-fail", "data": {"spanId": 1, "to": "gone@gmail.com", "hostname": "gmail-smtp-in.l.google.com",
            "details": "Unexpected response for RCPT TO:<gone@gmail.com>: Code: 550, Enhanced code: 5.1.1, Message: The email account that you tried to reach does not exist.", "total": 0, "queueId": 343591247843219456u64, "queueName": "remote", "from": "grace@acmecorp.co", "size": 370}},
        {"id": "1796117077382", "createdAt": "2026-12-01T09:24:37Z", "type": "delivery.dsn-perm-fail", "data": {"to": "nobody@nx-domain.invalid", "hostname": "nx-domain.invalid", "details": "DNS lookup failed: no MX record found.", "from": "grace@acmecorp.co", "queueId": 3}},
        {"id": "1796117077999", "createdAt": "2026-12-01T09:25:59Z", "type": "delivery.delivered", "data": {"hostname": "mail.mailinator.com", "to": "friend@mailinator.com", "code": 250, "details": "Ok", "queueId": 4, "from": "grace@acmecorp.co"}},
        {"id": "1796117077000", "createdAt": "2026-12-01T09:25:59Z", "type": "delivery.attempt-start", "data": {"from": "grace@acmecorp.co", "to": ["x@y.co"]}}
    ]}).to_string();
    let post = |sig: Option<String>| {
        let (t, body) = (&t, body.clone());
        async move {
            let mut b = t.http.post(format!("{}/internal/engine/events", t.gw)).header("content-type", "application/json").body(body);
            if let Some(s) = sig {
                b = b.header("x-signature", s);
            }
            b.send().await.unwrap().status().as_u16()
        }
    };
    assert_eq!(post(None).await, 401);
    assert_eq!(post(Some(sign(b"something else"))).await, 401);
    assert_eq!(t.http.post(format!("{}/internal/engine/events", t.op)).body(body.clone()).send().await.unwrap().status(), 404, "not on the operator listener");
    assert_eq!(post(Some(sign(body.as_bytes()))).await, 204);
    assert_eq!(post(Some(sign(body.as_bytes()))).await, 204, "the engine may resend");
    let (_, d) = t.op(M::GET, "/op/v1/deliverability?days=90", &team["read_only"], None).await;
    let p = &d["platform"];
    assert_eq!((p["delivered"].as_i64(), p["bounced"].as_i64(), p["hardBounced"].as_i64(), p["bounceLevel"].as_str()), (Some(1), Some(2), Some(2), Some("low_volume")), "{d}");
    let classes: HashMap<String, i64> = d["bounceClasses"].as_array().unwrap().iter().map(|c| (c["class"].as_str().unwrap().to_string(), c["count"].as_i64().unwrap())).collect();
    assert_eq!((classes["invalid_address"], classes["invalid_domain"]), (1, 1));
    assert_eq!(d["organizations"][0]["organization"]["id"], id.as_str());
    let (_, ev) = t.op(M::GET, "/op/v1/deliverability/events?kind=bounced", &team["read_only"], None).await;
    let gone = ev["events"].as_array().unwrap().iter().find(|e| e["recipient"] == "gone@gmail.com").unwrap();
    assert_eq!((gone["code"].as_i64(), gone["enhanced"].as_str(), gone["workspaceId"].as_str()), (Some(550), Some("5.1.1"), Some(id.as_str())));
    // The hard bounces are suppressed for Acme, and the next send to them is refused.
    let (_, l) = t.op(M::GET, &format!("/op/v1/suppressions?workspace={id}"), &team["read_only"], None).await;
    assert_eq!(l["counts"]["hard_bounce"], 2, "{l}");
    let (s, v) = t.jmap(&grace, send("gone@gmail.com")).await;
    assert_eq!((s, code_of(&v)), (422, "recipient_suppressed"));
    let (_, d) = t.op(M::GET, &format!("/op/v1/workspaces/{id}"), &team["read_only"], None).await;
    assert_eq!((d["mail"]["bounced"].as_i64(), d["suppressions"].as_i64()), (Some(2), Some(2)), "{}", d["mail"]);

    // Complaints from the engine's feedback reports: counted, and the complainer is suppressed.
    t.world.lock().unwrap().arf.push(json!({"id": "arf1", "from": "fbl@yahoo.com", "receivedAt": "2026-12-01T10:00:00Z",
        "report": {"feedbackType": "abuse", "originalMailFrom": "<grace@acmecorp.co>", "originalRcptTo": "<angry@yahoo.com>", "sourceIp": "192.0.2.10", "userAgent": "Yahoo FBL"}}));
    assert_eq!(fllare_gateway::operator_api::mailhealth::poll_complaints(&t.state).await.unwrap(), 1);
    assert_eq!(fllare_gateway::operator_api::mailhealth::poll_complaints(&t.state).await.unwrap(), 0, "read once");
    let (_, c) = t.op(M::GET, "/op/v1/deliverability/complaints", &team["read_only"], None).await;
    assert_eq!((c["complaints"][0]["recipient"].as_str(), c["complaints"][0]["workspaceId"].as_str()), (Some("angry@yahoo.com"), Some(id.as_str())));
    let (s, _) = t.jmap(&grace, send("angry@yahoo.com")).await;
    assert_eq!(s, 422);
    let (_, d) = t.op(M::GET, "/op/v1/deliverability?days=90", &team["read_only"], None).await;
    assert_eq!(d["platform"]["complaints"], 1);

    // Connecting the engine: the webhook is created with the secret, then removed.
    let o = &team["owner"];
    assert_eq!(code_of(&t.op(M::PUT, "/op/v1/engine/delivery-events", &team["operations"], Some(json!({"url": "http://x/internal/engine/events"}))).await.1), "insufficient_role");
    assert_eq!(code_of(&t.op(M::PUT, "/op/v1/engine/delivery-events", o, Some(json!({"url": "http://gateway:4000/elsewhere"}))).await.1), "invalid_url");
    let (s, e) = t.op(M::PUT, "/op/v1/engine/delivery-events", o, Some(json!({"url": "http://gateway:4000/internal/engine/events"}))).await;
    assert_eq!((s, e["deliveryEvents"]["connected"].as_bool(), e["deliveryEvents"]["enabledInEngine"].as_bool()), (200, Some(true), Some(true)), "{e}");
    {
        let w = t.world.lock().unwrap();
        let h = &w.webhooks[0];
        assert_eq!((h["signatureKey"]["secret"].as_str(), h["eventsPolicy"].as_str()), (Some(EVENTS_SECRET), Some("include")));
        assert!(h["events"]["delivery.dsn-perm-fail"] == true && h["events"]["delivery.delivered"] == true);
        assert_eq!(w.reloads, 1);
    }
    assert_eq!(t.op(M::PUT, "/op/v1/engine/delivery-events", o, Some(json!({"url": "http://gateway:4000/internal/engine/events"}))).await.0, 200);
    assert_eq!(t.world.lock().unwrap().webhooks.len(), 1, "connecting again updates the same webhook");
    assert_eq!(t.op(M::DELETE, "/op/v1/engine/delivery-events", o, None).await.0, 204);
    assert!(t.world.lock().unwrap().webhooks.is_empty());
    let (_, e) = t.op(M::GET, "/op/v1/engine", o, None).await;
    assert_eq!(e["deliveryEvents"]["connected"], false);
    assert!(e["capabilities"].as_array().unwrap().iter().any(|c| c["id"] == "message_history" && c["available"] == false));
}

/* ---------------- the queue ---------------- */

fn queued(id: &str, from: &str, to: &str, status: Value, created: &str) -> Value {
    json!({"id": id, "createdAt": created, "nextRetry": "2026-12-01T09:27:23Z", "blobId": "never-shown", "returnPath": from, "size": 316, "flags": {"authenticated": true},
        "recipients": {to: {"retryCount": 1, "retryDue": "2026-12-01T09:27:23Z", "notifyCount": 0, "notifyDue": "2026-12-02T09:25:18Z", "expires": {"@type": "Ttl", "expiresAt": "2026-12-04T09:25:18Z"}, "queueName": "remote", "status": status, "flags": {}}}})
}

#[tokio::test]
async fn the_queue_by_destination_with_retry_and_cancel() {
    let t = setup().await;
    let (id, _) = acme(&t).await;
    let team = t.team().await;
    {
        let mut w = t.world.lock().unwrap();
        // A real TemporaryFailure recorded from Stalwart v1.2.1.
        w.queue.push(queued("q1", "grace@acmecorp.co", "friend@mailinator.com", json!({"@type": "TemporaryFailure", "errorType": "tlsError", "errorMessage": "Handshake failed: invalid peer certificate: UnknownIssuer", "responseHostname": "mail.mailinator.com", "responseCode": null, "responseEnhanced": null, "responseMessage": null}), "2026-12-01T09:25:18Z"));
        w.queue.push(queued("q2", "kwame@fllare.test", "a@gmail.com", json!({"@type": "TemporaryFailure", "errorType": "unexpectedResponse", "responseHostname": "gmail-smtp-in.l.google.com", "responseCode": 421, "responseEnhanced": "4.7.0", "responseMessage": "Try again later"}), "2026-12-01T09:00:00Z"));
        w.queue.push(queued("q3", "kwame@fllare.test", "b@gmail.com", json!({"@type": "Scheduled"}), "2026-12-01T09:30:00Z"));
    }
    fllare_gateway::operator_api::queue::sample(&t.state).await.unwrap();
    let r = &team["read_only"];
    let (s, q) = t.op(M::GET, "/op/v1/queue", r, None).await;
    assert_eq!(s, 200, "{q}");
    let live = &q["live"];
    assert_eq!((live["messages"].as_u64(), live["deferred"].as_u64(), live["complete"].as_bool()), (Some(3), Some(2), Some(true)));
    assert_eq!((live["byDestination"][0]["domain"].as_str(), live["byDestination"][0]["recipients"].as_u64()), (Some("gmail.com"), Some(2)));
    assert!(live["reasons"].as_array().unwrap().iter().any(|r| r["reason"] == "smtp 4.7.0"));
    assert!(live["reasons"].as_array().unwrap().iter().any(|r| r["reason"] == "tlsError"));
    assert!(live["oldestAt"].as_str().unwrap().starts_with("2026-12-01T09:00:00"));
    assert_eq!(q["history"].as_array().unwrap().len(), 1, "one sample so far");
    assert!(live["bySender"].as_array().unwrap().iter().any(|s| s["organization"]["id"] == id.as_str()));
    let (_, l) = t.op(M::GET, "/op/v1/queue/messages?domain=mailinator.com", r, None).await;
    assert_eq!((l["matched"].as_u64(), l["messages"][0]["senderOrganization"]["id"].as_str()), (Some(1), Some(id.as_str())));
    let (_, m) = t.op(M::GET, "/op/v1/queue/messages/q1", r, None).await;
    let rc = &m["message"]["recipients"][0];
    assert_eq!((rc["status"].as_str(), rc["lastError"]["type"].as_str(), rc["lastError"]["remoteHost"].as_str()), (Some("temporary_failure"), Some("tlsError"), Some("mail.mailinator.com")));
    assert!(!m.to_string().contains("never-shown") && !m.to_string().contains("subject"), "no content and no blob reference");
    // Retry and cancel: Operations, audited.
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/queue/messages/q1/retry", &team["support"], Some(json!({}))).await.1), "insufficient_role");
    let (s, _) = t.op(M::POST, "/op/v1/queue/messages/q1/retry", &team["operations"], Some(json!({"reason": "certificate fixed"}))).await;
    assert_eq!(s, 200);
    assert_ne!(t.world.lock().unwrap().queue[0]["nextRetry"], "2026-12-01T09:27:23Z", "the next attempt moved to now");
    assert_eq!(t.op(M::POST, "/op/v1/queue/messages/zz/retry", &team["operations"], Some(json!({}))).await.0, 404);
    assert_eq!(code_of(&t.op(M::DELETE, "/op/v1/queue/messages/q2", &team["operations"], None).await.1), "reason_required");
    t.world.lock().unwrap().queue[1]["busy"] = json!(true);
    assert_eq!(code_of(&t.op(M::DELETE, "/op/v1/queue/messages/q2", &team["operations"], Some(json!({"reason": "sender asked"}))).await.1), "message_busy");
    t.world.lock().unwrap().queue[1]["busy"] = json!(false);
    assert_eq!(t.op(M::DELETE, "/op/v1/queue/messages/q2", &team["operations"], Some(json!({"reason": "sender asked"}))).await.0, 204);
    assert_eq!(t.op(M::GET, "/op/v1/queue/messages/q2", r, None).await.0, 404);
    let e = t.audit("queue.cancel").pop().unwrap();
    assert!(e["before"].as_str().unwrap().contains("a@gmail.com") && e["reason"] == "sender asked");
}

/* ---------------- DNS blocklists ---------------- */

#[tokio::test]
async fn blocklists_are_checked_with_the_resolver_and_cached() {
    let t = setup().await;
    let team = t.team().await;
    {
        let mut a = t.dns.a.lock().unwrap();
        a.insert("10.2.0.192.zen.spamhaus.org".into(), Answer::Found(vec!["127.0.0.2".parse().unwrap()]));
        a.insert("fllare.test.dbl.spamhaus.org".into(), Answer::Found(vec!["127.255.255.254".parse().unwrap()]));
        a.insert("10.2.0.192.bl.spamcop.net".into(), Answer::Failed);
    }
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/deliverability/blocklists/check", &team["support"], None).await.1), "insufficient_role");
    let (s, v) = t.op(M::POST, "/op/v1/deliverability/blocklists/check", &team["operations"], None).await;
    assert_eq!(s, 200, "{v}");
    let target = |n: &str| v["targets"].as_array().unwrap().iter().find(|x| x["target"] == n).cloned().unwrap();
    let ip = target("192.0.2.10");
    assert_eq!(ip["status"], "listed");
    let zen = ip["results"].as_array().unwrap().iter().find(|r| r["list"] == "spamhaus_zen").unwrap();
    assert!(zen["detail"].as_str().unwrap().contains("SBL") && zen["listedSince"].is_string());
    let cop = ip["results"].as_array().unwrap().iter().find(|r| r["list"] == "spamcop").unwrap();
    assert_eq!(cop["status"], "error", "a failed lookup is not 'clean'");
    let dom = target("fllare.test");
    assert_eq!(dom["status"], "incomplete");
    assert!(dom["results"].as_array().unwrap().iter().any(|r| r["detail"].as_str().unwrap().contains("public resolvers")));
    assert!(t.dns.asked.lock().unwrap().iter().any(|n| n == "fllare.test.multi.uribl.com"));
    assert!(!t.dns.asked.lock().unwrap().iter().any(|n| n.contains("sorbs")));
    // Cached; a second run within 15 minutes is refused (the lists' terms).
    let asked = t.dns.asked.lock().unwrap().len();
    let (s, v) = t.op(M::POST, "/op/v1/deliverability/blocklists/check", &team["operations"], None).await;
    assert_eq!((s, code_of(&v)), (429, "checked_recently"));
    let (_, g) = t.op(M::GET, "/op/v1/deliverability/blocklists", &team["read_only"], None).await;
    assert_eq!(g["listedTargets"], 1);
    assert_eq!(t.dns.asked.lock().unwrap().len(), asked, "reading results makes no lookups");
    let (_, j) = t.op(M::GET, "/op/v1/jobs/rbl", &team["read_only"], None).await;
    assert_eq!((j["job"]["history"][0]["trigger"].as_str(), j["job"]["history"][0]["by"].as_str()), (Some("manual"), Some("ops@fllare.test")));
}

/* ---------------- trust and safety, incidents, jobs, backups ---------------- */

#[tokio::test]
async fn abuse_cases_from_staff_and_the_abuse_mailbox() {
    let t = setup().await;
    let (id, _) = acme(&t).await;
    let team = t.team().await;
    let (ops, sup) = (&team["operations"], &team["support"]);
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/abuse", sup, Some(json!({"subject": "x"}))).await.1), "insufficient_role");
    let (s, v) = t.op(M::POST, "/op/v1/abuse", ops, Some(json!({"subject": "Phishing page", "category": "phishing", "workspaceId": id, "reporter": "cert@example.org"}))).await;
    assert_eq!(s, 201, "{v}");
    let cid = v["case"]["id"].as_i64().unwrap();
    assert_eq!(t.op(M::POST, &format!("/op/v1/abuse/{cid}/notes"), sup, Some(json!({"text": "Customer called, says the page is gone"}))).await.0, 201);
    assert_eq!(code_of(&t.op(M::PATCH, &format!("/op/v1/abuse/{cid}"), sup, Some(json!({"status": "resolved"}))).await.1), "insufficient_role");
    assert_eq!(code_of(&t.op(M::PATCH, &format!("/op/v1/abuse/{cid}"), ops, Some(json!({"assignee": "kwame@fllare.test"}))).await.1), "not_staff");
    assert_eq!(code_of(&t.op(M::PATCH, &format!("/op/v1/abuse/{cid}"), ops, Some(json!({"status": "resolved"}))).await.1), "outcome_required");
    let (s, v) = t.op(M::PATCH, &format!("/op/v1/abuse/{cid}"), ops, Some(json!({"status": "resolved", "assignee": "ops@fllare.test", "outcome": "Page removed, owner warned"}))).await;
    assert_eq!((s, v["case"]["status"].as_str(), v["case"]["assignee"].as_str()), (200, Some("resolved"), Some("ops@fllare.test")), "{v}");
    assert!(v["case"]["closedAt"].is_string());
    let (_, d) = t.op(M::GET, &format!("/op/v1/abuse/{cid}"), &team["read_only"], None).await;
    assert_eq!(d["notes"][0]["author"], "support@fllare.test");
    let e = t.audit("abuse.update").pop().unwrap();
    assert!(e["before"].as_str().unwrap().contains("\"open\"") && e["after"].as_str().unwrap().contains("\"resolved\""));

    // The abuse mailbox: each new message becomes a case, linked to the organization it names; read once.
    t.world.lock().unwrap().abuse.push(json!({"id": "m1", "from": [{"email": "abuse@bigmail.example"}], "subject": "Spam from acmecorp.co", "receivedAt": "2026-12-01T08:00:00Z",
        "preview": "We received unsolicited mail from grace@acmecorp.co (see headers).", "messageId": ["r1@bigmail.example"], "keywords": {}}));
    assert_eq!(fllare_gateway::operator_api::abuse::poll_mailbox(&t.state).await.unwrap(), 1);
    assert_eq!(fllare_gateway::operator_api::abuse::poll_mailbox(&t.state).await.unwrap(), 0);
    let (_, l) = t.op(M::GET, "/op/v1/abuse?status=open", &team["read_only"], None).await;
    let c = &l["cases"][0];
    assert_eq!((c["source"].as_str(), c["category"].as_str(), c["workspaceId"].as_str(), c["reporter"].as_str()), (Some("mailbox"), Some("spam"), Some(id.as_str()), Some("abuse@bigmail.example")), "{c}");
    assert_eq!(l["intake"]["mailbox"], "abuse@fllare.test");
    let (_, d) = t.op(M::GET, &format!("/op/v1/workspaces/{id}"), &team["read_only"], None).await;
    assert_eq!(d["openAbuseCases"], 1);
}

#[tokio::test]
async fn incidents_with_a_public_view_and_maintenance_windows() {
    let t = setup().await;
    let team = t.team().await;
    let ops = &team["operations"];
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/incidents", &team["support"], Some(json!({}))).await.1), "insufficient_role");
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/incidents", ops, Some(json!({"title": "x", "message": "y", "impact": "major", "components": ["nope"]}))).await.1), "invalid_components");
    let (s, v) = t
        .op(M::POST, "/op/v1/incidents", ops, Some(json!({"title": "Outbound mail delayed to Gmail (internal: IP 2 listed)", "publicTitle": "Delays sending to Gmail", "message": "We are looking into delays.", "impact": "major", "components": ["mail_delivery"], "public": true})))
        .await;
    assert_eq!((s, v["incident"]["status"].as_str()), (201, Some("investigating")), "{v}");
    let iid = v["incident"]["id"].as_i64().unwrap();
    let (s, _) = t.op(M::POST, &format!("/op/v1/incidents/{iid}/updates"), ops, Some(json!({"status": "identified", "message": "Internal: delisting requested at Spamhaus", "public": false}))).await;
    assert_eq!(s, 201);
    assert_eq!(code_of(&t.op(M::POST, &format!("/op/v1/incidents/{iid}/updates"), ops, Some(json!({"status": "scheduled", "message": "x"}))).await.1), "invalid_status");
    let (_, p) = t.op(M::GET, "/op/v1/incidents/public", &team["read_only"], None).await;
    assert_eq!(p["overall"], "partial_outage");
    assert_eq!(p["components"].as_array().unwrap().iter().find(|c| c["id"] == "mail_delivery").unwrap()["status"], "partial_outage");
    let pub_text = p.to_string();
    assert!(pub_text.contains("Delays sending to Gmail") && !pub_text.contains("IP 2 listed") && !pub_text.contains("Spamhaus") && !pub_text.contains("ops@fllare.test"), "public-safe: {p}");
    let (s, v) = t.op(M::POST, &format!("/op/v1/incidents/{iid}/updates"), ops, Some(json!({"status": "resolved", "message": "Delivery is back to normal.", "public": true}))).await;
    assert_eq!((s, v["incident"]["active"].as_bool()), (201, Some(false)));
    assert!(v["incident"]["resolvedAt"].is_string());
    // Maintenance needs a window.
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/incidents", ops, Some(json!({"kind": "maintenance", "title": "Engine upgrade", "message": "m", "components": ["mail_apps"]}))).await.1), "invalid_window");
    let (s, v) = t
        .op(M::POST, "/op/v1/incidents", ops, Some(json!({"kind": "maintenance", "title": "Engine upgrade", "message": "Short IMAP interruptions.", "components": ["mail_apps"], "public": true, "scheduledStart": "2099-01-01T02:00:00Z", "scheduledEnd": "2099-01-01T03:00:00Z"})))
        .await;
    assert_eq!((s, v["incident"]["status"].as_str()), (201, Some("scheduled")), "{v}");
    let (_, p) = t.op(M::GET, "/op/v1/incidents/public", &team["read_only"], None).await;
    assert_eq!((p["overall"].as_str(), p["scheduled"].as_array().unwrap().len(), p["recent"].as_array().unwrap().len()), (Some("operational"), 1, 1));
    let (_, l) = t.op(M::GET, "/op/v1/incidents?status=active", &team["read_only"], None).await;
    assert_eq!(l["incidents"].as_array().unwrap().len(), 1);
    let (s, v) = t.op(M::PATCH, &format!("/op/v1/incidents/{iid}"), ops, Some(json!({"impact": "minor"}))).await;
    assert_eq!((s, v["incident"]["impact"].as_str()), (200, Some("minor")));
    let e = t.audit("incident.status");
    assert_eq!(e.iter().map(|x| x["result"].as_str().unwrap()).collect::<Vec<_>>(), ["ok", "invalid_status", "ok"]);
}

#[tokio::test]
async fn jobs_engine_and_backups() {
    let dir = std::env::temp_dir().join(format!("fllare-op2-backups-{}", fllare_gateway::session::new_id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("last_backup.json"), r#"{"at":"2026-12-01T02:00:00Z","file":"fllare-backup-20261201T020000Z.tar.gz.enc","bytes":1234,"encrypted":true,"verified":true,"ok":true}"#).unwrap();
    std::fs::write(dir.join("backup_history.jsonl"), "{\"at\":\"2026-11-30T02:00:00Z\",\"ok\":false,\"error\":\"disk full\"}\n{\"at\":\"2026-12-01T02:00:00Z\",\"ok\":true,\"file\":\"fllare-backup-20261201T020000Z.tar.gz.enc\",\"bytes\":1234}\n").unwrap();
    std::fs::write(dir.join("fllare-backup-20261201T020000Z.tar.gz.enc"), b"x").unwrap();
    let t = setup_with(Some(dir.join("last_backup.json"))).await;
    let team = t.team().await;
    let r = &team["read_only"];
    let (_, j) = t.op(M::GET, "/op/v1/jobs", r, None).await;
    let job = |id: &str| j["jobs"].as_array().unwrap().iter().find(|x| x["id"] == id).cloned().unwrap();
    assert_eq!((job("queue_monitor")["runnable"].as_bool(), job("purge")["runnable"].as_bool()), (Some(true), Some(false)));
    assert_eq!(job("rbl")["everySeconds"], 21600);
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/jobs/purge/run", &team["operations"], None).await.1), "not_runnable");
    assert_eq!(code_of(&t.op(M::POST, "/op/v1/jobs/queue_monitor/run", &team["support"], None).await.1), "insufficient_role");
    let (s, v) = t.op(M::POST, "/op/v1/jobs/queue_monitor/run", &team["operations"], None).await;
    assert_eq!((s, v["outcome"].as_str(), v["job"]["status"].as_str()), (200, Some("queue sampled"), Some("ok")), "{v}");
    assert_eq!(v["job"]["history"][0]["trigger"], "manual");
    let (s, v) = t.op(M::POST, "/op/v1/jobs/audit_retention/run", &team["operations"], None).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(t.op(M::POST, "/op/v1/jobs/nope/run", &team["operations"], None).await.0, 404);
    // Engine and versions: the pin, with the running digest unknown (never a guess).
    let (_, e) = t.op(M::GET, "/op/v1/engine", r, None).await;
    assert_eq!((e["engine"]["pinnedVersion"].as_str(), e["engine"]["matchesPin"].is_null()), (Some("v1.2.1"), true), "{e}");
    assert_eq!(e["queue"]["available"], true);
    // Backups: the marker, the history the script appends, the archives present.
    let (s, b) = t.op(M::GET, "/op/v1/backups", r, None).await;
    assert_eq!(s, 200, "{b}");
    assert_eq!((b["last"]["ok"].as_bool(), b["history"].as_array().unwrap().len(), b["history"][0]["ok"].as_bool()), (Some(true), 2, Some(true)));
    assert_eq!((b["historyCounts"]["failed"].as_u64(), b["archives"][0]["encrypted"].as_bool()), (Some(1), Some(true)));
    let _ = std::fs::remove_dir_all(dir);
}

/* ---------------- the OpenAPI file matches the routes ---------------- */

#[test]
fn every_route_is_documented_with_its_permission() {
    let yaml = std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/operator-api.yaml")).unwrap();
    let (mut path, mut method, mut documented) = (String::new(), String::new(), Vec::new());
    for line in yaml.lines() {
        if let Some(p) = line.strip_prefix("  /").and_then(|p| p.strip_suffix(':')) {
            path = format!("/{p}");
        } else if let Some(m) = line.strip_prefix("    ").and_then(|m| m.strip_suffix(':')).filter(|m| ["get", "post", "put", "patch", "delete"].contains(m)) {
            method = m.to_ascii_uppercase();
        } else if let Some(p) = line.strip_prefix("      x-permission: ") {
            documented.push((method.clone(), path.clone(), p.to_string()));
        }
    }
    for (m, p, perm) in fllare_gateway::operator_api::RULES {
        assert!(documented.iter().any(|(dm, dp, dperm)| dm == m && dp == p && dperm == perm.as_str()), "{m} {p} ({}) is not in docs/operator-api.yaml with its x-permission", perm.as_str());
    }
    assert_eq!(documented.iter().filter(|d| d.2 != "none").count(), fllare_gateway::operator_api::RULES.len(), "every documented operation has a rule");
}
