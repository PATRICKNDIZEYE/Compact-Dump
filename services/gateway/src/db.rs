//! The gateway's own persistent store (SQLite, `FLLARE_DB`).
//!
//! Holds what Stalwart has no place for: per-user preferences, snooze and
//! reminder schedules (so they fire while the user is signed out), and
//! shared-inbox assignments and internal notes. Migrations run on open and are
//! tracked with `PRAGMA user_version`.
//!
//! One connection behind a mutex: every statement here is a short indexed
//! lookup, and no lock is ever held across an `.await`.

use std::{path::Path, sync::Mutex};

use rusqlite::{params, Connection, OptionalExtension};

use crate::error::ApiError;

const MIGRATIONS: &[&str] = &[
    // 1: preferences, schedules, shared-inbox state.
    "CREATE TABLE prefs (
        user TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (user, key));
     CREATE TABLE snoozes (
        user TEXT NOT NULL, email_id TEXT NOT NULL, until INTEGER NOT NULL,
        created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user, email_id));
     CREATE INDEX snoozes_until ON snoozes (until);
     CREATE TABLE reminders (
        user TEXT NOT NULL, email_id TEXT NOT NULL, thread_id TEXT NOT NULL, until INTEGER NOT NULL,
        created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user, email_id));
     CREATE INDEX reminders_until ON reminders (until);
     CREATE TABLE shared_threads (
        account_id TEXT NOT NULL, thread_id TEXT NOT NULL, assignee TEXT,
        updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL,
        PRIMARY KEY (account_id, thread_id));
     CREATE TABLE shared_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, account_id TEXT NOT NULL, thread_id TEXT NOT NULL,
        author TEXT NOT NULL, body TEXT NOT NULL, created_at INTEGER NOT NULL);
     CREATE INDEX shared_notes_thread ON shared_notes (account_id, thread_id);",
    // 2: snoozes may target a shared account ('' = the user's own account).
    "CREATE TABLE snoozes2 (
        user TEXT NOT NULL, account_id TEXT NOT NULL DEFAULT '', email_id TEXT NOT NULL, until INTEGER NOT NULL,
        created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user, account_id, email_id));
     INSERT INTO snoozes2 (user, account_id, email_id, until, created_at, attempts)
        SELECT user, '', email_id, until, created_at, attempts FROM snoozes;
     DROP TABLE snoozes;
     ALTER TABLE snoozes2 RENAME TO snoozes;
     CREATE INDEX snoozes_until ON snoozes (until);",
];

pub struct Db {
    conn: Mutex<Connection>,
}

/// A scheduled item that is due.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Due {
    pub user: String,
    /// Shared account the item lives in; empty for the user's own account.
    pub account: String,
    pub email_id: String,
    pub thread_id: String,
    pub until: i64,
    pub attempts: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reminder {
    pub email_id: String,
    pub thread_id: String,
    pub until: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Assignment {
    pub assignee: Option<String>,
    pub updated_by: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Note {
    pub id: i64,
    pub author: String,
    pub body: String,
    pub created_at: i64,
}

fn internal(e: rusqlite::Error) -> ApiError {
    tracing::error!(error = %e, "database error");
    ApiError::new(axum::http::StatusCode::INTERNAL_SERVER_ERROR, "internal", "storage error")
}

type R<T> = Result<T, ApiError>;

impl Db {
    /// Open (creating if needed) and migrate. `:memory:` gives a private
    /// in-memory database.
    pub fn open(path: &Path) -> Result<Self, rusqlite::Error> {
        let conn = if path.as_os_str() == ":memory:" {
            Connection::open_in_memory()?
        } else {
            if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
                let _ = std::fs::create_dir_all(dir);
            }
            Connection::open(path)?
        };
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.busy_timeout(std::time::Duration::from_secs(5))?;
        migrate(&conn)?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    fn c(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    /* ---------------- prefs ---------------- */

    pub fn prefs(&self, user: &str) -> R<Vec<(String, String)>> {
        let c = self.c();
        let mut st = c.prepare_cached("SELECT key, value FROM prefs WHERE user = ?1 ORDER BY key").map_err(internal)?;
        let rows = st.query_map(params![user], |r| Ok((r.get(0)?, r.get(1)?))).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /// Upsert one preference. `Ok(false)` if the user already has `max_keys`
    /// other keys.
    pub fn put_pref(&self, user: &str, key: &str, value: &str, max_keys: i64, now: i64) -> R<bool> {
        let c = self.c();
        let others: i64 = c
            .query_row("SELECT COUNT(*) FROM prefs WHERE user = ?1 AND key <> ?2", params![user, key], |r| r.get(0))
            .map_err(internal)?;
        if others >= max_keys {
            return Ok(false);
        }
        c.execute(
            "INSERT INTO prefs (user, key, value, updated_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (user, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![user, key, value, now],
        )
        .map_err(internal)?;
        Ok(true)
    }

    pub fn delete_pref(&self, user: &str, key: &str) -> R<bool> {
        let n = self.c().execute("DELETE FROM prefs WHERE user = ?1 AND key = ?2", params![user, key]).map_err(internal)?;
        Ok(n > 0)
    }

    /* ---------------- snoozes ---------------- */

    pub fn snooze_count(&self, user: &str) -> R<i64> {
        self.c().query_row("SELECT COUNT(*) FROM snoozes WHERE user = ?1", params![user], |r| r.get(0)).map_err(internal)
    }

    pub fn add_snoozes(&self, user: &str, account: &str, ids: &[String], until: i64, now: i64) -> R<()> {
        let mut c = self.c();
        let tx = c.transaction().map_err(internal)?;
        for id in ids {
            tx.execute(
                "INSERT INTO snoozes (user, account_id, email_id, until, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (user, account_id, email_id) DO UPDATE SET until = excluded.until, attempts = 0",
                params![user, account, id, until, now],
            )
            .map_err(internal)?;
        }
        tx.commit().map_err(internal)
    }

    pub fn snoozes(&self, user: &str, account: &str) -> R<Vec<(String, i64)>> {
        let c = self.c();
        let mut st = c
            .prepare_cached("SELECT email_id, until FROM snoozes WHERE user = ?1 AND account_id = ?2 ORDER BY until")
            .map_err(internal)?;
        let rows = st.query_map(params![user, account], |r| Ok((r.get(0)?, r.get(1)?))).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn remove_snooze(&self, user: &str, account: &str, id: &str) -> R<bool> {
        let n = self
            .c()
            .execute("DELETE FROM snoozes WHERE user = ?1 AND account_id = ?2 AND email_id = ?3", params![user, account, id])
            .map_err(internal)?;
        Ok(n > 0)
    }

    pub fn due_snoozes(&self, now: i64, limit: i64) -> R<Vec<Due>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(
                "SELECT user, account_id, email_id, attempts, until FROM snoozes WHERE until <= ?1 ORDER BY until LIMIT ?2",
            )
            .map_err(internal)?;
        let rows = st
            .query_map(params![now, limit], |r| {
                Ok(Due {
                    user: r.get(0)?,
                    account: r.get(1)?,
                    email_id: r.get(2)?,
                    thread_id: String::new(),
                    attempts: r.get(3)?,
                    until: r.get(4)?,
                })
            })
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /// Push a failed snooze back with a linear backoff.
    pub fn retry_snooze(&self, user: &str, account: &str, id: &str, next: i64) -> R<()> {
        self.c()
            .execute(
                "UPDATE snoozes SET attempts = attempts + 1, until = ?4 WHERE user = ?1 AND account_id = ?2 AND email_id = ?3",
                params![user, account, id, next],
            )
            .map(|_| ())
            .map_err(internal)
    }

    /* ---------------- reminders ---------------- */

    pub fn reminder_count(&self, user: &str) -> R<i64> {
        self.c().query_row("SELECT COUNT(*) FROM reminders WHERE user = ?1", params![user], |r| r.get(0)).map_err(internal)
    }

    pub fn add_reminder(&self, user: &str, email_id: &str, thread_id: &str, until: i64, now: i64) -> R<()> {
        self.c()
            .execute(
                "INSERT INTO reminders (user, email_id, thread_id, until, created_at) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (user, email_id) DO UPDATE SET thread_id = excluded.thread_id, until = excluded.until, attempts = 0",
                params![user, email_id, thread_id, until, now],
            )
            .map(|_| ())
            .map_err(internal)
    }

    pub fn reminders(&self, user: &str) -> R<Vec<Reminder>> {
        let c = self.c();
        let mut st = c
            .prepare_cached("SELECT email_id, thread_id, until FROM reminders WHERE user = ?1 ORDER BY until")
            .map_err(internal)?;
        let rows = st
            .query_map(params![user], |r| Ok(Reminder { email_id: r.get(0)?, thread_id: r.get(1)?, until: r.get(2)? }))
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn remove_reminder(&self, user: &str, id: &str) -> R<bool> {
        let n = self.c().execute("DELETE FROM reminders WHERE user = ?1 AND email_id = ?2", params![user, id]).map_err(internal)?;
        Ok(n > 0)
    }

    /// Reminders due at `now` (`until <= now`), or every pending one when
    /// `now` is `i64::MAX` (the periodic reply scan).
    pub fn due_reminders(&self, now: i64, limit: i64) -> R<Vec<Due>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(
                "SELECT user, email_id, thread_id, attempts, until FROM reminders WHERE until <= ?1 ORDER BY until LIMIT ?2",
            )
            .map_err(internal)?;
        let rows = st
            .query_map(params![now, limit], |r| {
                Ok(Due {
                    user: r.get(0)?,
                    account: String::new(),
                    email_id: r.get(1)?,
                    thread_id: r.get(2)?,
                    attempts: r.get(3)?,
                    until: r.get(4)?,
                })
            })
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn retry_reminder(&self, user: &str, id: &str, next: i64) -> R<()> {
        self.c()
            .execute(
                "UPDATE reminders SET attempts = attempts + 1, until = ?3 WHERE user = ?1 AND email_id = ?2",
                params![user, id, next],
            )
            .map(|_| ())
            .map_err(internal)
    }

    /* ---------------- shared inboxes ---------------- */

    pub fn assignment(&self, account: &str, thread: &str) -> R<Option<Assignment>> {
        self.c()
            .query_row(
                "SELECT assignee, updated_by, updated_at FROM shared_threads WHERE account_id = ?1 AND thread_id = ?2",
                params![account, thread],
                |r| Ok(Assignment { assignee: r.get(0)?, updated_by: r.get(1)?, updated_at: r.get(2)? }),
            )
            .optional()
            .map_err(internal)
    }

    pub fn set_assignment(&self, account: &str, thread: &str, assignee: Option<&str>, by: &str, now: i64) -> R<()> {
        self.c()
            .execute(
                "INSERT INTO shared_threads (account_id, thread_id, assignee, updated_by, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (account_id, thread_id) DO UPDATE SET assignee = excluded.assignee,
                   updated_by = excluded.updated_by, updated_at = excluded.updated_at",
                params![account, thread, assignee, by, now],
            )
            .map(|_| ())
            .map_err(internal)
    }

    /// `threadId → assignee` for every assigned thread of a shared account.
    pub fn assignments(&self, account: &str) -> R<Vec<(String, String)>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(
                "SELECT thread_id, assignee FROM shared_threads WHERE account_id = ?1 AND assignee IS NOT NULL",
            )
            .map_err(internal)?;
        let rows = st.query_map(params![account], |r| Ok((r.get(0)?, r.get(1)?))).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn notes(&self, account: &str, thread: &str) -> R<Vec<Note>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(
                "SELECT id, author, body, created_at FROM shared_notes WHERE account_id = ?1 AND thread_id = ?2 ORDER BY id",
            )
            .map_err(internal)?;
        let rows = st
            .query_map(params![account, thread], |r| {
                Ok(Note { id: r.get(0)?, author: r.get(1)?, body: r.get(2)?, created_at: r.get(3)? })
            })
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn note_count(&self, account: &str, thread: &str) -> R<i64> {
        self.c()
            .query_row(
                "SELECT COUNT(*) FROM shared_notes WHERE account_id = ?1 AND thread_id = ?2",
                params![account, thread],
                |r| r.get(0),
            )
            .map_err(internal)
    }

    pub fn add_note(&self, account: &str, thread: &str, author: &str, body: &str, now: i64) -> R<Note> {
        let c = self.c();
        c.execute(
            "INSERT INTO shared_notes (account_id, thread_id, author, body, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![account, thread, author, body, now],
        )
        .map_err(internal)?;
        Ok(Note { id: c.last_insert_rowid(), author: author.into(), body: body.into(), created_at: now })
    }

    /// Delete a note. `Ok(None)` if it does not exist, `Ok(Some(false))` if it
    /// belongs to someone else.
    pub fn delete_note(&self, account: &str, thread: &str, id: i64, author: &str) -> R<Option<bool>> {
        let c = self.c();
        let owner: Option<String> = c
            .query_row(
                "SELECT author FROM shared_notes WHERE id = ?1 AND account_id = ?2 AND thread_id = ?3",
                params![id, account, thread],
                |r| r.get(0),
            )
            .optional()
            .map_err(internal)?;
        match owner {
            None => Ok(None),
            Some(o) if o != author => Ok(Some(false)),
            Some(_) => {
                c.execute("DELETE FROM shared_notes WHERE id = ?1", params![id]).map_err(internal)?;
                Ok(Some(true))
            }
        }
    }
}

impl Db {
    /// Forget assignments and notes of a deleted shared account.
    pub fn purge_shared(&self, account: &str) -> R<()> {
        let c = self.c();
        c.execute("DELETE FROM shared_threads WHERE account_id = ?1", params![account]).map_err(internal)?;
        c.execute("DELETE FROM shared_notes WHERE account_id = ?1", params![account]).map_err(internal)?;
        Ok(())
    }
}

fn migrate(conn: &Connection) -> Result<(), rusqlite::Error> {
    let have: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(have.max(0) as usize) {
        conn.execute_batch(&format!("BEGIN; {sql}; PRAGMA user_version = {}; COMMIT;", i + 1))?;
        tracing::info!(version = i + 1, "database migrated");
    }
    Ok(())
}

/// Seconds since the Unix epoch.
pub fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Db {
        Db::open(Path::new(":memory:")).unwrap()
    }

    #[test]
    fn migrations_are_idempotent_on_reopen() {
        let dir = std::env::temp_dir().join(format!("fllare-db-test-{}", std::process::id()));
        let path = dir.join("t.db");
        let _ = std::fs::remove_file(&path);
        {
            let d = Db::open(&path).unwrap();
            assert!(d.put_pref("a@x", "k", "1", 10, 1).unwrap());
        }
        let d = Db::open(&path).unwrap();
        assert_eq!(d.prefs("a@x").unwrap(), vec![("k".to_string(), "1".to_string())]);
        let v: i64 = d.c().query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(v, MIGRATIONS.len() as i64);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn prefs_are_per_user_and_capped() {
        let d = db();
        assert!(d.put_pref("a", "k1", "1", 2, 1).unwrap());
        assert!(d.put_pref("a", "k2", "2", 2, 1).unwrap());
        assert!(!d.put_pref("a", "k3", "3", 2, 1).unwrap(), "third key over the cap");
        assert!(d.put_pref("a", "k2", "22", 2, 2).unwrap(), "overwriting is not a new key");
        assert!(d.put_pref("b", "k1", "x", 2, 1).unwrap());
        assert_eq!(d.prefs("a").unwrap().len(), 2);
        assert_eq!(d.prefs("a").unwrap()[1].1, "22");
        assert!(d.delete_pref("a", "k1").unwrap());
        assert!(!d.delete_pref("a", "k1").unwrap());
        assert_eq!(d.prefs("b").unwrap().len(), 1);
    }

    #[test]
    fn snoozes_due_and_retry() {
        let d = db();
        d.add_snoozes("a", "", &["e1".into(), "e2".into()], 100, 0).unwrap();
        d.add_snoozes("b", "", &["e1".into()], 200, 0).unwrap();
        d.add_snoozes("a", "g1", &["e1".into()], 900, 0).unwrap();
        assert_eq!(d.due_snoozes(99, 10).unwrap().len(), 0);
        assert_eq!(d.due_snoozes(150, 10).unwrap().len(), 2);
        d.retry_snooze("a", "", "e1", 300).unwrap();
        let due = d.due_snoozes(250, 10).unwrap();
        assert_eq!(due.iter().map(|x| (x.user.as_str(), x.email_id.as_str())).collect::<Vec<_>>(), vec![("a", "e2"), ("b", "e1")]);
        assert_eq!(d.due_snoozes(300, 10).unwrap().iter().find(|x| x.email_id == "e1" && x.user == "a" && x.account.is_empty()).unwrap().attempts, 1);
        assert!(d.remove_snooze("a", "", "e1").unwrap());
        assert_eq!(d.snoozes("a", "").unwrap(), vec![("e2".to_string(), 100)]);
        assert_eq!(d.snoozes("a", "g1").unwrap(), vec![("e1".to_string(), 900)], "shared-account rows are separate");
    }

    #[test]
    fn notes_only_deleted_by_author() {
        let d = db();
        let n = d.add_note("acc", "t", "a@x", "hello", 5).unwrap();
        assert_eq!(d.delete_note("acc", "t", n.id, "b@x").unwrap(), Some(false));
        assert_eq!(d.delete_note("acc", "other", n.id, "a@x").unwrap(), None);
        assert_eq!(d.delete_note("acc", "t", n.id, "a@x").unwrap(), Some(true));
        assert!(d.notes("acc", "t").unwrap().is_empty());
    }

    #[test]
    fn assignments_upsert() {
        let d = db();
        d.set_assignment("acc", "t1", Some("a@x"), "b@x", 1).unwrap();
        d.set_assignment("acc", "t2", None, "b@x", 1).unwrap();
        assert_eq!(d.assignments("acc").unwrap(), vec![("t1".to_string(), "a@x".to_string())]);
        d.set_assignment("acc", "t1", None, "a@x", 2).unwrap();
        assert_eq!(d.assignment("acc", "t1").unwrap().unwrap().assignee, None);
        assert!(d.assignments("acc").unwrap().is_empty());
    }
}
