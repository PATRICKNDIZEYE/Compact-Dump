//! Per-user preferences (`/api/v1/prefs`), see CONTRACT.md.
//!
//! A small key/value store of JSON documents per signed-in user (VIPs, notes,
//! split rules, saved views, mail rules …) so they follow the user across
//! devices. Keys are `[a-z0-9._-]{1,64}`, values any JSON up to 64 KB, at
//! most `MAX_KEYS` keys per user.

use axum::{
    body::Bytes,
    extract::{Path, State},
    http::{HeaderMap, Method, StatusCode},
    Json,
};
use serde_json::{Map, Value};

use crate::{auth::require_session, db, error::ApiError, AppState};

pub const MAX_KEYS: i64 = 200;
/// Largest accepted value, in bytes of JSON.
pub const MAX_VALUE: usize = 64 * 1024;

pub fn valid_key(k: &str) -> bool {
    (1..=64).contains(&k.len())
        && k.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'_' | b'-'))
}

fn user(state: &AppState, method: &Method, headers: &HeaderMap) -> Result<String, ApiError> {
    Ok(require_session(state, method, headers)?.email.trim().to_ascii_lowercase())
}

fn bad_key() -> ApiError {
    ApiError::new(StatusCode::BAD_REQUEST, "invalid_key", "keys are 1-64 characters from a-z 0-9 . _ -")
}

/// `GET /api/v1/prefs` → `{key: value}`.
pub async fn list(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let user = user(&state, &method, &headers)?;
    let mut out = Map::new();
    for (k, v) in state.db.prefs(&user)? {
        // Stored values were validated as JSON on the way in.
        if let Ok(v) = serde_json::from_str::<Value>(&v) {
            out.insert(k, v);
        }
    }
    Ok(Json(Value::Object(out)))
}

/// `PUT /api/v1/prefs/{key}` with any JSON body up to 64 KB.
pub async fn put(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(key): Path<String>,
    body: Bytes,
) -> Result<StatusCode, ApiError> {
    let user = user(&state, &method, &headers)?;
    if !valid_key(&key) {
        return Err(bad_key());
    }
    if body.len() > MAX_VALUE {
        return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large", "values are limited to 64 KB"));
    }
    let v: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("body must be JSON"))?;
    if !state.db.put_pref(&user, &key, &v.to_string(), MAX_KEYS, db::now())? {
        return Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "too_many_keys", "at most 200 preferences per user"));
    }
    Ok(StatusCode::NO_CONTENT)
}

/// `DELETE /api/v1/prefs/{key}`. Idempotent.
pub async fn delete(
    State(state): State<AppState>,
    method: Method,
    headers: HeaderMap,
    Path(key): Path<String>,
) -> Result<StatusCode, ApiError> {
    let user = user(&state, &method, &headers)?;
    if !valid_key(&key) {
        return Err(bad_key());
    }
    state.db.delete_pref(&user, &key)?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_rules() {
        for ok in ["vips", "mail.rules", "a-b_c.9", &"k".repeat(64)] {
            assert!(valid_key(ok), "{ok}");
        }
        for bad in ["", "A", "a b", "a/b", "é", &"k".repeat(65), "../x"] {
            assert!(!valid_key(bad), "{bad}");
        }
    }
}
