//! Cross-cutting HTTP layers: security headers, body limits and the access log.

use std::time::{Duration, Instant};

use axum::{
    body::Body,
    extract::Request,
    http::{header, HeaderName, HeaderValue, Response},
    middleware::Next,
};

pub const CSP: &str = "default-src 'self'; img-src 'self' data: blob: https:; \
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; \
frame-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
pub const PERMISSIONS_POLICY: &str = "camera=(), microphone=(), geolocation=()";

/// 50 MB for `/jmap/upload/*`.
pub const UPLOAD_LIMIT: usize = 50 * 1024 * 1024;
/// 1 MB for all other `/jmap` requests.
pub const JMAP_LIMIT: usize = 1024 * 1024;
/// 16 KB for `/api`.
pub const API_LIMIT: usize = 16 * 1024;

/// Proxied JMAP traffic: Stalwart's own responses, which get no CSP.
pub fn is_proxied(path: &str) -> bool {
    path == "/jmap" || path.starts_with("/jmap/") || path == "/.well-known/jmap"
}

/// Add security headers to every response. Upstream values are kept where
/// present, except `nosniff`, which is always enforced.
pub async fn security_headers(req: Request, next: Next) -> Response<Body> {
    let proxied = is_proxied(req.uri().path());
    let mut resp = next.run(req).await;
    let h = resp.headers_mut();
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    let mut set = |name: HeaderName, value: &'static str| {
        h.entry(name).or_insert(HeaderValue::from_static(value));
    };
    set(header::REFERRER_POLICY, "no-referrer");
    set(header::X_FRAME_OPTIONS, "DENY");
    set(HeaderName::from_static("permissions-policy"), PERMISSIONS_POLICY);
    if !proxied {
        set(header::CONTENT_SECURITY_POLICY, CSP);
    }
    resp
}

/// `Strict-Transport-Security`, only when the operator says the gateway sits
/// behind TLS (`FLLARE_COOKIE_SECURE=1`). Over plain HTTP browsers ignore it,
/// and in local development the header would only confuse.
pub async fn hsts(axum::extract::State(behind_tls): axum::extract::State<bool>, req: Request, next: Next) -> Response<Body> {
    let mut resp = next.run(req).await;
    if behind_tls {
        resp.headers_mut().insert(header::STRICT_TRANSPORT_SECURITY, HeaderValue::from_static("max-age=31536000"));
    }
    resp
}

/// Time spent waiting for Stalwart's response headers, set by the proxy.
#[derive(Clone, Copy, Debug)]
pub struct UpstreamTime(pub Duration);

/// One log line per request. Logs the path only (no query string, no headers),
/// so credentials never reach the log.
pub async fn access_log(req: Request, next: Next) -> Response<Body> {
    let start = Instant::now();
    let method = req.method().clone();
    let path = req.uri().path().to_owned();
    let resp = next.run(req).await;
    let ms = start.elapsed().as_secs_f64() * 1000.0;
    let upstream_ms = resp.extensions().get::<UpstreamTime>().map(|u| u.0.as_secs_f64() * 1000.0);
    match upstream_ms {
        Some(u) => tracing::info!(target: "access", %method, %path, status = resp.status().as_u16(),
            duration_ms = format_args!("{ms:.1}"), upstream_ms = format_args!("{u:.1}"), "request"),
        None => tracing::info!(target: "access", %method, %path, status = resp.status().as_u16(),
            duration_ms = format_args!("{ms:.1}"), "request"),
    }
    resp
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proxied_paths() {
        assert!(is_proxied("/jmap"));
        assert!(is_proxied("/jmap/"));
        assert!(is_proxied("/jmap/upload/a/"));
        assert!(is_proxied("/.well-known/jmap"));
        assert!(!is_proxied("/jmapx"));
        assert!(!is_proxied("/"));
        assert!(!is_proxied("/api/v1/accounts"));
    }

    #[test]
    fn csp_has_required_directives() {
        for d in ["default-src 'self'", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'",
            "connect-src 'self'", "font-src 'self' https://fonts.gstatic.com"] {
            assert!(CSP.contains(d), "missing {d}");
        }
    }
}
