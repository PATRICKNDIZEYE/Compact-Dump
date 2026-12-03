//! Storage for single sign-on and provisioning (SQLite, same file as `db`).
//!
//! The tables are created with `CREATE TABLE IF NOT EXISTS` on every open
//! (see `ensure_schema`) rather than as a numbered migration, so they never
//! collide with migrations added elsewhere.
//!
//! - `external_identities`: an outside identity (Google `sub`, Microsoft
//!   `tid`+`oid`, a company IdP's `iss`+`sub`) linked to one Compact mailbox.
//!   The key is the provider's immutable id, never the email.
//! - `sso_config`: one workspace's sign-in settings (JSON) and its company
//!   connector's client secret, sealed with `FLLARE_SECRET_KEY`.
//! - `scim_tokens`: one provisioning bearer token per workspace, stored as a
//!   SHA-256 digest (the token itself is shown once).
//! - `scim_objects`: users and groups as the identity provider sees them
//!   (externalId, soft-deleted flag).

use rusqlite::{params, Connection, OptionalExtension};

use crate::{
    db::{internal, Db},
    error::ApiError,
};

type R<T> = Result<T, ApiError>;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS external_identities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    domain TEXT NOT NULL,
    email TEXT NOT NULL,
    provider TEXT NOT NULL,
    issuer TEXT NOT NULL,
    tenant TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL,
    claimed_email TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT '',
    last_used INTEGER,
    UNIQUE (provider, issuer, tenant, subject));
CREATE INDEX IF NOT EXISTS external_identities_email ON external_identities (email);
CREATE INDEX IF NOT EXISTS external_identities_domain ON external_identities (domain);
CREATE TABLE IF NOT EXISTS sso_config (
    domain TEXT PRIMARY KEY,
    config TEXT NOT NULL,
    oidc_secret BLOB,
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS scim_tokens (
    domain TEXT PRIMARY KEY,
    hash TEXT NOT NULL UNIQUE,
    hint TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    last_used INTEGER);
CREATE TABLE IF NOT EXISTS scim_objects (
    domain TEXT NOT NULL,
    kind TEXT NOT NULL,
    object_id TEXT NOT NULL,
    email TEXT NOT NULL,
    external_id TEXT,
    display_name TEXT,
    deleted INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (domain, kind, object_id));
CREATE INDEX IF NOT EXISTS scim_objects_email ON scim_objects (domain, kind, email);
";

/// Create the SSO/SCIM tables if they are missing (idempotent).
pub fn ensure_schema(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(SCHEMA)
}

/// An outside identity linked to a mailbox.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Identity {
    pub id: i64,
    pub domain: String,
    pub email: String,
    pub provider: String,
    pub issuer: String,
    pub tenant: String,
    pub subject: String,
    pub claimed_email: String,
    pub created_at: i64,
    pub created_by: String,
    pub last_used: Option<i64>,
}

/// The immutable key of an outside identity.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdentityKey {
    pub provider: String,
    pub issuer: String,
    pub tenant: String,
    pub subject: String,
}

const IDENTITY_COLS: &str =
    "id, domain, email, provider, issuer, tenant, subject, claimed_email, created_at, created_by, last_used";

fn identity_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Identity> {
    Ok(Identity {
        id: r.get(0)?,
        domain: r.get(1)?,
        email: r.get(2)?,
        provider: r.get(3)?,
        issuer: r.get(4)?,
        tenant: r.get(5)?,
        subject: r.get(6)?,
        claimed_email: r.get(7)?,
        created_at: r.get(8)?,
        created_by: r.get(9)?,
        last_used: r.get(10)?,
    })
}

/// A SCIM-managed object (user or group).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScimObject {
    pub domain: String,
    pub kind: String,
    pub object_id: String,
    pub email: String,
    pub external_id: Option<String>,
    pub display_name: Option<String>,
    pub deleted: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

fn scim_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ScimObject> {
    Ok(ScimObject {
        domain: r.get(0)?,
        kind: r.get(1)?,
        object_id: r.get(2)?,
        email: r.get(3)?,
        external_id: r.get(4)?,
        display_name: r.get(5)?,
        deleted: r.get::<_, i64>(6)? != 0,
        created_at: r.get(7)?,
        updated_at: r.get(8)?,
    })
}

const SCIM_COLS: &str = "domain, kind, object_id, email, external_id, display_name, deleted, created_at, updated_at";

/// What the SCIM token table says about one workspace's token.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScimTokenInfo {
    pub hint: String,
    pub created_at: i64,
    pub created_by: String,
    pub last_used: Option<i64>,
}

impl Db {
    /* ---------------- external identities ---------------- */

    pub fn identity_by_key(&self, k: &IdentityKey) -> R<Option<Identity>> {
        self.c()
            .query_row(
                &format!("SELECT {IDENTITY_COLS} FROM external_identities WHERE provider = ?1 AND issuer = ?2 AND tenant = ?3 AND subject = ?4"),
                params![k.provider, k.issuer, k.tenant, k.subject],
                identity_row,
            )
            .optional()
            .map_err(internal)
    }

    /// Link `k` to `email`, but only if that mailbox has no linked identity
    /// yet (checked and inserted atomically). Returns whether it linked.
    pub fn link_identity_if_unlinked(&self, k: &IdentityKey, domain: &str, email: &str, claimed: &str, by: &str, now: i64) -> R<bool> {
        let n = self
            .c()
            .execute(
                "INSERT OR IGNORE INTO external_identities
                    (domain, email, provider, issuer, tenant, subject, claimed_email, created_at, created_by, last_used)
                 SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?8
                 WHERE NOT EXISTS (SELECT 1 FROM external_identities WHERE email = ?2)",
                params![domain, email, k.provider, k.issuer, k.tenant, k.subject, claimed, now, by],
            )
            .map_err(internal)?;
        Ok(n > 0)
    }

    pub fn touch_identity(&self, id: i64, now: i64) -> R<()> {
        self.c()
            .execute("UPDATE external_identities SET last_used = ?2 WHERE id = ?1", params![id, now])
            .map(|_| ())
            .map_err(internal)
    }

    /// Linked identities on `domain` (optionally of one mailbox), newest first.
    pub fn identities(&self, domain: &str, email: &str) -> R<Vec<Identity>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(&format!(
                "SELECT {IDENTITY_COLS} FROM external_identities WHERE domain = ?1 AND (?2 = '' OR email = ?2) ORDER BY id DESC LIMIT 1000"
            ))
            .map_err(internal)?;
        let rows = st.query_map(params![domain, email], identity_row).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /// Every identity linked to `email` (any domain).
    pub fn identities_of(&self, email: &str) -> R<Vec<Identity>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(&format!("SELECT {IDENTITY_COLS} FROM external_identities WHERE email = ?1 ORDER BY id"))
            .map_err(internal)?;
        let rows = st.query_map(params![email], identity_row).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    /// Remove one link on `domain`; returns what was removed.
    pub fn unlink_identity(&self, domain: &str, id: i64) -> R<Option<Identity>> {
        let c = self.c();
        let found = c
            .query_row(&format!("SELECT {IDENTITY_COLS} FROM external_identities WHERE id = ?1 AND domain = ?2"), params![id, domain], identity_row)
            .optional()
            .map_err(internal)?;
        if found.is_some() {
            c.execute("DELETE FROM external_identities WHERE id = ?1", params![id]).map_err(internal)?;
        }
        Ok(found)
    }

    /// A deleted mailbox: forget its outside identities and its SCIM record.
    pub fn forget_identities(&self, email: &str) -> R<()> {
        let c = self.c();
        c.execute("DELETE FROM external_identities WHERE email = ?1", params![email]).map_err(internal)?;
        c.execute("DELETE FROM scim_objects WHERE kind = 'User' AND email = ?1", params![email]).map(|_| ()).map_err(internal)
    }

    /* ---------------- workspace sign-in settings ---------------- */

    /// `(config JSON, sealed company-connector secret)`.
    pub fn sso_config(&self, domain: &str) -> R<Option<(String, Option<Vec<u8>>)>> {
        self.c()
            .query_row("SELECT config, oidc_secret FROM sso_config WHERE domain = ?1", params![domain], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()
            .map_err(internal)
    }

    /// Save the config; `secret` = `Some(None)` clears the secret, `None` keeps it.
    pub fn put_sso_config(&self, domain: &str, config: &str, secret: Option<Option<&[u8]>>, by: &str, now: i64) -> R<()> {
        let c = self.c();
        match secret {
            None => c.execute(
                "INSERT INTO sso_config (domain, config, oidc_secret, updated_at, updated_by) VALUES (?1, ?2, NULL, ?3, ?4)
                 ON CONFLICT (domain) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
                params![domain, config, now, by],
            ),
            Some(s) => c.execute(
                "INSERT INTO sso_config (domain, config, oidc_secret, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (domain) DO UPDATE SET config = excluded.config, oidc_secret = excluded.oidc_secret,
                   updated_at = excluded.updated_at, updated_by = excluded.updated_by",
                params![domain, config, s, now, by],
            ),
        }
        .map(|_| ())
        .map_err(internal)
    }

    pub fn delete_sso_config(&self, domain: &str) -> R<()> {
        self.c().execute("DELETE FROM sso_config WHERE domain = ?1", params![domain]).map(|_| ()).map_err(internal)
    }

    /* ---------------- SCIM tokens ---------------- */

    /// Replace the workspace's token with the one hashing to `hash`.
    pub fn set_scim_token(&self, domain: &str, hash: &str, hint: &str, by: &str, now: i64) -> R<()> {
        self.c()
            .execute(
                "INSERT INTO scim_tokens (domain, hash, hint, created_at, created_by, last_used) VALUES (?1, ?2, ?3, ?4, ?5, NULL)
                 ON CONFLICT (domain) DO UPDATE SET hash = excluded.hash, hint = excluded.hint, created_at = excluded.created_at,
                   created_by = excluded.created_by, last_used = NULL",
                params![domain, hash, hint, now, by],
            )
            .map(|_| ())
            .map_err(internal)
    }

    pub fn delete_scim_token(&self, domain: &str) -> R<bool> {
        Ok(self.c().execute("DELETE FROM scim_tokens WHERE domain = ?1", params![domain]).map_err(internal)? > 0)
    }

    /// The workspace whose token hashes to `hash`, marking it used.
    pub fn scim_domain_for(&self, hash: &str, now: i64) -> R<Option<String>> {
        let c = self.c();
        let d: Option<String> = c
            .query_row("SELECT domain FROM scim_tokens WHERE hash = ?1", params![hash], |r| r.get(0))
            .optional()
            .map_err(internal)?;
        if let Some(d) = &d {
            c.execute("UPDATE scim_tokens SET last_used = ?2 WHERE domain = ?1", params![d, now]).map_err(internal)?;
        }
        Ok(d)
    }

    pub fn scim_token_info(&self, domain: &str) -> R<Option<ScimTokenInfo>> {
        self.c()
            .query_row("SELECT hint, created_at, created_by, last_used FROM scim_tokens WHERE domain = ?1", params![domain], |r| {
                Ok(ScimTokenInfo { hint: r.get(0)?, created_at: r.get(1)?, created_by: r.get(2)?, last_used: r.get(3)? })
            })
            .optional()
            .map_err(internal)
    }

    /* ---------------- SCIM objects ---------------- */

    pub fn scim_object(&self, domain: &str, kind: &str, object_id: &str) -> R<Option<ScimObject>> {
        self.c()
            .query_row(
                &format!("SELECT {SCIM_COLS} FROM scim_objects WHERE domain = ?1 AND kind = ?2 AND object_id = ?3"),
                params![domain, kind, object_id],
                scim_row,
            )
            .optional()
            .map_err(internal)
    }

    pub fn scim_objects(&self, domain: &str, kind: &str) -> R<Vec<ScimObject>> {
        let c = self.c();
        let mut st = c
            .prepare_cached(&format!("SELECT {SCIM_COLS} FROM scim_objects WHERE domain = ?1 AND kind = ?2 ORDER BY created_at, object_id"))
            .map_err(internal)?;
        let rows = st.query_map(params![domain, kind], scim_row).map_err(internal)?;
        rows.collect::<Result<_, _>>().map_err(internal)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn put_scim_object(
        &self,
        domain: &str,
        kind: &str,
        object_id: &str,
        email: &str,
        external_id: Option<&str>,
        display_name: Option<&str>,
        deleted: bool,
        now: i64,
    ) -> R<()> {
        self.c()
            .execute(
                "INSERT INTO scim_objects (domain, kind, object_id, email, external_id, display_name, deleted, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
                 ON CONFLICT (domain, kind, object_id) DO UPDATE SET email = excluded.email, external_id = excluded.external_id,
                   display_name = excluded.display_name, deleted = excluded.deleted, updated_at = excluded.updated_at",
                params![domain, kind, object_id, email, external_id, display_name, deleted, now],
            )
            .map(|_| ())
            .map_err(internal)
    }

    pub fn delete_scim_objects(&self, domain: &str) -> R<()> {
        self.c().execute("DELETE FROM scim_objects WHERE domain = ?1", params![domain]).map(|_| ()).map_err(internal)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(sub: &str) -> IdentityKey {
        IdentityKey { provider: "google".into(), issuer: "https://accounts.google.com".into(), tenant: String::new(), subject: sub.into() }
    }

    #[test]
    fn a_mailbox_links_once_and_keys_are_unique() {
        let db = Db::open(std::path::Path::new(":memory:")).unwrap();
        assert!(db.link_identity_if_unlinked(&key("1"), "x.test", "a@x.test", "a@x.test", "sso", 1).unwrap());
        // A second, different identity cannot link to the same mailbox by email.
        assert!(!db.link_identity_if_unlinked(&key("2"), "x.test", "a@x.test", "a@x.test", "sso", 2).unwrap());
        // The same identity cannot link to a second mailbox either.
        assert!(!db.link_identity_if_unlinked(&key("1"), "x.test", "b@x.test", "b@x.test", "sso", 3).unwrap());
        let found = db.identity_by_key(&key("1")).unwrap().unwrap();
        assert_eq!(found.email, "a@x.test");
        assert!(db.identity_by_key(&key("2")).unwrap().is_none());
        assert_eq!(db.identities("x.test", "").unwrap().len(), 1);
        assert!(db.unlink_identity("other.test", found.id).unwrap().is_none(), "scoped to the domain");
        assert!(db.unlink_identity("x.test", found.id).unwrap().is_some());
        assert!(db.link_identity_if_unlinked(&key("2"), "x.test", "a@x.test", "a@x.test", "sso", 4).unwrap());
        db.forget_account("a@x.test").unwrap();
        assert!(db.identities_of("a@x.test").unwrap().is_empty());
    }

    #[test]
    fn scim_tokens_replace_and_resolve_by_hash() {
        let db = Db::open(std::path::Path::new(":memory:")).unwrap();
        db.set_scim_token("x.test", "h1", "…abcd", "admin@x.test", 10).unwrap();
        assert_eq!(db.scim_domain_for("h1", 11).unwrap().as_deref(), Some("x.test"));
        assert_eq!(db.scim_token_info("x.test").unwrap().unwrap().last_used, Some(11));
        db.set_scim_token("x.test", "h2", "…efgh", "admin@x.test", 12).unwrap();
        assert!(db.scim_domain_for("h1", 13).unwrap().is_none(), "the old token stops working");
        assert!(db.delete_scim_token("x.test").unwrap());
        assert!(db.scim_domain_for("h2", 14).unwrap().is_none());
    }

    #[test]
    fn config_secret_is_kept_unless_replaced() {
        let db = Db::open(std::path::Path::new(":memory:")).unwrap();
        db.put_sso_config("x.test", "{}", Some(Some(b"sealed")), "a", 1).unwrap();
        db.put_sso_config("x.test", "{\"a\":1}", None, "a", 2).unwrap();
        assert_eq!(db.sso_config("x.test").unwrap(), Some(("{\"a\":1}".into(), Some(b"sealed".to_vec()))));
        db.put_sso_config("x.test", "{}", Some(None), "a", 3).unwrap();
        assert_eq!(db.sso_config("x.test").unwrap().unwrap().1, None);
    }
}
