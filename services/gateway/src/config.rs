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
        }
    }
}

/// Split a comma-separated admin list, trimming and lower-casing entries.
pub fn parse_admins(raw: &str) -> Vec<String> {
    raw.split(',').map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty()).collect()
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
