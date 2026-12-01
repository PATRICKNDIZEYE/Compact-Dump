use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

/// Structured API error, rendered as `{"error":{"code":..,"message":..}}`.
#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
}

impl ApiError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self { status, code, message: message.into() }
    }
    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::new(StatusCode::UNAUTHORIZED, "unauthorized", message)
    }
    pub fn bad_request(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, "bad_request", message)
    }
    pub fn upstream(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_GATEWAY, "upstream_error", message)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        // Mail-engine failures are logged in full but never shown as-is: customers must not see engine
        // names or internals (and we are detaching from the engine, so its wording is not our contract).
        let shown = if self.code == "upstream_error" {
            tracing::warn!(detail = %self.message, "mail engine error");
            "The mail server could not complete that. Please try again in a moment.".to_string()
        } else {
            self.message.clone()
        };
        let body = json!({"error": {"code": self.code, "message": shown}});
        let mut resp = (self.status, Json(body)).into_response();
        // Lets the 5xx recorder name the fault (see `ops::capture_5xx`).
        resp.extensions_mut().insert(crate::ops::ErrorInfo { code: self.code, message: self.message });
        resp
    }
}
