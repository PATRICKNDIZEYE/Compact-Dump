//! Workspaces (tenants).
//!
//! A workspace owns a primary domain and any domains it adds and verifies
//! (`workspace_domains`). Everyone with a mailbox on one of those domains is a
//! member; owners and admins are listed in `workspace_members`. Older
//! per-workspace settings (security policy, SSO, SCIM token, storage, DMARC,
//! added domains) stay keyed by the primary domain, which is unique and never
//! changes, so it identifies the workspace as firmly as its id.
//!
//! Stalwart is shared by every workspace; tenancy is enforced here: an
//! admin's scope is always computed from their own workspace.
//!
//! `FLLARE_ORG_ADMINS` is only a bootstrap: at start-up each domain in it
//! that has no workspace gets one (source `bootstrap`, the first listed
//! address its owner), and listed addresses stay admins of that workspace.

use std::collections::HashMap;

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rand::RngCore;
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use crate::{
    admin::{self, domain_of, require_admin},
    audit::format_utc,
    db::{self, Db},
    error::ApiError,
    AppState,
};

/* ---------------- settings ---------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SignupMode {
    /// Anyone with a company address can create a workspace.
    Open,
    /// Only with an invite code from an operator.
    Invite,
    /// Nobody can.
    Closed,
}

impl SignupMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Open => "open",
            Self::Invite => "invite",
            Self::Closed => "closed",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s.trim().to_ascii_lowercase().as_str() {
            "open" => Some(Self::Open),
            "invite" => Some(Self::Invite),
            "closed" => Some(Self::Closed),
            _ => None,
        }
    }
}

/// Signup, operator and system-mail settings (from the environment; tests replace them).
#[derive(Debug, Clone)]
pub struct Settings {
    /// `FLLARE_SIGNUP_MODE`: `open` by default in development, `invite` in production.
    pub signup_mode: SignupMode,
    /// `FLLARE_OPERATORS`: lower-cased addresses that may open the operator page.
    pub operators: Vec<String>,
    /// `FLLARE_SYSTEM_FROM`: the `noreply@` mailbox signup codes and invitations come from.
    pub system_from: Option<String>,
    /// Development only: write signup codes and invitation links to the gateway log.
    /// Always false with `FLLARE_ENV=production`.
    pub dev_codes: bool,
    /// Messages a workspace may send per 24 hours before its domain is verified
    /// (`FLLARE_UNVERIFIED_DAILY_SENDS`, default 50).
    pub unverified_daily_sends: i64,
    /// `FLLARE_PUBLIC_URL`: where people open Fllare (links in emails).
    pub public_url: Option<String>,
    pub production: bool,
}

impl Settings {
    pub fn from_env(production: bool) -> Self {
        let get = |k: &str| std::env::var(k).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        Self::from_lookup(production, &get)
    }

    pub fn from_lookup(production: bool, get: &dyn Fn(&str) -> Option<String>) -> Self {
        let signup_mode = get("FLLARE_SIGNUP_MODE")
            .and_then(|v| SignupMode::parse(&v))
            .unwrap_or(if production { SignupMode::Invite } else { SignupMode::Open });
        Self {
            signup_mode,
            operators: get("FLLARE_OPERATORS").map(|v| crate::config::parse_admins(&v)).unwrap_or_default(),
            system_from: get("FLLARE_SYSTEM_FROM").map(|v| v.to_ascii_lowercase()),
            // Never in production, whatever else is set.
            dev_codes: !production && get("FLLARE_DEV_LOG_CODES").as_deref() != Some("0"),
            unverified_daily_sends: get("FLLARE_UNVERIFIED_DAILY_SENDS").and_then(|v| v.parse().ok()).filter(|n: &i64| *n >= 0).unwrap_or(50),
            public_url: get("FLLARE_PUBLIC_URL").map(|v| v.trim_end_matches('/').to_string()),
            production,
        }
    }

    pub fn is_operator(&self, email: &str) -> bool {
        self.operators.iter().any(|o| o.eq_ignore_ascii_case(email))
    }
}

/// Sliding-window counters for signup and invitation limits (in memory).
#[derive(Default)]
pub struct Windows {
    map: std::sync::Mutex<HashMap<String, Vec<i64>>>,
}

impl Windows {
    /// Count one hit for `key`; false (and not counted) when `max` hits already happened in `window` seconds.
    pub fn hit(&self, key: &str, max: usize, window: i64, now: i64) -> bool {
        let mut m = self.map.lock().unwrap_or_else(|e| e.into_inner());
        let q = m.entry(key.to_string()).or_default();
        q.retain(|t| now - t < window);
        if q.len() >= max {
            return false;
        }
        q.push(now);
        true
    }

    /// Would one more hit be refused?
    pub fn full(&self, key: &str, max: usize, window: i64, now: i64) -> bool {
        let mut m = self.map.lock().unwrap_or_else(|e| e.into_inner());
        let q = m.entry(key.to_string()).or_default();
        q.retain(|t| now - t < window);
        q.len() >= max
    }
}

pub struct Runtime {
    pub settings: Settings,
    pub windows: Windows,
}

impl Runtime {
    pub fn new(settings: Settings) -> Self {
        Self { settings, windows: Windows::default() }
    }
}

/* ---------------- model ---------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Role {
    Member,
    Admin,
    Owner,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Admin => "admin",
            Self::Member => "member",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "owner" => Some(Self::Owner),
            "admin" => Some(Self::Admin),
            "member" => Some(Self::Member),
            _ => None,
        }
    }
    pub fn is_admin(self) -> bool {
        self >= Self::Admin
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Workspace {
    pub id: String,
    pub name: String,
    pub primary_domain: String,
    pub created_at: i64,
    pub owner: String,
    pub plan: Option<String>,
    /// `active` or `suspended`.
    pub status: String,
    /// `bootstrap` (from `FLLARE_ORG_ADMINS`) or `signup`.
    pub source: String,
    pub profile: Value,
    pub onboarding: Value,
    /// How the primary domain was proven: `email` (a code to an address on it
    /// at signup), `dns` (the ownership TXT record), `operator` (bootstrap).
    /// None for workspaces from before this was recorded, and for unproven claims.
    pub domain_proof: Option<String>,
    /// When an unproven domain claim lapses (signup without an email on the domain).
    pub claim_expires_at: Option<i64>,
    /// The address the owner signed up with (recovery, and a second way to sign in).
    pub contact_email: Option<String>,
    /// Who suspended it (`system:claim_expired` when an unproven claim lapsed).
    pub suspended_by: Option<String>,
    /// Soft-deleted by an operator (status `deleted`), purged after `purge_after`.
    pub deleted_at: Option<i64>,
    pub purge_after: Option<i64>,
}

impl Workspace {
    pub fn suspended(&self) -> bool {
        self.status == "suspended"
    }
    pub fn deleted(&self) -> bool {
        self.status == "deleted"
    }
    /// Nobody in it may sign in (suspended, or soft-deleted).
    pub fn blocked(&self) -> bool {
        self.suspended() || self.deleted()
    }
    /// The domain is claimed but not proven yet: people can use Fllare inside the
    /// workspace, but adding people and sending mail outside it stay locked.
    pub fn domain_pending(&self) -> bool {
        self.domain_proof.is_none() && self.claim_expires_at.is_some()
    }
    pub fn claim_expired(&self) -> bool {
        self.suspended() && self.suspended_by.as_deref() == Some(CLAIM_EXPIRED_BY)
    }
}

/// `suspended_by` when the expiry job closes a workspace whose claim lapsed.
pub const CLAIM_EXPIRED_BY: &str = "system:claim_expired";
/// How long an unproven domain claim lasts.
pub const CLAIM_DAYS: i64 = 14;

const COLS: &str = "id, name, primary_domain, created_at, owner, plan, status, source, profile, onboarding, domain_proof, claim_expires_at, contact_email, suspended_by, deleted_at, purge_after";

fn row_of(r: &rusqlite::Row<'_>) -> rusqlite::Result<Workspace> {
    let json = |s: String| serde_json::from_str(&s).unwrap_or_else(|_| json!({}));
    Ok(Workspace {
        id: r.get(0)?,
        name: r.get(1)?,
        primary_domain: r.get(2)?,
        created_at: r.get(3)?,
        owner: r.get(4)?,
        plan: r.get(5)?,
        status: r.get(6)?,
        source: r.get(7)?,
        profile: json(r.get(8)?),
        onboarding: json(r.get(9)?),
        domain_proof: r.get(10)?,
        claim_expires_at: r.get(11)?,
        contact_email: r.get(12)?,
        suspended_by: r.get(13)?,
        deleted_at: r.get(14)?,
        purge_after: r.get(15)?,
    })
}

type R<T> = Result<T, ApiError>;

pub fn new_id(prefix: &str) -> String {
    let mut b = [0u8; 12];
    rand::rngs::OsRng.fill_bytes(&mut b);
    format!("{prefix}{}", b.iter().map(|x| format!("{x:02x}")).collect::<String>())
}

pub fn sha256_hex(s: &str) -> String {
    Sha256::digest(s.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

pub fn get(db: &Db, id: &str) -> R<Option<Workspace>> {
    db.c()
        .query_row(&format!("SELECT {COLS} FROM workspaces WHERE id = ?1"), params![id], row_of)
        .optional()
        .map_err(db::internal)
}

pub fn by_primary(db: &Db, domain: &str) -> R<Option<Workspace>> {
    db.c()
        .query_row(&format!("SELECT {COLS} FROM workspaces WHERE primary_domain = ?1"), params![domain], row_of)
        .optional()
        .map_err(db::internal)
}

pub fn all(db: &Db) -> R<Vec<Workspace>> {
    let c = db.c();
    let mut st = c.prepare(&format!("SELECT {COLS} FROM workspaces ORDER BY created_at DESC, id")).map_err(db::internal)?;
    let it = st.query_map([], row_of).map_err(db::internal)?;
    it.collect::<Result<_, _>>().map_err(db::internal)
}

/// The workspace a domain belongs to: its primary domain (verified or not),
/// or a verified added domain.
pub fn by_domain(state: &AppState, domain: &str) -> R<Option<Workspace>> {
    let d = domain.trim().to_ascii_lowercase();
    if d.is_empty() {
        return Ok(None);
    }
    if let Some(w) = by_primary(&state.db, &d)? {
        return Ok(Some(w));
    }
    match crate::domains_setup::get_row(&state.db, &d)? {
        Some(r) if r.verified_at.is_some() => by_primary(&state.db, &r.workspace),
        _ => Ok(None),
    }
}

pub fn for_email(state: &AppState, email: &str) -> R<Option<Workspace>> {
    by_domain(state, domain_of(&email.trim().to_ascii_lowercase()))
}

/// Is the domain claimed by any workspace, including domains still waiting for proof?
pub fn domain_claimed(state: &AppState, domain: &str) -> R<bool> {
    Ok(by_primary(&state.db, domain)?.is_some() || crate::domains_setup::get_row(&state.db, domain)?.is_some())
}

/// The member's role in `ws` (stored), with the bootstrap list as a fallback
/// for the workspace it created.
pub fn role_in(state: &AppState, ws: &Workspace, email: &str) -> Role {
    let email = email.trim().to_ascii_lowercase();
    let stored: Option<String> = state
        .db
        .c()
        .query_row("SELECT role FROM workspace_members WHERE email = ?1 AND workspace_id = ?2", params![email, ws.id], |r| r.get(0))
        .optional()
        .unwrap_or_else(|e| {
            tracing::error!(error = %e, "cannot read a workspace role");
            None
        });
    let role = stored.as_deref().and_then(Role::parse).unwrap_or(Role::Member);
    if role == Role::Member && ws.source == "bootstrap" && state.config.org_admins.contains(&email) {
        return Role::Admin;
    }
    role
}

/// Is `email` an owner or admin of the (active) workspace its domain belongs to?
pub fn is_admin(state: &AppState, email: &str) -> bool {
    match for_email(state, email) {
        Ok(Some(ws)) if !ws.blocked() => role_in(state, &ws, email).is_admin(),
        _ => false,
    }
}

/// Owners and admins of the workspace whose primary domain is `primary`, sorted.
pub fn admins_of(state: &AppState, primary: &str) -> Vec<String> {
    let Ok(Some(ws)) = by_primary(&state.db, primary) else { return Vec::new() };
    let mut v: Vec<String> = {
        let c = state.db.c();
        let Ok(mut st) = c.prepare("SELECT email FROM workspace_members WHERE workspace_id = ?1 AND role IN ('owner','admin')") else {
            return Vec::new();
        };
        st.query_map(params![ws.id], |r| r.get::<_, String>(0)).map(|it| it.filter_map(Result::ok).collect()).unwrap_or_default()
    };
    if ws.source == "bootstrap" {
        v.extend(state.config.org_admins.iter().filter(|a| domain_of(a) == primary).cloned());
    }
    v.sort();
    v.dedup();
    v
}

pub fn set_role(db: &Db, ws: &str, email: &str, role: Role, by: &str, now: i64) -> R<()> {
    let email = email.trim().to_ascii_lowercase();
    let c = db.c();
    if role == Role::Member {
        c.execute("DELETE FROM workspace_members WHERE email = ?1 AND workspace_id = ?2", params![email, ws]).map_err(db::internal)?;
        return Ok(());
    }
    c.execute(
        "INSERT INTO workspace_members (email, workspace_id, role, added_at, added_by) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (email) DO UPDATE SET role = excluded.role, workspace_id = excluded.workspace_id",
        params![email, ws, role.as_str(), now, by],
    )
    .map(|_| ())
    .map_err(db::internal)
}

pub fn forget_member(db: &Db, email: &str) -> R<()> {
    db.c().execute("DELETE FROM workspace_members WHERE email = ?1", params![email.trim().to_ascii_lowercase()]).map(|_| ()).map_err(db::internal)
}

/// Is the workspace's primary domain proven? A primary domain without a
/// domain row was provisioned by the operator and counts as proven.
pub fn primary_verified(state: &AppState, ws: &Workspace) -> bool {
    match crate::domains_setup::get_row(&state.db, &ws.primary_domain) {
        Ok(Some(r)) => r.verified_at.is_some(),
        Ok(None) => true,
        Err(_) => false,
    }
}

pub struct NewWorkspace<'a> {
    pub name: &'a str,
    pub primary_domain: &'a str,
    pub owner: &'a str,
    pub source: &'a str,
    pub profile: Value,
    pub onboarding: Value,
    pub domain_proof: Option<&'a str>,
    pub claim_expires_at: Option<i64>,
    pub contact_email: Option<&'a str>,
}

/// Insert a workspace and its owner. 409 `domain_taken` if the domain already has one.
pub fn create(db: &Db, n: NewWorkspace<'_>, now: i64) -> R<Workspace> {
    let id = new_id("ws_");
    {
        let c = db.c();
        let r = c.execute(
            "INSERT INTO workspaces (id, name, primary_domain, created_at, owner, plan, status, source, profile, onboarding, domain_proof, claim_expires_at, contact_email)
             VALUES (?1, ?2, ?3, ?4, ?5, NULL, 'active', ?6, ?7, ?8, ?9, ?10, ?11)",
            params![id, n.name, n.primary_domain, now, n.owner, n.source, n.profile.to_string(), n.onboarding.to_string(), n.domain_proof, n.claim_expires_at, n.contact_email],
        );
        match r {
            Ok(_) => {}
            Err(rusqlite::Error::SqliteFailure(e, _)) if e.code == rusqlite::ErrorCode::ConstraintViolation => {
                return Err(ApiError::new(StatusCode::CONFLICT, "domain_taken", "that domain already belongs to a workspace"));
            }
            Err(e) => return Err(db::internal(e)),
        }
    }
    set_role(db, &id, n.owner, Role::Owner, n.owner, now)?;
    get(db, &id)?.ok_or_else(|| ApiError::new(StatusCode::INTERNAL_SERVER_ERROR, "internal", "workspace vanished"))
}

/// Remove a workspace row and its roles (used to undo a signup that failed half-way).
pub fn delete(db: &Db, id: &str) -> R<()> {
    let c = db.c();
    c.execute("DELETE FROM workspace_members WHERE workspace_id = ?1", params![id]).map_err(db::internal)?;
    c.execute("DELETE FROM workspaces WHERE id = ?1", params![id]).map(|_| ()).map_err(db::internal)
}

pub fn set_status(db: &Db, id: &str, status: &str, by: &str, now: i64) -> R<bool> {
    let n = db
        .c()
        .execute(
            "UPDATE workspaces SET status = ?2, suspended_at = CASE WHEN ?2 = 'suspended' THEN ?3 END, suspended_by = CASE WHEN ?2 = 'suspended' THEN ?4 END WHERE id = ?1",
            params![id, status, now, by],
        )
        .map_err(db::internal)?;
    Ok(n > 0)
}

/// Who holds a domain.
pub enum Claim {
    /// Nobody.
    Free,
    /// A workspace whose claim is not proven yet: whoever proves it first wins.
    Pending(Box<Workspace>),
    /// A workspace with a proven (or operator-provisioned) domain, or an added domain.
    Taken,
}

/// Who holds `domain` in the gateway's records (callers also ask Stalwart).
pub fn claim_of(state: &AppState, domain: &str) -> R<Claim> {
    if let Some(ws) = by_primary(&state.db, domain)? {
        return Ok(if ws.domain_pending() { Claim::Pending(Box::new(ws)) } else { Claim::Taken });
    }
    if crate::domains_setup::get_row(&state.db, domain)?.is_some() {
        return Ok(Claim::Taken);
    }
    Ok(Claim::Free)
}

/// The workspace whose primary domain is `primary` proved it (`how`: `dns`).
/// Lifts the claim's locks and reopens a workspace the expiry job closed.
/// Returns the workspace as it was when it had been pending (None otherwise).
pub fn mark_proven(db: &Db, primary: &str, how: &str) -> R<Option<Workspace>> {
    let Some(ws) = by_primary(db, primary)? else { return Ok(None) };
    if ws.domain_proof.is_some() {
        return Ok(None);
    }
    db.c()
        .execute(
            "UPDATE workspaces SET domain_proof = ?2, claim_expires_at = NULL,
               status = CASE WHEN suspended_by = ?3 THEN 'active' ELSE status END,
               suspended_at = CASE WHEN suspended_by = ?3 THEN NULL ELSE suspended_at END,
               suspended_by = CASE WHEN suspended_by = ?3 THEN NULL ELSE suspended_by END
             WHERE id = ?1",
            params![ws.id, how, CLAIM_EXPIRED_BY],
        )
        .map_err(db::internal)?;
    Ok(ws.domain_pending().then_some(ws))
}

/// Move an unproven claim's deadline (operators). Reopens a workspace the expiry job closed.
pub fn extend_claim(db: &Db, id: &str, until: i64) -> R<bool> {
    let n = db
        .c()
        .execute(
            "UPDATE workspaces SET claim_expires_at = ?2,
               status = CASE WHEN suspended_by = ?3 THEN 'active' ELSE status END,
               suspended_at = CASE WHEN suspended_by = ?3 THEN NULL ELSE suspended_at END,
               suspended_by = CASE WHEN suspended_by = ?3 THEN NULL ELSE suspended_by END
             WHERE id = ?1 AND domain_proof IS NULL AND claim_expires_at IS NOT NULL",
            params![id, until, CLAIM_EXPIRED_BY],
        )
        .map_err(db::internal)?;
    Ok(n > 0)
}

/// Is the workspace whose primary domain is `primary` still waiting for its domain proof?
pub fn pending_by_primary(db: &Db, primary: &str) -> bool {
    matches!(by_primary(db, primary), Ok(Some(ws)) if ws.domain_pending())
}

/// 403 `domain_unproven`: what a pending workspace cannot do yet.
pub fn domain_unproven(what: &str) -> ApiError {
    ApiError::new(
        StatusCode::FORBIDDEN,
        "domain_unproven",
        format!("{what} once your domain is proven; add the ownership record in Admin › Domains"),
    )
}

/// The claim facts the web app shows (deadline and what is locked).
pub fn claim_json(ws: &Workspace) -> Value {
    let now = db::now();
    json!({
        "pending": ws.domain_pending(),
        "proof": ws.domain_proof,
        "expiresAt": ws.claim_expires_at.map(|t| format_utc(t.max(0) as u64)),
        "daysLeft": ws.claim_expires_at.filter(|_| ws.domain_pending()).map(|t| ((t - now).max(0) + 86_399) / 86_400),
        "expired": ws.claim_expired(),
    })
}

/// Soft-delete (operators): nobody signs in; purged after `purge_after`.
pub fn soft_delete(db: &Db, id: &str, by: &str, now: i64, purge_after: i64) -> R<()> {
    db.c()
        .execute("UPDATE workspaces SET status = 'deleted', deleted_at = ?2, purge_after = ?3, suspended_by = ?4 WHERE id = ?1", params![id, now, purge_after, by])
        .map(|_| ())
        .map_err(db::internal)
}

pub fn undelete(db: &Db, id: &str) -> R<()> {
    db.c()
        .execute("UPDATE workspaces SET status = 'active', deleted_at = NULL, purge_after = NULL, suspended_by = NULL, suspended_at = NULL WHERE id = ?1 AND status = 'deleted'", params![id])
        .map(|_| ())
        .map_err(db::internal)
}

fn update_json(db: &Db, id: &str, column: &str, v: &Value) -> R<()> {
    let sql = match column {
        "profile" => "UPDATE workspaces SET profile = ?2 WHERE id = ?1",
        "onboarding" => "UPDATE workspaces SET onboarding = ?2 WHERE id = ?1",
        _ => unreachable!("only profile and onboarding are JSON columns"),
    };
    db.c().execute(sql, params![id, v.to_string()]).map(|_| ()).map_err(db::internal)
}

fn set_name(db: &Db, id: &str, name: &str) -> R<()> {
    db.c().execute("UPDATE workspaces SET name = ?2 WHERE id = ?1", params![id, name]).map(|_| ()).map_err(db::internal)
}

/// A friendly workspace name from a domain: `acme-tools.co.uk` → `Acme Tools`.
pub fn name_from_domain(domain: &str) -> String {
    let label = domain.split('.').next().unwrap_or(domain);
    label
        .split(['-', '_'])
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut c = w.chars();
            c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Create the workspaces `FLLARE_ORG_ADMINS` implies (once) and keep its
/// addresses admins of them. Existing data keyed by the primary domain
/// (domains, policies, SSO, audit) needs no move: it is found by that domain.
pub fn bootstrap(state: &AppState) -> R<()> {
    let mut by_domain: Vec<(String, Vec<String>)> = Vec::new();
    for a in &state.config.org_admins {
        let d = domain_of(a).to_string();
        if d.is_empty() {
            continue;
        }
        match by_domain.iter_mut().find(|(x, _)| *x == d) {
            Some((_, v)) => v.push(a.clone()),
            None => by_domain.push((d, vec![a.clone()])),
        }
    }
    let now = db::now();
    for (domain, admins) in by_domain {
        let ws = match by_primary(&state.db, &domain)? {
            Some(ws) => ws,
            None => {
                let name = if !state.config.production && domain == "fllare.test" { "Fllare dev".to_string() } else { name_from_domain(&domain) };
                let ws = create(
                    &state.db,
                    NewWorkspace {
                        name: &name,
                        primary_domain: &domain,
                        owner: &admins[0],
                        source: "bootstrap",
                        profile: json!({"companyName": name}),
                        // Workspaces that existed before signup skip the first-run setup.
                        onboarding: json!({"complete": true}),
                        domain_proof: Some("operator"),
                        claim_expires_at: None,
                        contact_email: None,
                    },
                    now,
                )?;
                tracing::info!(workspace = %ws.id, %domain, "created the workspace for FLLARE_ORG_ADMINS");
                ws
            }
        };
        for a in &admins {
            if !has_stored_role(&state.db, a)? {
                set_role(&state.db, &ws.id, a, Role::Admin, "bootstrap", now)?;
            }
        }
    }
    Ok(())
}

fn has_stored_role(db: &Db, email: &str) -> R<bool> {
    db.c()
        .query_row("SELECT 1 FROM workspace_members WHERE email = ?1", params![email], |_| Ok(()))
        .optional()
        .map(|o| o.is_some())
        .map_err(db::internal)
}

/* ---------------- sending before the domain is proven ---------------- */

/// Count one outgoing message for a workspace whose domain is not verified yet; false when over the daily limit.
pub fn allow_unverified_send(state: &AppState, ws: &str, count: i64) -> R<bool> {
    let limit = state.tenancy.settings.unverified_daily_sends;
    let now = db::now();
    let c = state.db.c();
    c.execute("DELETE FROM workspace_sends WHERE ts < ?1", params![now - 86_400]).map_err(db::internal)?;
    let sent: i64 = c
        .query_row("SELECT COUNT(*) FROM workspace_sends WHERE workspace_id = ?1", params![ws], |r| r.get(0))
        .map_err(db::internal)?;
    if sent + count > limit {
        return Ok(false);
    }
    for _ in 0..count {
        c.execute("INSERT INTO workspace_sends (workspace_id, ts) VALUES (?1, ?2)", params![ws, now]).map_err(db::internal)?;
    }
    Ok(true)
}

/* ---------------- onboarding state ---------------- */

pub const STEPS: [&str; 3] = ["domain", "import", "team"];

fn step_state(ws: &Workspace, step: &str) -> String {
    ws.onboarding.pointer(&format!("/steps/{step}")).and_then(Value::as_str).unwrap_or("todo").to_string()
}

/// The domain facts the setup flow and the banner need (stored, no lookups).
fn domain_facts(state: &AppState, ws: &Workspace) -> Value {
    match crate::domains_setup::get_row(&state.db, &ws.primary_domain) {
        Ok(Some(r)) => {
            let report: Option<Value> = r.last_report.as_deref().and_then(|s| serde_json::from_str(s).ok());
            let status = report.as_ref().and_then(|v| v["status"].as_str().map(str::to_string)).unwrap_or_else(|| "pending".into());
            json!({
                "domain": ws.primary_domain, "status": status, "verified": r.verified_at.is_some(),
                "recordsReady": report.as_ref().and_then(|v| v["recordsReady"].as_bool()).unwrap_or(false),
                "live": r.mx_live_at.is_some() || status == "live",
                "registrar": report.as_ref().and_then(|v| v["registrar"]["name"].as_str().map(str::to_string)),
            })
        }
        _ => json!({"domain": ws.primary_domain, "status": "live", "verified": true, "recordsReady": true, "live": true, "registrar": null}),
    }
}

pub fn onboarding_json(state: &AppState, ws: &Workspace, role: Role) -> Value {
    let steps: serde_json::Map<String, Value> = STEPS.iter().map(|s| (s.to_string(), json!(step_state(ws, s)))).collect();
    let complete = ws.onboarding["complete"].as_bool().unwrap_or(false);
    json!({
        "workspace": workspace_json(ws),
        "role": role.as_str(),
        "isAdmin": role.is_admin(),
        "complete": complete,
        "steps": steps,
        "bannerDismissed": ws.onboarding["bannerDismissed"].as_bool().unwrap_or(false),
        "domain": domain_facts(state, ws),
        "claim": claim_json(ws),
        "currentProvider": ws.profile["currentProvider"].as_str().unwrap_or(""),
    })
}

pub fn workspace_json(ws: &Workspace) -> Value {
    json!({
        "id": ws.id, "name": ws.name, "primaryDomain": ws.primary_domain, "createdAt": format_utc(ws.created_at.max(0) as u64),
        "owner": ws.owner, "plan": ws.plan, "status": ws.status, "source": ws.source,
    })
}

/// `GET /api/v1/onboarding`: the signed-in person's workspace and its first-run progress.
pub async fn onboarding_get(State(state): State<AppState>, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let email = admin::signed_in(&state, &headers)?;
    let Some(ws) = for_email(&state, &email)? else {
        return Ok(Json(json!({"workspace": null, "role": "member", "isAdmin": false, "complete": true})));
    };
    let role = role_in(&state, &ws, &email);
    Ok(Json(onboarding_json(&state, &ws, role)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OnboardingPut {
    #[serde(default)]
    step: Option<String>,
    #[serde(default)]
    state: Option<String>,
    #[serde(default)]
    complete: Option<bool>,
    #[serde(default)]
    banner_dismissed: Option<bool>,
}

/// `PUT /api/v1/onboarding {step?, state?, complete?, bannerDismissed?}` (owners and admins).
pub async fn onboarding_put(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: OnboardingPut = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {step, state}"))?;
    let mut ws = admin.ws(&state)?;
    let mut o = ws.onboarding.clone();
    if !o.is_object() {
        o = json!({});
    }
    if let Some(step) = b.step.as_deref() {
        let st = b.state.as_deref().unwrap_or("done");
        if !STEPS.contains(&step) || !["done", "skipped", "later", "todo"].contains(&st) {
            return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid_step", "unknown step or state"));
        }
        o["steps"][step] = json!(st);
    }
    if let Some(c) = b.complete {
        o["complete"] = json!(c);
    }
    if let Some(d) = b.banner_dismissed {
        o["bannerDismissed"] = json!(d);
    }
    update_json(&state.db, &ws.id, "onboarding", &o)?;
    ws.onboarding = o;
    admin::audit(&state, &admin, "workspace.onboarding", &format!("{}: {}", ws.primary_domain, b.step.as_deref().unwrap_or("progress")), Ok(()));
    Ok(Json(onboarding_json(&state, &ws, admin.role)))
}

/* ---------------- workspace profile (Admin > Workspace) ---------------- */

pub const SIZES: [&str; 5] = ["1-9", "10-49", "50-249", "250-999", "1000+"];
pub const INDUSTRIES: [&str; 12] = [
    "Technology", "Professional services", "Finance", "Healthcare", "Education", "Non-profit", "Retail and e-commerce",
    "Manufacturing", "Media and creative", "Government", "Hospitality", "Other",
];
pub const PROVIDERS: [&str; 5] = ["google", "microsoft", "zoho", "other", "none"];

/// The company profile: what signup asked, editable later. Returns the cleaned value or a 422.
pub fn clean_profile(v: &Value) -> Result<Value, ApiError> {
    let bad = |code: &'static str, m: &str| ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, code, m.to_string());
    let s = |k: &str, max: usize| -> Result<String, ApiError> {
        let t = v.get(k).and_then(Value::as_str).unwrap_or("").trim().to_string();
        if t.chars().count() > max {
            return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "too_long", format!("{k} is too long")));
        }
        Ok(t)
    };
    let company = s("companyName", 160)?;
    if company.is_empty() {
        return Err(bad("company_required", "enter your company's name"));
    }
    let website = s("website", 200)?;
    if !website.is_empty() && (website.contains(char::is_whitespace) || !website.contains('.')) {
        return Err(bad("invalid_website", "enter a website like yourcompany.com"));
    }
    let size = s("size", 16)?;
    if !SIZES.contains(&size.as_str()) {
        return Err(bad("size_required", "choose your company's size"));
    }
    let industry = s("industry", 64)?;
    if !INDUSTRIES.contains(&industry.as_str()) {
        return Err(bad("industry_required", "choose an industry"));
    }
    let provider = s("currentProvider", 16)?;
    if !PROVIDERS.contains(&provider.as_str()) {
        return Err(bad("provider_required", "tell us where your email is today"));
    }
    let mailboxes = v.get("plannedMailboxes").and_then(Value::as_i64).unwrap_or(0);
    if !(1..=100_000).contains(&mailboxes) {
        return Err(bad("invalid_mailboxes", "enter how many mailboxes you plan to create (at least 1)"));
    }
    let country = s("country", 2)?.to_ascii_uppercase();
    if !(country.is_empty() || (country.len() == 2 && country.bytes().all(|b| b.is_ascii_uppercase()))) {
        return Err(bad("invalid_country", "unknown country"));
    }
    Ok(json!({
        "companyName": company, "website": website, "size": size, "industry": industry,
        "currentProvider": provider, "plannedMailboxes": mailboxes, "country": country,
    }))
}

/// `GET /api/v1/admin/workspace`
pub async fn settings_get(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let ws = admin.ws(&state)?;
    let mut v = workspace_json(&ws);
    v["profile"] = ws.profile.clone();
    v["role"] = json!(admin.role.as_str());
    v["choices"] = json!({"sizes": SIZES, "industries": INDUSTRIES, "providers": PROVIDERS});
    Ok(Json(v))
}

#[derive(Deserialize)]
struct SettingsPut {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    profile: Option<Value>,
}

/// `PUT /api/v1/admin/workspace {name?, profile?}`
pub async fn settings_put(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: SettingsPut = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {name, profile}"))?;
    let ws = admin.ws(&state)?;
    let result = (|| {
        if let Some(n) = b.name.as_deref().map(str::trim) {
            if n.is_empty() || n.chars().count() > 80 {
                return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid_name", "use 1 to 80 characters"));
            }
            set_name(&state.db, &ws.id, n)?;
        }
        if let Some(p) = &b.profile {
            let mut clean = clean_profile(p)?;
            // Personal details from signup are kept.
            for k in ["ownerTitle", "ownerPhone"] {
                if let Some(x) = ws.profile.get(k) {
                    clean[k] = x.clone();
                }
            }
            update_json(&state.db, &ws.id, "profile", &clean)?;
        }
        Ok(())
    })();
    admin::audit(&state, &admin, "workspace.update", &ws.primary_domain, result.as_ref().copied());
    result?;
    settings_get(State(state), Method::GET, headers).await
}

#[derive(Deserialize)]
struct RoleBody {
    role: String,
}

/// `PUT /api/v1/admin/users/{id}/role {role: admin|member}`. The owner's role does not change here.
pub async fn set_user_role(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: RoleBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {role}"))?;
    let mut target = id.clone();
    let result = async {
        let a = admin::scoped_account(&state, &admin, &id).await?;
        target = a.email.clone();
        let ws = admin.ws(&state)?;
        let role = match b.role.as_str() {
            "admin" => Role::Admin,
            "member" => Role::Member,
            _ => return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "invalid_role", "role must be admin or member")),
        };
        if role_in(&state, &ws, &a.email) == Role::Owner {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "owner_role", "the owner stays the owner"));
        }
        if a.email == admin.email {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "cannot_change_self", "ask another admin to change your role"));
        }
        set_role(&state.db, &ws.id, &a.email, role, &admin.email, db::now())?;
        Ok(json!({"email": a.email, "role": role.as_str()}))
    }
    .await;
    admin::audit(&state, &admin, &format!("user.role_{}", b.role), &target, result.as_ref().map(|_| ()));
    Ok(Json(result?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_from_domains() {
        assert_eq!(name_from_domain("acme.com"), "Acme");
        assert_eq!(name_from_domain("acme-tools.co.uk"), "Acme Tools");
        assert_eq!(name_from_domain("x_y.test"), "X Y");
    }

    #[test]
    fn modes_default_by_environment() {
        let none = |_: &str| None;
        assert_eq!(Settings::from_lookup(false, &none).signup_mode, SignupMode::Open);
        assert_eq!(Settings::from_lookup(true, &none).signup_mode, SignupMode::Invite);
        let closed = |k: &str| (k == "FLLARE_SIGNUP_MODE").then(|| "closed".to_string());
        assert_eq!(Settings::from_lookup(true, &closed).signup_mode, SignupMode::Closed);
    }

    #[test]
    fn dev_codes_are_impossible_in_production() {
        let on = |k: &str| (k == "FLLARE_DEV_LOG_CODES").then(|| "1".to_string());
        assert!(!Settings::from_lookup(true, &on).dev_codes);
        assert!(Settings::from_lookup(false, &on).dev_codes);
    }

    #[test]
    fn windows_limit_and_slide() {
        let w = Windows::default();
        assert!(w.hit("k", 2, 60, 0));
        assert!(w.hit("k", 2, 60, 1));
        assert!(!w.hit("k", 2, 60, 2));
        assert!(w.hit("k", 2, 60, 61));
    }

    #[test]
    fn profiles_are_validated() {
        let ok = json!({"companyName": "Acme", "website": "acme.com", "size": "10-49", "industry": "Technology", "currentProvider": "google", "plannedMailboxes": 12});
        assert_eq!(clean_profile(&ok).unwrap()["plannedMailboxes"], 12);
        let mut bad = ok.clone();
        bad["size"] = json!("huge");
        assert_eq!(clean_profile(&bad).unwrap_err().code, "size_required");
        let mut bad = ok;
        bad["plannedMailboxes"] = json!(0);
        assert_eq!(clean_profile(&bad).unwrap_err().code, "invalid_mailboxes");
    }
}
