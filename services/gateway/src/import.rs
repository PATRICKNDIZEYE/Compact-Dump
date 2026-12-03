//! Moving existing mail, contacts and calendars into Compact.
//!
//! Mail comes in over IMAP from Gmail, Outlook, or any server (an app
//! password), runs inside the gateway, and lands in the person's mailbox
//! through JMAP `Email/import`, so folders become mailboxes, flags become
//! keywords and the original dates are kept. The source is only ever read.
//!
//! Jobs are resumable: each folder remembers the last UID it copied (and the
//! server's UIDVALIDITY), progress is saved after every few messages, a
//! restart picks interrupted jobs up where they stopped, and "Sync again"
//! copies only what arrived since. That last pass is the catch-up after an MX
//! cut-over. The source password is stored sealed with `FLLARE_SECRET_KEY` so
//! a job can resume and sync again; it is deleted with the job.
//!
//! Why not Stalwart's own migration tool: it is a separate command-line
//! program, not something the gateway can call, so the copy is done here.
//!
//! Contacts (vCard) and calendars (iCalendar) are read from an uploaded
//! file, parsed by Stalwart's own parser, and added to the signed-in
//! person's account, skipping what they already have.

use std::{
    collections::HashSet,
    sync::{Mutex, OnceLock},
    time::Duration,
};

use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    admin::{self, require_admin, Admin},
    audit::format_utc,
    db::{self, Db},
    error::ApiError,
    imapc::{self, Folder, Imap, Security},
    AppState,
};

const MAIL: [&str; 2] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"];
const BATCH: usize = 4;
const MAX_JOBS_RUNNING: usize = 3;
const MAX_FILE: usize = 10 * 1024 * 1024;

/* ---------------- presets ---------------- */

pub struct Preset {
    pub id: &'static str,
    pub name: &'static str,
    pub host: &'static str,
    pub port: u16,
    pub security: &'static str,
    pub help: &'static [&'static str],
    pub help_url: &'static str,
}

pub const PRESETS: &[Preset] = &[
    Preset { id: "gmail", name: "Gmail / Google Workspace", host: "imap.gmail.com", port: 993, security: "tls", help_url: "https://myaccount.google.com/apppasswords", help: &[
        "Turn on 2-Step Verification for the Google account (app passwords need it).",
        "Open myaccount.google.com/apppasswords, create an app password named Compact, and copy the 16 letters.",
        "Use the full Gmail address as the username and the app password below, not the normal password.",
        "Google Workspace: an admin may have to allow app passwords or IMAP for the account.",
        "Gmail labels become folders. A message with two labels is copied once and shows in both.",
    ] },
    Preset { id: "outlook", name: "Outlook.com / Microsoft 365", host: "outlook.office365.com", port: 993, security: "tls", help_url: "https://account.live.com/proofs/AppPassword", help: &[
        "Personal Outlook.com or Hotmail: turn on two-step verification, then create an app password at account.live.com/proofs/AppPassword.",
        "Microsoft 365 work or school: Microsoft turns password sign-in for IMAP off by default. Ask the tenant admin to allow it for this mailbox, or use an export instead.",
        "Use the full address as the username.",
    ] },
    Preset { id: "yahoo", name: "Yahoo Mail", host: "imap.mail.yahoo.com", port: 993, security: "tls", help_url: "https://login.yahoo.com/account/security", help: &[
        "Open Account security at login.yahoo.com/account/security and generate an app password for Compact.",
        "Use your Yahoo address and the app password.",
    ] },
    Preset { id: "icloud", name: "iCloud Mail", host: "imap.mail.me.com", port: 993, security: "tls", help_url: "https://account.apple.com", help: &[
        "Sign in at account.apple.com, open Sign-In and Security, then App-Specific Passwords, and create one.",
        "Use your iCloud address (name@icloud.com) and the app-specific password.",
    ] },
    Preset { id: "zoho", name: "Zoho Mail", host: "imap.zoho.com", port: 993, security: "tls", help_url: "https://accounts.zoho.com/home#security/app_password", help: &[
        "Turn on IMAP access in Zoho Mail settings, then create an application-specific password in Zoho Accounts under Security.",
    ] },
    Preset { id: "fastmail", name: "Fastmail", host: "imap.fastmail.com", port: 993, security: "tls", help_url: "https://app.fastmail.com/settings/security/devicekeys", help: &[
        "Open Settings, Privacy and Security, then App passwords, and create one with Mail (IMAP) access.",
    ] },
    Preset { id: "other", name: "Any other IMAP server", host: "", port: 993, security: "tls", help_url: "", help: &[
        "Ask your provider for the IMAP server name and port (usually 993 with TLS).",
        "Use an app password if the account has two-step verification.",
    ] },
];

/// `GET /api/v1/admin/import/presets`
pub async fn presets() -> Json<Value> {
    Json(json!(PRESETS
        .iter()
        .map(|p| json!({"id": p.id, "name": p.name, "host": p.host, "port": p.port, "security": p.security, "help": p.help, "helpUrl": p.help_url}))
        .collect::<Vec<_>>()))
}

/* ---------------- storage ---------------- */

pub fn init(db: &Db) -> Result<(), rusqlite::Error> {
    db.c().execute_batch(
        "CREATE TABLE IF NOT EXISTS import_jobs (
            id TEXT PRIMARY KEY, owner TEXT NOT NULL, target TEXT NOT NULL, domain TEXT NOT NULL,
            host TEXT NOT NULL, port INTEGER NOT NULL, security TEXT NOT NULL, username TEXT NOT NULL,
            secret BLOB, insecure INTEGER NOT NULL DEFAULT 0, preset TEXT,
            state TEXT NOT NULL, phase TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
            started_at INTEGER, finished_at INTEGER, last_sync_at INTEGER, passes INTEGER NOT NULL DEFAULT 0,
            pass_total INTEGER NOT NULL DEFAULT 0, pass_done INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0,
            skipped INTEGER NOT NULL DEFAULT 0, imported INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0,
            error TEXT, current_folder TEXT);
         CREATE INDEX IF NOT EXISTS import_jobs_domain ON import_jobs (domain);
         CREATE INDEX IF NOT EXISTS import_jobs_target ON import_jobs (target);
         CREATE TABLE IF NOT EXISTS import_folders (
            job TEXT NOT NULL, name TEXT NOT NULL, dest TEXT NOT NULL DEFAULT '', uidvalidity INTEGER NOT NULL DEFAULT 0,
            last_uid INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0,
            failed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (job, name));
         CREATE TABLE IF NOT EXISTS import_seen (job TEXT NOT NULL, mid TEXT NOT NULL, email_id TEXT NOT NULL, PRIMARY KEY (job, mid));",
    )
}

#[derive(Debug, Clone)]
pub struct Job {
    pub id: String,
    pub owner: String,
    pub target: String,
    pub domain: String,
    pub host: String,
    pub port: u16,
    pub security: String,
    pub username: String,
    pub secret: Option<Vec<u8>>,
    pub insecure: bool,
    pub preset: Option<String>,
    pub state: String,
    pub phase: String,
    pub created_at: i64,
    pub started_at: Option<i64>,
    pub finished_at: Option<i64>,
    pub last_sync_at: Option<i64>,
    pub passes: i64,
    pub pass_total: i64,
    pub pass_done: i64,
    pub failed: i64,
    pub skipped: i64,
    pub imported: i64,
    pub bytes: i64,
    pub error: Option<String>,
    pub current_folder: Option<String>,
}

const JOB_COLS: &str = "id, owner, target, domain, host, port, security, username, secret, insecure, preset, state, phase, created_at, started_at, finished_at, last_sync_at, passes, pass_total, pass_done, failed, skipped, imported, bytes, error, current_folder";

fn job_of(r: &rusqlite::Row<'_>) -> rusqlite::Result<Job> {
    Ok(Job {
        id: r.get(0)?, owner: r.get(1)?, target: r.get(2)?, domain: r.get(3)?, host: r.get(4)?, port: r.get::<_, i64>(5)? as u16,
        security: r.get(6)?, username: r.get(7)?, secret: r.get(8)?, insecure: r.get::<_, i64>(9)? != 0, preset: r.get(10)?,
        state: r.get(11)?, phase: r.get(12)?, created_at: r.get(13)?, started_at: r.get(14)?, finished_at: r.get(15)?,
        last_sync_at: r.get(16)?, passes: r.get(17)?, pass_total: r.get(18)?, pass_done: r.get(19)?, failed: r.get(20)?,
        skipped: r.get(21)?, imported: r.get(22)?, bytes: r.get(23)?, error: r.get(24)?, current_folder: r.get(25)?,
    })
}

fn internal(e: rusqlite::Error) -> ApiError {
    ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "internal", format!("database error: {e}"))
}

pub fn get_job(db: &Db, id: &str) -> Result<Option<Job>, ApiError> {
    db.c().query_row(&format!("SELECT {JOB_COLS} FROM import_jobs WHERE id = ?1"), params![id], job_of).optional().map_err(internal)
}

fn jobs_where(db: &Db, clause: &str, arg: &str) -> Result<Vec<Job>, ApiError> {
    let c = db.c();
    let mut st = c.prepare(&format!("SELECT {JOB_COLS} FROM import_jobs WHERE {clause} ORDER BY created_at DESC")).map_err(internal)?;
    let it = st.query_map(params![arg], job_of).map_err(internal)?;
    it.collect::<Result<_, _>>().map_err(internal)
}

/// `UPDATE import_jobs SET <sql_set> WHERE id = ?1`; `p` fills `?2` onwards.
fn set(db: &Db, id: &str, sql_set: &str, p: &[&dyn rusqlite::ToSql]) -> Result<(), ApiError> {
    let mut all: Vec<&dyn rusqlite::ToSql> = vec![&id];
    all.extend(p.iter().copied());
    db.c().execute(&format!("UPDATE import_jobs SET {sql_set} WHERE id = ?1"), all.as_slice()).map(|_| ()).map_err(internal)
}

#[derive(Debug, Clone)]
struct FolderRow {
    name: String,
    dest: String,
    uidvalidity: u64,
    last_uid: u64,
    total: i64,
    done: i64,
    failed: i64,
}

fn folder_rows(db: &Db, job: &str) -> Result<Vec<FolderRow>, ApiError> {
    let c = db.c();
    let mut st = c.prepare("SELECT name, dest, uidvalidity, last_uid, total, done, failed FROM import_folders WHERE job = ?1 ORDER BY name").map_err(internal)?;
    let it = st
        .query_map(params![job], |r| Ok(FolderRow { name: r.get(0)?, dest: r.get(1)?, uidvalidity: r.get::<_, i64>(2)? as u64, last_uid: r.get::<_, i64>(3)? as u64, total: r.get(4)?, done: r.get(5)?, failed: r.get(6)? }))
        .map_err(internal)?;
    it.collect::<Result<_, _>>().map_err(internal)
}

/// What the cut-over screen needs to know about a domain's imports.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct DomainImports {
    pub jobs: usize,
    pub first_pass_done: bool,
    pub last_sync_at: Option<i64>,
}

pub fn domain_summary(state: &AppState, domain: &str) -> Result<DomainImports, ApiError> {
    let jobs = jobs_where(&state.db, "domain = ?1", domain)?;
    Ok(DomainImports {
        jobs: jobs.len(),
        first_pass_done: !jobs.is_empty() && jobs.iter().all(|j| j.passes >= 1),
        last_sync_at: jobs.iter().filter_map(|j| j.last_sync_at).max(),
    })
}

/* ---------------- folder mapping ---------------- */

/// Where a source folder goes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Dest {
    /// A JMAP mailbox role (`inbox`, `sent`, ...) when the folder is a standard one.
    pub role: Option<&'static str>,
    /// Otherwise the mailbox path under the root.
    pub path: Vec<String>,
    /// Do not copy this folder, and why.
    pub skip: Option<&'static str>,
    /// Gmail's "All Mail": copied last, and only what no label had.
    pub is_all: bool,
}

/// Names a few providers use for the standard folders (lower case, after prefixes are stripped).
fn role_by_name(n: &str) -> Option<&'static str> {
    match n {
        "inbox" => Some("inbox"),
        "sent" | "sent items" | "sent mail" | "sent messages" | "envoyés" | "gesendet" => Some("sent"),
        "drafts" | "draft" | "brouillons" | "entwürfe" => Some("drafts"),
        "trash" | "deleted items" | "deleted messages" | "bin" | "deleted" | "corbeille" | "papierkorb" => Some("trash"),
        "junk" | "junk e-mail" | "junk email" | "spam" | "bulk mail" | "courrier indésirable" => Some("junk"),
        "archive" | "archives" | "all mail" => Some("archive"),
        _ => None,
    }
}

pub fn map_folder(f: &Folder) -> Dest {
    let has = |a: &str| f.attrs.iter().any(|x| x.eq_ignore_ascii_case(a));
    let skip = |why| Dest { role: None, path: vec![], skip: Some(why), is_all: false };
    if has("\\Noselect") || has("\\NonExistent") {
        return skip("not a mailbox");
    }
    if has("\\Flagged") {
        return skip("a view of starred messages (they keep their star)");
    }
    if has("\\Important") {
        return skip("a view of messages Gmail marked important");
    }
    if has("\\All") {
        return Dest { role: Some("archive"), path: vec![], skip: None, is_all: true };
    }
    for (attr, role) in [("\\Sent", "sent"), ("\\Drafts", "drafts"), ("\\Trash", "trash"), ("\\Junk", "junk"), ("\\Archive", "archive")] {
        if has(attr) {
            return Dest { role: Some(role), path: vec![], skip: None, is_all: false };
        }
    }
    let delim = f.delimiter.as_deref().unwrap_or("/");
    let mut parts: Vec<String> = f.name.split(delim).filter(|p| !p.is_empty()).map(str::to_string).collect();
    if parts.first().is_some_and(|p| p.eq_ignore_ascii_case("[Gmail]") || p.eq_ignore_ascii_case("[Google Mail]")) {
        parts.remove(0);
    }
    if parts.len() > 1 && parts[0].eq_ignore_ascii_case("INBOX") {
        parts.remove(0);
    }
    if parts.len() == 1 {
        if let Some(role) = role_by_name(&parts[0].to_lowercase()) {
            return Dest { role: Some(role), path: vec![], skip: None, is_all: parts[0].eq_ignore_ascii_case("all mail") };
        }
    }
    if parts.is_empty() {
        return skip("no name");
    }
    Dest { role: None, path: parts, skip: None, is_all: false }
}

/// IMAP flags to JMAP keywords. `\Deleted` is not carried: those messages are skipped.
pub fn keywords(flags: &[String]) -> serde_json::Map<String, Value> {
    let mut k = serde_json::Map::new();
    for f in flags {
        let kw = match f.to_ascii_lowercase().as_str() {
            "\\seen" => "$seen".to_string(),
            "\\flagged" => "$flagged".to_string(),
            "\\answered" => "$answered".to_string(),
            "\\draft" => "$draft".to_string(),
            "$forwarded" => "$forwarded".to_string(),
            "$junk" => "$junk".to_string(),
            "$notjunk" => "$notjunk".to_string(),
            "$phishing" => "$phishing".to_string(),
            "$mdnsent" => "$mdnsent".to_string(),
            _ => continue,
        };
        k.insert(kw, json!(true));
    }
    k
}

/* ---------------- guards ---------------- */

pub fn is_public_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(a) => {
            let o = a.octets();
            !(a.is_loopback() || a.is_private() || a.is_link_local() || a.is_unspecified() || a.is_broadcast() || a.is_multicast() || o[0] == 0 || (o[0] == 100 && (64..128).contains(&o[1])) || (o[0] == 192 && o[1] == 0 && o[2] == 0))
        }
        std::net::IpAddr::V6(a) => {
            let s = a.segments();
            !(a.is_loopback() || a.is_unspecified() || a.is_multicast() || (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xffc0) == 0xfe80 || a.to_ipv4_mapped().is_some_and(|v| !is_public_ip(std::net::IpAddr::V4(v))))
        }
    }
}

/// In production the gateway refuses to connect to its own network (an admin
/// typing 169.254.169.254 or an internal host). Dev setups may point at local servers.
async fn check_host(state: &AppState, host: &str, port: u16) -> Result<(), ApiError> {
    if !state.config.production {
        return Ok(());
    }
    let addrs = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "bad_host", format!("{host} does not resolve")))?;
    let addrs: Vec<_> = addrs.collect();
    if addrs.is_empty() || addrs.iter().any(|a| !is_public_ip(a.ip())) {
        return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "bad_host", "that server is not on the public internet"));
    }
    Ok(())
}

fn valid_host(h: &str) -> bool {
    !h.is_empty() && h.len() <= 253 && h.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-' || b == b':')
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    host: String,
    #[serde(default = "default_port")]
    port: u16,
    #[serde(default = "default_security")]
    security: String,
    username: String,
    password: String,
    #[serde(default)]
    insecure: bool,
    #[serde(default)]
    preset: Option<String>,
}

fn default_port() -> u16 {
    993
}
fn default_security() -> String {
    "tls".into()
}

fn bad(code: &'static str, msg: impl Into<String>) -> ApiError {
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, msg)
}

fn check_source(state: &AppState, s: &Source) -> Result<Security, ApiError> {
    if !valid_host(&s.host.trim().to_ascii_lowercase()) {
        return Err(bad("bad_host", "enter the IMAP server name, for example imap.gmail.com"));
    }
    if s.username.trim().is_empty() || s.username.len() > 320 || s.password.is_empty() || s.password.len() > 512 {
        return Err(bad("bad_credentials", "enter the username and the app password of the account to copy"));
    }
    if s.insecure && state.config.production {
        return Err(bad("insecure_refused", "certificates are always checked on a production server"));
    }
    match s.security.as_str() {
        "tls" => Ok(Security::Tls),
        "starttls" => Ok(Security::StartTls),
        "none" if !state.config.production => Ok(Security::Plain),
        _ => Err(bad("bad_security", "security must be tls or starttls")),
    }
}

fn imap_error(e: imapc::ImapError) -> ApiError {
    let code = match e {
        imapc::ImapError::Login(_) => "source_login_failed",
        imapc::ImapError::Connect(_) => "source_unreachable",
        _ => "source_error",
    };
    ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, e.message())
}

async fn open(state: &AppState, s: &Source, sec: Security) -> Result<Imap, ApiError> {
    check_host(state, s.host.trim(), s.port).await?;
    let mut c = Imap::connect(s.host.trim(), s.port, sec, s.insecure).await.map_err(imap_error)?;
    c.login(s.username.trim(), &s.password).await.map_err(imap_error)?;
    Ok(c)
}

/* ---------------- running a job ---------------- */

fn active() -> &'static Mutex<HashSet<String>> {
    static A: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    A.get_or_init(|| Mutex::new(HashSet::new()))
}

struct Guard(String);
impl Drop for Guard {
    fn drop(&mut self) {
        active().lock().unwrap_or_else(|e| e.into_inner()).remove(&self.0);
    }
}

/// Start every queued (or interrupted) job that is not already running here, at most
/// `MAX_JOBS_RUNNING` of this database's jobs at once. A finished job starts the next.
pub fn kick(state: &AppState) {
    let rows: Vec<String> = match state.db.c().prepare("SELECT id FROM import_jobs WHERE state IN ('queued', 'running') ORDER BY created_at") {
        Ok(mut st) => match st.query_map([], |r| r.get::<_, String>(0)).and_then(|it| it.collect::<Result<Vec<_>, _>>()) {
            Ok(v) => v,
            Err(_) => return,
        },
        Err(_) => return,
    };
    let mut a = active().lock().unwrap_or_else(|e| e.into_inner());
    let mut running = rows.iter().filter(|id| a.contains(*id)).count();
    for id in rows {
        if a.contains(&id) {
            continue;
        }
        if running >= MAX_JOBS_RUNNING {
            break;
        }
        a.insert(id.clone());
        running += 1;
        let guard = Guard(id.clone());
        let st = state.clone();
        tokio::spawn(async move {
            if let Err(e) = run_job(&st, &id).await {
                tracing::warn!(job = %id, error = %e, "import job failed");
                let _ = set(&st.db, &id, "state = 'failed', error = ?2, phase = 'Stopped', finished_at = ?3", params![e, db::now()]);
            }
            drop(guard);
            kick(&st);
        });
    }
}

/// Worker: pick jobs up after a restart, and delete stored source passwords of long-idle jobs.
pub fn spawn_worker(state: AppState) {
    tokio::spawn(async move {
        let mut n: u64 = 0;
        tokio::time::sleep(Duration::from_secs(5)).await;
        loop {
            kick(&state);
            n += 1;
            if n % 20 == 1 {
                crate::operator_api::job_ran(&state.db, "import", Ok(()));
            }
            if n.is_multiple_of(1200) {
                let cutoff = db::now() - 30 * 86_400;
                let _ = state.db.c().execute("UPDATE import_jobs SET secret = NULL WHERE secret IS NOT NULL AND state IN ('complete', 'failed') AND COALESCE(last_sync_at, finished_at, created_at) < ?1", params![cutoff]);
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
        }
    });
}

fn gone() -> String {
    "the import was removed".to_string()
}

async fn run_job(state: &AppState, id: &str) -> Result<(), String> {
    let db = &state.db;
    let job = get_job(db, id).map_err(|e| e.message)?.ok_or_else(gone)?;
    let keys = state.keys.as_ref().ok_or("the server has no FLLARE_SECRET_KEY, so the saved password cannot be read")?;
    let sealed = job.secret.clone().ok_or("the source password was deleted; start a new import")?;
    let pw = keys.open(&format!("import:{id}"), &sealed).ok_or("the saved password could not be read")?;
    let password = String::from_utf8(pw.to_vec()).map_err(|_| "the saved password is not valid".to_string())?;
    let now = db::now();
    set(db, id, "state = 'running', phase = 'Connecting', error = NULL, started_at = COALESCE(started_at, ?2), pass_total = 0, pass_done = 0, failed = 0, skipped = 0, finished_at = NULL", params![now]).map_err(|e| e.message)?;

    let sec = match job.security.as_str() {
        "starttls" => Security::StartTls,
        "none" if !state.config.production => Security::Plain,
        _ => Security::Tls,
    };
    let src = Source { host: job.host.clone(), port: job.port, security: job.security.clone(), username: job.username.clone(), password, insecure: job.insecure && !state.config.production, preset: None };
    let mut imap = open(state, &src, sec).await.map_err(|e| e.message)?;

    // Plan: which folders, and which UIDs are new in each.
    set(db, id, "phase = 'Reading the folder list'", params![]).map_err(|e| e.message)?;
    let mut folders: Vec<(Folder, Dest)> = imap.list().await.map_err(|e| e.message())?.into_iter().map(|f| { let d = map_folder(&f); (f, d) }).filter(|(_, d)| d.skip.is_none()).collect();
    folders.sort_by_key(|(f, d)| (d.is_all, f.name.to_lowercase()));
    let mut plan: Vec<(Folder, Dest, u64, Vec<u64>)> = Vec::new();
    let known = folder_rows(db, id).map_err(|e| e.message)?;
    for (f, d) in folders {
        let (exists, validity) = imap.examine(&f.raw).await.map_err(|e| e.message())?;
        let row = known.iter().find(|r| r.name == f.name);
        let last = match row {
            Some(r) if r.uidvalidity == validity || r.uidvalidity == 0 => r.last_uid,
            _ => 0,
        };
        let uids = if exists == 0 { Vec::new() } else { imap.uids_after(last).await.map_err(|e| e.message())? };
        db.c()
            .execute(
                "INSERT INTO import_folders (job, name, dest, uidvalidity, last_uid, total) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (job, name) DO UPDATE SET dest = excluded.dest, uidvalidity = excluded.uidvalidity, last_uid = excluded.last_uid, total = excluded.total",
                params![id, f.name, dest_label(&d), validity as i64, last as i64, exists as i64],
            )
            .map_err(|e| e.to_string())?;
        plan.push((f, d, validity, uids));
    }
    let total: usize = plan.iter().map(|p| p.3.len()).sum();
    set(db, id, "pass_total = ?2", params![total as i64]).map_err(|e| e.message)?;

    let sw = admin::stalwart(state);
    let account = sw.user_account(&job.target).await.map_err(|e| e.message)?;
    let mut boxes = Mailboxes::load(state, &job.target, &account).await.map_err(|e| e.message)?;
    let (mut processed, mut failed, mut skipped) = (0i64, 0i64, 0i64);
    let (mut imported, mut bytes) = (0i64, 0i64);
    let mut last_err: Option<String> = None;

    for (f, d, _validity, uids) in plan {
        if uids.is_empty() {
            continue;
        }
        let mailbox = boxes.ensure(state, &job.target, &account, &d).await.map_err(|e| e.message)?;
        imap.examine(&f.raw).await.map_err(|e| e.message())?;
        let mut idx = 0;
        while idx < uids.len() {
            if get_job(db, id).map_err(|e| e.message)?.is_none() {
                return Err(gone());
            }
            let chunk = &uids[idx..(idx + BATCH).min(uids.len())];
            idx += chunk.len();
            set(db, id, "phase = ?2, current_folder = ?3", params![format!("Copying {} ({} of {})", f.name, idx, uids.len()), f.name]).map_err(|e| e.message)?;
            let (mut ok_n, mut fail_n) = (0i64, 0i64);
            // The All Mail view: read the Message-ID first, so only mail no label held is downloaded.
            let wanted: Vec<u64> = if d.is_all {
                let heads = imap.fetch(chunk, true).await.map_err(|e| e.message())?;
                let mut keep = Vec::new();
                for h in heads {
                    match imapc::message_id(&h.body) {
                        Some(m) if seen(db, id, &m).map_err(|e| e.message)?.is_some() => skipped += 1,
                        _ => keep.push(h.uid),
                    }
                }
                keep
            } else {
                chunk.to_vec()
            };
            let msgs = if wanted.is_empty() { Vec::new() } else { imap.fetch(&wanted, false).await.map_err(|e| e.message())? };
            let mut pending: Vec<(Option<String>, Value, usize)> = Vec::new();
            for m in msgs {
                if m.flags.iter().any(|x| x.eq_ignore_ascii_case("\\Deleted")) {
                    skipped += 1;
                    continue;
                }
                if m.body.is_empty() {
                    fail_n += 1;
                    last_err = Some("A message was too large to copy and was skipped".into());
                    continue;
                }
                let mid = imapc::message_id(&m.body);
                let known = match mid.as_deref() {
                    Some(x) => seen(db, id, x).map_err(|e| e.message)?,
                    None => None,
                };
                if let Some(email_id) = known {
                    match backoff(|| add_to_mailbox(state, &job.target, &account, &email_id, &mailbox)).await {
                        Ok(()) => {
                            ok_n += 1;
                            bytes += m.body.len() as i64;
                        }
                        Err(MsgErr::Fatal(e)) => return Err(e.message),
                        Err(MsgErr::Rejected(why)) => {
                            fail_n += 1;
                            last_err = Some(why);
                        }
                    }
                    continue;
                }
                let size = m.body.len();
                let blob = backoff(|| upload(state, &job.target, &account, m.body.clone())).await;
                match blob {
                    Ok(blob) => pending.push((mid, email_json(&blob, &mailbox, &m), size)),
                    Err(MsgErr::Fatal(e)) => return Err(e.message),
                    Err(MsgErr::Rejected(why)) => {
                        fail_n += 1;
                        last_err = Some(why);
                    }
                }
            }
            if !pending.is_empty() {
                let emails: Vec<&Value> = pending.iter().map(|p| &p.1).collect();
                let results = backoff(|| import_batch(state, &job.target, &account, &emails)).await;
                match results {
                    Ok(results) => {
                        for ((mid, _, size), res) in pending.iter().zip(results) {
                            match res {
                                Ok(email_id) => {
                                    ok_n += 1;
                                    bytes += *size as i64;
                                    if let Some(x) = mid {
                                        let _ = db.c().execute("INSERT OR IGNORE INTO import_seen (job, mid, email_id) VALUES (?1, ?2, ?3)", params![id, x, email_id]);
                                    }
                                }
                                Err(why) => {
                                    fail_n += 1;
                                    last_err = Some(why);
                                }
                            }
                        }
                    }
                    Err(MsgErr::Fatal(e)) => return Err(e.message),
                    Err(MsgErr::Rejected(why)) => {
                        fail_n += pending.len() as i64;
                        last_err = Some(why);
                    }
                }
            }
            processed += chunk.len() as i64;
            imported += ok_n;
            failed += fail_n;
            let high = *chunk.last().unwrap_or(&0);
            db.c()
                .execute("UPDATE import_folders SET last_uid = MAX(last_uid, ?3), done = done + ?4, failed = failed + ?5 WHERE job = ?1 AND name = ?2", params![id, f.name, high as i64, ok_n, fail_n])
                .map_err(|e| e.to_string())?;
            set(db, id, "pass_done = ?2, failed = ?3, skipped = ?4, imported = ?5, bytes = ?6, error = ?7",
                params![processed, failed, skipped, job.imported + imported, job.bytes + bytes, last_err.clone()]).map_err(|e| e.message)?;
        }
    }
    imap.logout().await;
    let end = db::now();
    set(db, id, "state = 'complete', phase = 'Up to date', current_folder = NULL, finished_at = ?2, last_sync_at = ?2, passes = passes + 1", params![end]).map_err(|e| e.message)?;
    Ok(())
}

fn dest_label(d: &Dest) -> String {
    match d.role {
        Some(r) => {
            let mut c = r.chars();
            c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
        }
        None => d.path.join(" / "),
    }
}

fn seen(db: &Db, job: &str, mid: &str) -> Result<Option<String>, ApiError> {
    db.c().query_row("SELECT email_id FROM import_seen WHERE job = ?1 AND mid = ?2", params![job, mid], |r| r.get(0)).optional().map_err(internal)
}

/* ---------------- writing into the mailbox ---------------- */

#[derive(Debug)]
enum MsgErr {
    /// Stalwart could not be reached or errored: stop the job, resume later.
    Fatal(ApiError),
    /// Stalwart refused this message: count it and go on.
    Rejected(String),
}

/// At most ~12 requests a second to Stalwart, which allows an account 1000 a minute
/// (and the person may be using their mailbox meanwhile).
const PACE: Duration = Duration::from_millis(80);

fn is_rate_limited(e: &ApiError) -> bool {
    e.message.contains("429")
}

/// Run `f`, waiting and trying again when Stalwart says "too many requests".
async fn backoff<T, Fut: std::future::Future<Output = Result<T, MsgErr>>>(mut f: impl FnMut() -> Fut) -> Result<T, MsgErr> {
    let mut wait = 4u64;
    for attempt in 0..7 {
        tokio::time::sleep(PACE).await;
        match f().await {
            Err(MsgErr::Fatal(e)) if is_rate_limited(&e) && attempt < 6 => {
                tokio::time::sleep(Duration::from_secs(wait)).await;
                wait = (wait * 2).min(60);
            }
            other => return other,
        }
    }
    Err(MsgErr::Fatal(ApiError::upstream("Stalwart kept refusing requests as too many")))
}

async fn upload(state: &AppState, user: &str, account: &str, body: Vec<u8>) -> Result<String, MsgErr> {
    admin::stalwart(state).user_upload(user, account, body, "message/rfc822").await.map_err(MsgErr::Fatal)
}

fn email_json(blob: &str, mailbox: &str, m: &imapc::Fetched) -> Value {
    let mut email = json!({"blobId": blob, "mailboxIds": {mailbox: true}, "keywords": keywords(&m.flags)});
    if let Some(t) = m.internal_date.as_deref().and_then(imapc::internal_date_to_utc) {
        email["receivedAt"] = json!(t);
    }
    email
}

/// Import several uploaded messages in one request. One result per message, in order.
async fn import_batch(state: &AppState, user: &str, account: &str, emails: &[&Value]) -> Result<Vec<Result<String, String>>, MsgErr> {
    let sw = admin::stalwart(state);
    let map: serde_json::Map<String, Value> = emails.iter().enumerate().map(|(i, e)| (format!("e{i}"), (*e).clone())).collect();
    let r = sw.user_call(user, &MAIL, json!([["Email/import", {"accountId": account, "emails": map}, "i"]])).await.map_err(MsgErr::Fatal)?;
    let resp = &r[0][1];
    Ok((0..emails.len())
        .map(|i| {
            let k = format!("e{i}");
            if let Some(id) = resp.pointer(&format!("/created/{k}/id")).and_then(Value::as_str) {
                return Ok(id.to_string());
            }
            let e = resp.pointer(&format!("/notCreated/{k}"));
            let kind = e.and_then(|e| e["type"].as_str()).unwrap_or("unknown");
            if kind == "alreadyExists" {
                if let Some(id) = e.and_then(|e| e["existingId"].as_str()) {
                    return Ok(id.to_string());
                }
            }
            Err(format!("A message was refused by the mail server ({kind}{})", e.and_then(|e| e["description"].as_str()).map(|d| format!(": {d}")).unwrap_or_default()))
        })
        .collect())
}

async fn add_to_mailbox(state: &AppState, user: &str, account: &str, email_id: &str, mailbox: &str) -> Result<(), MsgErr> {
    let sw = admin::stalwart(state);
    let r = sw
        .user_call(user, &MAIL, json!([["Email/set", {"accountId": account, "update": {email_id: {format!("mailboxIds/{mailbox}"): true}}}, "u"]]))
        .await
        .map_err(MsgErr::Fatal)?;
    match r[0][1].pointer(&format!("/notUpdated/{email_id}")) {
        Some(e) => Err(MsgErr::Rejected(format!("Could not add a message to a second folder ({})", e["type"].as_str().unwrap_or("unknown")))),
        None => Ok(()),
    }
}

struct Mbx {
    id: String,
    name: String,
    parent: Option<String>,
    role: Option<String>,
}

struct Mailboxes {
    list: Vec<Mbx>,
}

impl Mailboxes {
    async fn load(state: &AppState, user: &str, account: &str) -> Result<Self, ApiError> {
        let r = admin::stalwart(state).user_call(user, &MAIL, json!([["Mailbox/get", {"accountId": account, "properties": ["name", "parentId", "role"]}, "m"]])).await?;
        let list = r[0][1]["list"]
            .as_array()
            .map(|l| {
                l.iter()
                    .filter_map(|m| Some(Mbx { id: m["id"].as_str()?.to_string(), name: m["name"].as_str()?.to_string(), parent: m["parentId"].as_str().map(str::to_string), role: m["role"].as_str().map(str::to_string) }))
                    .collect()
            })
            .unwrap_or_default();
        Ok(Self { list })
    }

    async fn create(&mut self, state: &AppState, user: &str, account: &str, name: &str, parent: Option<&str>, role: Option<&str>) -> Result<String, ApiError> {
        let mut m = json!({"name": name});
        if let Some(p) = parent {
            m["parentId"] = json!(p);
        }
        if let Some(r) = role {
            m["role"] = json!(r);
        }
        let r = admin::stalwart(state).user_call(user, &MAIL, json!([["Mailbox/set", {"accountId": account, "create": {"c": m}}, "c"]])).await?;
        let id = r[0][1].pointer("/created/c/id").and_then(Value::as_str).map(str::to_string);
        match id {
            Some(id) => {
                self.list.push(Mbx { id: id.clone(), name: name.to_string(), parent: parent.map(str::to_string), role: role.map(str::to_string) });
                Ok(id)
            }
            None => Err(ApiError::upstream(format!("could not create the folder {name}: {}", r[0][1].pointer("/notCreated/c/type").and_then(Value::as_str).unwrap_or("unknown")))),
        }
    }

    /// The mailbox a source folder maps to, creating it (and its parents) when it does not exist.
    async fn ensure(&mut self, state: &AppState, user: &str, account: &str, d: &Dest) -> Result<String, ApiError> {
        if let Some(role) = d.role {
            if let Some(m) = self.list.iter().find(|m| m.role.as_deref() == Some(role)) {
                return Ok(m.id.clone());
            }
            let name = match role { "inbox" => "Inbox", "sent" => "Sent", "drafts" => "Drafts", "trash" => "Trash", "junk" => "Junk", _ => "Archive" };
            return self.create(state, user, account, name, None, Some(role)).await;
        }
        let mut parent: Option<String> = None;
        for part in &d.path {
            let found = self.list.iter().find(|m| m.name.eq_ignore_ascii_case(part) && m.parent == parent && m.role.is_none()).map(|m| m.id.clone());
            let id = match found {
                Some(id) => id,
                None => self.create(state, user, account, part, parent.as_deref(), None).await?,
            };
            parent = Some(id);
        }
        parent.ok_or_else(|| ApiError::upstream("a folder had no name"))
    }
}

/* ---------------- API ---------------- */

fn iso(ts: i64) -> String {
    format_utc(ts.max(0) as u64)
}

fn job_json(state: &AppState, j: &Job) -> Result<Value, ApiError> {
    let folders: Vec<Value> = folder_rows(&state.db, &j.id)?
        .into_iter()
        .map(|f| json!({"name": f.name, "dest": f.dest, "total": f.total, "done": f.done, "failed": f.failed, "lastUid": f.last_uid, "uidValidity": f.uidvalidity}))
        .collect();
    Ok(json!({
        "id": j.id, "target": j.target, "owner": j.owner,
        "source": {"host": j.host, "port": j.port, "security": j.security, "username": j.username, "preset": j.preset},
        "state": j.state, "phase": j.phase, "currentFolder": j.current_folder, "error": j.error,
        "createdAt": iso(j.created_at), "startedAt": j.started_at.map(iso), "finishedAt": j.finished_at.map(iso), "lastSyncAt": j.last_sync_at.map(iso),
        "passes": j.passes,
        "progress": {"total": j.pass_total, "done": j.pass_done, "failed": j.failed, "skipped": j.skipped, "imported": j.imported, "bytes": j.bytes},
        "passwordStored": j.secret.is_some(),
        "folders": folders,
    }))
}

/// A cheap way to say "copy this account into that mailbox" for both admins and people.
async fn create_job(state: &AppState, owner: &str, target: &str, src: Source) -> Result<Value, ApiError> {
    let sec = check_source(state, &src)?;
    let keys = state.keys.as_ref().ok_or_else(|| ApiError::new(StatusCode::SERVICE_UNAVAILABLE, "secret_key_missing", "importing needs FLLARE_SECRET_KEY set on the server (it keeps the source password encrypted so the import can resume)"))?;
    // Prove the credentials work before queueing anything.
    let mut probe = open(state, &src, sec).await?;
    probe.logout().await;
    let id = crate::session::new_id();
    let sealed = keys.seal(&format!("import:{id}"), src.password.as_bytes());
    let now = db::now();
    let domain = admin::domain_of(target).to_string();
    state
        .db
        .c()
        .execute(
            &format!("INSERT INTO import_jobs ({JOB_COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,'queued','Waiting to start',?12,NULL,NULL,NULL,0,0,0,0,0,0,0,NULL,NULL)"),
            params![id, owner, target, domain, src.host.trim().to_ascii_lowercase(), src.port as i64, src.security, src.username.trim(), sealed, src.insecure as i64, src.preset, now],
        )
        .map_err(internal)?;
    kick(state);
    job_json(state, &get_job(&state.db, &id)?.ok_or_else(|| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "internal", "job vanished"))?)
}

fn remove_job(db: &Db, id: &str) -> Result<(), ApiError> {
    let c = db.c();
    for sql in ["DELETE FROM import_seen WHERE job = ?1", "DELETE FROM import_folders WHERE job = ?1", "DELETE FROM import_jobs WHERE id = ?1"] {
        c.execute(sql, params![id]).map_err(internal)?;
    }
    Ok(())
}

fn sync_job(state: &AppState, j: &Job) -> Result<(), ApiError> {
    if j.state == "queued" || j.state == "running" {
        return Err(ApiError::new(StatusCode::CONFLICT, "already_running", "this import is already running"));
    }
    if j.secret.is_none() {
        return Err(ApiError::new(StatusCode::CONFLICT, "no_password", "the saved password was deleted; start a new import"));
    }
    set(&state.db, &j.id, "state = 'queued', phase = 'Waiting to start', error = NULL", params![])?;
    kick(state);
    Ok(())
}

async fn test_source(state: &AppState, src: Source) -> Result<Value, ApiError> {
    let sec = check_source(state, &src)?;
    let mut c = open(state, &src, sec).await?;
    let folders = c.list().await.map_err(imap_error)?;
    let mut out = Vec::new();
    let mut total = 0u64;
    for f in folders.iter().take(200) {
        let d = map_folder(f);
        let count = if d.skip.is_some() { 0 } else { c.examine(&f.raw).await.map(|(n, _)| n).unwrap_or(0) };
        if d.skip.is_none() {
            total += count;
        }
        out.push(json!({"name": f.name, "messages": count, "mapsTo": if d.skip.is_some() { Value::Null } else { json!(dest_label(&d)) }, "skip": d.skip}));
    }
    c.logout().await;
    Ok(json!({"ok": true, "folders": out, "totalMessages": total}))
}

fn in_workspace(state: &AppState, admin: &Admin, j: &Job) -> bool {
    crate::domains_setup::workspace_domains(state, &admin.domain).contains(&j.domain)
}

fn not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such import")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminCreate {
    target: String,
    #[serde(flatten)]
    source: Source,
}

/// `GET /api/v1/admin/import/jobs`
pub async fn admin_list(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let mut jobs = Vec::new();
    for d in &crate::domains_setup::workspace_domains(&state, &admin.domain) {
        jobs.extend(jobs_where(&state.db, "domain = ?1", d)?);
    }
    jobs.sort_by_key(|j| std::cmp::Reverse(j.created_at));
    Ok(Json(Value::Array(jobs.iter().map(|j| job_json(&state, j)).collect::<Result<_, _>>()?)))
}

/// `POST /api/v1/admin/import/jobs {target, host, port, security, username, password}`
pub async fn admin_create(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: AdminCreate = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"target\", \"host\", \"username\", \"password\"}"))?;
    let target = b.target.trim().to_ascii_lowercase();
    let result = async {
        let exists = admin::stalwart(&state).list_managed().await?.iter().any(|a| a.email == target && admin::in_scope(&state, &admin, a));
        if !exists {
            return Err(ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such person in this workspace"));
        }
        create_job(&state, &admin.email, &target, b.source).await
    }
    .await;
    admin::audit(&state, &admin, "import.start", &target, result.as_ref().map(|_| ()));
    Ok((StatusCode::CREATED, Json(result?)))
}

/// `GET /api/v1/admin/import/jobs/{id}`
pub async fn admin_get(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let j = get_job(&state.db, &id)?.filter(|j| in_workspace(&state, &admin, j)).ok_or_else(not_found)?;
    Ok(Json(job_json(&state, &j)?))
}

/// `POST /api/v1/admin/import/jobs/{id}/sync`: copy what arrived since (also resumes a stopped job).
pub async fn admin_sync(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let j = get_job(&state.db, &id)?.filter(|j| in_workspace(&state, &admin, j)).ok_or_else(not_found)?;
    let r = sync_job(&state, &j);
    admin::audit(&state, &admin, "import.sync", &j.target, r.as_ref().map(|_| ()));
    r?;
    Ok(Json(job_json(&state, &get_job(&state.db, &id)?.ok_or_else(not_found)?)?))
}

/// `DELETE /api/v1/admin/import/jobs/{id}`: stop, and forget the saved password. Copied mail stays.
pub async fn admin_delete(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<StatusCode, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let j = get_job(&state.db, &id)?.filter(|j| in_workspace(&state, &admin, j)).ok_or_else(not_found)?;
    let r = remove_job(&state.db, &id);
    admin::audit(&state, &admin, "import.remove", &j.target, r.as_ref().copied());
    r.map(|()| StatusCode::NO_CONTENT)
}

/// `POST /api/v1/admin/import/test`: connect, sign in, and show what would be copied.
pub async fn admin_test(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let _admin = require_admin(&state, &method, &headers)?;
    let src: Source = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"host\", \"username\", \"password\"}"))?;
    Ok(Json(test_source(&state, src).await?))
}

fn me(state: &AppState, method: &Method, headers: &HeaderMap) -> Result<String, ApiError> {
    Ok(crate::auth::require_session(state, method, headers)?.email.trim().to_ascii_lowercase())
}

/// `GET /api/v1/import/jobs`: the signed-in person's own imports.
pub async fn my_list(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let email = me(&state, &method, &headers)?;
    let jobs = jobs_where(&state.db, "target = ?1", &email)?;
    Ok(Json(Value::Array(jobs.iter().map(|j| job_json(&state, j)).collect::<Result<_, _>>()?)))
}

/// `POST /api/v1/import/jobs`: copy another mailbox into the signed-in person's own.
pub async fn my_create(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let email = me(&state, &method, &headers)?;
    let src: Source = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"host\", \"username\", \"password\"}"))?;
    let r = create_job(&state, &email, &email, src).await;
    crate::security::record(&state, &email, "import.start", &email, if r.is_ok() { "ok" } else { "error" }, &crate::security::peer(&headers));
    Ok((StatusCode::CREATED, Json(r?)))
}

fn mine(state: &AppState, email: &str, id: &str) -> Result<Job, ApiError> {
    get_job(&state.db, id)?.filter(|j| j.target == email).ok_or_else(not_found)
}

pub async fn my_get(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let email = me(&state, &method, &headers)?;
    Ok(Json(job_json(&state, &mine(&state, &email, &id)?)?))
}

pub async fn my_sync(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    let email = me(&state, &method, &headers)?;
    let j = mine(&state, &email, &id)?;
    sync_job(&state, &j)?;
    Ok(Json(job_json(&state, &mine(&state, &email, &id)?)?))
}

pub async fn my_delete(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<StatusCode, ApiError> {
    let email = me(&state, &method, &headers)?;
    mine(&state, &email, &id)?;
    remove_job(&state.db, &id).map(|()| StatusCode::NO_CONTENT)
}

pub async fn my_test(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    me(&state, &method, &headers)?;
    let src: Source = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {\"host\", \"username\", \"password\"}"))?;
    Ok(Json(test_source(&state, src).await?))
}

/* ---------------- contacts and calendars from files ---------------- */

const CONTACTS: [&str; 3] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:contacts", "urn:ietf:params:jmap:contacts:parse"];
const CALENDARS: [&str; 3] = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:calendars", "urn:ietf:params:jmap:calendars:parse"];

/// Remove the nulls and server-only fields a parsed object carries so it can be created.
fn creatable(mut v: Value, drop: &[&str]) -> Value {
    if let Some(o) = v.as_object_mut() {
        o.retain(|k, x| !x.is_null() && !drop.contains(&k.as_str()));
    }
    v
}

fn first_email(card: &Value) -> Option<String> {
    card["emails"].as_object().and_then(|m| m.values().next()).and_then(|e| e["address"].as_str()).map(|s| s.trim().to_ascii_lowercase())
}

#[derive(Deserialize, Default)]
pub struct FileQuery {
    #[serde(default)]
    pub dry_run: Option<String>,
}

/// `POST /api/v1/import/contacts` with the vCard file as the body (`.vcf`).
pub async fn my_contacts(State(state): State<AppState>, method: Method, headers: HeaderMap, Query(_q): Query<FileQuery>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let email = me(&state, &method, &headers)?;
    let r = import_contacts(&state, &email, body.to_vec()).await;
    crate::security::record(&state, &email, "import.contacts", &email, if r.is_ok() { "ok" } else { "error" }, &crate::security::peer(&headers));
    Ok(Json(r?))
}

async fn import_contacts(state: &AppState, email: &str, file: Vec<u8>) -> Result<Value, ApiError> {
    if file.is_empty() || file.len() > MAX_FILE {
        return Err(bad("bad_file", "choose a .vcf file under 10 MB"));
    }
    if !file.windows(11).any(|w| w.eq_ignore_ascii_case(b"BEGIN:VCARD")) {
        return Err(bad("bad_file", "that does not look like a vCard (.vcf) file"));
    }
    let sw = admin::stalwart(state);
    let account = sw.user_account(email).await?;
    let blob = sw.user_upload(email, &account, file, "text/vcard").await?;
    let r = sw.user_call(email, &CONTACTS, json!([
        ["ContactCard/parse", {"accountId": account, "blobIds": [blob]}, "p"],
        ["AddressBook/get", {"accountId": account}, "b"],
        ["ContactCard/query", {"accountId": account}, "q"],
        ["ContactCard/get", {"accountId": account, "#ids": {"resultOf": "q", "name": "ContactCard/query", "path": "/ids"}, "properties": ["emails"]}, "g"]
    ])).await?;
    let cards = r[0][1].pointer(&format!("/parsed/{blob}")).and_then(Value::as_array).cloned().ok_or_else(|| bad("bad_file", "Stalwart could not read that file as vCards"))?;
    let book = r[1][1]["list"].as_array().and_then(|l| l.iter().find(|b| b["isDefault"] == true).or_else(|| l.first())).and_then(|b| b["id"].as_str()).ok_or_else(|| ApiError::upstream("no address book"))?.to_string();
    let have: HashSet<String> = r[3][1]["list"].as_array().map(|l| l.iter().filter_map(first_email).collect()).unwrap_or_default();
    let (mut create, mut skipped) = (serde_json::Map::new(), 0usize);
    let mut seen_here: HashSet<String> = HashSet::new();
    for (i, c) in cards.into_iter().enumerate() {
        if let Some(e) = first_email(&c) {
            if have.contains(&e) || !seen_here.insert(e) {
                skipped += 1;
                continue;
            }
        }
        let mut c = creatable(c, &["id", "vCard", "uid", "created", "updated", "addressBookIds"]);
        c["addressBookIds"] = json!({ &book: true });
        create.insert(format!("c{i}"), c);
    }
    let total = create.len();
    let (mut added, mut failed) = (0usize, 0usize);
    let keys: Vec<String> = create.keys().cloned().collect();
    for chunk in keys.chunks(100) {
        let part: serde_json::Map<String, Value> = chunk.iter().filter_map(|k| create.get(k).map(|v| (k.clone(), v.clone()))).collect();
        let r = sw.user_call(email, &CONTACTS, json!([["ContactCard/set", {"accountId": account, "create": part}, "s"]])).await?;
        added += r[0][1]["created"].as_object().map_or(0, |m| m.len());
        failed += r[0][1]["notCreated"].as_object().map_or(0, |m| m.len());
    }
    let _ = total;
    Ok(json!({"imported": added, "skipped": skipped, "failed": failed}))
}

/// `POST /api/v1/import/calendar` with the iCalendar file as the body (`.ics`).
pub async fn my_calendar(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let email = me(&state, &method, &headers)?;
    let r = import_calendar(&state, &email, body.to_vec()).await;
    crate::security::record(&state, &email, "import.calendar", &email, if r.is_ok() { "ok" } else { "error" }, &crate::security::peer(&headers));
    Ok(Json(r?))
}

async fn import_calendar(state: &AppState, email: &str, file: Vec<u8>) -> Result<Value, ApiError> {
    if file.is_empty() || file.len() > MAX_FILE {
        return Err(bad("bad_file", "choose a .ics file under 10 MB"));
    }
    if !file.windows(15).any(|w| w.eq_ignore_ascii_case(b"BEGIN:VCALENDAR")) {
        return Err(bad("bad_file", "that does not look like a calendar (.ics) file"));
    }
    let sw = admin::stalwart(state);
    let account = sw.user_account(email).await?;
    let blob = sw.user_upload(email, &account, file, "text/calendar").await?;
    let r = sw.user_call(email, &CALENDARS, json!([
        ["CalendarEvent/parse", {"accountId": account, "blobIds": [blob]}, "p"],
        ["Calendar/get", {"accountId": account}, "c"],
        ["CalendarEvent/query", {"accountId": account}, "q"],
        ["CalendarEvent/get", {"accountId": account, "#ids": {"resultOf": "q", "name": "CalendarEvent/query", "path": "/ids"}, "properties": ["uid"]}, "g"]
    ])).await?;
    let events = r[0][1].pointer(&format!("/parsed/{blob}")).and_then(Value::as_array).cloned().ok_or_else(|| bad("bad_file", "Stalwart could not read that file as a calendar"))?;
    let cal = r[1][1]["list"].as_array().and_then(|l| l.iter().find(|b| b["isDefault"] == true).or_else(|| l.first())).and_then(|b| b["id"].as_str()).ok_or_else(|| ApiError::upstream("no calendar"))?.to_string();
    let have: HashSet<String> = r[3][1]["list"].as_array().map(|l| l.iter().filter_map(|e| e["uid"].as_str().map(str::to_string)).collect()).unwrap_or_default();
    let mut create = serde_json::Map::new();
    let mut skipped = 0usize;
    for (i, e) in events.into_iter().enumerate() {
        if e["uid"].as_str().is_some_and(|u| have.contains(u)) {
            skipped += 1;
            continue;
        }
        let mut e = creatable(e, &["id", "baseEventId", "isDraft", "isOrigin", "calendarIds", "iCalendar"]);
        e["calendarIds"] = json!({ &cal: true });
        create.insert(format!("e{i}"), e);
    }
    let keys: Vec<String> = create.keys().cloned().collect();
    let (mut added, mut failed) = (0usize, 0usize);
    let mut why: Option<String> = None;
    for chunk in keys.chunks(100) {
        let part: serde_json::Map<String, Value> = chunk.iter().filter_map(|k| create.get(k).map(|v| (k.clone(), v.clone()))).collect();
        // No scheduling messages: importing an old calendar must not email its attendees.
        let r = sw.user_call(email, &CALENDARS, json!([["CalendarEvent/set", {"accountId": account, "create": part, "sendSchedulingMessages": false}, "s"]])).await?;
        added += r[0][1]["created"].as_object().map_or(0, |m| m.len());
        if let Some(nc) = r[0][1]["notCreated"].as_object() {
            failed += nc.len();
            why = nc.values().next().and_then(|e| e["type"].as_str().map(str::to_string));
        }
    }
    Ok(json!({"imported": added, "skipped": skipped, "failed": failed, "reason": why}))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn f(name: &str, delim: &str, attrs: &[&str]) -> Folder {
        Folder { attrs: attrs.iter().map(|s| s.to_string()).collect(), delimiter: Some(delim.into()), name: name.into(), raw: name.into() }
    }

    #[test]
    fn standard_folders_map_to_roles() {
        let role = |n: &str, a: &[&str]| map_folder(&f(n, "/", a)).role;
        assert_eq!(role("INBOX", &[]), Some("inbox"));
        assert_eq!(role("[Gmail]/Sent Mail", &["\\Sent"]), Some("sent"));
        assert_eq!(role("Sent Items", &[]), Some("sent"));
        assert_eq!(role("Deleted Items", &[]), Some("trash"));
        assert_eq!(role("[Gmail]/Spam", &["\\Junk"]), Some("junk"));
        assert_eq!(role("Junk E-mail", &[]), Some("junk"));
        assert_eq!(role("Drafts", &["\\Drafts"]), Some("drafts"));
        assert_eq!(role("Archive", &[]), Some("archive"));
    }

    #[test]
    fn custom_folders_keep_their_hierarchy() {
        assert_eq!(map_folder(&f("Clients/Acme", "/", &[])).path, vec!["Clients", "Acme"]);
        assert_eq!(map_folder(&f("INBOX.Clients.Acme", ".", &[])).path, vec!["Clients", "Acme"], "Courier style: the INBOX prefix goes");
        assert_eq!(map_folder(&f("[Gmail]/Receipts", "/", &[])).path, vec!["Receipts"]);
        assert_eq!(map_folder(&f("Projects", "/", &[])).path, vec!["Projects"]);
    }

    #[test]
    fn views_and_unselectable_folders_are_skipped_all_mail_goes_last() {
        assert!(map_folder(&f("[Gmail]/Starred", "/", &["\\Flagged"])).skip.is_some());
        assert!(map_folder(&f("[Gmail]/Important", "/", &["\\Important"])).skip.is_some());
        assert!(map_folder(&f("Shared", "/", &["\\Noselect"])).skip.is_some());
        let all = map_folder(&f("[Gmail]/All Mail", "/", &["\\All"]));
        assert!(all.is_all && all.skip.is_none() && all.role == Some("archive"));
    }

    #[test]
    fn flags_become_keywords() {
        let k = keywords(&["\\Seen".into(), "\\Flagged".into(), "$Forwarded".into(), "\\Recent".into(), "Work".into(), "\\Deleted".into()]);
        let mut names: Vec<&String> = k.keys().collect();
        names.sort();
        assert_eq!(names, vec!["$flagged", "$forwarded", "$seen"]);
    }

    #[test]
    fn only_public_addresses_pass_the_ssrf_guard() {
        for ok in ["8.8.8.8", "142.250.1.1", "2606:4700:4700::1111"] {
            assert!(is_public_ip(ok.parse().unwrap()), "{ok}");
        }
        for bad in ["127.0.0.1", "10.0.0.5", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "224.0.0.1"] {
            assert!(!is_public_ip(bad.parse().unwrap()), "{bad}");
        }
    }

    #[test]
    fn presets_are_complete() {
        assert!(PRESETS.iter().any(|p| p.id == "gmail" && p.host == "imap.gmail.com" && p.port == 993));
        assert!(PRESETS.iter().all(|p| !p.help.is_empty()));
    }

    #[test]
    fn creatable_drops_nulls_and_server_fields() {
        let v = creatable(json!({"@type": "Event", "id": null, "uid": "x", "calendarIds": null, "iCalendar": {"a": 1}, "title": "t"}), &["id", "iCalendar", "calendarIds"]);
        assert_eq!(v, json!({"@type": "Event", "uid": "x", "title": "t"}));
    }
}
