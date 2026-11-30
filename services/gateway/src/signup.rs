//! Self-serve signup, team invitations and joining.
//!
//! Signup is a resumable draft (`signup_drafts`) the browser holds a random
//! token for (sent as `x-fllare-signup`; only its SHA-256 is stored):
//! 1. about you (name, work email, role, phone) — the email's domain becomes
//!    the workspace's domain; free-mail and claimed domains are refused;
//! 2. about your company (the workspace profile);
//! 3. a 6-digit code mailed to that address (their mail is still hosted
//!    elsewhere, so the code proves they own it);
//! 4. password, optional two-step sign-in, acceptance of the terms;
//! 5. create: the workspace, its (pending) domain in Stalwart, and the
//!    owner's mailbox at the same address, then a session.
//!
//! Codes and invitation links come from the `FLLARE_SYSTEM_FROM` mailbox
//! through Stalwart. In development (never with `FLLARE_ENV=production`)
//! they are also written to the gateway log, and mail to reserved test
//! domains is not attempted at all.

use axum::{
    body::Bytes,
    http::{HeaderMap, Method, StatusCode},
    extract::State,
    response::{IntoResponse, Response},
    Json,
};
use rand::Rng;
use rusqlite::{params, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use subtle::ConstantTimeEq;
use zeroize::Zeroizing;

use crate::{
    admin::{self, require_admin},
    crypto, db,
    domains_setup,
    error::ApiError,
    security,
    session::Credentials,
    workspaces::{self, sha256_hex, SignupMode},
    AppState,
};

pub const TOKEN_HEADER: &str = "x-fllare-signup";
/// The version of the draft Terms of Service and Privacy Policy people accept.
pub const TERMS_VERSION: &str = "2026-12-01-draft";
const CODE_TTL: i64 = 600;
const CODE_ATTEMPTS: i64 = 5;
const RESEND_AFTER: i64 = 30;
const MAX_SENDS: i64 = 5;
const DRAFT_TTL: i64 = 86_400;
const INVITE_TTL: i64 = 7 * 86_400;
const HOUR: i64 = 3600;

/// Consumer mailbox providers. A workspace needs a domain its owner controls.
pub const FREE_MAIL: &[&str] = &[
    "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "hotmail.fr", "live.com", "live.co.uk",
    "msn.com", "yahoo.com", "yahoo.co.uk", "yahoo.fr", "yahoo.co.in", "ymail.com", "rocketmail.com", "aol.com",
    "icloud.com", "me.com", "mac.com", "proton.me", "protonmail.com", "pm.me", "gmx.com", "gmx.net", "gmx.de",
    "web.de", "mail.com", "zoho.com", "zohomail.com", "yandex.com", "yandex.ru", "mail.ru", "qq.com", "163.com",
    "126.com", "tutanota.com", "tuta.io", "fastmail.com", "hey.com", "inbox.com", "rediffmail.com", "libero.it",
    "orange.fr", "t-online.de", "naver.com", "seznam.cz", "wp.pl", "outlook.fr", "hotmail.it",
];

/// Names that are never public domains.
const RESERVED_TLDS: &[&str] = &["test", "example", "invalid", "localhost", "local", "internal", "lan", "home"];

pub fn is_free_mail(domain: &str) -> bool {
    FREE_MAIL.contains(&domain)
}

pub fn reserved_domain(domain: &str) -> bool {
    domain.rsplit('.').next().is_some_and(|t| RESERVED_TLDS.contains(&t))
}

fn err(status: StatusCode, code: &'static str, msg: impl Into<String>) -> ApiError {
    ApiError::new(status, code, msg)
}

fn unprocessable(code: &'static str, msg: impl Into<String>) -> ApiError {
    err(StatusCode::UNPROCESSABLE_ENTITY, code, msg)
}

fn rate_limited() -> ApiError {
    err(StatusCode::TOO_MANY_REQUESTS, "rate_limited", "too many attempts; wait a while and try again")
}

/// The signup routes take no cookie, but writes still need the CSRF header so other sites cannot post forms here.
fn csrf(method: &Method, headers: &HeaderMap) -> Result<(), ApiError> {
    if matches!(*method, Method::GET | Method::HEAD) || headers.get("x-fllare-request").and_then(|v| v.to_str().ok()) == Some("1") {
        Ok(())
    } else {
        Err(crate::auth::csrf_rejected())
    }
}

fn mode(state: &AppState) -> SignupMode {
    state.tenancy.settings.signup_mode
}

/* ---------------- drafts ---------------- */

#[derive(Debug, Clone)]
struct Draft {
    id: String,
    email: String,
    data: Value,
    created_at: i64,
    code_hash: Option<String>,
    code_expires: Option<i64>,
    code_attempts: i64,
    code_sent_at: Option<i64>,
    sends: i64,
    verified_at: Option<i64>,
    totp_sealed: Option<Vec<u8>>,
    totp_enabled: bool,
    recovery: Option<String>,
    completed_at: Option<i64>,
}

const DCOLS: &str = "id, email, data, created_at, code_hash, code_expires, code_attempts, code_sent_at, sends, verified_at, totp_sealed, totp_enabled, recovery, completed_at";

fn draft_of(r: &rusqlite::Row<'_>) -> rusqlite::Result<Draft> {
    Ok(Draft {
        id: r.get(0)?,
        email: r.get(1)?,
        data: serde_json::from_str(&r.get::<_, String>(2)?).unwrap_or_else(|_| json!({})),
        created_at: r.get(3)?,
        code_hash: r.get(4)?,
        code_expires: r.get(5)?,
        code_attempts: r.get(6)?,
        code_sent_at: r.get(7)?,
        sends: r.get(8)?,
        verified_at: r.get(9)?,
        totp_sealed: r.get(10)?,
        totp_enabled: r.get::<_, i64>(11)? != 0,
        recovery: r.get(12)?,
        completed_at: r.get(13)?,
    })
}

fn new_token() -> String {
    let mut b = [0u8; 32];
    rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn load_draft(state: &AppState, headers: &HeaderMap) -> Result<Draft, ApiError> {
    let token = headers.get(TOKEN_HEADER).and_then(|v| v.to_str().ok()).unwrap_or("").trim();
    let gone = || err(StatusCode::NOT_FOUND, "signup_expired", "this signup has expired; start again");
    if token.len() != 64 {
        return Err(gone());
    }
    let id = sha256_hex(token);
    let d = state
        .db
        .c()
        .query_row(&format!("SELECT {DCOLS} FROM signup_drafts WHERE id = ?1"), params![id], draft_of)
        .optional()
        .map_err(db::internal)?
        .ok_or_else(gone)?;
    if d.completed_at.is_some() {
        return Err(err(StatusCode::CONFLICT, "signup_complete", "this workspace has been created; sign in"));
    }
    if db::now() - d.created_at > DRAFT_TTL {
        return Err(gone());
    }
    Ok(d)
}

fn save_data(state: &AppState, d: &Draft) -> Result<(), ApiError> {
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET data = ?2, updated_at = ?3 WHERE id = ?1", params![d.id, d.data.to_string(), db::now()])
        .map(|_| ())
        .map_err(db::internal)
}

fn domain_part(email: &str) -> &str {
    email.rsplit_once('@').map_or("", |(_, d)| d)
}

fn draft_json(state: &AppState, d: &Draft) -> Value {
    let domain = domain_part(&d.email).to_string();
    let now = db::now();
    let step = if d.data.get("company").is_none() {
        "company"
    } else if d.verified_at.is_none() {
        "verify"
    } else {
        "secure"
    };
    json!({
        "email": d.email,
        "domain": domain,
        "about": d.data.get("about").cloned().unwrap_or(json!({})),
        "company": d.data.get("company").cloned(),
        "step": step,
        "verified": d.verified_at.is_some(),
        "codeSent": d.code_sent_at.is_some(),
        "resendIn": d.code_sent_at.map_or(0, |t| (t + RESEND_AFTER - now).max(0)),
        "sendsLeft": (MAX_SENDS - d.sends).max(0),
        "twoFactor": if d.totp_enabled { "on" } else if d.totp_sealed.is_some() { "pending" } else { "off" },
        "twoFactorAvailable": state.keys.is_some(),
        "suggested": {"workspaceName": workspaces::name_from_domain(&domain), "website": domain},
        "termsVersion": TERMS_VERSION,
        "minPasswordLength": security::DEFAULT_MIN_PASSWORD,
    })
}

/* ---------------- validation ---------------- */

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct About {
    #[serde(default)]
    name: String,
    #[serde(default)]
    email: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    phone: String,
    #[serde(default)]
    invite_code: String,
}

/// `+` and 7–15 digits (E.164).
pub fn valid_phone(p: &str) -> bool {
    let Some(d) = p.strip_prefix('+') else { return false };
    (7..=15).contains(&d.len()) && d.bytes().all(|b| b.is_ascii_digit()) && !d.starts_with('0')
}

fn clean_about(a: &About) -> Result<Value, ApiError> {
    let name = a.name.trim();
    if name.is_empty() || name.chars().count() > 128 {
        return Err(unprocessable("name_required", "enter your full name"));
    }
    let title = a.title.trim();
    if title.is_empty() || title.chars().count() > 100 {
        return Err(unprocessable("title_required", "enter your job title or role"));
    }
    let phone: String = a.phone.chars().filter(|c| !c.is_whitespace() && *c != '-' && *c != '(' && *c != ')').collect();
    if !phone.is_empty() && !valid_phone(&phone) {
        return Err(unprocessable("invalid_phone", "enter the number with its country code, like +44 20 7946 0958"));
    }
    Ok(json!({"name": name, "title": title, "phone": phone}))
}

/// Check a work address: shape, free mail, test domains in production, and whether the domain is free.
pub async fn check_email(state: &AppState, raw: &str) -> Result<(String, String), ApiError> {
    let email = raw.trim().to_ascii_lowercase();
    let Some((local, domain)) = email.rsplit_once('@') else {
        return Err(unprocessable("invalid_email", "enter your work email, like you@yourcompany.com"));
    };
    if !domains_setup::valid_domain(domain) {
        return Err(unprocessable("invalid_email", "enter your work email, like you@yourcompany.com"));
    }
    if !admin::valid_local_part(local) {
        return Err(unprocessable("invalid_local_part", "use the address without + tags or unusual characters (letters, numbers, dots, dashes, underscores)"));
    }
    if is_free_mail(domain) {
        return Err(unprocessable("free_mail", "Use your company email. Fllare runs email on your own domain, so personal addresses like Gmail or Outlook can't be used."));
    }
    if state.config.production && reserved_domain(domain) {
        return Err(unprocessable("invalid_email", "that domain cannot receive email"));
    }
    if workspaces::domain_claimed(state, domain)? || admin::stalwart(state).find_domain(domain).await?.is_some() {
        return Err(err(StatusCode::CONFLICT, "domain_taken", format!("{domain} already has a Fllare workspace. Ask your admin for an invite.")));
    }
    Ok((email.clone(), domain.to_string()))
}

fn invite_valid(state: &AppState, code: &str) -> Result<bool, ApiError> {
    let h = sha256_hex(&normalise_invite(code));
    let now = db::now();
    Ok(state
        .db
        .c()
        .query_row("SELECT 1 FROM signup_invites WHERE code_hash = ?1 AND used_at IS NULL AND expires_at > ?2", params![h, now], |_| Ok(()))
        .optional()
        .map_err(db::internal)?
        .is_some())
}

fn normalise_invite(code: &str) -> String {
    code.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect()
}

/// A new signup invite code (operators). Returns the clear code once.
pub fn create_invite(db: &db::Db, note: &str, days: i64, by: &str) -> Result<String, ApiError> {
    const ALPHA: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::rngs::OsRng;
    let raw: String = (0..12).map(|_| ALPHA[rng.gen_range(0..ALPHA.len())] as char).collect();
    let code = format!("{}-{}-{}", &raw[..4], &raw[4..8], &raw[8..]);
    let now = db::now();
    db.c()
        .execute(
            "INSERT INTO signup_invites (code_hash, hint, note, created_by, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![sha256_hex(&normalise_invite(&code)), &raw[8..], note.chars().take(200).collect::<String>(), by, now, now + days.clamp(1, 365) * 86_400],
        )
        .map_err(db::internal)?;
    Ok(code)
}

pub fn list_invites(db: &db::Db) -> Result<Vec<Value>, ApiError> {
    let c = db.c();
    let mut st = c
        .prepare("SELECT hint, note, created_by, created_at, expires_at, used_at, used_by FROM signup_invites ORDER BY created_at DESC LIMIT 200")
        .map_err(db::internal)?;
    let it = st
        .query_map([], |r| {
            let t = |i: i64| crate::audit::format_utc(i.max(0) as u64);
            Ok(json!({
                "hint": r.get::<_, String>(0)?, "note": r.get::<_, String>(1)?, "createdBy": r.get::<_, String>(2)?,
                "createdAt": t(r.get(3)?), "expiresAt": t(r.get(4)?), "usedAt": r.get::<_, Option<i64>>(5)?.map(t), "usedBy": r.get::<_, Option<String>>(6)?,
            }))
        })
        .map_err(db::internal)?;
    it.collect::<Result<_, _>>().map_err(db::internal)
}

/* ---------------- system mail ---------------- */

/// Where links in emails point.
pub fn base_url(state: &AppState, headers: &HeaderMap) -> String {
    if let Some(u) = &state.tenancy.settings.public_url {
        return u.clone();
    }
    if !state.config.production {
        if let Some(o) = headers.get("origin").and_then(|v| v.to_str().ok()).filter(|o| o.starts_with("http")) {
            return o.trim_end_matches('/').to_string();
        }
    }
    format!("http://{}", state.config.bind)
}

/// How a system email went: `sent` (handed to Stalwart), `logged` (development only), or an error.
pub async fn system_mail(state: &AppState, to: &str, subject: &str, text: &str, secret_for_log: &str) -> Result<&'static str, ApiError> {
    let s = &state.tenancy.settings;
    let mut how = "logged";
    if s.dev_codes && !state.config.production {
        // Development only: the code or link, so local test domains can finish signup.
        tracing::warn!(target: "fllare::dev_mail", %to, subject, secret = secret_for_log, "DEV ONLY system mail (never logged in production)");
    }
    let skip = !state.config.production && reserved_domain(domain_part(to));
    match (&s.system_from, skip) {
        (_, true) if s.dev_codes => {}
        (Some(from), _) => {
            domains_setup::send_mail(state, from, &[to.to_string()], subject, text).await?;
            how = "sent";
        }
        (None, _) if s.dev_codes => {}
        _ => return Err(err(StatusCode::SERVICE_UNAVAILABLE, "system_mail_missing", "this server cannot send email yet (FLLARE_SYSTEM_FROM is not set)")),
    }
    Ok(how)
}

/// Make sure the system mailbox exists (it is hidden from every workspace).
pub async fn ensure_system_mailbox(state: &AppState) {
    let Some(from) = state.tenancy.settings.system_from.clone() else { return };
    let sw = admin::stalwart(state);
    match sw.list_managed().await {
        Ok(list) if list.iter().any(|a| a.email == from) => {}
        Ok(_) => {
            let pw = admin::temp_password();
            match sw.create_account(&from, &pw, Some("Fllare (no reply)")).await {
                Ok(_) => tracing::info!(%from, "created the system mailbox"),
                Err(e) => tracing::warn!(%from, error = %e.message, "could not create the system mailbox"),
            }
        }
        Err(e) => tracing::warn!(error = %e.message, "could not check the system mailbox"),
    }
}

/* ---------------- routes: signup ---------------- */

/// `GET /api/v1/signup/config`
pub async fn config(State(state): State<AppState>) -> Json<Value> {
    Json(json!({
        "mode": mode(&state).as_str(),
        "inviteRequired": mode(&state) == SignupMode::Invite,
        "sizes": workspaces::SIZES,
        "industries": workspaces::INDUSTRIES,
        "providers": workspaces::PROVIDERS,
        "termsVersion": TERMS_VERSION,
        "minPasswordLength": security::DEFAULT_MIN_PASSWORD,
        "twoFactorAvailable": state.keys.is_some(),
    }))
}

fn closed() -> ApiError {
    err(StatusCode::FORBIDDEN, "signup_closed", "new workspaces cannot be created here right now")
}

/// `POST /api/v1/signup/start {name, email, title, phone?, inviteCode?}` → 201 `{token, draft}`.
pub async fn start(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    csrf(&method, &headers)?;
    let ip = security::peer(&headers);
    let a: About = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {name, email, title, phone}"))?;
    let result = async {
        match mode(&state) {
            SignupMode::Closed => return Err(closed()),
            SignupMode::Invite if a.invite_code.trim().is_empty() => {
                return Err(err(StatusCode::FORBIDDEN, "invite_required", "you need an invite code to create a workspace"))
            }
            SignupMode::Invite if !invite_valid(&state, &a.invite_code)? => {
                return Err(err(StatusCode::FORBIDDEN, "invalid_invite", "that invite code is not valid or was already used"))
            }
            _ => {}
        }
        let about = clean_about(&a)?;
        let (email, domain) = check_email(&state, &a.email).await?;
        let now = db::now();
        let w = &state.tenancy.windows;
        if w.full(&format!("start-ip:{ip}"), 10, HOUR, now) || w.full(&format!("start-domain:{domain}"), 5, HOUR, now) {
            return Err(rate_limited());
        }
        w.hit(&format!("start-ip:{ip}"), 10, HOUR, now);
        w.hit(&format!("start-domain:{domain}"), 5, HOUR, now);
        let token = new_token();
        let mut data = json!({"about": about});
        if mode(&state) == SignupMode::Invite {
            data["invite"] = json!(normalise_invite(&a.invite_code));
        }
        state
            .db
            .c()
            .execute(
                "INSERT INTO signup_drafts (id, email, data, created_at, updated_at, ip) VALUES (?1, ?2, ?3, ?4, ?4, ?5)",
                params![sha256_hex(&token), email, data.to_string(), now, ip],
            )
            .map_err(db::internal)?;
        Ok((token, email))
    }
    .await;
    let actor = a.email.trim().to_ascii_lowercase();
    security::record_in(&state, None, &actor, "signup.start", &actor, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &ip);
    let (token, _) = result?;
    let mut h = HeaderMap::new();
    h.insert(TOKEN_HEADER, token.parse().map_err(|_| ApiError::bad_request("token"))?);
    let d = load_draft(&state, &h)?;
    Ok(admin::no_store(StatusCode::CREATED, json!({"token": token, "draft": draft_json(&state, &d)})))
}

/// `GET /api/v1/signup/draft`
pub async fn draft(State(state): State<AppState>, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let d = load_draft(&state, &headers)?;
    Ok(Json(draft_json(&state, &d)))
}

/// `PUT /api/v1/signup/draft/about {name, title, phone}` (the email cannot change; start again for another).
pub async fn put_about(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let mut d = load_draft(&state, &headers)?;
    let a: About = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {name, title, phone}"))?;
    d.data["about"] = clean_about(&a)?;
    save_data(&state, &d)?;
    Ok(Json(draft_json(&state, &d)))
}

/// `PUT /api/v1/signup/draft/company {companyName, website, size, industry, currentProvider, plannedMailboxes, country?}`
pub async fn put_company(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let mut d = load_draft(&state, &headers)?;
    let v: Value = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected the company profile"))?;
    d.data["company"] = workspaces::clean_profile(&v)?;
    save_data(&state, &d)?;
    Ok(Json(draft_json(&state, &d)))
}

/// `POST /api/v1/signup/code`: send (or resend) the 6-digit code.
pub async fn send_code(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let d = load_draft(&state, &headers)?;
    let ip = security::peer(&headers);
    let result = async {
        if mode(&state) == SignupMode::Closed {
            return Err(closed());
        }
        if d.data.get("company").is_none() {
            return Err(unprocessable("company_required", "tell us about your company first"));
        }
        if d.verified_at.is_some() {
            return Err(err(StatusCode::CONFLICT, "already_verified", "this address is already confirmed"));
        }
        let now = db::now();
        if let Some(t) = d.code_sent_at {
            if now - t < RESEND_AFTER {
                return Err(err(StatusCode::TOO_MANY_REQUESTS, "resend_wait", format!("wait {} seconds before asking for another code", RESEND_AFTER - (now - t))));
            }
        }
        if d.sends >= MAX_SENDS {
            return Err(err(StatusCode::TOO_MANY_REQUESTS, "too_many_codes", "too many codes for this signup; start again later"));
        }
        let domain = domain_part(&d.email).to_string();
        let w = &state.tenancy.windows;
        if w.full(&format!("code-ip:{ip}"), 20, HOUR, now) || w.full(&format!("code-domain:{domain}"), 10, HOUR, now) {
            return Err(rate_limited());
        }
        w.hit(&format!("code-ip:{ip}"), 20, HOUR, now);
        w.hit(&format!("code-domain:{domain}"), 10, HOUR, now);
        let code = Zeroizing::new(format!("{:06}", rand::rngs::OsRng.gen_range(0..1_000_000u32)));
        state
            .db
            .c()
            .execute(
                "UPDATE signup_drafts SET code_hash = ?2, code_expires = ?3, code_attempts = 0, code_sent_at = ?4, sends = sends + 1 WHERE id = ?1",
                params![d.id, sha256_hex(&format!("{}:{}", d.id, code.as_str())), now + CODE_TTL, now],
            )
            .map_err(db::internal)?;
        let name = d.data["about"]["name"].as_str().unwrap_or("");
        let text = format!(
            "Hello {name},\n\nYour Fllare confirmation code is:\n\n    {code}\n\nIt works for 10 minutes. Enter it on the signup page to confirm that you own {email}.\n\nIf you did not start creating a Fllare workspace, ignore this email; nothing will be created.\n",
            code = code.as_str(),
            email = d.email
        );
        system_mail(&state, &d.email, &format!("{} is your Fllare code", code.as_str()), &text, code.as_str()).await
    }
    .await;
    security::record_in(&state, None, &d.email, "signup.code_sent", &d.email, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &ip);
    let delivery = result?;
    let fresh = load_draft(&state, &headers)?;
    let mut v = draft_json(&state, &fresh);
    v["delivery"] = json!(delivery);
    v["expiresIn"] = json!(CODE_TTL);
    Ok(Json(v))
}

#[derive(Deserialize)]
struct CodeBody {
    code: String,
}

/// `POST /api/v1/signup/verify {code}`
pub async fn verify(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let d = load_draft(&state, &headers)?;
    let b: CodeBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {code}"))?;
    let ip = security::peer(&headers);
    let result = (|| {
        if d.verified_at.is_some() {
            return Ok(());
        }
        let (Some(hash), Some(expires)) = (&d.code_hash, d.code_expires) else {
            return Err(unprocessable("no_code", "ask for a code first"));
        };
        let now = db::now();
        if now > expires {
            return Err(err(StatusCode::GONE, "code_expired", "that code has expired; send a new one"));
        }
        if d.code_attempts >= CODE_ATTEMPTS {
            return Err(err(StatusCode::TOO_MANY_REQUESTS, "too_many_attempts", "too many wrong codes; send a new one"));
        }
        let code: String = b.code.chars().filter(|c| c.is_ascii_digit()).collect();
        let want = sha256_hex(&format!("{}:{}", d.id, code));
        if code.len() == 6 && bool::from(want.as_bytes().ct_eq(hash.as_bytes())) {
            state
                .db
                .c()
                .execute("UPDATE signup_drafts SET verified_at = ?2, code_hash = NULL WHERE id = ?1", params![d.id, now])
                .map_err(db::internal)?;
            return Ok(());
        }
        state.db.c().execute("UPDATE signup_drafts SET code_attempts = code_attempts + 1 WHERE id = ?1", params![d.id]).map_err(db::internal)?;
        let left = (CODE_ATTEMPTS - d.code_attempts - 1).max(0);
        Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "wrong_code", if left == 0 { "that code is not right; send a new one".to_string() } else { format!("that code is not right; {left} tries left") }))
    })();
    security::record_in(&state, None, &d.email, "signup.verify", &d.email, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &ip);
    result?;
    Ok(Json(draft_json(&state, &load_draft(&state, &headers)?)))
}

fn require_verified(d: &Draft) -> Result<(), ApiError> {
    if d.verified_at.is_none() {
        return Err(err(StatusCode::FORBIDDEN, "not_verified", "confirm your email address first"));
    }
    Ok(())
}

fn keys(state: &AppState) -> Result<&crypto::Keys, ApiError> {
    state.keys.as_deref().ok_or_else(|| err(StatusCode::SERVICE_UNAVAILABLE, "secret_key_missing", "two-step sign-in is unavailable on this server"))
}

/// `POST /api/v1/signup/2fa/setup` → `{secret, otpauth}`
pub async fn twofa_setup(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Response, ApiError> {
    csrf(&method, &headers)?;
    let d = load_draft(&state, &headers)?;
    require_verified(&d)?;
    let k = keys(&state)?;
    let secret = crypto::new_secret();
    let sealed = k.seal(&d.email, &secret);
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET totp_sealed = ?2, totp_enabled = 0, recovery = NULL WHERE id = ?1", params![d.id, sealed])
        .map_err(db::internal)?;
    Ok(admin::no_store(StatusCode::OK, json!({"secret": crypto::base32(&secret), "otpauth": crypto::otpauth_uri(&d.email, &secret)})))
}

/// `POST /api/v1/signup/2fa/enable {code}` → `{recoveryCodes}` (shown once)
pub async fn twofa_enable(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    csrf(&method, &headers)?;
    let d = load_draft(&state, &headers)?;
    require_verified(&d)?;
    let k = keys(&state)?;
    let b: CodeBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {code}"))?;
    let sealed = d.totp_sealed.as_deref().ok_or_else(|| unprocessable("no_setup", "start two-step set-up first"))?;
    let secret = k.open(&d.email, sealed).ok_or_else(|| unprocessable("no_setup", "start two-step set-up again"))?;
    if crypto::verify_totp(&secret, b.code.trim(), db::now()).is_none() {
        return Err(unprocessable("invalid_code", "that code is not right; check the time on your phone and try the next one"));
    }
    let codes = crypto::new_recovery_codes();
    let hashes: Vec<String> = codes.iter().map(|c| k.recovery_hash(&d.email, c)).collect();
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET totp_enabled = 1, recovery = ?2 WHERE id = ?1", params![d.id, serde_json::to_string(&hashes).unwrap_or_default()])
        .map_err(db::internal)?;
    Ok(admin::no_store(StatusCode::OK, json!({"recoveryCodes": codes})))
}

/// `POST /api/v1/signup/2fa/remove`: undo or skip two-step set-up.
pub async fn twofa_remove(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let d = load_draft(&state, &headers)?;
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET totp_sealed = NULL, totp_enabled = 0, recovery = NULL WHERE id = ?1", params![d.id])
        .map_err(db::internal)?;
    Ok(Json(draft_json(&state, &load_draft(&state, &headers)?)))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateBody {
    password: String,
    #[serde(default)]
    accept_terms: bool,
    #[serde(default)]
    terms_version: String,
    #[serde(default)]
    workspace_name: String,
}

/// Password rules for a new owner (the policy every workspace starts with).
pub fn password_problem(password: &str, email: &str, min: usize) -> Option<&'static str> {
    let n = password.chars().count();
    if n < min {
        return Some("too_short");
    }
    if n > security::MAX_PASSWORD {
        return Some("too_long");
    }
    let lower = password.to_ascii_lowercase();
    let local = email.split('@').next().unwrap_or("");
    if lower.contains(email) || (local.len() >= 4 && lower.contains(local)) {
        return Some("contains_email");
    }
    if password.chars().collect::<std::collections::HashSet<_>>().len() < 4 {
        return Some("too_simple");
    }
    None
}

fn consume_invite(state: &AppState, code: &str, email: &str) -> Result<bool, ApiError> {
    let now = db::now();
    let n = state
        .db
        .c()
        .execute(
            "UPDATE signup_invites SET used_at = ?2, used_by = ?3 WHERE code_hash = ?1 AND used_at IS NULL AND expires_at > ?2",
            params![sha256_hex(code), now, email],
        )
        .map_err(db::internal)?;
    Ok(n > 0)
}

/// `POST /api/v1/signup/create {password, acceptTerms, termsVersion, workspaceName?}` → 201 with the JMAP session and a cookie.
pub async fn create(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    csrf(&method, &headers)?;
    let d = load_draft(&state, &headers)?;
    let ip = security::peer(&headers);
    let b: CreateBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {password, acceptTerms, termsVersion}"))?;
    let password = Zeroizing::new(b.password);
    let result = create_inner(&state, &d, &password, b.accept_terms, &b.terms_version, &b.workspace_name, &ip).await;
    let ws_id = result.as_ref().ok().map(|w| w.id.clone());
    security::record_in(&state, ws_id.as_deref(), &d.email, "signup.create", domain_part(&d.email), result.as_ref().map_or_else(|e| e.code, |_| "ok"), &ip);
    let ws = result?;
    security::record_in(&state, Some(&ws.id), &d.email, "legal.accept", &format!("terms={TERMS_VERSION}; privacy={TERMS_VERSION}"), "ok", &ip);
    let creds = Credentials::new(d.email.clone(), secrecy::SecretString::from(password.to_string()));
    let mut resp = crate::auth::start_session(&state, creds, security::origin(&headers)).await?;
    *resp.status_mut() = StatusCode::CREATED;
    Ok(resp)
}

async fn create_inner(state: &AppState, d: &Draft, password: &str, accept: bool, version: &str, ws_name: &str, ip: &str) -> Result<workspaces::Workspace, ApiError> {
    if mode(state) == SignupMode::Closed {
        return Err(closed());
    }
    require_verified(d)?;
    let company = d.data.get("company").cloned().ok_or_else(|| unprocessable("company_required", "tell us about your company first"))?;
    if !accept || version != TERMS_VERSION {
        return Err(unprocessable("terms_required", "accept the Terms of Service and Privacy Policy to continue"));
    }
    if let Some(p) = password_problem(password, &d.email, security::DEFAULT_MIN_PASSWORD) {
        return Err(unprocessable(
            "weak_password",
            match p {
                "too_short" => format!("use at least {} characters", security::DEFAULT_MIN_PASSWORD),
                "too_long" => "that password is too long".into(),
                "contains_email" => "don't use your email address in the password".into(),
                _ => "use a less predictable password".into(),
            },
        ));
    }
    if d.totp_sealed.is_some() && !d.totp_enabled {
        return Err(unprocessable("twofa_unfinished", "finish setting up two-step sign-in, or skip it"));
    }
    let (email, domain) = check_email(state, &d.email).await?;
    if mode(state) == SignupMode::Invite {
        let code = d.data["invite"].as_str().unwrap_or("");
        if !consume_invite(state, code, &email)? {
            return Err(err(StatusCode::FORBIDDEN, "invalid_invite", "that invite code is not valid or was already used"));
        }
    }
    let about = &d.data["about"];
    let name = about["name"].as_str().unwrap_or("").to_string();
    let mut profile = company.clone();
    profile["ownerTitle"] = about["title"].clone();
    profile["ownerPhone"] = about["phone"].clone();
    let ws_name = Some(ws_name.trim()).filter(|n| !n.is_empty() && n.chars().count() <= 80).map(str::to_string).unwrap_or_else(|| company["companyName"].as_str().unwrap_or(&domain).to_string());
    let now = db::now();
    let ws = workspaces::create(
        &state.db,
        workspaces::NewWorkspace { name: &ws_name, primary_domain: &domain, owner: &email, source: "signup", profile, onboarding: json!({"steps": {}}) },
        now,
    )?;
    let row = match domains_setup::register(state, &domain, &email, &domain).await {
        Ok(r) => r,
        Err(e) => {
            let _ = workspaces::delete(&state.db, &ws.id);
            return Err(e);
        }
    };
    let sw = admin::stalwart(state);
    let account = match sw.create_account(&email, password, Some(&name)).await {
        Ok(a) => a,
        Err(e) => {
            undo_domain(state, &domain).await;
            let _ = workspaces::delete(&state.db, &ws.id);
            return Err(e);
        }
    };
    let quota = crate::console::default_quota(state, &domain).unwrap_or(15 * 1024 * 1024 * 1024);
    if let Err(e) = sw.patch_account(&account.id, json!({"quotas/maxDiskQuota": quota})).await {
        tracing::warn!(error = %e.message, "could not set the default quota on the owner's mailbox");
    }
    if d.totp_enabled {
        if let Some(sealed) = &d.totp_sealed {
            state.db.mfa_begin(&email, sealed, now)?;
            state.db.mfa_accept_step(&email, crypto::step_of(now), true, now)?;
            let hashes: Vec<String> = d.recovery.as_deref().and_then(|r| serde_json::from_str(r).ok()).unwrap_or_default();
            state.db.set_recovery_codes(&email, &hashes)?;
            if let Err(e) = security::sync_credentials(state, &email).await {
                tracing::warn!(error = %e.message, "could not restrict the new owner's password to the gateway");
            }
            security::record_in(state, Some(&ws.id), &email, "account.2fa_enable", &email, "ok", ip);
        }
    }
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET completed_at = ?2, workspace_id = ?3 WHERE id = ?1", params![d.id, now, ws.id])
        .map_err(db::internal)?;
    // First DNS look in the background; the domain step shows it.
    let st = state.clone();
    tokio::spawn(async move {
        if let Err(e) = domains_setup::run_check(&st, &row).await {
            tracing::warn!(error = %e.message, "first check of a new workspace's domain failed");
        }
    });
    Ok(ws)
}

async fn undo_domain(state: &AppState, domain: &str) {
    let sw = admin::stalwart(state);
    if let Ok(list) = sw.list_managed().await {
        for a in list.iter().filter(|a| admin::domain_of(&a.email) == domain) {
            let _ = sw.delete_account(&a.id).await;
        }
    }
    if let Ok(Some(id)) = sw.find_domain(domain).await {
        let _ = sw.delete_domain(&id).await;
    }
    let _ = state.db.c().execute("DELETE FROM workspace_domains WHERE domain = ?1", params![domain]);
    let _ = state.db.delete_org_setting(domain, crate::dmarc::SETTING_MAILBOX);
    state.domain_cache.invalidate();
}

/* ---------------- team invitations ---------------- */

#[derive(Deserialize)]
struct InvitePerson {
    email: String,
    #[serde(default)]
    name: Option<String>,
}

#[derive(Deserialize)]
struct InviteBody {
    people: Vec<InvitePerson>,
}

/// `POST /api/v1/admin/invites {people: [{email, name?}]}`: create each mailbox and email a link to choose a password.
pub async fn invite_team(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let b: InviteBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {people: [{email, name}]}"))?;
    if b.people.is_empty() || b.people.len() > 50 {
        return Err(unprocessable("invalid_people", "invite 1 to 50 people at a time"));
    }
    let ws = admin.ws(&state)?;
    let domains = domains_setup::workspace_domains(&state, &admin.domain);
    let base = base_url(&state, &headers);
    let mut results = Vec::new();
    for p in b.people {
        let email = p.email.trim().to_ascii_lowercase();
        let name = p.name.as_deref().map(str::trim).filter(|n| !n.is_empty()).map(str::to_string);
        let row = async {
            let Some((local, domain)) = email.rsplit_once('@') else {
                return Err(unprocessable("invalid_email", "not an email address"));
            };
            if !domains.iter().any(|d| d == domain) {
                return Err(unprocessable("wrong_domain", format!("use an address on {}", domains.join(" or "))));
            }
            if !state.tenancy.windows.hit(&format!("invite:{}", ws.id), 200, 86_400, db::now()) {
                return Err(rate_limited());
            }
            admin::create_on(&state, &admin, domain, local, name.as_deref()).await?;
            state.directory.invalidate(domain);
            admin::mark_new_user(&state, &email);
            let link = new_invite(&state, &ws.id, &email, &admin.email, &base)?;
            let text = format!(
                "Hello{n},\n\n{who} has set up a Fllare account for you: {email}.\n\nChoose your password and sign in here (the link works for 7 days):\n\n{link}\n\nFllare is {ws}'s new email, calendar and files.\n",
                n = name.as_deref().map(|n| format!(" {n}")).unwrap_or_default(),
                who = admin.email,
                ws = ws.name,
            );
            let delivery = match system_mail(&state, &email, &format!("{} invited you to Fllare", ws.name), &text, &link).await {
                Ok(h) => h,
                Err(e) => {
                    tracing::warn!(error = %e.message, "invitation email failed");
                    "failed"
                }
            };
            Ok(json!({"email": email, "status": "invited", "link": link, "delivery": delivery}))
        }
        .await;
        admin::audit(&state, &admin, "user.invite", &email, row.as_ref().map(|_| ()));
        results.push(row.unwrap_or_else(|e| json!({"email": email, "status": if e.code == "already_exists" { "exists" } else { "error" }, "error": e.code, "message": e.message})));
    }
    Ok(Json(json!({"results": results})))
}

fn new_invite(state: &AppState, ws: &str, email: &str, by: &str, base: &str) -> Result<String, ApiError> {
    let token = new_token();
    let now = db::now();
    state
        .db
        .c()
        .execute(
            "INSERT INTO team_invites (token_hash, workspace_id, email, invited_by, created_at, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![sha256_hex(&token), ws, email, by, now, now + INVITE_TTL],
        )
        .map_err(db::internal)?;
    Ok(format!("{base}/join#t={token}"))
}

/// `GET /api/v1/admin/invites`: invitations of this workspace (newest first).
pub async fn list_team_invites(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    let admin = require_admin(&state, &method, &headers)?;
    let c = state.db.c();
    let mut st = c
        .prepare("SELECT email, invited_by, created_at, expires_at, accepted_at FROM team_invites WHERE workspace_id = ?1 ORDER BY created_at DESC LIMIT 200")
        .map_err(db::internal)?;
    let t = |i: i64| crate::audit::format_utc(i.max(0) as u64);
    let now = db::now();
    let list: Vec<Value> = st
        .query_map(params![admin.workspace], |r| {
            let exp: i64 = r.get(3)?;
            let acc: Option<i64> = r.get(4)?;
            Ok(json!({
                "email": r.get::<_, String>(0)?, "invitedBy": r.get::<_, String>(1)?, "createdAt": t(r.get(2)?), "expiresAt": t(exp),
                "status": if acc.is_some() { "accepted" } else if exp < now { "expired" } else { "pending" },
            }))
        })
        .map_err(db::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(Json(json!(list)))
}

/* ---------------- joining from an invitation ---------------- */

#[derive(Deserialize)]
struct JoinBody {
    token: String,
    #[serde(default)]
    password: Option<String>,
}

struct Invite {
    hash: String,
    workspace: String,
    email: String,
}

fn find_invite(state: &AppState, token: &str, ip: &str) -> Result<Invite, ApiError> {
    let now = db::now();
    let bad = || err(StatusCode::NOT_FOUND, "invalid_invite", "this invitation link is not valid; ask your admin for a new one");
    if state.tenancy.windows.full(&format!("join-ip:{ip}"), 20, HOUR, now) {
        return Err(rate_limited());
    }
    let h = sha256_hex(token.trim());
    let row: Option<(String, String, i64, Option<i64>)> = state
        .db
        .c()
        .query_row("SELECT workspace_id, email, expires_at, accepted_at FROM team_invites WHERE token_hash = ?1", params![h], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .optional()
        .map_err(db::internal)?;
    let Some((workspace, email, expires, accepted)) = row else {
        state.tenancy.windows.hit(&format!("join-ip:{ip}"), 20, HOUR, now);
        return Err(bad());
    };
    if accepted.is_some() {
        return Err(err(StatusCode::GONE, "invite_used", "this invitation was already used; sign in instead"));
    }
    if expires < now {
        return Err(err(StatusCode::GONE, "invite_expired", "this invitation has expired; ask your admin for a new one"));
    }
    Ok(Invite { hash: h, workspace, email })
}

/// `POST /api/v1/join/lookup {token}` → `{email, workspace}`
pub async fn join_lookup(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let b: JoinBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {token}"))?;
    let inv = find_invite(&state, &b.token, &security::peer(&headers))?;
    let ws = workspaces::get(&state.db, &inv.workspace)?.ok_or_else(|| err(StatusCode::NOT_FOUND, "invalid_invite", "this workspace no longer exists"))?;
    if ws.suspended() {
        return Err(admin::workspace_suspended());
    }
    let min = security::min_password(&state, &ws.primary_domain)?;
    Ok(Json(json!({"email": inv.email, "workspace": ws.name, "minPasswordLength": min})))
}

/// `POST /api/v1/join/accept {token, password}`: set the password and sign in.
pub async fn join_accept(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    csrf(&method, &headers)?;
    let b: JoinBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {token, password}"))?;
    let ip = security::peer(&headers);
    let inv = find_invite(&state, &b.token, &ip)?;
    let password = Zeroizing::new(b.password.unwrap_or_default());
    let ws = workspaces::get(&state.db, &inv.workspace)?.ok_or_else(|| err(StatusCode::NOT_FOUND, "invalid_invite", "this workspace no longer exists"))?;
    if ws.suspended() {
        return Err(admin::workspace_suspended());
    }
    let min = security::min_password(&state, &ws.primary_domain)?;
    if let Some(p) = password_problem(&password, &inv.email, min) {
        return Err(unprocessable("weak_password", if p == "too_short" { format!("use at least {min} characters") } else { "choose a stronger password that doesn't contain your email".into() }));
    }
    let sw = admin::stalwart(&state);
    let account = sw.list_managed().await?.into_iter().find(|a| a.email == inv.email).ok_or_else(|| err(StatusCode::NOT_FOUND, "invalid_invite", "this account no longer exists"))?;
    sw.set_password(&account.id, &password).await?;
    state.sessions.remove_by_email(&inv.email);
    state.db.c().execute("UPDATE team_invites SET accepted_at = ?2 WHERE token_hash = ?1", params![inv.hash, db::now()]).map_err(db::internal)?;
    security::record_in(&state, Some(&ws.id), &inv.email, "user.join", &inv.email, "ok", &ip);
    if security::two_factor_required(&state, &inv.email)? {
        // The workspace asks for two-step sign-in: the sign-in page sets it up.
        return Ok(Json(json!({"signIn": true, "email": inv.email})).into_response());
    }
    let creds = Credentials::new(inv.email.clone(), secrecy::SecretString::from(password.to_string()));
    crate::auth::start_session(&state, creds, security::origin(&headers)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_mail_and_reserved_domains() {
        assert!(is_free_mail("gmail.com"));
        assert!(is_free_mail("outlook.com"));
        assert!(!is_free_mail("acme.com"));
        assert!(reserved_domain("signup-1.test"));
        assert!(!reserved_domain("acme.com"));
    }

    #[test]
    fn phones_are_e164() {
        assert!(valid_phone("+442079460958"));
        assert!(!valid_phone("02079460958"));
        assert!(!valid_phone("+0123456789"));
        assert!(!valid_phone("+12"));
    }

    #[test]
    fn password_rules() {
        assert_eq!(password_problem("short", "a@b.c", 10), Some("too_short"));
        assert_eq!(password_problem("grace-is-the-best!", "grace@acme.com", 10), Some("contains_email"));
        assert_eq!(password_problem("aaaaaaaaaaaa", "x@acme.com", 10), Some("too_simple"));
        assert_eq!(password_problem("correct horse battery", "x@acme.com", 10), None);
    }

    #[test]
    fn invite_codes_normalise() {
        assert_eq!(normalise_invite("abcd-efgh-2345"), "ABCDEFGH2345");
    }
}
