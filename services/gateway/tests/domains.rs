//! "Bring your domain" against a stateful mock of Stalwart, a scripted
//! authoritative-DNS source and a mock Cloudflare API.

use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    path::PathBuf,
    sync::{Arc, Mutex},
};

use axum::{
    extract::{Path as AxPath, Query},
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
    deliverability::{Answer, BoxFut, DnsSource},
    AppState,
};
use serde_json::{json, Value};
use tokio::net::TcpListener;

const PW: &str = "fllare-dev-1";

/* ---------------- mock Stalwart ---------------- */

#[derive(Default)]
struct World {
    domains: Vec<(String, String)>,
    accounts: Vec<(String, String, String)>, // id, email, password
    dkim: Vec<(String, String)>,             // id, domainId
    sent: Vec<Value>,
    next: u32,
}
type Shared = Arc<Mutex<World>>;

fn zone(d: &str) -> String {
    format!(
        "v1-ed25519-20261130._domainkey.{d}. IN TXT \"v=DKIM1; k=ed25519; h=sha256; p=ED25519KEY{d}\"\n\
         v1-rsa-20261130._domainkey.{d}. IN TXT (\n  \"v=DKIM1; k=rsa; h=sha256; p=MIIBRSA\"\n  \"KEY{d}\"\n)\n\
         {d}. IN TXT \"v=spf1 mx -all\"\n{d}. IN MX 10 mail.runcompact.com.\n\
         _dmarc.{d}. IN TXT \"v=DMARC1; p=reject; rua=mailto:postmaster@{d}\"\n\
         _imaps._tcp.{d}. IN SRV 0 1 993 mail.runcompact.com.\n\
         mta-sts.{d}. IN CNAME mail.runcompact.com.\n_mta-sts.{d}. IN TXT \"v=STSv1; id=1\"\n\
         _smtp._tls.{d}. IN TXT \"v=TLSRPTv1; rua=mailto:postmaster@{d}\"\n\
         autoconfig.{d}. IN CNAME mail.runcompact.com.\nautodiscover.{d}. IN CNAME mail.runcompact.com.\n"
    )
}

fn basic(user: &str, pw: &str) -> String {
    format!("Basic {}", STANDARD.encode(format!("{user}:{pw}")))
}

fn jmap(w: &mut World, body: &Value) -> Value {
    let mut out = Vec::new();
    for call in body["methodCalls"].as_array().unwrap() {
        let (name, args, tag) = (call[0].as_str().unwrap(), &call[1], call[2].clone());
        let resp = match name {
            "x:Domain/query" => {
                let want = args["filter"]["name"].as_str();
                json!({"ids": w.domains.iter().filter(|(_, n)| want.is_none_or(|x| x == n)).map(|(i, _)| i.clone()).collect::<Vec<_>>()})
            }
            "x:Domain/get" => {
                let ids: Vec<String> = match args.get("ids") {
                    Some(v) => v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect(),
                    None => w.domains.iter().map(|(i, _)| i.clone()).collect(),
                };
                json!({"list": w.domains.iter().filter(|(i, _)| ids.contains(i)).map(|(i, n)| json!({"id": i, "name": n, "dnsZoneFile": zone(n)})).collect::<Vec<_>>()})
            }
            "x:Domain/set" => {
                let mut r = json!({});
                if let Some(c) = args.get("create").and_then(Value::as_object) {
                    for (k, v) in c {
                        w.next += 1;
                        let id = format!("dom{}", w.next);
                        let n = v["name"].as_str().unwrap().to_string();
                        w.domains.push((id.clone(), n));
                        w.dkim.push((format!("k{}a", w.next), id.clone()));
                        w.dkim.push((format!("k{}b", w.next), id.clone()));
                        r["created"][k] = json!({"id": id});
                    }
                }
                if let Some(d) = args.get("destroy").and_then(Value::as_array) {
                    for id in d.iter().map(|x| x.as_str().unwrap()) {
                        if w.dkim.iter().any(|(_, dm)| dm == id) {
                            r["notDestroyed"][id] = json!({"type": "objectIsLinked"});
                        } else {
                            w.domains.retain(|(i, _)| i != id);
                            r["destroyed"] = json!([id]);
                        }
                    }
                }
                r
            }
            "x:DkimSignature/query" => json!({"ids": w.dkim.iter().map(|(i, _)| i.clone()).collect::<Vec<_>>()}),
            "x:DkimSignature/get" => json!({"list": w.dkim.iter().map(|(i, d)| json!({"id": i, "domainId": d})).collect::<Vec<_>>()}),
            "x:DkimSignature/set" => {
                let ids: Vec<String> = args["destroy"].as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect();
                w.dkim.retain(|(i, _)| !ids.contains(i));
                json!({"destroyed": ids})
            }
            "x:Account/query" => json!({"ids": w.accounts.iter().map(|(i, _, _)| i.clone()).collect::<Vec<_>>()}),
            "x:Account/get" => {
                let ids: Option<Vec<String>> = args.get("ids").map(|v| v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect());
                json!({"list": w.accounts.iter().filter(|(i, _, _)| ids.as_ref().is_none_or(|l| l.contains(i))).map(|(i, e, _)| json!({
                    "id": i, "@type": "User", "name": e.split('@').next().unwrap(), "emailAddress": e, "roles": {"@type": "User"}, "quotas": {}
                })).collect::<Vec<_>>()})
            }
            "x:Account/set" => {
                let mut r = json!({});
                if let Some(c) = args.get("create").and_then(Value::as_object) {
                    for (k, u) in c {
                        let dom = w.domains.iter().find(|(i, _)| Some(i.as_str()) == u["domainId"].as_str()).map(|(_, n)| n.clone()).unwrap_or_else(|| "fllare.test".into());
                        let email = format!("{}@{dom}", u["name"].as_str().unwrap());
                        if w.accounts.iter().any(|(_, e, _)| *e == email) {
                            r["notCreated"][k] = json!({"type": "primaryKeyViolation"});
                            continue;
                        }
                        w.next += 1;
                        let id = format!("a{}", w.next);
                        w.accounts.push((id.clone(), email, u["credentials"]["0"]["secret"].as_str().unwrap().to_string()));
                        r["created"][k] = json!({"id": id});
                    }
                }
                if let Some(u) = args.get("update").and_then(Value::as_object) {
                    for id in u.keys() {
                        r["updated"][id] = Value::Null;
                    }
                }
                if let Some(d) = args.get("destroy").and_then(Value::as_array) {
                    for id in d.iter().map(|x| x.as_str().unwrap()) {
                        w.accounts.retain(|(i, _, _)| i != id);
                        r["destroyed"] = json!([id]);
                    }
                }
                r
            }
            "Identity/get" => json!({"list": [{"id": "idn", "email": "amara@fllare.test"}]}),
            "Mailbox/get" => json!({"list": [{"id": "mb-d", "role": "drafts"}, {"id": "mb-s", "role": "sent"}]}),
            "Email/set" => {
                w.sent.push(args["create"]["m"].clone());
                json!({"created": {"m": {"id": "em1"}}})
            }
            "EmailSubmission/query" => json!({"ids": []}),
            "EmailSubmission/set" => json!({"created": {"s": {"id": "sub1"}}}),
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
    let world: Shared = Arc::new(Mutex::new(World {
        accounts: vec![
            ("c".into(), "amara@fllare.test".into(), PW.into()),
            ("d".into(), "kwame@fllare.test".into(), PW.into()),
        ],
        domains: vec![("b".into(), "fllare.test".into())],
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
                    let auth = h.get("authorization").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
                    let w = w.lock().unwrap();
                    if let Some(a) = w.accounts.iter().find(|(_, e, p)| basic(e, p) == auth) {
                        return Json(json!({"username": a.1})).into_response();
                    }
                    // Master login: user%admin:pw
                    if let Some(a) = w.accounts.iter().find(|(_, e, _)| basic(&format!("{e}%admin"), "pw") == auth) {
                        return Json(json!({"username": a.1, "primaryAccounts": {"urn:ietf:params:jmap:mail": format!("acc-{}", a.0)}})).into_response();
                    }
                    StatusCode::UNAUTHORIZED.into_response()
                }
            }),
        )
        .route(
            "/jmap/",
            post(move |h: HeaderMap, Json(body): Json<Value>| {
                let w = w2.clone();
                async move {
                    let auth = h.get("authorization").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
                    let mut w = w.lock().unwrap();
                    let master = w.accounts.iter().any(|(_, e, _)| basic(&format!("{e}%admin"), "pw") == auth);
                    if auth != basic("admin", "pw") && !master {
                        return StatusCode::UNAUTHORIZED.into_response();
                    }
                    Json(jmap(&mut w, &body)).into_response()
                }
            }),
        );
    (serve(app).await, world)
}

/* ---------------- scripted DNS ---------------- */

#[derive(Default)]
struct Dns {
    ns: Mutex<Option<Vec<String>>>,
    records: Mutex<HashMap<(String, RType), Vec<Rr>>>,
    txt: Mutex<HashMap<String, Vec<String>>>,
}

impl Dns {
    fn put(&self, name: &str, t: RType, values: &[&str], ttl: u32) {
        self.records.lock().unwrap().insert((name.to_string(), t), values.iter().map(|v| Rr { value: v.to_string(), ttl }).collect());
    }
}

impl AuthDns for Dns {
    fn delegation<'a>(&'a self, domain: &'a str) -> BoxFut<'a, Answer<Delegation>> {
        Box::pin(async move {
            match self.ns.lock().unwrap().clone() {
                Some(hosts) => Answer::Found(Delegation { zone: domain.to_string(), hosts, ips: vec![] }),
                None => Answer::Empty,
            }
        })
    }
    fn query<'a>(&'a self, _d: &'a Delegation, name: &'a str, t: RType) -> BoxFut<'a, Answer<Vec<Rr>>> {
        Box::pin(async move {
            match self.records.lock().unwrap().get(&(name.to_string(), t)) {
                Some(v) => Answer::Found(v.clone()),
                None => Answer::Empty,
            }
        })
    }
}

impl DnsSource for Dns {
    fn txt<'a>(&'a self, name: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async move { self.txt.lock().unwrap().get(name).cloned().map_or(Answer::Empty, Answer::Found) })
    }
    fn mx<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async { Answer::Failed })
    }
    fn ips<'a>(&'a self, _: &'a str) -> BoxFut<'a, Answer<Vec<IpAddr>>> {
        Box::pin(async { Answer::Failed })
    }
    fn ptr<'a>(&'a self, _: IpAddr) -> BoxFut<'a, Answer<Vec<String>>> {
        Box::pin(async { Answer::Failed })
    }
}

/* ---------------- harness ---------------- */

struct T {
    gw: String,
    world: Shared,
    dns: Arc<Dns>,
    audit: PathBuf,
    http: reqwest::Client,
    cookie: String,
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
        org_admins: fllare_gateway::config::parse_admins("amara@fllare.test"),
        audit_log: audit.clone(),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: Vec::new(),
        production: false,
        backup_marker: None,
    };
    let mut state = AppState::new(config).unwrap();
    let dns = Arc::new(Dns::default());
    state.auth_dns = dns.clone();
    state.dns = dns.clone();
    let gw = serve(build_router(state)).await;
    let http = reqwest::Client::new();
    let r = http.post(format!("{gw}/api/v1/auth/login")).json(&json!({"email": "amara@fllare.test", "password": PW})).send().await.unwrap();
    let cookie = r.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_string();
    T { gw, world, dns, audit, http, cookie }
}

impl T {
    async fn call(&self, method: reqwest::Method, path: &str, body: Option<Value>) -> (u16, Value) {
        let mut b = self.http.request(method, format!("{}/api/v1/admin{path}", self.gw)).header("cookie", &self.cookie).header("x-fllare-request", "1");
        if let Some(j) = body {
            b = b.json(&j);
        }
        let r = b.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }
    async fn get(&self, path: &str) -> (u16, Value) {
        self.call(reqwest::Method::GET, path, None).await
    }
    async fn post(&self, path: &str, body: Value) -> (u16, Value) {
        self.call(reqwest::Method::POST, path, Some(body)).await
    }
    fn sent(&self) -> Vec<Value> {
        self.world.lock().unwrap().sent.clone()
    }
}

async fn create_ada(t: &T) -> (u16, Value) {
    t.post("/users", json!({"localPart": "ada", "name": "Ada", "domain": "acme.test"})).await
}

fn rec<'a>(report: &'a Value, id: &str) -> &'a Value {
    report["records"].as_array().unwrap().iter().find(|r| r["id"] == id).unwrap_or_else(|| panic!("no record {id} in {report}"))
}

/// Publish everything for `d` the way the wizard says, at the scripted authoritative DNS.
fn publish_all(t: &T, report: &Value, d: &str, with_mx: bool) {
    t.dns.ns.lock().unwrap().replace(vec!["ns1.example-dns.test".into()]);
    for r in report["records"].as_array().unwrap() {
        let (name, value, kind) = (r["name"].as_str().unwrap(), r["value"].as_str().unwrap(), r["type"].as_str().unwrap());
        match kind {
            "MX" if !with_mx => {}
            "MX" => t.dns.put(name, RType::Mx, &[value], 300),
            "CNAME" => t.dns.put(name, RType::Cname, &[value], 300),
            "SRV" => t.dns.put(name, RType::Srv, &[value], 300),
            _ => {
                let mut cur: Vec<Rr> = t.dns.records.lock().unwrap().get(&(name.to_string(), RType::Txt)).cloned().unwrap_or_default();
                cur.push(Rr { value: value.to_string(), ttl: 300 });
                t.dns.records.lock().unwrap().insert((name.to_string(), RType::Txt), cur);
            }
        }
    }
    let _ = d;
}

/* ---------------- tests ---------------- */

#[tokio::test]
async fn adding_a_domain_creates_it_with_keys_and_the_full_record_set() {
    let t = setup().await;
    let (s, v) = t.post("/domains", json!({"domain": "Acme.Test"})).await;
    assert_eq!(s, 201, "{v}");
    assert_eq!(v["domain"], "acme.test");
    assert_eq!(v["status"], "pending", "not verified yet");
    assert_eq!(v["delegated"], false, "the scripted DNS has no nameservers: unregistered");
    assert!(v["warnings"].as_array().unwrap().iter().any(|w| w["id"] == "no-nameservers"));
    let verify = &v["verification"];
    assert_eq!(verify["name"], "_fllare-verify.acme.test");
    assert!(verify["value"].as_str().unwrap().starts_with("fllare-verification="));
    assert_eq!(verify["status"], "missing");
    for id in ["mx", "spf", "dmarc", "dkim:v1-ed25519-20261130", "dkim:v1-rsa-20261130", "mta_sts_txt", "mta_sts_host", "tls_rpt", "autoconfig", "autodiscover", "srv:_imaps"] {
        rec(&v, id);
    }
    assert_eq!(rec(&v, "dmarc")["value"], "v=DMARC1; p=none; rua=mailto:dmarc@acme.test", "p=none, reports to the DMARC mailbox");
    assert_eq!(rec(&v, "spf")["value"], "v=spf1 mx ~all");
    assert!(rec(&v, "dkim:v1-rsa-20261130")["value"].as_str().unwrap().contains("p=MIIBRSAKEYacme.test"));
    {
        let w = t.world.lock().unwrap();
        assert!(w.domains.iter().any(|(_, n)| n == "acme.test"), "created in Stalwart");
        assert!(w.accounts.iter().any(|(_, e, _)| e == "dmarc@acme.test"), "the DMARC mailbox exists");
    }
    // Rejections.
    assert_eq!(t.post("/domains", json!({"domain": "acme.test"})).await.0, 409);
    assert_eq!(t.post("/domains", json!({"domain": "fllare.test"})).await.0, 409);
    for bad in ["not a domain", "https://x.com", "localhost", "1.2.3.4", ""] {
        let (s, v) = t.post("/domains", json!({"domain": bad})).await;
        assert_eq!((s, v["error"]["code"].as_str()), (422, Some("invalid_domain")), "{bad}");
    }
    let (_, list) = t.get("/domains").await;
    let names: Vec<&str> = list["domains"].as_array().unwrap().iter().map(|d| d["domain"].as_str().unwrap()).collect();
    assert_eq!(names, vec!["fllare.test", "acme.test"]);
    assert_eq!(list["domains"][0]["primary"], true);
}

#[tokio::test]
async fn only_admins_manage_domains_and_other_workspaces_are_invisible() {
    let t = setup().await;
    let r = t.http.get(format!("{}/api/v1/admin/domains", t.gw)).send().await.unwrap();
    assert_eq!(r.status(), 401);
    let kw = t.http.post(format!("{}/api/v1/auth/login", t.gw)).json(&json!({"email": "kwame@fllare.test", "password": PW})).send().await.unwrap();
    let kc = kw.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_string();
    let r = t.http.get(format!("{}/api/v1/admin/domains", t.gw)).header("cookie", &kc).send().await.unwrap();
    assert_eq!(r.status(), 403);
    assert_eq!(t.get("/domains/nope.test").await.0, 404);
}

#[tokio::test]
async fn verification_unlocks_people_on_the_domain_and_stays_unlocked() {
    let t = setup().await;
    let (_, v) = t.post("/domains", json!({"domain": "acme.test"})).await;
    let (s, e) = create_ada(&t).await;
    assert_eq!((s, e["error"]["code"].as_str()), (422, Some("unknown_domain")), "cannot add people before the domain is verified");

    // The TXT appears at the authoritative nameservers.
    t.dns.ns.lock().unwrap().replace(vec!["ns1.example-dns.test".into()]);
    t.dns.put("_fllare-verify.acme.test", RType::Txt, &[v["verification"]["value"].as_str().unwrap()], 300);
    let (s, c) = t.post("/domains/acme.test/check", json!({})).await;
    assert_eq!(s, 200, "{c}");
    assert_eq!(c["verified"], true);
    assert_eq!(c["status"], "verified");
    let (s, u) = create_ada(&t).await;
    assert_eq!(s, 201, "{u}");
    assert_eq!(u["user"]["email"], "ada@acme.test");
    // The new person shows up in People, and the workspace has two domains.
    let (_, users) = t.get("/users").await;
    assert!(users.as_array().unwrap().iter().any(|x| x["email"] == "ada@acme.test"));
    assert_eq!(t.get("/me").await.1["domains"], json!(["fllare.test", "acme.test"]));
    // The same local part is free on the primary domain: addresses are per domain.
    let (s, _) = t.post("/users", json!({"localPart": "ada", "name": "Ada"})).await;
    assert_eq!(s, 201);
    // A removed TXT does not take the domain back: ownership was proven.
    t.dns.records.lock().unwrap().clear();
    let (_, c) = t.post("/domains/acme.test/check", json!({})).await;
    assert_eq!(c["verified"], false, "the report is honest about today's DNS");
    assert_eq!(t.post("/users", json!({"localPart": "bo", "name": "Bo", "domain": "acme.test"})).await.0, 201, "but proof already given still counts");
    // Removing a domain that still has people is refused.
    let r = t.http.delete(format!("{}/api/v1/admin/domains/acme.test", t.gw)).header("cookie", &t.cookie).header("x-fllare-request", "1").header("x-fllare-confirm", "acme.test").send().await.unwrap();
    assert_eq!(r.status(), 409);
}

#[tokio::test]
async fn a_new_domain_with_all_records_goes_live_and_the_admin_is_emailed_once() {
    let t = setup().await;
    let (_, v) = t.post("/domains", json!({"domain": "acme.test"})).await;
    publish_all(&t, &v, "acme.test", true);
    t.dns.put("acme.test", RType::Mx, &["10 mail.runcompact.com"], 300);
    let (s, c) = t.post("/domains/acme.test/check", json!({})).await;
    assert_eq!(s, 200);
    assert_eq!(c["status"], "live", "{}", c["records"]);
    assert!(c["records"].as_array().unwrap().iter().all(|r| r["status"] == "ok"), "{}", c["records"]);
    let mails = t.sent();
    assert_eq!(mails.len(), 1, "one email to the admin");
    assert_eq!(mails[0]["to"][0]["email"], "amara@fllare.test");
    assert_eq!(mails[0]["from"][0]["email"], "amara@fllare.test", "sent from the admin's own identity");
    assert!(mails[0]["subject"].as_str().unwrap().contains("acme.test is set up"));
    t.post("/domains/acme.test/check", json!({})).await;
    assert_eq!(t.sent().len(), 1, "no second email");
    assert_eq!(c["notified"], true);
}

#[tokio::test]
async fn existing_mail_elsewhere_is_explained_and_the_ready_email_says_so() {
    let t = setup().await;
    let (_, v) = t.post("/domains", json!({"domain": "acme.test"})).await;
    publish_all(&t, &v, "acme.test", false);
    // The domain already has Google mail and an SPF record.
    t.dns.put("acme.test", RType::Mx, &["1 aspmx.l.google.com", "5 alt1.aspmx.l.google.com"], 3600);
    t.dns.put("acme.test", RType::Txt, &["v=spf1 include:_spf.google.com ~all"], 300);
    t.dns.txt.lock().unwrap().insert("_spf.google.com".into(), vec!["v=spf1 include:_netblocks.google.com ~all".into()]);
    let (_, c) = t.post("/domains/acme.test/check", json!({})).await;
    assert_eq!(c["status"], "verified", "an SPF record without Compact is not done yet");
    assert!(t.sent().is_empty(), "nothing to announce yet");
    let mx = rec(&c, "mx");
    assert_eq!(mx["status"], "conflict");
    assert!(mx["detail"].as_str().unwrap().contains("aspmx.l.google.com"));
    let spf = rec(&c, "spf");
    assert_eq!(spf["status"], "conflict", "SPF without Compact");
    assert_eq!(spf["value"], "v=spf1 include:_spf.google.com mx ~all", "merged into the one record, not a second");
    let ids: Vec<&str> = c["warnings"].as_array().unwrap().iter().map(|w| w["id"].as_str().unwrap()).collect();
    assert!(ids.contains(&"mx-existing") && ids.contains(&"spf-existing"), "{ids:?}");
    assert_eq!(c["mx"]["ttl"], 3600);
    // The admin merges SPF as suggested. Everything but MX is in place, so the "records ready" email goes out.
    t.dns.put("acme.test", RType::Txt, &[spf["value"].as_str().unwrap()], 300);
    let (_, c) = t.post("/domains/acme.test/check", json!({})).await;
    assert_eq!(c["status"], "records_ready", "{}", c["records"]);
    assert_eq!(rec(&c, "spf")["status"], "ok");
    let mails = t.sent();
    assert_eq!(mails.len(), 1, "{mails:?}");
    assert!(mails[0]["subject"].as_str().unwrap().contains("still goes to your old provider"));
    assert!(mails[0]["bodyValues"]["1"]["value"].as_str().unwrap().contains("aspmx.l.google.com"));
}

#[tokio::test]
async fn spf_over_the_lookup_limit_is_flagged() {
    let t = setup().await;
    let (_, v) = t.post("/domains", json!({"domain": "acme.test"})).await;
    publish_all(&t, &v, "acme.test", false);
    let many: Vec<String> = (0..10).map(|i| format!("include:i{i}.test")).collect();
    t.dns.put("acme.test", RType::Txt, &[&format!("v=spf1 {} ~all", many.join(" "))], 300);
    let (_, c) = t.post("/domains/acme.test/check", json!({})).await;
    assert!(c["spfLookups"]["count"].as_u64().unwrap() > 10, "{}", c["spfLookups"]);
    assert!(c["warnings"].as_array().unwrap().iter().any(|w| w["id"] == "spf-lookups" && w["level"] == "warn"));
}

#[tokio::test]
async fn the_registrar_is_detected_from_the_nameservers() {
    let t = setup().await;
    t.post("/domains", json!({"domain": "acme.test"})).await;
    for (ns, id, one_click) in [
        (vec!["ana.ns.cloudflare.com", "bob.ns.cloudflare.com"], "cloudflare", true),
        (vec!["ns01.domaincontrol.com"], "godaddy", false),
        (vec!["dns1.registrar-servers.com"], "namecheap", false),
        (vec!["ns-1.awsdns-10.org"], "route53", false),
    ] {
        t.dns.ns.lock().unwrap().replace(ns.iter().map(|s| s.to_string()).collect());
        let (_, c) = t.post("/domains/acme.test/check", json!({})).await;
        assert_eq!(c["registrar"]["id"], id);
        assert_eq!(c["registrar"]["oneClick"], one_click);
        assert!(!c["registrar"]["steps"].as_array().unwrap().is_empty());
        assert_eq!(c["nameservers"].as_array().unwrap().len(), ns.len());
    }
    t.dns.ns.lock().unwrap().replace(vec!["ns1.unknown-dns.test".into()]);
    let (_, c) = t.post("/domains/acme.test/check", json!({})).await;
    assert!(c["registrar"].is_null());
    assert_eq!(c["genericSteps"].as_array().unwrap().len(), 5);
}

#[tokio::test]
async fn send_steps_emails_the_records_from_the_admins_identity() {
    let t = setup().await;
    t.post("/domains", json!({"domain": "acme.test"})).await;
    let (s, r) = t.post("/domains/acme.test/send-steps", json!({"to": ["it@acme-it.test"], "note": "Please do this today"})).await;
    assert_eq!(s, 200, "{r}");
    assert_eq!(r["sentTo"], json!(["it@acme-it.test"]));
    let mails = t.sent();
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0]["from"][0]["email"], "amara@fllare.test");
    assert_eq!(mails[0]["to"][0]["email"], "it@acme-it.test");
    assert_eq!(mails[0]["subject"], "DNS records to add for acme.test");
    let body = mails[0]["bodyValues"]["1"]["value"].as_str().unwrap();
    for needle in ["_fllare-verify.acme.test", "fllare-verification=", "v=DMARC1; p=none", "MX  acme.test", "10 mail.runcompact.com", "Please do this today", "only one SPF"] {
        assert!(body.contains(needle), "{needle} missing from {body}");
    }
    for bad in [json!({"to": []}), json!({"to": ["nope"]}), json!({"to": ["a@b.test", "c@d.test", "e@f.test", "g@h.test"]}), json!({"to": ["a<script>@b.test"]})] {
        let (s, e) = t.post("/domains/acme.test/send-steps", bad.clone()).await;
        assert_eq!((s, e["error"]["code"].as_str()), (422, Some("invalid_recipients")), "{bad}");
    }
    assert_eq!(t.sent().len(), 1, "refused requests send nothing");
}

#[tokio::test]
async fn removing_a_domain_cleans_up_stalwart() {
    let t = setup().await;
    t.post("/domains", json!({"domain": "acme.test"})).await;
    let del = |confirm: &str| {
        let r = t.http.delete(format!("{}/api/v1/admin/domains/acme.test", t.gw)).header("cookie", &t.cookie).header("x-fllare-request", "1").header("x-fllare-confirm", confirm);
        async move { r.send().await.unwrap().status().as_u16() }
    };
    assert_eq!(del("wrong.test").await, 400);
    assert_eq!(del("acme.test").await, 204);
    {
        let w = t.world.lock().unwrap();
        assert!(!w.domains.iter().any(|(_, n)| n == "acme.test"));
        assert!(!w.accounts.iter().any(|(_, e, _)| e.ends_with("@acme.test")), "the DMARC mailbox went too");
        assert!(w.dkim.is_empty(), "and the keys");
    }
    assert_eq!(t.get("/domains/acme.test").await.0, 404);
    let (s, v) = t.post("/domains", json!({"domain": "acme.test"})).await;
    assert_eq!(s, 201, "{v}: it can be added again");
}

#[tokio::test]
async fn the_cutover_checklist_follows_the_live_facts() {
    let t = setup().await;
    let (_, v) = t.post("/domains", json!({"domain": "acme.test"})).await;
    publish_all(&t, &v, "acme.test", false);
    t.dns.put("acme.test", RType::Mx, &["1 aspmx.l.google.com"], 3600);
    t.post("/domains/acme.test/check", json!({})).await;
    let (s, c) = t.get("/domains/acme.test/cutover").await;
    assert_eq!(s, 200, "{c}");
    let status = |c: &Value, id: &str| c["steps"].as_array().unwrap().iter().find(|s| s["id"] == id).unwrap()["status"].as_str().unwrap().to_string();
    assert_eq!(status(&c, "records"), "done");
    assert_eq!(status(&c, "ttl"), "todo");
    assert_eq!(status(&c, "mx"), "todo");
    // Lower the TTL, then switch.
    t.dns.put("acme.test", RType::Mx, &["1 aspmx.l.google.com"], 300);
    t.post("/domains/acme.test/check", json!({})).await;
    assert_eq!(status(&t.get("/domains/acme.test/cutover").await.1, "ttl"), "done");
    t.dns.put("acme.test", RType::Mx, &["10 mail.runcompact.com"], 300);
    t.post("/domains/acme.test/check", json!({})).await;
    let (_, c) = t.get("/domains/acme.test/cutover").await;
    assert_eq!(status(&c, "mx"), "done");
    assert_eq!(status(&c, "verify"), "done", "no imports, so nothing to catch up");
    assert_eq!(c["current"], Value::Null);
}

/* ---------------- Cloudflare against a mock API ---------------- */

type Records = Arc<Mutex<Vec<Value>>>;

async fn mock_cloudflare(token: &'static str, zone: &'static str) -> (String, Records, Arc<Mutex<Vec<String>>>) {
    let records: Records = Arc::new(Mutex::new(Vec::new()));
    let log: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let ok = move |h: &HeaderMap| h.get("authorization").and_then(|v| v.to_str().ok()) == Some(&format!("Bearer {token}"));
    let (r1, r2, r3, r4) = (records.clone(), records.clone(), records.clone(), records.clone());
    let (l1, l2, l3) = (log.clone(), log.clone(), log.clone());
    let app = Router::new()
        .route("/user/tokens/verify", get(move |h: HeaderMap| async move {
            if ok(&h) { Json(json!({"success": true, "result": {"status": "active"}})).into_response() } else { (StatusCode::UNAUTHORIZED, Json(json!({"success": false, "errors": [{"message": "Invalid API Token"}]}))).into_response() }
        }))
        .route("/zones", get(move |h: HeaderMap, Query(q): Query<HashMap<String, String>>| async move {
            if !ok(&h) { return StatusCode::UNAUTHORIZED.into_response(); }
            let n = q.get("name").cloned().unwrap_or_default();
            Json(json!({"success": true, "result": if n == zone { vec![json!({"id": "zone1", "name": zone})] } else { vec![] }})).into_response()
        }))
        .route("/zones/{zone}/dns_records", get(move |h: HeaderMap, AxPath(_z): AxPath<String>, Query(q): Query<HashMap<String, String>>| {
            let r = r1.clone();
            async move {
                if !ok(&h) { return StatusCode::UNAUTHORIZED.into_response(); }
                let (n, t) = (q.get("name").cloned().unwrap_or_default(), q.get("type").cloned().unwrap_or_default());
                let list: Vec<Value> = r.lock().unwrap().iter().filter(|x| x["name"] == n.as_str() && x["type"] == t.as_str()).cloned().collect();
                Json(json!({"success": true, "result": list})).into_response()
            }
        }).post(move |h: HeaderMap, AxPath(_z): AxPath<String>, Json(mut b): Json<Value>| {
            let (r, l) = (r2.clone(), l1.clone());
            async move {
                if !ok(&h) { return StatusCode::UNAUTHORIZED.into_response(); }
                let mut recs = r.lock().unwrap();
                b["id"] = json!(format!("rec{}", recs.len() + 1));
                l.lock().unwrap().push(format!("POST {} {} proxied={}", b["type"].as_str().unwrap(), b["name"].as_str().unwrap(), b["proxied"]));
                recs.push(b);
                Json(json!({"success": true, "result": {}})).into_response()
            }
        }))
        .route("/zones/{zone}/dns_records/{id}", axum::routing::put(move |h: HeaderMap, AxPath((_z, id)): AxPath<(String, String)>, Json(mut b): Json<Value>| {
            let (r, l) = (r3.clone(), l2.clone());
            async move {
                if !ok(&h) { return StatusCode::UNAUTHORIZED.into_response(); }
                let mut recs = r.lock().unwrap();
                if let Some(x) = recs.iter_mut().find(|x| x["id"] == id.as_str()) {
                    b["id"] = json!(id);
                    l.lock().unwrap().push(format!("PUT {} {}", b["type"].as_str().unwrap(), b["name"].as_str().unwrap()));
                    *x = b;
                }
                Json(json!({"success": true, "result": {}})).into_response()
            }
        }).delete(move |h: HeaderMap, AxPath((_z, id)): AxPath<(String, String)>| {
            let (r, l) = (r4.clone(), l3.clone());
            async move {
                if !ok(&h) { return StatusCode::UNAUTHORIZED.into_response(); }
                r.lock().unwrap().retain(|x| x["id"] != id.as_str());
                l.lock().unwrap().push(format!("DELETE {id}"));
                Json(json!({"success": true, "result": {}})).into_response()
            }
        }))
        ;
    (serve(app).await, records, log)
}

#[tokio::test]
async fn cloudflare_one_click_writes_the_records_safely() {
    const TOKEN: &str = "cf-test-token-0123456789abcdef";
    let (cf, records, log) = mock_cloudflare(TOKEN, "acme.test").await;
    // The only test in this file that touches the process environment.
    std::env::set_var("FLLARE_CLOUDFLARE_API", &cf);
    let t = setup().await;
    let (_, _v) = t.post("/domains", json!({"domain": "acme.test"})).await;
    // The domain already has an SPF record and old mail in Cloudflare DNS.
    records.lock().unwrap().extend([
        json!({"id": "old-spf", "type": "TXT", "name": "acme.test", "content": "\"v=spf1 include:_spf.google.com ~all\"", "proxied": false}),
        json!({"id": "old-mx", "type": "MX", "name": "acme.test", "content": "aspmx.l.google.com", "priority": 1, "proxied": false}),
        json!({"id": "old-dmarc", "type": "TXT", "name": "_dmarc.acme.test", "content": "v=DMARC1; p=quarantine", "proxied": false}),
    ]);

    // A bad token is explained, not a 500, and the token is never echoed.
    let (s, e) = t.post("/domains/acme.test/cloudflare/verify", json!({"token": "cf-wrong-token-0123456789abcdef"})).await;
    assert_eq!((s, e["error"]["code"].as_str()), (422, Some("cloudflare_error")), "{e}");
    assert!(!e.to_string().contains("cf-wrong-token"));
    let (s, e) = t.post("/domains/acme.test/cloudflare/verify", json!({"token": "short"})).await;
    assert_eq!((s, e["error"]["code"].as_str()), (422, Some("invalid_token")));

    let (s, z) = t.post("/domains/acme.test/cloudflare/verify", json!({"token": TOKEN})).await;
    assert_eq!((s, z["zone"]["id"].as_str()), (200, Some("zone1")), "{z}");

    let (s, r) = t.post("/domains/acme.test/cloudflare/apply", json!({"token": TOKEN, "includeMx": false})).await;
    assert_eq!(s, 200, "{r}");
    assert_eq!(r["failed"], 0, "{}", r["written"]);
    assert_eq!(r["tokenStored"], false);
    let outcome = |name: &str, kind: &str| r["written"].as_array().unwrap().iter().find(|w| w["name"] == name && w["type"] == kind).map(|w| w["outcome"].as_str().unwrap().to_string()).unwrap_or_default();
    assert_eq!(outcome("acme.test", "MX"), "kept", "MX is untouched until the cut-over");
    assert_eq!(outcome("_dmarc.acme.test", "TXT"), "kept", "an existing DMARC policy is respected");
    assert_eq!(outcome("autoconfig.acme.test", "CNAME"), "created");
    {
        let recs = records.lock().unwrap();
        let spf: Vec<&Value> = recs.iter().filter(|x| x["type"] == "TXT" && x["name"] == "acme.test" && x["content"].as_str().unwrap().contains("v=spf1")).collect();
        assert_eq!(spf.len(), 1, "never a second SPF record");
        assert_eq!(spf[0]["content"], "v=spf1 include:_spf.google.com mx ~all");
        assert!(recs.iter().any(|x| x["name"] == "_fllare-verify.acme.test" && x["content"].as_str().unwrap().starts_with("fllare-verification=")));
        assert!(recs.iter().filter(|x| x["name"].as_str().unwrap().contains("._domainkey.")).count() == 2);
        assert!(recs.iter().any(|x| x["name"] == "old-mx" || x["id"] == "old-mx"), "the old MX is still there");
        assert!(recs.iter().all(|x| x["proxied"] == false), "mail records are DNS only");
        assert!(recs.iter().any(|x| x["type"] == "SRV" && x["data"]["port"] == 993));
    }
    let writes = log.lock().unwrap().len();

    // Running it again changes nothing.
    let (_, r2) = t.post("/domains/acme.test/cloudflare/apply", json!({"token": TOKEN})).await;
    assert!(r2["written"].as_array().unwrap().iter().all(|w| matches!(w["outcome"].as_str(), Some("unchanged" | "kept"))), "{}", r2["written"]);
    assert_eq!(log.lock().unwrap().len(), writes, "no writes on the second run");

    // Cut-over: includeMx replaces the old MX records.
    let (_, r3) = t.post("/domains/acme.test/cloudflare/apply", json!({"token": TOKEN, "includeMx": true})).await;
    assert_eq!(r3["failed"], 0, "{}", r3["written"]);
    {
        let recs = records.lock().unwrap();
        let mx: Vec<&Value> = recs.iter().filter(|x| x["type"] == "MX").collect();
        assert_eq!(mx.len(), 1);
        assert_eq!(mx[0]["content"], "mail.runcompact.com");
    }
    // The token was used for the requests only: not in the audit trail.
    let audit = std::fs::read_to_string(&t.audit).unwrap_or_default();
    assert!(audit.contains("domain.cloudflare_apply"));
    assert!(!audit.contains(TOKEN));
    // A token for a zone it cannot see.
    let (s, e) = t.post("/domains/acme.test/cloudflare/verify", json!({"token": "cf-wrong-token-0123456789abcdef"})).await;
    assert_eq!(s, 422, "{e}");
}
