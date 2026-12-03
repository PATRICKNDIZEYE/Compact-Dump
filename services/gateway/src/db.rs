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
    // 3: admin console and account security. The audit trail is append-only:
    // triggers refuse every UPDATE and DELETE.
    "CREATE TABLE audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
        target TEXT NOT NULL, result TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '');
     CREATE INDEX audit_ts ON audit_events (ts);
     CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
     CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
     CREATE TABLE signins (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, email TEXT NOT NULL, ip TEXT NOT NULL,
        agent TEXT NOT NULL, result TEXT NOT NULL);
     CREATE INDEX signins_email ON signins (email, ts);
     CREATE INDEX signins_ts ON signins (ts);
     CREATE TABLE mfa (
        email TEXT PRIMARY KEY, secret BLOB NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
        last_step INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, enabled_at INTEGER);
     CREATE TABLE recovery_codes (
        email TEXT NOT NULL, hash TEXT NOT NULL, used_at INTEGER, PRIMARY KEY (email, hash));
     CREATE TABLE account_status (
        email TEXT PRIMARY KEY, suspended INTEGER NOT NULL DEFAULT 0, changed_at INTEGER NOT NULL,
        changed_by TEXT NOT NULL);
     CREATE TABLE org_settings (
        domain TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL,
        updated_by TEXT NOT NULL, PRIMARY KEY (domain, key));",
    // 4: launch readiness. Error reports (one row per fingerprint), DNS check
    // history for deliverability monitoring, and DMARC aggregate reports.
    "CREATE TABLE error_reports (
        fingerprint TEXT PRIMARY KEY, source TEXT NOT NULL, message TEXT NOT NULL, stack TEXT NOT NULL DEFAULT '',
        route TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '', agent TEXT NOT NULL DEFAULT '',
        user_id TEXT NOT NULL DEFAULT '', first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL,
        count INTEGER NOT NULL DEFAULT 1);
     CREATE INDEX error_reports_last ON error_reports (last_seen);
     CREATE TABLE dns_checks (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, domain TEXT NOT NULL, check_id TEXT NOT NULL,
        status TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
     CREATE INDEX dns_checks_lookup ON dns_checks (domain, check_id, ts);
     CREATE TABLE dmarc_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT, domain TEXT NOT NULL, org TEXT NOT NULL, report_id TEXT NOT NULL,
        begin_ts INTEGER NOT NULL, end_ts INTEGER NOT NULL, policy TEXT NOT NULL DEFAULT '', received_at INTEGER NOT NULL,
        UNIQUE (org, report_id));
     CREATE INDEX dmarc_reports_domain ON dmarc_reports (domain, end_ts);
     CREATE TABLE dmarc_rows (
        report INTEGER NOT NULL REFERENCES dmarc_reports (id) ON DELETE CASCADE, source_ip TEXT NOT NULL,
        count INTEGER NOT NULL, disposition TEXT NOT NULL, dkim TEXT NOT NULL, spf TEXT NOT NULL,
        header_from TEXT NOT NULL DEFAULT '');
     CREATE INDEX dmarc_rows_report ON dmarc_rows (report);",
    // 5: workspaces (tenants). Older per-workspace settings stay keyed by the
    // workspace's primary domain, which is unique and never changes; audit
    // events now also carry the workspace id.
    "CREATE TABLE workspaces (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, primary_domain TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL,
        owner TEXT NOT NULL, plan TEXT, status TEXT NOT NULL DEFAULT 'active', source TEXT NOT NULL,
        profile TEXT NOT NULL DEFAULT '{}', onboarding TEXT NOT NULL DEFAULT '{}',
        suspended_at INTEGER, suspended_by TEXT);
     CREATE TABLE workspace_members (
        email TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
        role TEXT NOT NULL, added_at INTEGER NOT NULL, added_by TEXT NOT NULL);
     CREATE INDEX workspace_members_ws ON workspace_members (workspace_id);
     CREATE TABLE signup_invites (
        code_hash TEXT PRIMARY KEY, hint TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER, used_by TEXT);
     CREATE TABLE signup_drafts (
        id TEXT PRIMARY KEY, email TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL, ip TEXT NOT NULL DEFAULT '', code_hash TEXT, code_expires INTEGER,
        code_attempts INTEGER NOT NULL DEFAULT 0, code_sent_at INTEGER, sends INTEGER NOT NULL DEFAULT 0,
        verified_at INTEGER, totp_sealed BLOB, totp_enabled INTEGER NOT NULL DEFAULT 0, recovery TEXT,
        completed_at INTEGER, workspace_id TEXT);
     CREATE INDEX signup_drafts_email ON signup_drafts (email);
     CREATE TABLE team_invites (
        token_hash TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, email TEXT NOT NULL, invited_by TEXT NOT NULL,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, accepted_at INTEGER);
     CREATE INDEX team_invites_ws ON team_invites (workspace_id, email);
     CREATE TABLE workspace_sends (workspace_id TEXT NOT NULL, ts INTEGER NOT NULL);
     CREATE INDEX workspace_sends_ws ON workspace_sends (workspace_id, ts);
     ALTER TABLE audit_events ADD COLUMN workspace TEXT;
     CREATE INDEX audit_ws ON audit_events (workspace, id);",
    // 6: signup without a business email. A draft can be resumed from an emailed
    // link; a workspace records how its domain was proven (email code, DNS) or
    // when its unproven claim lapses; owners keep the contact address they
    // signed up with (recovery, and a second way to sign in).
    "ALTER TABLE signup_drafts ADD COLUMN resume_hash TEXT;
     ALTER TABLE signup_drafts ADD COLUMN resume_expires INTEGER;
     CREATE INDEX signup_drafts_resume ON signup_drafts (resume_hash);
     ALTER TABLE workspaces ADD COLUMN domain_proof TEXT;
     ALTER TABLE workspaces ADD COLUMN claim_expires_at INTEGER;
     ALTER TABLE workspaces ADD COLUMN contact_email TEXT;
     CREATE TABLE account_contacts (
        email TEXT PRIMARY KEY, contact TEXT NOT NULL, workspace_id TEXT, created_at INTEGER NOT NULL);
     CREATE INDEX account_contacts_contact ON account_contacts (contact);",
    // 7: the Operator API: a platform audit trail (separate from workspace
    // audits), internal notes on workspaces, platform settings and the signup
    // blocklist (overrides on the built-in defaults), background job runs,
    // mail volume, soft-deleted workspaces, revocable invite codes.
    "CREATE TABLE platform_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, operator TEXT NOT NULL, ip TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT 'ok', detail TEXT NOT NULL DEFAULT '');
     CREATE INDEX platform_audit_ts ON platform_audit (ts);
     CREATE INDEX platform_audit_action ON platform_audit (action, id);
     CREATE TABLE operator_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, workspace_id TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
     CREATE INDEX operator_notes_ws ON operator_notes (workspace_id, id);
     CREATE TABLE platform_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at INTEGER NOT NULL);
     CREATE TABLE blocklist (
        kind TEXT NOT NULL, value TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY (kind, value));
     CREATE TABLE job_runs (job TEXT PRIMARY KEY, last_run INTEGER NOT NULL, last_ok INTEGER, last_error TEXT, runs INTEGER NOT NULL DEFAULT 0);
     CREATE TABLE mail_volume (day INTEGER NOT NULL, workspace_id TEXT NOT NULL, sent INTEGER NOT NULL, PRIMARY KEY (day, workspace_id));
     ALTER TABLE workspaces ADD COLUMN deleted_at INTEGER;
     ALTER TABLE workspaces ADD COLUMN purge_after INTEGER;
     ALTER TABLE signup_invites ADD COLUMN revoked_at INTEGER;
     ALTER TABLE signup_invites ADD COLUMN sent_to TEXT;",
    // 8: Operator API v2. Staff with roles (instead of the FLLARE_OPERATORS list),
    // four-eyes approvals, a richer platform audit trail that is append-only (rows
    // can only be removed by the retention purge, below a floor it moves), the
    // suspension reason on workspaces, mail operations (queue samples, delivery
    // events from the engine, complaint reports, suppressions, sending limits,
    // DNS blocklist results), trust and safety (abuse cases), incidents and
    // background job history.
    "CREATE TABLE staff (
        email TEXT PRIMARY KEY, role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', added_by TEXT NOT NULL,
        added_at INTEGER NOT NULL, updated_by TEXT, updated_at INTEGER, removed_by TEXT, removed_at INTEGER, last_sign_in_at INTEGER);
     CREATE TABLE approvals (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, target TEXT NOT NULL, target_name TEXT NOT NULL DEFAULT '', params TEXT NOT NULL DEFAULT '{}',
        reason TEXT NOT NULL, requested_by TEXT NOT NULL, requested_role TEXT NOT NULL, requested_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', decided_by TEXT, decided_role TEXT, decided_at INTEGER, decision_note TEXT, result TEXT);
     CREATE INDEX approvals_status ON approvals (status, requested_at);
     ALTER TABLE platform_audit ADD COLUMN actor_role TEXT NOT NULL DEFAULT '';
     ALTER TABLE platform_audit ADD COLUMN request_id TEXT NOT NULL DEFAULT '';
     ALTER TABLE platform_audit ADD COLUMN target_type TEXT NOT NULL DEFAULT '';
     ALTER TABLE platform_audit ADD COLUMN reason TEXT NOT NULL DEFAULT '';
     ALTER TABLE platform_audit ADD COLUMN before_value TEXT;
     ALTER TABLE platform_audit ADD COLUMN after_value TEXT;
     CREATE INDEX platform_audit_request ON platform_audit (request_id);
     CREATE INDEX platform_audit_operator ON platform_audit (operator, id);
     CREATE TABLE audit_purge_floor (id INTEGER PRIMARY KEY CHECK (id = 1), before_ts INTEGER NOT NULL);
     INSERT INTO audit_purge_floor (id, before_ts) VALUES (1, 0);
     CREATE TRIGGER platform_audit_no_update BEFORE UPDATE ON platform_audit
        BEGIN SELECT RAISE(ABORT, 'the platform audit trail is append-only'); END;
     CREATE TRIGGER platform_audit_no_delete BEFORE DELETE ON platform_audit
        WHEN OLD.ts >= (SELECT before_ts FROM audit_purge_floor WHERE id = 1)
        BEGIN SELECT RAISE(ABORT, 'platform audit entries are kept for the retention period'); END;
     ALTER TABLE workspaces ADD COLUMN suspend_reason TEXT;
     CREATE TABLE queue_samples (
        ts INTEGER PRIMARY KEY, messages INTEGER NOT NULL, recipients INTEGER NOT NULL, deferred INTEGER NOT NULL,
        oldest_at INTEGER, by_domain TEXT NOT NULL DEFAULT '{}', reasons TEXT NOT NULL DEFAULT '{}');
     CREATE TABLE delivery_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL UNIQUE, ts INTEGER NOT NULL, kind TEXT NOT NULL,
        workspace_id TEXT, sender TEXT NOT NULL, sender_domain TEXT NOT NULL, recipient TEXT NOT NULL, rcpt_domain TEXT NOT NULL,
        code INTEGER, enhanced TEXT, class TEXT, remote_host TEXT NOT NULL DEFAULT '', queue_id TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '');
     CREATE INDEX delivery_events_ts ON delivery_events (ts);
     CREATE INDEX delivery_events_ws ON delivery_events (workspace_id, ts);
     CREATE TABLE complaints (
        id INTEGER PRIMARY KEY AUTOINCREMENT, engine_id TEXT NOT NULL UNIQUE, received_at INTEGER NOT NULL, feedback_type TEXT NOT NULL,
        workspace_id TEXT, sender TEXT NOT NULL DEFAULT '', recipient TEXT NOT NULL DEFAULT '', reporter TEXT NOT NULL DEFAULT '',
        source_ip TEXT NOT NULL DEFAULT '', user_agent TEXT NOT NULL DEFAULT '');
     CREATE INDEX complaints_ws ON complaints (workspace_id, received_at);
     CREATE TABLE suppressions (
        workspace_id TEXT NOT NULL, address TEXT NOT NULL, reason TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
        created_by TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (workspace_id, address));
     CREATE INDEX suppressions_address ON suppressions (address);
     CREATE TABLE sending_limits (
        workspace_id TEXT PRIMARY KEY, daily INTEGER, hourly INTEGER, reason TEXT NOT NULL, set_by TEXT NOT NULL, set_at INTEGER NOT NULL);
     CREATE TABLE rbl_results (
        target TEXT NOT NULL, list TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '', checked_at INTEGER NOT NULL, listed_since INTEGER, PRIMARY KEY (target, list));
     CREATE TABLE abuse_cases (
        id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', category TEXT NOT NULL DEFAULT 'other',
        reporter TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', workspace_id TEXT, assignee TEXT,
        outcome TEXT, message_ref TEXT UNIQUE, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, closed_at INTEGER);
     CREATE INDEX abuse_cases_status ON abuse_cases (status, id);
     CREATE TABLE abuse_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT, case_id INTEGER NOT NULL REFERENCES abuse_cases (id) ON DELETE CASCADE,
        author TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
     CREATE INDEX abuse_notes_case ON abuse_notes (case_id, id);
     CREATE TABLE incidents (
        id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, impact TEXT NOT NULL,
        components TEXT NOT NULL DEFAULT '[]', public INTEGER NOT NULL DEFAULT 0, public_title TEXT,
        started_at INTEGER, resolved_at INTEGER, scheduled_start INTEGER, scheduled_end INTEGER,
        created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
     CREATE INDEX incidents_status ON incidents (status, id);
     CREATE TABLE incident_updates (
        id INTEGER PRIMARY KEY AUTOINCREMENT, incident_id INTEGER NOT NULL REFERENCES incidents (id) ON DELETE CASCADE,
        at INTEGER NOT NULL, status TEXT NOT NULL, message TEXT NOT NULL, public INTEGER NOT NULL DEFAULT 0, author TEXT NOT NULL);
     CREATE INDEX incident_updates_incident ON incident_updates (incident_id, id);
     CREATE TABLE job_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL, at INTEGER NOT NULL, ok INTEGER NOT NULL, error TEXT,
        trigger TEXT NOT NULL DEFAULT 'schedule', actor TEXT NOT NULL DEFAULT '', seconds REAL);
     CREATE INDEX job_history_job ON job_history (job, id);",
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

/// One error occurrence (client or server).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ErrorSample {
    pub fingerprint: String,
    pub source: String,
    pub message: String,
    pub stack: String,
    pub route: String,
    pub version: String,
    pub agent: String,
    pub user_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ErrorGroup {
    pub sample: ErrorSample,
    pub first_seen: i64,
    pub last_seen: i64,
    pub count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DnsCheckRow {
    pub ts: i64,
    pub status: String,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DmarcRow {
    pub source_ip: String,
    pub count: i64,
    pub disposition: String,
    pub dkim: String,
    pub spf: String,
    pub header_from: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DmarcReport {
    pub domain: String,
    pub org: String,
    pub report_id: String,
    pub begin: i64,
    pub end: i64,
    pub policy: String,
    pub rows: Vec<DmarcRow>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DmarcSource {
    pub source_ip: String,
    pub total: i64,
    pub dkim_pass: i64,
    pub spf_pass: i64,
    pub aligned: i64,
    pub actioned: i64,
    pub last: i64,
}

pub(crate) fn internal(e: rusqlite::Error) -> ApiError {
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
        crate::sso_store::ensure_schema(&conn)?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    pub(crate) fn c(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Run raw SQL (integration tests move clocks this way).
    #[doc(hidden)]
    pub fn exec_for_tests(&self, sql: &str) -> Result<usize, rusqlite::Error> {
        self.c().execute(sql, [])
    }

    /// Run a query in tests and read its first column as text.
    #[doc(hidden)]
    pub fn c_for_tests(&self, sql: &str) -> Vec<String> {
        let c = self.c();
        let mut st = c.prepare(sql).expect("test query");
        st.query_map([], |r| r.get::<_, rusqlite::types::Value>(0))
            .expect("test query")
            .filter_map(Result::ok)
            .map(|v| match v {
                rusqlite::types::Value::Text(t) => t,
                rusqlite::types::Value::Integer(i) => i.to_string(),
                rusqlite::types::Value::Real(f) => f.to_string(),
                rusqlite::types::Value::Null => String::new(),
                rusqlite::types::Value::Blob(_) => "<blob>".into(),
            })
            .collect()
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

/// One audit event as stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuditEvent {
    pub id: i64,
    pub ts: i64,
    pub actor: String,
    pub action: String,
    pub target: String,
    pub result: String,
    pub ip: String,
}

/// Filters for the audit query; empty strings and zero mean "any".
#[derive(Debug, Clone, Default)]
pub struct AuditFilter {
    pub actor: String,
    pub action: String,
    pub target: String,
    pub from: i64,
    pub to: i64,
    /// Only events with `id < before` (cursor paging); 0 = newest.
    pub before: i64,
    pub limit: i64,
    /// Restrict to events whose actor or target is on this domain.
    pub domain: String,
    /// ...or that were recorded for this workspace id. Events that carry a
    /// workspace match on it alone; older events (none) match on the domain.
    pub workspace: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SignIn {
    pub ts: i64,
    pub email: String,
    pub ip: String,
    pub agent: String,
    pub result: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mfa {
    pub secret: Vec<u8>,
    pub enabled: bool,
    pub last_step: i64,
    pub enabled_at: Option<i64>,
}

impl Db {
    /* ---------------- audit (append-only) ---------------- */

    pub fn add_audit(&self, ts: i64, actor: &str, action: &str, target: &str, result: &str, ip: &str) -> R<()> {
        self.add_audit_in(ts, None, actor, action, target, result, ip)
    }

    /// An audit event that belongs to a workspace.
    #[allow(clippy::too_many_arguments)]
    pub fn add_audit_in(&self, ts: i64, workspace: Option<&str>, actor: &str, action: &str, target: &str, result: &str, ip: &str) -> R<()> {
        self.c()
            .execute(
                "INSERT INTO audit_events (ts, actor, action, target, result, ip, workspace) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![ts, actor, action, target, result, ip, workspace],
            )
            .map(|_| ())
            .map_err(internal)
    }

    pub fn audit(&self, f: &AuditFilter) -> R<Vec<AuditEvent>> {
        let c = self.c();
        let like = |s: &str| format!("%{}%", s.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
        let dom = if f.domain.is_empty() { String::new() } else { format!("%@{}", f.domain) };
        let mut st = c
            .prepare_cached(
                "SELECT id, ts, actor, action, target, result, ip FROM audit_events
                 WHERE (?1 = '' OR actor LIKE ?2 ESCAPE '\\')
                   AND (?3 = '' OR action = ?3 OR action LIKE ?4 ESCAPE '\\')
                   AND (?5 = '' OR target LIKE ?6 ESCAPE '\\')
                   AND (?7 = 0 OR ts >= ?7) AND (?8 = 0 OR ts < ?8) AND (?9 = 0 OR id < ?9)
                   AND ((?10 = '' AND ?12 = '')
                        OR (workspace IS NOT NULL AND workspace = ?12)
                        OR (workspace IS NULL AND ?10 <> '' AND (actor LIKE ?10 OR target LIKE ?10)))
                 ORDER BY id DESC LIMIT ?11",
            )
            .map_err(internal)?;
        let prefix = format!("{}.%", f.action);
        let rows = st
            .query_map(
                params![f.actor, like(&f.actor), f.action, prefix, f.target, like(&f.target), f.from, f.to, f.before, dom, f.limit.clamp(1, 500), f.workspace],
                |r| {
                    Ok(AuditEvent {
                        id: r.get(0)?,
                        ts: r.get(1)?,
                        actor: r.get(2)?,
                        action: r.get(3)?,
                        target: r.get(4)?,
                        result: r.get(5)?,
                        ip: r.get(6)?,
                    })
                },
            )
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /// Copy the pre-SQLite history from the JSON-lines audit file: every line
    /// older than the oldest event already in the table (all of them on first
    /// run; none afterwards). Returns the number imported.
    pub fn import_audit_file(&self, path: &Path) -> R<usize> {
        let oldest: Option<i64> = self.c().query_row("SELECT MIN(ts) FROM audit_events", [], |r| r.get(0)).map_err(internal)?;
        let Ok(text) = std::fs::read_to_string(path) else { return Ok(0) };
        let mut n = 0;
        for line in text.lines() {
            let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else { continue };
            let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
            let ts = time::OffsetDateTime::parse(&s("ts"), &time::format_description::well_known::Rfc3339)
                .map(|t| t.unix_timestamp())
                .unwrap_or(0);
            if oldest.is_some_and(|o| ts >= o) {
                continue;
            }
            self.add_audit(ts, &s("actor"), &s("action"), &s("target"), &s("result"), "")?;
            n += 1;
        }
        Ok(n)
    }

    /// Distinct actions ever recorded for a workspace (for the filter menu).
    pub fn audit_actions(&self, domain: &str, workspace: &str) -> R<Vec<String>> {
        let c = self.c();
        let dom = format!("%@{domain}");
        let mut st = c
            .prepare_cached(
                "SELECT DISTINCT action FROM audit_events
                 WHERE (workspace IS NOT NULL AND workspace = ?2) OR (workspace IS NULL AND (actor LIKE ?1 OR target LIKE ?1))
                 ORDER BY action",
            )
            .map_err(internal)?;
        let rows = st.query_map(params![dom, workspace], |r| r.get(0)).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /* ---------------- sign-ins ---------------- */

    pub fn add_signin(&self, ts: i64, email: &str, ip: &str, agent: &str, result: &str) -> R<()> {
        self.c()
            .execute(
                "INSERT INTO signins (ts, email, ip, agent, result) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![ts, email, ip, agent, result],
            )
            .map(|_| ())
            .map_err(internal)
    }

    /// Newest first. `email` exact (or '' for all on `domain`).
    pub fn signins(&self, email: &str, domain: &str, since: i64, limit: i64) -> R<Vec<SignIn>> {
        let c = self.c();
        let dom = format!("%@{domain}");
        let mut st = c
            .prepare_cached(
                "SELECT ts, email, ip, agent, result FROM signins
                 WHERE (?1 = '' OR email = ?1) AND (?1 <> '' OR email LIKE ?2) AND ts >= ?3
                 ORDER BY id DESC LIMIT ?4",
            )
            .map_err(internal)?;
        let rows = st
            .query_map(params![email, dom, since, limit.clamp(1, 1000)], |r| {
                Ok(SignIn { ts: r.get(0)?, email: r.get(1)?, ip: r.get(2)?, agent: r.get(3)?, result: r.get(4)? })
            })
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /// `email → last successful sign-in` for a domain.
    pub fn last_signins(&self, domain: &str) -> R<Vec<(String, i64)>> {
        let c = self.c();
        let dom = format!("%@{domain}");
        let mut st = c
            .prepare_cached("SELECT email, MAX(ts) FROM signins WHERE result = 'ok' AND email LIKE ?1 GROUP BY email")
            .map_err(internal)?;
        let rows = st.query_map(params![dom], |r| Ok((r.get(0)?, r.get(1)?))).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /* ---------------- two-step sign-in ---------------- */

    pub fn mfa(&self, email: &str) -> R<Option<Mfa>> {
        self.c()
            .query_row("SELECT secret, enabled, last_step, enabled_at FROM mfa WHERE email = ?1", params![email], |r| {
                Ok(Mfa { secret: r.get(0)?, enabled: r.get::<_, i64>(1)? != 0, last_step: r.get(2)?, enabled_at: r.get(3)? })
            })
            .optional()
            .map_err(internal)
    }

    /// Emails with two-step sign-in turned on, on a domain.
    pub fn mfa_enabled(&self, domain: &str) -> R<Vec<String>> {
        let c = self.c();
        let mut st = c.prepare_cached("SELECT email FROM mfa WHERE enabled = 1 AND email LIKE ?1").map_err(internal)?;
        let rows = st.query_map(params![format!("%@{domain}")], |r| r.get(0)).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /// Store a new, not yet enabled secret (replaces any pending one; refuses
    /// to overwrite an enabled one).
    pub fn mfa_begin(&self, email: &str, sealed: &[u8], now: i64) -> R<bool> {
        let n = self
            .c()
            .execute(
                "INSERT INTO mfa (email, secret, enabled, last_step, created_at) VALUES (?1, ?2, 0, 0, ?3)
                 ON CONFLICT (email) DO UPDATE SET secret = excluded.secret, last_step = 0, created_at = excluded.created_at
                 WHERE mfa.enabled = 0",
                params![email, sealed, now],
            )
            .map_err(internal)?;
        Ok(n > 0)
    }

    /// Accept time step `step` if it is newer than the last accepted one
    /// (replay protection), atomically. Optionally turn the secret on.
    pub fn mfa_accept_step(&self, email: &str, step: i64, enable: bool, now: i64) -> R<bool> {
        let n = self
            .c()
            .execute(
                "UPDATE mfa SET last_step = ?2,
                    enabled = CASE WHEN ?3 THEN 1 ELSE enabled END,
                    enabled_at = CASE WHEN ?3 AND enabled = 0 THEN ?4 ELSE enabled_at END
                 WHERE email = ?1 AND last_step < ?2",
                params![email, step, enable, now],
            )
            .map_err(internal)?;
        Ok(n > 0)
    }

    /// Turn two-step sign-in off: forget the secret and the recovery codes.
    pub fn mfa_clear(&self, email: &str) -> R<()> {
        let mut c = self.c();
        let tx = c.transaction().map_err(internal)?;
        tx.execute("DELETE FROM mfa WHERE email = ?1", params![email]).map_err(internal)?;
        tx.execute("DELETE FROM recovery_codes WHERE email = ?1", params![email]).map_err(internal)?;
        tx.commit().map_err(internal)
    }

    /// Drop a secret that was never confirmed. `Ok(false)` if there was none to drop;
    /// a confirmed (enabled) setup is never touched.
    pub fn mfa_cancel_pending(&self, email: &str) -> R<bool> {
        let n = self.c().execute("DELETE FROM mfa WHERE email = ?1 AND enabled = 0", params![email]).map_err(internal)?;
        Ok(n > 0)
    }

    pub fn set_recovery_codes(&self, email: &str, hashes: &[String]) -> R<()> {
        let mut c = self.c();
        let tx = c.transaction().map_err(internal)?;
        tx.execute("DELETE FROM recovery_codes WHERE email = ?1", params![email]).map_err(internal)?;
        for h in hashes {
            tx.execute("INSERT INTO recovery_codes (email, hash) VALUES (?1, ?2)", params![email, h]).map_err(internal)?;
        }
        tx.commit().map_err(internal)
    }

    /// Unused recovery-code hashes.
    pub fn recovery_hashes(&self, email: &str) -> R<Vec<String>> {
        let c = self.c();
        let mut st = c.prepare_cached("SELECT hash FROM recovery_codes WHERE email = ?1 AND used_at IS NULL").map_err(internal)?;
        let rows = st.query_map(params![email], |r| r.get(0)).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /// Mark a code used; false if it was already used (a race).
    pub fn use_recovery_code(&self, email: &str, hash: &str, now: i64) -> R<bool> {
        let n = self
            .c()
            .execute(
                "UPDATE recovery_codes SET used_at = ?3 WHERE email = ?1 AND hash = ?2 AND used_at IS NULL",
                params![email, hash, now],
            )
            .map_err(internal)?;
        Ok(n > 0)
    }

    /* ---------------- suspension ---------------- */

    pub fn suspended(&self, email: &str) -> R<bool> {
        Ok(self
            .c()
            .query_row("SELECT suspended FROM account_status WHERE email = ?1", params![email], |r| r.get::<_, i64>(0))
            .optional()
            .map_err(internal)?
            .is_some_and(|s| s != 0))
    }

    pub fn suspended_on(&self, domain: &str) -> R<Vec<String>> {
        let c = self.c();
        let mut st = c.prepare_cached("SELECT email FROM account_status WHERE suspended = 1 AND email LIKE ?1").map_err(internal)?;
        let rows = st.query_map(params![format!("%@{domain}")], |r| r.get(0)).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn set_suspended(&self, email: &str, on: bool, by: &str, now: i64) -> R<()> {
        self.c()
            .execute(
                "INSERT INTO account_status (email, suspended, changed_at, changed_by) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT (email) DO UPDATE SET suspended = excluded.suspended, changed_at = excluded.changed_at,
                   changed_by = excluded.changed_by",
                params![email, on, now, by],
            )
            .map(|_| ())
            .map_err(internal)
    }

    /// Forget per-account security state of a deleted account (the audit
    /// trail and sign-in history stay).
    pub fn forget_account(&self, email: &str) -> R<()> {
        self.mfa_clear(email)?;
        self.c().execute("DELETE FROM account_status WHERE email = ?1", params![email]).map_err(internal)?;
        // A reused address must not inherit the old owner's outside sign-in.
        self.forget_identities(email)?;
        Ok(())
    }

    /* ---------------- organisation settings ---------------- */

    pub fn org_setting(&self, domain: &str, key: &str) -> R<Option<String>> {
        self.c()
            .query_row("SELECT value FROM org_settings WHERE domain = ?1 AND key = ?2", params![domain, key], |r| r.get(0))
            .optional()
            .map_err(internal)
    }

    pub fn delete_org_setting(&self, domain: &str, key: &str) -> R<()> {
        self.c()
            .execute("DELETE FROM org_settings WHERE domain = ?1 AND key = ?2", params![domain, key])
            .map(|_| ())
            .map_err(internal)
    }

    pub fn set_org_setting(&self, domain: &str, key: &str, value: &str, by: &str, now: i64) -> R<()> {
        self.c()
            .execute(
                "INSERT INTO org_settings (domain, key, value, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (domain, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at,
                   updated_by = excluded.updated_by",
                params![domain, key, value, now, by],
            )
            .map(|_| ())
            .map_err(internal)
    }

    /* ---------------- error reports ---------------- */

    /// Count one occurrence of an error. Same fingerprint, same row; the
    /// newest message, stack and route replace the sample. New fingerprints
    /// beyond `max_groups` are dropped (a flood cannot fill the disk).
    pub fn record_error(&self, e: &ErrorSample, now: i64, max_groups: i64) -> R<bool> {
        let c = self.c();
        let known: bool = c
            .query_row("SELECT 1 FROM error_reports WHERE fingerprint = ?1", params![e.fingerprint], |_| Ok(()))
            .optional()
            .map_err(internal)?
            .is_some();
        if !known {
            let n: i64 = c.query_row("SELECT COUNT(*) FROM error_reports", [], |r| r.get(0)).map_err(internal)?;
            if n >= max_groups {
                return Ok(false);
            }
        }
        c.execute(
            "INSERT INTO error_reports (fingerprint, source, message, stack, route, version, agent, user_id, first_seen, last_seen)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
             ON CONFLICT (fingerprint) DO UPDATE SET count = count + 1, last_seen = excluded.last_seen,
               message = excluded.message, stack = excluded.stack, route = excluded.route,
               version = excluded.version, agent = excluded.agent, user_id = excluded.user_id",
            params![e.fingerprint, e.source, e.message, e.stack, e.route, e.version, e.agent, e.user_id, now],
        )
        .map_err(internal)?;
        Ok(true)
    }

    pub fn error_groups(&self, limit: i64) -> R<Vec<ErrorGroup>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(
                "SELECT fingerprint, source, message, stack, route, version, agent, user_id, first_seen, last_seen, count
                 FROM error_reports ORDER BY last_seen DESC, fingerprint LIMIT ?1",
            )
            .map_err(internal)?;
        let rows = st
            .query_map(params![limit], |r| {
                Ok(ErrorGroup {
                    sample: ErrorSample {
                        fingerprint: r.get(0)?,
                        source: r.get(1)?,
                        message: r.get(2)?,
                        stack: r.get(3)?,
                        route: r.get(4)?,
                        version: r.get(5)?,
                        agent: r.get(6)?,
                        user_id: r.get(7)?,
                    },
                    first_seen: r.get(8)?,
                    last_seen: r.get(9)?,
                    count: r.get(10)?,
                })
            })
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn dismiss_error(&self, fingerprint: &str) -> R<bool> {
        let n = self.c().execute("DELETE FROM error_reports WHERE fingerprint = ?1", params![fingerprint]).map_err(internal)?;
        Ok(n > 0)
    }

    /// Retention: drop what is older than the limits. Returns rows removed.
    pub fn purge_old(&self, now: i64, errors_days: i64, dns_days: i64, dmarc_days: i64) -> R<usize> {
        let c = self.c();
        let day = 86_400;
        let mut n = c.execute("DELETE FROM error_reports WHERE last_seen < ?1", params![now - errors_days * day]).map_err(internal)?;
        n += c.execute("DELETE FROM dns_checks WHERE ts < ?1", params![now - dns_days * day]).map_err(internal)?;
        n += c.execute("DELETE FROM dmarc_reports WHERE end_ts < ?1", params![now - dmarc_days * day]).map_err(internal)?;
        Ok(n)
    }

    /* ---------------- deliverability history ---------------- */

    pub fn add_dns_checks(&self, ts: i64, domain: &str, rows: &[(String, String, String)]) -> R<()> {
        let mut c = self.c();
        let tx = c.transaction().map_err(internal)?;
        for (check, status, detail) in rows {
            tx.execute(
                "INSERT INTO dns_checks (ts, domain, check_id, status, detail) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![ts, domain, check, status, detail],
            )
            .map_err(internal)?;
        }
        tx.commit().map_err(internal)
    }

    /// Newest-first history of one check.
    pub fn dns_history(&self, domain: &str, check: &str, limit: i64) -> R<Vec<DnsCheckRow>> {
        let c = self.c();
        let mut st = c
            .prepare_cached("SELECT ts, status, detail FROM dns_checks WHERE domain = ?1 AND check_id = ?2 ORDER BY ts DESC, id DESC LIMIT ?3")
            .map_err(internal)?;
        let rows = st
            .query_map(params![domain, check, limit], |r| Ok(DnsCheckRow { ts: r.get(0)?, status: r.get(1)?, detail: r.get(2)? }))
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn last_dns_check(&self, domain: &str) -> R<Option<i64>> {
        self.c()
            .query_row("SELECT MAX(ts) FROM dns_checks WHERE domain = ?1", params![domain], |r| r.get(0))
            .map_err(internal)
    }

    /* ---------------- DMARC aggregate reports ---------------- */

    /// Store a parsed report. `Ok(false)` if the same (org, report id) is already stored.
    pub fn add_dmarc_report(&self, r: &DmarcReport, now: i64) -> R<bool> {
        let mut c = self.c();
        let tx = c.transaction().map_err(internal)?;
        let n = tx
            .execute(
                "INSERT OR IGNORE INTO dmarc_reports (domain, org, report_id, begin_ts, end_ts, policy, received_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![r.domain, r.org, r.report_id, r.begin, r.end, r.policy, now],
            )
            .map_err(internal)?;
        if n == 0 {
            return Ok(false);
        }
        let id = tx.last_insert_rowid();
        for row in &r.rows {
            tx.execute(
                "INSERT INTO dmarc_rows (report, source_ip, count, disposition, dkim, spf, header_from) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![id, row.source_ip, row.count, row.disposition, row.dkim, row.spf, row.header_from],
            )
            .map_err(internal)?;
        }
        tx.commit().map_err(internal)?;
        Ok(true)
    }

    /// Per sending address since `since`: messages, passes and the newest report time.
    pub fn dmarc_sources(&self, domain: &str, since: i64) -> R<Vec<DmarcSource>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(
                "SELECT w.source_ip, SUM(w.count),
                        SUM(CASE WHEN w.dkim = 'pass' THEN w.count ELSE 0 END),
                        SUM(CASE WHEN w.spf = 'pass' THEN w.count ELSE 0 END),
                        SUM(CASE WHEN w.dkim = 'pass' OR w.spf = 'pass' THEN w.count ELSE 0 END),
                        SUM(CASE WHEN w.disposition IN ('quarantine', 'reject') THEN w.count ELSE 0 END),
                        MAX(r.end_ts)
                 FROM dmarc_rows w JOIN dmarc_reports r ON r.id = w.report
                 WHERE r.domain = ?1 AND r.end_ts >= ?2
                 GROUP BY w.source_ip ORDER BY SUM(w.count) DESC, w.source_ip LIMIT 100",
            )
            .map_err(internal)?;
        let rows = st
            .query_map(params![domain, since], |r| {
                Ok(DmarcSource {
                    source_ip: r.get(0)?,
                    total: r.get(1)?,
                    dkim_pass: r.get(2)?,
                    spf_pass: r.get(3)?,
                    aligned: r.get(4)?,
                    actioned: r.get(5)?,
                    last: r.get(6)?,
                })
            })
            .map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    pub fn dmarc_report_stats(&self, domain: &str) -> R<(i64, Option<i64>)> {
        self.c()
            .query_row("SELECT COUNT(*), MAX(received_at) FROM dmarc_reports WHERE domain = ?1", params![domain], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .map_err(internal)
    }

    pub fn clear_dmarc(&self, domain: &str) -> R<()> {
        self.c().execute("DELETE FROM dmarc_reports WHERE domain = ?1", params![domain]).map(|_| ()).map_err(internal)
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

    #[test]
    fn audit_is_append_only_and_filterable() {
        let d = db();
        d.add_audit(10, "amara@x.test", "user.create", "bo@x.test", "ok", "127.0.0.1").unwrap();
        d.add_audit(20, "amara@x.test", "user.suspend", "bo@x.test", "ok", "").unwrap();
        d.add_audit(30, "kwame@x.test", "account.password_change", "kwame@x.test", "ok", "").unwrap();
        d.add_audit(40, "eve@y.test", "user.create", "z@y.test", "ok", "").unwrap();
        let f = |a: &str, act: &str| AuditFilter { actor: a.into(), action: act.into(), limit: 50, domain: "x.test".into(), ..Default::default() };
        assert_eq!(d.audit(&f("", "")).unwrap().len(), 3, "other domains are hidden");
        assert_eq!(d.audit(&f("kwame", "")).unwrap().len(), 1);
        assert_eq!(d.audit(&f("", "user")).unwrap().len(), 2, "action prefix");
        assert_eq!(d.audit(&f("", "user.create")).unwrap().len(), 1);
        let page = d.audit(&AuditFilter { before: 3, limit: 1, domain: "x.test".into(), ..Default::default() }).unwrap();
        assert_eq!(page[0].action, "user.suspend");
        assert!(d.c().execute("UPDATE audit_events SET result = 'x'", []).is_err(), "updates are refused");
        assert!(d.c().execute("DELETE FROM audit_events", []).is_err(), "deletes are refused");
        assert_eq!(d.audit_actions("x.test", "").unwrap(), vec!["account.password_change", "user.create", "user.suspend"]);
    }

    #[test]
    fn imports_the_legacy_audit_file_once() {
        let d = db();
        let path = std::env::temp_dir().join(format!("fllare-audit-import-{}.log", std::process::id()));
        std::fs::write(&path, "{\"ts\":\"2026-11-28T00:30:45Z\",\"actor\":\"a@x\",\"action\":\"user.create\",\"target\":\"b@x\",\"result\":\"ok\"}\nnot json\n").unwrap();
        assert_eq!(d.import_audit_file(&path).unwrap(), 1);
        assert_eq!(d.import_audit_file(&path).unwrap(), 0, "already imported");
        let e = d.audit(&AuditFilter { limit: 10, ..Default::default() }).unwrap();
        assert_eq!((e[0].ts, e[0].action.as_str()), (1_795_825_845, "user.create"));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn mfa_steps_only_move_forward() {
        let d = db();
        assert!(d.mfa_begin("a@x", b"s1", 1).unwrap());
        assert!(d.mfa_accept_step("a@x", 100, true, 5).unwrap());
        assert!(d.mfa("a@x").unwrap().unwrap().enabled);
        assert!(!d.mfa_accept_step("a@x", 100, false, 6).unwrap(), "same step is a replay");
        assert!(!d.mfa_accept_step("a@x", 99, false, 6).unwrap(), "older step is refused");
        assert!(d.mfa_accept_step("a@x", 101, false, 6).unwrap());
        assert!(!d.mfa_begin("a@x", b"s2", 7).unwrap(), "an enabled secret is not replaced");
        d.set_recovery_codes("a@x", &["h1".into(), "h2".into()]).unwrap();
        assert!(d.use_recovery_code("a@x", "h1", 8).unwrap());
        assert!(!d.use_recovery_code("a@x", "h1", 9).unwrap(), "single use");
        assert_eq!(d.recovery_hashes("a@x").unwrap(), vec!["h2".to_string()]);
        d.mfa_clear("a@x").unwrap();
        assert!(d.mfa("a@x").unwrap().is_none());
        assert!(d.recovery_hashes("a@x").unwrap().is_empty());
    }

    #[test]
    fn signins_and_suspension() {
        let d = db();
        d.add_signin(1, "a@x", "1.1.1.1", "ua", "ok").unwrap();
        d.add_signin(5, "a@x", "1.1.1.1", "ua", "invalid_credentials").unwrap();
        d.add_signin(3, "b@x", "1.1.1.1", "ua", "ok").unwrap();
        d.add_signin(9, "c@y", "1.1.1.1", "ua", "ok").unwrap();
        assert_eq!(d.signins("a@x", "x", 0, 10).unwrap().len(), 2);
        assert_eq!(d.signins("", "x", 0, 10).unwrap().len(), 3);
        let mut last = d.last_signins("x").unwrap();
        last.sort();
        assert_eq!(last, vec![("a@x".to_string(), 1), ("b@x".to_string(), 3)]);
        assert!(!d.suspended("a@x").unwrap());
        d.set_suspended("a@x", true, "admin@x", 1).unwrap();
        assert!(d.suspended("a@x").unwrap());
        assert_eq!(d.suspended_on("x").unwrap(), vec!["a@x".to_string()]);
        d.set_suspended("a@x", false, "admin@x", 2).unwrap();
        assert!(!d.suspended("a@x").unwrap());
    }
}
