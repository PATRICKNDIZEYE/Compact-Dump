use axum::{
    body::Body,
    extract::State,
    http::{header, HeaderMap, HeaderName, Request, Response, StatusCode},
};
use futures_util::TryStreamExt;

use crate::{error::ApiError, AppState};

/// Request headers forwarded to Stalwart (everything else is dropped).
fn forward_request() -> [HeaderName; 6] {
    [
        header::AUTHORIZATION,
        header::CONTENT_TYPE,
        header::ACCEPT,
        header::RANGE,
        header::IF_NONE_MATCH,
        HeaderName::from_static("last-event-id"),
    ]
}

/// Hop-by-hop headers never copied from the upstream response.
const HOP_BY_HOP: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
];

pub fn filter_request_headers(src: &HeaderMap) -> HeaderMap {
    let mut out = HeaderMap::new();
    for name in forward_request() {
        for v in src.get_all(&name) {
            out.append(name.clone(), v.clone());
        }
    }
    out
}

pub fn filter_response_headers(src: &HeaderMap) -> HeaderMap {
    let mut out = HeaderMap::new();
    for (name, value) in src {
        if !HOP_BY_HOP.contains(&name.as_str()) {
            out.append(name.clone(), value.clone());
        }
    }
    out
}

pub async fn handler(
    State(state): State<AppState>,
    req: Request<Body>,
) -> Result<Response<Body>, ApiError> {
    let (parts, body) = req.into_parts();
    let pq = parts.uri.path_and_query().map(|p| p.as_str()).unwrap_or("/");
    let url = format!("{}{}", state.config.stalwart_url, pq);

    let mut rb = state
        .http
        .request(parts.method.clone(), &url)
        .headers(filter_request_headers(&parts.headers));
    if !matches!(parts.method, axum::http::Method::GET | axum::http::Method::HEAD) {
        rb = rb.body(reqwest::Body::wrap_stream(body.into_data_stream()));
    }

    let upstream = rb.send().await.map_err(|e| {
        tracing::warn!(error = %e, %url, "proxy upstream request failed");
        ApiError::upstream(format!("cannot reach Stalwart: {e}"))
    })?;

    let status = StatusCode::from_u16(upstream.status().as_u16())
        .map_err(|_| ApiError::upstream("invalid upstream status"))?;
    let headers = filter_response_headers(upstream.headers());
    let stream = upstream.bytes_stream().map_err(std::io::Error::other);

    let mut resp = Response::new(Body::from_stream(stream));
    *resp.status_mut() = status;
    *resp.headers_mut() = headers;
    Ok(resp)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn request_filter_keeps_only_allowed() {
        let mut h = HeaderMap::new();
        h.insert(header::AUTHORIZATION, HeaderValue::from_static("Basic abc"));
        h.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/json"));
        h.insert(header::ACCEPT, HeaderValue::from_static("*/*"));
        h.insert(header::COOKIE, HeaderValue::from_static("secret=1"));
        h.insert("x-fllare-admin-token", HeaderValue::from_static("tok"));
        h.insert(header::HOST, HeaderValue::from_static("localhost"));
        let out = filter_request_headers(&h);
        assert_eq!(out.len(), 3);
        assert!(out.get(header::COOKIE).is_none());
        assert!(out.get("x-fllare-admin-token").is_none());
        assert_eq!(out.get(header::AUTHORIZATION).unwrap(), "Basic abc");
    }

    #[test]
    fn response_filter_drops_hop_by_hop() {
        let mut h = HeaderMap::new();
        h.insert(header::CONNECTION, HeaderValue::from_static("keep-alive"));
        h.insert(header::TRANSFER_ENCODING, HeaderValue::from_static("chunked"));
        h.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/event-stream"));
        let out = filter_response_headers(&h);
        assert_eq!(out.len(), 1);
        assert!(out.get(header::CONTENT_TYPE).is_some());
    }
}
