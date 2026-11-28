use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};

use crate::{
    error::ApiError,
    stalwart::{Account, Stalwart},
    AppState,
};

pub const ADMIN_HEADER: &str = "x-fllare-admin-token";

fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// Verify the admin token header against the configured token.
pub fn check_admin(expected: Option<&str>, headers: &HeaderMap) -> Result<(), ApiError> {
    let Some(expected) = expected else {
        return Err(ApiError::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "admin_disabled",
            "FLLARE_ADMIN_TOKEN is not configured",
        ));
    };
    let given = headers
        .get(ADMIN_HEADER)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| ApiError::unauthorized("missing x-fllare-admin-token"))?;
    if ct_eq(given.as_bytes(), expected.as_bytes()) {
        Ok(())
    } else {
        Err(ApiError::unauthorized("invalid admin token"))
    }
}

fn stalwart(state: &AppState) -> Stalwart<'_> {
    Stalwart { http: &state.http, config: &state.config }
}

pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Value>, ApiError> {
    check_admin(state.config.admin_token.as_deref(), &headers)?;
    let accounts = stalwart(&state).list_accounts().await?;
    Ok(Json(json!({ "accounts": accounts })))
}

#[derive(Deserialize)]
pub struct CreateAccount {
    pub email: String,
    pub password: String,
    pub name: Option<String>,
}

pub async fn create(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Result<Json<CreateAccount>, axum::extract::rejection::JsonRejection>,
) -> Result<(StatusCode, Json<Account>), ApiError> {
    check_admin(state.config.admin_token.as_deref(), &headers)?;
    let Json(req) = body.map_err(|e| ApiError::bad_request(e.body_text()))?;
    if req.password.is_empty() {
        return Err(ApiError::bad_request("password must not be empty"));
    }
    let acct = stalwart(&state)
        .create_account(req.email.trim(), &req.password, req.name.as_deref())
        .await?;
    tracing::info!(email = %acct.email, "account created");
    Ok((StatusCode::CREATED, Json(acct)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn h(v: Option<&str>) -> HeaderMap {
        let mut m = HeaderMap::new();
        if let Some(v) = v {
            m.insert(ADMIN_HEADER, HeaderValue::from_str(v).unwrap());
        }
        m
    }

    #[test]
    fn accepts_matching_token() {
        assert!(check_admin(Some("s3"), &h(Some("s3"))).is_ok());
    }

    #[test]
    fn rejects_missing_wrong_and_unconfigured() {
        assert_eq!(check_admin(Some("s3"), &h(None)).unwrap_err().status, StatusCode::UNAUTHORIZED);
        assert_eq!(check_admin(Some("s3"), &h(Some("s4"))).unwrap_err().status, StatusCode::UNAUTHORIZED);
        assert_eq!(check_admin(Some("s3"), &h(Some("s"))).unwrap_err().status, StatusCode::UNAUTHORIZED);
        assert_eq!(check_admin(None, &h(Some("x"))).unwrap_err().status, StatusCode::SERVICE_UNAVAILABLE);
    }
}
