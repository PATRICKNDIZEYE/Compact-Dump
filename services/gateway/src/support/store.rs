//! The conversation store (SQLite, the gateway's own database).
//!
//! - `support_conversations`: one row per conversation: who (a member's
//!   mailbox, or a visitor's pending signup), the allow-listed context snapshot,
//!   status (`open` needs the team, `pending` waits on the customer, `solved`),
//!   mode (`assistant` or `human`), assignee, rating, token use, unread
//!   counters and the email thread's references.
//! - `support_messages`: author `customer`, `assistant`, `staff` or `system`;
//!   kind `text`, `note` (internal, never shown to the customer), `event`
//!   (handoff, action, rating) or `share` (a message the customer chose to
//!   share: subject and first line only).
//! - `support_actions`: actions the assistant proposed; they run only when the
//!   customer presses the confirmation button.
//! - `support_usage`: tokens per day (the daily cap).

use rusqlite::{params, OptionalExtension, Row};
use serde_json::{json, Value};

use crate::{db::{self, Db}, error::ApiError};

type R<T> = Result<T, ApiError>;

pub fn init(db: &Db) -> Result<(), rusqlite::Error> {
    let c = db.c();
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS support_conversations (
            id TEXT PRIMARY KEY, actor_kind TEXT NOT NULL, owner_key TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
            workspace_id TEXT, subject TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', mode TEXT NOT NULL DEFAULT 'assistant',
            assignee TEXT, surface TEXT NOT NULL DEFAULT '', context TEXT NOT NULL DEFAULT '{}', handoff_reason TEXT, handoff_at INTEGER,
            first_response_at INTEGER, rating TEXT, rating_comment TEXT, rated_at INTEGER, tokens INTEGER NOT NULL DEFAULT 0,
            customer_unread INTEGER NOT NULL DEFAULT 0, staff_unread INTEGER NOT NULL DEFAULT 0, thread_refs TEXT NOT NULL DEFAULT '',
            created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_customer_at INTEGER, solved_at INTEGER);
         CREATE INDEX IF NOT EXISTS support_conversations_owner ON support_conversations (owner_key, updated_at);
         CREATE INDEX IF NOT EXISTS support_conversations_queue ON support_conversations (mode, status, updated_at);
         CREATE TABLE IF NOT EXISTS support_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL REFERENCES support_conversations (id) ON DELETE CASCADE,
            author TEXT NOT NULL, staff_email TEXT, kind TEXT NOT NULL DEFAULT 'text', body TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}',
            created_at INTEGER NOT NULL);
         CREATE INDEX IF NOT EXISTS support_messages_conversation ON support_messages (conversation_id, id);
         CREATE TABLE IF NOT EXISTS support_actions (
            id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES support_conversations (id) ON DELETE CASCADE, kind TEXT NOT NULL,
            args TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL, created_at INTEGER NOT NULL, decided_at INTEGER, result TEXT);
         CREATE TABLE IF NOT EXISTS support_usage (day INTEGER PRIMARY KEY, tokens INTEGER NOT NULL);
         CREATE TABLE IF NOT EXISTS support_usage_ws (day INTEGER NOT NULL, workspace_id TEXT NOT NULL, tokens INTEGER NOT NULL, PRIMARY KEY (day, workspace_id));",
    )?;
    // Added after the first version: the hash of the single-use confirmation token of a proposed action.
    let has: bool = c.prepare("SELECT 1 FROM pragma_table_info('support_actions') WHERE name = 'token_hash'")?.exists([])?;
    if !has {
        c.execute_batch("ALTER TABLE support_actions ADD COLUMN token_hash TEXT")?;
    }
    Ok(())
}

#[derive(Debug, Clone)]
pub struct Conversation {
    pub id: String,
    /// `member` or `visitor`.
    pub actor_kind: String,
    /// `m:<email>` or `v:<signup draft id>`: who may read it.
    pub owner_key: String,
    pub email: String,
    pub name: String,
    pub workspace_id: Option<String>,
    pub subject: String,
    pub status: String,
    pub mode: String,
    pub assignee: Option<String>,
    pub surface: String,
    pub context: Value,
    pub handoff_reason: Option<String>,
    pub handoff_at: Option<i64>,
    pub first_response_at: Option<i64>,
    pub rating: Option<String>,
    pub rating_comment: Option<String>,
    pub rated_at: Option<i64>,
    pub tokens: i64,
    pub customer_unread: i64,
    pub staff_unread: i64,
    /// Message-IDs of the emails sent so far (space separated), for threading.
    pub thread_refs: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub last_customer_at: Option<i64>,
    pub solved_at: Option<i64>,
}

const CCOLS: &str = "id, actor_kind, owner_key, email, name, workspace_id, subject, status, mode, assignee, surface, context, handoff_reason, handoff_at,
    first_response_at, rating, rating_comment, rated_at, tokens, customer_unread, staff_unread, thread_refs, created_at, updated_at, last_customer_at, solved_at";

fn conv_of(r: &Row) -> rusqlite::Result<Conversation> {
    Ok(Conversation {
        id: r.get(0)?,
        actor_kind: r.get(1)?,
        owner_key: r.get(2)?,
        email: r.get(3)?,
        name: r.get(4)?,
        workspace_id: r.get(5)?,
        subject: r.get(6)?,
        status: r.get(7)?,
        mode: r.get(8)?,
        assignee: r.get(9)?,
        surface: r.get(10)?,
        context: serde_json::from_str(&r.get::<_, String>(11)?).unwrap_or_else(|_| json!({})),
        handoff_reason: r.get(12)?,
        handoff_at: r.get(13)?,
        first_response_at: r.get(14)?,
        rating: r.get(15)?,
        rating_comment: r.get(16)?,
        rated_at: r.get(17)?,
        tokens: r.get(18)?,
        customer_unread: r.get(19)?,
        staff_unread: r.get(20)?,
        thread_refs: r.get(21)?,
        created_at: r.get(22)?,
        updated_at: r.get(23)?,
        last_customer_at: r.get(24)?,
        solved_at: r.get(25)?,
    })
}

pub struct New<'a> {
    pub actor_kind: &'a str,
    pub owner_key: &'a str,
    pub email: &'a str,
    pub name: &'a str,
    pub workspace_id: Option<&'a str>,
    pub surface: &'a str,
    pub context: &'a Value,
}

pub fn new_id(prefix: &str) -> String {
    format!("{prefix}_{}", &crate::session::new_id()[..20])
}

pub fn create(db: &Db, n: &New) -> R<Conversation> {
    let id = new_id("cv");
    let now = db::now();
    db.c()
        .execute(
            "INSERT INTO support_conversations (id, actor_kind, owner_key, email, name, workspace_id, surface, context, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
            params![id, n.actor_kind, n.owner_key, n.email, n.name, n.workspace_id, n.surface, n.context.to_string(), now],
        )
        .map_err(db::internal)?;
    get(db, &id)?.ok_or_else(|| ApiError::new(axum::http::StatusCode::INTERNAL_SERVER_ERROR, "internal", "storage error"))
}

pub fn get(db: &Db, id: &str) -> R<Option<Conversation>> {
    db.c().query_row(&format!("SELECT {CCOLS} FROM support_conversations WHERE id = ?1"), params![id], conv_of).optional().map_err(db::internal)
}

pub fn for_owner(db: &Db, owner_key: &str, limit: i64) -> R<Vec<Conversation>> {
    let c = db.c();
    let mut st = c.prepare(&format!("SELECT {CCOLS} FROM support_conversations WHERE owner_key = ?1 ORDER BY updated_at DESC, id LIMIT ?2")).map_err(db::internal)?;
    let v = st.query_map(params![owner_key, limit], conv_of).map_err(db::internal)?.collect::<Result<Vec<_>, _>>().map_err(db::internal)?;
    Ok(v)
}

pub fn for_email(db: &Db, email: &str, except: &str, limit: i64) -> R<Vec<Conversation>> {
    let c = db.c();
    let mut st = c.prepare(&format!("SELECT {CCOLS} FROM support_conversations WHERE email = ?1 AND id != ?2 ORDER BY updated_at DESC LIMIT ?3")).map_err(db::internal)?;
    let v = st.query_map(params![email, except, limit], conv_of).map_err(db::internal)?.collect::<Result<Vec<_>, _>>().map_err(db::internal)?;
    Ok(v)
}

pub struct Filter<'a> {
    pub status: Option<&'a str>,
    pub mode: Option<&'a str>,
    /// `me` handled by the caller; `none` for unassigned.
    pub assignee: Option<&'a str>,
    pub q: Option<&'a str>,
    pub workspace: Option<&'a str>,
    pub limit: i64,
    pub offset: i64,
}

/// The queue for staff: newest activity first, with the total before paging.
pub fn queue(db: &Db, f: &Filter) -> R<(i64, Vec<Conversation>)> {
    let mut wh = vec!["1 = 1".to_string()];
    let mut args: Vec<rusqlite::types::Value> = Vec::new();
    fn push(wh: &mut Vec<String>, args: &mut Vec<rusqlite::types::Value>, col: &str, v: &str) {
        args.push(v.to_string().into());
        wh.push(format!("{col} = ?{}", args.len()));
    }
    if let Some(s) = f.status {
        push(&mut wh, &mut args, "status", s);
    }
    if let Some(m) = f.mode {
        push(&mut wh, &mut args, "mode", m);
    }
    match f.assignee {
        Some("none") => wh.push("assignee IS NULL".into()),
        Some(a) => push(&mut wh, &mut args, "assignee", a),
        None => {}
    }
    if let Some(w) = f.workspace {
        push(&mut wh, &mut args, "workspace_id", w);
    }
    if let Some(q) = f.q.map(str::trim).filter(|q| !q.is_empty()) {
        let like = format!("%{}%", q.to_ascii_lowercase().replace(['%', '_'], ""));
        args.push(like.clone().into());
        let n = args.len();
        wh.push(format!("(lower(email) LIKE ?{n} OR lower(subject) LIKE ?{n} OR lower(name) LIKE ?{n} OR id = ?{})", n + 1));
        args.push(q.to_string().into());
    }
    let w = wh.join(" AND ");
    let c = db.c();
    let total: i64 = c.query_row(&format!("SELECT COUNT(*) FROM support_conversations WHERE {w}"), rusqlite::params_from_iter(args.iter()), |r| r.get(0)).map_err(db::internal)?;
    let mut a2 = args.clone();
    a2.push(f.limit.into());
    a2.push(f.offset.into());
    let (nl, no) = (a2.len() - 1, a2.len());
    let mut st = c.prepare(&format!("SELECT {CCOLS} FROM support_conversations WHERE {w} ORDER BY updated_at DESC, id LIMIT ?{nl} OFFSET ?{no}")).map_err(db::internal)?;
    let v = st.query_map(rusqlite::params_from_iter(a2.iter()), conv_of).map_err(db::internal)?.collect::<Result<Vec<_>, _>>().map_err(db::internal)?;
    Ok((total, v))
}

/// Counts for the queue's tabs.
pub fn counts(db: &Db, me: &str) -> R<Value> {
    let c = db.c();
    let one = |sql: &str, p: &[&dyn rusqlite::ToSql]| -> R<i64> { c.query_row(sql, p, |r| r.get(0)).map_err(db::internal) };
    Ok(json!({
        "open": one("SELECT COUNT(*) FROM support_conversations WHERE mode = 'human' AND status = 'open'", &[])?,
        "pending": one("SELECT COUNT(*) FROM support_conversations WHERE mode = 'human' AND status = 'pending'", &[])?,
        "solved": one("SELECT COUNT(*) FROM support_conversations WHERE mode = 'human' AND status = 'solved'", &[])?,
        "unassigned": one("SELECT COUNT(*) FROM support_conversations WHERE mode = 'human' AND status = 'open' AND assignee IS NULL", &[])?,
        "mine": one("SELECT COUNT(*) FROM support_conversations WHERE mode = 'human' AND status != 'solved' AND assignee = ?1", &[&me])?,
        "assistantOnly": one("SELECT COUNT(*) FROM support_conversations WHERE mode = 'assistant'", &[])?,
    }))
}

/// Run one UPDATE on a conversation (always bumps `updated_at`).
pub fn update(db: &Db, id: &str, set: &str, args: &[&dyn rusqlite::ToSql]) -> R<()> {
    let n = args.len();
    let sql = format!("UPDATE support_conversations SET {set}, updated_at = ?{} WHERE id = ?{}", n + 1, n + 2);
    let now = db::now();
    let mut all: Vec<&dyn rusqlite::ToSql> = args.to_vec();
    all.push(&now);
    all.push(&id);
    db.c().execute(&sql, all.as_slice()).map_err(db::internal)?;
    Ok(())
}

/* ---------------- messages ---------------- */

#[derive(Debug, Clone)]
pub struct Message {
    pub id: i64,
    pub conversation_id: String,
    pub author: String,
    pub staff_email: Option<String>,
    pub kind: String,
    pub body: String,
    pub meta: Value,
    pub created_at: i64,
}

fn msg_of(r: &Row) -> rusqlite::Result<Message> {
    Ok(Message {
        id: r.get(0)?,
        conversation_id: r.get(1)?,
        author: r.get(2)?,
        staff_email: r.get(3)?,
        kind: r.get(4)?,
        body: r.get(5)?,
        meta: serde_json::from_str(&r.get::<_, String>(6)?).unwrap_or_else(|_| json!({})),
        created_at: r.get(7)?,
    })
}

const MCOLS: &str = "id, conversation_id, author, staff_email, kind, body, meta, created_at";

pub fn add_message(db: &Db, conv: &str, author: &str, staff_email: Option<&str>, kind: &str, body: &str, meta: &Value) -> R<Message> {
    let now = db::now();
    let c = db.c();
    c.execute(
        "INSERT INTO support_messages (conversation_id, author, staff_email, kind, body, meta, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![conv, author, staff_email, kind, body, meta.to_string(), now],
    )
    .map_err(db::internal)?;
    let id = c.last_insert_rowid();
    c.execute("UPDATE support_conversations SET updated_at = ?2 WHERE id = ?1", params![conv, now]).map_err(db::internal)?;
    Ok(Message { id, conversation_id: conv.into(), author: author.into(), staff_email: staff_email.map(Into::into), kind: kind.into(), body: body.into(), meta: meta.clone(), created_at: now })
}

pub fn messages(db: &Db, conv: &str) -> R<Vec<Message>> {
    let c = db.c();
    let mut st = c.prepare(&format!("SELECT {MCOLS} FROM support_messages WHERE conversation_id = ?1 ORDER BY id")).map_err(db::internal)?;
    let v = st.query_map(params![conv], msg_of).map_err(db::internal)?.collect::<Result<Vec<_>, _>>().map_err(db::internal)?;
    Ok(v)
}

pub fn set_meta(db: &Db, id: i64, meta: &Value) -> R<()> {
    db.c().execute("UPDATE support_messages SET meta = ?2 WHERE id = ?1", params![id, meta.to_string()]).map_err(db::internal)?;
    Ok(())
}

/* ---------------- proposed actions ---------------- */

#[derive(Debug, Clone)]
pub struct Action {
    pub id: String,
    pub conversation_id: String,
    pub kind: String,
    pub args: Value,
    /// `proposed`, `done`, `failed`, `cancelled` or `expired`.
    pub status: String,
    pub created_at: i64,
    pub decided_at: Option<i64>,
    pub result: Option<String>,
}

fn action_of(r: &Row) -> rusqlite::Result<Action> {
    Ok(Action {
        id: r.get(0)?,
        conversation_id: r.get(1)?,
        kind: r.get(2)?,
        args: serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_else(|_| json!({})),
        status: r.get(4)?,
        created_at: r.get(5)?,
        decided_at: r.get(6)?,
        result: r.get(7)?,
    })
}

/// A proposed action and its single-use confirmation token (only its hash is stored; the token goes to the
/// person's widget, never to the model).
pub fn add_action(db: &Db, conv: &str, kind: &str, args: &Value) -> R<(Action, String)> {
    let id = new_id("act");
    let token = crate::session::new_id();
    let now = db::now();
    db.c()
        .execute(
            "INSERT INTO support_actions (id, conversation_id, kind, args, status, created_at, token_hash) VALUES (?1, ?2, ?3, ?4, 'proposed', ?5, ?6)",
            params![id, conv, kind, args.to_string(), now, crate::workspaces::sha256_hex(&token)],
        )
        .map_err(db::internal)?;
    Ok((Action { id, conversation_id: conv.into(), kind: kind.into(), args: args.clone(), status: "proposed".into(), created_at: now, decided_at: None, result: None }, token))
}

/// Does `token` confirm action `id`? (constant-time compare of hashes)
pub fn token_ok(db: &Db, id: &str, token: &str) -> R<bool> {
    let h: Option<Option<String>> = db.c().query_row("SELECT token_hash FROM support_actions WHERE id = ?1", params![id], |r| r.get(0)).optional().map_err(db::internal)?;
    Ok(h.flatten().is_some_and(|h| crate::crypto::digest_eq(&h, &crate::workspaces::sha256_hex(token))))
}

pub fn action(db: &Db, id: &str) -> R<Option<Action>> {
    db.c()
        .query_row("SELECT id, conversation_id, kind, args, status, created_at, decided_at, result FROM support_actions WHERE id = ?1", params![id], action_of)
        .optional()
        .map_err(db::internal)
}

/// Move a proposed action to its outcome. False when it was already decided (a double click, a replay).
pub fn decide_action(db: &Db, id: &str, status: &str, result: &str) -> R<bool> {
    let n = db
        .c()
        .execute("UPDATE support_actions SET status = ?2, decided_at = ?3, result = ?4 WHERE id = ?1 AND status = 'proposed'", params![id, status, db::now(), result])
        .map_err(db::internal)?;
    Ok(n == 1)
}

/// Status of every action of a conversation (to render cards).
pub fn action_states(db: &Db, conv: &str) -> R<std::collections::HashMap<String, (String, Option<String>)>> {
    let c = db.c();
    let mut st = c.prepare("SELECT id, status, result FROM support_actions WHERE conversation_id = ?1").map_err(db::internal)?;
    let v = st
        .query_map(params![conv], |r| Ok((r.get::<_, String>(0)?, (r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?))))
        .map_err(db::internal)?
        .collect::<Result<std::collections::HashMap<_, _>, _>>()
        .map_err(db::internal)?;
    Ok(v)
}

/* ---------------- token use ---------------- */

pub fn add_usage(db: &Db, conv: &str, tokens: i64) -> R<()> {
    let day = db::now() / 86_400;
    let c = db.c();
    let ws: Option<String> = c.query_row("SELECT workspace_id FROM support_conversations WHERE id = ?1", params![conv], |r| r.get(0)).optional().map_err(db::internal)?.flatten();
    if let Some(ws) = ws {
        c.execute(
            "INSERT INTO support_usage_ws (day, workspace_id, tokens) VALUES (?1, ?2, ?3) ON CONFLICT (day, workspace_id) DO UPDATE SET tokens = tokens + excluded.tokens",
            params![day, ws, tokens],
        )
        .map_err(db::internal)?;
    }
    c.execute("INSERT INTO support_usage (day, tokens) VALUES (?1, ?2) ON CONFLICT (day) DO UPDATE SET tokens = tokens + excluded.tokens", params![day, tokens]).map_err(db::internal)?;
    c.execute("UPDATE support_conversations SET tokens = tokens + ?2 WHERE id = ?1", params![conv, tokens]).map_err(db::internal)?;
    Ok(())
}

pub fn usage_today(db: &Db) -> R<i64> {
    let day = db::now() / 86_400;
    Ok(db.c().query_row("SELECT tokens FROM support_usage WHERE day = ?1", params![day], |r| r.get(0)).optional().map_err(db::internal)?.unwrap_or(0))
}

pub fn workspace_usage_today(db: &Db, ws: &str) -> R<i64> {
    let day = db::now() / 86_400;
    Ok(db.c().query_row("SELECT tokens FROM support_usage_ws WHERE day = ?1 AND workspace_id = ?2", params![day, ws], |r| r.get(0)).optional().map_err(db::internal)?.unwrap_or(0))
}

/// Retention: delete conversations untouched for `days` (messages and actions go with them), and old usage rows.
pub fn purge(db: &Db, now: i64, days: i64) -> R<usize> {
    let c = db.c();
    let n = c.execute("DELETE FROM support_conversations WHERE updated_at < ?1", params![now - days * 86_400]).map_err(db::internal)?;
    c.execute("DELETE FROM support_usage WHERE day < ?1", params![now / 86_400 - 400]).map_err(db::internal)?;
    c.execute("DELETE FROM support_usage_ws WHERE day < ?1", params![now / 86_400 - 400]).map_err(db::internal)?;
    Ok(n)
}
