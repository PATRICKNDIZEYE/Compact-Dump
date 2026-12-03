//! Engine contract tests: what Compact relies on from the mail engine (today Stalwart), checked against a
//! REAL running engine. This is the upgrade gate: nothing is bumped until it passes.
//!
//! These tests need a live engine, so they do nothing (and say so) unless `FLLARE_ENGINE_CONTRACT_URL` is set.
//! Run them with `scripts/engine_contract.sh [image]`, which starts a throwaway engine container, runs this
//! file against it and tears it down.
//!
//! Environment:
//! - `FLLARE_ENGINE_CONTRACT_URL`       base URL of the engine's HTTP port, e.g. `http://127.0.0.1:18080`
//! - `FLLARE_ENGINE_CONTRACT_ADMIN`     `user:password` of the engine admin (management API and master login)
//! - `FLLARE_ENGINE_CONTRACT_CONTAINER` container name, only for the export test (`d3_export_*`)
//! - `FLLARE_ENGINE_CONTRACT_IMAGE`     image of that container, only for the export test
//! - `FLLARE_ENGINE_CONTRACT_ETC`       host directory with the engine's config.json (export test)
//! - `FLLARE_ENGINE_CONTRACT_EXPORT`    `1` to run the export test (it pauses the engine, so it runs last)
//!
//! Every test is named `<coupling id>_<what>` after the audit in `Fllare_Design/engine_independence/STALWART_COUPLING.md`
//! (A = management API, B = auth behaviours, C = JMAP, D = ops). A failure reads
//! `ENGINE CONTRACT BROKEN [id]: ...` and says what the engine does now, so an upgrade review can start from it.
//! Where the engine has a known quirk that Compact works around, the test asserts the quirk itself, so that a
//! change (a fix or a regression) is noticed and the workaround can be reviewed.

use std::{
    fmt::Display,
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, Instant},
};

use base64::Engine as _;
use reqwest::StatusCode;
use serde_json::{json, Value};

const CORE: &str = "urn:ietf:params:jmap:core";
const MAIL: &str = "urn:ietf:params:jmap:mail";
const SUBMISSION: &str = "urn:ietf:params:jmap:submission";
const SIEVE: &str = "urn:ietf:params:jmap:sieve";
const VACATION: &str = "urn:ietf:params:jmap:vacationresponse";
const CALENDARS: &str = "urn:ietf:params:jmap:calendars";
const CALENDARS_PARSE: &str = "urn:ietf:params:jmap:calendars:parse";
const CONTACTS: &str = "urn:ietf:params:jmap:contacts";
const CONTACTS_PARSE: &str = "urn:ietf:params:jmap:contacts:parse";
const FILENODE: &str = "urn:ietf:params:jmap:filenode";
const QUOTA: &str = "urn:ietf:params:jmap:quota";
const MGMT: [&str; 2] = [CORE, "urn:stalwart:jmap"];

/// Fail with a message that names the coupling and what the engine does now.
fn broken(id: &str, msg: impl Display) -> ! {
    panic!("ENGINE CONTRACT BROKEN [{id}]: {msg}")
}

macro_rules! need {
    ($cond:expr, $id:expr, $($msg:tt)+) => {
        if !$cond {
            broken($id, format!($($msg)+))
        }
    };
}

fn b64(s: &str) -> String {
    base64::engine::general_purpose::STANDARD.encode(s)
}

fn uniq() -> String {
    static N: AtomicU64 = AtomicU64::new(0);
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as u64;
    format!("{:x}{:x}", t % 0xfffffff, N.fetch_add(1, Ordering::Relaxed))
}

struct Engine {
    url: String,
    admin: String,
    http: reqwest::Client,
}

struct User {
    id: String,
    email: String,
    password: String,
    account: String,
}

/// An engine to test, or `None` (the test then does nothing).
fn engine() -> Option<Engine> {
    let url = std::env::var("FLLARE_ENGINE_CONTRACT_URL").ok().filter(|u| !u.is_empty())?;
    let admin = std::env::var("FLLARE_ENGINE_CONTRACT_ADMIN").expect("FLLARE_ENGINE_CONTRACT_ADMIN=user:password is required with FLLARE_ENGINE_CONTRACT_URL");
    Some(Engine { url: url.trim_end_matches('/').to_string(), admin, http: reqwest::Client::builder().timeout(Duration::from_secs(60)).build().unwrap() })
}

macro_rules! engine_or_skip {
    () => {
        match engine() {
            Some(e) => e,
            None => {
                eprintln!("skipped: set FLLARE_ENGINE_CONTRACT_URL (see scripts/engine_contract.sh)");
                return;
            }
        }
    };
}

impl Engine {
    fn basic(creds: &str) -> String {
        format!("Basic {}", b64(creds))
    }
    fn admin_auth(&self) -> String {
        Self::basic(&self.admin)
    }
    /// `user%admin:secret`: the master login (impersonation).
    fn master_auth(&self, email: &str) -> String {
        let (admin_user, admin_pw) = self.admin.split_once(':').unwrap();
        Self::basic(&format!("{email}%{admin_user}:{admin_pw}"))
    }

    async fn rpc_raw(&self, auth: &str, using: &[&str], calls: Value) -> (StatusCode, Value) {
        let resp = self
            .http
            .post(format!("{}/jmap/", self.url))
            .header("authorization", auth)
            .json(&json!({"using": using, "methodCalls": calls}))
            .send()
            .await
            .unwrap_or_else(|e| broken("engine", format!("cannot reach the engine at {}: {e}", self.url)));
        let st = resp.status();
        (st, resp.json().await.unwrap_or(Value::Null))
    }

    /// Method responses of a call that must succeed as a whole (no request-level or method-level error).
    async fn rpc(&self, id: &str, auth: &str, using: &[&str], calls: Value) -> Vec<Value> {
        let (st, v) = self.rpc_raw(auth, using, calls.clone()).await;
        need!(st == StatusCode::OK, id, "POST /jmap/ answered HTTP {st} (body {v}) for {calls}");
        let r = v["methodResponses"].as_array().unwrap_or_else(|| broken(id, format!("no methodResponses in {v}"))).clone();
        for m in &r {
            need!(m[0] != "error", id, "method error {} for {calls}", m[1]);
        }
        r
    }

    async fn mgmt(&self, id: &str, calls: Value) -> Vec<Value> {
        self.rpc(id, &self.admin_auth(), &MGMT, calls).await
    }

    async fn as_user(&self, id: &str, email: &str, using: &[&str], calls: Value) -> Vec<Value> {
        self.rpc(id, &self.master_auth(email), using, calls).await
    }

    async fn get(&self, auth: &str, path: &str) -> (StatusCode, Value) {
        let r = self.http.get(format!("{}{path}", self.url)).header("authorization", auth).send().await.unwrap_or_else(|e| broken("engine", format!("cannot reach the engine: {e}")));
        let st = r.status();
        (st, r.json().await.unwrap_or(Value::Null))
    }

    async fn session_status(&self, auth: &str) -> StatusCode {
        self.get(auth, "/jmap/session").await.0
    }

    /// The shared test domain (created on first use). Domain names are unique, so tests share one.
    async fn domain(&self) -> String {
        static ID: tokio::sync::OnceCell<String> = tokio::sync::OnceCell::const_new();
        ID.get_or_init(|| async { self.ensure_domain("contract.test").await }).await.clone()
    }

    async fn ensure_domain(&self, name: &str) -> String {
        let q = json!([["x:Domain/query", {"filter": {"name": name}}, "q"]]);
        if let Some(id) = self.mgmt("A8", q.clone()).await[0][1]["ids"][0].as_str() {
            return id.to_string();
        }
        let r = self.mgmt("A8", json!([["x:Domain/set", {"create": {"d": {"name": name}}}, "c"]])).await;
        match r[0][1]["created"]["d"]["id"].as_str() {
            Some(id) => id.to_string(),
            None => self.mgmt("A8", q).await[0][1]["ids"][0].as_str().unwrap_or_else(|| broken("A8", format!("could not create domain {name}: {}", r[0][1]))).to_string(),
        }
    }

    /// Create a user the way the gateway does (`x:Account/set`, `@type: User`, one `Password` credential).
    async fn user(&self, prefix: &str) -> User {
        let domain_id = self.domain().await;
        let local = format!("{}{}", prefix.to_ascii_lowercase(), uniq());
        let password = format!("Zq-{}-pelican-77!", uniq());
        let r = self
            .mgmt("A2", json!([["x:Account/set", {"create": {"u": {"@type": "User", "name": local, "domainId": domain_id,
                "credentials": {"0": {"@type": "Password", "secret": password}}}}}, "c"]]))
            .await;
        let id = r[0][1]["created"]["u"]["id"].as_str().unwrap_or_else(|| broken("A2", format!("creating a user failed: {}", r[0][1]))).to_string();
        let email = format!("{local}@contract.test");
        let account = self.account_of(&email).await;
        User { id, email, password, account }
    }

    /// The user's primary mail account id via the master login.
    async fn account_of(&self, email: &str) -> String {
        let (st, s) = self.get(&self.master_auth(email), "/jmap/session").await;
        need!(st == StatusCode::OK, "B1", "master login for {email} answered HTTP {st}");
        s["primaryAccounts"][MAIL].as_str().unwrap_or_else(|| broken("B1", format!("session lacks primaryAccounts[{MAIL}]: {s}"))).to_string()
    }

    async fn upload(&self, u: &User, body: &[u8], ctype: &str) -> Value {
        let r = self
            .http
            .post(format!("{}/jmap/upload/{}/", self.url, u.account))
            .header("authorization", self.master_auth(&u.email))
            .header("content-type", ctype)
            .body(body.to_vec())
            .send()
            .await
            .unwrap();
        need!(r.status().is_success(), "C13", "upload answered HTTP {}", r.status());
        r.json().await.unwrap()
    }

    /// Drafts mailbox id, sent mailbox id and the identity for `u`.
    async fn mail_setup(&self, u: &User) -> (String, String, String) {
        let r = self
            .as_user("C14", &u.email, &[CORE, MAIL, SUBMISSION], json!([
                ["Mailbox/get", {"accountId": u.account}, "m"],
                ["Identity/get", {"accountId": u.account}, "i"]
            ]))
            .await;
        let role = |x: &str| r[0][1]["list"].as_array().unwrap().iter().find(|m| m["role"] == x).map(|m| m["id"].as_str().unwrap().to_string()).unwrap_or_else(|| broken("C14", format!("no {x} mailbox for a new account")));
        let ident = r[1][1]["list"].as_array().unwrap().iter().find(|i| i["email"].as_str().is_some_and(|m| m.eq_ignore_ascii_case(&u.email))).unwrap_or_else(|| broken("C14", format!("no identity for {}: {}", u.email, r[1][1])))["id"].as_str().unwrap().to_string();
        (role("drafts"), role("sent"), ident)
    }

    /// Send a plain mail the way the app does (Email/set draft + EmailSubmission/set). Returns the submission response.
    async fn send(&self, from: &User, to: &str, subject: &str, body: &str, envelope_params: Option<Value>) -> Value {
        let (drafts, sent, ident) = self.mail_setup(from).await;
        let mut sub = json!({"identityId": ident, "emailId": "#d"});
        if let Some(p) = envelope_params {
            sub["envelope"] = json!({"mailFrom": {"email": from.email, "parameters": p}, "rcptTo": [{"email": to}]});
        }
        let r = self
            .as_user("C14", &from.email, &[CORE, MAIL, SUBMISSION], json!([
                ["Email/set", {"accountId": from.account, "create": {"d": {
                    "mailboxIds": {drafts.clone(): true}, "keywords": {"$draft": true}, "from": [{"email": from.email}], "to": [{"email": to}], "subject": subject,
                    "textBody": [{"partId": "t", "type": "text/plain"}], "bodyValues": {"t": {"value": body}}}}}, "d"],
                ["EmailSubmission/set", {"accountId": from.account, "create": {"s": sub},
                    "onSuccessUpdateEmail": {"#s": {"keywords/$draft": null, format!("mailboxIds/{drafts}"): null, format!("mailboxIds/{sent}"): true}}}, "s"]
            ]))
            .await;
        need!(r[0][1]["created"]["d"]["id"].is_string(), "C14", "Email/set draft was refused: {}", r[0][1]);
        need!(r[1][1]["created"]["s"]["id"].is_string(), "C14", "EmailSubmission/set was refused: {}", r[1][1]);
        r[1][1].clone()
    }

    /// Wait until `u` has a message whose subject matches; returns the message with the requested properties.
    async fn wait_mail(&self, u: &User, subject: &str, props: &[&str]) -> Value {
        let t = Instant::now();
        loop {
            let r = self
                .as_user("C14", &u.email, &[CORE, MAIL], json!([
                    ["Email/query", {"accountId": u.account, "filter": {"subject": subject}}, "q"],
                    ["Email/get", {"accountId": u.account, "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"}, "properties": props}, "g"]
                ]))
                .await;
            if let Some(m) = r[1][1]["list"].as_array().and_then(|l| l.first()) {
                return m.clone();
            }
            need!(t.elapsed() < Duration::from_secs(40), "C14", "mail with subject {subject:?} never arrived in {}'s account", u.email);
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }
}

fn list(r: &[Value], i: usize) -> &Vec<Value> {
    r[i][1]["list"].as_array().unwrap_or_else(|| panic!("no list in {}", r[i][1]))
}


async fn sieve_scripts(e: &Engine, u: &User) -> Vec<Value> {
    let r = e.as_user("C9", &u.email, &[CORE, SIEVE], json!([["SieveScript/get", {"accountId": u.account, "properties": ["name", "isActive"]}, "g"]])).await;
    list(&r, 0).clone()
}

async fn default_calendar(e: &Engine, u: &User) -> String {
    let r = e.as_user("C3", &u.email, &[CORE, CALENDARS], json!([["Calendar/get", {"accountId": u.account, "properties": ["isDefault"]}, "c"]])).await;
    list(&r, 0).iter().find(|c| c["isDefault"] == true).unwrap_or_else(|| broken("C2", "no default calendar"))["id"].as_str().unwrap().to_string()
}

/// The iTIP `METHOD:` values of the text/calendar parts of every message with this subject in `u`'s mailbox.
async fn itip_methods(e: &Engine, u: &User, subject: &str) -> Vec<String> {
    let r = e
        .as_user("C3", &u.email, &[CORE, MAIL], json!([
            ["Email/query", {"accountId": u.account, "filter": {"subject": subject}}, "q"],
            ["Email/get", {"accountId": u.account, "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"}, "properties": ["attachments", "bodyStructure"]}, "g"]
        ]))
        .await;
    fn parts(v: &Value, out: &mut Vec<String>) {
        if v["type"].as_str().is_some_and(|t| t.eq_ignore_ascii_case("text/calendar")) {
            if let Some(b) = v["blobId"].as_str() {
                out.push(b.to_string());
            }
        }
        for p in v["subParts"].as_array().into_iter().flatten() {
            parts(p, out);
        }
    }
    let mut methods = Vec::new();
    for m in list(&r, 1) {
        let mut blobs = Vec::new();
        parts(&m["bodyStructure"], &mut blobs);
        for b in blobs {
            let url = format!("{}/jmap/download/{}/{b}/x.ics?accept=text/calendar", e.url, u.account);
            let body = e.http.get(url).header("authorization", e.master_auth(&u.email)).send().await.unwrap().text().await.unwrap();
            if let Some(l) = body.lines().find(|l| l.trim_start().to_ascii_uppercase().starts_with("METHOD:")) {
                methods.push(l.trim().to_ascii_uppercase().trim_start_matches("METHOD:").to_string());
            }
        }
    }
    methods
}

/* ======================= A: management API (urn:stalwart:jmap, x:* objects) ======================= */

/// A2, A1, A4, A5, A6, A7: create, read, duplicate, password reset, display name, aliases, quota, roles, delete.
#[tokio::test]
async fn a1_a2_a4_a5_a6_a7_account_lifecycle() {
    let e = engine_or_skip!();
    let u = e.user("life").await;
    let did = e.domain().await;

    // A2 + A1/A6/A7: the shape the gateway reads (`MANAGED_PROPS`).
    let r = e
        .mgmt("A1", json!([["x:Account/get", {"ids": [u.id], "properties": ["name", "emailAddress", "description", "usedDiskQuota", "quotas", "roles", "@type", "aliases", "memberGroupIds", "createdAt", "domainId", "credentials"]}, "g"]]))
        .await;
    let a = &list(&r, 0)[0];
    need!(a["@type"] == "User", "A1", "@type is {} (want \"User\")", a["@type"]);
    need!(a["emailAddress"] == u.email.as_str(), "A1", "emailAddress is {} (want {})", a["emailAddress"], u.email);
    need!(a["roles"]["@type"] == "User", "A7", "roles/@type of a plain user is {} (the gateway hides accounts whose role is not \"User\")", a["roles"]);
    need!(a["usedDiskQuota"].is_u64(), "A6", "usedDiskQuota is not a number: {}", a["usedDiskQuota"]);
    need!(a["createdAt"].is_string(), "A6", "createdAt is missing: {}", a["createdAt"]);
    need!(a["credentials"]["0"]["@type"] == "Password", "A4", "the first credential is not a Password at key \"0\": {}", a["credentials"]);
    need!(a["credentials"]["0"]["allowedIps"].is_object(), "B2", "Password credential has no allowedIps object: {}", a["credentials"]["0"]);

    // A2: a duplicate address is `primaryKeyViolation` (the gateway matches on this string).
    let r = e
        .mgmt("A2", json!([["x:Account/set", {"create": {"u": {"@type": "User", "name": u.email.split('@').next().unwrap(), "domainId": did,
            "credentials": {"0": {"@type": "Password", "secret": "Zq-another-pelican-91!"}}}}}, "c"]]))
        .await;
    let nc = &r[0][1]["notCreated"]["u"];
    need!(nc["type"] == "primaryKeyViolation", "A2", "a duplicate account is now reported as {nc} (the gateway expects type primaryKeyViolation or alreadyExists)");

    // A2: a weak password is refused as invalidProperties on `secret`.
    let r = e
        .mgmt("A2", json!([["x:Account/set", {"create": {"w": {"@type": "User", "name": format!("weak{}", uniq()), "domainId": did, "credentials": {"0": {"@type": "Password", "secret": "aaaaaaaa1"}}}}}, "c"]]))
        .await;
    need!(r[0][1]["notCreated"]["w"]["type"] == "invalidProperties", "A2", "a weak password was not refused with invalidProperties: {}", r[0][1]);

    // A4: reset the password by patching credentials/<key>/secret; the old one stops working.
    let new_pw = format!("Rb-{}-heron-42!", uniq());
    let r = e.mgmt("A4", json!([["x:Account/set", {"update": {u.id.clone(): {"credentials/0/secret": new_pw}}}, "u"]])).await;
    need!(r[0][1]["updated"].get(&u.id).is_some(), "A4", "patching credentials/0/secret was refused: {}", r[0][1]);
    need!(e.session_status(&Engine::basic(&format!("{}:{new_pw}", u.email))).await == StatusCode::OK, "A4", "the new password does not sign in");
    need!(e.session_status(&Engine::basic(&format!("{}:{}", u.email, u.password))).await == StatusCode::UNAUTHORIZED, "A4", "the old password still signs in after a reset");

    // A5: display name (description), aliases (map of {name, domainId, enable}), quota (quotas/maxDiskQuota).
    let alias = format!("al{}", uniq());
    let r = e
        .mgmt("A5", json!([["x:Account/set", {"update": {u.id.clone(): {
            "description": "Contract User",
            "aliases": {"0": {"name": alias, "domainId": did, "enable": true}},
            "quotas/maxDiskQuota": 5_000_000u64}}}, "u"]]))
        .await;
    need!(r[0][1]["updated"].get(&u.id).is_some(), "A5", "patching description/aliases/quotas was refused: {}", r[0][1]);
    let r = e.mgmt("A5", json!([["x:Account/get", {"ids": [u.id], "properties": ["description", "aliases", "quotas"]}, "g"]])).await;
    let a = &list(&r, 0)[0];
    need!(a["description"] == "Contract User", "A5", "description did not stick: {}", a["description"]);
    need!(a["aliases"]["0"]["name"] == alias.as_str(), "A5", "alias did not stick: {}", a["aliases"]);
    need!(a["quotas"]["maxDiskQuota"] == 5_000_000u64, "A5", "quotas/maxDiskQuota did not stick: {}", a["quotas"]);

    // A5/C10: the quota is visible to the user through RFC 9425 Quota/get as an octets hardLimit.
    let q = e.as_user("C10", &u.email, &[CORE, QUOTA], json!([["Quota/get", {"accountId": u.account}, "q"]])).await;
    let octets = list(&q, 0).iter().find(|x| x["resourceType"] == "octets").unwrap_or_else(|| broken("C10", format!("Quota/get has no octets quota: {}", q[0][1])));
    need!(octets["hardLimit"] == 5_000_000u64, "C10", "Quota/get hardLimit is {} (want 5000000, set via quotas/maxDiskQuota)", octets["hardLimit"]);
    need!(octets["scope"] == "account", "C10", "the octets quota scope is {} (the app picks scope \"account\")", octets["scope"]);

    // The alias receives mail into the account (the console relies on aliases being delivery addresses).
    let other = e.user("sender").await;
    let subject = format!("alias-{}", uniq());
    e.send(&other, &format!("{alias}@contract.test"), &subject, "via alias", None).await;
    e.wait_mail(&u, &subject, &["subject"]).await;

    // A1: query lists the account; A4: delete removes it and its sign-in.
    let r = e.mgmt("A1", json!([["x:Account/query", {}, "q"]])).await;
    need!(r[0][1]["ids"].as_array().unwrap().iter().any(|i| i == u.id.as_str()), "A1", "x:Account/query does not list the new account");
    let r = e.mgmt("A4", json!([["x:Account/set", {"destroy": [u.id]}, "d"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| a.iter().any(|i| i == u.id.as_str())), "A4", "destroying an account was refused: {}", r[0][1]);
    need!(e.session_status(&e.master_auth(&u.email)).await != StatusCode::OK, "A4", "a deleted account can still be reached through the master login");
    let r = e.mgmt("A4", json!([["x:Account/set", {"destroy": [u.id]}, "d"]])).await;
    need!(r[0][1]["notDestroyed"][&u.id]["type"] == "notFound", "A4", "destroying a missing account does not report notFound (the gateway maps it to 404): {}", r[0][1]);
}

/// A3, C15: groups are shared inboxes; membership is `memberGroupIds/<gid>` on the user.
#[tokio::test]
async fn a3_c15_group_is_a_shared_account_for_members() {
    let e = engine_or_skip!();
    let did = e.domain().await;
    let member = e.user("member").await;
    let outsider = e.user("outsider").await;
    let local = format!("team{}", uniq());
    let r = e.mgmt("A3", json!([["x:Account/set", {"create": {"g": {"@type": "Group", "name": local, "domainId": did, "description": "Team"}}}, "c"]])).await;
    let gid = r[0][1]["created"]["g"]["id"].as_str().unwrap_or_else(|| broken("A3", format!("creating a Group was refused: {}", r[0][1]))).to_string();
    let g = e.mgmt("A3", json!([["x:Account/get", {"ids": [gid], "properties": ["@type", "emailAddress", "name"]}, "g"]])).await;
    need!(list(&g, 0)[0]["@type"] == "Group" && list(&g, 0)[0]["emailAddress"] == format!("{local}@contract.test").as_str(), "A3", "Group shape changed: {}", list(&g, 0)[0]);

    let in_session = |s: &Value| s["accounts"].as_object().unwrap().iter().any(|(id, a)| id == &gid && a["isPersonal"] == false);
    let (_, s) = e.get(&e.master_auth(&member.email), "/jmap/session").await;
    need!(!in_session(&s), "C15", "the group is visible to a non-member before they are added");

    // Add: patch the user's memberGroupIds (what shared.rs/scim.rs do).
    let r = e.mgmt("A3", json!([["x:Account/set", {"update": {member.id.clone(): {format!("memberGroupIds/{gid}"): true}}}, "u"]])).await;
    need!(r[0][1]["updated"].get(&member.id).is_some(), "A3", "patching memberGroupIds/<gid> was refused: {}", r[0][1]);
    let (_, s) = e.get(&e.master_auth(&member.email), "/jmap/session").await;
    need!(in_session(&s), "C15", "a member does not see the group as an extra account with isPersonal:false. accounts = {}", s["accounts"]);
    let r = e.mgmt("A3", json!([["x:Account/get", {"ids": [member.id], "properties": ["memberGroupIds"]}, "g"]])).await;
    need!(list(&r, 0)[0]["memberGroupIds"][&gid] == true, "A3", "memberGroupIds does not list the group after adding: {}", list(&r, 0)[0]);

    // Mail to the group lands in the group's own mailbox, readable by the member.
    let subject = format!("shared-{}", uniq());
    e.send(&outsider, &format!("{local}@contract.test"), &subject, "to the team", None).await;
    let t = Instant::now();
    loop {
        let r = e.as_user("C15", &member.email, &[CORE, MAIL], json!([["Email/query", {"accountId": gid, "filter": {"subject": subject}}, "q"]])).await;
        if r[0][1]["ids"].as_array().is_some_and(|a| !a.is_empty()) {
            break;
        }
        need!(t.elapsed() < Duration::from_secs(40), "C15", "mail sent to the group address never appeared in the group account for a member");
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    // Remove: patching memberGroupIds/<gid> to null drops access.
    let r = e.mgmt("A3", json!([["x:Account/set", {"update": {member.id.clone(): {format!("memberGroupIds/{gid}"): null}}}, "u"]])).await;
    need!(r[0][1]["updated"].get(&member.id).is_some(), "A3", "removing a member was refused: {}", r[0][1]);
    let (_, s) = e.get(&e.master_auth(&member.email), "/jmap/session").await;
    need!(!in_session(&s), "C15", "a removed member still sees the group");

    let r = e.mgmt("A3", json!([["x:Account/set", {"destroy": [gid]}, "d"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| !a.is_empty()), "A3", "destroying a Group was refused: {}", r[0][1]);
}

/// A8, A9, A10: domains, automatic DKIM keys, the dnsZoneFile property, removal rules.
#[tokio::test]
async fn a8_a9_a10_domain_dkim_and_dns_zone() {
    let e = engine_or_skip!();
    let name = format!("dk{}.contract.test", uniq());
    let did = e.ensure_domain(&name).await;
    let got = e.mgmt("A8", json!([["x:Domain/query", {"filter": {"name": name}}, "q"]])).await;
    need!(got[0][1]["ids"][0] == did.as_str(), "A8", "x:Domain/query with filter name does not find the domain: {}", got[0][1]);

    // A9: DKIM keys appear on their own: Ed25519 at once, RSA a moment later (the gateway polls up to ~8 s).
    let t = Instant::now();
    let keys = loop {
        let r = e
            .mgmt("A9", json!([
                ["x:DkimSignature/query", {}, "q"],
                ["x:DkimSignature/get", {"#ids": {"resultOf": "q", "name": "x:DkimSignature/query", "path": "/ids"}, "properties": ["domainId", "@type", "selector", "publicKey", "stage"]}, "g"]
            ]))
            .await;
        let mine: Vec<Value> = list(&r, 1).iter().filter(|k| k["domainId"] == did.as_str()).cloned().collect();
        if mine.len() >= 2 || t.elapsed() > Duration::from_secs(8) {
            break mine;
        }
        tokio::time::sleep(Duration::from_millis(300)).await;
    };
    let kinds: Vec<&str> = keys.iter().map(|k| k["@type"].as_str().unwrap_or("?")).collect();
    need!(keys.len() == 2, "A9", "a new domain has {} DKIM keys after 8 s (want 2: Ed25519 and RSA); types {kinds:?}", keys.len());
    need!(kinds.contains(&"Dkim1Ed25519Sha256") && kinds.contains(&"Dkim1RsaSha256"), "A9", "DKIM key types are {kinds:?} (want Dkim1Ed25519Sha256 and Dkim1RsaSha256)");
    need!(keys.iter().all(|k| k["publicKey"].as_str().is_some_and(|p| p.len() > 30)), "A9", "a DKIM key has no public key: {keys:?}");

    // A10: dnsZoneFile is the single source of the records the gateway shows and checks.
    let r = e.mgmt("A10", json!([["x:Domain/get", {"ids": [did], "properties": ["name", "dnsZoneFile"]}, "g"]])).await;
    let zone = list(&r, 0)[0]["dnsZoneFile"].as_str().unwrap_or_else(|| broken("A10", format!("dnsZoneFile is not a string: {}", list(&r, 0)[0]))).to_string();
    for (what, needle) in [
        ("DKIM TXT (ed25519)", "k=ed25519"),
        ("DKIM TXT (rsa)", "k=rsa"),
        ("DKIM selector label", "._domainkey."),
        ("SPF", "v=spf1"),
        ("MX", " IN MX "),
        ("DMARC", "_dmarc."),
        ("MTA-STS TXT", "_mta-sts."),
        ("TLS-RPT", "v=TLSRPTv1"),
        ("SRV autoconfig (imaps)", "_imaps._tcp."),
        ("autoconfig", "autoconfig."),
    ] {
        need!(zone.contains(needle), "A10", "dnsZoneFile lost its {what} record (no {needle:?}). Zone was:\n{zone}");
    }
    for k in &keys {
        need!(zone.contains(k["publicKey"].as_str().unwrap().split_at(20).0), "A10", "dnsZoneFile does not carry the public key of {}", k["selector"]);
    }

    // A8: a domain with an account is refused; once the account is gone it is removed (keys first, as the gateway does).
    let r = e
        .mgmt("A8", json!([["x:Account/set", {"create": {"u": {"@type": "User", "name": "tenant", "domainId": did, "credentials": {"0": {"@type": "Password", "secret": "Zq-tenant-pelican-77!"}}}}}, "c"]]))
        .await;
    let uid = r[0][1]["created"]["u"]["id"].as_str().unwrap_or_else(|| broken("A8", format!("cannot create a user on a new domain: {}", r[0][1]))).to_string();
    let key_ids: Vec<Value> = e.mgmt("A9", json!([["x:DkimSignature/query", {}, "q"], ["x:DkimSignature/get", {"#ids": {"resultOf": "q", "name": "x:DkimSignature/query", "path": "/ids"}, "properties": ["domainId"]}, "g"]])).await[1][1]["list"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|k| k["domainId"] == did.as_str())
        .map(|k| k["id"].clone())
        .collect();
    let r = e.mgmt("A8", json!([["x:DkimSignature/set", {"destroy": key_ids}, "k"], ["x:Domain/set", {"destroy": [did]}, "d"]])).await;
    need!(r[1][1]["notDestroyed"][&did].is_object(), "A8", "a domain that still has an account was removed (the gateway relies on the refusal): {}", r[1][1]);
    e.mgmt("A8", json!([["x:Account/set", {"destroy": [uid]}, "d"]])).await;
    let r = e.mgmt("A8", json!([["x:Domain/set", {"destroy": [did]}, "d"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| !a.is_empty()), "A8", "an empty domain could not be removed: {}", r[0][1]);
}

/// A11: distribution lists, expanded by the engine on delivery.
#[tokio::test]
async fn a11_mailing_list_crud_and_expansion() {
    let e = engine_or_skip!();
    let did = e.domain().await;
    let (m1, m2, sender) = (e.user("lm1").await, e.user("lm2").await, e.user("lsend").await);
    let local = format!("list{}", uniq());
    let r = e
        .mgmt("A11", json!([["x:MailingList/set", {"create": {"l": {"name": local, "domainId": did, "description": "All", "recipients": {m1.email.clone(): true}}}}, "c"]]))
        .await;
    let lid = r[0][1]["created"]["l"]["id"].as_str().unwrap_or_else(|| broken("A11", format!("creating a MailingList was refused: {}", r[0][1]))).to_string();
    let r = e
        .mgmt("A11", json!([
            ["x:MailingList/query", {}, "q"],
            ["x:MailingList/get", {"#ids": {"resultOf": "q", "name": "x:MailingList/query", "path": "/ids"}}, "g"]
        ]))
        .await;
    let l = list(&r, 1).iter().find(|l| l["id"] == lid.as_str()).unwrap_or_else(|| broken("A11", "the new list is not returned by x:MailingList/get"));
    need!(l["emailAddress"] == format!("{local}@contract.test").as_str(), "A11", "MailingList has no emailAddress: {l}");
    need!(l["recipients"][&m1.email] == true, "A11", "recipients is not a map email -> true: {}", l["recipients"]);

    // update_list patches the recipients map.
    let r = e.mgmt("A11", json!([["x:MailingList/set", {"update": {lid.clone(): {"recipients": {m1.email.clone(): true, m2.email.clone(): true}}}}, "u"]])).await;
    need!(r[0][1]["updated"].get(&lid).is_some(), "A11", "updating recipients was refused: {}", r[0][1]);

    let subject = format!("list-{}", uniq());
    e.send(&sender, &format!("{local}@contract.test"), &subject, "hello all", None).await;
    e.wait_mail(&m1, &subject, &["subject"]).await;
    e.wait_mail(&m2, &subject, &["subject"]).await;

    let r = e.mgmt("A11", json!([["x:MailingList/set", {"destroy": [lid]}, "d"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| !a.is_empty()), "A11", "destroying a list was refused: {}", r[0][1]);
}

/// A12, B2: app passwords are created as the user (master login), start with `app_`, sign in, and take allowedIps.
#[tokio::test]
async fn a12_b2_app_passwords_and_ip_restriction() {
    let e = engine_or_skip!();
    let u = e.user("app").await;
    let r = e.as_user("A12", &u.email, &MGMT, json!([["x:AppPassword/set", {"create": {"a": {"description": "phone"}}}, "c"]])).await;
    let c = &r[0][1]["created"]["a"];
    let secret = c["secret"].as_str().unwrap_or_else(|| broken("A12", format!("creating an app password did not return its secret: {}", r[0][1]))).to_string();
    let aid = c["id"].as_str().unwrap().to_string();
    need!(secret.starts_with("app_"), "A12", "app password secrets no longer start with \"app_\" (the gateway proxy keys on the prefix): {}", &secret[..secret.len().min(6)]);
    let r = e
        .as_user("A12", &u.email, &MGMT, json!([
            ["x:AppPassword/query", {}, "q"],
            ["x:AppPassword/get", {"#ids": {"resultOf": "q", "name": "x:AppPassword/query", "path": "/ids"}, "properties": ["description", "createdAt", "expiresAt", "allowedIps"]}, "g"]
        ]))
        .await;
    let a = list(&r, 1).iter().find(|a| a["id"] == aid.as_str()).unwrap_or_else(|| broken("A12", "the new app password is not listed"));
    need!(a["description"] == "phone" && a["createdAt"].is_string() && a["allowedIps"].is_object(), "A12", "AppPassword properties changed: {a}");
    let app_auth = Engine::basic(&format!("{}:{secret}", u.email));
    need!(e.session_status(&app_auth).await == StatusCode::OK, "A12", "the app password does not sign in");

    // B2: allowedIps on the app password blocks it (suspension). 192.0.2.1 is TEST-NET-1, never the caller.
    let r = e.as_user("B2", &u.email, &MGMT, json!([["x:AppPassword/set", {"update": {aid.clone(): {"allowedIps": {"192.0.2.1": true}}}}, "u"]])).await;
    need!(r[0][1]["updated"].get(&aid).is_some(), "B2", "setting allowedIps on an app password was refused: {}", r[0][1]);
    let st = e.session_status(&app_auth).await;
    need!(st == StatusCode::FORBIDDEN, "B2", "an app password restricted to another address now answers HTTP {st} (was 403)");
    let r = e.as_user("B2", &u.email, &MGMT, json!([["x:AppPassword/set", {"update": {aid.clone(): {"allowedIps": {}}}}, "u"]])).await;
    need!(r[0][1]["updated"].get(&aid).is_some(), "B2", "clearing allowedIps was refused: {}", r[0][1]);
    need!(e.session_status(&app_auth).await == StatusCode::OK, "B2", "clearing allowedIps on an app password does not free it");

    // Deleting it ends the sign-in.
    let r = e.as_user("A12", &u.email, &MGMT, json!([["x:AppPassword/set", {"destroy": [aid]}, "d"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| !a.is_empty()), "A12", "destroying an app password was refused: {}", r[0][1]);
    need!(e.session_status(&app_auth).await == StatusCode::UNAUTHORIZED, "A12", "a deleted app password still signs in");
}

/// B2: `allowedIps` on the Password credential is how suspension / SSO-only / two-step lockdown reach the engine.
/// Asserts the 1.2.1 quirk too: the restriction also blocks the master login, so "nowhere" cannot be used while Compact needs the mailbox.
#[tokio::test]
async fn b2_password_allowed_ips_blocks_password_and_master_login() {
    let e = engine_or_skip!();
    let u = e.user("ips").await;
    let pw = Engine::basic(&format!("{}:{}", u.email, u.password));
    let master = e.master_auth(&u.email);
    need!(e.session_status(&pw).await == StatusCode::OK, "B2", "baseline: the password does not sign in");
    let set = |ips: Value| json!([["x:Account/set", {"update": {u.id.clone(): {"credentials/0/allowedIps": ips}}}, "u"]]);
    let r = e.mgmt("B2", set(json!({"192.0.2.1": true}))).await;
    need!(r[0][1]["updated"].get(&u.id).is_some(), "B2", "patching credentials/0/allowedIps (map of address -> true) was refused: {}", r[0][1]);
    let st = e.session_status(&pw).await;
    need!(st == StatusCode::FORBIDDEN, "B2", "a password restricted to 192.0.2.1 now answers HTTP {st} to a client elsewhere (was 403)");
    let st = e.session_status(&master).await;
    need!(st == StatusCode::FORBIDDEN, "B2/B3", "QUIRK CHANGED: the master login for a restricted account now answers HTTP {st} (was 403: the restriction applies to impersonation too). The gateway's suspension/lockdown logic (security.rs) assumes this");
    let r = e.mgmt("B2", json!([["x:Account/get", {"ids": [u.id], "properties": ["credentials"]}, "g"]])).await;
    need!(list(&r, 0)[0]["credentials"]["0"]["allowedIps"]["192.0.2.1"] == true, "B2", "allowedIps does not read back as a map: {}", list(&r, 0)[0]["credentials"]["0"]);
    // CIDR ranges are accepted (the two-step lockdown to the gateway's subnet uses one).
    let r = e.mgmt("B2", set(json!({"172.16.0.0/12": true}))).await;
    need!(r[0][1]["updated"].get(&u.id).is_some(), "B2", "allowedIps with a CIDR range (172.16.0.0/12) was refused: {}", r[0][1]);
    e.mgmt("B2", set(json!({}))).await;
    need!(e.session_status(&pw).await == StatusCode::OK && e.session_status(&master).await == StatusCode::OK, "B2", "an empty allowedIps does not free the account");
}

/// B2: `expiresAt` on a credential does NOT block sign-in in 1.2.1 (so Compact cannot use it for suspension).
#[tokio::test]
async fn b2_credential_expires_at_does_not_block_signin_quirk() {
    let e = engine_or_skip!();
    let u = e.user("exp").await;
    let pw = Engine::basic(&format!("{}:{}", u.email, u.password));
    let r = e.mgmt("B2", json!([["x:Account/set", {"update": {u.id.clone(): {"credentials/0/expiresAt": "2020-01-01T00:00:00Z"}}}, "u"]])).await;
    if r[0][1]["updated"].get(&u.id).is_none() {
        return; // refused outright: still not usable for suspension
    }
    let st = e.session_status(&pw).await;
    need!(st == StatusCode::OK, "B2", "QUIRK CHANGED: a credential with a past expiresAt now answers HTTP {st} (was 200, i.e. not enforced). Compact could use expiresAt for suspension now; review security.rs");
}

/// B1, B4: master login `user%admin:secret`, session-as-password-oracle.
#[tokio::test]
async fn b1_b4_master_login_and_credential_check() {
    let e = engine_or_skip!();
    let u = e.user("master").await;
    let v = e.user("other").await;
    // B4: Basic auth + GET /jmap/session is the password check: 200 good, 401 bad.
    need!(e.session_status(&Engine::basic(&format!("{}:{}", u.email, u.password))).await == StatusCode::OK, "B4", "a correct password no longer gets 200 from /jmap/session");
    let st = e.session_status(&Engine::basic(&format!("{}:wrong-password", u.email))).await;
    need!(st == StatusCode::UNAUTHORIZED, "B4", "a wrong password now answers HTTP {st} (was 401)");
    let st = e.session_status(&Engine::basic("nobody@contract.test:whatever")).await;
    need!(st == StatusCode::UNAUTHORIZED, "B4", "an unknown user now answers HTTP {st} (was 401)");

    // B1: the master login is the user's own session.
    let (st, s) = e.get(&e.master_auth(&u.email), "/jmap/session").await;
    need!(st == StatusCode::OK, "B1", "master login answers HTTP {st} (was 200)");
    need!(s["primaryAccounts"][MAIL] == u.account.as_str() && s["username"] == u.email.as_str(), "B1", "the master session is not the user's: username {} accounts {}", s["username"], s["primaryAccounts"]);
    // Wrong admin secret: 401. The user's own password as the "master" secret: 401/403, never a session.
    let (admin_user, _) = e.admin.split_once(':').unwrap();
    let st = e.session_status(&Engine::basic(&format!("{}%{admin_user}:not-the-secret", u.email))).await;
    need!(st == StatusCode::UNAUTHORIZED, "B1", "a master login with a wrong secret answers HTTP {st} (was 401)");
    // A non-admin acting as master: 403.
    let st = e.session_status(&Engine::basic(&format!("{}%{}:{}", u.email, v.email, v.password))).await;
    need!(st == StatusCode::FORBIDDEN, "B1", "a non-admin 'master' login answers HTTP {st} (was 403)");
    // The master session has the user's rights: management objects are not reachable as admin.
    let (st, body) = e.rpc_raw(&e.master_auth(&u.email), &MGMT, json!([["x:Domain/query", {}, "q"]])).await;
    let denied = st != StatusCode::OK || body["methodResponses"][0][0] == "error" || body["methodResponses"][0][1]["ids"].as_array().is_none_or(|a| a.is_empty());
    need!(denied, "B1", "the master login of an ordinary user can list domains through the management API: impersonation now carries admin rights ({body})");
    // Mail data of an impersonated user is reachable (used for send-as-user, snooze worker, imports).
    let r = e.as_user("B1", &u.email, &[CORE, MAIL], json!([["Mailbox/get", {"accountId": u.account, "properties": ["name", "role"]}, "m"]])).await;
    need!(list(&r, 0).iter().any(|m| m["role"] == "inbox"), "B1", "the impersonated session has no Inbox");
}

/// A13: outbound queue depth.
#[tokio::test]
async fn a13_queue_depth_is_countable() {
    let e = engine_or_skip!();
    let r = e.mgmt("A13", json!([["x:QueuedMessage/query", {"limit": 1, "calculateTotal": true}, "q"]])).await;
    need!(r[0][1]["total"].is_u64(), "A13", "x:QueuedMessage/query with calculateTotal gives no numeric total: {}", r[0][1]);
}

/// A14: the settings the dev stack changes by hand (inbound throttle) and the reload action stay available.
#[tokio::test]
async fn a14_settings_throttle_and_reload_action() {
    let e = engine_or_skip!();
    let r = e.mgmt("A14", json!([["x:MtaInboundThrottle/query", {}, "q"], ["x:MtaInboundThrottle/get", {"#ids": {"resultOf": "q", "name": "x:MtaInboundThrottle/query", "path": "/ids"}}, "g"]])).await;
    need!(r[1][1]["list"].is_array(), "A14", "x:MtaInboundThrottle/get no longer works: {}", r[1][1]);
    let r = e.mgmt("A14", json!([["x:Action/set", {"create": {"a": {"@type": "ReloadSettings"}}}, "a"]])).await;
    need!(r[0][1]["created"]["a"].is_object(), "A14", "x:Action ReloadSettings is not accepted any more: {}", r[0][1]);
}

/* ======================= C: JMAP the app uses ======================= */

/// C1, C11, C16: the session document the app reads.
#[tokio::test]
async fn c1_c11_c16_session_document() {
    let e = engine_or_skip!();
    let u = e.user("sess").await;
    let (st, _) = e.get(&e.master_auth(&u.email), "/.well-known/jmap").await;
    need!(st.as_u16() < 500, "C16", "/.well-known/jmap answers HTTP {st} (the health check treats any answer below 500 as alive)");
    let (_, s) = e.get(&e.master_auth(&u.email), "/jmap/session").await;
    let caps = &s["capabilities"];
    for c in [CORE, MAIL, SUBMISSION, VACATION, SIEVE, QUOTA, CALENDARS, CALENDARS_PARSE, CONTACTS, CONTACTS_PARSE, FILENODE, "urn:ietf:params:jmap:principals"] {
        need!(caps.get(c).is_some(), "C2/C7/C8/C9", "the session no longer advertises {c}");
    }
    // C1: the app hard-codes 4 concurrent requests; the engine must keep advertising 4.
    need!(caps[CORE]["maxConcurrentRequests"] == 4, "C1", "maxConcurrentRequests is {} (the web app's queue is hard-coded to 4)", caps[CORE]["maxConcurrentRequests"]);
    // C11: push and URL templates the app fills in.
    for (k, parts) in [("eventSourceUrl", vec!["{types}", "{closeafter}", "{ping}"]), ("downloadUrl", vec!["{accountId}", "{blobId}", "{name}", "{type}"]), ("uploadUrl", vec!["{accountId}"])] {
        let url = s[k].as_str().unwrap_or_else(|| broken("C11", format!("session lacks {k}")));
        for p in parts {
            need!(url.contains(p), "C11", "{k} lost the template variable {p}: {url}");
        }
    }
    need!(s["apiUrl"].is_string(), "C11", "session lacks apiUrl");
    // C8/C2: capability sub-objects the app reads.
    need!(s["accounts"][&u.account]["accountCapabilities"][SUBMISSION]["submissionExtensions"].get("FUTURERELEASE").is_some(), "C12", "FUTURERELEASE is no longer advertised in submissionExtensions (scheduled send is hidden without it)");
    need!(s["accounts"][&u.account]["accountCapabilities"][SUBMISSION]["maxDelayedSend"].as_u64().unwrap_or(0) > 0, "C12", "maxDelayedSend is missing or 0 (the app reads it for the longest hold)");
    need!(s["accounts"][&u.account]["accountCapabilities"][SIEVE]["maxNumberRedirects"] == 1, "C9", "maxNumberRedirects is {} (Compact's rules editor assumes one redirect per message)", s["accounts"][&u.account]["accountCapabilities"][SIEVE]["maxNumberRedirects"]);
}

/// C13: blob upload and download.
#[tokio::test]
async fn c13_blob_upload_and_download_roundtrip() {
    let e = engine_or_skip!();
    let u = e.user("blob").await;
    let body: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
    let up = e.upload(&u, &body, "application/octet-stream").await;
    need!(up["blobId"].is_string() && up["size"] == body.len(), "C13", "upload response lost blobId/size: {up}");
    let url = format!("{}/jmap/download/{}/{}/report?accept=application/octet-stream", e.url, u.account, up["blobId"].as_str().unwrap());
    let r = e.http.get(&url).header("authorization", e.master_auth(&u.email)).send().await.unwrap();
    need!(r.status() == StatusCode::OK, "C13", "download answered HTTP {}", r.status());
    need!(r.bytes().await.unwrap().as_ref() == body.as_slice(), "C13", "downloaded bytes differ from uploaded bytes");
    // Another user cannot read it.
    let v = e.user("blob2").await;
    let r = e.http.get(&url).header("authorization", e.master_auth(&v.email)).send().await.unwrap();
    need!(!r.status().is_success(), "C13", "another user could download {}'s blob", u.email);
}

/// C14: Email/import, Mailbox/set, custom keywords ($snoozed, $remind, $reminder) and hasKeyword queries.
#[tokio::test]
async fn c14_email_import_custom_keywords_and_has_keyword() {
    let e = engine_or_skip!();
    let u = e.user("kw").await;
    let msg = format!("From: a@elsewhere.test\r\nTo: {}\r\nSubject: kw-{}\r\nMessage-ID: <{}@kw.test>\r\nDate: Mon, 30 Nov 2026 10:00:00 +0000\r\n\r\nhi\r\n", u.email, uniq(), uniq());
    let blob = e.upload(&u, msg.as_bytes(), "message/rfc822").await["blobId"].as_str().unwrap().to_string();
    let r = e
        .as_user("C14", &u.email, &[CORE, MAIL], json!([
            ["Mailbox/set", {"accountId": u.account, "create": {"mb": {"name": "Snoozed", "parentId": null}}}, "m"],
            ["Mailbox/get", {"accountId": u.account, "properties": ["role", "name"]}, "mg"]
        ]))
        .await;
    let snoozed = r[0][1]["created"]["mb"]["id"].as_str().unwrap_or_else(|| broken("C14", format!("Mailbox/set create was refused: {}", r[0][1]))).to_string();
    let inbox = list(&r, 1).iter().find(|m| m["role"] == "inbox").unwrap()["id"].as_str().unwrap().to_string();
    let r = e
        .as_user("C14", &u.email, &[CORE, MAIL], json!([["Email/import", {"accountId": u.account, "emails": {"i": {
            "blobId": blob, "mailboxIds": {inbox.clone(): true}, "keywords": {"$seen": true, "$snoozed": true, "$remind": true, "$reminder": true}, "receivedAt": "2026-11-30T10:00:00Z"}}}, "i"]]))
        .await;
    let id = r[0][1]["created"]["i"]["id"].as_str().unwrap_or_else(|| broken("C14", format!("Email/import was refused (custom keywords?): {}", r[0][1]))).to_string();
    for kw in ["$snoozed", "$remind", "$reminder"] {
        let r = e.as_user("C14", &u.email, &[CORE, MAIL], json!([["Email/query", {"accountId": u.account, "filter": {"hasKeyword": kw}}, "q"]])).await;
        need!(r[0][1]["ids"].as_array().is_some_and(|a| a.iter().any(|i| i == id.as_str())), "C14", "Email/query hasKeyword {kw} does not find the imported message: {}", r[0][1]);
    }
    // Move it between mailboxes and change a keyword with patch paths, as the snooze worker does.
    let r = e
        .as_user("C14", &u.email, &[CORE, MAIL], json!([
            ["Email/set", {"accountId": u.account, "update": {id.clone(): {format!("mailboxIds/{inbox}"): null, format!("mailboxIds/{snoozed}"): true, "keywords/$snoozed": null}}}, "s"],
            ["Email/get", {"accountId": u.account, "ids": [id], "properties": ["mailboxIds", "keywords"]}, "g"]
        ]))
        .await;
    need!(r[0][1]["updated"].get(&id).is_some(), "C14", "Email/set patch of mailboxIds/keywords was refused: {}", r[0][1]);
    let m = &list(&r, 1)[0];
    need!(m["mailboxIds"][&snoozed] == true && m["mailboxIds"].get(&inbox).is_none() && m["keywords"].get("$snoozed").is_none() && m["keywords"]["$remind"] == true, "C14", "the patched message has the wrong state: {m}");
}

/// C12: send, scheduled send (HOLDFOR), cancel, local delivery; the submission-record cleanup the gateway does.
#[tokio::test]
async fn c12_submission_delivery_hold_cancel_and_cleanup() {
    let e = engine_or_skip!();
    let (a, b) = (e.user("subA").await, e.user("subB").await);

    // Plain send delivers locally.
    let s1 = format!("plain-{}", uniq());
    let sub = e.send(&a, &b.email, &s1, "now", None).await;
    need!(sub["created"]["s"]["undoStatus"].is_string(), "C12", "EmailSubmission/set create returns no undoStatus: {sub}");
    let got = e.wait_mail(&b, &s1, &["subject", "from"]).await;
    need!(got["from"][0]["email"] == a.email.as_str(), "C12", "delivered mail has the wrong From: {got}");

    // A held send is `pending` with a sendAt in the future and is NOT delivered.
    let s2 = format!("held-{}", uniq());
    e.send(&a, &b.email, &s2, "later", Some(json!({"HOLDFOR": "3600"}))).await;
    let r = e
        .as_user("C12", &a.email, &[CORE, MAIL, SUBMISSION], json!([
            ["EmailSubmission/query", {"accountId": a.account}, "q"],
            ["EmailSubmission/get", {"accountId": a.account, "#ids": {"resultOf": "q", "name": "EmailSubmission/query", "path": "/ids"}, "properties": ["emailId", "sendAt", "undoStatus"]}, "g"]
        ]))
        .await;
    let held = list(&r, 1).iter().find(|s| s["undoStatus"] == "pending").unwrap_or_else(|| broken("C12", format!("a HOLDFOR send is not pending: {}", r[1][1]))).clone();
    let send_at = time::OffsetDateTime::parse(held["sendAt"].as_str().unwrap(), &time::format_description::well_known::Rfc3339).unwrap();
    need!(send_at > time::OffsetDateTime::now_utc() + time::Duration::minutes(30), "C12", "a HOLDFOR 3600 send has sendAt {} (want about an hour from now)", held["sendAt"]);
    tokio::time::sleep(Duration::from_secs(2)).await;
    let r = e.as_user("C12", &b.email, &[CORE, MAIL], json!([["Email/query", {"accountId": b.account, "filter": {"subject": s2}}, "q"]])).await;
    need!(r[0][1]["ids"].as_array().unwrap().is_empty(), "C12", "a message held for an hour was delivered immediately");
    // Cancel: undoStatus -> canceled.
    let hid = held["id"].as_str().unwrap().to_string();
    let r = e.as_user("C12", &a.email, &[CORE, MAIL, SUBMISSION], json!([["EmailSubmission/set", {"accountId": a.account, "update": {hid.clone(): {"undoStatus": "canceled"}}}, "u"]])).await;
    need!(r[0][1]["updated"].get(&hid).is_some(), "C12", "cancelling a held send was refused: {}", r[0][1]);
    let r = e.as_user("C12", &a.email, &[CORE, MAIL, SUBMISSION], json!([["EmailSubmission/get", {"accountId": a.account, "ids": [hid], "properties": ["undoStatus"]}, "g"]])).await;
    need!(list(&r, 0)[0]["undoStatus"] == "canceled", "C12", "the cancelled send is {} (want canceled)", list(&r, 0)[0]["undoStatus"]);

    // The gateway clears submission records before system mail because the engine caps them. Assert what is
    // true today (no cap below 40 records, and query + back-referenced destroy empties the list).
    for i in 0..40 {
        e.send(&a, &b.email, &format!("bulk{i}-{}", uniq()), "x", None).await;
    }
    let r = e
        .as_user("C12", &a.email, &[CORE, MAIL, SUBMISSION], json!([
            ["EmailSubmission/query", {"accountId": a.account}, "q"],
            ["EmailSubmission/set", {"accountId": a.account, "#destroy": {"resultOf": "q", "name": "EmailSubmission/query", "path": "/ids"}}, "d"],
            ["EmailSubmission/query", {"accountId": a.account}, "q2"]
        ]))
        .await;
    need!(r[0][1]["ids"].as_array().unwrap().len() >= 40, "C12", "QUIRK CHANGED: only {} submission records are kept after 41 sends (the engine now caps them lower than the gateway assumes)", r[0][1]["ids"].as_array().unwrap().len());
    need!(r[1][1]["destroyed"].as_array().is_some_and(|a| a.len() >= 40), "C12", "query + back-referenced destroy of submissions did not destroy them: {}", r[1][1]);
    need!(r[2][1]["ids"].as_array().unwrap().is_empty(), "C12", "submission records remain after destroying them all");
}

/// C1, B5: the concurrent-request limit. The app queues at 4; asserts how the engine answers the 5th.
/// Deterministic: four requests are held open by sending only part of their body.
#[tokio::test]
async fn c1_b5_concurrency_limit_behaviour() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let e = engine_or_skip!();
    let u = e.user("conc").await;
    let host = e.url.trim_start_matches("http://").to_string();
    let body = json!({"using": [CORE, MAIL], "methodCalls": [["Mailbox/get", {"accountId": u.account}, "m"]]}).to_string();
    let auth = e.master_auth(&u.email);
    let head = format!("POST /jmap/ HTTP/1.1\r\nHost: {host}\r\nauthorization: {auth}\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len());
    let open = |full: bool| {
        let (host, head, body) = (host.clone(), head.clone(), body.clone());
        async move {
            let mut c = tokio::net::TcpStream::connect(&host).await.unwrap();
            c.write_all(head.as_bytes()).await.unwrap();
            c.write_all(if full { body.as_bytes() } else { &body.as_bytes()[..10] }).await.unwrap();
            c
        }
    };
    let mut held = Vec::new();
    for _ in 0..3 {
        held.push(open(false).await);
    }
    tokio::time::sleep(Duration::from_millis(800)).await;
    let mut c = open(true).await;
    let mut out = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(10), c.read_to_end(&mut out)).await;
    let text = String::from_utf8_lossy(&out).to_string();
    need!(text.starts_with("HTTP/1.1 200"), "C1", "with 3 requests in flight a 4th was refused: {}", text.lines().next().unwrap_or(""));

    held.push(open(false).await);
    tokio::time::sleep(Duration::from_millis(800)).await;
    let mut c = open(true).await;
    let mut out = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(10), c.read_to_end(&mut out)).await;
    let text = String::from_utf8_lossy(&out).to_string();
    let status = text.lines().next().unwrap_or("").to_string();
    need!(!status.starts_with("HTTP/1.1 200"), "C1", "the engine no longer enforces maxConcurrentRequests: a request with 4 others in flight was served. The web app's queue of 4 is not backed by the server");
    // Today: HTTP 400 with the RFC 8620 error `urn:ietf:params:jmap:error:limit` / limit `maxConcurrentRequests`, and a
    // `ratelimit-policy` header. The web client retries on 429 (jmap.ts, calendar/api.ts, MailApp.tsx) and must also
    // handle this form if the engine ever sends it to a client that exceeds 4.
    let is_limit = status.starts_with("HTTP/1.1 400") && text.contains("urn:ietf:params:jmap:error:limit") && text.contains("maxConcurrentRequests");
    need!(is_limit || status.starts_with("HTTP/1.1 429"), "C1/B5", "an over-limit request now answers `{status}` (was 400 with urn:ietf:params:jmap:error:limit). Body: {text}");
    need!(status.starts_with("HTTP/1.1 429") || text.to_ascii_lowercase().contains("ratelimit-policy"), "C1", "the over-limit answer lost its ratelimit-policy header");

    // Releasing the held requests frees the slots.
    drop(held);
    tokio::time::sleep(Duration::from_millis(800)).await;
    let (st, _) = e.rpc_raw(&auth, &[CORE, MAIL], json!([["Mailbox/get", {"accountId": u.account}, "m"]])).await;
    need!(st == StatusCode::OK, "C1", "after the held requests closed the account still answers HTTP {st}");
}

/// C11: JMAP push over EventSource: a state change is announced on the stream.
#[tokio::test]
async fn c11_event_source_pushes_state_changes() {
    use futures_util::StreamExt;
    let e = engine_or_skip!();
    let u = e.user("push").await;
    let auth = e.master_auth(&u.email);
    let (_, s) = e.get(&auth, "/jmap/session").await;
    // The session advertises the engine's own hostname; use the reachable base URL with the same path.
    let tmpl = s["eventSourceUrl"].as_str().unwrap();
    let path = &tmpl[tmpl.find("/jmap/").unwrap()..];
    let path = path.replace("{types}", "*").replace("{closeafter}", "no").replace("{ping}", "0");
    let resp = e.http.get(format!("{}{path}", e.url)).header("authorization", &auth).header("accept", "text/event-stream").send().await.unwrap();
    need!(resp.status() == StatusCode::OK, "C11", "the EventSource endpoint answers HTTP {}", resp.status());
    let ct = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    need!(ct.starts_with("text/event-stream"), "C11", "EventSource content-type is {ct:?}");
    let mut stream = resp.bytes_stream();
    // Cause a change shortly after the stream is open.
    let (e2, u2) = (Engine { url: e.url.clone(), admin: e.admin.clone(), http: e.http.clone() }, User { id: u.id.clone(), email: u.email.clone(), password: u.password.clone(), account: u.account.clone() });
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(800)).await;
        e2.as_user("C11", &u2.email, &[CORE, MAIL], json!([["Mailbox/set", {"accountId": u2.account, "create": {"m": {"name": "Pushed", "parentId": null}}}, "m"]])).await;
    });
    let mut seen = String::new();
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(20) {
        if let Ok(Some(Ok(chunk))) = tokio::time::timeout(Duration::from_secs(5), stream.next()).await {
            seen.push_str(&String::from_utf8_lossy(&chunk));
        }
        if seen.contains("event: state") && seen.contains("Mailbox") {
            return;
        }
    }
    broken("C11", format!("no `event: state` for Mailbox arrived on the push stream within 20 s after a change. Stream said: {seen:?}"));
}

/// C9: JMAP for Sieve plus the vacation/`managed` single-active-script interplay, and rules applied at delivery.
#[tokio::test]
async fn c9_sieve_validate_activate_and_managed_vacation_script() {
    let e = engine_or_skip!();
    let (u, sender) = (e.user("sieve").await, e.user("sieveS").await);
    let using = [CORE, SIEVE];
    let script = "require [\"fileinto\", \"mailbox\"];\nif header :contains \"subject\" \"invoice\" {\n  fileinto :create \"Billing\";\n}\n";
    let up = e.upload(&u, script.as_bytes(), "application/sieve").await["blobId"].as_str().unwrap().to_string();
    let r = e.as_user("C9", &u.email, &using, json!([["SieveScript/validate", {"accountId": u.account, "blobId": up}, "v"]])).await;
    need!(r[0][1]["error"].is_null(), "C9", "a valid script is rejected by SieveScript/validate: {}", r[0][1]);
    let bad = e.upload(&u, b"this is not sieve {", "application/sieve").await["blobId"].as_str().unwrap().to_string();
    let r = e.as_user("C9", &u.email, &using, json!([["SieveScript/validate", {"accountId": u.account, "blobId": bad}, "v"]])).await;
    need!(r[0][1]["error"].is_object(), "C9", "an invalid script is accepted by SieveScript/validate (the editor shows `error.description`): {}", r[0][1]);

    // Create + activate in one call, as the app does (onSuccessActivateScript with a creation reference).
    let r = e.as_user("C9", &u.email, &using, json!([["SieveScript/set", {"accountId": u.account, "create": {"s": {"name": "fllare", "blobId": up}}, "onSuccessActivateScript": "#s"}, "s"]])).await;
    let fid = r[0][1]["created"]["s"]["id"].as_str().unwrap_or_else(|| broken("C9", format!("creating the script was refused: {}", r[0][1]))).to_string();
    let active = |l: &[Value], name: &str| l.iter().find(|s| s["name"] == name).map(|s| s["isActive"] == true);
    let l = sieve_scripts(&e, &u).await;
    need!(active(&l, "fllare") == Some(true), "C9", "the activated script is not active: {l:?}");

    // The rule runs at delivery.
    let subj = format!("invoice {}", uniq());
    e.send(&sender, &u.email, &subj, "pay", None).await;
    let m = e.wait_mail(&u, &subj, &["mailboxIds"]).await;
    let r = e.as_user("C9", &u.email, &[CORE, MAIL], json!([["Mailbox/get", {"accountId": u.account, "ids": [m["mailboxIds"].as_object().unwrap().keys().next().unwrap()], "properties": ["name"]}, "g"]])).await;
    need!(list(&r, 0)[0]["name"] == "Billing", "C9", "the active script was not applied at delivery (message went to {})", list(&r, 0)[0]["name"]);

    // QUIRK the app works around: enabling a vacation response (JMAP VacationResponse) creates a script called
    // `managed` and makes IT the active one, so Compact's own script goes inactive; Compact re-activates its own.
    let r = e.as_user("C9", &u.email, &[CORE, VACATION], json!([["VacationResponse/set", {"accountId": u.account, "update": {"singleton": {"isEnabled": true, "subject": "Away", "textBody": "Back soon"}}}, "v"]])).await;
    need!(r[0][1]["updated"].is_object(), "C9", "VacationResponse/set on `singleton` was refused: {}", r[0][1]);
    let l = sieve_scripts(&e, &u).await;
    need!(l.iter().any(|s| s["name"] == "managed"), "C9", "QUIRK CHANGED: enabling a vacation no longer creates a Sieve script named \"managed\" (scripts: {l:?}). rules.ts/mailjobs.rs special-case this name");
    need!(active(&l, "managed") == Some(true) && active(&l, "fllare") == Some(false), "C9", "QUIRK CHANGED: after enabling a vacation the active script is not exclusively `managed` (scripts: {l:?}). repair_rules assumes Compact's script gets deactivated");
    // The repair: activate Compact's script again; `managed` is included by it (`include :personal :optional "managed"`).
    let r = e.as_user("C9", &u.email, &using, json!([["SieveScript/set", {"accountId": u.account, "onSuccessActivateScript": fid}, "s"]])).await;
    need!(r[0][1]["updated"].is_object() || r[0][1]["newState"].is_string(), "C9", "re-activating the Compact script was refused: {}", r[0][1]);
    let l = sieve_scripts(&e, &u).await;
    need!(active(&l, "fllare") == Some(true) && active(&l, "managed") == Some(false), "C9", "after re-activation exactly one script (fllare) must be active: {l:?}");
    // Include of the managed script must still compile (the app's script uses it).
    let inc = e.upload(&u, b"require [\"fileinto\", \"mailbox\", \"include\"];\ninclude :personal :optional \"managed\";\nif header :contains \"subject\" \"invoice\" { fileinto :create \"Billing\"; }\n", "application/sieve").await["blobId"].as_str().unwrap().to_string();
    let r = e.as_user("C9", &u.email, &using, json!([["SieveScript/set", {"accountId": u.account, "update": {fid.clone(): {"blobId": inc}}, "onSuccessActivateScript": fid}, "s"]])).await;
    need!(r[0][1]["notUpdated"].is_null(), "C9", "a script with `include :personal :optional \"managed\"` is refused: {}", r[0][1]);
}

/// C2, C4, C5: calendars, event CRUD, and the recurrenceRules property-list quirk.
#[tokio::test]
async fn c2_c4_c5_calendar_events_and_recurrence_quirk() {
    let e = engine_or_skip!();
    let u = e.user("cal").await;
    let using = [CORE, CALENDARS];
    let r = e.as_user("C2", &u.email, &using, json!([["Calendar/get", {"accountId": u.account, "properties": ["name", "isDefault", "isVisible", "sortOrder", "myRights"]}, "c"]])).await;
    let cals = list(&r, 0);
    let def = cals.iter().find(|c| c["isDefault"] == true).unwrap_or_else(|| broken("C2", format!("a new account has no default calendar: {}", r[0][1])));
    // C5: the default calendar name the UI rewrites to "My calendar".
    let name = def["name"].as_str().unwrap_or("");
    need!(name.starts_with("Stalwart Calendar"), "C5", "QUIRK CHANGED: the default calendar is now named {name:?} (was \"Stalwart Calendar (user@domain)\"; calendar/model.ts rewrites that prefix)");
    let cid = def["id"].as_str().unwrap().to_string();

    // Create a recurring event, read it back whole and with a properties list.
    let r = e
        .as_user("C4", &u.email, &using, json!([["CalendarEvent/set", {"accountId": u.account, "create": {"n": {
            "@type": "Event", "calendarIds": {cid.clone(): true}, "title": "Standup", "start": "2026-12-07T09:00:00", "timeZone": "Etc/UTC", "duration": "PT30M",
            "recurrenceRules": [{"@type": "RecurrenceRule", "frequency": "weekly", "count": 4, "byDay": [{"@type": "NDay", "day": "mo"}]}]}}}, "s"]]))
        .await;
    let id = r[0][1]["created"]["n"]["id"].as_str().unwrap_or_else(|| broken("C2", format!("CalendarEvent/set create was refused: {}", r[0][1]))).to_string();
    let r = e.as_user("C4", &u.email, &using, json!([["CalendarEvent/get", {"accountId": u.account, "ids": [id]}, "g"]])).await;
    let whole = &list(&r, 0)[0];
    need!(whole["recurrenceRules"][0]["frequency"] == "weekly" && whole["recurrenceRules"][0]["count"] == 4, "C4", "a whole CalendarEvent/get lost recurrenceRules: {whole}");
    need!(whole["title"] == "Standup" && whole["start"] == "2026-12-07T09:00:00" && whole["duration"] == "PT30M", "C2", "event fields changed shape: {whole}");
    let r = e.as_user("C4", &u.email, &using, json!([["CalendarEvent/get", {"accountId": u.account, "ids": [id], "properties": ["title", "start", "recurrenceRules"]}, "g"]])).await;
    let partial = &list(&r, 0)[0];
    need!(partial["title"] == "Standup", "C4", "CalendarEvent/get with properties lost the title: {partial}");
    need!(partial.get("recurrenceRules").is_none_or(Value::is_null), "C4", "QUIRK CHANGED: CalendarEvent/get with a `properties` list now returns recurrenceRules ({}). calendar/api.ts fetches events whole because it used to drop them; the workaround can be reviewed", partial["recurrenceRules"]);

    // Query by time range finds the series member in its window; patch a field; destroy.
    let r = e.as_user("C2", &u.email, &using, json!([["CalendarEvent/query", {"accountId": u.account, "filter": {"after": "2026-12-07T00:00:00Z", "before": "2026-12-08T00:00:00Z"}}, "q"]])).await;
    need!(r[0][1]["ids"].as_array().is_some_and(|a| a.iter().any(|i| i == id.as_str())), "C2", "CalendarEvent/query by after/before does not find the event: {}", r[0][1]);
    let r = e.as_user("C2", &u.email, &using, json!([["CalendarEvent/set", {"accountId": u.account, "update": {id.clone(): {"title": "Standup 2", "start": "2026-12-07T10:00:00"}}}, "s"]])).await;
    need!(r[0][1]["updated"].get(&id).is_some(), "C2", "patching an event was refused: {}", r[0][1]);
    let r = e.as_user("C2", &u.email, &using, json!([["CalendarEvent/set", {"accountId": u.account, "destroy": [id]}, "s"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| !a.is_empty()), "C2", "destroying an event was refused: {}", r[0][1]);

    // CalendarEvent/parse: an iCalendar blob becomes JSCalendar (used by the importer).
    let ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//t//t//EN\r\nBEGIN:VEVENT\r\nUID:parse-1@contract.test\r\nDTSTAMP:20261201T000000Z\r\nDTSTART:20261210T100000Z\r\nDTEND:20261210T110000Z\r\nSUMMARY:Parsed\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    let blob = e.upload(&u, ics.as_bytes(), "text/calendar").await["blobId"].as_str().unwrap().to_string();
    let r = e.as_user("C2", &u.email, &[CORE, CALENDARS, CALENDARS_PARSE], json!([["CalendarEvent/parse", {"accountId": u.account, "blobIds": [blob]}, "p"]])).await;
    need!(r[0][1]["parsed"][&blob][0]["title"] == "Parsed" || r[0][1]["parsed"][&blob]["title"] == "Parsed" || r[0][1]["parsed"].to_string().contains("Parsed"), "C2", "CalendarEvent/parse did not return the parsed event: {}", r[0][1]);
}

/// C3, C6: server-side iTIP. `sendSchedulingMessages: true` mails REQUEST/REPLY/CANCEL and the invitee's calendar gets the event.
#[tokio::test]
async fn c3_c6_scheduling_itip_request_reply_cancel() {
    let e = engine_or_skip!();
    let (org, guest) = (e.user("org").await, e.user("guest").await);
    let using = [CORE, CALENDARS];
    let cid = default_calendar(&e, &org).await;
    let uid = format!("itip-{}@contract.test", uniq());
    let r = e
        .as_user("C3", &org.email, &using, json!([["CalendarEvent/set", {"accountId": org.account, "sendSchedulingMessages": true, "create": {"n": {
            "@type": "Event", "uid": uid, "calendarIds": {cid.clone(): true}, "title": "Planning", "start": "2026-12-09T14:00:00", "timeZone": "Etc/UTC", "duration": "PT1H",
            "organizerCalendarAddress": format!("mailto:{}", org.email),
            "participants": {
                "me": {"@type": "Participant", "calendarAddress": format!("mailto:{}", org.email), "roles": {"owner": true, "attendee": true}, "participationStatus": "accepted", "kind": "individual"},
                "g1": {"@type": "Participant", "calendarAddress": format!("mailto:{}", guest.email), "roles": {"attendee": true}, "participationStatus": "needs-action", "expectReply": true, "kind": "individual"}
            }}}}, "s"]]))
        .await;
    let oid = r[0][1]["created"]["n"]["id"].as_str().unwrap_or_else(|| broken("C3", format!("creating an event with participants was refused: {}", r[0][1]))).to_string();

    // REQUEST: an iMIP mail with a text/calendar part reaches the guest, and the event lands in their calendar.
    let m = e.wait_mail(&guest, "Planning", &["subject", "bodyStructure"]).await;
    let _ = m;
    let methods = itip_methods(&e, &guest, "Planning").await;
    need!(methods.iter().any(|m| m == "REQUEST"), "C3", "the invitation mail carries no text/calendar part with METHOD:REQUEST (found {methods:?})");
    let t = Instant::now();
    let gev = loop {
        let r = e.as_user("C3", &guest.email, &using, json!([["CalendarEvent/query", {"accountId": guest.account, "filter": {"uid": uid}}, "q"], ["CalendarEvent/get", {"accountId": guest.account, "#ids": {"resultOf": "q", "name": "CalendarEvent/query", "path": "/ids"}}, "g"]])).await;
        if let Some(ev) = list(&r, 1).first() {
            break ev.clone();
        }
        need!(t.elapsed() < Duration::from_secs(30), "C3", "the invited internal user never got the event in their own calendar (query by uid)");
        tokio::time::sleep(Duration::from_millis(500)).await;
    };
    let gkey = gev["participants"].as_object().unwrap().iter().find(|(_, p)| p["calendarAddress"].as_str().is_some_and(|a| a.eq_ignore_ascii_case(&format!("mailto:{}", guest.email)))).map(|(k, _)| k.clone()).unwrap_or_else(|| broken("C6", format!("the guest's copy has no participant with calendarAddress mailto:{}: {}", guest.email, gev["participants"])));

    // REPLY: the guest accepts with sendSchedulingMessages; the organiser gets a REPLY mail and their copy updates.
    let r = e.as_user("C3", &guest.email, &using, json!([["CalendarEvent/set", {"accountId": guest.account, "sendSchedulingMessages": true, "update": {gev["id"].as_str().unwrap(): {format!("participants/{gkey}/participationStatus"): "accepted"}}}, "s"]])).await;
    need!(r[0][1]["updated"].is_object(), "C3", "RSVP (patch participants/<k>/participationStatus) was refused: {}", r[0][1]);
    let t = Instant::now();
    loop {
        let r = e.as_user("C3", &org.email, &using, json!([["CalendarEvent/get", {"accountId": org.account, "ids": [oid]}, "g"]])).await;
        let st = &list(&r, 0)[0]["participants"];
        if st.as_object().is_some_and(|p| p.values().any(|x| x["calendarAddress"].as_str().is_some_and(|a| a.eq_ignore_ascii_case(&format!("mailto:{}", guest.email))) && x["participationStatus"] == "accepted")) {
            break;
        }
        need!(t.elapsed() < Duration::from_secs(30), "C3", "the organiser's copy never shows the guest as accepted after a REPLY: {st}");
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    let t = Instant::now();
    loop {
        let methods = itip_methods(&e, &org, "Planning").await;
        if methods.iter().any(|m| m == "REPLY") {
            break;
        }
        need!(t.elapsed() < Duration::from_secs(20), "C3", "the organiser got no mail with METHOD:REPLY after the guest accepted (found {methods:?})");
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    // Without the flag nothing is mailed (the importer relies on this): a second event, no sendSchedulingMessages.
    let quiet_uid = format!("quiet-{}@contract.test", uniq());
    let r = e
        .as_user("C3", &org.email, &using, json!([["CalendarEvent/set", {"accountId": org.account, "create": {"q": {
            "@type": "Event", "uid": quiet_uid, "calendarIds": {cid.clone(): true}, "title": "QuietEvent", "start": "2026-12-09T16:00:00", "timeZone": "Etc/UTC", "duration": "PT1H",
            "organizerCalendarAddress": format!("mailto:{}", org.email),
            "participants": {"me": {"@type": "Participant", "calendarAddress": format!("mailto:{}", org.email), "roles": {"owner": true, "attendee": true}, "participationStatus": "accepted"},
                "g1": {"@type": "Participant", "calendarAddress": format!("mailto:{}", guest.email), "roles": {"attendee": true}, "participationStatus": "needs-action", "expectReply": true}}}}}, "s"]]))
        .await;
    need!(r[0][1]["created"]["q"]["id"].is_string(), "C3", "creating the quiet event was refused: {}", r[0][1]);
    tokio::time::sleep(Duration::from_secs(4)).await;
    let r = e.as_user("C3", &guest.email, &[CORE, MAIL], json!([["Email/query", {"accountId": guest.account, "filter": {"subject": "QuietEvent"}}, "q"]])).await;
    need!(r[0][1]["ids"].as_array().unwrap().is_empty(), "C3", "an invitation was mailed although sendSchedulingMessages was not set");

    // CANCEL: deleting with the flag mails a cancellation.
    let r = e.as_user("C3", &org.email, &using, json!([["CalendarEvent/set", {"accountId": org.account, "sendSchedulingMessages": true, "destroy": [oid]}, "s"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| !a.is_empty()), "C3", "destroying an organised event was refused: {}", r[0][1]);
    let t = Instant::now();
    loop {
        if itip_methods(&e, &guest, "Planning").await.iter().any(|m| m == "CANCEL") {
            break;
        }
        need!(t.elapsed() < Duration::from_secs(30), "C3", "no METHOD:CANCEL mail reached the guest after the organiser deleted the event");
        tokio::time::sleep(Duration::from_millis(500)).await;
    }

    // C3 external: an event with an attendee outside the server is accepted (the iMIP mail goes to the outbound queue;
    // whether it is still queued is timing-dependent, so only the acceptance is asserted). Unresolvable domains such
    // as `.invalid` are refused with noSupportedScheduleMethods, hence example.org.
    let r = e
        .as_user("C3", &org.email, &using, json!([["CalendarEvent/set", {"accountId": org.account, "sendSchedulingMessages": true, "create": {"x": {
            "@type": "Event", "uid": format!("ext-{}@contract.test", uniq()), "calendarIds": {cid.clone(): true}, "title": "External", "start": "2026-12-11T10:00:00", "timeZone": "Etc/UTC", "duration": "PT1H",
            "organizerCalendarAddress": format!("mailto:{}", org.email),
            "participants": {"me": {"@type": "Participant", "calendarAddress": format!("mailto:{}", org.email), "roles": {"owner": true, "attendee": true}, "participationStatus": "accepted"},
                "g1": {"@type": "Participant", "calendarAddress": "mailto:someone@example.org", "roles": {"attendee": true}, "participationStatus": "needs-action", "expectReply": true}}}}}, "s"]]))
        .await;
    need!(r[0][1]["created"]["x"]["id"].is_string(), "C3", "an event with an external attendee was refused: {}", r[0][1]);
}

/// C8: JMAP Contacts (RFC 9610): address book, card CRUD, ContactCard/parse.
#[tokio::test]
async fn c8_contacts_cards_and_parse() {
    let e = engine_or_skip!();
    let u = e.user("con").await;
    let using = [CORE, CONTACTS];
    let r = e.as_user("C8", &u.email, &using, json!([["AddressBook/get", {"accountId": u.account}, "a"]])).await;
    let book = list(&r, 0).iter().find(|b| b["isDefault"] == true).unwrap_or_else(|| broken("C8", format!("a new account has no default address book: {}", r[0][1])))["id"].as_str().unwrap().to_string();
    let card = json!({"@type": "Card", "version": "1.0", "addressBookIds": {book.clone(): true},
        "name": {"@type": "Name", "full": "Ada Lovelace"},
        "emails": {"e1": {"@type": "EmailAddress", "address": "ada@analytical.test"}},
        "phones": {"p1": {"@type": "Phone", "number": "+1 555 0100"}}});
    let r = e.as_user("C8", &u.email, &using, json!([["ContactCard/set", {"accountId": u.account, "create": {"c": card}}, "s"]])).await;
    let id = r[0][1]["created"]["c"]["id"].as_str().unwrap_or_else(|| broken("C8", format!("ContactCard/set create (RFC 9610 shape) was refused: {}", r[0][1]))).to_string();
    let r = e.as_user("C8", &u.email, &using, json!([["ContactCard/query", {"accountId": u.account}, "q"], ["ContactCard/get", {"accountId": u.account, "#ids": {"resultOf": "q", "name": "ContactCard/query", "path": "/ids"}}, "g"]])).await;
    let c = list(&r, 1).iter().find(|c| c["id"] == id.as_str()).unwrap_or_else(|| broken("C8", "the new card is not returned by query + get"));
    need!(c["name"]["full"] == "Ada Lovelace" && c["emails"]["e1"]["address"] == "ada@analytical.test" && c["phones"]["p1"]["number"] == "+1 555 0100", "C8", "the card did not round-trip: {c}");
    need!(c["uid"].is_string(), "C8", "the server did not assign a uid: {c}");
    let r = e.as_user("C8", &u.email, &using, json!([["ContactCard/set", {"accountId": u.account, "update": {id.clone(): {"name/full": "Ada King", "emails/e1/address": "ada@king.test"}}}, "s"]])).await;
    need!(r[0][1]["updated"].get(&id).is_some(), "C8", "patching a card was refused: {}", r[0][1]);
    let r = e.as_user("C8", &u.email, &using, json!([["ContactCard/get", {"accountId": u.account, "ids": [id]}, "g"]])).await;
    need!(list(&r, 0)[0]["name"]["full"] == "Ada King" && list(&r, 0)[0]["emails"]["e1"]["address"] == "ada@king.test", "C8", "the card patch did not stick: {}", list(&r, 0)[0]);

    // ContactCard/parse: a vCard blob becomes a card (importer).
    let vcf = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Grace Hopper\r\nN:Hopper;Grace;;;\r\nEMAIL:grace@navy.test\r\nEND:VCARD\r\n";
    let blob = e.upload(&u, vcf.as_bytes(), "text/vcard").await["blobId"].as_str().unwrap().to_string();
    let r = e.as_user("C8", &u.email, &[CORE, CONTACTS, CONTACTS_PARSE], json!([["ContactCard/parse", {"accountId": u.account, "blobIds": [blob]}, "p"]])).await;
    need!(r[0][1]["parsed"].to_string().contains("Grace Hopper") && r[0][1]["parsed"].to_string().contains("grace@navy.test"), "C8", "ContactCard/parse did not return the parsed vCard: {}", r[0][1]);
    let r = e.as_user("C8", &u.email, &using, json!([["ContactCard/set", {"accountId": u.account, "destroy": [id]}, "s"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| !a.is_empty()), "C8", "destroying a card was refused: {}", r[0][1]);
}

/// C7: FileNode (draft) and its query quirks the Files app is written around.
#[tokio::test]
async fn c7_filenode_crud_and_query_quirks() {
    let e = engine_or_skip!();
    let u = e.user("files").await;
    let using = [CORE, FILENODE];
    let content = b"hello files, 0123456789".to_vec();
    let blob = e.upload(&u, &content, "text/plain").await["blobId"].as_str().unwrap().to_string();
    let r = e
        .as_user("C7", &u.email, &using, json!([
            ["FileNode/set", {"accountId": u.account, "create": {"d": {"@type": "Directory", "name": "Docs", "parentId": null}}}, "d"],
            ["FileNode/set", {"accountId": u.account, "create": {"f": {"@type": "File", "name": "a.txt", "parentId": "#d", "blobId": blob, "mediaType": "text/plain"}}}, "f"],
            ["FileNode/get", {"accountId": u.account, "ids": ["#f"], "properties": ["id", "parentId", "@type", "name", "created", "modified", "size", "blobId", "mediaType"]}, "g"]
        ]))
        .await;
    let dir = r[0][1]["created"]["d"]["id"].as_str().unwrap_or_else(|| broken("C7", format!("creating a Directory was refused: {}", r[0][1]))).to_string();
    need!(r[1][1]["created"]["f"]["id"].is_string(), "C7", "creating a File was refused: {}", r[1][1]);
    let f = &list(&r, 2)[0];
    need!(f["mediaType"] == "text/plain" && f["size"] == content.len() && f["parentId"] == dir.as_str() && f["@type"] == "File", "C7", "File properties changed (mediaType/size/parentId/@type): {f}");
    // Quirk: creating a file copies the blob, so its blobId differs from the upload's.
    need!(f["blobId"].as_str().is_some_and(|b| b != blob), "C7", "QUIRK CHANGED: the file node keeps the uploaded blobId ({}); Files app reads the node's own blobId after create", f["blobId"]);
    let fid = f["id"].as_str().unwrap().to_string();
    // Download returns the content.
    let url = format!("{}/jmap/download/{}/{}/a.txt?accept=text/plain", e.url, u.account, f["blobId"].as_str().unwrap());
    let body = e.http.get(&url).header("authorization", e.master_auth(&u.email)).send().await.unwrap().bytes().await.unwrap();
    need!(body.as_ref() == content.as_slice(), "C7", "the downloaded file differs from the uploaded bytes");

    // Quirk: query with parentId:null is rejected; the app lists everything with get ids:null instead.
    let (_, v) = e.rpc_raw(&e.master_auth(&u.email), &using, json!([["FileNode/query", {"accountId": u.account, "filter": {"parentId": null}}, "q"]])).await;
    need!(v["methodResponses"][0][0] == "error", "C7", "QUIRK CHANGED: FileNode/query with filter parentId:null is now accepted ({v}); Files app lists with get ids:null because it was rejected");
    let r = e.as_user("C7", &u.email, &using, json!([["FileNode/get", {"accountId": u.account, "ids": null, "properties": ["id", "parentId", "name"]}, "g"]])).await;
    let all = list(&r, 0);
    need!(all.len() == 2 && all.iter().any(|n| n["id"] == dir.as_str() && n["parentId"].is_null()), "C7", "FileNode/get ids:null no longer lists every node with parentId null at the root: {all:?}");
    // Quirk: the property is `mediaType`, not `type`.
    let (_, v) = e.rpc_raw(&e.master_auth(&u.email), &using, json!([["FileNode/set", {"accountId": u.account, "create": {"x": {"@type": "File", "name": "x.txt", "parentId": null, "blobId": blob, "type": "text/plain"}}}, "s"]])).await;
    need!(v["methodResponses"][0][1]["notCreated"]["x"]["type"] == "invalidProperties", "C7", "QUIRK CHANGED: a File created with `type` instead of `mediaType` is not rejected with invalidProperties: {v}");

    // Sibling names are unique; non-empty folders need onDestroyRemoveChildren; move; rename.
    let r = e.as_user("C7", &u.email, &using, json!([["FileNode/set", {"accountId": u.account, "create": {"f2": {"@type": "File", "name": "a.txt", "parentId": dir, "blobId": blob, "mediaType": "text/plain"}}}, "s"]])).await;
    need!(r[0][1]["notCreated"]["f2"]["type"] == "alreadyExists", "C7", "a duplicate sibling name is reported as {} (want alreadyExists; the app numbers the copy on this)", r[0][1]["notCreated"]["f2"]["type"]);
    let r = e.as_user("C7", &u.email, &using, json!([["FileNode/set", {"accountId": u.account, "destroy": [dir]}, "s"]])).await;
    need!(r[0][1]["notDestroyed"][&dir]["type"] == "nodeHasChildren", "C7", "destroying a non-empty folder answers {} (want nodeHasChildren)", r[0][1]["notDestroyed"][&dir]);
    let r = e.as_user("C7", &u.email, &using, json!([["FileNode/set", {"accountId": u.account, "update": {fid.clone(): {"parentId": null, "name": "b.txt"}}}, "s"]])).await;
    need!(r[0][1]["updated"].get(&fid).is_some(), "C7", "moving/renaming a file was refused: {}", r[0][1]);
    let r = e.as_user("C7", &u.email, &using, json!([["FileNode/set", {"accountId": u.account, "destroy": [dir, fid], "onDestroyRemoveChildren": true}, "s"]])).await;
    need!(r[0][1]["destroyed"].as_array().is_some_and(|a| a.len() == 2), "C7", "destroying with onDestroyRemoveChildren failed: {}", r[0][1]);
}

/* ======================= D: operations ======================= */

/// D3: a physical copy of the data directory (what scripts/backup.sh keeps) opens in a throwaway engine and `--export` reads it.
/// Needs to stop the engine, so it runs on its own after the rest: `scripts/engine_contract.sh` does that.
/// Not part of the default parallel run (skipped unless FLLARE_ENGINE_CONTRACT_EXPORT=1).
#[tokio::test]
async fn d3_export_readable_from_a_physical_copy() {
    let e = engine_or_skip!();
    if std::env::var("FLLARE_ENGINE_CONTRACT_EXPORT").ok().as_deref() != Some("1") {
        eprintln!("skipped: the export test stops the engine; scripts/engine_contract.sh runs it last (FLLARE_ENGINE_CONTRACT_EXPORT=1)");
        return;
    }
    use std::process::Command;
    let container = std::env::var("FLLARE_ENGINE_CONTRACT_CONTAINER").expect("FLLARE_ENGINE_CONTRACT_CONTAINER");
    let image = std::env::var("FLLARE_ENGINE_CONTRACT_IMAGE").expect("FLLARE_ENGINE_CONTRACT_IMAGE");
    let etc = std::env::var("FLLARE_ENGINE_CONTRACT_ETC").expect("FLLARE_ENGINE_CONTRACT_ETC (host directory holding the engine's config.json)");
    // Put a recognisable message in the store first.
    let (a, b) = (e.user("exA").await, e.user("exB").await);
    let marker = format!("export-marker-{}", uniq());
    e.send(&a, &b.email, &marker, "marker body", None).await;
    e.wait_mail(&b, &marker, &["subject"]).await;

    let sh = |args: &[&str]| -> (bool, String) {
        let o = Command::new("docker").args(args).output().expect("docker is required for the export test");
        (o.status.success(), format!("{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr)))
    };
    // Pause like scripts/backup.sh does, copy the data directory out, unpause.
    let tmp = std::env::temp_dir().join(format!("fllare-export-{}", uniq()));
    let (data, out) = (tmp.join("data"), tmp.join("out"));
    std::fs::create_dir_all(&data).unwrap();
    std::fs::create_dir_all(&out).unwrap();
    let (ok, msg) = sh(&["pause", &container]);
    need!(ok, "D3", "cannot pause the engine container: {msg}");
    let (ok, msg) = sh(&["cp", &format!("{container}:/var/lib/stalwart/."), data.to_str().unwrap()]);
    let _ = sh(&["unpause", &container]);
    need!(ok, "D3", "cannot copy the data directory out of the engine: {msg}");
    // Export with a throwaway engine: the engine's own binary, as test_restore.sh/backup.sh do.
    let (ok, msg) = sh(&[
        "run", "--rm", "-v", &format!("{}:/var/lib/stalwart", data.display()), "-v", &format!("{}:/export", out.display()),
        "-v", &format!("{etc}:/etc/stalwart:ro"), "--entrypoint", "/usr/local/bin/stalwart", &image, "--config", "/etc/stalwart/config.json", "--export", "/export",
    ]);
    need!(ok, "D3", "`stalwart --export` failed on a copy of the data directory (the backup verification relies on it): {msg}");
    // The export is the engine's own key-value dump: `subspace_*` files, binary and compressed (a message cannot be
    // found by grepping it: that is the portability gap P3 closes). What we can assert: it produced the full set of
    // subspaces and real content (the blob/mail subspace is by far the largest and grows with stored mail).
    let mut names = Vec::new();
    let mut total = 0u64;
    let mut largest = 0u64;
    for ent in std::fs::read_dir(&out).unwrap().flatten() {
        let len = ent.metadata().map(|m| m.len()).unwrap_or(0);
        total += len;
        largest = largest.max(len);
        names.push(ent.file_name().to_string_lossy().to_string());
    }
    let subspaces = names.iter().filter(|n| n.starts_with("subspace_")).count();
    need!(subspaces >= 20, "D3", "`stalwart --export` wrote {subspaces} subspace_* files (was 23): the export layout changed: {names:?}");
    need!(total > 200_000 && largest > 100_000, "D3", "`stalwart --export` wrote only {total} bytes (largest file {largest}) for an engine that holds {marker}: the export no longer carries the mail data");
    let _ = std::fs::remove_dir_all(&tmp);
}
