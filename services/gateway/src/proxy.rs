use std::{
    net::{IpAddr, Ipv4Addr, SocketAddr},
    time::Instant,
};

use axum::{
    body::Body,
    extract::{ConnectInfo, State},
    http::{header, HeaderMap, HeaderName, HeaderValue, Request, Response, StatusCode},
    response::IntoResponse,
};
use futures_util::TryStreamExt;

use crate::{auth, error::ApiError, middleware::UpstreamTime, ratelimit::retry_after_secs, session, AppState};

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

/// The connecting socket's IP. `X-Forwarded-For` is deliberately ignored.
/// Without connect info (a misconfigured server) every client shares one
/// bucket, which fails closed rather than disabling the limiter.
pub fn client_ip(req: &Request<Body>) -> IpAddr {
    req.extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|c| c.0.ip())
        .unwrap_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED))
}

/// The lower-cased user of a `Basic` header and whether the secret is an
/// app password (Stalwart issues them with an `app_` prefix).
pub fn basic_user(headers: &HeaderMap) -> Option<(String, bool)> {
    use base64::Engine;
    let v = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let b64 = v.strip_prefix("Basic ").or_else(|| v.strip_prefix("basic "))?;
    let raw = zeroize::Zeroizing::new(base64::engine::general_purpose::STANDARD.decode(b64.trim()).ok()?);
    let text = std::str::from_utf8(&raw).ok()?;
    let (user, pw) = text.split_once(':')?;
    // A master login (`user%admin`) is the gateway's own worker, not a person.
    if user.contains('%') {
        return None;
    }
    Some((user.trim().to_ascii_lowercase(), pw.starts_with("app_")))
}

pub fn locked_out(retry_after: std::time::Duration) -> Response<Body> {
    let secs = retry_after_secs(retry_after);
    let mut resp = ApiError::new(
        StatusCode::TOO_MANY_REQUESTS,
        "too_many_attempts",
        format!("too many failed sign-in attempts; try again in {secs} seconds"),
    )
    .into_response();
    resp.headers_mut().insert(header::RETRY_AFTER, HeaderValue::from(secs));
    resp
}

pub async fn handler(
    State(state): State<AppState>,
    req: Request<Body>,
) -> Result<Response<Body>, ApiError> {
    let ip = client_ip(&req);
    if let Err(retry_after) = state.limiter.check(ip) {
        return Ok(locked_out(retry_after));
    }
    let (parts, mut body) = req.into_parts();
    // Only requests that present credentials themselves count as sign-in
    // attempts; credentials injected from a session do not.
    let has_auth = parts.headers.contains_key(header::AUTHORIZATION);
    let mut headers = filter_request_headers(&parts.headers);
    let mut who: Option<String> = None;
    if has_auth {
        if let Some((user, is_app_password)) = basic_user(&parts.headers) {
            who = Some(user.clone());
            // Two-step sign-in cannot be skipped by sending the password
            // straight through the proxy; app passwords are the way for apps.
            if state.db.suspended(&user)? {
                return Err(ApiError::new(StatusCode::FORBIDDEN, "account_suspended", "this account is suspended"));
            }
            if auth::workspace_blocked(&state, &user)? {
                return Err(crate::admin::workspace_suspended());
            }
            // "SSO only": the mailbox password is not a way in; mail apps use app passwords.
            if !is_app_password && crate::sso::password_rule(&state, &user)? == crate::sso::PasswordRule::Blocked {
                return Err(crate::sso::sso_required());
            }
            if !is_app_password && crate::security::two_factor_on(&state, &user)? {
                return Err(ApiError::new(
                    StatusCode::UNAUTHORIZED,
                    "two_factor_required",
                    "this account uses two-step sign-in; sign in on the web or use an app password",
                ));
            }
        }
    }
    if !has_auth {
        if let Some(id) = session::cookie_from_headers(&parts.headers) {
            if !session::csrf_ok(&parts.method, &parts.headers) {
                return Err(auth::csrf_rejected());
            }
            let creds = state.sessions.get(id).ok_or_else(auth::session_expired)?;
            auth::federated_alive(&state, id, &creds)?;
            headers.insert(header::AUTHORIZATION, creds.basic_auth());
            who = Some(creds.email.trim().to_ascii_lowercase());
        }
    }
    // A workspace whose domain is not proven yet may send only a few messages a day.
    let mut sent: Option<(String, i64)> = None;
    if parts.method == axum::http::Method::POST && matches!(parts.uri.path(), "/jmap" | "/jmap/") {
        if let Some(ws) = who.as_deref().map(|u| crate::workspaces::for_email(&state, u)).transpose()?.flatten() {
            // Mail volume for the Operator API (submissions through the gateway).
            let bytes = axum::body::to_bytes(body, crate::middleware::JMAP_LIMIT)
                .await
                .map_err(|_| ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large", "body too large"))?;
            sent = Some((ws.id.clone(), submissions_in(&bytes)));
            body = Body::from(bytes);
            if ws.domain_pending() {
                // The domain is claimed but not proven: mail may only stay inside the workspace.
                let bytes = axum::body::to_bytes(body, crate::middleware::JMAP_LIMIT)
                    .await
                    .map_err(|_| ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large", "body too large"))?;
                if submissions_in(&bytes) > 0 {
                    let domains = crate::domains_setup::workspace_domains(&state, &ws.primary_domain);
                    if !only_internal(&bytes, &domains) {
                        return Err(crate::workspaces::domain_unproven("you can send mail outside your workspace"));
                    }
                }
                body = Body::from(bytes);
            } else if !crate::workspaces::primary_verified(&state, &ws) {
                let bytes = axum::body::to_bytes(body, crate::middleware::JMAP_LIMIT)
                    .await
                    .map_err(|_| ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large", "body too large"))?;
                let n = submissions_in(&bytes);
                if n > 0 && !crate::workspaces::allow_unverified_send(&state, &ws.id, n)? {
                    return Err(ApiError::new(
                        StatusCode::TOO_MANY_REQUESTS,
                        "sending_limit",
                        "your workspace can send more mail once its domain is connected; finish the domain step in Admin",
                    ));
                }
                body = Body::from(bytes);
            }
        }
    }
    if let Some((ws, n)) = &sent {
        crate::operator_api::count_sent(&state.db, ws, *n);
    }
    let pq = parts.uri.path_and_query().map(|p| p.as_str()).unwrap_or("/");
    let url = format!("{}{}", state.config.stalwart_url, pq);

    let mut rb = state.http.request(parts.method.clone(), &url).headers(headers);
    if !matches!(parts.method, axum::http::Method::GET | axum::http::Method::HEAD) {
        rb = rb.body(reqwest::Body::wrap_stream(body.into_data_stream()));
    }

    let started = Instant::now();
    let upstream = rb.send().await.map_err(|e| {
        // Log the path only: query strings are not logged anywhere.
        tracing::warn!(error = %e.without_url(), path = parts.uri.path(), "proxy upstream request failed");
        ApiError::upstream("cannot reach Stalwart")
    })?;
    let upstream_time = started.elapsed();

    let status = StatusCode::from_u16(upstream.status().as_u16())
        .map_err(|_| ApiError::upstream("invalid upstream status"))?;
    if has_auth {
        if status == StatusCode::UNAUTHORIZED {
            if state.limiter.record_failure(ip).is_some() {
                tracing::warn!(%ip, "too many failed sign-in attempts; locking out");
            }
        } else if status.is_success() {
            state.limiter.record_success(ip);
        }
    }
    let headers = filter_response_headers(upstream.headers());
    let stream = upstream.bytes_stream().map_err(std::io::Error::other);

    let mut resp = Response::new(Body::from_stream(stream));
    *resp.status_mut() = status;
    *resp.headers_mut() = headers;
    resp.extensions_mut().insert(UpstreamTime(upstream_time));
    Ok(resp)
}

/// How many messages a JMAP request submits (`EmailSubmission/set` creates).
pub fn submissions_in(body: &[u8]) -> i64 {
    let Ok(v) = serde_json::from_slice::<serde_json::Value>(body) else { return 0 };
    v["methodCalls"]
        .as_array()
        .map(|calls| {
            calls
                .iter()
                .filter(|c| c[0].as_str() == Some("EmailSubmission/set"))
                .map(|c| c[1]["create"].as_object().map_or(0, |m| m.len() as i64))
                .sum()
        })
        .unwrap_or(0)
}

/// Does every message this JMAP request submits go only to addresses on
/// `domains`? Recipients are read from the envelope, or from the `Email/set`
/// create the submission refers to in the same request; anything the gateway
/// cannot see (an existing draft, no recipients) counts as outside.
pub fn only_internal(body: &[u8], domains: &[String]) -> bool {
    let Ok(v) = serde_json::from_slice::<serde_json::Value>(body) else { return false };
    let Some(calls) = v["methodCalls"].as_array() else { return false };
    let mut created: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for c in calls.iter().filter(|c| c[0].as_str() == Some("Email/set")) {
        for (k, e) in c[1]["create"].as_object().into_iter().flatten() {
            let mut to = Vec::new();
            for f in ["to", "cc", "bcc"] {
                for a in e[f].as_array().into_iter().flatten() {
                    to.push(a["email"].as_str().unwrap_or("").to_ascii_lowercase());
                }
            }
            created.insert(k.clone(), to);
        }
    }
    let inside = |a: &str| a.rsplit_once('@').is_some_and(|(_, d)| domains.iter().any(|x| x == d));
    for c in calls.iter().filter(|c| c[0].as_str() == Some("EmailSubmission/set")) {
        for (_, sub) in c[1]["create"].as_object().into_iter().flatten() {
            let rcpts: Vec<String> = match sub["envelope"]["rcptTo"].as_array() {
                Some(r) => r.iter().map(|x| x["email"].as_str().unwrap_or("").to_ascii_lowercase()).collect(),
                None => match sub["emailId"].as_str().and_then(|id| id.strip_prefix('#')) {
                    Some(k) => created.get(k).cloned().unwrap_or_default(),
                    None => return false,
                },
            };
            if rcpts.is_empty() || !rcpts.iter().all(|r| inside(r)) {
                return false;
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    #[test]
    fn counts_submissions() {
        let b = br#"{"methodCalls":[["Email/set",{"create":{"a":{}}},"0"],["EmailSubmission/set",{"create":{"s":{},"t":{}}},"1"]]}"#;
        assert_eq!(super::submissions_in(b), 2);
        assert_eq!(super::submissions_in(b"not json"), 0);
    }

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
    fn basic_user_parsing() {
        use base64::Engine;
        let mut h = HeaderMap::new();
        let enc = |s: &str| format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(s));
        h.insert(header::AUTHORIZATION, HeaderValue::from_str(&enc("Kwame@X.test:pw")).unwrap());
        assert_eq!(basic_user(&h), Some(("kwame@x.test".into(), false)));
        h.insert(header::AUTHORIZATION, HeaderValue::from_str(&enc("k@x:app_abc")).unwrap());
        assert_eq!(basic_user(&h), Some(("k@x".into(), true)));
        h.insert(header::AUTHORIZATION, HeaderValue::from_str(&enc("k@x%admin:pw")).unwrap());
        assert_eq!(basic_user(&h), None);
        h.insert(header::AUTHORIZATION, HeaderValue::from_static("Bearer x"));
        assert_eq!(basic_user(&h), None);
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
