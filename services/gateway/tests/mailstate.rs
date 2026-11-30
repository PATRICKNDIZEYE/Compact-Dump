//! Integration tests for preferences, server-side snooze and reminders, and
//! shared inboxes, against a stateful mock of Stalwart: JMAP sessions
//! (including the `user%admin` master login), the mail methods the worker
//! uses, and the `x:Account/*` management API with groups.

use std::{
    collections::BTreeMap,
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
use fllare_gateway::{build_router, config::Config, mailjobs, AppState};
use serde_json::{json, Map, Value};
use tokio::net::TcpListener;

const PW: &str = "pw";
const ADMIN_PW: &str = "adminpw";

#[derive(Clone)]
struct P {
    id: String,
    kind: &'static str,
    email: String,
    desc: Option<String>,
    role: &'static str,
    groups: Vec<String>,
}

#[derive(Default)]
struct World {
    principals: Vec<P>,
    /// account id → email id → email object
    mail: BTreeMap<String, BTreeMap<String, Value>>,
    /// account id → Sieve scripts (id, name, active)
    sieve: BTreeMap<String, Vec<(String, String, bool)>>,
    /// Every Authorization user seen on `/jmap/` (decoded `user` part).
    jmap_users: Vec<String>,
    next: u32,
}

type Shared = Arc<Mutex<World>>;

fn p(id: &str, kind: &'static str, email: &str, role: &'static str) -> P {
    P { id: id.into(), kind, email: email.into(), desc: None, role, groups: vec![] }
}

fn seed() -> World {
    World {
        principals: vec![
            p("b", "User", "admin@fllare.test", "Admin"),
            p("c", "User", "amara@fllare.test", "User"),
            p("o", "User", "elena@fllare.test", "User"),
            p("s", "User", "tom@fllare.test", "User"),
            p("x", "User", "zed@other.test", "User"),
        ],
        next: 100,
        ..Default::default()
    }
}

fn acct_of(w: &World, email: &str) -> Option<String> {
    w.principals.iter().find(|p| p.email == email).map(|p| p.id.clone())
}

fn decode(auth: &str) -> Option<(String, String)> {
    let b = STANDARD.decode(auth.strip_prefix("Basic ")?).ok()?;
    let s = String::from_utf8(b).ok()?;
    let (u, pw) = s.split_once(':')?;
    Some((u.to_string(), pw.to_string()))
}

/// The user a request acts as: a plain login, or `user%admin` with the admin
/// secret (master login). `admin` itself for management calls.
fn who(h: &HeaderMap) -> Option<(String, String)> {
    let (u, pw) = decode(h.get("authorization")?.to_str().ok()?)?;
    if let Some((user, master)) = u.split_once('%') {
        return (master == "admin" && pw == ADMIN_PW).then(|| (user.to_string(), u.clone()));
    }
    if u == "admin" {
        return (pw == ADMIN_PW).then(|| (u.clone(), u.clone()));
    }
    (pw == PW).then(|| (u.clone(), u))
}

fn session(w: &World, user: &str) -> Value {
    let me = w.principals.iter().find(|p| p.email == user).unwrap();
    let mut accounts = Map::new();
    accounts.insert(me.id.clone(), json!({"name": user, "isPersonal": true}));
    for g in &me.groups {
        if let Some(gp) = w.principals.iter().find(|p| &p.id == g) {
            accounts.insert(gp.id.clone(), json!({"name": gp.email, "isPersonal": false}));
        }
    }
    json!({"username": user, "accounts": accounts, "primaryAccounts": {"urn:ietf:params:jmap:mail": me.id}})
}

fn resolve(args: &Value, out: &[Value]) -> Vec<String> {
    if let Some(ids) = args.get("ids").and_then(Value::as_array) {
        return ids.iter().filter_map(|v| v.as_str().map(str::to_string)).collect();
    }
    let Some(r) = args.get("#ids") else { return vec![] };
    let tag = r["resultOf"].as_str().unwrap();
    let path = r["path"].as_str().unwrap();
    let field = path.rsplit('/').next().unwrap();
    let prev = out.iter().find(|m| m[2] == tag).unwrap();
    if path.starts_with("/list/*/") {
        let mut ids = vec![];
        for item in prev[1]["list"].as_array().unwrap() {
            match &item[field] {
                Value::String(s) => ids.push(s.clone()),
                Value::Array(a) => ids.extend(a.iter().filter_map(|v| v.as_str().map(str::to_string))),
                _ => {}
            }
        }
        return ids;
    }
    prev[1][field].as_array().unwrap().iter().filter_map(|v| v.as_str().map(str::to_string)).collect()
}

fn principal_json(p: &P) -> Value {
    let groups: Map<String, Value> = p.groups.iter().map(|g| (g.clone(), json!(true))).collect();
    json!({"id": p.id, "@type": p.kind, "emailAddress": p.email, "description": p.desc,
        "roles": {"@type": p.role}, "memberGroupIds": groups})
}

fn jmap(w: &mut World, user: &str, body: &Value) -> Value {
    let mut out: Vec<Value> = vec![];
    for call in body["methodCalls"].as_array().unwrap() {
        let (name, args, tag) = (call[0].as_str().unwrap(), &call[1], call[2].clone());
        let acct = args["accountId"].as_str().unwrap_or("").to_string();
        let resp = match name {
            "Mailbox/get" => json!({"list": [
                {"id": "inbox", "role": "inbox"}, {"id": "arch", "role": "archive"}, {"id": "sent", "role": "sent"}]}),
            "Email/query" => {
                let kw = args.pointer("/filter/hasKeyword").and_then(Value::as_str).unwrap_or("");
                let box_ = w.mail.entry(acct.clone()).or_default();
                let ids: Vec<Value> =
                    box_.values().filter(|e| e["keywords"].get(kw).is_some()).map(|e| e["id"].clone()).collect();
                json!({"ids": ids})
            }
            "Identity/get" => json!({"list": [{"id": "i1", "email": user}]}),
            "Email/get" => {
                let ids = resolve(args, &out);
                let box_ = w.mail.entry(acct.clone()).or_default();
                let list: Vec<Value> = ids.iter().filter_map(|i| box_.get(i).cloned()).collect();
                json!({"list": list})
            }
            "Thread/get" => {
                let ids = resolve(args, &out);
                let box_ = w.mail.entry(acct.clone()).or_default();
                let list: Vec<Value> = ids
                    .iter()
                    .filter_map(|t| {
                        let e: Vec<Value> =
                            box_.values().filter(|e| e["threadId"] == t.as_str()).map(|e| e["id"].clone()).collect();
                        (!e.is_empty()).then(|| json!({"id": t, "emailIds": e}))
                    })
                    .collect();
                json!({"list": list})
            }
            "Email/set" => {
                let box_ = w.mail.entry(acct.clone()).or_default();
                let mut updated = Map::new();
                let mut not = Map::new();
                for (id, patch) in args["update"].as_object().unwrap() {
                    let Some(e) = box_.get_mut(id) else {
                        not.insert(id.clone(), json!({"type": "notFound"}));
                        continue;
                    };
                    for (k, v) in patch.as_object().unwrap() {
                        let (field, key) = k.split_once('/').unwrap();
                        let obj = e[field].as_object_mut().unwrap();
                        if v.is_null() {
                            obj.remove(key);
                        } else {
                            obj.insert(key.to_string(), v.clone());
                        }
                    }
                    updated.insert(id.clone(), Value::Null);
                }
                json!({"updated": updated, "notUpdated": not})
            }
            "SieveScript/get" => {
                let list: Vec<Value> = w.sieve.get(&acct).cloned().unwrap_or_default().into_iter()
                    .map(|(id, name, on)| json!({"id": id, "name": name, "isActive": on})).collect();
                json!({"list": list})
            }
            "SieveScript/set" => {
                let on = args["onSuccessActivateScript"].as_str().unwrap_or("").to_string();
                for s in w.sieve.entry(acct.clone()).or_default() {
                    s.2 = s.0 == on;
                }
                json!({})
            }
            "x:Account/query" => json!({"ids": w.principals.iter().map(|p| p.id.clone()).collect::<Vec<_>>()}),
            "x:Account/get" => {
                let ids = resolve(args, &out);
                json!({"list": w.principals.iter().filter(|p| ids.contains(&p.id)).map(principal_json).collect::<Vec<_>>()})
            }
            "x:Domain/query" => json!({"ids": ["d1"]}),
            "x:Account/set" => {
                let mut res = json!({});
                if let Some(c) = args.get("create").and_then(Value::as_object) {
                    for (k, v) in c {
                        w.next += 1;
                        let id = format!("g{}", w.next);
                        let email = format!("{}@fllare.test", v["name"].as_str().unwrap());
                        w.principals.push(P {
                            id: id.clone(),
                            kind: "Group",
                            email,
                            desc: v["description"].as_str().map(str::to_string),
                            role: "Default",
                            groups: vec![],
                        });
                        res["created"][k] = json!({"id": id});
                    }
                }
                if let Some(u) = args.get("update").and_then(Value::as_object) {
                    for (id, patch) in u {
                        let p = w.principals.iter_mut().find(|p| &p.id == id).unwrap();
                        for (k, v) in patch.as_object().unwrap() {
                            let g = k.strip_prefix("memberGroupIds/").unwrap().to_string();
                            p.groups.retain(|x| x != &g);
                            if v == &json!(true) {
                                p.groups.push(g);
                            }
                        }
                        res["updated"][id] = Value::Null;
                    }
                }
                if let Some(d) = args.get("destroy").and_then(Value::as_array) {
                    let ids: Vec<String> = d.iter().map(|v| v.as_str().unwrap().to_string()).collect();
                    // Like Stalwart: a group with members is `objectIsLinked`.
                    let linked: Vec<String> =
                        ids.iter().filter(|g| w.principals.iter().any(|p| p.groups.contains(g))).cloned().collect();
                    if !linked.is_empty() {
                        res["notDestroyed"] = linked.iter().map(|g| (g.clone(), json!({"type": "objectIsLinked"}))).collect::<Map<_, _>>().into();
                    }
                    let ids: Vec<String> = ids.into_iter().filter(|g| !linked.contains(g)).collect();
                    w.principals.retain(|p| !ids.contains(&p.id));
                    for p in &mut w.principals {
                        p.groups.retain(|g| !ids.contains(g));
                    }
                    res["destroyed"] = json!(ids);
                }
                res
            }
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

async fn mock() -> (String, Shared) {
    let world: Shared = Arc::new(Mutex::new(seed()));
    let (w1, w2) = (world.clone(), world.clone());
    let app = Router::new()
        .route(
            "/jmap/session",
            get(move |h: HeaderMap| {
                let w = w1.clone();
                async move {
                    let w = w.lock().unwrap();
                    match who(&h).filter(|(u, _)| acct_of(&w, u).is_some()) {
                        Some((u, _)) => Json(session(&w, &u)).into_response(),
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
                    let Some((user, raw)) = who(&h) else { return StatusCode::UNAUTHORIZED.into_response() };
                    let mut w = w.lock().unwrap();
                    w.jmap_users.push(raw);
                    Json(jmap(&mut w, &user, &body)).into_response()
                }
            }),
        );
    (serve(app).await, world)
}

struct T {
    gw: String,
    world: Shared,
    state: AppState,
    http: reqwest::Client,
}

async fn setup() -> T {
    let (upstream, world) = mock().await;
    let config = Config {
        stalwart_url: upstream,
        admin_user: "admin".into(),
        admin_password: ADMIN_PW.into(),
        admin_token: None,
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: vec!["amara@fllare.test".into()],
        audit_log: std::env::temp_dir().join("fllare-test-audit.log"),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: Vec::new(),
        production: false,
        backup_marker: None,
    };
    let state = AppState::new(config).unwrap();
    T { gw: serve(build_router(state.clone())).await, world, state, http: reqwest::Client::new() }
}

impl T {
    async fn cookie(&self, email: &str) -> String {
        let r = self
            .http
            .post(format!("{}/api/v1/auth/login", self.gw))
            .json(&json!({"email": email, "password": PW}))
            .send()
            .await
            .unwrap();
        assert_eq!(r.status(), 200, "login {email}");
        r.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_string()
    }

    async fn call(&self, method: &str, path: &str, cookie: Option<&str>, body: Option<Value>) -> (u16, Value) {
        let m = reqwest::Method::from_bytes(method.as_bytes()).unwrap();
        let mut b = self.http.request(m.clone(), format!("{}{path}", self.gw));
        if let Some(c) = cookie {
            b = b.header("cookie", c);
        }
        if m != reqwest::Method::GET {
            b = b.header("x-fllare-request", "1");
        }
        if let Some(v) = body {
            b = b.json(&v);
        }
        let r = b.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }

    fn put_email(&self, acct: &str, e: Value) {
        let id = e["id"].as_str().unwrap().to_string();
        self.world.lock().unwrap().mail.entry(acct.into()).or_default().insert(id, e);
    }

    fn email(&self, acct: &str, id: &str) -> Value {
        self.world.lock().unwrap().mail[acct][id].clone()
    }
}

fn code(v: &Value) -> &str {
    v["error"]["code"].as_str().unwrap_or("")
}

fn mail(id: &str, thread: &str, from: &str, at: &str, boxes: &[&str], kw: &[&str]) -> Value {
    let m: Map<String, Value> = boxes.iter().map(|b| (b.to_string(), json!(true))).collect();
    let k: Map<String, Value> = kw.iter().map(|b| (b.to_string(), json!(true))).collect();
    json!({"id": id, "threadId": thread, "from": [{"email": from}], "receivedAt": at, "mailboxIds": m, "keywords": k})
}

/* ---------------- prefs ---------------- */

#[tokio::test]
async fn prefs_need_a_session_and_csrf() {
    let t = setup().await;
    assert_eq!(t.call("GET", "/api/v1/prefs", None, None).await.0, 401);
    let c = t.cookie("elena@fllare.test").await;
    let r = t
        .http
        .put(format!("{}/api/v1/prefs/vips", t.gw))
        .header("cookie", &c)
        .json(&json!(["a@b"]))
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 403, "PUT without the CSRF header");
}

#[tokio::test]
async fn prefs_round_trip_per_user() {
    let t = setup().await;
    let elena = t.cookie("elena@fllare.test").await;
    let tom = t.cookie("tom@fllare.test").await;
    assert_eq!(t.call("PUT", "/api/v1/prefs/mail.vips", Some(&elena), Some(json!(["a@x.com"]))).await.0, 204);
    assert_eq!(t.call("PUT", "/api/v1/prefs/mail.notes", Some(&elena), Some(json!({"a@x.com": "likes tea"}))).await.0, 204);
    assert_eq!(t.call("PUT", "/api/v1/prefs/mail.vips", Some(&elena), Some(json!(["b@x.com"]))).await.0, 204);
    let (s, v) = t.call("GET", "/api/v1/prefs", Some(&elena), None).await;
    assert_eq!(s, 200);
    assert_eq!(v, json!({"mail.notes": {"a@x.com": "likes tea"}, "mail.vips": ["b@x.com"]}));
    assert_eq!(t.call("GET", "/api/v1/prefs", Some(&tom), None).await.1, json!({}), "other users see nothing");
    assert_eq!(t.call("DELETE", "/api/v1/prefs/mail.vips", Some(&elena), None).await.0, 204);
    assert_eq!(t.call("DELETE", "/api/v1/prefs/mail.vips", Some(&elena), None).await.0, 204, "idempotent");
    assert_eq!(t.call("GET", "/api/v1/prefs", Some(&elena), None).await.1, json!({"mail.notes": {"a@x.com": "likes tea"}}));
}

#[tokio::test]
async fn prefs_validate_key_body_size_and_count() {
    let t = setup().await;
    let c = t.cookie("elena@fllare.test").await;
    let (s, v) = t.call("PUT", "/api/v1/prefs/Bad%20Key", Some(&c), Some(json!(1))).await;
    assert_eq!((s, code(&v)), (400, "invalid_key"));
    let r = t
        .http
        .put(format!("{}/api/v1/prefs/k", t.gw))
        .header("cookie", &c)
        .header("x-fllare-request", "1")
        .body("{not json")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 400);
    // Exactly 64 KB is accepted, one byte more is not.
    let fits = format!("\"{}\"", "a".repeat(64 * 1024 - 2));
    let big = format!("\"{}\"", "a".repeat(64 * 1024 - 1));
    for (body, want) in [(fits, 204), (big, 413)] {
        let r = t
            .http
            .put(format!("{}/api/v1/prefs/big", t.gw))
            .header("cookie", &c)
            .header("x-fllare-request", "1")
            .body(body)
            .send()
            .await
            .unwrap();
        assert_eq!(r.status().as_u16(), want);
    }
    for i in 1..200 {
        assert_eq!(t.call("PUT", &format!("/api/v1/prefs/k{i}"), Some(&c), Some(json!(i))).await.0, 204);
    }
    let (s, v) = t.call("PUT", "/api/v1/prefs/one-too-many", Some(&c), Some(json!(1))).await;
    assert_eq!((s, code(&v)), (422, "too_many_keys"));
    assert_eq!(t.call("PUT", "/api/v1/prefs/k1", Some(&c), Some(json!("updated"))).await.0, 204, "updates still work at the cap");
}

/* ---------------- snooze ---------------- */

#[tokio::test]
async fn snooze_api_validates_and_lists() {
    let t = setup().await;
    let c = t.cookie("elena@fllare.test").await;
    assert_eq!(t.call("GET", "/api/v1/mail/snooze", None, None).await.0, 401);
    let (s, v) = t.call("POST", "/api/v1/mail/snooze", Some(&c), Some(json!({"emailIds": ["e1"], "until": "soon"}))).await;
    assert_eq!((s, code(&v)), (422, "invalid_until"));
    let (s, v) = t.call("POST", "/api/v1/mail/snooze", Some(&c), Some(json!({"emailIds": ["../x"], "until": "2026-12-01T09:00:00Z"}))).await;
    assert_eq!((s, code(&v)), (422, "invalid_ids"));
    let (s, v) = t.call("POST", "/api/v1/mail/snooze", Some(&c), Some(json!({"emailIds": ["e1", "e2", "e1"], "until": "2026-12-01T10:00:00+01:00"}))).await;
    assert_eq!(s, 200);
    assert_eq!(v, json!({"count": 2, "until": "2026-12-01T09:00:00Z"}));
    let (_, v) = t.call("GET", "/api/v1/mail/snooze", Some(&c), None).await;
    assert_eq!(v, json!({"e1": "2026-12-01T09:00:00Z", "e2": "2026-12-01T09:00:00Z"}));
    assert_eq!(t.call("DELETE", "/api/v1/mail/snooze/e1", Some(&c), None).await.0, 204);
    let (_, v) = t.call("GET", "/api/v1/mail/snooze", Some(&c), None).await;
    assert_eq!(v, json!({"e2": "2026-12-01T09:00:00Z"}));
    let tom = t.cookie("tom@fllare.test").await;
    assert_eq!(t.call("GET", "/api/v1/mail/snooze", Some(&tom), None).await.1, json!({}));
}

#[tokio::test]
async fn worker_wakes_snoozed_mail_with_the_master_login() {
    let t = setup().await;
    let c = t.cookie("elena@fllare.test").await;
    t.put_email("o", mail("e1", "t1", "x@y.z", "2026-11-01T10:00:00Z", &["arch"], &["$snoozed", "$seen"]));
    t.put_email("o", mail("e2", "t1", "x@y.z", "2026-11-02T10:00:00Z", &["arch", "lbl"], &["$snoozed", "$seen"]));
    // Un-snoozed elsewhere in the meantime: must be left alone.
    t.put_email("o", mail("e3", "t2", "x@y.z", "2026-11-03T10:00:00Z", &["arch"], &["$seen"]));
    let now = fllare_gateway::db::now();
    let past = fllare_gateway::audit::format_utc((now - 5) as u64);
    let later = fllare_gateway::audit::format_utc((now + 3600) as u64);
    t.call("POST", "/api/v1/mail/snooze", Some(&c), Some(json!({"emailIds": ["e1", "e2", "e3"], "until": past}))).await;
    t.put_email("o", mail("e4", "t4", "x@y.z", "2026-11-04T10:00:00Z", &["arch"], &["$snoozed"]));
    t.call("POST", "/api/v1/mail/snooze", Some(&c), Some(json!({"emailIds": ["e4"], "until": later}))).await;
    // Signed out: the worker needs no session.
    t.call("POST", "/api/v1/auth/logout", Some(&c), None).await;

    let rep = mailjobs::tick(&t.state, now, false).await.unwrap();
    assert_eq!((rep.woken, rep.failed), (2, 0));
    let e1 = t.email("o", "e1");
    assert_eq!(e1["mailboxIds"], json!({"inbox": true}));
    assert_eq!(e1["keywords"], json!({"$seen": true}), "older message stays read");
    let e2 = t.email("o", "e2");
    assert_eq!(e2["mailboxIds"], json!({"inbox": true, "lbl": true}), "labels are kept, Archive is left");
    assert_eq!(e2["keywords"], json!({}), "newest message becomes unread");
    assert_eq!(t.email("o", "e3")["mailboxIds"], json!({"arch": true}));
    assert_eq!(t.email("o", "e4")["keywords"], json!({"$snoozed": true}), "not due yet");
    let users = t.world.lock().unwrap().jmap_users.clone();
    assert!(users.iter().all(|u| u == "elena@fllare.test%admin"), "{users:?}");
    let c = t.cookie("elena@fllare.test").await;
    assert_eq!(t.call("GET", "/api/v1/mail/snooze", Some(&c), None).await.1, json!({"e4": later}));
    assert_eq!(mailjobs::tick(&t.state, now, false).await.unwrap().woken, 0, "done rows are gone");
}

#[tokio::test]
async fn failed_wakes_are_retried_later() {
    let t = setup().await;
    let c = t.cookie("elena@fllare.test").await;
    let now = fllare_gateway::db::now();
    t.call("POST", "/api/v1/mail/snooze", Some(&c), Some(json!({"emailIds": ["e1"], "until": fllare_gateway::audit::format_utc((now - 1) as u64)}))).await;
    // The account disappears from Stalwart: the master login fails.
    t.world.lock().unwrap().principals.retain(|p| p.id != "o");
    let rep = mailjobs::tick(&t.state, now, false).await.unwrap();
    assert_eq!(rep.failed, 1);
    assert_eq!(mailjobs::tick(&t.state, now + 30, false).await.unwrap().failed, 0, "backed off");
    assert_eq!(mailjobs::tick(&t.state, now + 61, false).await.unwrap().failed, 1, "retried");
}

/* ---------------- reminders ---------------- */

#[tokio::test]
async fn reminder_fires_when_nobody_replied() {
    let t = setup().await;
    let c = t.cookie("elena@fllare.test").await;
    t.put_email("o", mail("s1", "t1", "elena@fllare.test", "2026-11-01T10:00:00Z", &["sent"], &["$seen", "$remind"]));
    // A later message from the user herself is not a reply.
    t.put_email("o", mail("s2", "t1", "Elena@Fllare.test", "2026-11-02T10:00:00Z", &["sent"], &["$seen"]));
    let now = fllare_gateway::db::now();
    let (s, v) = t
        .call("POST", "/api/v1/mail/remind", Some(&c), Some(json!({"emailId": "s1", "threadId": "t1", "until": fllare_gateway::audit::format_utc((now - 1) as u64)})))
        .await;
    assert_eq!(s, 201, "{v}");
    let rep = mailjobs::tick(&t.state, now, false).await.unwrap();
    assert_eq!((rep.fired, rep.discovered), (1, 0), "already registered");
    let s1 = t.email("o", "s1");
    assert_eq!(s1["mailboxIds"], json!({"sent": true, "inbox": true}));
    assert_eq!(s1["keywords"], json!({"$reminder": true}));
    assert_eq!(t.call("GET", "/api/v1/mail/remind", Some(&c), None).await.1, json!([]));
}

#[tokio::test]
async fn reminder_cancels_on_reply_even_before_due() {
    let t = setup().await;
    let c = t.cookie("elena@fllare.test").await;
    t.put_email("o", mail("s1", "t1", "elena@fllare.test", "2026-11-01T10:00:00Z", &["sent"], &["$seen", "$remind"]));
    let now = fllare_gateway::db::now();
    let until = fllare_gateway::audit::format_utc((now + 86400) as u64);
    t.call("POST", "/api/v1/mail/remind", Some(&c), Some(json!({"emailId": "s1", "threadId": "t1", "until": until}))).await;
    t.call("POST", "/api/v1/mail/remind", Some(&c), Some(json!({"emailId": "gone", "threadId": "t9", "until": until}))).await;
    // Reply scan with no reply yet: nothing changes.
    let rep = mailjobs::tick(&t.state, now, true).await.unwrap();
    assert_eq!((rep.fired, rep.cancelled), (0, 1), "the missing email is dropped");
    assert_eq!(t.call("GET", "/api/v1/mail/remind", Some(&c), None).await.1, json!([{"emailId": "s1", "threadId": "t1", "until": until}]));
    // An earlier message from someone else does not count; a later one does.
    t.put_email("o", mail("r0", "t1", "tom@fllare.test", "2026-10-30T10:00:00Z", &["inbox"], &[]));
    assert_eq!(mailjobs::tick(&t.state, now, true).await.unwrap().cancelled, 0);
    t.put_email("o", mail("r1", "t1", "tom@fllare.test", "2026-11-03T10:00:00Z", &["inbox"], &[]));
    let rep = mailjobs::tick(&t.state, now, true).await.unwrap();
    assert_eq!((rep.fired, rep.cancelled), (0, 1));
    assert_eq!(t.email("o", "s1")["keywords"], json!({"$seen": true}), "$remind removed, nothing else");
    assert_eq!(t.email("o", "s1")["mailboxIds"], json!({"sent": true}));
    assert_eq!(t.call("GET", "/api/v1/mail/remind", Some(&c), None).await.1, json!([]));
}

#[tokio::test]
async fn remind_api_validates_and_deletes() {
    let t = setup().await;
    let c = t.cookie("elena@fllare.test").await;
    let (s, v) = t.call("POST", "/api/v1/mail/remind", Some(&c), Some(json!({"emailId": "s1", "threadId": "t/1", "until": "2026-12-01T09:00:00Z"}))).await;
    assert_eq!((s, code(&v)), (422, "invalid_ids"));
    t.call("POST", "/api/v1/mail/remind", Some(&c), Some(json!({"emailId": "s1", "threadId": "t1", "until": "2026-12-01T09:00:00Z"}))).await;
    assert_eq!(t.call("DELETE", "/api/v1/mail/remind/s1", Some(&c), None).await.0, 204);
    assert_eq!(t.call("GET", "/api/v1/mail/remind", Some(&c), None).await.1, json!([]));
}

/* ---------------- shared inboxes ---------------- */

#[tokio::test]
async fn admin_creates_and_manages_shared_inboxes() {
    let t = setup().await;
    let admin = t.cookie("amara@fllare.test").await;
    let elena = t.cookie("elena@fllare.test").await;
    let body = json!({"localPart": "support", "name": "Support", "members": ["elena@fllare.test", "TOM@fllare.test"]});
    assert_eq!(t.call("POST", "/api/v1/admin/shared-inboxes", Some(&elena), Some(body.clone())).await.0, 403);
    let (s, v) = t
        .call("POST", "/api/v1/admin/shared-inboxes", Some(&admin), Some(json!({"localPart": "sales", "members": ["zed@other.test"]})))
        .await;
    assert_eq!((s, code(&v)), (422, "unknown_member"), "members from other domains are refused");
    let (s, v) = t
        .call("POST", "/api/v1/admin/shared-inboxes", Some(&admin), Some(json!({"localPart": "sales", "members": ["admin@fllare.test"]})))
        .await;
    assert_eq!((s, code(&v)), (422, "unknown_member"), "privileged accounts are out of scope");
    let (s, v) = t.call("POST", "/api/v1/admin/shared-inboxes", Some(&admin), Some(body.clone())).await;
    assert_eq!(s, 201, "{v}");
    assert_eq!(v["email"], "support@fllare.test");
    assert_eq!(v["name"], "Support");
    assert_eq!(v["members"], json!(["elena@fllare.test", "tom@fllare.test"]));
    let id = v["id"].as_str().unwrap().to_string();
    let (s, v) = t.call("POST", "/api/v1/admin/shared-inboxes", Some(&admin), Some(body)).await;
    assert_eq!((s, code(&v)), (409, "already_exists"));
    let (s, v) = t.call("POST", "/api/v1/admin/shared-inboxes", Some(&admin), Some(json!({"localPart": "elena"}))).await;
    assert_eq!((s, code(&v)), (409, "already_exists"), "user addresses are taken too");

    let (_, v) = t.call("GET", "/api/v1/admin/shared-inboxes", Some(&admin), None).await;
    assert_eq!(v.as_array().unwrap().len(), 1);
    let (s, v) = t
        .call("PUT", &format!("/api/v1/admin/shared-inboxes/{id}/members"), Some(&admin), Some(json!({"members": ["amara@fllare.test", "elena@fllare.test"]})))
        .await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["members"], json!(["amara@fllare.test", "elena@fllare.test"]));
    let tom = t.world.lock().unwrap().principals.iter().find(|p| p.id == "s").unwrap().groups.clone();
    assert!(tom.is_empty(), "tom was removed");

    let (s, v) = t.call("DELETE", &format!("/api/v1/admin/shared-inboxes/{id}"), Some(&admin), None).await;
    assert_eq!((s, code(&v)), (400, "confirm_mismatch"));
    let r = t
        .http
        .delete(format!("{}/api/v1/admin/shared-inboxes/{id}", t.gw))
        .header("cookie", &admin)
        .header("x-fllare-request", "1")
        .header("x-fllare-confirm", "support@fllare.test")
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 204);
    assert_eq!(t.call("GET", "/api/v1/admin/shared-inboxes", Some(&admin), None).await.1, json!([]));
    assert_eq!(t.call("PUT", &format!("/api/v1/admin/shared-inboxes/{id}/members"), Some(&admin), Some(json!({"members": []}))).await.0, 404);
}

#[tokio::test]
async fn members_assign_set_status_and_keep_notes() {
    let t = setup().await;
    let admin = t.cookie("amara@fllare.test").await;
    let (_, v) = t
        .call("POST", "/api/v1/admin/shared-inboxes", Some(&admin), Some(json!({"localPart": "support", "name": "Support", "members": ["elena@fllare.test", "tom@fllare.test"]})))
        .await;
    let g = v["id"].as_str().unwrap().to_string();
    t.put_email(&g, mail("m1", "t1", "cust@ex.org", "2026-11-01T10:00:00Z", &["inbox"], &[]));
    t.put_email(&g, mail("m2", "t1", "elena@fllare.test", "2026-11-02T10:00:00Z", &["sent"], &["$seen"]));
    let elena = t.cookie("elena@fllare.test").await;
    let tom = t.cookie("tom@fllare.test").await;
    let base = format!("/api/v1/shared/{g}/threads/t1");

    // Amara is an admin but not a member; her session has no such account.
    assert_eq!(t.call("GET", &base, Some(&admin), None).await.0, 404);
    assert_eq!(t.call("GET", &format!("/api/v1/shared/{g}/threads/nope"), Some(&elena), None).await.0, 404);
    let (s, v) = t.call("GET", &base, Some(&elena), None).await;
    assert_eq!(s, 200);
    assert_eq!((v["status"].as_str(), v["assignee"].clone()), (Some("open"), Value::Null));

    let (s, v) = t.call("PUT", &base, Some(&elena), Some(json!({"assignee": "amara@fllare.test"}))).await;
    assert_eq!((s, code(&v)), (422, "invalid_assignee"));
    let (s, v) = t.call("PUT", &base, Some(&elena), Some(json!({"status": "closed"}))).await;
    assert_eq!((s, code(&v)), (422, "invalid_status"));
    let (s, v) = t.call("PUT", &base, Some(&elena), Some(json!({"assignee": "Tom@fllare.test", "status": "done"}))).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!((v["assignee"].as_str(), v["status"].as_str(), v["updatedBy"].as_str()), (Some("tom@fllare.test"), Some("done"), Some("elena@fllare.test")));
    assert_eq!(t.email(&g, "m1")["keywords"], json!({"$fllare_done": true}));
    assert_eq!(t.email(&g, "m2")["keywords"], json!({"$seen": true, "$fllare_done": true}));
    assert!(t.world.lock().unwrap().jmap_users.iter().any(|u| u == "elena@fllare.test"), "status is written with the member's own login");
    let (_, v) = t.call("GET", &format!("/api/v1/shared/{g}/assignments"), Some(&tom), None).await;
    assert_eq!(v, json!({"t1": "tom@fllare.test"}));
    let (_, v) = t.call("GET", &format!("/api/v1/shared/{g}/members"), Some(&tom), None).await;
    assert_eq!(v.as_array().unwrap().iter().map(|m| m["email"].as_str().unwrap()).collect::<Vec<_>>(), vec!["elena@fllare.test", "tom@fllare.test"]);

    // A new customer message reopens the thread.
    t.put_email(&g, mail("m3", "t1", "cust@ex.org", "2026-11-03T10:00:00Z", &["inbox"], &[]));
    assert_eq!(t.call("GET", &base, Some(&tom), None).await.1["status"], "open");
    let (_, v) = t.call("PUT", &base, Some(&tom), Some(json!({"status": "open", "assignee": null}))).await;
    assert_eq!((v["status"].as_str(), v["assignee"].clone()), (Some("open"), Value::Null));
    assert_eq!(t.email(&g, "m1")["keywords"], json!({"$fllare_open": true}));

    let (s, n) = t.call("POST", &format!("{base}/notes"), Some(&elena), Some(json!({"body": "  Refund approved  "}))).await;
    assert_eq!(s, 201, "{n}");
    assert_eq!((n["author"].as_str(), n["body"].as_str()), (Some("elena@fllare.test"), Some("Refund approved")));
    let (s, v) = t.call("POST", &format!("{base}/notes"), Some(&elena), Some(json!({"body": "   "}))).await;
    assert_eq!((s, code(&v)), (422, "invalid_note"));
    let note = n["id"].as_i64().unwrap();
    let (s, v) = t.call("DELETE", &format!("{base}/notes/{note}"), Some(&tom), None).await;
    assert_eq!((s, code(&v)), (403, "not_author"));
    assert_eq!(t.call("GET", &base, Some(&tom), None).await.1["notes"].as_array().unwrap().len(), 1);
    assert_eq!(t.call("DELETE", &format!("{base}/notes/{note}"), Some(&elena), None).await.0, 204);
    assert_eq!(t.call("DELETE", &format!("{base}/notes/{note}"), Some(&elena), None).await.0, 404);
}

#[tokio::test]
async fn sent_remind_messages_are_discovered_for_signed_in_users() {
    let t = setup().await;
    let elena = t.cookie("elena@fllare.test").await;
    t.put_email("o", mail("s1", "t1", "elena@fllare.test", "2026-11-01T10:00:00Z", &["sent"], &["$seen", "$remind"]));
    t.put_email("o", mail("s2", "t2", "elena@fllare.test", "2026-11-01T10:00:00Z", &["sent"], &["$seen"]));
    // Tom has `$remind` mail but no session: not scanned.
    t.put_email("s", mail("x1", "t9", "tom@fllare.test", "2026-11-01T10:00:00Z", &["sent"], &["$remind"]));
    t.call("PUT", "/api/v1/prefs/mail.remind.hours", Some(&elena), Some(json!(24))).await;
    let far = 1_700_000_000; // before the message: nothing is due yet
    let rep = mailjobs::tick(&t.state, far, false).await.unwrap();
    assert_eq!((rep.discovered, rep.fired), (1, 0));
    let (_, v) = t.call("GET", "/api/v1/mail/remind", Some(&elena), None).await;
    assert_eq!(v, json!([{"emailId": "s1", "threadId": "t1", "until": "2026-11-02T10:00:00Z"}]));
    assert_eq!(mailjobs::tick(&t.state, far, false).await.unwrap().discovered, 0, "registered once");
    // Cancelling removes `$remind`, so it is not found again.
    assert_eq!(t.call("DELETE", "/api/v1/mail/remind/s1", Some(&elena), None).await.0, 204);
    assert_eq!(t.email("o", "s1")["keywords"], json!({"$seen": true}));
    assert_eq!(mailjobs::tick(&t.state, far, false).await.unwrap().discovered, 0);
    assert_eq!(t.call("GET", "/api/v1/mail/remind", Some(&elena), None).await.1, json!([]));
}

#[tokio::test]
async fn snoozes_in_a_shared_inbox_wake_in_that_account() {
    let t = setup().await;
    let admin = t.cookie("amara@fllare.test").await;
    let (_, v) = t
        .call("POST", "/api/v1/admin/shared-inboxes", Some(&admin), Some(json!({"localPart": "support", "members": ["elena@fllare.test"]})))
        .await;
    let g = v["id"].as_str().unwrap().to_string();
    t.put_email(&g, mail("m1", "t1", "cust@ex.org", "2026-11-01T10:00:00Z", &["arch"], &["$snoozed", "$seen"]));
    let elena = t.cookie("elena@fllare.test").await;
    let tom = t.cookie("tom@fllare.test").await;
    let now = fllare_gateway::db::now();
    let past = fllare_gateway::audit::format_utc((now - 1) as u64);
    let body = json!({"emailIds": ["m1"], "until": past, "accountId": g});
    assert_eq!(t.call("POST", "/api/v1/mail/snooze", Some(&tom), Some(body.clone())).await.0, 404, "not a member");
    assert_eq!(t.call("POST", "/api/v1/mail/snooze", Some(&elena), Some(body)).await.0, 200);
    assert_eq!(t.call("GET", &format!("/api/v1/mail/snooze?accountId={g}"), Some(&elena), None).await.1, json!({"m1": past}));
    assert_eq!(t.call("GET", "/api/v1/mail/snooze", Some(&elena), None).await.1, json!({}), "own account list is separate");
    let rep = mailjobs::tick(&t.state, now, false).await.unwrap();
    assert_eq!(rep.woken, 1);
    let m1 = t.email(&g, "m1");
    assert_eq!((m1["mailboxIds"].clone(), m1["keywords"].clone()), (json!({"inbox": true}), json!({})));
    assert_eq!(t.call("GET", &format!("/api/v1/mail/snooze?accountId={g}"), Some(&elena), None).await.1, json!({}));
}

#[tokio::test]
async fn worker_reactivates_rules_switched_off_by_auto_reply() {
    let t = setup().await;
    let elena = t.cookie("elena@fllare.test").await;
    // Auto-reply was turned on: Stalwart's "managed" script is active, ours is not.
    t.world.lock().unwrap().sieve.insert("o".into(), vec![("m".into(), "managed".into(), true), ("f".into(), "fllare".into(), false)]);
    let far = 1_700_000_000;
    // No enabled rules: nothing to repair.
    t.call("PUT", "/api/v1/prefs/mail.rules", Some(&elena), Some(json!([{"id": "r1", "enabled": false}]))).await;
    assert_eq!(mailjobs::tick(&t.state, far, false).await.unwrap().repaired, 0);
    t.call("PUT", "/api/v1/prefs/mail.rules", Some(&elena), Some(json!([{"id": "r1", "enabled": true}]))).await;
    assert_eq!(mailjobs::tick(&t.state, far, false).await.unwrap().repaired, 1);
    let s = t.world.lock().unwrap().sieve["o"].clone();
    assert_eq!(s, vec![("m".to_string(), "managed".to_string(), false), ("f".to_string(), "fllare".to_string(), true)]);
    assert_eq!(mailjobs::tick(&t.state, far, false).await.unwrap().repaired, 0, "already active");
}
