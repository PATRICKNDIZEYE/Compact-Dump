//! Single sign-on and SCIM against a mock identity provider and a mock
//! Stalwart. The mock IdP serves OIDC discovery and JWKS for three issuers
//! ("Google", multi-tenant "Microsoft" and a company "Okta"), signs ID tokens
//! with a throwaway RSA key (tests/fixtures), and checks PKCE and the client
//! secret at its token endpoint. Each test scripts the claims of the next
//! token, follows the gateway's redirects by hand and asserts the outcome.

use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
};

use axum::{
    extract::{Form, State as AxState},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use fllare_gateway::{
    build_router,
    config::Config,
    oidc::{ProviderApp, SsoSettings},
    sso::SsoRuntime,
    AppState,
};
use openidconnect::{
    core::{CoreJwsSigningAlgorithm, CoreRsaPrivateSigningKey},
    JsonWebKeyId, PrivateSigningKey,
};
use secrecy::SecretString;
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use tokio::net::TcpListener;

const PW: &str = "fllare-dev-1";
const TENANT: &str = "11111111-2222-3333-4444-555555555555";
const OTHER_TENANT: &str = "99999999-2222-3333-4444-555555555555";
const MSA: &str = "9188040d-6c67-4c5b-b112-36a304b66dad";

/* ---------------- mock Stalwart ---------------- */

#[derive(Clone, Debug)]
struct Acct {
    id: String,
    email: String,
    password: String,
    description: Option<String>,
    role: &'static str,
    kind: &'static str,
    ips: Vec<String>,
    groups: Vec<String>,
}

#[derive(Default)]
struct World {
    accounts: Vec<Acct>,
    next: u32,
}

type Shared = Arc<Mutex<World>>;

fn acct(id: &str, email: &str, desc: &str, role: &'static str) -> Acct {
    Acct { id: id.into(), email: email.into(), password: PW.into(), description: Some(desc.into()), role, kind: "User", ips: vec![], groups: vec![] }
}

fn decode(h: &HeaderMap) -> Option<(String, String)> {
    let v = h.get("authorization")?.to_str().ok()?.strip_prefix("Basic ")?;
    let raw = String::from_utf8(STANDARD.decode(v).ok()?).ok()?;
    let (u, p) = raw.split_once(':')?;
    Some((u.to_string(), p.to_string()))
}

fn who(w: &World, h: &HeaderMap) -> Result<String, StatusCode> {
    let (u, p) = decode(h).ok_or(StatusCode::UNAUTHORIZED)?;
    if let Some(user) = u.strip_suffix("%admin") {
        return if p == "pw" && w.accounts.iter().any(|a| a.email == user) { Ok(user.to_string()) } else { Err(StatusCode::UNAUTHORIZED) };
    }
    let a = w.accounts.iter().find(|a| a.email == u).ok_or(StatusCode::UNAUTHORIZED)?;
    if a.password == p && (a.ips.is_empty() || a.ips.iter().any(|i| i == "127.0.0.1")) {
        return Ok(a.email.clone());
    }
    Err(StatusCode::UNAUTHORIZED)
}

fn account_json(a: &Acct) -> Value {
    let ips: Map<String, Value> = a.ips.iter().map(|i| (i.clone(), json!(true))).collect();
    let groups: Map<String, Value> = a.groups.iter().map(|g| (g.clone(), json!(true))).collect();
    json!({
        "id": a.id, "@type": a.kind, "name": a.email.split('@').next().unwrap(), "emailAddress": a.email,
        "description": a.description, "usedDiskQuota": 0, "quotas": {}, "roles": {"@type": a.role}, "aliases": {},
        "memberGroupIds": groups, "credentials": {"0": {"@type": "Password", "secret": "****", "allowedIps": ips}},
        "createdAt": "2026-11-28T00:00:00Z",
    })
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
                        let mut a = acct(&id, &email, u["description"].as_str().unwrap_or(""), "User");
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
                                "credentials/0/allowedIps" => a.ips = v.as_object().unwrap().keys().cloned().collect(),
                                "description" => a.description = v.as_str().map(str::to_string),
                                "quotas/maxDiskQuota" => {}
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
                r
            }
            ("x:Domain/query", None) => json!({"ids": ["b"]}),
            ("x:AppPassword/query", Some(_)) => json!({"ids": []}),
            ("x:AppPassword/get", Some(_)) => json!({"list": []}),
            ("x:AppPassword/set", Some(_)) => json!({"created": {"a": {"id": "p1", "secret": "app_secret1"}}}),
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
    let world: Shared = Arc::new(Mutex::new(World {
        accounts: vec![
            acct("b", "admin@fllare.test", "System administrator", "Admin"),
            acct("c", "amara@fllare.test", "Amara Okafor", "User"),
            acct("d", "kwame@fllare.test", "Kwame Mensah", "User"),
        ],
        next: 100,
    }));
    let (w1, w2) = (world.clone(), world.clone());
    let app = Router::new()
        .route(
            "/jmap/session",
            get(move |h: HeaderMap| {
                let w = w1.clone();
                async move {
                    let g = w.lock().unwrap();
                    match who(&g, &h) {
                        Ok(email) => Json(json!({"username": email, "primaryAccounts": {"urn:ietf:params:jmap:mail": "x"}})).into_response(),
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
                    if decode(&h) == Some(("admin".into(), "pw".into())) {
                        return Json(jmap(&w, None, &body)).into_response();
                    }
                    let user = { who(&w.lock().unwrap(), &h) };
                    match user {
                        Ok(u) => Json(jmap(&w, Some(&u), &body)).into_response(),
                        Err(s) => s.into_response(),
                    }
                }
            }),
        );
    (serve(app).await, world)
}

/* ---------------- mock identity provider ---------------- */

struct Grant {
    claims: Value,
    challenge: String,
    client_id: String,
    signer: &'static str,
}

#[derive(Default)]
struct Idp {
    base: String,
    grants: HashMap<String, Grant>,
    /// Token requests seen (to prove the code was exchanged once, with PKCE).
    exchanges: u32,
}

type IdpShared = Arc<Mutex<Idp>>;

fn key(name: &str) -> CoreRsaPrivateSigningKey {
    let pem = match name {
        "good" => include_str!("fixtures/mock_idp_rsa_test_only.pem"),
        _ => include_str!("fixtures/mock_idp_rsa_attacker_test_only.pem"),
    };
    CoreRsaPrivateSigningKey::from_pem(pem, Some(JsonWebKeyId::new("test-key".into()))).unwrap()
}

fn sign(claims: &Value, signer: &str) -> String {
    let header = URL_SAFE_NO_PAD.encode(json!({"alg": "RS256", "kid": "test-key", "typ": "JWT"}).to_string());
    let payload = URL_SAFE_NO_PAD.encode(claims.to_string());
    let msg = format!("{header}.{payload}");
    let sig = key(signer).sign(&CoreJwsSigningAlgorithm::RsaSsaPkcs1V15Sha256, msg.as_bytes()).unwrap();
    format!("{msg}.{}", URL_SAFE_NO_PAD.encode(sig))
}

fn discovery(issuer: &str, base: &str, prefix: &str) -> Value {
    json!({
        "issuer": issuer,
        "authorization_endpoint": format!("{base}/{prefix}/authorize"),
        "token_endpoint": format!("{base}/token"),
        "jwks_uri": format!("{base}/jwks"),
        "response_types_supported": ["code"],
        "subject_types_supported": ["public"],
        "id_token_signing_alg_values_supported": ["RS256"],
        "scopes_supported": ["openid", "email", "profile"],
        "token_endpoint_auth_methods_supported": ["client_secret_basic", "client_secret_post"],
    })
}

async fn token_endpoint(AxState(idp): AxState<IdpShared>, headers: HeaderMap, Form(f): Form<HashMap<String, String>>) -> axum::response::Response {
    let mut g = idp.lock().unwrap();
    g.exchanges += 1;
    let (client_id, secret) = match decode(&headers) {
        Some((u, p)) => (urlencoding_decode(&u), urlencoding_decode(&p)),
        None => (f.get("client_id").cloned().unwrap_or_default(), f.get("client_secret").cloned().unwrap_or_default()),
    };
    let Some(grant) = g.grants.remove(f.get("code").map(String::as_str).unwrap_or("")) else {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "invalid_grant"}))).into_response();
    };
    let verifier = f.get("code_verifier").cloned().unwrap_or_default();
    let s256 = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    if s256 != grant.challenge || client_id != grant.client_id || secret != format!("{client_id}-secret") {
        return (StatusCode::BAD_REQUEST, Json(json!({"error": "invalid_grant", "error_description": "pkce or client"}))).into_response();
    }
    let id_token = sign(&grant.claims, grant.signer);
    Json(json!({"access_token": "at", "token_type": "Bearer", "expires_in": 3600, "id_token": id_token})).into_response()
}

fn urlencoding_decode(s: &str) -> String {
    let mut out = Vec::new();
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            out.push(u8::from_str_radix(&s[i + 1..i + 3], 16).unwrap());
            i += 3;
        } else {
            out.push(if b[i] == b'+' { b' ' } else { b[i] });
            i += 1;
        }
    }
    String::from_utf8(out).unwrap()
}

async fn mock_idp() -> IdpShared {
    let idp: IdpShared = Arc::new(Mutex::new(Idp::default()));
    let jwks = json!({"keys": [serde_json::to_value(key("good").as_verification_key()).unwrap()]});
    let d = idp.clone();
    let app = Router::new()
        .route(
            "/google/.well-known/openid-configuration",
            get({
                let d = d.clone();
                move || async move {
                    let b = d.lock().unwrap().base.clone();
                    Json(discovery(&format!("{b}/google"), &b, "google"))
                }
            }),
        )
        .route(
            "/ms/organizations/v2.0/.well-known/openid-configuration",
            get({
                let d = d.clone();
                move || async move {
                    let b = d.lock().unwrap().base.clone();
                    Json(discovery(&format!("{b}/ms/{{tenantid}}/v2.0"), &b, "ms"))
                }
            }),
        )
        .route(
            "/okta/.well-known/openid-configuration",
            get({
                let d = d.clone();
                move || async move {
                    let b = d.lock().unwrap().base.clone();
                    Json(discovery(&format!("{b}/okta"), &b, "okta"))
                }
            }),
        )
        .route(
            "/liar/.well-known/openid-configuration",
            get({
                let d = d.clone();
                move || async move {
                    let b = d.lock().unwrap().base.clone();
                    Json(discovery(&format!("{b}/someone-else"), &b, "liar"))
                }
            }),
        )
        .route("/jwks", get(move || async move { Json(jwks.clone()) }))
        .route("/token", post(token_endpoint))
        .with_state(idp.clone());
    let base = serve(app).await;
    idp.lock().unwrap().base = base;
    idp
}

/* ---------------- harness ---------------- */

struct T {
    gw: String,
    world: Shared,
    idp: IdpShared,
    http: reqwest::Client,
    state: AppState,
}

async fn setup() -> T {
    let (upstream, world) = mock_stalwart().await;
    let idp = mock_idp().await;
    let base = idp.lock().unwrap().base.clone();
    let config = Config {
        stalwart_url: upstream,
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: None,
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: fllare_gateway::config::parse_admins("amara@fllare.test"),
        audit_log: std::env::temp_dir().join(format!("fllare-sso-audit-{}.log", fllare_gateway::session::new_id())),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: vec!["127.0.0.1".into()],
        production: false,
        backup_marker: None,
    };
    let mut state = AppState::new(config).unwrap();
    let app = |name: &str, issuer: String| ProviderApp { client_id: name.into(), client_secret: SecretString::from(format!("{name}-secret")), issuer };
    state.sso = Arc::new(SsoRuntime::new(SsoSettings {
        redirect_base: Some("http://fllare.example".into()),
        google: Some(app("google-client", format!("{base}/google"))),
        microsoft: Some(app("ms-client", format!("{base}/ms/organizations/v2.0"))),
        allow_private_issuers: true,
    }));
    let http = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build().unwrap();
    T { gw: serve(build_router(state.clone())).await, world, idp, http, state }
}

fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64
}

fn query_of(url: &str) -> HashMap<String, String> {
    let q = url.split_once('?').map(|x| x.1).unwrap_or("");
    q.split('&').filter_map(|kv| kv.split_once('=')).map(|(k, v)| (k.to_string(), urlencoding_decode(v))).collect()
}

fn set_cookies(r: &reqwest::Response) -> Vec<String> {
    r.headers().get_all("set-cookie").iter().map(|c| c.to_str().unwrap().to_string()).collect()
}

fn cookie_pair(cookies: &[String], name: &str) -> Option<String> {
    cookies.iter().map(|c| c.split(';').next().unwrap().to_string()).find(|p| p.starts_with(&format!("{name}=")) && p.len() > name.len() + 1)
}

/// Where a sign-in ended up.
#[derive(Debug)]
enum Outcome {
    /// A session cookie and the redirect target.
    Session(String, String),
    /// The second step: handoff id and the binding cookie.
    Handoff(String, String),
    Error(String),
}

/// Scripted claims for the next token (iss/aud/nonce/exp filled in).
struct Claims {
    issuer: String,
    extra: Value,
    signer: &'static str,
    wrong_nonce: bool,
}

impl T {
    fn base(&self) -> String {
        self.idp.lock().unwrap().base.clone()
    }

    async fn admin_cookie(&self) -> String {
        let r = self.http.post(format!("{}/api/v1/auth/login", self.gw)).json(&json!({"email": "amara@fllare.test", "password": PW})).send().await.unwrap();
        assert_eq!(r.status(), 200);
        cookie_pair(&set_cookies(&r), "fllare_session").unwrap()
    }

    async fn call(&self, method: reqwest::Method, path: &str, cookie: &str, body: Option<Value>) -> (u16, Value) {
        let mut b = self.http.request(method.clone(), format!("{}{path}", self.gw)).header("cookie", cookie).header("x-fllare-request", "1");
        if let Some(body) = body {
            b = b.json(&body);
        }
        let r = b.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }

    async fn configure(&self, cookie: &str, body: Value) -> (u16, Value) {
        self.call(reqwest::Method::PUT, "/api/v1/admin/sso", cookie, Some(body)).await
    }

    async fn discover(&self, email: &str) -> Value {
        self.http.get(format!("{}/api/v1/auth/discover?email={email}", self.gw)).send().await.unwrap().json().await.unwrap()
    }

    /// Start a sign-in; returns (state cookie, authorize URL).
    async fn start(&self, provider: &str, email: &str, session: Option<&str>) -> Result<(String, String), String> {
        let mut req = self.http.get(format!("{}/api/v1/auth/sso/start?provider={provider}&email={email}&return=/%23mail", self.gw));
        if let Some(c) = session {
            req = req.header("cookie", c);
        }
        let r = req.send().await.unwrap();
        assert_eq!(r.status(), 303);
        let loc = r.headers()["location"].to_str().unwrap().to_string();
        if let Some(code) = loc.strip_prefix("/#sso_error=") {
            return Err(code.to_string());
        }
        let cookie = cookie_pair(&set_cookies(&r), "fllare_sso").expect("state cookie");
        Ok((cookie, loc))
    }

    /// Run the whole flow: start, script the IdP, come back.
    async fn sign_in(&self, provider: &str, email: &str, c: Claims) -> Outcome {
        let (cookie, auth_url) = match self.start(provider, email, None).await {
            Ok(v) => v,
            Err(e) => return Outcome::Error(e),
        };
        let q = query_of(&auth_url);
        assert_eq!(q["response_type"], "code");
        assert_eq!(q["code_challenge_method"], "S256");
        assert!(q["scope"].contains("openid") && q["scope"].contains("email"));
        assert_eq!(q["redirect_uri"], "http://fllare.example/api/v1/auth/sso/callback");
        let code = fllare_gateway::session::new_id();
        let mut claims = json!({
            "iss": c.issuer, "aud": q["client_id"], "exp": now() + 300, "iat": now(),
            "nonce": if c.wrong_nonce { "not-the-nonce".to_string() } else { q["nonce"].clone() },
        });
        for (k, v) in c.extra.as_object().unwrap() {
            claims[k] = v.clone();
        }
        self.idp.lock().unwrap().grants.insert(
            code.clone(),
            Grant { claims, challenge: q["code_challenge"].clone(), client_id: q["client_id"].clone(), signer: c.signer },
        );
        self.callback(&cookie, &q["state"], &code).await
    }

    async fn callback(&self, cookie: &str, state: &str, code: &str) -> Outcome {
        let r = self
            .http
            .get(format!("{}/api/v1/auth/sso/callback?state={state}&code={code}", self.gw))
            .header("cookie", cookie)
            .send()
            .await
            .unwrap();
        assert_eq!(r.status(), 303);
        let loc = r.headers()["location"].to_str().unwrap().to_string();
        let cookies = set_cookies(&r);
        if let Some(code) = loc.strip_prefix("/#sso_error=") {
            return Outcome::Error(code.to_string());
        }
        if let Some(id) = loc.strip_prefix("/#sso=") {
            return Outcome::Handoff(id.to_string(), cookie_pair(&cookies, "fllare_sso").unwrap());
        }
        Outcome::Session(cookie_pair(&cookies, "fllare_session").expect("session cookie"), loc)
    }

    fn google(&self, sub: &str, email: &str, hd: &str, verified: Value) -> Claims {
        Claims { issuer: format!("{}/google", self.base()), extra: json!({"sub": sub, "email": email, "email_verified": verified, "hd": hd, "name": "G User"}), signer: "good", wrong_nonce: false }
    }

    fn microsoft(&self, tid: &str, iss_tid: &str, oid: &str, email: &str) -> Claims {
        Claims {
            issuer: format!("{}/ms/{iss_tid}/v2.0", self.base()),
            extra: json!({"sub": format!("pairwise-{oid}"), "tid": tid, "oid": oid, "preferred_username": email, "name": "M User"}),
            signer: "good",
            wrong_nonce: false,
        }
    }

    fn okta(&self, sub: &str, email: &str, amr: Value) -> Claims {
        Claims { issuer: format!("{}/okta", self.base()), extra: json!({"sub": sub, "email": email, "amr": amr, "name": "Ama Owusu"}), signer: "good", wrong_nonce: false }
    }

    async fn session_user(&self, cookie: &str) -> (u16, String) {
        let r = self.http.get(format!("{}/api/v1/auth/session", self.gw)).header("cookie", cookie).send().await.unwrap();
        let s = r.status().as_u16();
        let v: Value = r.json().await.unwrap_or(Value::Null);
        (s, v["username"].as_str().unwrap_or("").to_string())
    }

    async fn audit(&self, cookie: &str) -> Vec<(String, String, String)> {
        let (_, v) = self.call(reqwest::Method::GET, "/api/v1/admin/audit?limit=500", cookie, None).await;
        v["events"].as_array().unwrap().iter().map(|e| (e["action"].as_str().unwrap().to_string(), e["target"].as_str().unwrap().to_string(), e["result"].as_str().unwrap().to_string())).collect()
    }
}

fn session_of(o: Outcome) -> String {
    match o {
        Outcome::Session(c, _) => c,
        other => panic!("expected a session, got {other:?}"),
    }
}

fn error_of(o: Outcome) -> String {
    match o {
        Outcome::Error(e) => e,
        other => panic!("expected an error, got {other:?}"),
    }
}

/* ---------------- tests ---------------- */

#[tokio::test]
async fn discovery_depends_only_on_the_domain() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    let plain = json!({"domain": "fllare.test", "password": true, "ssoOnly": false, "providers": []});
    assert_eq!(t.discover("kwame@fllare.test").await, plain);
    let (s, v) = t.configure(&admin, json!({"google": {"enabled": true}, "microsoft": {"enabled": true, "tenantId": TENANT}})).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["active"], json!(["microsoft", "google"]));
    let known = t.discover("kwame@fllare.test").await;
    let unknown = t.discover("nobody-here@fllare.test").await;
    assert_eq!(known, unknown, "no account enumeration");
    assert_eq!(known["providers"].as_array().unwrap().iter().map(|p| p["id"].as_str().unwrap()).collect::<Vec<_>>(), ["microsoft", "google"]);
    assert_eq!(known["providers"][0]["label"], "Continue with Microsoft");
    // A domain that is no workspace's verified domain: password only, same shape.
    assert_eq!(t.discover("bob@unverified.test").await, json!({"domain": "unverified.test", "password": true, "ssoOnly": false, "providers": []}));
    let r = t.http.get(format!("{}/api/v1/auth/discover?email=nope", t.gw)).send().await.unwrap();
    assert_eq!(r.status(), 400);
    // Microsoft needs a pinned tenant, and never the personal-accounts tenant.
    let (s, v) = t.configure(&admin, json!({"microsoft": {"enabled": true, "tenantId": ""}})).await;
    assert_eq!((s, v["error"]["code"].as_str()), (422, Some("tenant_required")));
    let (s, v) = t.configure(&admin, json!({"microsoft": {"enabled": true, "tenantId": MSA}})).await;
    assert_eq!((s, v["error"]["code"].as_str()), (422, Some("invalid_tenant")));
    // Only admins can change it.
    let r = t.http.post(format!("{}/api/v1/auth/login", t.gw)).json(&json!({"email": "kwame@fllare.test", "password": PW})).send().await.unwrap();
    let kwame = cookie_pair(&set_cookies(&r), "fllare_session").unwrap();
    assert_eq!(t.configure(&kwame, json!({"jit": true})).await.0, 403);
}

#[tokio::test]
async fn google_links_by_sub_and_enforces_verified_email_and_workspace_domain() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    assert_eq!(t.configure(&admin, json!({"google": {"enabled": true}})).await.0, 200);

    assert_eq!(error_of(t.sign_in("google", "kwame@fllare.test", t.google("g-1", "kwame@fllare.test", "fllare.test", json!(false))).await), "email_unverified");
    assert_eq!(error_of(t.sign_in("google", "kwame@fllare.test", t.google("g-1", "kwame@fllare.test", "", json!(true))).await), "wrong_workspace_domain", "consumer Gmail-style account (no hd)");
    assert_eq!(error_of(t.sign_in("google", "kwame@fllare.test", t.google("g-1", "kwame@fllare.test", "evil.test", json!(true))).await), "wrong_workspace_domain");
    let mut bad = t.google("g-1", "kwame@fllare.test", "fllare.test", json!(true));
    bad.signer = "attacker";
    assert_eq!(error_of(t.sign_in("google", "kwame@fllare.test", bad).await), "bad_token", "signature from an unknown key");
    let mut bad = t.google("g-1", "kwame@fllare.test", "fllare.test", json!(true));
    bad.issuer = format!("{}/okta", t.base());
    assert_eq!(error_of(t.sign_in("google", "kwame@fllare.test", bad).await), "issuer_mismatch");
    let mut bad = t.google("g-1", "kwame@fllare.test", "fllare.test", json!(true));
    bad.wrong_nonce = true;
    assert_eq!(error_of(t.sign_in("google", "kwame@fllare.test", bad).await), "nonce_mismatch");

    // Happy path: links kwame's mailbox to Google sub g-1 and opens a session via the master login.
    let cookie = match t.sign_in("google", "kwame@fllare.test", t.google("g-1", "kwame@fllare.test", "fllare.test", json!(true))).await {
        Outcome::Session(c, to) => {
            assert_eq!(to, "/#mail", "back to where the sign-in started");
            c
        }
        o => panic!("{o:?}"),
    };
    assert_eq!(t.session_user(&cookie).await, (200, "kwame@fllare.test".into()));
    let ids = t.state.db.identities("fllare.test", "kwame@fllare.test").unwrap();
    assert_eq!((ids.len(), ids[0].provider.as_str(), ids[0].subject.as_str()), (1, "google", "g-1"));
    // The JMAP proxy works for the SSO session without any mailbox password.
    let r = t.http.get(format!("{}/jmap/session", t.gw)).header("cookie", &cookie).send().await.unwrap();
    assert_eq!(r.status(), 200);
    // Settings know how this session signed in.
    let (_, sec) = t.call(reqwest::Method::GET, "/api/v1/account/security", &cookie, None).await;
    assert_eq!(sec["signIn"]["signedInWith"], "google");
    assert_eq!(sec["signIn"]["identities"][0]["provider"], "google");

    // Later sign-ins use the link (keyed on sub), even if the email claim changed.
    let again = session_of(t.sign_in("google", "kwame@fllare.test", t.google("g-1", "kwame.renamed@fllare.test", "fllare.test", json!(true))).await);
    assert_eq!(t.session_user(&again).await.1, "kwame@fllare.test");
    // A different Google account claiming kwame's email cannot attach to the linked mailbox.
    assert_eq!(error_of(t.sign_in("google", "kwame@fllare.test", t.google("g-2", "kwame@fllare.test", "fllare.test", json!(true))).await), "already_linked");
    // No mailbox, no JIT: refused, nothing created.
    assert_eq!(error_of(t.sign_in("google", "new@fllare.test", t.google("g-3", "new@fllare.test", "fllare.test", json!(true))).await), "no_account");
    assert!(!t.world.lock().unwrap().accounts.iter().any(|a| a.email == "new@fllare.test"));
    // Never the server admin account.
    assert_eq!(error_of(t.sign_in("google", "admin@fllare.test", t.google("g-4", "admin@fllare.test", "fllare.test", json!(true))).await), "no_account");

    let audit = t.audit(&admin).await;
    assert!(audit.iter().any(|(a, tg, r)| a == "sso.link" && tg.contains("kwame@fllare.test via google") && r == "ok"));
    assert!(audit.iter().any(|(a, _, r)| a == "auth.sso_login" && r == "ok"));
    assert!(audit.iter().any(|(a, _, r)| a == "auth.sso_login" && r == "already_linked"));
    assert!(audit.iter().any(|(a, tg, r)| a == "sso.google" && tg.contains("on") && r == "ok"));
}

#[tokio::test]
async fn microsoft_requires_the_pinned_tenant_and_refuses_personal_accounts() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    assert_eq!(t.configure(&admin, json!({"microsoft": {"enabled": true, "tenantId": TENANT}})).await.0, 200);
    let (_, auth) = t.start("microsoft", "kwame@fllare.test", None).await.unwrap();
    assert!(auth.contains("/ms/authorize?"), "{auth}");

    assert_eq!(error_of(t.sign_in("microsoft", "kwame@fllare.test", t.microsoft(MSA, MSA, "o-1", "kwame@fllare.test")).await), "personal_account");
    assert_eq!(error_of(t.sign_in("microsoft", "kwame@fllare.test", t.microsoft(OTHER_TENANT, OTHER_TENANT, "o-1", "kwame@fllare.test")).await), "wrong_tenant");
    // The issuer must be the token's own tenant.
    assert_eq!(error_of(t.sign_in("microsoft", "kwame@fllare.test", t.microsoft(TENANT, OTHER_TENANT, "o-1", "kwame@fllare.test")).await), "issuer_mismatch");
    let cookie = session_of(t.sign_in("microsoft", "kwame@fllare.test", t.microsoft(TENANT, TENANT, "o-1", "Kwame@fllare.test")).await);
    assert_eq!(t.session_user(&cookie).await.1, "kwame@fllare.test");
    let id = &t.state.db.identities("fllare.test", "kwame@fllare.test").unwrap()[0];
    assert_eq!((id.tenant.as_str(), id.subject.as_str()), (TENANT, "o-1"), "keyed on tid + oid, not the pairwise sub");
}

#[tokio::test]
async fn state_is_bound_to_the_browser_and_works_once() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    assert_eq!(t.configure(&admin, json!({"google": {"enabled": true}})).await.0, 200);
    let (cookie, url) = t.start("google", "kwame@fllare.test", None).await.unwrap();
    let state = query_of(&url)["state"].clone();
    // Without this browser's cookie (login CSRF): refused.
    assert_eq!(error_of(t.callback("fllare_sso=someone-else", &state, "x").await), "state_mismatch");
    // Replay of a used state: refused.
    let (cookie2, url2) = t.start("google", "kwame@fllare.test", None).await.unwrap();
    let st2 = query_of(&url2)["state"].clone();
    let _ = t.callback(&cookie2, &st2, "unknown-code").await;
    assert_eq!(error_of(t.callback(&cookie2, &st2, "unknown-code").await), "expired");
    // An unknown code fails at the token endpoint.
    assert_eq!(error_of(t.callback(&cookie, &state, "never-issued").await), "token_exchange_failed");
    // The provider sending the person back with an error.
    let (cookie3, url3) = t.start("google", "kwame@fllare.test", None).await.unwrap();
    let st3 = query_of(&url3)["state"].clone();
    let r = t.http.get(format!("{}/api/v1/auth/sso/callback?state={st3}&error=access_denied", t.gw)).header("cookie", &cookie3).send().await.unwrap();
    assert_eq!(r.headers()["location"], "/#sso_error=cancelled");
    // Providers that are off cannot be started.
    assert_eq!(t.start("microsoft", "kwame@fllare.test", None).await.unwrap_err(), "unavailable");
    assert_eq!(t.start("google", "bob@unverified.test", None).await.unwrap_err(), "unavailable");
}

#[tokio::test]
async fn suspended_people_cannot_sign_in_and_their_sso_sessions_die() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    assert_eq!(t.configure(&admin, json!({"google": {"enabled": true}})).await.0, 200);
    let cookie = session_of(t.sign_in("google", "kwame@fllare.test", t.google("g-1", "kwame@fllare.test", "fllare.test", json!(true))).await);
    t.state.db.set_suspended("kwame@fllare.test", true, "test", now()).unwrap();
    // Even a session created before (the master login ignores Stalwart's lockdown) is refused.
    assert_eq!(t.session_user(&cookie).await.0, 403);
    let r = t.http.get(format!("{}/jmap/session", t.gw)).header("cookie", &cookie).send().await.unwrap();
    assert!(r.status() == 401 || r.status() == 403, "{}", r.status());
    assert_eq!(error_of(t.sign_in("google", "kwame@fllare.test", t.google("g-1", "kwame@fllare.test", "fllare.test", json!(true))).await), "suspended");
}

#[tokio::test]
async fn sso_only_blocks_passwords_but_keeps_break_glass_with_two_step() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    let (s, v) = t.configure(&admin, json!({"google": {"enabled": true}, "ssoOnly": true})).await;
    assert_eq!((s, v["error"]["code"].as_str()), (422, Some("break_glass_required")));
    let (s, v) = t.configure(&admin, json!({"ssoOnly": true, "breakGlass": ["kwame@fllare.test"]})).await;
    assert_eq!((s, v["error"]["code"].as_str()), (422, Some("not_admin")), "break-glass owners are workspace admins");
    let (s, v) = t.configure(&admin, json!({"google": {"enabled": true}, "ssoOnly": true, "breakGlass": ["amara@fllare.test"]})).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["credentialSync"]["failed"], 0);
    assert_eq!(t.discover("kwame@fllare.test").await["password"], false);

    // Password sign-in is refused for everyone but the break-glass owner.
    let r = t.http.post(format!("{}/api/v1/auth/login", t.gw)).json(&json!({"email": "kwame@fllare.test", "password": PW})).send().await.unwrap();
    assert_eq!(r.status(), 403);
    assert_eq!(r.json::<Value>().await.unwrap()["error"]["code"], "sso_required");
    // …and the mailbox password works nowhere (mail apps use app passwords).
    let kwame_ips = t.world.lock().unwrap().accounts.iter().find(|a| a.email == "kwame@fllare.test").unwrap().ips.clone();
    assert_eq!(kwame_ips, vec!["127.0.0.1".to_string()], "only the gateway (FLLARE_GATEWAY_EGRESS) may use it");
    let basic = format!("Basic {}", STANDARD.encode(format!("kwame@fllare.test:{PW}")));
    let r = t.http.get(format!("{}/jmap/session", t.gw)).header("authorization", basic).send().await.unwrap();
    assert_eq!(r.status(), 403);
    // The break-glass owner signs in with password plus a second step (set up now if missing).
    let r = t.http.post(format!("{}/api/v1/auth/login", t.gw)).json(&json!({"email": "amara@fllare.test", "password": PW})).send().await.unwrap();
    assert_eq!(r.status(), 200);
    let v: Value = r.json().await.unwrap();
    assert_eq!(v["twoFactor"], "setup", "{v}");
    assert!(set_cookies(&{ t.http.get(format!("{}/health", t.gw)).send().await.unwrap() }).is_empty());
    // SSO still works for everyone.
    let cookie = session_of(t.sign_in("google", "kwame@fllare.test", t.google("g-1", "kwame@fllare.test", "fllare.test", json!(true))).await);
    assert_eq!(t.session_user(&cookie).await.1, "kwame@fllare.test");
    // Password change is refused in an SSO session (there is no password to know).
    let (s, v) = t.call(reqwest::Method::POST, "/api/v1/account/password", &cookie, Some(json!({"current": "x", "next": "y"}))).await;
    assert_eq!((s, v["error"]["code"].as_str()), (403, Some("sso_session")));
    // App passwords: a freshly confirmed SSO session needs no password.
    let (s, v) = t.call(reqwest::Method::POST, "/api/v1/account/app-passwords", &cookie, Some(json!({"name": "Thunderbird"}))).await;
    assert_eq!(s, 201, "{v}");
    // Turning SSO-only off frees the passwords again.
    let (s, _) = t.configure(&admin, json!({"ssoOnly": false})).await;
    assert_eq!(s, 200);
    assert!(t.world.lock().unwrap().accounts.iter().find(|a| a.email == "kwame@fllare.test").unwrap().ips.is_empty());
    let audit = t.audit(&admin).await;
    assert!(audit.iter().any(|(a, tg, _)| a == "sso.sso_only" && tg.ends_with("on")));
    assert!(audit.iter().any(|(a, tg, _)| a == "sso.sso_only" && tg.ends_with("off")));
    assert!(audit.iter().any(|(a, _, _)| a == "sso.credential_sync"));
}

#[tokio::test]
async fn just_in_time_creation_only_when_enabled_and_unlink_ends_sso_sessions() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    assert_eq!(t.configure(&admin, json!({"google": {"enabled": true}})).await.0, 200);
    assert_eq!(error_of(t.sign_in("google", "ama@fllare.test", t.google("g-9", "ama@fllare.test", "fllare.test", json!(true))).await), "no_account");
    assert_eq!(t.configure(&admin, json!({"jit": true})).await.0, 200);
    let cookie = session_of(t.sign_in("google", "ama@fllare.test", t.google("g-9", "ama@fllare.test", "fllare.test", json!(true))).await);
    assert_eq!(t.session_user(&cookie).await.1, "ama@fllare.test");
    assert!(t.world.lock().unwrap().accounts.iter().any(|a| a.email == "ama@fllare.test" && a.description.as_deref() == Some("G User")));
    // An email on a domain that is not the workspace's is never created.
    assert_eq!(error_of(t.sign_in("google", "ama@fllare.test", t.google("g-10", "ama@elsewhere.test", "fllare.test", json!(true))).await), "email_domain_mismatch");

    // Unlink: the person's SSO sessions end; the next sign-in links again.
    let (_, list) = t.call(reqwest::Method::GET, "/api/v1/admin/sso/identities?email=ama@fllare.test", &admin, None).await;
    let id = list[0]["id"].as_i64().unwrap();
    assert_eq!(list[0]["provider"], "google");
    let (s, _) = t.call(reqwest::Method::DELETE, &format!("/api/v1/admin/sso/identities/{id}"), &admin, None).await;
    assert_eq!(s, 204);
    assert_eq!(t.session_user(&cookie).await.0, 401);
    assert_eq!(t.call(reqwest::Method::DELETE, &format!("/api/v1/admin/sso/identities/{id}"), &admin, None).await.0, 404);
    let again = session_of(t.sign_in("google", "ama@fllare.test", t.google("g-9", "ama@fllare.test", "fllare.test", json!(true))).await);
    assert_eq!(t.session_user(&again).await.1, "ama@fllare.test");
    let audit = t.audit(&admin).await;
    assert!(audit.iter().any(|(a, tg, r)| a == "user.create_jit" && tg == "ama@fllare.test" && r == "ok"));
    assert!(audit.iter().any(|(a, tg, r)| a == "sso.unlink" && tg.contains("ama@fllare.test") && r == "ok"));
}

#[tokio::test]
async fn company_connector_test_button_secret_and_mfa_trust() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    let okta = format!("{}/okta", t.base());
    // The test button does a real discovery fetch.
    let (s, v) = t.call(reqwest::Method::POST, "/api/v1/admin/sso/test", &admin, Some(json!({"issuer": okta}))).await;
    assert_eq!((s, v["ok"].as_bool()), (200, Some(true)), "{v}");
    assert_eq!(v["signingKeys"], 1);
    let (_, v) = t.call(reqwest::Method::POST, "/api/v1/admin/sso/test", &admin, Some(json!({"issuer": format!("{}/liar", t.base())}))).await;
    assert_eq!((v["ok"].as_bool(), v["code"].as_str()), (Some(false), Some("issuer_mismatch")));
    let (_, v) = t.call(reqwest::Method::POST, "/api/v1/admin/sso/test", &admin, Some(json!({"issuer": format!("{}/nothing", t.base())}))).await;
    assert_eq!(v["code"], "unreachable");
    // Enabling needs every field; a connector that cannot be discovered is never enabled.
    let (s, v) = t.configure(&admin, json!({"oidc": {"enabled": true, "name": "Mock company", "issuer": okta}})).await;
    assert_eq!((s, v["error"]["code"].as_str()), (422, Some("incomplete")));
    let (s, v) = t.configure(&admin, json!({"oidc": {"enabled": true, "name": "Mock company", "issuer": format!("{}/liar", t.base()), "clientId": "okta-client", "clientSecret": "okta-client-secret"}})).await;
    assert_eq!((s, v["error"]["code"].as_str()), (422, Some("connection_failed")));
    let (s, v) = t.configure(&admin, json!({"oidc": {"enabled": true, "name": "Mock company", "issuer": okta, "clientId": "okta-client", "clientSecret": "okta-client-secret"}})).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["config"]["oidc"]["hasSecret"], true);
    assert!(!v.to_string().contains("okta-client-secret"), "the secret is never returned");
    let stored = t.state.db.sso_config("fllare.test").unwrap().unwrap();
    assert!(!String::from_utf8_lossy(stored.1.as_ref().unwrap()).contains("okta-client-secret"), "the secret is sealed at rest");
    assert_eq!(t.discover("kwame@fllare.test").await["providers"][0]["label"], "Continue with Mock company");

    // Kwame has two-step sign-in: without MFA trust the second step is required.
    let secret = fllare_gateway::crypto::new_secret();
    let k = t.state.keys.as_deref().unwrap();
    t.state.db.mfa_begin("kwame@fllare.test", &k.seal("kwame@fllare.test", &secret), now()).unwrap();
    t.state.db.mfa_accept_step("kwame@fllare.test", 1, true, now()).unwrap();
    let (id, binding) = match t.sign_in("oidc", "kwame@fllare.test", t.okta("u-1", "kwame@fllare.test", json!(["pwd", "mfa"]))).await {
        Outcome::Handoff(a, b) => (a, b),
        o => panic!("{o:?}"),
    };
    // The handoff needs this browser's binding cookie and works once.
    let r = t.http.post(format!("{}/api/v1/auth/sso/handoff", t.gw)).header("cookie", "fllare_sso=wrong").json(&json!({"id": id})).send().await.unwrap();
    assert_eq!(r.status(), 401);
    let r = t.http.post(format!("{}/api/v1/auth/sso/handoff", t.gw)).header("cookie", &binding).json(&json!({"id": id})).send().await.unwrap();
    let h: Value = r.json().await.unwrap();
    assert_eq!((h["twoFactor"].as_str(), h["email"].as_str(), h["provider"].as_str()), (Some("verify"), Some("kwame@fllare.test"), Some("oidc")));
    let code = format!("{:06}", fllare_gateway::crypto::totp_at(&secret, fllare_gateway::crypto::step_of(now())));
    let r = t.http.post(format!("{}/api/v1/auth/login/verify", t.gw)).json(&json!({"challenge": h["challenge"], "code": code})).send().await.unwrap();
    assert_eq!(r.status(), 200);
    let c = cookie_pair(&set_cookies(&r), "fllare_session").unwrap();
    assert_eq!(t.session_user(&c).await.1, "kwame@fllare.test");
    let r = t.http.post(format!("{}/api/v1/auth/sso/handoff", t.gw)).header("cookie", &binding).json(&json!({"id": id})).send().await.unwrap();
    assert_eq!(r.status(), 401, "handoffs work once");

    // With "IdP enforces MFA": skipped when amr shows MFA (or has no amr), required when amr shows a password only.
    assert_eq!(t.configure(&admin, json!({"trustIdpMfa": true})).await.0, 200);
    session_of(t.sign_in("oidc", "kwame@fllare.test", t.okta("u-1", "kwame@fllare.test", json!(["pwd", "mfa"]))).await);
    let mut no_amr = t.okta("u-1", "kwame@fllare.test", Value::Null);
    no_amr.extra.as_object_mut().unwrap().remove("amr");
    session_of(t.sign_in("oidc", "kwame@fllare.test", no_amr).await);
    assert!(matches!(t.sign_in("oidc", "kwame@fllare.test", t.okta("u-1", "kwame@fllare.test", json!(["pwd"]))).await, Outcome::Handoff(..)));
    // email_verified=false from the company IdP is refused.
    let mut unverified = t.okta("u-2", "amara@fllare.test", json!(["mfa"]));
    unverified.extra["email_verified"] = json!(false);
    assert_eq!(error_of(t.sign_in("oidc", "amara@fllare.test", unverified).await), "email_unverified");
    // Each token request used PKCE and the client secret (checked by the mock).
    assert!(t.idp.lock().unwrap().exchanges >= 5);
    let audit = t.audit(&admin).await;
    assert!(audit.iter().any(|(a, _, r)| a == "sso.test_connection" && r == "ok"));
    assert!(audit.iter().any(|(a, _, _)| a == "sso.oidc_secret"));
    assert!(audit.iter().any(|(a, _, r)| a == "auth.sso_login" && r == "second_step"));
}

/* ---------------- SCIM ---------------- */

async fn scim(t: &T, method: reqwest::Method, path: &str, token: &str, body: Option<Value>) -> (u16, Value) {
    let mut b = t.http.request(method, format!("{}/scim/v2{path}", t.gw)).header("authorization", format!("Bearer {token}"));
    if let Some(body) = body {
        b = b.header("content-type", "application/scim+json").body(body.to_string());
    }
    let r = b.send().await.unwrap();
    let s = r.status().as_u16();
    if s != 204 {
        assert_eq!(r.headers().get("content-type").map(|v| v.to_str().unwrap()), Some("application/scim+json"), "{path}");
    }
    (s, r.json().await.unwrap_or(Value::Null))
}

#[tokio::test]
async fn scim_users_create_filter_deactivate_delete_and_groups() {
    let t = setup().await;
    let admin = t.admin_cookie().await;
    let (s, v) = t.call(reqwest::Method::POST, "/api/v1/admin/sso/scim-token", &admin, Some(json!({}))).await;
    assert_eq!(s, 201);
    let token = v["token"].as_str().unwrap().to_string();
    assert!(token.starts_with("fllare_scim_"));
    assert_eq!(v["baseUrl"], "http://fllare.example/scim/v2");
    // Stored hashed.
    let (_, info) = t.call(reqwest::Method::GET, "/api/v1/admin/sso", &admin, None).await;
    assert_eq!(info["scim"]["enabled"], true);
    assert!(!info.to_string().contains(&token));

    assert_eq!(scim(&t, reqwest::Method::GET, "/Users", "fllare_scim_wrong", None).await.0, 401);
    let (s, spc) = scim(&t, reqwest::Method::GET, "/ServiceProviderConfig", &token, None).await;
    assert_eq!((s, spc["patch"]["supported"].as_bool()), (200, Some(true)));

    // Create (Okta-style body).
    let (s, u) = scim(&t, reqwest::Method::POST, "/Users", &token, Some(json!({
        "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User"], "userName": "Esi.Boateng@fllare.test",
        "name": {"givenName": "Esi", "familyName": "Boateng"}, "emails": [{"primary": true, "value": "esi.boateng@fllare.test", "type": "work"}],
        "active": true, "externalId": "00u1abc", "password": "ignored-Passw0rd!"
    }))).await;
    assert_eq!(s, 201, "{u}");
    let uid = u["id"].as_str().unwrap().to_string();
    assert_eq!((u["userName"].as_str(), u["active"].as_bool(), u["externalId"].as_str()), (Some("esi.boateng@fllare.test"), Some(true), Some("00u1abc")));
    assert_eq!(u["name"]["formatted"], "Esi Boateng");
    assert!(u["meta"]["location"].as_str().unwrap().ends_with(&format!("/Users/{uid}")));
    assert!(t.world.lock().unwrap().accounts.iter().any(|a| a.email == "esi.boateng@fllare.test" && a.password != "ignored-Passw0rd!"));
    // Duplicate → 409 uniqueness; other domain → 400.
    let (s, e) = scim(&t, reqwest::Method::POST, "/Users", &token, Some(json!({"userName": "esi.boateng@fllare.test"}))).await;
    assert_eq!((s, e["scimType"].as_str(), e["status"].as_str()), (409, Some("uniqueness"), Some("409")));
    assert_eq!(scim(&t, reqwest::Method::POST, "/Users", &token, Some(json!({"userName": "x@other.test"}))).await.0, 400);

    // Filter (both IdPs look users up this way before creating).
    let (_, l) = scim(&t, reqwest::Method::GET, "/Users?filter=userName%20eq%20%22ESI.BOATENG%40fllare.test%22", &token, None).await;
    assert_eq!((l["totalResults"].as_u64(), l["Resources"][0]["id"].as_str()), (Some(1), Some(uid.as_str())));
    let (_, l) = scim(&t, reqwest::Method::GET, "/Users?filter=userName%20eq%20%22nobody%40fllare.test%22", &token, None).await;
    assert_eq!(l["totalResults"], 0);
    let (_, l) = scim(&t, reqwest::Method::GET, "/Users?startIndex=1&count=2", &token, None).await;
    assert_eq!((l["totalResults"].as_u64(), l["itemsPerPage"].as_u64()), (Some(3), Some(2)), "amara, kwame, esi; never the server admin");
    assert_eq!(scim(&t, reqwest::Method::GET, "/Users?filter=title%20eq%20%22x%22", &token, None).await.1["scimType"], "invalidFilter");

    // Entra-style PATCH: capitalised op, string boolean → suspended, sessions end, sign-in blocked.
    let r = t.http.post(format!("{}/api/v1/auth/login", t.gw)).json(&json!({"email": "kwame@fllare.test", "password": PW})).send().await.unwrap();
    let kwame = cookie_pair(&set_cookies(&r), "fllare_session").unwrap();
    let (s, u) = scim(&t, reqwest::Method::PATCH, "/Users/d", &token, Some(json!({
        "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"], "Operations": [{"op": "Replace", "path": "active", "value": "False"}]
    }))).await;
    assert_eq!((s, u["active"].as_bool()), (200, Some(false)), "{u}");
    assert!(t.state.db.suspended("kwame@fllare.test").unwrap());
    assert_eq!(t.session_user(&kwame).await.0, 401);
    let r = t.http.post(format!("{}/api/v1/auth/login", t.gw)).json(&json!({"email": "kwame@fllare.test", "password": PW})).send().await.unwrap();
    assert_eq!(r.status(), 403);
    // Path-less replace with dotted keys (Entra) and reactivation.
    let (s, u) = scim(&t, reqwest::Method::PATCH, "/Users/d", &token, Some(json!({"Operations": [{"op": "replace", "value": {"active": true, "name.givenName": "Kwabena"}}]}))).await;
    assert_eq!((s, u["active"].as_bool(), u["displayName"].as_str()), (200, Some(true), Some("Kwabena Mensah")));
    // Okta PUT.
    let (s, u) = scim(&t, reqwest::Method::PUT, &format!("/Users/{uid}"), &token, Some(json!({"userName": "esi.boateng@fllare.test", "name": {"givenName": "Esi", "familyName": "Mensah"}, "active": true, "externalId": "00u1abc"}))).await;
    assert_eq!((s, u["displayName"].as_str()), (200, Some("Esi Mensah")));
    assert_eq!(scim(&t, reqwest::Method::PUT, &format!("/Users/{uid}"), &token, Some(json!({"userName": "renamed@fllare.test"}))).await.1["scimType"], "mutability");
    // The break-glass owner cannot be deactivated by provisioning.
    assert_eq!(t.configure(&admin, json!({"google": {"enabled": true}, "ssoOnly": true, "breakGlass": ["amara@fllare.test"]})).await.0, 200);
    let (s, e) = scim(&t, reqwest::Method::PATCH, "/Users/c", &token, Some(json!({"Operations": [{"op": "replace", "path": "active", "value": false}]}))).await;
    assert_eq!((s, e["scimType"].as_str()), (400, Some("mutability")));
    assert!(!t.state.db.suspended("amara@fllare.test").unwrap());
    assert_eq!(t.configure(&admin, json!({"ssoOnly": false})).await.0, 200);

    // Groups.
    let (s, g) = scim(&t, reqwest::Method::POST, "/Groups", &token, Some(json!({"displayName": "Sales Team", "members": [{"value": uid}, {"value": "d"}]}))).await;
    assert_eq!(s, 201, "{g}");
    let gid = g["id"].as_str().unwrap().to_string();
    assert_eq!(g["members"].as_array().unwrap().len(), 2);
    assert!(t.world.lock().unwrap().accounts.iter().any(|a| a.email == "sales-team@fllare.test" && a.kind == "Group"));
    let (_, l) = scim(&t, reqwest::Method::GET, "/Groups?filter=displayName%20eq%20%22sales%20team%22", &token, None).await;
    assert_eq!(l["totalResults"], 1);
    // Okta removal path and Entra add.
    let (s, _) = scim(&t, reqwest::Method::PATCH, &format!("/Groups/{gid}"), &token, Some(json!({"Operations": [{"op": "remove", "path": "members[value eq \"d\"]"}]}))).await;
    assert_eq!(s, 204);
    let (_, g) = scim(&t, reqwest::Method::GET, &format!("/Groups/{gid}"), &token, None).await;
    assert_eq!(g["members"].as_array().unwrap().iter().map(|m| m["value"].as_str().unwrap()).collect::<Vec<_>>(), [uid.as_str()]);
    let (s, _) = scim(&t, reqwest::Method::PATCH, &format!("/Groups/{gid}"), &token, Some(json!({"Operations": [{"op": "Add", "path": "members", "value": [{"value": "c"}]}]}))).await;
    assert_eq!(s, 204);
    assert!(t.world.lock().unwrap().accounts.iter().find(|a| a.email == "amara@fllare.test").unwrap().groups.contains(&gid));
    assert_eq!(scim(&t, reqwest::Method::PATCH, &format!("/Groups/{gid}"), &token, Some(json!({"Operations": [{"op": "add", "path": "members", "value": [{"value": "b"}]}]}))).await.0, 400, "never the server admin");
    assert_eq!(scim(&t, reqwest::Method::DELETE, &format!("/Groups/{gid}"), &token, None).await.0, 204);
    assert_eq!(scim(&t, reqwest::Method::GET, &format!("/Groups/{gid}"), &token, None).await.0, 404);
    assert!(t.world.lock().unwrap().accounts.iter().filter(|a| a.kind == "User").all(|a| !a.groups.contains(&gid)));

    // DELETE suspends (mail kept) and hides; creating again brings the same mailbox back.
    assert_eq!(scim(&t, reqwest::Method::DELETE, &format!("/Users/{uid}"), &token, None).await.0, 204);
    assert_eq!(scim(&t, reqwest::Method::GET, &format!("/Users/{uid}"), &token, None).await.0, 404);
    assert!(t.state.db.suspended("esi.boateng@fllare.test").unwrap());
    assert!(t.world.lock().unwrap().accounts.iter().any(|a| a.email == "esi.boateng@fllare.test"), "never destroyed");
    let (s, u) = scim(&t, reqwest::Method::POST, "/Users", &token, Some(json!({"userName": "esi.boateng@fllare.test", "active": true}))).await;
    assert_eq!((s, u["id"].as_str(), u["active"].as_bool()), (201, Some(uid.as_str()), Some(true)));

    // Revoking the token stops provisioning at once.
    assert_eq!(t.call(reqwest::Method::DELETE, "/api/v1/admin/sso/scim-token", &admin, None).await.0, 204);
    assert_eq!(scim(&t, reqwest::Method::GET, "/Users", &token, None).await.0, 401);

    let audit = t.audit(&admin).await;
    for want in ["sso.scim_token_create", "scim.user_create", "scim.user_suspend", "scim.user_reactivate", "scim.user_update", "scim.user_delete", "scim.group_create", "scim.group_update", "scim.group_delete", "sso.scim_token_revoke"] {
        assert!(audit.iter().any(|(a, _, _)| a == want), "missing audit {want}");
    }
}
