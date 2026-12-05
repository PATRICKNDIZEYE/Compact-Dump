use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct Config {
    pub stalwart_url: String,
    pub admin_user: String,
    pub admin_password: String,
    pub admin_token: Option<String>,
    pub web_dist: PathBuf,
    pub bind: String,
    /// Add `Secure` to the session cookie (`FLLARE_COOKIE_SECURE=1`).
    pub cookie_secure: bool,
    /// Lower-cased emails of workspace admins (`FLLARE_ORG_ADMINS`).
    pub org_admins: Vec<String>,
    /// Append-only audit trail (`FLLARE_AUDIT_LOG`, default `dev/audit.log`).
    pub audit_log: PathBuf,
    /// SQLite store for preferences, schedules and shared-inbox state
    /// (`FLLARE_DB`, default `dev/fllare.db`; `:memory:` for tests).
    pub db_path: PathBuf,
    /// Server secret for sealing two-step sign-in secrets
    /// (`FLLARE_SECRET_KEY`, at least 16 characters). Without it, turning on
    /// two-step sign-in is refused (503 `secret_key_missing`).
    pub secret_key: Option<String>,
    /// Addresses (IP or CIDR) Stalwart sees the gateway connect from
    /// (`FLLARE_GATEWAY_EGRESS`, comma-separated). When set, an account with
    /// two-step sign-in has its Stalwart password restricted to these
    /// addresses, so the password alone no longer opens IMAP, SMTP or JMAP
    /// directly; mail apps use app passwords instead.
    pub gateway_egress: Vec<String>,
    /// `FLLARE_ENV=production`: the gateway refuses to start with an unsafe
    /// configuration (see `production_problems`).
    pub production: bool,
    /// File the backup script writes after each run (`FLLARE_BACKUP_MARKER`);
    /// System health shows when the last backup happened.
    pub backup_marker: Option<PathBuf>,
}

impl Config {
    pub fn from_env() -> Self {
        let get = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
        let stalwart_url = get("STALWART_URL").unwrap_or_else(|| "http://127.0.0.1:8081".into());
        Self {
            stalwart_url: stalwart_url.trim_end_matches('/').to_string(),
            admin_user: get("STALWART_ADMIN_USER").unwrap_or_else(|| "admin".into()),
            admin_password: get("STALWART_ADMIN_PASSWORD").unwrap_or_default(),
            admin_token: get("FLLARE_ADMIN_TOKEN"),
            web_dist: get("FLLARE_WEB_DIST").map(PathBuf::from).unwrap_or_else(default_dist),
            bind: get("FLLARE_GATEWAY_BIND").unwrap_or_else(|| "127.0.0.1:4000".into()),
            cookie_secure: get("FLLARE_COOKIE_SECURE").is_some_and(|v| v == "1"),
            org_admins: get("FLLARE_ORG_ADMINS").map(|v| parse_admins(&v)).unwrap_or_default(),
            audit_log: get("FLLARE_AUDIT_LOG")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../dev/audit.log")),
            db_path: get("FLLARE_DB")
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../dev/fllare.db")),
            secret_key: get("FLLARE_SECRET_KEY"),
            gateway_egress: get("FLLARE_GATEWAY_EGRESS")
                .map(|v| v.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect())
                .unwrap_or_default(),
            production: get("FLLARE_ENV").is_some_and(|v| v.eq_ignore_ascii_case("production")),
            backup_marker: get("FLLARE_BACKUP_MARKER").map(PathBuf::from),
        }
    }
}

/// What is wrong with the environment for a production start. Pure so it can
/// be tested; `main` refuses to start when the list is not empty and
/// `FLLARE_ENV=production`.
pub fn production_problems(get: &dyn Fn(&str) -> Option<String>) -> Vec<String> {
    let set = |k: &str| get(k).is_some_and(|v| !v.trim().is_empty());
    let mut out = Vec::new();
    match get("FLLARE_SECRET_KEY") {
        None => out.push("FLLARE_SECRET_KEY is not set (it seals two-step sign-in secrets; use `openssl rand -hex 32`)".to_string()),
        Some(k) if k.trim().len() < 16 => out.push("FLLARE_SECRET_KEY is shorter than 16 characters".to_string()),
        Some(_) => {}
    }
    if !set("FLLARE_GATEWAY_EGRESS") {
        out.push("FLLARE_GATEWAY_EGRESS is not set (the gateway's address as Stalwart sees it; without it two-step sign-in does not protect IMAP and SMTP)".to_string());
    }
    if !set("STALWART_ADMIN_PASSWORD") {
        out.push("STALWART_ADMIN_PASSWORD is not set".to_string());
    }
    // Signup: `invite` unless set. Open or invite signup sends codes and invitations, so it needs the
    // system mailbox and the public address; with signup closed, the bootstrap admins are the only way in.
    let mode = get("FLLARE_SIGNUP_MODE").map(|m| m.trim().to_ascii_lowercase()).unwrap_or_else(|| "invite".into());
    if !["open", "invite", "closed"].contains(&mode.as_str()) {
        out.push("FLLARE_SIGNUP_MODE must be open, invite or closed".to_string());
    }
    if mode == "closed" {
        if !set("FLLARE_ORG_ADMINS") {
            out.push("FLLARE_ORG_ADMINS is not set and signup is closed (nobody could use the Admin console)".to_string());
        }
    } else {
        if !get("FLLARE_SYSTEM_FROM").is_some_and(|v| v.contains('@')) {
            out.push("FLLARE_SYSTEM_FROM is not set (the noreply@ mailbox signup codes and invitations are sent from)".to_string());
        }
        if !get("FLLARE_PUBLIC_URL").is_some_and(|v| v.trim().starts_with("https://")) {
            out.push("FLLARE_PUBLIC_URL must be the public https:// address (links in signup and invitation emails)".to_string());
        }
    }
    // The Operator API (platform administration) needs the admin app's origin when there are operators.
    if set("FLLARE_OPERATORS") && !get("FLLARE_OPERATOR_ORIGIN").is_some_and(|v| v.trim().starts_with("https://")) {
        out.push("FLLARE_OPERATOR_ORIGIN must be the admin application's https:// origin (CORS for the Operator API)".to_string());
    }
    if !set("FLLARE_DB") {
        out.push("FLLARE_DB is not set (the default path is inside the source tree; use /app/data/fllare.db on a volume)".to_string());
    }
    if !set("FLLARE_AUDIT_LOG") {
        out.push("FLLARE_AUDIT_LOG is not set".to_string());
    }
    if get("FLLARE_COOKIE_SECURE").as_deref() != Some("1") && get("FLLARE_ALLOW_INSECURE_COOKIES").as_deref() != Some("1") {
        out.push("FLLARE_COOKIE_SECURE=1 is required (the gateway runs behind TLS in production)".to_string());
    }
    // The support assistant: a Claude API key from the key file (mode 600) or a secret manager, unless switched off.
    let assistant_off = matches!(get("FLLARE_ASSISTANT_ENABLED").map(|v| v.trim().to_ascii_lowercase()).as_deref(), Some("0" | "false" | "off" | "no"));
    if !assistant_off && crate::support::load_key(get).0.is_none() {
        out.push("the support assistant has no Claude API key: put it in FLLARE_ANTHROPIC_KEY_FILE (mode 600) or FLLARE_ANTHROPIC_API_KEY from a secret manager, or set FLLARE_ASSISTANT_ENABLED=false".to_string());
    }
    if get("FLLARE_ASSISTANT_PROVIDER").is_some_and(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "mock" | "test")) {
        out.push("FLLARE_ASSISTANT_PROVIDER=mock is for tests only".to_string());
    }
    // Single sign-on: identity providers must send people back to an https address.
    let sso = ["FLLARE_OIDC_GOOGLE_CLIENT_ID", "FLLARE_OIDC_MICROSOFT_CLIENT_ID"].iter().any(|k| set(k));
    if sso && !get("FLLARE_OIDC_REDIRECT_BASE").is_some_and(|v| v.trim().starts_with("https://")) {
        out.push("FLLARE_OIDC_REDIRECT_BASE must be the public https:// address when Google or Microsoft sign-in is configured".to_string());
    }
    out
}

/// Split a comma-separated admin list, trimming and lower-casing entries.
pub fn parse_admins(raw: &str) -> Vec<String> {
    raw.split(',').map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty()).collect()
}

/// Optional base path where the web app is mounted (`FLLARE_APP_PATH`, e.g. `/app`
/// when the marketing site owns `/` on the same host). Empty string means root `/`.
pub fn normalize_app_path(raw: &str) -> String {
    let t = raw.trim().trim_end_matches('/');
    if t.is_empty() || t == "/" {
        String::new()
    } else if t.starts_with('/') {
        t.to_string()
    } else {
        format!("/{t}")
    }
}

pub fn app_path_from_env() -> String {
    std::env::var("FLLARE_APP_PATH").ok().map(|v| normalize_app_path(&v)).unwrap_or_default()
}

fn default_dist() -> PathBuf {
    let candidates = [
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../apps/web/dist"),
        PathBuf::from("apps/web/dist"),
        PathBuf::from("../../apps/web/dist"),
    ];
    candidates
        .iter()
        .find(|p| p.is_dir())
        .cloned()
        .unwrap_or_else(|| candidates[0].clone())
}

/// Load `.env` files without overriding variables already set (first wins).
pub fn load_dotenv() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    for p in [
        PathBuf::from(".env"),
        PathBuf::from("dev/.env"),
        root.join(".env"),
        root.join("dev/.env"),
    ] {
        if p.is_file() {
            let _ = dotenvy::from_path(&p);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn good() -> HashMap<&'static str, &'static str> {
        HashMap::from([
            ("FLLARE_SECRET_KEY", "0123456789abcdef0123"),
            ("FLLARE_GATEWAY_EGRESS", "172.18.0.0/16"),
            ("STALWART_ADMIN_PASSWORD", "x"),
            ("FLLARE_ORG_ADMINS", "a@b.c"),
            ("FLLARE_DB", "/app/data/fllare.db"),
            ("FLLARE_AUDIT_LOG", "/app/data/audit.log"),
            ("FLLARE_COOKIE_SECURE", "1"),
            ("FLLARE_SYSTEM_FROM", "noreply@runcompact.com"),
            ("FLLARE_PUBLIC_URL", "https://mail.runcompact.com"),
            ("FLLARE_ANTHROPIC_KEY_FILE", "/nonexistent/anthropic.key"),
            ("FLLARE_ANTHROPIC_API_KEY", "from-a-secret-manager"),
        ])
    }

    #[test]
    fn the_assistant_needs_a_key_unless_switched_off() {
        let mut m = good();
        m.remove("FLLARE_ANTHROPIC_API_KEY");
        let p = problems(&m);
        assert_eq!(p.len(), 1, "{p:?}");
        assert!(p[0].contains("FLLARE_ANTHROPIC_KEY_FILE"));
        m.insert("FLLARE_ASSISTANT_ENABLED", "false");
        assert!(problems(&m).is_empty());
        m.insert("FLLARE_ASSISTANT_PROVIDER", "mock");
        assert_eq!(problems(&m).len(), 1);
    }
    fn problems(m: &HashMap<&'static str, &'static str>) -> Vec<String> {
        production_problems(&|k| m.get(k).map(|v| v.to_string()))
    }

    #[test]
    fn a_complete_environment_has_no_problems() {
        assert!(problems(&good()).is_empty());
    }

    #[test]
    fn each_required_setting_is_reported_by_name() {
        for key in ["FLLARE_SECRET_KEY", "FLLARE_GATEWAY_EGRESS", "STALWART_ADMIN_PASSWORD", "FLLARE_DB", "FLLARE_AUDIT_LOG", "FLLARE_COOKIE_SECURE", "FLLARE_SYSTEM_FROM", "FLLARE_PUBLIC_URL"] {
            let mut m = good();
            m.remove(key);
            let p = problems(&m);
            assert_eq!(p.len(), 1, "{key}: {p:?}");
            assert!(p[0].contains(key), "{key}: {p:?}");
        }
    }

    #[test]
    fn closed_signup_needs_bootstrap_admins_instead_of_system_mail() {
        let mut m = good();
        m.insert("FLLARE_SIGNUP_MODE", "closed");
        m.remove("FLLARE_SYSTEM_FROM");
        m.remove("FLLARE_PUBLIC_URL");
        assert!(problems(&m).is_empty());
        m.remove("FLLARE_ORG_ADMINS");
        let p = problems(&m);
        assert_eq!(p.len(), 1);
        assert!(p[0].contains("FLLARE_ORG_ADMINS"));
        m.insert("FLLARE_SIGNUP_MODE", "sometimes");
        // An unknown mode, and (not being closed) the missing system mail and public address.
        assert_eq!(problems(&m).len(), 3);
    }

    #[test]
    fn short_keys_and_blank_values_do_not_count() {
        let mut m = good();
        m.insert("FLLARE_SECRET_KEY", "short");
        m.insert("FLLARE_GATEWAY_EGRESS", "  ");
        assert_eq!(problems(&m).len(), 2);
    }

    #[test]
    fn sso_needs_an_https_redirect_base() {
        let mut m = good();
        m.insert("FLLARE_OIDC_GOOGLE_CLIENT_ID", "x");
        assert_eq!(problems(&m).len(), 1);
        m.insert("FLLARE_OIDC_REDIRECT_BASE", "http://mail.runcompact.com");
        assert_eq!(problems(&m).len(), 1);
        m.insert("FLLARE_OIDC_REDIRECT_BASE", "https://mail.runcompact.com");
        assert!(problems(&m).is_empty());
    }

    #[test]
    fn app_path_normalizes_root_and_subpaths() {
        assert_eq!(normalize_app_path(""), "");
        assert_eq!(normalize_app_path("/"), "");
        assert_eq!(normalize_app_path("  /  "), "");
        assert_eq!(normalize_app_path("/app"), "/app");
        assert_eq!(normalize_app_path("/app/"), "/app");
        assert_eq!(normalize_app_path("app"), "/app");
    }

    #[test]
    fn insecure_cookies_need_an_explicit_opt_out() {
        let mut m = good();
        m.insert("FLLARE_COOKIE_SECURE", "0");
        assert_eq!(problems(&m).len(), 1);
        m.insert("FLLARE_ALLOW_INSECURE_COOKIES", "1");
        assert!(problems(&m).is_empty());
    }
}
