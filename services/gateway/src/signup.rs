//! Self-serve signup, team invitations and joining.
//!
//! Signup is a resumable draft (`signup_drafts`) the browser holds a random
//! token for (sent as `x-fllare-signup`; only its SHA-256 is stored):
//! 1. about you (name, contact email, role, phone): any address the person
//!    can read, Gmail and Outlook included. Codes go there, and it stays the
//!    owner's recovery address and a second way to sign in;
//! 2. about your company (the workspace profile) and "your company domain":
//!    a) a domain with email on it (the work address; a code to it proves the
//!    domain), b) a domain without email yet (proven later by the DNS TXT
//!    record; the workspace is created at once but stays *pending*: it can
//!    be used inside, while adding people and sending outside are locked,
//!    and the claim lapses after 14 days), c) no domain yet (guidance and a
//!    resume link; nothing is created). Free-mail domains are never a
//!    workspace domain; proven domains are never taken twice; when a
//!    domain has an unproven claim, the first to prove it by DNS wins;
//! 3. a 6-digit code mailed to the contact address (and, for a), to the work
//!    address when it differs);
//! 4. password, optional two-step sign-in, acceptance of the terms;
//! 5. create: the workspace, its domain in Stalwart, and the owner's mailbox
//!    (the work address, or the chosen name at the domain), then a session.
//!
//! Codes, resume links and invitation links come from the `FLLARE_SYSTEM_FROM`
//! mailbox through Stalwart. In development (never with `FLLARE_ENV=production`)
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
/// Drafts can be resumed for 30 days (someone without a domain may need a while).
const DRAFT_TTL: i64 = 30 * 86_400;
const RESUME_TTL: i64 = 7 * 86_400;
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

/// One of the built-in consumer providers (`FREE_MAIL`).
pub fn is_free_mail(domain: &str) -> bool {
    FREE_MAIL.contains(&domain)
}

/// A consumer provider on this server: the built-in list, plus the providers
/// operators added, minus those they took off (Operator API › blocklist).
pub fn is_free_mail_for(state: &AppState, domain: &str) -> bool {
    use crate::operator_api::settings::has_entry;
    (is_free_mail(domain) && !has_entry(state, "free_mail_allow", domain)) || has_entry(state, "free_mail", domain)
}

fn blocked() -> ApiError {
    err(StatusCode::FORBIDDEN, "blocked", "signups from this address or domain are not accepted; contact Compact support if this is a mistake")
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

/// The signup mode in force (an operator's override, or `FLLARE_SIGNUP_MODE`).
fn mode(state: &AppState) -> SignupMode {
    crate::operator_api::settings::signup_mode(state)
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

/// The domain answers of a draft (`data.domain`).
fn dom(d: &Draft) -> &Value {
    &d.data["domain"]
}

fn choice(d: &Draft) -> Option<&str> {
    dom(d)["choice"].as_str()
}

fn chosen_domain(d: &Draft) -> String {
    dom(d)["domain"].as_str().unwrap_or("").to_string()
}

/// The owner's Compact address: the work address (a), or the chosen name at the domain (b).
fn owner_mailbox(d: &Draft) -> Option<String> {
    match choice(d)? {
        "email" => dom(d)["workEmail"].as_str().map(str::to_string),
        "no_email" => Some(format!("{}@{}", dom(d)["localPart"].as_str()?, dom(d)["domain"].as_str()?)),
        _ => None,
    }
}

fn contested(d: &Draft) -> bool {
    dom(d)["contested"].as_bool().unwrap_or(false)
}

/// (a) with a work address other than the contact address needs its own code.
fn work_needed(d: &Draft) -> bool {
    choice(d) == Some("email") && dom(d)["workEmail"].as_str() != Some(d.email.as_str()) && !contested(d)
}

fn work_verified(d: &Draft) -> bool {
    choice(d) == Some("email")
        && ((dom(d)["workEmail"].as_str() == Some(d.email.as_str()) && d.verified_at.is_some()) || dom(d)["workVerifiedAt"].is_i64())
}

fn dns_proven(d: &Draft) -> bool {
    dom(d)["dnsProvenAt"].is_i64()
}

/// How the domain is proven before the workspace exists: `email`, `dns` or none.
fn proof(d: &Draft) -> Option<&'static str> {
    if dns_proven(d) {
        Some("dns")
    } else if work_verified(d) && !contested(d) {
        Some("email")
    } else {
        None
    }
}

/// A mailbox name from a person's name: "Grace Uwase" → "grace".
pub fn local_from_name(name: &str) -> String {
    let first = name.split_whitespace().next().unwrap_or("");
    let s: String = first.to_lowercase().chars().filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit()).collect();
    if s.is_empty() { "owner".into() } else { s }
}

fn draft_json(state: &AppState, d: &Draft) -> Value {
    let now = db::now();
    let contact_domain = domain_part(&d.email).to_string();
    let suggested_domain = if is_free_mail_for(state, &contact_domain) { String::new() } else { contact_domain };
    let domain = chosen_domain(d);
    let name_domain = if domain.is_empty() { suggested_domain.clone() } else { domain.clone() };
    let step = if d.data.get("company").is_none() || choice(d).is_none() {
        "company"
    } else if choice(d) == Some("none") {
        "no_domain"
    } else if d.verified_at.is_none() || (work_needed(d) && !work_verified(d)) {
        "verify"
    } else if contested(d) && !dns_proven(d) {
        "prove"
    } else {
        "secure"
    };
    let wc = &dom(d)["workCode"];
    let work_sent = wc["sentAt"].as_i64();
    json!({
        "email": d.email,
        "contact": d.email,
        "domain": domain,
        "about": d.data.get("about").cloned().unwrap_or(json!({})),
        "company": d.data.get("company").cloned(),
        "domainChoice": choice(d),
        "workEmail": dom(d)["workEmail"].as_str(),
        "localPart": dom(d)["localPart"].as_str(),
        "mailbox": owner_mailbox(d),
        "contested": contested(d),
        "proof": proof(d),
        "dnsRecord": dom(d)["dnsToken"].as_str().filter(|_| contested(d)).map(|t| domains_setup::verify_record(&domain, t)),
        "claimDays": workspaces::CLAIM_DAYS,
        "step": step,
        "verified": d.verified_at.is_some(),
        "codeSent": d.code_sent_at.is_some(),
        "resendIn": d.code_sent_at.map_or(0, |t| (t + RESEND_AFTER - now).max(0)),
        "sendsLeft": (MAX_SENDS - d.sends).max(0),
        "work": {
            "needed": work_needed(d),
            "verified": work_verified(d),
            "codeSent": work_sent.is_some(),
            "resendIn": work_sent.map_or(0, |t| (t + RESEND_AFTER - now).max(0)),
        },
        "twoFactor": if d.totp_enabled { "on" } else if d.totp_sealed.is_some() { "pending" } else { "off" },
        "twoFactorAvailable": state.keys.is_some(),
        "suggested": {
            "workspaceName": if name_domain.is_empty() { String::new() } else { workspaces::name_from_domain(&name_domain) },
            "website": name_domain,
            "domain": suggested_domain,
            "localPart": local_from_name(d.data["about"]["name"].as_str().unwrap_or("")),
        },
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

/// A plausible address: a local part without spaces or control characters, and a public-looking domain.
fn parse_address(raw: &str) -> Option<(String, String, String)> {
    let email = raw.trim().to_ascii_lowercase();
    let (local, domain) = email.rsplit_once('@')?;
    let ok_local = (1..=64).contains(&local.len())
        && local.bytes().all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+/=?^_`{|}~.-".contains(&b))
        && !local.starts_with('.')
        && !local.ends_with('.');
    if !ok_local || !domains_setup::valid_domain(domain) {
        return None;
    }
    Some((email.clone(), local.to_string(), domain.to_string()))
}

fn domain_taken(domain: &str) -> ApiError {
    err(StatusCode::CONFLICT, "domain_taken", format!("{domain} already has a Compact workspace. Ask your admin for an invite."))
}

/// Check the contact address of step 1: any address the person can read
/// (Gmail and Outlook included), but not one on a domain this server hosts
/// (mail to it would stay inside Compact instead of reaching the person).
pub async fn check_contact(state: &AppState, raw: &str) -> Result<String, ApiError> {
    let invalid = || unprocessable("invalid_email", "enter an email address you can read now, like you@gmail.com or you@yourcompany.com");
    let (email, _local, domain) = parse_address(raw).ok_or_else(invalid)?;
    {
        use crate::operator_api::settings::has_entry;
        if has_entry(state, "email", &email) || has_entry(state, "domain", &domain) {
            return Err(blocked());
        }
    }
    if state.config.production && reserved_domain(&domain) {
        return Err(unprocessable("invalid_email", "that domain cannot receive email"));
    }
    match workspaces::claim_of(state, &domain)? {
        workspaces::Claim::Taken => return Err(domain_taken(&domain)),
        workspaces::Claim::Pending(_) => {
            return Err(err(
                StatusCode::CONFLICT,
                "domain_pending",
                format!("{domain} is waiting for its owner to prove it. Use another email you can read; you can prove the domain is yours with a DNS record."),
            ))
        }
        workspaces::Claim::Free => {}
    }
    if !is_free_mail_for(state, &domain) && admin::stalwart(state).find_domain(&domain).await?.is_some() {
        return Err(domain_taken(&domain));
    }
    Ok(email)
}

/// Can `domain` become this signup's workspace domain? Ok(true) when another
/// signup claimed it without proof yet (then only a DNS proof can win it).
pub async fn check_workspace_domain(state: &AppState, domain: &str) -> Result<bool, ApiError> {
    if !domains_setup::valid_domain(domain) {
        if let Some(s) = domains_setup::suggest_domain(domain) {
            return Err(unprocessable("invalid_domain", format!("{domain} isn't a real domain ending. Did you mean {s}?")));
        }
        return Err(unprocessable("invalid_domain", "enter a domain like yourcompany.com (no https:// or www)"));
    }
    if crate::operator_api::settings::has_entry(state, "domain", domain) {
        return Err(blocked());
    }
    if is_free_mail_for(state, domain) {
        return Err(unprocessable(
            "free_mail",
            format!("{domain} is a personal email provider, so it can't be your company's domain. Choose \"I don't have a domain yet\" if you don't have one."),
        ));
    }
    if state.config.production && reserved_domain(domain) {
        return Err(unprocessable("invalid_domain", "that domain cannot receive email"));
    }
    match workspaces::claim_of(state, domain)? {
        workspaces::Claim::Taken => Err(domain_taken(domain)),
        workspaces::Claim::Pending(_) => Ok(true),
        workspaces::Claim::Free => {
            if admin::stalwart(state).find_domain(domain).await?.is_some() {
                return Err(domain_taken(domain));
            }
            Ok(false)
        }
    }
}

/// Mailbox names an owner cannot pick.
const RESERVED_LOCALS: &[&str] = &["dmarc", "postmaster", "abuse", "hostmaster", "mailer-daemon", "noreply", "no-reply"];

/// Limit key for an address: the domain, or the address itself for shared providers.
fn limit_key(state: &AppState, email: &str) -> String {
    let d = domain_part(email);
    if is_free_mail_for(state, d) { email.to_string() } else { d.to_string() }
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

pub fn normalise_invite(code: &str) -> String {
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

/// Make sure the system mailbox (and the support mailbox, `FLLARE_SUPPORT_FROM`) exist; both are hidden from every workspace.
pub async fn ensure_system_mailbox(state: &AppState) {
    let wanted: Vec<(String, &str)> = [
        state.tenancy.settings.system_from.clone().map(|a| (a, "Compact (no reply)")),
        state.support.settings.support_from.clone().map(|a| (a, "Compact support")),
    ]
    .into_iter()
    .flatten()
    .collect();
    if wanted.is_empty() {
        return;
    }
    let sw = admin::stalwart(state);
    match sw.list_managed().await {
        Ok(list) => {
            for (from, name) in wanted {
                if list.iter().any(|a| a.email == from) {
                    continue;
                }
                let pw = admin::temp_password();
                match sw.create_account(&from, &pw, Some(name)).await {
                    Ok(_) => tracing::info!(%from, "created a system mailbox"),
                    Err(e) => tracing::warn!(%from, error = %e.message, "could not create a system mailbox"),
                }
            }
        }
        Err(e) => tracing::warn!(error = %e.message, "could not check the system mailboxes"),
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
        "claimDays": workspaces::CLAIM_DAYS,
        // "I don't have a domain yet". Buying a domain through Compact and a
        // temporary Compact address are not offered (pending decisions); when
        // they are, they appear here and the web app shows them.
        "noDomain": {"registrars": REGISTRARS.iter().map(|(n, u)| json!({"name": n, "url": u})).collect::<Vec<_>>(), "purchase": null, "temporaryAddress": null},
    }))
}

/// Well-known domain registrars, alphabetical, for people without a domain
/// (a neutral list: no affiliate links, no ranking).
pub const REGISTRARS: &[(&str, &str)] = &[
    ("Cloudflare Registrar", "https://www.cloudflare.com/products/registrar/"),
    ("Gandi", "https://www.gandi.net/"),
    ("GoDaddy", "https://www.godaddy.com/"),
    ("IONOS", "https://www.ionos.com/"),
    ("Namecheap", "https://www.namecheap.com/"),
    ("OVHcloud", "https://www.ovhcloud.com/"),
    ("Porkbun", "https://porkbun.com/"),
    ("Squarespace Domains", "https://domains.squarespace.com/"),
];

fn closed() -> ApiError {
    err(StatusCode::FORBIDDEN, "signup_closed", "new workspaces cannot be created here right now")
}

/// `POST /api/v1/signup/start {name, email, title, phone?, inviteCode?}` → 201 `{token, draft}`.
/// `email` is the contact address (any address the person can read).
pub async fn start(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    csrf(&method, &headers)?;
    let ip = security::peer(&headers);
    let a: About = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {name, email, title, phone}"))?;
    let result = async {
        match mode(&state) {
            SignupMode::Closed => return Err(closed()),
            SignupMode::Invite if a.invite_code.trim().is_empty() => return Err(waitlist(&state, &a, &ip).await),
            SignupMode::Invite if !invite_valid(&state, &a.invite_code)? => {
                return Err(err(StatusCode::FORBIDDEN, "invalid_invite", "that invite code is not valid or was already used"))
            }
            _ => {}
        }
        let about = clean_about(&a)?;
        let email = check_contact(&state, &a.email).await?;
        let domain = limit_key(&state, &email);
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

/// Invite mode without a code: remember the request (operators can approve
/// it from the Operator API, which emails an invite code), and refuse.
async fn waitlist(state: &AppState, a: &About, ip: &str) -> ApiError {
    let refused = err(StatusCode::FORBIDDEN, "invite_required", "you need an invite code to create a workspace");
    let (Ok(about), Ok(email)) = (clean_about(a), check_contact(state, &a.email).await) else { return refused };
    let now = db::now();
    let w = &state.tenancy.windows;
    if !w.hit(&format!("start-ip:{ip}"), 10, HOUR, now) {
        return rate_limited();
    }
    let known = state
        .db
        .c()
        .query_row("SELECT 1 FROM signup_drafts WHERE email = ?1 AND completed_at IS NULL AND json_extract(data, '$.waitlist') = 1", params![email], |_| Ok(()))
        .optional()
        .ok()
        .flatten()
        .is_some();
    if !known {
        let data = json!({"about": about, "waitlist": true});
        let r = state.db.c().execute(
            "INSERT INTO signup_drafts (id, email, data, created_at, updated_at, ip) VALUES (?1, ?2, ?3, ?4, ?4, ?5)",
            params![sha256_hex(&new_token()), email, data.to_string(), now, ip],
        );
        if let Err(e) = r {
            tracing::warn!(error = %e, "could not record a waitlist request");
            return refused;
        }
        security::record_in(state, None, &email, "signup.waitlist", &email, "ok", ip);
    }
    err(StatusCode::FORBIDDEN, "invite_required", "you need an invite code to create a workspace. We've noted your request; the Compact team will email you a code")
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

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct DomainBody {
    #[serde(default)]
    choice: String,
    #[serde(default)]
    work_email: Option<String>,
    #[serde(default)]
    domain: Option<String>,
    #[serde(default)]
    local_part: Option<String>,
}

/// A typed domain: lower case, without a scheme, `www.`, path or trailing dot.
pub fn clean_domain_input(raw: &str) -> String {
    let mut d = raw.trim().to_ascii_lowercase();
    for p in ["https://", "http://"] {
        if let Some(r) = d.strip_prefix(p) {
            d = r.to_string();
        }
    }
    let d = d.split(['/', '?', '#']).next().unwrap_or("").trim_end_matches('.');
    d.strip_prefix("www.").unwrap_or(d).to_string()
}

/// `PUT /api/v1/signup/draft/domain {choice: email|no_email|none, workEmail?, domain?, localPart?}`
pub async fn put_domain(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let mut d = load_draft(&state, &headers)?;
    let b: DomainBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {choice, workEmail?, domain?, localPart?}"))?;
    let before = dom(&d).clone();
    let old_mailbox = owner_mailbox(&d);
    let mut next = match b.choice.as_str() {
        "email" => {
            let raw = b.work_email.as_deref().map(str::trim).filter(|w| !w.is_empty()).unwrap_or(&d.email).to_string();
            let invalid = || unprocessable("invalid_work_email", "enter your work email at your company's domain, like you@yourcompany.com");
            let (email, local, domain) = parse_address(&raw).ok_or_else(invalid)?;
            if !admin::valid_local_part(&local) {
                return Err(unprocessable("invalid_local_part", "use the address without + tags or unusual characters (letters, numbers, dots, dashes, underscores)"));
            }
            if crate::operator_api::settings::has_entry(&state, "email", &email) {
                return Err(blocked());
            }
            if is_free_mail_for(&state, &domain) {
                return Err(unprocessable(
                    "free_mail",
                    "That's a personal address. Compact runs email on your company's own domain, so enter your work email, or choose \"I have a domain but no email yet\".",
                ));
            }
            let contested = check_workspace_domain(&state, &domain).await?;
            json!({"choice": "email", "workEmail": email, "domain": domain, "contested": contested})
        }
        "no_email" => {
            let domain = clean_domain_input(b.domain.as_deref().unwrap_or(""));
            let contested = check_workspace_domain(&state, &domain).await?;
            let local = b.local_part.as_deref().map(|l| l.trim().to_ascii_lowercase()).filter(|l| !l.is_empty())
                .unwrap_or_else(|| local_from_name(d.data["about"]["name"].as_str().unwrap_or("")));
            if !admin::valid_local_part(&local) {
                return Err(unprocessable("invalid_local_part", "use letters, numbers, dots, dashes or underscores for your address"));
            }
            if RESERVED_LOCALS.contains(&local.as_str()) {
                return Err(unprocessable("reserved_local_part", format!("{local}@ is kept for the system; choose another name")));
            }
            json!({"choice": "no_email", "domain": domain, "localPart": local, "contested": contested})
        }
        "none" => json!({"choice": "none"}),
        _ => return Err(unprocessable("choice_required", "tell us about your company's domain")),
    };
    // Keep proofs that still apply to the same address and domain.
    let same_domain = before["domain"] == next["domain"];
    if same_domain {
        if before["workEmail"] == next["workEmail"] {
            for k in ["workVerifiedAt", "workCode"] {
                if !before[k].is_null() {
                    next[k] = before[k].clone();
                }
            }
        }
        for k in ["dnsToken", "dnsProvenAt"] {
            if !before[k].is_null() {
                next[k] = before[k].clone();
            }
        }
    }
    if next["contested"].as_bool() == Some(true) && next["dnsToken"].is_null() {
        next["dnsToken"] = json!(domains_setup::new_verify_token());
    }
    d.data["domain"] = next;
    if owner_mailbox(&d) != old_mailbox && d.totp_sealed.is_some() {
        // Two-step sign-in is tied to the owner's address; set it up again for the new one.
        state.db.c().execute("UPDATE signup_drafts SET totp_sealed = NULL, totp_enabled = 0, recovery = NULL WHERE id = ?1", params![d.id]).map_err(db::internal)?;
    }
    save_data(&state, &d)?;
    Ok(Json(draft_json(&state, &load_draft(&state, &headers)?)))
}

/// `POST /api/v1/signup/domain/check`: look for the signup's ownership TXT record
/// (only for a domain someone else claimed without proof: the first to prove it wins).
pub async fn domain_check(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let mut d = load_draft(&state, &headers)?;
    let ip = security::peer(&headers);
    let domain = chosen_domain(&d);
    let result = async {
        if domain.is_empty() {
            return Err(unprocessable("domain_required", "choose your company's domain first"));
        }
        if !state.tenancy.windows.hit(&format!("dnsproof:{}", d.id), 60, HOUR, db::now()) {
            return Err(rate_limited());
        }
        let contested = check_workspace_domain(&state, &domain).await?;
        d.data["domain"]["contested"] = json!(contested);
        if !contested {
            save_data(&state, &d)?;
            return Ok("not_needed");
        }
        let token = match dom(&d)["dnsToken"].as_str() {
            Some(t) => t.to_string(),
            None => {
                let t = domains_setup::new_verify_token();
                d.data["domain"]["dnsToken"] = json!(t);
                t
            }
        };
        let status = domains_setup::txt_proof(&state, &domain, &token).await;
        if status == "ok" {
            d.data["domain"]["dnsProvenAt"] = json!(db::now());
        }
        save_data(&state, &d)?;
        Ok(status)
    }
    .await;
    security::record_in(&state, None, &d.email, "signup.domain_check", &domain, result.as_ref().map_or_else(|e| e.code, |s| *s), &ip);
    let status = result?;
    let mut v = draft_json(&state, &load_draft(&state, &headers)?);
    v["dnsStatus"] = json!(status);
    Ok(Json(v))
}

#[derive(Deserialize, Default)]
struct TargetBody {
    #[serde(default)]
    target: Option<String>,
    #[serde(default)]
    code: Option<String>,
}

fn target_of(body: &[u8]) -> Result<TargetBody, ApiError> {
    if body.iter().all(u8::is_ascii_whitespace) {
        return Ok(TargetBody::default());
    }
    serde_json::from_slice(body).map_err(|_| ApiError::bad_request("expected {target?, code?}"))
}

/// The second code of path a): to the work address when it is not the contact address.
async fn send_work_code(state: &AppState, d: &mut Draft, ip: &str) -> Result<&'static str, ApiError> {
    if !work_needed(d) {
        return Err(unprocessable("no_work_code", "your work address needs no separate code"));
    }
    if work_verified(d) {
        return Err(err(StatusCode::CONFLICT, "already_verified", "this address is already confirmed"));
    }
    let to = dom(d)["workEmail"].as_str().unwrap_or("").to_string();
    let now = db::now();
    let wc = dom(d)["workCode"].clone();
    if let Some(t) = wc["sentAt"].as_i64() {
        if now - t < RESEND_AFTER {
            return Err(err(StatusCode::TOO_MANY_REQUESTS, "resend_wait", format!("wait {} seconds before asking for another code", RESEND_AFTER - (now - t))));
        }
    }
    let sends = wc["sends"].as_i64().unwrap_or(0);
    if sends >= MAX_SENDS {
        return Err(err(StatusCode::TOO_MANY_REQUESTS, "too_many_codes", "too many codes for this signup; start again later"));
    }
    let key = limit_key(state, &to);
    let w = &state.tenancy.windows;
    if w.full(&format!("code-ip:{ip}"), 20, HOUR, now) || w.full(&format!("code-domain:{key}"), 10, HOUR, now) {
        return Err(rate_limited());
    }
    w.hit(&format!("code-ip:{ip}"), 20, HOUR, now);
    w.hit(&format!("code-domain:{key}"), 10, HOUR, now);
    let code = Zeroizing::new(format!("{:06}", rand::rngs::OsRng.gen_range(0..1_000_000u32)));
    d.data["domain"]["workCode"] = json!({
        "hash": sha256_hex(&format!("{}:work:{}", d.id, code.as_str())), "expires": now + CODE_TTL, "attempts": 0, "sentAt": now, "sends": sends + 1,
    });
    save_data(state, d)?;
    let name = d.data["about"]["name"].as_str().unwrap_or("");
    let text = format!(
        "Hello {name},\n\nYour Compact code for {to} is:\n\n    {code}\n\nIt works for 10 minutes. Entering it proves that this work address, and so its domain, is yours.\n\nIf you did not start creating a Compact workspace, ignore this email; nothing will be created.\n",
        code = code.as_str(),
    );
    system_mail(state, &to, &format!("{} is your Compact code", code.as_str()), &text, code.as_str()).await
}

fn verify_work_code(state: &AppState, d: &mut Draft, raw: &str) -> Result<(), ApiError> {
    if work_verified(d) {
        return Ok(());
    }
    let wc = dom(d)["workCode"].clone();
    let (Some(hash), Some(expires)) = (wc["hash"].as_str(), wc["expires"].as_i64()) else {
        return Err(unprocessable("no_code", "ask for a code first"));
    };
    let now = db::now();
    if now > expires {
        return Err(err(StatusCode::GONE, "code_expired", "that code has expired; send a new one"));
    }
    let attempts = wc["attempts"].as_i64().unwrap_or(0);
    if attempts >= CODE_ATTEMPTS {
        return Err(err(StatusCode::TOO_MANY_REQUESTS, "too_many_attempts", "too many wrong codes; send a new one"));
    }
    let code: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    let want = sha256_hex(&format!("{}:work:{}", d.id, code));
    if code.len() == 6 && bool::from(want.as_bytes().ct_eq(hash.as_bytes())) {
        d.data["domain"]["workVerifiedAt"] = json!(now);
        d.data["domain"]["workCode"] = Value::Null;
        return save_data(state, d);
    }
    d.data["domain"]["workCode"]["attempts"] = json!(attempts + 1);
    save_data(state, d)?;
    let left = (CODE_ATTEMPTS - attempts - 1).max(0);
    Err(ApiError::new(StatusCode::UNPROCESSABLE_ENTITY, "wrong_code", if left == 0 { "that code is not right; send a new one".to_string() } else { format!("that code is not right; {left} tries left") }))
}

/// `POST /api/v1/signup/code {target?: contact|work}`: send (or resend) a 6-digit code.
pub async fn send_code(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let mut d = load_draft(&state, &headers)?;
    let ip = security::peer(&headers);
    let target = target_of(&body)?.target.unwrap_or_default();
    if target == "work" {
        let result = if mode(&state) == SignupMode::Closed { Err(closed()) } else { send_work_code(&state, &mut d, &ip).await };
        let to = dom(&d)["workEmail"].as_str().unwrap_or("").to_string();
        security::record_in(&state, None, &d.email, "signup.code_sent", &to, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &ip);
        let delivery = result?;
        let mut v = draft_json(&state, &load_draft(&state, &headers)?);
        v["delivery"] = json!(delivery);
        v["expiresIn"] = json!(CODE_TTL);
        return Ok(Json(v));
    }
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
        let domain = limit_key(&state, &d.email);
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
            "Hello {name},\n\nYour Compact confirmation code is:\n\n    {code}\n\nIt works for 10 minutes. Enter it on the signup page to confirm that {email} is yours.\n\nIf you did not start creating a Compact workspace, ignore this email; nothing will be created.\n",
            code = code.as_str(),
            email = d.email
        );
        system_mail(&state, &d.email, &format!("{} is your Compact code", code.as_str()), &text, code.as_str()).await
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

/// `POST /api/v1/signup/verify {code, target?: contact|work}`
pub async fn verify(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let mut d = load_draft(&state, &headers)?;
    let tb = target_of(&body)?;
    let ip = security::peer(&headers);
    if tb.target.as_deref() == Some("work") {
        let result = verify_work_code(&state, &mut d, tb.code.as_deref().unwrap_or(""));
        let to = dom(&d)["workEmail"].as_str().unwrap_or("").to_string();
        security::record_in(&state, None, &d.email, "signup.verify_work", &to, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &ip);
        result?;
        return Ok(Json(draft_json(&state, &load_draft(&state, &headers)?)));
    }
    let b = CodeBody { code: tb.code.ok_or_else(|| ApiError::bad_request("expected {code}"))? };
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
    let label = owner_mailbox(&d).ok_or_else(|| unprocessable("domain_required", "choose your company's domain first"))?;
    let secret = crypto::new_secret();
    let sealed = k.seal(&label, &secret);
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET totp_sealed = ?2, totp_enabled = 0, recovery = NULL WHERE id = ?1", params![d.id, sealed])
        .map_err(db::internal)?;
    Ok(admin::no_store(StatusCode::OK, json!({"secret": crypto::base32(&secret), "otpauth": crypto::otpauth_uri(&label, &secret)})))
}

/// `POST /api/v1/signup/2fa/enable {code}` → `{recoveryCodes}` (shown once)
pub async fn twofa_enable(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    csrf(&method, &headers)?;
    let d = load_draft(&state, &headers)?;
    require_verified(&d)?;
    let k = keys(&state)?;
    let b: CodeBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {code}"))?;
    let sealed = d.totp_sealed.as_deref().ok_or_else(|| unprocessable("no_setup", "start two-step set-up first"))?;
    let label = owner_mailbox(&d).unwrap_or_else(|| d.email.clone());
    let secret = k.open(&label, sealed).ok_or_else(|| unprocessable("no_setup", "start two-step set-up again"))?;
    if crypto::verify_totp(&secret, b.code.trim(), db::now()).is_none() {
        return Err(unprocessable("invalid_code", "that code is not right; check the time on your phone and try the next one"));
    }
    let codes = crypto::new_recovery_codes();
    let hashes: Vec<String> = codes.iter().map(|c| k.recovery_hash(&label, c)).collect();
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
    let domain = chosen_domain(&d);
    security::record_in(&state, ws_id.as_deref(), &d.email, "signup.create", &domain, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &ip);
    let ws = result?;
    security::record_in(&state, Some(&ws.id), &ws.owner, "legal.accept", &format!("terms={TERMS_VERSION}; privacy={TERMS_VERSION}"), "ok", &ip);
    let creds = Credentials::new(ws.owner.clone(), secrecy::SecretString::from(password.to_string()));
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
    let email = owner_mailbox(d).ok_or_else(|| unprocessable("domain_required", "your workspace needs a domain; come back when you have one"))?;
    let domain = chosen_domain(d);
    if !accept || version != TERMS_VERSION {
        return Err(unprocessable("terms_required", "accept the Terms of Service and Privacy Policy to continue"));
    }
    if let Some(p) = password_problem(password, &email, security::DEFAULT_MIN_PASSWORD) {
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
    // Who holds the domain now (another signup may have finished or proven it meanwhile).
    let rival = match workspaces::claim_of(state, &domain)? {
        workspaces::Claim::Taken => return Err(domain_taken(&domain)),
        workspaces::Claim::Pending(w) => Some(w),
        workspaces::Claim::Free => {
            check_workspace_domain(state, &domain).await?;
            None
        }
    };
    if rival.is_some() && !dns_proven(d) {
        return Err(err(
            StatusCode::CONFLICT,
            "domain_contested",
            format!("someone else has claimed {domain} without proving it; add the DNS record to prove it is yours, and the first to prove it gets it"),
        ));
    }
    let proof = proof(d);
    if choice(d) == Some("email") && proof.is_none() {
        return Err(err(StatusCode::FORBIDDEN, "work_not_verified", "confirm your work address with its code, or prove the domain with a DNS record"));
    }
    if mode(state) == SignupMode::Invite {
        let code = d.data["invite"].as_str().unwrap_or("");
        if !consume_invite(state, code, &email)? {
            return Err(err(StatusCode::FORBIDDEN, "invalid_invite", "that invite code is not valid or was already used"));
        }
    }
    if let Some(w) = &rival {
        // The first to prove the domain wins: the unproven claim is released.
        release_claim(state, w, "claim_lost").await?;
    }
    let about = &d.data["about"];
    let name = about["name"].as_str().unwrap_or("").to_string();
    let mut profile = company.clone();
    profile["ownerTitle"] = about["title"].clone();
    profile["ownerPhone"] = about["phone"].clone();
    profile["domainChoice"] = json!(choice(d));
    let ws_name = Some(ws_name.trim()).filter(|n| !n.is_empty() && n.chars().count() <= 80).map(str::to_string).unwrap_or_else(|| company["companyName"].as_str().unwrap_or(&domain).to_string());
    let now = db::now();
    let claim_until = proof.is_none().then_some(now + workspaces::CLAIM_DAYS * 86_400);
    let ws = workspaces::create(
        &state.db,
        workspaces::NewWorkspace {
            name: &ws_name, primary_domain: &domain, owner: &email, source: "signup", profile, onboarding: json!({"steps": {}}),
            domain_proof: proof, claim_expires_at: claim_until, contact_email: Some(&d.email),
        },
        now,
    )?;
    // A DNS proof made before the workspace existed keeps its record valid.
    let token = dom(d)["dnsToken"].as_str().filter(|_| proof == Some("dns")).map(str::to_string);
    let row = match domains_setup::register_with(state, &domain, &email, &domain, token).await {
        Ok(r) => r,
        Err(e) => {
            let _ = workspaces::delete(&state.db, &ws.id);
            return Err(e);
        }
    };
    if proof == Some("dns") {
        state.db.c().execute("UPDATE workspace_domains SET verified_at = COALESCE(verified_at, ?2) WHERE domain = ?1", params![domain, now]).map_err(db::internal)?;
        state.domain_cache.invalidate();
    }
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
    set_contact(&state.db, &email, &d.email, &ws.id, now)?;
    if d.totp_enabled {
        if let Some(sealed) = &d.totp_sealed {
            state.db.mfa_begin(&email, sealed, now)?;
            state.db.mfa_accept_step(&email, crypto::step_of(now), true, now)?;
            let hashes: Vec<String> = d.recovery.as_deref().and_then(|r| serde_json::from_str(r).ok()).unwrap_or_default();
            state.db.set_recovery_codes(&email, &hashes)?;
            security::record_in(state, Some(&ws.id), &email, "account.2fa_enable", &email, "ok", ip);
        }
    }
    if d.totp_enabled || claim_until.is_some() {
        // Two-step sign-in, or a pending domain: the password works only through the gateway.
        if let Err(e) = security::sync_credentials(state, &email).await {
            tracing::warn!(error = %e.message, "could not restrict the new owner's password to the gateway");
        }
    }
    security::record_in(state, Some(&ws.id), &email, if proof.is_some() { "domain.proven" } else { "domain.claim" }, &domain, proof.unwrap_or("pending"), ip);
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

/// Remove a domain and every mailbox on it from Stalwart, and its rows here.
pub(crate) async fn remove_domain_data(state: &AppState, domain: &str) {
    undo_domain(state, domain).await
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

/* ---------------- contact addresses, claims ---------------- */

/// Remember the address an owner signed up with (recovery, and a second way to sign in).
pub fn set_contact(db: &db::Db, mailbox: &str, contact: &str, ws: &str, now: i64) -> Result<(), ApiError> {
    db.c()
        .execute(
            "INSERT INTO account_contacts (email, contact, workspace_id, created_at) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (email) DO UPDATE SET contact = excluded.contact, workspace_id = excluded.workspace_id",
            params![mailbox, contact.trim().to_ascii_lowercase(), ws, now],
        )
        .map(|_| ())
        .map_err(db::internal)
}

/// The contact address of a mailbox, if it has one.
pub fn contact_of(db: &db::Db, mailbox: &str) -> Option<String> {
    db.c().query_row("SELECT contact FROM account_contacts WHERE email = ?1", params![mailbox], |r| r.get(0)).optional().ok().flatten()
}

/// Sign-in accepts an owner's contact address in place of their mailbox
/// address, when it names exactly one mailbox and is not itself on a domain
/// hosted here (a real mailbox always wins).
pub fn resolve_sign_in(state: &AppState, raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    let domain = domain_part(&lower);
    if domain.is_empty() || matches!(workspaces::by_domain(state, domain), Ok(Some(_))) {
        return raw.trim().to_string();
    }
    let found: Vec<String> = {
        let c = state.db.c();
        let Ok(mut st) = c.prepare("SELECT email FROM account_contacts WHERE contact = ?1 LIMIT 2") else { return raw.trim().to_string() };
        st.query_map(params![lower], |r| r.get::<_, String>(0)).map(|it| it.filter_map(Result::ok).collect()).unwrap_or_default()
    };
    match found.as_slice() {
        [one] => one.clone(),
        _ => raw.trim().to_string(),
    }
}

/// Remove a workspace whose unproven claim lost to someone who proved the
/// domain (its people, mailboxes, domain and records), and tell its owner.
pub async fn release_claim(state: &AppState, ws: &workspaces::Workspace, why: &str) -> Result<(), ApiError> {
    let domain = ws.primary_domain.clone();
    for s in state.sessions.list(|e| admin::domain_of(e) == domain) {
        state.sessions.remove_handle(&s.handle, |_| true);
    }
    undo_domain(state, &domain).await;
    {
        let c = state.db.c();
        c.execute("DELETE FROM account_contacts WHERE workspace_id = ?1", params![ws.id]).map_err(db::internal)?;
        c.execute("DELETE FROM team_invites WHERE workspace_id = ?1", params![ws.id]).map_err(db::internal)?;
    }
    workspaces::delete(&state.db, &ws.id)?;
    state.directory.invalidate(&domain);
    security::record_in(state, Some(&ws.id), "system", &format!("domain.{why}"), &domain, "ok", "");
    if let Some(to) = &ws.contact_email {
        let text = format!(
            "Hello,\n\nSomeone proved that they control {domain} by publishing its Compact ownership record before your workspace did, so the domain is now theirs.\n\nYour pending workspace \"{name}\" on {domain} has been removed. If {domain} is yours, check who manages its DNS, then sign up again.\n",
            name = ws.name
        );
        if let Err(e) = system_mail(state, to, &format!("Your Compact claim on {domain} was released"), &text, "").await {
            tracing::warn!(error = %e.message, "could not tell the owner their claim was released");
        }
    }
    tracing::info!(workspace = %ws.id, %domain, why, "released an unproven domain claim");
    Ok(())
}

/// Close workspaces whose unproven domain claim lapsed (hourly). Their data is
/// kept: if the ownership record shows up later the domain check reopens them,
/// and operators can extend the claim. Returns how many were closed.
pub async fn expire_claims(state: &AppState, now: i64) -> usize {
    let ids: Vec<String> = {
        let c = state.db.c();
        let Ok(mut st) = c.prepare("SELECT id FROM workspaces WHERE domain_proof IS NULL AND claim_expires_at IS NOT NULL AND claim_expires_at <= ?1 AND status = 'active'") else {
            return 0;
        };
        st.query_map(params![now], |r| r.get::<_, String>(0)).map(|it| it.filter_map(Result::ok).collect()).unwrap_or_default()
    };
    let mut n = 0;
    for id in ids {
        let Ok(Some(ws)) = workspaces::get(&state.db, &id) else { continue };
        if workspaces::set_status(&state.db, &id, "suspended", workspaces::CLAIM_EXPIRED_BY, now).is_err() {
            continue;
        }
        n += 1;
        let domains = domains_setup::workspace_domains(state, &ws.primary_domain);
        for s in state.sessions.list(|e| domains.iter().any(|d| d == admin::domain_of(e))) {
            state.sessions.remove_handle(&s.handle, |_| true);
        }
        security::record_in(state, Some(&id), "system", "domain.claim_expired", &ws.primary_domain, "ok", "");
        if let Some(to) = &ws.contact_email {
            let text = format!(
                "Hello,\n\nYour Compact workspace \"{name}\" was waiting for proof that you control {d}, and the {days} days to add the ownership record have passed, so the workspace is closed for now. Nothing in it has been deleted.\n\nTo reopen it, publish the TXT record shown in your domain step (name _fllare-verify.{d}); Compact keeps checking and reopens the workspace when it appears. Or reply to Compact support.\n",
                name = ws.name,
                d = ws.primary_domain,
                days = workspaces::CLAIM_DAYS,
            );
            if let Err(e) = system_mail(state, to, &format!("Your Compact claim on {} has expired", ws.primary_domain), &text, "").await {
                tracing::warn!(error = %e.message, "could not tell the owner their claim expired");
            }
        }
    }
    n
}

/* ---------------- resuming a signup ---------------- */

/// `POST /api/v1/signup/resume-link`: email a link that continues this signup (on any device).
pub async fn resume_link(State(state): State<AppState>, method: Method, headers: HeaderMap) -> Result<Json<Value>, ApiError> {
    csrf(&method, &headers)?;
    let d = load_draft(&state, &headers)?;
    let ip = security::peer(&headers);
    let result = async {
        let now = db::now();
        let w = &state.tenancy.windows;
        if w.full(&format!("resume:{}", d.id), 3, HOUR, now) || w.full(&format!("resume-ip:{ip}"), 10, HOUR, now) {
            return Err(rate_limited());
        }
        w.hit(&format!("resume:{}", d.id), 3, HOUR, now);
        w.hit(&format!("resume-ip:{ip}"), 10, HOUR, now);
        let token = new_token();
        state
            .db
            .c()
            .execute("UPDATE signup_drafts SET resume_hash = ?2, resume_expires = ?3 WHERE id = ?1", params![d.id, sha256_hex(&token), now + RESUME_TTL])
            .map_err(db::internal)?;
        let link = format!("{}/signup#resume={token}", base_url(&state, &headers));
        let name = d.data["about"]["name"].as_str().unwrap_or("");
        let text = format!(
            "Hello {name},\n\nYour Compact signup is saved. When you're ready, continue where you left off:\n\n{link}\n\nThe link works for 7 days and only once; you can always ask for a new one. If you didn't start a Compact signup, ignore this email.\n"
        );
        system_mail(&state, &d.email, "Continue setting up Compact", &text, &link).await
    }
    .await;
    security::record_in(&state, None, &d.email, "signup.resume_link", &d.email, result.as_ref().map_or_else(|e| e.code, |_| "ok"), &ip);
    let delivery = result?;
    Ok(Json(json!({"delivery": delivery, "sentTo": d.email})))
}

#[derive(Deserialize)]
struct ResumeBody {
    token: String,
}

/// `POST /api/v1/signup/resume {token}` → `{token, draft}`: a fresh draft token
/// for this browser (the link works once; the old browser's token stops working).
pub async fn resume(State(state): State<AppState>, method: Method, headers: HeaderMap, body: Bytes) -> Result<Response, ApiError> {
    csrf(&method, &headers)?;
    let b: ResumeBody = serde_json::from_slice(&body).map_err(|_| ApiError::bad_request("expected {token}"))?;
    let ip = security::peer(&headers);
    let now = db::now();
    if state.tenancy.windows.full(&format!("resume-try:{ip}"), 20, HOUR, now) {
        return Err(rate_limited());
    }
    let bad = || err(StatusCode::NOT_FOUND, "invalid_resume", "this link has expired or was already used; ask for a new one, or start again");
    let h = sha256_hex(b.token.trim());
    let row: Option<(String, i64, Option<i64>, i64)> = state
        .db
        .c()
        .query_row("SELECT id, COALESCE(resume_expires, 0), completed_at, created_at FROM signup_drafts WHERE resume_hash = ?1", params![h], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .optional()
        .map_err(db::internal)?;
    let Some((id, expires, completed, created)) = row else {
        state.tenancy.windows.hit(&format!("resume-try:{ip}"), 20, HOUR, now);
        return Err(bad());
    };
    if completed.is_some() {
        return Err(err(StatusCode::CONFLICT, "signup_complete", "this workspace has been created; sign in"));
    }
    if expires < now || now - created > DRAFT_TTL {
        return Err(bad());
    }
    let token = new_token();
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET id = ?2, resume_hash = NULL, resume_expires = NULL, updated_at = ?3 WHERE id = ?1", params![id, sha256_hex(&token), now])
        .map_err(db::internal)?;
    let mut hm = HeaderMap::new();
    hm.insert(TOKEN_HEADER, token.parse().map_err(|_| ApiError::bad_request("token"))?);
    let d = load_draft(&state, &hm)?;
    security::record_in(&state, None, &d.email, "signup.resume", &d.email, "ok", &ip);
    Ok(admin::no_store(StatusCode::OK, json!({"token": token, "draft": draft_json(&state, &d)})))
}

/* ---------------- for the support assistant ---------------- */

/// A person in the middle of signing up, as the support assistant knows them
/// (identified by their signup token, like every signup route).
pub struct Visitor {
    pub draft_id: String,
    pub email: String,
    pub name: String,
    /// Where they are: step, whether the address is confirmed, whether a code went out.
    pub summary: Value,
}

fn visitor_of(state: &AppState, d: &Draft) -> Visitor {
    let j = draft_json(state, d);
    Visitor {
        draft_id: d.id.clone(),
        email: d.email.clone(),
        name: d.data["about"]["name"].as_str().unwrap_or("").to_string(),
        summary: json!({
            "step": j["step"], "verified": j["verified"], "codeSent": j["codeSent"], "resendIn": j["resendIn"], "sendsLeft": j["sendsLeft"],
            "domainChoice": j["domainChoice"], "companyGiven": d.data.get("company").is_some(), "workAddressNeedsCode": j["work"]["needed"],
        }),
    }
}

/// The visitor behind the `x-fllare-signup` header (404 `signup_expired` otherwise).
pub fn visitor(state: &AppState, headers: &HeaderMap) -> Result<Visitor, ApiError> {
    load_draft(state, headers).map(|d| visitor_of(state, &d))
}

/// The visitor of a stored draft id, if the draft still exists and is not finished.
pub fn visitor_by_id(state: &AppState, id: &str) -> Result<Option<Visitor>, ApiError> {
    let d = state.db.c().query_row(&format!("SELECT {DCOLS} FROM signup_drafts WHERE id = ?1"), params![id], draft_of).optional().map_err(db::internal)?;
    Ok(d.filter(|d| d.completed_at.is_none()).map(|d| visitor_of(state, &d)))
}

/* ---------------- for the Operator API ---------------- */

/// Where links in system emails point when there is no browser request to
/// learn it from (`FLLARE_PUBLIC_URL`, else the gateway's own address).
pub fn public_base(state: &AppState) -> String {
    state.tenancy.settings.public_url.clone().unwrap_or_else(|| format!("http://{}", state.config.bind))
}

/// Every signup attempt as operators see it (newest first). The IP address
/// is kept for abuse handling and never returned.
pub fn operator_rows(state: &AppState) -> Result<Vec<Value>, ApiError> {
    let drafts: Vec<(Draft, i64)> = {
        let c = state.db.c();
        let mut st = c.prepare(&format!("SELECT {DCOLS}, updated_at, workspace_id FROM signup_drafts ORDER BY created_at DESC LIMIT 5000")).map_err(db::internal)?;
        let it = st.query_map([], |r| Ok((draft_of(r)?, r.get::<_, i64>(14)?, r.get::<_, Option<String>>(15)?))).map_err(db::internal)?;
        it.filter_map(Result::ok).map(|(mut d, u, w)| {
            d.data["_workspace"] = json!(w);
            (d, u)
        }).collect()
    };
    let now = db::now();
    Ok(drafts
        .into_iter()
        .map(|(d, updated)| {
            let waitlist = d.data["waitlist"].as_bool().unwrap_or(false);
            let status = if d.completed_at.is_some() {
                "completed"
            } else if waitlist {
                if d.data["approvedAt"].is_i64() { "approved" } else { "waitlist" }
            } else if now - d.created_at > DRAFT_TTL {
                "expired"
            } else if now - updated > 48 * 3600 {
                "abandoned"
            } else {
                "in_progress"
            };
            let step = if d.completed_at.is_some() {
                "created".to_string()
            } else if waitlist {
                "waitlist".to_string()
            } else {
                draft_json(state, &d)["step"].as_str().unwrap_or("company").to_string()
            };
            let about = &d.data["about"];
            json!({
                "id": d.id, "status": status, "step": step,
                "contact": d.email, "name": about["name"], "title": about["title"], "phone": about["phone"],
                "company": d.data.get("company").cloned().unwrap_or(Value::Null),
                "domainChoice": choice(&d), "domain": Some(chosen_domain(&d)).filter(|x| !x.is_empty()), "mailbox": owner_mailbox(&d),
                "contested": contested(&d), "proof": proof(&d),
                "verified": d.verified_at.is_some(), "verifiedTs": d.verified_at,
                "inviteCode": d.data["invite"].as_str().map(|c| format!("…{}", &c[c.len().saturating_sub(4)..])),
                "createdAt": crate::audit::format_utc(d.created_at.max(0) as u64), "createdTs": d.created_at,
                "lastActivityAt": crate::audit::format_utc(updated.max(0) as u64),
                "completedAt": d.completed_at.map(|t| crate::audit::format_utc(t.max(0) as u64)),
                "workspaceId": d.data["_workspace"],
            })
        })
        .collect())
}

/// Email the person of signup `id` (the draft id) a fresh link to continue it.
pub async fn email_resume_link(state: &AppState, id: &str) -> Result<&'static str, ApiError> {
    let (email, data): (String, String) = state
        .db
        .c()
        .query_row("SELECT email, data FROM signup_drafts WHERE id = ?1 AND completed_at IS NULL", params![id], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(db::internal)?
        .ok_or_else(|| err(StatusCode::NOT_FOUND, "not_found", "no such signup in progress"))?;
    let token = new_token();
    let now = db::now();
    // A resumed draft starts its 30 days again.
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET resume_hash = ?2, resume_expires = ?3, created_at = MAX(created_at, ?4) WHERE id = ?1", params![id, sha256_hex(&token), now + RESUME_TTL, now - DRAFT_TTL + RESUME_TTL])
        .map_err(db::internal)?;
    let name = serde_json::from_str::<Value>(&data).ok().and_then(|v| v["about"]["name"].as_str().map(str::to_string)).unwrap_or_default();
    let link = format!("{}/signup#resume={token}", public_base(state));
    let text = format!("Hello {name},\n\nYour Compact signup is saved. Continue where you left off:\n\n{link}\n\nThe link works for 7 days and only once. If you didn't start a Compact signup, ignore this email.\n");
    system_mail(state, &email, "Continue setting up Compact", &text, &link).await
}

/// Mark a waitlist request approved (its invite code was emailed).
pub fn mark_approved(state: &AppState, id: &str) -> Result<(), ApiError> {
    state
        .db
        .c()
        .execute("UPDATE signup_drafts SET data = json_set(data, '$.approvedAt', ?2), updated_at = ?2 WHERE id = ?1", params![id, db::now()])
        .map(|_| ())
        .map_err(db::internal)
}

/// A 7-day link that lets `email` choose a new password and sign in (the join flow).
pub fn password_link(state: &AppState, ws: &str, email: &str, by: &str) -> Result<String, ApiError> {
    new_invite(state, ws, email, by, &public_base(state))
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
    if ws.domain_pending() {
        let e = workspaces::domain_unproven("you can invite people");
        admin::audit(&state, &admin, "user.invite", &ws.primary_domain, Err(&e));
        return Err(e);
    }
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
                "Hello{n},\n\n{who} has set up a Compact account for you: {email}.\n\nChoose your password and sign in here (the link works for 7 days):\n\n{link}\n\nCompact is {ws}'s new email, calendar and files.\n",
                n = name.as_deref().map(|n| format!(" {n}")).unwrap_or_default(),
                who = admin.email,
                ws = ws.name,
            );
            let delivery = match system_mail(&state, &email, &format!("{} invited you to Compact", ws.name), &text, &link).await {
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
    if ws.blocked() {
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
    if ws.blocked() {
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
