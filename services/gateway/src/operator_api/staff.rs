//! Staff, roles and permissions.
//!
//! Staff are the people who run Compact. Each one is a Compact mailbox (they sign
//! in with its password and a TOTP code) with one role:
//!
//! | Role | Job |
//! |---|---|
//! | `owner` | Everything, including staff, signup policy, audit retention, and requesting or approving the deletion or ownership transfer of an organization |
//! | `operations` | Platform and mail operations: suspend and restore, claims, blocks, sending limits, suppressions, the queue, incidents, jobs, abuse cases |
//! | `support` | Customer views, internal notes, resend resume links, notes on abuse cases, the Support queue; sees only its own entries in the audit log |
//! | `read_only` | Every read, nothing else |
//!
//! The `staff` table is the source of truth. `FLLARE_OPERATORS` is only a
//! bootstrap: while no active Owner exists (a fresh install), its addresses
//! become Owners at the next sign-in attempt. The last active Owner can be
//! neither removed nor demoted, so that never happens again by accident.
//!
//! Permissions are enforced on every route by `super::enforce` (fail closed:
//! a route without a rule answers 403 to everyone).

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};

use super::{auth::require, err, iso, not_found};
use crate::{db, error::ApiError, AppState};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Owner,
    Operations,
    Support,
    ReadOnly,
}

impl Role {
    pub const ALL: [Role; 4] = [Role::Owner, Role::Operations, Role::Support, Role::ReadOnly];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Operations => "operations",
            Self::Support => "support",
            Self::ReadOnly => "read_only",
        }
    }
    pub fn parse(s: &str) -> Option<Self> {
        match s.trim() {
            "owner" => Some(Self::Owner),
            "operations" => Some(Self::Operations),
            "support" => Some(Self::Support),
            "read_only" => Some(Self::ReadOnly),
            _ => None,
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            Self::Owner => "Owner",
            Self::Operations => "Operations",
            Self::Support => "Support",
            Self::ReadOnly => "Read-only",
        }
    }
    pub fn description(self) -> &'static str {
        match self {
            Self::Owner => "Everything, including staff, signup policy, audit retention, and deleting or transferring an organization (with a second Owner's approval).",
            Self::Operations => "Platform and mail operations: suspend and restore organizations, domain claims, blocks, sending limits, suppressions, the outbound queue, incidents, background jobs and abuse cases.",
            Self::Support => "Customer views, internal notes, resume links for stuck signups, notes on abuse cases, and the Support queue (reply, notes, assign, status). Sees only its own entries in the audit log.",
            Self::ReadOnly => "Every page and export, no changes.",
        }
    }
    pub fn has(self, p: Perm) -> bool {
        perms(self).contains(&p)
    }
}

/// One thing a role may do. Every Operator API route needs exactly one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Perm {
    /// Every read (lists, details, exports).
    View,
    /// The whole platform audit log (Support reads only its own entries, with `View`).
    AuditRead,
    NotesWrite,
    SignupsResend,
    AbuseComment,
    SignupsApprove,
    InvitesManage,
    OrgsSuspend,
    OrgsClaims,
    OrgsResetAccess,
    BlocksManage,
    LimitsManage,
    SuppressionsManage,
    QueueManage,
    JobsRun,
    IncidentsManage,
    AbuseManage,
    ErrorsDismiss,
    /// Request (and, as a different person, approve) the deletion of an organization.
    OrgsDelete,
    /// Request (and, as a different person, approve) an ownership transfer.
    OrgsTransfer,
    StaffManage,
    SettingsManage,
    EngineManage,
    /// Reply to support conversations, add internal notes, assign and change their status.
    SupportReply,
}

impl Perm {
    pub const ALL: [Perm; 24] = [
        Perm::View, Perm::AuditRead, Perm::NotesWrite, Perm::SignupsResend, Perm::AbuseComment, Perm::SignupsApprove, Perm::InvitesManage,
        Perm::OrgsSuspend, Perm::OrgsClaims, Perm::OrgsResetAccess, Perm::BlocksManage, Perm::LimitsManage, Perm::SuppressionsManage,
        Perm::QueueManage, Perm::JobsRun, Perm::IncidentsManage, Perm::AbuseManage, Perm::ErrorsDismiss, Perm::OrgsDelete, Perm::OrgsTransfer,
        Perm::StaffManage, Perm::SettingsManage, Perm::EngineManage, Perm::SupportReply,
    ];
    pub fn as_str(self) -> &'static str {
        match self {
            Self::View => "view",
            Self::AuditRead => "audit.read",
            Self::NotesWrite => "notes.write",
            Self::SignupsResend => "signups.resend",
            Self::AbuseComment => "abuse.comment",
            Self::SignupsApprove => "signups.approve",
            Self::InvitesManage => "invites.manage",
            Self::OrgsSuspend => "organizations.suspend",
            Self::OrgsClaims => "organizations.claims",
            Self::OrgsResetAccess => "organizations.reset_access",
            Self::BlocksManage => "blocks.manage",
            Self::LimitsManage => "limits.manage",
            Self::SuppressionsManage => "suppressions.manage",
            Self::QueueManage => "queue.manage",
            Self::JobsRun => "jobs.run",
            Self::IncidentsManage => "incidents.manage",
            Self::AbuseManage => "abuse.manage",
            Self::ErrorsDismiss => "errors.dismiss",
            Self::OrgsDelete => "organizations.delete",
            Self::OrgsTransfer => "organizations.transfer",
            Self::StaffManage => "staff.manage",
            Self::SettingsManage => "settings.manage",
            Self::EngineManage => "engine.manage",
            Self::SupportReply => "support.reply",
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            Self::View => "See every page and export lists",
            Self::AuditRead => "Read the whole audit log",
            Self::NotesWrite => "Add internal notes to organizations",
            Self::SignupsResend => "Resend a signup's resume link",
            Self::AbuseComment => "Add notes to abuse cases",
            Self::SignupsApprove => "Approve waitlisted signups, block signup addresses",
            Self::InvitesManage => "Create and revoke invite codes",
            Self::OrgsSuspend => "Suspend, restore and undelete organizations",
            Self::OrgsClaims => "Extend unproven domain claims",
            Self::OrgsResetAccess => "Reset an owner's access",
            Self::BlocksManage => "Add and remove blocks",
            Self::LimitsManage => "Change sending limits",
            Self::SuppressionsManage => "Add and remove suppressions",
            Self::QueueManage => "Retry and cancel queued messages",
            Self::JobsRun => "Run background jobs now",
            Self::IncidentsManage => "Create and update incidents and maintenance",
            Self::AbuseManage => "Open, assign and close abuse cases",
            Self::ErrorsDismiss => "Dismiss error groups",
            Self::OrgsDelete => "Request or approve deleting an organization",
            Self::OrgsTransfer => "Request or approve an ownership transfer",
            Self::StaffManage => "Add, remove and change staff",
            Self::SettingsManage => "Signup policy and audit retention",
            Self::EngineManage => "Connect the mail engine's delivery events",
            Self::SupportReply => "Reply to support conversations, add internal notes, assign them and change their status",
        }
    }
}

const SUPPORT: &[Perm] = &[Perm::View, Perm::NotesWrite, Perm::SignupsResend, Perm::AbuseComment, Perm::SupportReply];
const OPERATIONS: &[Perm] = &[
    Perm::View, Perm::AuditRead, Perm::NotesWrite, Perm::SignupsResend, Perm::AbuseComment, Perm::SignupsApprove, Perm::InvitesManage,
    Perm::OrgsSuspend, Perm::OrgsClaims, Perm::OrgsResetAccess, Perm::BlocksManage, Perm::LimitsManage, Perm::SuppressionsManage,
    Perm::QueueManage, Perm::JobsRun, Perm::IncidentsManage, Perm::AbuseManage, Perm::ErrorsDismiss, Perm::SupportReply,
];
const READ_ONLY: &[Perm] = &[Perm::View, Perm::AuditRead];

pub fn perms(role: Role) -> &'static [Perm] {
    match role {
        Role::Owner => &Perm::ALL,
        Role::Operations => OPERATIONS,
        Role::Support => SUPPORT,
        Role::ReadOnly => READ_ONLY,
    }
}

pub fn perm_names(role: Role) -> Vec<&'static str> {
    perms(role).iter().map(|p| p.as_str()).collect()
}

/* ---------------- the staff table ---------------- */

#[derive(Debug, Clone)]
pub struct Member {
    pub email: String,
    pub role: Role,
    pub status: String,
    pub added_by: String,
    pub added_at: i64,
    pub updated_by: Option<String>,
    pub updated_at: Option<i64>,
    pub removed_by: Option<String>,
    pub removed_at: Option<i64>,
    pub last_sign_in_at: Option<i64>,
}

const COLS: &str = "email, role, status, added_by, added_at, updated_by, updated_at, removed_by, removed_at, last_sign_in_at";

fn row(r: &rusqlite::Row) -> rusqlite::Result<Member> {
    Ok(Member {
        email: r.get(0)?,
        role: Role::parse(&r.get::<_, String>(1)?).unwrap_or(Role::ReadOnly),
        status: r.get(2)?,
        added_by: r.get(3)?,
        added_at: r.get(4)?,
        updated_by: r.get(5)?,
        updated_at: r.get(6)?,
        removed_by: r.get(7)?,
        removed_at: r.get(8)?,
        last_sign_in_at: r.get(9)?,
    })
}

pub fn get(db: &db::Db, email: &str) -> Result<Option<Member>, ApiError> {
    db.c()
        .query_row(&format!("SELECT {COLS} FROM staff WHERE email = ?1"), params![email.trim().to_ascii_lowercase()], row)
        .optional()
        .map_err(db::internal)
}

/// The active staff member's role (None: not staff, or removed).
pub fn role_of(state: &AppState, email: &str) -> Result<Option<Role>, ApiError> {
    ensure_bootstrap(state)?;
    Ok(get(&state.db, email)?.filter(|m| m.status == "active").map(|m| m.role))
}

pub fn all(db: &db::Db) -> Result<Vec<Member>, ApiError> {
    let c = db.c();
    let mut st = c.prepare(&format!("SELECT {COLS} FROM staff ORDER BY status, added_at, email")).map_err(db::internal)?;
    let v = st.query_map([], row).map_err(db::internal)?.collect::<Result<Vec<_>, _>>().map_err(db::internal)?;
    Ok(v)
}

fn active_owners(db: &db::Db) -> Result<i64, ApiError> {
    db.c().query_row("SELECT COUNT(*) FROM staff WHERE role = 'owner' AND status = 'active'", [], |r| r.get(0)).map_err(db::internal)
}

/// First run (no active Owner): the `FLLARE_OPERATORS` addresses become Owners.
pub fn ensure_bootstrap(state: &AppState) -> Result<(), ApiError> {
    if active_owners(&state.db)? > 0 {
        return Ok(());
    }
    let now = db::now();
    for email in &state.tenancy.settings.operators {
        let n = state
            .db
            .c()
            .execute(
                "INSERT INTO staff (email, role, status, added_by, added_at) VALUES (?1, 'owner', 'active', 'bootstrap:FLLARE_OPERATORS', ?2)
                 ON CONFLICT (email) DO UPDATE SET role = 'owner', status = 'active', updated_by = 'bootstrap:FLLARE_OPERATORS', updated_at = ?2,
                   removed_by = NULL, removed_at = NULL",
                params![email, now],
            )
            .map_err(db::internal)?;
        if n > 0 {
            tracing::warn!(%email, "no active Owner: FLLARE_OPERATORS made this address an Owner");
            super::record_system(state, "staff.bootstrap", "staff", email, "ok", "FLLARE_OPERATORS (no active Owner)", None, Some(json!({"role": "owner", "status": "active"})));
        }
    }
    Ok(())
}

pub fn touch_sign_in(db: &db::Db, email: &str, now: i64) {
    let _ = db.c().execute("UPDATE staff SET last_sign_in_at = ?2 WHERE email = ?1", params![email, now]);
}

fn member_json(state: &AppState, m: &Member) -> Value {
    json!({
        "email": m.email, "role": m.role.as_str(), "roleLabel": m.role.label(), "status": m.status,
        "twoFactor": crate::security::two_factor_on(state, &m.email).unwrap_or(false),
        "addedBy": m.added_by, "addedAt": iso(m.added_at), "updatedBy": m.updated_by, "updatedAt": m.updated_at.map(iso),
        "removedBy": m.removed_by, "removedAt": m.removed_at.map(iso), "lastSignInAt": m.last_sign_in_at.map(iso),
    })
}

/// `GET /op/v1/staff` → `{staff: [...], owners}`
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let list: Vec<Value> = all(&state.db)?.iter().map(|m| member_json(&state, m)).collect();
    Ok(Json(json!({"staff": list, "activeOwners": active_owners(&state.db)?})))
}

/// `GET /op/v1/staff/roles` → every role with its permissions, and every permission with its label.
pub async fn roles(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require(&state, &method, &headers)?;
    let roles: Vec<Value> = Role::ALL
        .iter()
        .map(|r| json!({"id": r.as_str(), "label": r.label(), "description": r.description(), "permissions": perm_names(*r)}))
        .collect();
    let permissions: Vec<Value> = Perm::ALL.iter().map(|p| json!({"id": p.as_str(), "label": p.label()})).collect();
    let approvals: Vec<Value> = super::approvals::KINDS
        .iter()
        .map(|(k, p, label)| json!({"kind": k, "label": label, "permission": p.as_str(), "rule": "requested by one staff member with the permission, approved by a different one with the same permission, within 24 hours"}))
        .collect();
    Ok(Json(json!({"roles": roles, "permissions": permissions, "fourEyes": approvals})))
}

#[derive(Deserialize)]
struct AddBody {
    email: String,
    role: String,
}

/// `POST /op/v1/staff {email, role}` → 201 `{member}`. The address must be an existing Compact mailbox.
pub async fn add(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<(StatusCode, Json<Value>), ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: AddBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {email, role}"))?;
    let email = b.email.trim().to_ascii_lowercase();
    let result = async {
        let role = Role::parse(&b.role).ok_or_else(|| err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_role", "role must be owner, operations, support or read_only"))?;
        if crate::stalwart::split_email(&email).is_err() {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_email", "not an email address"));
        }
        if get(&state.db, &email)?.is_some_and(|m| m.status == "active") {
            return Err(err(StatusCode::CONFLICT, "already_staff", "this person is already on the staff"));
        }
        let accounts = crate::admin::stalwart(&state).list_managed().await?;
        if !accounts.iter().any(|a| a.email == email) {
            return Err(err(StatusCode::UNPROCESSABLE_ENTITY, "no_mailbox", "staff sign in with a Compact mailbox; this address has none"));
        }
        let now = db::now();
        state
            .db
            .c()
            .execute(
                "INSERT INTO staff (email, role, status, added_by, added_at) VALUES (?1, ?2, 'active', ?3, ?4)
                 ON CONFLICT (email) DO UPDATE SET role = excluded.role, status = 'active', added_by = excluded.added_by, added_at = excluded.added_at,
                   updated_by = NULL, updated_at = NULL, removed_by = NULL, removed_at = NULL",
                params![email, role.as_str(), op.email, now],
            )
            .map_err(db::internal)?;
        Ok(role)
    }
    .await;
    let after = result.as_ref().ok().map(|r| json!({"role": r.as_str(), "status": "active"}));
    op.change(&state, "staff.add", "staff", &email, result.as_ref().map_or_else(|e| e.code, |_| "ok"), "", None, after);
    result?;
    let m = get(&state.db, &email)?.ok_or_else(|| not_found("staff member"))?;
    Ok((StatusCode::CREATED, Json(json!({"member": member_json(&state, &m)}))))
}

#[derive(Deserialize)]
struct RoleBody {
    role: String,
    #[serde(default)]
    reason: String,
}

/// `PUT /op/v1/staff/{email} {role, reason?}` → `{member}`. Not your own role; never the last Owner's.
pub async fn set_role(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(email): Path<String>, body: Bytes) -> Result<Json<Value>, ApiError> {
    let op = require(&state, &method, &headers)?;
    let b: RoleBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {role, reason?}"))?;
    let email = email.trim().to_ascii_lowercase();
    let before = get(&state.db, &email)?.filter(|m| m.status == "active");
    let result = (|| {
        let m = before.clone().ok_or_else(|| not_found("staff member"))?;
        let role = Role::parse(&b.role).ok_or_else(|| err(StatusCode::UNPROCESSABLE_ENTITY, "invalid_role", "role must be owner, operations, support or read_only"))?;
        if email == op.email {
            return Err(err(StatusCode::FORBIDDEN, "own_role", "another Owner must change your role"));
        }
        if m.role == Role::Owner && role != Role::Owner && active_owners(&state.db)? <= 1 {
            return Err(err(StatusCode::CONFLICT, "last_owner", "the last Owner cannot be demoted; make someone else an Owner first"));
        }
        state
            .db
            .c()
            .execute("UPDATE staff SET role = ?2, updated_by = ?3, updated_at = ?4 WHERE email = ?1", params![email, role.as_str(), op.email, db::now()])
            .map_err(db::internal)?;
        Ok(role)
    })();
    op.change(
        &state,
        "staff.role",
        "staff",
        &email,
        result.as_ref().map_or_else(|e| e.code, |_| "ok"),
        &b.reason,
        before.as_ref().map(|m| json!({"role": m.role.as_str()})),
        result.as_ref().ok().map(|r| json!({"role": r.as_str()})),
    );
    result?;
    let m = get(&state.db, &email)?.ok_or_else(|| not_found("staff member"))?;
    Ok(Json(json!({"member": member_json(&state, &m)})))
}

/// `DELETE /op/v1/staff/{email}` (body `{reason?}`) → 204. Their sessions end at once. Not yourself; never the last Owner.
pub async fn remove(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(email): Path<String>, body: Bytes) -> Result<StatusCode, ApiError> {
    let op = require(&state, &method, &headers)?;
    let reason = serde_json::from_slice::<Value>(&body).ok().and_then(|v| v["reason"].as_str().map(str::to_string)).unwrap_or_default();
    let email = email.trim().to_ascii_lowercase();
    let before = get(&state.db, &email)?.filter(|m| m.status == "active");
    let result = (|| {
        let m = before.clone().ok_or_else(|| not_found("staff member"))?;
        if email == op.email {
            return Err(err(StatusCode::FORBIDDEN, "own_access", "another Owner must remove you"));
        }
        if m.role == Role::Owner && active_owners(&state.db)? <= 1 {
            return Err(err(StatusCode::CONFLICT, "last_owner", "the last Owner cannot be removed"));
        }
        state
            .db
            .c()
            .execute("UPDATE staff SET status = 'removed', removed_by = ?2, removed_at = ?3 WHERE email = ?1", params![email, op.email, db::now()])
            .map_err(db::internal)?;
        Ok(state.operator.sessions.remove_email(&email))
    })();
    let detail = result.as_ref().map(|n| format!("{n} sessions ended")).unwrap_or_default();
    op.change_detail(
        &state,
        "staff.remove",
        "staff",
        &email,
        result.as_ref().map_or_else(|e| e.code, |_| "ok"),
        &detail,
        &reason,
        before.as_ref().map(|m| json!({"role": m.role.as_str(), "status": "active"})),
        result.as_ref().ok().map(|_| json!({"status": "removed"})),
    );
    result?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roles_are_nested_and_owner_has_everything() {
        for p in Perm::ALL {
            assert!(Role::Owner.has(p), "{p:?}");
        }
        for p in SUPPORT.iter().chain(READ_ONLY) {
            if *p != Perm::AuditRead {
                assert!(Role::Operations.has(*p), "{p:?}");
            }
        }
        assert!(!Role::Support.has(Perm::AuditRead), "support reads only its own audit entries");
        assert!(!Role::ReadOnly.has(Perm::NotesWrite));
        for p in [Perm::OrgsDelete, Perm::OrgsTransfer, Perm::StaffManage, Perm::SettingsManage, Perm::EngineManage] {
            assert!(!Role::Operations.has(p), "{p:?} is the Owner's");
        }
        for r in Role::ALL {
            assert_eq!(Role::parse(r.as_str()), Some(r));
        }
        let names: std::collections::HashSet<&str> = Perm::ALL.iter().map(|p| p.as_str()).collect();
        assert_eq!(names.len(), Perm::ALL.len(), "permission ids are unique");
    }
}
