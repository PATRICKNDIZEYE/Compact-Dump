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
    // Mail an organization submits through the gateway: suppressed recipients are refused, an unproven
    // domain sends only inside the workspace, and every message counts against the sending limits.
    if parts.method == axum::http::Method::POST && matches!(parts.uri.path(), "/jmap" | "/jmap/") {
        if let Some(ws) = who.as_deref().map(|u| crate::workspaces::for_email(&state, u)).transpose()?.flatten() {
            let bytes = axum::body::to_bytes(body, crate::middleware::JMAP_LIMIT)
                .await
                .map_err(|_| ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "payload_too_large", "body too large"))?;
            let n = submissions_in(&bytes);
            if n > 0 {
                if ws.domain_pending() {
                    // The domain is claimed but not proven: mail may only stay inside the workspace.
                    let domains = crate::domains_setup::workspace_domains(&state, &ws.primary_domain);
                    if !only_internal(&bytes, &domains) {
                        return Err(crate::workspaces::domain_unproven("you can send mail outside your workspace"));
                    }
                }
                if crate::operator_api::suppressions::count(&state, &ws.id)? > 0 {
                    let (mut rcpts, unknown) = submission_recipients(&bytes);
                    if !unknown.is_empty() {
                        let auth = headers.get(header::AUTHORIZATION).cloned().ok_or_else(auth::session_expired)?;
                        let sw = crate::admin::stalwart(&state);
                        for (account, ids) in group_by_account(unknown) {
                            rcpts.extend(sw.email_recipients(auth.clone(), &account, &ids).await?);
                        }
                    }
                    let hit = crate::operator_api::suppressions::suppressed(&state, &ws.id, &rcpts)?;
                    if !hit.is_empty() {
                        let shown = hit.iter().take(10).cloned().collect::<Vec<_>>().join(", ");
                        return Err(ApiError::new(
                            StatusCode::UNPROCESSABLE_ENTITY,
                            "recipient_suppressed",
                            format!("not sent: mail to {shown} is blocked for your organization (an earlier message bounced or was reported as spam); remove the address and send again"),
                        ));
                    }
                }
                crate::operator_api::limits::allow_send(&state, &ws, n)?;
                crate::operator_api::count_sent(&state.db, &ws.id, n);
            }
            body = Body::from(bytes);
        }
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

/// Every recipient of the messages this JMAP request submits that the request itself shows (the envelope, or the
/// `Email/set` create it refers to), and the (account, email id) of submissions of existing emails.
pub fn submission_recipients(body: &[u8]) -> (Vec<String>, Vec<(String, String)>) {
    let (mut known, mut unknown) = (Vec::new(), Vec::new());
    let Ok(v) = serde_json::from_slice::<serde_json::Value>(body) else { return (known, unknown) };
    let Some(calls) = v["methodCalls"].as_array() else { return (known, unknown) };
    let mut created: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for c in calls.iter().filter(|c| c[0].as_str() == Some("Email/set")) {
        for (k, e) in c[1]["create"].as_object().into_iter().flatten() {
            let to = ["to", "cc", "bcc"].iter().flat_map(|f| e[*f].as_array().into_iter().flatten()).filter_map(|a| a["email"].as_str()).map(str::to_ascii_lowercase).collect();
            created.insert(k.clone(), to);
        }
    }
    for c in calls.iter().filter(|c| c[0].as_str() == Some("EmailSubmission/set")) {
        let account = c[1]["accountId"].as_str().unwrap_or("").to_string();
        for (_, sub) in c[1]["create"].as_object().into_iter().flatten() {
            if let Some(r) = sub["envelope"]["rcptTo"].as_array() {
                known.extend(r.iter().filter_map(|x| x["email"].as_str()).map(str::to_ascii_lowercase));
            } else if let Some(id) = sub["emailId"].as_str() {
                match id.strip_prefix('#') {
                    Some(k) => known.extend(created.get(k).cloned().unwrap_or_default()),
                    None => unknown.push((account.clone(), id.to_string())),
                }
            }
        }
    }
    (known, unknown)
}

fn group_by_account(list: Vec<(String, String)>) -> Vec<(String, Vec<String>)> {
    let mut out: Vec<(String, Vec<String>)> = Vec::new();
    for (a, id) in list {
        match out.iter_mut().find(|(x, _)| *x == a) {
            Some((_, ids)) => ids.push(id),
            None => out.push((a, vec![id])),
        }
    }
    out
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
    fn recipients_of_submissions() {
        let b = br##"{"methodCalls":[["Email/set",{"create":{"m":{"to":[{"email":"A@x.co"}],"bcc":[{"email":"b@y.co"}]}}},"0"],
            ["EmailSubmission/set",{"accountId":"acc","create":{"s":{"emailId":"#m"},"t":{"emailId":"e42"},"u":{"emailId":"e1","envelope":{"rcptTo":[{"email":"c@z.co"}]}}}},"1"]]}"##;
        let (known, unknown) = super::submission_recipients(b);
        assert_eq!(known, vec!["a@x.co", "b@y.co", "c@z.co"]);
        assert_eq!(unknown, vec![("acc".to_string(), "e42".to_string())]);
    }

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
