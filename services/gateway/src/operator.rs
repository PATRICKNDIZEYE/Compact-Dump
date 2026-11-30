//! The operator page: people listed in `FLLARE_OPERATORS` (the team running
//! this Fllare server) see every workspace, can suspend one, and hand out
//! signup invite codes. Every action is audited, in the workspace concerned.

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    admin::{self, signed_in},
    auth::csrf_rejected,
    db,
    error::ApiError,
    security, session, signup, workspaces,
    AppState,
};

struct Operator {
    email: String,
    ip: String,
}

fn require_operator(state: &AppState, method: &Method, headers: &HeaderMap) -> Result<Operator, ApiError> {
    let email = signed_in(state, headers)?;
    if !session::csrf_ok(method, headers) {
        return Err(csrf_rejected());
    }
    if !state.tenancy.settings.is_operator(&email) {
        return Err(ApiError::new(StatusCode::FORBIDDEN, "not_operator", "operators only"));
    }
    Ok(Operator { email, ip: security::peer(headers) })
}

/// `GET /api/v1/operator/workspaces`
pub async fn workspaces(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require_operator(&state, &method, &headers)?;
    let accounts = admin::stalwart(&state).list_managed().await?;
    let mut out = Vec::new();
    for ws in workspaces::all(&state.db)? {
        let domains = crate::domains_setup::workspace_domains(&state, &ws.primary_domain);
        let users = accounts
            .iter()
            .filter(|a| domains.iter().any(|d| d == admin::domain_of(&a.email)) && !admin::is_hidden(&state, a) && !a.email.starts_with("dmarc@"))
            .count();
        let ob = workspaces::onboarding_json(&state, &ws, workspaces::Role::Owner);
        let mut v = workspaces::workspace_json(&ws);
        v["users"] = json!(users);
        v["domain"] = ob["domain"].clone();
        v["companySize"] = ws.profile["size"].clone();
        out.push(v);
    }
    Ok(Json(json!({"workspaces": out, "signupMode": state.tenancy.settings.signup_mode.as_str()})))
}

async fn set_status(state: AppState, method: Method, headers: HeaderMap, id: String, suspend: bool) -> Result<Json<Value>, ApiError> {
    let op = require_operator(&state, &method, &headers)?;
    let action = if suspend { "workspace.suspend" } else { "workspace.unsuspend" };
    let result = (|| {
        let ws = workspaces::get(&state.db, &id)?.ok_or_else(|| ApiError::new(StatusCode::NOT_FOUND, "not_found", "no such workspace"))?;
        if suspend && ws.primary_domain == admin::domain_of(&op.email) {
            return Err(ApiError::new(StatusCode::BAD_REQUEST, "own_workspace", "you cannot suspend your own workspace"));
        }
        workspaces::set_status(&state.db, &ws.id, if suspend { "suspended" } else { "active" }, &op.email, db::now())?;
        let mut ended = 0;
        if suspend {
            let domains = crate::domains_setup::workspace_domains(&state, &ws.primary_domain);
            for s in state.sessions.list(|e| domains.iter().any(|d| d == admin::domain_of(e))) {
                if state.sessions.remove_handle(&s.handle, |_| true).is_some() {
                    ended += 1;
                }
            }
        }
        Ok((ws, ended))
    })();
    let (ws_id, target) = match &result {
        Ok((ws, _)) => (Some(ws.id.clone()), ws.primary_domain.clone()),
        Err(_) => (None, id.clone()),
    };
    security::record_in(&state, ws_id.as_deref(), &op.email, action, &target, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &op.ip);
    let (ws, ended) = result?;
    let ws = workspaces::get(&state.db, &ws.id)?.unwrap_or(ws);
    Ok(Json(json!({"workspace": workspaces::workspace_json(&ws), "sessionsEnded": ended})))
}

/// `POST /api/v1/operator/workspaces/{id}/suspend`: nobody in it can sign in until it is unsuspended; mail keeps arriving.
pub async fn suspend(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    set_status(state, method, headers, id, true).await
}

/// `POST /api/v1/operator/workspaces/{id}/unsuspend`
pub async fn unsuspend(State(state): State<AppState>, method: Method, headers: HeaderMap, Path(id): Path<String>) -> Result<Json<Value>, ApiError> {
    set_status(state, method, headers, id, false).await
}

/// `GET /api/v1/operator/invites`
pub async fn invites(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    require_operator(&state, &method, &headers)?;
    Ok(Json(json!({"invites": signup::list_invites(&state.db)?, "signupMode": state.tenancy.settings.signup_mode.as_str()})))
}

#[derive(Deserialize, Default)]
struct InviteBody {
    #[serde(default)]
    note: String,
    #[serde(default)]
    days: Option<i64>,
}

/// `POST /api/v1/operator/invites {note?, days?}` → `{code}` (shown once).
pub async fn create_invite(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<axum::response::Response, ApiError> {
    let op = require_operator(&state, &method, &headers)?;
    let b: InviteBody = if body.is_empty() { InviteBody::default() } else { serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {note, days}"))? };
    let code = signup::create_invite(&state.db, &b.note, b.days.unwrap_or(30), &op.email)?;
    security::record_in(&state, None, &op.email, "signup.invite_create", &format!("…{}", &code[code.len() - 4..]), "ok", &op.ip);
    Ok(admin::no_store(StatusCode::CREATED, json!({"code": code})))
}

/// `GET /api/v1/operator/me`
pub async fn me(State(state): State<AppState>, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let email = signed_in(&state, &headers)?;
    Ok(Json(json!({"isOperator": state.tenancy.settings.is_operator(&email)})))
}
