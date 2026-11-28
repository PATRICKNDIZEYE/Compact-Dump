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
        }
    }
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
