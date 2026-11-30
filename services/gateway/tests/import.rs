//! Mail import: a scripted IMAP source (plain TCP, development mode) copied
//! into a mock of Stalwart's JMAP. Covers folder mapping, flags, dates, label
//! de-duplication, resume, "sync again", wrong passwords and the file imports.

use std::{
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{
    body::Bytes,
    extract::Path as AxPath,
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use fllare_gateway::{build_router, config::Config, AppState};
use serde_json::{json, Value};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
};

const PW: &str = "fllare-dev-1";
const SRC_PW: &str = "app-password-1234";

/* ---------------- scripted IMAP source ---------------- */

#[derive(Clone)]
struct Msg {
    uid: u64,
    flags: &'static str,
    date: &'static str,
    raw: String,
}

#[derive(Clone)]
struct Fold {
    name: &'static str,
    attrs: &'static str,
    msgs: Vec<Msg>,
}

type Src = Arc<Mutex<Vec<Fold>>>;

fn msg(uid: u64, id: &str, flags: &'static str, date: &'static str) -> Msg {
    Msg { uid, flags, date, raw: format!("Message-ID: <{id}@src.test>\r\nSubject: m{uid} {id}\r\nFrom: a@src.test\r\n\r\nbody {id}\r\n") }
}

async fn fake_imap(src: Src) -> u16 {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = l.local_addr().unwrap().port();
    tokio::spawn(async move {
        loop {
            let Ok((sock, _)) = l.accept().await else { return };
            let src = src.clone();
            tokio::spawn(async move {
                let (rd, mut wr) = sock.into_split();
                let mut rd = BufReader::new(rd);
                wr.write_all(b"* OK fake imap ready\r\n").await.unwrap();
                let mut sel: Option<usize> = None;
                let mut line = String::new();
                loop {
                    line.clear();
                    if rd.read_line(&mut line).await.unwrap_or(0) == 0 {
                        return;
                    }
                    let l = line.trim_end().to_string();
                    let (tag, cmd) = l.split_once(' ').unwrap_or((&l, ""));
                    let up = cmd.to_ascii_uppercase();
                    let folders = src.lock().unwrap().clone();
                    let mut out = String::new();
                    if up.starts_with("LOGIN") {
                        if cmd.contains(&format!("\"{SRC_PW}\"")) {
                            out.push_str(&format!("{tag} OK LOGIN done\r\n"));
                        } else {
                            out.push_str(&format!("{tag} NO [AUTHENTICATIONFAILED] Application-specific password required\r\n"));
                        }
                    } else if up.starts_with("LIST") {
                        for f in &folders {
                            out.push_str(&format!("* LIST ({}) \"/\" \"{}\"\r\n", f.attrs, f.name));
                        }
                        out.push_str(&format!("* LIST (\\Noselect \\HasChildren) \"/\" \"[Gmail]\"\r\n{tag} OK LIST done\r\n"));
                    } else if up.starts_with("EXAMINE") {
                        let name = cmd.split('"').nth(1).unwrap_or("");
                        match folders.iter().position(|f| f.name == name) {
                            Some(i) => {
                                sel = Some(i);
                                out.push_str(&format!("* {} EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n{tag} OK [READ-ONLY] done\r\n", folders[i].msgs.len()));
                            }
                            None => out.push_str(&format!("{tag} NO no such folder\r\n")),
                        }
                    } else if up.starts_with("UID SEARCH") {
                        let from: u64 = cmd.split("UID ").nth(2).and_then(|s| s.split(':').next()).and_then(|n| n.parse().ok()).unwrap_or(1);
                        let f = &folders[sel.unwrap()];
                        let mut hits: Vec<u64> = f.msgs.iter().map(|m| m.uid).filter(|u| *u >= from).collect();
                        // RFC 3501: "n:*" always includes the highest message, even when it is below n.
                        if hits.is_empty() {
                            hits.extend(f.msgs.last().map(|m| m.uid));
                        }
                        out.push_str(&format!("* SEARCH {}\r\n{tag} OK SEARCH done\r\n", hits.iter().map(u64::to_string).collect::<Vec<_>>().join(" ")));
                    } else if up.starts_with("UID FETCH") {
                        let set = cmd.split_whitespace().nth(2).unwrap_or("");
                        let headers_only = up.contains("HEADER.FIELDS");
                        let f = &folders[sel.unwrap()];
                        let mut resp: Vec<u8> = Vec::new();
                        for (i, u) in set.split(',').filter_map(|n| n.parse::<u64>().ok()).enumerate() {
                            if let Some(m) = f.msgs.iter().find(|m| m.uid == u) {
                                let body = if headers_only { m.raw.split("\r\n\r\n").next().unwrap().to_string() + "\r\n\r\n" } else { m.raw.clone() };
                                let what = if headers_only { "BODY[HEADER.FIELDS (MESSAGE-ID)]" } else { "BODY[]" };
                                resp.extend(format!("* {} FETCH (UID {} FLAGS ({}) INTERNALDATE \"{}\" {what} {{{}}}\r\n", i + 1, m.uid, m.flags, m.date, body.len()).as_bytes());
                                resp.extend(body.as_bytes());
                                resp.extend(b")\r\n");
                            }
                        }
                        wr.write_all(&resp).await.unwrap();
                        out.push_str(&format!("{tag} OK FETCH done\r\n"));
                    } else if up.starts_with("LOGOUT") {
                        out.push_str(&format!("* BYE\r\n{tag} OK bye\r\n"));
                        wr.write_all(out.as_bytes()).await.unwrap();
                        return;
                    } else {
                        out.push_str(&format!("{tag} BAD unknown\r\n"));
                    }
                    wr.write_all(out.as_bytes()).await.unwrap();
                }
            });
        }
    });
    port
}

/* ---------------- mock Stalwart ---------------- */

#[derive(Default)]
struct Jmap {
    blobs: Vec<(String, Vec<u8>)>,
    mailboxes: Vec<Value>,
    emails: Vec<Value>,
    contacts: Vec<Value>,
    events: Vec<Value>,
    refuse_next_import: bool,
    /// Answer uploads with a 500 once this many blobs exist (Stalwart going away mid-import).
    fail_uploads_from: Option<usize>,
}
type J = Arc<Mutex<Jmap>>;

async fn serve(app: Router) -> String {
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = l.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(l, app.into_make_service_with_connect_info::<SocketAddr>()).await.unwrap() });
    format!("http://{addr}")
}

fn basic(user: &str, pw: &str) -> String {
    format!("Basic {}", STANDARD.encode(format!("{user}:{pw}")))
}

fn handle(j: &mut Jmap, body: &Value) -> Value {
    let mut out = Vec::new();
    for call in body["methodCalls"].as_array().unwrap() {
        let (name, a, tag) = (call[0].as_str().unwrap(), &call[1], call[2].clone());
        let r = match name {
            "Mailbox/get" => json!({"list": j.mailboxes}),
            "Mailbox/set" => {
                let mut r = json!({});
                for (k, m) in a["create"].as_object().unwrap() {
                    let id = format!("mb{}", j.mailboxes.len() + 1);
                    let mut mb = m.clone();
                    mb["id"] = json!(id);
                    j.mailboxes.push(mb);
                    r["created"][k] = json!({"id": id});
                }
                r
            }
            "Email/import" => {
                let mut r = json!({});
                for (k, e) in a["emails"].as_object().unwrap() {
                    if std::mem::take(&mut j.refuse_next_import) {
                        r["notCreated"][k] = json!({"type": "invalidEmail", "description": "refused by the test"});
                        continue;
                    }
                    let blob = j.blobs.iter().find(|(b, _)| e["blobId"] == b.as_str()).map(|(_, d)| d.clone()).unwrap();
                    let id = format!("em{}", j.emails.len() + 1);
                    j.emails.push(json!({"id": id, "raw": String::from_utf8(blob).unwrap(), "mailboxIds": e["mailboxIds"], "keywords": e["keywords"], "receivedAt": e["receivedAt"]}));
                    r["created"][k] = json!({"id": id});
                }
                r
            }
            "Email/set" => {
                let mut r = json!({});
                for (id, patch) in a["update"].as_object().unwrap() {
                    let e = j.emails.iter_mut().find(|e| e["id"] == id.as_str()).unwrap();
                    for (path, v) in patch.as_object().unwrap() {
                        let mb = path.strip_prefix("mailboxIds/").unwrap();
                        e["mailboxIds"][mb] = v.clone();
                    }
                    r["updated"][id] = Value::Null;
                }
                r
            }
            "ContactCard/parse" | "CalendarEvent/parse" => {
                let b = a["blobIds"][0].as_str().unwrap();
                let text = String::from_utf8(j.blobs.iter().find(|(x, _)| x == b).unwrap().1.clone()).unwrap();
                if name == "ContactCard/parse" {
                    let cards: Vec<Value> = text.split("BEGIN:VCARD").skip(1).map(|c| {
                        let fn_ = c.lines().find_map(|l| l.strip_prefix("FN:")).unwrap_or("").trim().to_string();
                        let em = c.lines().find_map(|l| l.split_once(':').filter(|(k, _)| k.starts_with("EMAIL")).map(|(_, v)| v.trim().to_string()));
                        let mut card = json!({"@type": "Card", "version": "1.0", "name": {"full": fn_}, "vCard": {"x": 1}, "uid": null});
                        if let Some(e) = em {
                            card["emails"] = json!({"k1": {"address": e}});
                        }
                        card
                    }).collect();
                    json!({"parsed": {b: cards}})
                } else {
                    let evs: Vec<Value> = text.split("BEGIN:VEVENT").skip(1).map(|c| {
                        let uid = c.lines().find_map(|l| l.strip_prefix("UID:")).unwrap_or("").trim().to_string();
                        json!({"@type": "Event", "uid": uid, "title": c.lines().find_map(|l| l.strip_prefix("SUMMARY:")).unwrap_or("").trim(), "id": null, "calendarIds": null, "iCalendar": {"x": 1}})
                    }).collect();
                    json!({"parsed": {b: evs}})
                }
            }
            "x:Account/query" => json!({"ids": ["c", "d"]}),
            "x:Account/get" => json!({"list": [
                {"id": "c", "@type": "User", "emailAddress": "amara@fllare.test", "roles": {"@type": "User"}},
                {"id": "d", "@type": "User", "emailAddress": "kwame@fllare.test", "roles": {"@type": "User"}}]}),
            "AddressBook/get" => json!({"list": [{"id": "ab1", "isDefault": true}]}),
            "Calendar/get" => json!({"list": [{"id": "cal1", "isDefault": true}]}),
            "ContactCard/query" | "CalendarEvent/query" => json!({"ids": []}),
            "ContactCard/get" => json!({"list": j.contacts.iter().map(|c| json!({"id": "x", "emails": c["emails"]})).collect::<Vec<_>>()}),
            "CalendarEvent/get" => json!({"list": j.events.iter().map(|e| json!({"id": "x", "uid": e["uid"]})).collect::<Vec<_>>()}),
            "ContactCard/set" | "CalendarEvent/set" => {
                let mut r = json!({"created": {}});
                for (k, v) in a["create"].as_object().unwrap() {
                    if name == "ContactCard/set" { j.contacts.push(v.clone()) } else { assert_eq!(a["sendSchedulingMessages"], false); j.events.push(v.clone()) }
                    r["created"][k] = json!({"id": format!("n{k}")});
                }
                r
            }
            other => panic!("mock does not support {other}"),
        };
        out.push(json!([name, r, tag]));
    }
    json!({"methodResponses": out})
}

async fn mock_stalwart() -> (String, J) {
    let j: J = Arc::new(Mutex::new(Jmap::default()));
    let (j1, j2, j3) = (j.clone(), j.clone(), j.clone());
    let app = Router::new()
        .route("/jmap/session", get(move |h: HeaderMap| {
            let _ = &j1;
            async move {
                let a = h.get("authorization").and_then(|v| v.to_str().ok()).unwrap_or("");
                for u in ["amara@fllare.test", "kwame@fllare.test"] {
                    if a == basic(u, PW) {
                        return Json(json!({"username": u})).into_response();
                    }
                    if a == basic(&format!("{u}%admin"), "pw") {
                        return Json(json!({"username": u, "primaryAccounts": {"urn:ietf:params:jmap:mail": "acc1"}})).into_response();
                    }
                }
                StatusCode::UNAUTHORIZED.into_response()
            }
        }))
        .route("/jmap/upload/{acc}/", post(move |AxPath(_a): AxPath<String>, body: Bytes| {
            let j = j2.clone();
            async move {
                let mut j = j.lock().unwrap();
                if j.fail_uploads_from.is_some_and(|n| j.blobs.len() >= n) {
                    return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                }
                let id = format!("blob{}", j.blobs.len() + 1);
                j.blobs.push((id.clone(), body.to_vec()));
                Json(json!({"blobId": id})).into_response()
            }
        }))
        .route("/jmap/", post(move |Json(body): Json<Value>| {
            let j = j3.clone();
            async move { Json(handle(&mut j.lock().unwrap(), &body)) }
        }));
    (serve(app).await, j)
}

/* ---------------- harness ---------------- */

struct T {
    gw: String,
    j: J,
    src: Src,
    port: u16,
    http: reqwest::Client,
    cookie: String,
}

async fn setup() -> T {
    let (upstream, j) = mock_stalwart().await;
    let src: Src = Arc::new(Mutex::new(vec![
        Fold { name: "INBOX", attrs: "\\HasNoChildren", msgs: vec![msg(1, "one", "\\Seen \\Flagged", "17-Jul-2024 14:03:02 +0200"), msg(2, "two", "", "18-Jul-2024 09:00:00 +0000")] },
        Fold { name: "Sent Items", attrs: "\\Sent", msgs: vec![msg(1, "sent1", "\\Seen", "01-Jan-2024 10:00:00 +0000")] },
        Fold { name: "Clients/Acme", attrs: "", msgs: vec![msg(1, "acme1", "$Forwarded", "02-Feb-2024 10:00:00 +0000"), msg(2, "gone", "\\Deleted", "02-Feb-2024 11:00:00 +0000")] },
        // Gmail's All Mail holds every message once: "one" again (labelled), and "archived" that no label has.
        Fold { name: "[Gmail]/All Mail", attrs: "\\All", msgs: vec![msg(1, "one", "\\Seen", "17-Jul-2024 14:03:02 +0200"), msg(2, "archived", "\\Seen", "03-Mar-2024 10:00:00 +0000")] },
        Fold { name: "[Gmail]/Starred", attrs: "\\Flagged", msgs: vec![msg(1, "one", "\\Seen", "17-Jul-2024 14:03:02 +0200")] },
    ]));
    let port = fake_imap(src.clone()).await;
    let config = Config {
        stalwart_url: upstream,
        admin_user: "admin".into(),
        admin_password: "pw".into(),
        admin_token: None,
        web_dist: std::env::temp_dir().join("fllare-no-such-dist"),
        bind: "127.0.0.1:0".into(),
        cookie_secure: false,
        org_admins: fllare_gateway::config::parse_admins("amara@fllare.test"),
        audit_log: std::env::temp_dir().join(format!("fllare-audit-{}.log", fllare_gateway::session::new_id())),
        db_path: ":memory:".into(),
        secret_key: Some("test-secret-key-0123456789".into()),
        gateway_egress: Vec::new(),
        production: false,
        backup_marker: None,
    };
    let state = AppState::new(config).unwrap();
    let gw = serve(build_router(state)).await;
    let http = reqwest::Client::new();
    let r = http.post(format!("{gw}/api/v1/auth/login")).json(&json!({"email": "amara@fllare.test", "password": PW})).send().await.unwrap();
    let cookie = r.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_string();
    T { gw, j, src, port, http, cookie }
}

impl T {
    fn req(&self, m: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        self.http.request(m, format!("{}{path}", self.gw)).header("cookie", &self.cookie).header("x-fllare-request", "1")
    }
    async fn send(&self, b: reqwest::RequestBuilder) -> (u16, Value) {
        let r = b.send().await.unwrap();
        (r.status().as_u16(), r.json().await.unwrap_or(Value::Null))
    }
    fn source(&self, password: &str) -> Value {
        json!({"host": "127.0.0.1", "port": self.port, "security": "none", "username": "me@src.test", "password": password})
    }
    async fn wait_done(&self, id: &str, passes: i64) -> Value {
        for _ in 0..100 {
            let (_, v) = self.send(self.req(reqwest::Method::GET, &format!("/api/v1/import/jobs/{id}"))).await;
            if v["state"] == "failed" || (v["state"] == "complete" && v["passes"].as_i64() >= Some(passes)) {
                return v;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let (_, v) = self.send(self.req(reqwest::Method::GET, &format!("/api/v1/import/jobs/{id}"))).await;
        panic!("the import did not finish: {v}");
    }
    fn emails_in(&self, role_or_name: &str) -> Vec<Value> {
        let j = self.j.lock().unwrap();
        let mb = j.mailboxes.iter().find(|m| m["role"] == role_or_name || m["name"] == role_or_name).map(|m| m["id"].clone());
        j.emails.iter().filter(|e| mb.as_ref().is_some_and(|id| e["mailboxIds"][id.as_str().unwrap()] == true)).cloned().collect()
    }
}

/* ---------------- tests ---------------- */

#[tokio::test]
async fn copies_folders_flags_dates_and_dedupes_labels_then_syncs_only_what_is_new() {
    let t = setup().await;
    let (s, job) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/jobs").json(&t.source(SRC_PW))).await;
    assert_eq!(s, 201, "{job}");
    assert_eq!(job["target"], "amara@fllare.test");
    let id = job["id"].as_str().unwrap().to_string();
    assert!(!job.to_string().contains(SRC_PW), "the source password is never returned");
    let done = t.wait_done(&id, 1).await;
    assert_eq!(done["state"], "complete", "{done}");
    assert_eq!(done["progress"]["failed"], 0, "{done}");
    // Inbox: both messages, flags and original dates kept.
    let inbox = t.emails_in("inbox");
    let subjects: Vec<String> = inbox.iter().map(|e| e["raw"].as_str().unwrap().lines().nth(1).unwrap().to_string()).collect();
    assert_eq!(subjects, vec!["Subject: m1 one", "Subject: m2 two"]);
    assert_eq!(inbox[0]["keywords"], json!({"$seen": true, "$flagged": true}));
    assert_eq!(inbox[0]["receivedAt"], "2024-07-17T12:03:02Z", "INTERNALDATE converted to UTC");
    assert_eq!(inbox[1]["keywords"], json!({}));
    // Standard folders map to roles, custom ones keep their hierarchy.
    assert_eq!(t.emails_in("sent").len(), 1);
    let clients = {
        let j = t.j.lock().unwrap();
        let parent = j.mailboxes.iter().find(|m| m["name"] == "Clients").expect("Clients created").clone();
        let child = j.mailboxes.iter().find(|m| m["name"] == "Acme").expect("Acme created").clone();
        assert_eq!(child["parentId"], parent["id"]);
        child["id"].clone()
    };
    let acme: Vec<Value> = t.j.lock().unwrap().emails.iter().filter(|e| e["mailboxIds"][clients.as_str().unwrap()] == true).cloned().collect();
    assert_eq!(acme.len(), 1, "the \\Deleted message is not copied");
    assert_eq!(acme[0]["keywords"], json!({"$forwarded": true}));
    // All Mail: the labelled message was not downloaded twice; only the unlabelled one lands in Archive.
    let archive = t.emails_in("archive");
    assert_eq!(archive.len(), 1);
    assert!(archive[0]["raw"].as_str().unwrap().contains("archived"));
    let total = t.j.lock().unwrap().emails.len();
    assert_eq!(total, 5, "inbox 2, sent 1, acme 1, archive 1; Starred is a view and was skipped");
    assert_eq!(done["progress"]["imported"], 5);
    assert!(done["lastSyncAt"].is_string() && done["passes"] == 1);
    let names: Vec<&str> = done["folders"].as_array().unwrap().iter().map(|f| f["name"].as_str().unwrap()).collect();
    assert!(!names.contains(&"[Gmail]/Starred") && !names.contains(&"[Gmail]"), "{names:?}");

    // Sync again with nothing new: nothing is copied twice.
    let (s, _) = t.send(t.req(reqwest::Method::POST, &format!("/api/v1/import/jobs/{id}/sync"))).await;
    assert_eq!(s, 200);
    let again = t.wait_done(&id, 2).await;
    assert_eq!(again["progress"]["total"], 0, "{again}");
    assert_eq!(t.j.lock().unwrap().emails.len(), 5);

    // New mail arrives at the old provider; the catch-up pass copies only that.
    t.src.lock().unwrap()[0].msgs.push(msg(3, "three", "", "20-Jul-2024 09:00:00 +0000"));
    t.send(t.req(reqwest::Method::POST, &format!("/api/v1/import/jobs/{id}/sync"))).await;
    let third = t.wait_done(&id, 3).await;
    assert_eq!(third["progress"]["total"], 1, "{third}");
    assert_eq!(t.emails_in("inbox").len(), 3);
    assert_eq!(t.j.lock().unwrap().emails.len(), 6);
}

#[tokio::test]
async fn a_refused_message_is_counted_not_fatal_and_the_rest_continue() {
    let t = setup().await;
    t.j.lock().unwrap().refuse_next_import = true;
    let (_, job) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/jobs").json(&t.source(SRC_PW))).await;
    let done = t.wait_done(job["id"].as_str().unwrap(), 1).await;
    assert_eq!(done["state"], "complete");
    assert_eq!(done["progress"]["failed"], 1, "{done}");
    assert!(done["error"].as_str().unwrap().contains("refused"));
    assert_eq!(t.j.lock().unwrap().emails.len(), 4);
}

#[tokio::test]
async fn bad_credentials_and_bad_input_are_rejected_before_anything_is_queued() {
    let t = setup().await;
    let (s, e) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/jobs").json(&t.source("nope"))).await;
    assert_eq!((s, e["error"]["code"].as_str()), (422, Some("source_login_failed")), "{e}");
    assert!(e["error"]["message"].as_str().unwrap().contains("Application-specific password"), "the server's own words are shown");
    assert!(!e.to_string().contains("nope"));
    let (_, list) = t.send(t.req(reqwest::Method::GET, "/api/v1/import/jobs")).await;
    assert_eq!(list, json!([]));
    for (body, code) in [
        (json!({"host": "", "username": "u", "password": "p"}), "bad_host"),
        (json!({"host": "bad host!", "username": "u", "password": "p"}), "bad_host"),
        (json!({"host": "imap.x.test", "username": "", "password": "p"}), "bad_credentials"),
        (json!({"host": "imap.x.test", "username": "u", "password": "p", "security": "carrier-pigeon"}), "bad_security"),
    ] {
        let (s, e) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/jobs").json(&body)).await;
        assert_eq!((s, e["error"]["code"].as_str()), (422, Some(code)), "{body}");
    }
    let (s, _) = t.send(t.http.post(format!("{}/api/v1/import/jobs", t.gw)).json(&t.source(SRC_PW))).await;
    assert_eq!(s, 401, "needs a session");
}

#[tokio::test]
async fn the_test_endpoint_previews_what_would_be_copied() {
    let t = setup().await;
    let (s, v) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/test").json(&t.source(SRC_PW))).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v["totalMessages"], 7, "counts the folders that will be copied; views are left out");
    let f = |n: &str| v["folders"].as_array().unwrap().iter().find(|f| f["name"] == n).unwrap().clone();
    assert_eq!(f("Sent Items")["mapsTo"], "Sent");
    assert_eq!(f("Clients/Acme")["mapsTo"], "Clients / Acme");
    assert!(f("[Gmail]/Starred")["skip"].is_string());
}

#[tokio::test]
async fn people_see_only_their_own_imports_and_removing_forgets_the_password() {
    let t = setup().await;
    let (_, job) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/jobs").json(&t.source(SRC_PW))).await;
    let id = job["id"].as_str().unwrap().to_string();
    t.wait_done(&id, 1).await;
    // Kwame cannot see or change amara's job.
    let r = t.http.post(format!("{}/api/v1/auth/login", t.gw)).json(&json!({"email": "kwame@fllare.test", "password": PW})).send().await.unwrap();
    let kc = r.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_string();
    let k = |m: reqwest::Method, p: &str| t.http.request(m, format!("{}{p}", t.gw)).header("cookie", &kc).header("x-fllare-request", "1");
    assert_eq!(k(reqwest::Method::GET, "/api/v1/import/jobs").send().await.unwrap().json::<Value>().await.unwrap(), json!([]));
    assert_eq!(k(reqwest::Method::GET, &format!("/api/v1/import/jobs/{id}")).send().await.unwrap().status(), 404);
    assert_eq!(k(reqwest::Method::DELETE, &format!("/api/v1/import/jobs/{id}")).send().await.unwrap().status(), 404);
    // Admins see it in the workspace list.
    let (_, all) = t.send(t.req(reqwest::Method::GET, "/api/v1/admin/import/jobs")).await;
    assert_eq!(all.as_array().unwrap().len(), 1);
    // Removing the import deletes it (and with it the sealed password).
    let (s, _) = t.send(t.req(reqwest::Method::DELETE, &format!("/api/v1/import/jobs/{id}"))).await;
    assert_eq!(s, 204);
    assert_eq!(t.send(t.req(reqwest::Method::GET, &format!("/api/v1/import/jobs/{id}"))).await.0, 404);
    assert_eq!(t.j.lock().unwrap().emails.len(), 5, "mail already copied stays");
}

#[tokio::test]
async fn admins_import_into_a_person_in_their_workspace_only() {
    let t = setup().await;
    let (s, e) = t.send(t.req(reqwest::Method::POST, "/api/v1/admin/import/jobs").json(&json!({"target": "nobody@fllare.test", "host": "127.0.0.1", "port": t.port, "security": "none", "username": "u", "password": SRC_PW}))).await;
    assert_eq!((s, e["error"]["code"].as_str()), (404, Some("not_found")), "{e}");
    // The domain summary the cut-over screen uses.
    let (_, presets) = t.send(t.req(reqwest::Method::GET, "/api/v1/admin/import/presets")).await;
    assert!(presets.as_array().unwrap().iter().any(|p| p["id"] == "gmail" && p["host"] == "imap.gmail.com"));
}

#[tokio::test]
async fn contacts_and_calendar_files_are_imported_without_duplicates_or_invitations() {
    let t = setup().await;
    let vcf = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ada One\r\nEMAIL:ada@x.test\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Bo Two\r\nEMAIL:bo@x.test\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ada Again\r\nEMAIL:ADA@x.test\r\nEND:VCARD\r\n";
    let (s, v) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/contacts").body(vcf)).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!(v, json!({"imported": 2, "skipped": 1, "failed": 0}), "the repeated address is skipped");
    {
        let j = t.j.lock().unwrap();
        assert_eq!(j.contacts[0]["addressBookIds"], json!({"ab1": true}));
        assert!(j.contacts[0].get("vCard").is_none() && j.contacts[0].get("uid").is_none(), "server-only fields dropped");
    }
    let (s, e) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/contacts").body("not a vcard")).await;
    assert_eq!((s, e["error"]["code"].as_str()), (422, Some("bad_file")));
    let ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:e1@x\r\nSUMMARY:Standup\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:e2@x\r\nSUMMARY:Review\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    let (s, v) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/calendar").body(ics)).await;
    assert_eq!(s, 200, "{v}");
    assert_eq!((v["imported"].clone(), v["failed"].clone()), (json!(2), json!(0)));
    assert_eq!(t.j.lock().unwrap().events[0]["calendarIds"], json!({"cal1": true}));
    // Importing the same file again adds nothing.
    let (_, v) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/calendar").body(ics)).await;
    assert_eq!(v["skipped"], 2);
    let (s, _) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/calendar").body("nope")).await;
    assert_eq!(s, 422);
}

#[tokio::test]
async fn an_interrupted_import_resumes_without_copying_anything_twice() {
    let t = setup().await;
    t.j.lock().unwrap().fail_uploads_from = Some(3);
    let (_, job) = t.send(t.req(reqwest::Method::POST, "/api/v1/import/jobs").json(&t.source(SRC_PW))).await;
    let id = job["id"].as_str().unwrap().to_string();
    let failed = t.wait_done(&id, 1).await;
    assert_eq!(failed["state"], "failed", "{failed}");
    assert!(failed["error"].as_str().unwrap().contains("Stalwart"), "{failed}");
    assert_eq!(t.j.lock().unwrap().emails.len(), 3, "three copied before the outage");
    let inbox = failed["folders"].as_array().unwrap().iter().find(|f| f["name"] == "INBOX").unwrap().clone();
    assert_eq!(inbox["lastUid"], 2, "progress is saved per folder");
    // Stalwart is back: sync again resumes from the saved position.
    t.j.lock().unwrap().fail_uploads_from = None;
    let (s, _) = t.send(t.req(reqwest::Method::POST, &format!("/api/v1/import/jobs/{id}/sync"))).await;
    assert_eq!(s, 200);
    let done = t.wait_done(&id, 1).await;
    assert_eq!(done["state"], "complete", "{done}");
    assert_eq!(t.j.lock().unwrap().emails.len(), 5, "no message twice");
    let mut raws: Vec<String> = t.j.lock().unwrap().emails.iter().map(|e| e["raw"].as_str().unwrap().to_string()).collect();
    raws.sort();
    raws.dedup();
    assert_eq!(raws.len(), 5);
}
