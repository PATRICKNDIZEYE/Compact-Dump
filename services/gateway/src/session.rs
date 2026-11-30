//! Server-side sessions: the browser holds only an opaque cookie, never the
//! password.
//!
//! Sessions live in process memory. Each one expires after `idle` without use
//! or `absolute` after creation, whichever comes first. Expired sessions are
//! removed lazily on lookup and in bulk by [`SessionStore::purge_expired`],
//! which `main` runs on a timer. The clock is injectable, as in `ratelimit`.

use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use axum::http::{header, HeaderMap, HeaderValue, Method};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use rand::{rngs::OsRng, RngCore};
use secrecy::{ExposeSecret, SecretString};
use zeroize::Zeroizing;

use crate::ratelimit::Clock;

pub const COOKIE_NAME: &str = "fllare_session";
pub const CSRF_HEADER: &str = "x-fllare-request";
pub const DEFAULT_IDLE: Duration = Duration::from_secs(8 * 60 * 60);
pub const DEFAULT_ABSOLUTE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
/// Cookie lifetime in seconds; matches the absolute timeout.
pub const COOKIE_MAX_AGE: u64 = DEFAULT_ABSOLUTE.as_secs();
/// Session ids carry this many bytes of CSPRNG output (256 bits).
pub const ID_BYTES: usize = 32;

/// How Stalwart is reached for one signed-in user. Secrets are zeroized on
/// drop and never printed by `Debug`.
#[derive(Clone)]
enum Secret {
    /// The person's own mailbox password (password sign-in).
    Password(SecretString),
    /// Signed in through an outside identity provider: the gateway opens the
    /// mailbox with Stalwart's master-user login (`user%admin`), so the person
    /// never needs (or learns) a mailbox password.
    Federated { master_user: String, master_secret: SecretString, provider: String },
}

/// One signed-in user's credentials for Stalwart.
#[derive(Clone)]
pub struct Credentials {
    pub email: String,
    secret: Secret,
    /// Wall-clock seconds when the person last proved who they are (password
    /// or identity provider). Sensitive changes in an SSO session require this
    /// to be recent, because there is no password to re-enter.
    pub authenticated_at: i64,
}

impl Credentials {
    pub fn new(email: String, password: SecretString) -> Self {
        Self { email, secret: Secret::Password(password), authenticated_at: wall_now() }
    }

    /// Credentials for a person who signed in with an identity provider
    /// (`provider` is `google`, `microsoft` or `oidc`).
    pub fn federated(email: String, master_user: &str, master_secret: &str, provider: &str) -> Self {
        Self {
            email,
            secret: Secret::Federated {
                master_user: master_user.to_string(),
                master_secret: SecretString::from(master_secret.to_string()),
                provider: provider.to_string(),
            },
            authenticated_at: wall_now(),
        }
    }

    /// The identity provider this session came from (`None` for password sign-in).
    pub fn provider(&self) -> Option<&str> {
        match &self.secret {
            Secret::Password(_) => None,
            Secret::Federated { provider, .. } => Some(provider),
        }
    }

    pub fn is_federated(&self) -> bool {
        self.provider().is_some()
    }

    /// `Authorization: Basic …` for Stalwart, marked sensitive.
    pub fn basic_auth(&self) -> HeaderValue {
        let raw = Zeroizing::new(match &self.secret {
            Secret::Password(p) => format!("{}:{}", self.email, p.expose_secret()),
            Secret::Federated { master_user, master_secret, .. } => {
                format!("{}%{}:{}", self.email, master_user, master_secret.expose_secret())
            }
        });
        let encoded = Zeroizing::new(format!("Basic {}", STANDARD.encode(raw.as_bytes())));
        let mut v = HeaderValue::from_str(&encoded).unwrap_or_else(|_| HeaderValue::from_static("Basic"));
        v.set_sensitive(true);
        v
    }
}

impl std::fmt::Debug for Credentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Credentials")
            .field("email", &self.email)
            .field("password", &"[redacted]")
            .field("provider", &self.provider())
            .finish()
    }
}

struct Session {
    creds: Credentials,
    created_at: Instant,
    last_seen: Instant,
    /// Public handle for listing and revoking (never the cookie value).
    handle: String,
    ip: String,
    agent: String,
    /// Wall-clock seconds, for display.
    created_wall: i64,
    last_wall: i64,
}

/// Where a session was opened from (shown in the sessions list).
#[derive(Debug, Clone, Default)]
pub struct Origin {
    pub ip: String,
    pub agent: String,
}

/// A live session as the sessions list shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SessionInfo {
    pub handle: String,
    pub email: String,
    pub ip: String,
    pub agent: String,
    pub created_at: i64,
    pub last_seen: i64,
}

fn wall_now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

impl Session {
    fn expired(&self, now: Instant, idle: Duration, absolute: Duration) -> bool {
        now.duration_since(self.last_seen) >= idle || now.duration_since(self.created_at) >= absolute
    }
}

pub struct SessionStore {
    clock: Arc<dyn Clock>,
    idle: Duration,
    absolute: Duration,
    sessions: Mutex<HashMap<String, Session>>,
}

impl SessionStore {
    /// 8 hours idle, 7 days absolute.
    pub fn new(clock: Arc<dyn Clock>) -> Self {
        Self::with_policy(clock, DEFAULT_IDLE, DEFAULT_ABSOLUTE)
    }

    pub fn with_policy(clock: Arc<dyn Clock>, idle: Duration, absolute: Duration) -> Self {
        Self { clock, idle, absolute, sessions: Mutex::new(HashMap::new()) }
    }

    fn map(&self) -> std::sync::MutexGuard<'_, HashMap<String, Session>> {
        self.sessions.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Store the credentials and return the new session id.
    pub fn create(&self, creds: Credentials) -> String {
        self.create_from(creds, Origin::default())
    }

    /// Store the credentials with where the sign-in came from.
    pub fn create_from(&self, creds: Credentials, origin: Origin) -> String {
        let now = self.clock.now();
        let id = new_id();
        let wall = wall_now();
        let handle = new_id()[..22].to_string();
        let agent: String = origin.agent.chars().take(300).collect();
        self.map().insert(
            id.clone(),
            Session { creds, created_at: now, last_seen: now, handle, ip: origin.ip, agent, created_wall: wall, last_wall: wall },
        );
        id
    }

    /// The public handle of a live session id.
    pub fn handle_of(&self, id: &str) -> Option<String> {
        self.map().get(id).map(|s| s.handle.clone())
    }

    /// Live sessions whose (lower-cased) email passes `keep`, newest activity first.
    pub fn list(&self, keep: impl Fn(&str) -> bool) -> Vec<SessionInfo> {
        let now = self.clock.now();
        let (idle, absolute) = (self.idle, self.absolute);
        let mut out: Vec<SessionInfo> = self
            .map()
            .values()
            .filter(|s| !s.expired(now, idle, absolute))
            .filter_map(|s| {
                let email = s.creds.email.trim().to_ascii_lowercase();
                keep(&email).then(|| SessionInfo {
                    handle: s.handle.clone(),
                    email,
                    ip: s.ip.clone(),
                    agent: s.agent.clone(),
                    created_at: s.created_wall,
                    last_seen: s.last_wall,
                })
            })
            .collect();
        out.sort_by(|a, b| b.last_seen.cmp(&a.last_seen).then_with(|| a.handle.cmp(&b.handle)));
        out
    }

    /// Remove the session with `handle` if its email passes `allowed`.
    /// Returns the email it belonged to.
    pub fn remove_handle(&self, handle: &str, allowed: impl Fn(&str) -> bool) -> Option<String> {
        let mut map = self.map();
        let id = map
            .iter()
            .find(|(_, s)| s.handle == handle && allowed(&s.creds.email.trim().to_ascii_lowercase()))
            .map(|(id, _)| id.clone())?;
        map.remove(&id).map(|s| s.creds.email.trim().to_ascii_lowercase())
    }

    /// Drop every session of `email` except `keep` (the caller's own).
    pub fn remove_others(&self, email: &str, keep: &str) -> usize {
        let mut map = self.map();
        let before = map.len();
        map.retain(|id, s| id == keep || !s.creds.email.eq_ignore_ascii_case(email));
        before - map.len()
    }

    /// Drop every session of `email` that came from an identity provider
    /// (after an admin unlinks that person's outside identity).
    pub fn remove_federated(&self, email: &str) -> usize {
        let mut map = self.map();
        let before = map.len();
        map.retain(|_, s| !(s.creds.is_federated() && s.creds.email.eq_ignore_ascii_case(email)));
        before - map.len()
    }

    /// Swap the credentials of one session (after a password change).
    pub fn replace_credentials(&self, id: &str, creds: Credentials) {
        if let Some(s) = self.map().get_mut(id) {
            s.creds = creds;
        }
    }

    /// Credentials for a live session, extending its idle timer. An expired
    /// session is removed and yields `None`.
    pub fn get(&self, id: &str) -> Option<Credentials> {
        let now = self.clock.now();
        let mut map = self.map();
        let s = map.get_mut(id)?;
        if s.expired(now, self.idle, self.absolute) {
            map.remove(id);
            return None;
        }
        s.last_seen = now;
        s.last_wall = wall_now();
        Some(s.creds.clone())
    }

    pub fn remove(&self, id: &str) {
        self.map().remove(id);
    }

    /// Drop every session of `email` (case-insensitive), e.g. after an admin
    /// resets that user's password or deletes the account. Returns how many
    /// were removed.
    pub fn remove_by_email(&self, email: &str) -> usize {
        let mut map = self.map();
        let before = map.len();
        map.retain(|_, s| !s.creds.email.eq_ignore_ascii_case(email));
        before - map.len()
    }

    /// Drop every expired session. Returns how many were removed.
    pub fn purge_expired(&self) -> usize {
        let now = self.clock.now();
        let (idle, absolute) = (self.idle, self.absolute);
        let mut map = self.map();
        let before = map.len();
        map.retain(|_, s| !s.expired(now, idle, absolute));
        before - map.len()
    }

    /// Distinct lower-cased emails with a live session.
    pub fn active_emails(&self) -> Vec<String> {
        let now = self.clock.now();
        let (idle, absolute) = (self.idle, self.absolute);
        let mut out: Vec<String> = self
            .map()
            .values()
            .filter(|s| !s.expired(now, idle, absolute))
            .map(|s| s.creds.email.trim().to_ascii_lowercase())
            .collect();
        out.sort();
        out.dedup();
        out
    }

    /// Number of stored sessions (for tests and diagnostics).
    pub fn len(&self) -> usize {
        self.map().len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

/// How long the second sign-in step may take, and how many codes it may try.
pub const CHALLENGE_TTL: Duration = Duration::from_secs(5 * 60);
pub const CHALLENGE_ATTEMPTS: u32 = 5;

/// What the second step of a sign-in must do.
#[derive(Clone)]
pub enum ChallengeKind {
    /// Enter a code from the enrolled authenticator (or a recovery code).
    Verify,
    /// The organisation requires two-step sign-in and the user has none yet:
    /// scan this (sealed) secret and confirm a code.
    Setup { sealed: Vec<u8> },
}

/// A password that was accepted but still needs its second step.
#[derive(Clone)]
pub struct Challenge {
    pub creds: Credentials,
    pub kind: ChallengeKind,
    pub origin: Origin,
    created: Instant,
    pub attempts: u32,
}

/// Pending second steps, in memory (a restart asks people to sign in again).
pub struct ChallengeStore {
    clock: Arc<dyn Clock>,
    map: Mutex<HashMap<String, Challenge>>,
}

impl ChallengeStore {
    pub fn new(clock: Arc<dyn Clock>) -> Self {
        Self { clock, map: Mutex::new(HashMap::new()) }
    }

    fn m(&self) -> std::sync::MutexGuard<'_, HashMap<String, Challenge>> {
        self.map.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn create(&self, creds: Credentials, kind: ChallengeKind, origin: Origin) -> String {
        let now = self.clock.now();
        let id = new_id();
        let mut m = self.m();
        m.retain(|_, c| now.duration_since(c.created) < CHALLENGE_TTL);
        m.insert(id.clone(), Challenge { creds, kind, origin, created: now, attempts: 0 });
        id
    }

    /// A live challenge (expired ones are dropped).
    pub fn get(&self, id: &str) -> Option<Challenge> {
        let now = self.clock.now();
        let mut m = self.m();
        let c = m.get(id)?;
        if now.duration_since(c.created) >= CHALLENGE_TTL {
            m.remove(id);
            return None;
        }
        Some(c.clone())
    }

    /// Count a wrong code; the challenge dies after `CHALLENGE_ATTEMPTS`.
    /// Returns the attempts left.
    pub fn fail(&self, id: &str) -> u32 {
        let mut m = self.m();
        let Some(c) = m.get_mut(id) else { return 0 };
        c.attempts += 1;
        let left = CHALLENGE_ATTEMPTS.saturating_sub(c.attempts);
        if left == 0 {
            m.remove(id);
        }
        left
    }

    pub fn remove(&self, id: &str) {
        self.m().remove(id);
    }
}

/// 32 bytes from the OS CSPRNG, base64url without padding (43 characters).
pub fn new_id() -> String {
    let mut bytes = Zeroizing::new([0u8; ID_BYTES]);
    OsRng.fill_bytes(bytes.as_mut());
    URL_SAFE_NO_PAD.encode(bytes.as_ref())
}

fn format_cookie(value: &str, max_age: u64, secure: bool) -> String {
    let secure = if secure { "; Secure" } else { "" };
    format!("{COOKIE_NAME}={value}; HttpOnly; SameSite=Strict; Path=/; Max-Age={max_age}{secure}")
}

/// `Set-Cookie` value for a new session.
pub fn session_cookie(id: &str, secure: bool) -> String {
    format_cookie(id, COOKIE_MAX_AGE, secure)
}

/// `Set-Cookie` value that deletes the session cookie.
pub fn clear_cookie(secure: bool) -> String {
    format_cookie("", 0, secure)
}

/// The `fllare_session` cookie value, if the request carries one.
pub fn cookie_from_headers(headers: &HeaderMap) -> Option<&str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
        .find(|(name, _)| *name == COOKIE_NAME)
        .map(|(_, value)| value.trim())
}

/// Cookie-authenticated requests other than GET and HEAD must carry
/// `x-fllare-request: 1`.
pub fn csrf_ok(method: &Method, headers: &HeaderMap) -> bool {
    matches!(*method, Method::GET | Method::HEAD)
        || headers.get(CSRF_HEADER).is_some_and(|v| v.as_bytes() == b"1")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ratelimit::ManualClock;
    use std::collections::HashSet;

    fn creds() -> Credentials {
        Credentials::new("amara@fllare.test".into(), SecretString::from("pw".to_string()))
    }

    fn store() -> (Arc<ManualClock>, SessionStore) {
        let clock = Arc::new(ManualClock::new());
        (clock.clone(), SessionStore::new(clock))
    }

    #[test]
    fn idle_timeout_expires_unused_sessions() {
        let (clock, s) = store();
        let id = s.create(creds());
        clock.advance(DEFAULT_IDLE - Duration::from_secs(1));
        assert!(s.get(&id).is_some());
        // The lookup above extended the idle timer.
        clock.advance(DEFAULT_IDLE - Duration::from_secs(1));
        assert!(s.get(&id).is_some());
        clock.advance(DEFAULT_IDLE);
        assert!(s.get(&id).is_none());
        assert!(s.is_empty(), "expired session is removed on lookup");
    }

    #[test]
    fn absolute_timeout_applies_even_when_active() {
        let (clock, s) = store();
        let id = s.create(creds());
        let step = Duration::from_secs(60 * 60);
        let mut elapsed = Duration::ZERO;
        while elapsed + step < DEFAULT_ABSOLUTE {
            clock.advance(step);
            elapsed += step;
            assert!(s.get(&id).is_some(), "alive at {elapsed:?}");
        }
        clock.advance(DEFAULT_ABSOLUTE - elapsed);
        assert!(s.get(&id).is_none());
    }

    #[test]
    fn purge_removes_only_expired() {
        let (clock, s) = store();
        let old = s.create(creds());
        clock.advance(DEFAULT_IDLE / 2);
        let fresh = s.create(creds());
        clock.advance(DEFAULT_IDLE / 2);
        assert_eq!(s.purge_expired(), 1);
        assert!(s.get(&old).is_none());
        assert!(s.get(&fresh).is_some());
    }

    #[test]
    fn remove_invalidates() {
        let (_, s) = store();
        let id = s.create(creds());
        s.remove(&id);
        assert!(s.get(&id).is_none());
    }

    #[test]
    fn ids_are_256_bit_base64url_and_unique() {
        let mut seen = HashSet::new();
        for _ in 0..1000 {
            let id = new_id();
            assert_eq!(id.len(), 43);
            assert!(id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_'), "{id}");
            assert_eq!(URL_SAFE_NO_PAD.decode(&id).unwrap().len(), ID_BYTES);
            assert!(seen.insert(id));
        }
        // Rough entropy check: across many ids every base64url symbol shows up.
        let symbols: HashSet<u8> = seen.iter().flat_map(|s| s.bytes()).collect();
        assert_eq!(symbols.len(), 64);
    }

    #[test]
    fn cookie_formatting() {
        assert_eq!(
            session_cookie("abc", false),
            "fllare_session=abc; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800"
        );
        assert_eq!(
            session_cookie("abc", true),
            "fllare_session=abc; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800; Secure"
        );
        assert_eq!(clear_cookie(false), "fllare_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0");
        assert!(clear_cookie(true).ends_with("Max-Age=0; Secure"));
    }

    #[test]
    fn cookie_parsing() {
        let mut h = HeaderMap::new();
        assert_eq!(cookie_from_headers(&h), None);
        h.insert(header::COOKIE, HeaderValue::from_static("a=1; fllare_session=xyz; b=2"));
        assert_eq!(cookie_from_headers(&h), Some("xyz"));
        h.insert(header::COOKIE, HeaderValue::from_static("not_fllare_session=1"));
        assert_eq!(cookie_from_headers(&h), None);
    }

    #[test]
    fn csrf_rule() {
        let mut h = HeaderMap::new();
        assert!(csrf_ok(&Method::GET, &h));
        assert!(csrf_ok(&Method::HEAD, &h));
        assert!(!csrf_ok(&Method::POST, &h));
        h.insert(CSRF_HEADER, HeaderValue::from_static("0"));
        assert!(!csrf_ok(&Method::POST, &h));
        h.insert(CSRF_HEADER, HeaderValue::from_static("1"));
        assert!(csrf_ok(&Method::POST, &h));
    }

    #[test]
    fn debug_never_prints_password() {
        let c = Credentials::new("a@b".into(), SecretString::from("hunter2".to_string()));
        assert!(!format!("{c:?}").contains("hunter2"));
        assert_eq!(c.basic_auth(), "Basic YUBiOmh1bnRlcjI=");
        assert!(c.basic_auth().is_sensitive());
        assert!(!c.is_federated());
    }

    #[test]
    fn federated_sessions_use_the_master_login_and_never_print_it() {
        let c = Credentials::federated("a@b".into(), "admin", "s3cret", "google");
        assert_eq!(c.provider(), Some("google"));
        let expect = format!("Basic {}", STANDARD.encode("a@b%admin:s3cret"));
        assert_eq!(c.basic_auth(), expect.as_str());
        assert!(c.basic_auth().is_sensitive());
        assert!(!format!("{c:?}").contains("s3cret"));
        let (_, s) = store();
        let fed = s.create(c);
        let pw = s.create(creds());
        let other = s.create(Credentials::federated("amara@fllare.test".into(), "admin", "x", "oidc"));
        assert_eq!(s.remove_federated("AMARA@fllare.test"), 1);
        assert!(s.get(&other).is_none() && s.get(&pw).is_some() && s.get(&fed).is_some());
    }
}
