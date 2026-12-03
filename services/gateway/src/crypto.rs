//! Two-step sign-in primitives: TOTP (RFC 6238, SHA-1, 6 digits, 30 s),
//! encryption of TOTP secrets at rest, and recovery codes.
//!
//! - Secrets are sealed with ChaCha20-Poly1305 under a key derived from
//!   `FLLARE_SECRET_KEY` (HMAC-SHA256 with a fixed label), with a fresh random
//!   nonce per secret and the user's email as associated data, so a sealed
//!   secret cannot be moved to another account row.
//! - Codes are compared in constant time. Replay protection is the caller's
//!   job: `verify_totp` returns the matched time step, which must be greater
//!   than the last accepted one.
//! - Recovery codes are stored as HMAC-SHA256(key, code), never in clear.

use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    ChaCha20Poly1305, Key, Nonce,
};
use hmac::{Hmac, Mac};
use rand::{rngs::OsRng, seq::SliceRandom, RngCore};
use sha1::Sha1;
use sha2::Sha256;
use subtle::ConstantTimeEq;
use zeroize::Zeroizing;

pub const STEP_SECS: i64 = 30;
pub const DIGITS: u32 = 6;
/// Accept the previous, current and next step (clock drift of ±30 s).
pub const DRIFT_STEPS: i64 = 1;
pub const SECRET_BYTES: usize = 20;
pub const RECOVERY_CODES: usize = 10;
/// Unambiguous lower-case alphabet for recovery codes (no 0 o 1 l i).
pub const RECOVERY_ALPHABET: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";

/// The derived keys for one server secret.
#[derive(Clone)]
pub struct Keys {
    seal: Zeroizing<[u8; 32]>,
    mac: Zeroizing<[u8; 32]>,
}

fn derive(secret: &[u8], label: &[u8]) -> Zeroizing<[u8; 32]> {
    let mut m = <Hmac<Sha256> as Mac>::new_from_slice(secret).expect("HMAC takes any key length");
    m.update(label);
    let mut out = Zeroizing::new([0u8; 32]);
    out.copy_from_slice(&m.finalize().into_bytes());
    out
}

impl Keys {
    /// Derive from `FLLARE_SECRET_KEY` (any string; 32+ random bytes in hex
    /// recommended). Empty input is refused.
    pub fn from_secret(secret: &str) -> Option<Self> {
        let s = secret.trim();
        if s.len() < 16 {
            return None;
        }
        Some(Self { seal: derive(s.as_bytes(), b"fllare/totp-seal/v1"), mac: derive(s.as_bytes(), b"fllare/recovery-mac/v1") })
    }

    /// Encrypt `plain` for `email`: 12-byte nonce || ciphertext+tag.
    pub fn seal(&self, email: &str, plain: &[u8]) -> Vec<u8> {
        let cipher = ChaCha20Poly1305::new(Key::from_slice(self.seal.as_ref()));
        let mut nonce = [0u8; 12];
        OsRng.fill_bytes(&mut nonce);
        let ct = cipher
            .encrypt(Nonce::from_slice(&nonce), Payload { msg: plain, aad: email.as_bytes() })
            .expect("encryption cannot fail for in-memory buffers");
        let mut out = nonce.to_vec();
        out.extend_from_slice(&ct);
        out
    }

    /// Decrypt what `seal` produced for the same email. `None` if tampered,
    /// moved to another account, or sealed under another key.
    pub fn open(&self, email: &str, sealed: &[u8]) -> Option<Zeroizing<Vec<u8>>> {
        if sealed.len() < 12 + 16 {
            return None;
        }
        let cipher = ChaCha20Poly1305::new(Key::from_slice(self.seal.as_ref()));
        let (nonce, ct) = sealed.split_at(12);
        cipher.decrypt(Nonce::from_slice(nonce), Payload { msg: ct, aad: email.as_bytes() }).ok().map(Zeroizing::new)
    }

    /// A keyed tag for `data` under a purpose `label` (hex, `len` characters): reply tokens and other signed ids.
    pub fn tag(&self, label: &str, data: &str, len: usize) -> String {
        let mut m = <Hmac<Sha256> as Mac>::new_from_slice(self.mac.as_ref()).expect("HMAC takes any key length");
        m.update(label.as_bytes());
        m.update(b"\0");
        m.update(data.as_bytes());
        hex(&m.finalize().into_bytes()).chars().take(len).collect()
    }

    /// Keyed hash of a recovery code (normalised), hex.
    pub fn recovery_hash(&self, email: &str, code: &str) -> String {
        let mut m = <Hmac<Sha256> as Mac>::new_from_slice(self.mac.as_ref()).expect("HMAC takes any key length");
        m.update(email.as_bytes());
        m.update(b"\0");
        m.update(normalise_recovery(code).as_bytes());
        hex(&m.finalize().into_bytes())
    }
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// Recovery codes are typed as `abcd-efgh`; case, spaces and dashes do not matter.
pub fn normalise_recovery(code: &str) -> String {
    code.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_lowercase()).collect()
}

/// `RECOVERY_CODES` fresh codes, each `xxxx-xxxx` (about 39 bits each).
pub fn new_recovery_codes() -> Vec<String> {
    let mut rng = OsRng;
    (0..RECOVERY_CODES)
        .map(|_| {
            let s: String = (0..8).map(|_| *RECOVERY_ALPHABET.choose(&mut rng).expect("non-empty") as char).collect();
            format!("{}-{}", &s[..4], &s[4..])
        })
        .collect()
}

/// A new random TOTP secret.
pub fn new_secret() -> Zeroizing<Vec<u8>> {
    let mut s = Zeroizing::new(vec![0u8; SECRET_BYTES]);
    OsRng.fill_bytes(&mut s);
    s
}

const B32: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/// RFC 4648 base32 without padding (what authenticator apps expect).
pub fn base32(data: &[u8]) -> String {
    let mut out = String::new();
    let (mut buf, mut bits) = (0u32, 0u32);
    for &b in data {
        buf = (buf << 8) | u32::from(b);
        bits += 8;
        while bits >= 5 {
            out.push(B32[((buf >> (bits - 5)) & 31) as usize] as char);
            bits -= 5;
        }
    }
    if bits > 0 {
        out.push(B32[((buf << (5 - bits)) & 31) as usize] as char);
    }
    out
}

fn pct(s: &str) -> String {
    s.bytes()
        .map(|b| if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'@') { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

/// `otpauth://totp/Compact:<email>?secret=…&issuer=Compact&…` for the QR code.
pub fn otpauth_uri(email: &str, secret: &[u8]) -> String {
    format!(
        "otpauth://totp/Compact:{}?secret={}&issuer=Compact&algorithm=SHA1&digits={DIGITS}&period={STEP_SECS}",
        pct(email),
        base32(secret)
    )
}

/// The TOTP code for one time step.
pub fn totp_at(secret: &[u8], step: i64) -> u32 {
    let mut m = <Hmac<Sha1> as Mac>::new_from_slice(secret).expect("HMAC takes any key length");
    m.update(&(step as u64).to_be_bytes());
    let h = m.finalize().into_bytes();
    let off = (h[h.len() - 1] & 0x0f) as usize;
    let bin = (u32::from(h[off]) & 0x7f) << 24 | u32::from(h[off + 1]) << 16 | u32::from(h[off + 2]) << 8 | u32::from(h[off + 3]);
    bin % 10u32.pow(DIGITS)
}

pub fn step_of(unix: i64) -> i64 {
    unix.div_euclid(STEP_SECS)
}

/// The time step a 6-digit `code` matches around `now` (±1 step), checked in
/// constant time across every candidate. `None` if it matches none or is
/// malformed.
pub fn verify_totp(secret: &[u8], code: &str, now: i64) -> Option<i64> {
    let code: String = code.chars().filter(|c| !c.is_whitespace()).collect();
    if code.len() != DIGITS as usize || !code.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let now_step = step_of(now);
    let mut found = None;
    for step in (now_step - DRIFT_STEPS)..=(now_step + DRIFT_STEPS) {
        let want = format!("{:0width$}", totp_at(secret, step), width = DIGITS as usize);
        if bool::from(want.as_bytes().ct_eq(code.as_bytes())) && found.is_none() {
            found = Some(step);
        }
    }
    found
}

/// Constant-time equality of two hex digests.
pub fn digest_eq(a: &str, b: &str) -> bool {
    a.len() == b.len() && bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rfc6238_sha1_vectors() {
        // RFC 6238 appendix B, SHA-1 seed "12345678901234567890", 8 digits truncated to 6.
        let secret = b"12345678901234567890";
        for (t, want8) in [(59i64, 94287082u32), (1111111109, 7081804), (1111111111, 14050471), (1234567890, 89005924), (2000000000, 69279037)] {
            assert_eq!(totp_at(secret, step_of(t)), want8 % 1_000_000, "t={t}");
        }
    }

    #[test]
    fn verify_accepts_drift_and_rejects_junk() {
        let s = b"12345678901234567890";
        let now = 1_111_111_111;
        let code = |step| format!("{:06}", totp_at(s, step));
        assert_eq!(verify_totp(s, &code(step_of(now)), now), Some(step_of(now)));
        assert_eq!(verify_totp(s, &code(step_of(now) - 1), now), Some(step_of(now) - 1));
        assert_eq!(verify_totp(s, &code(step_of(now) + 1), now), Some(step_of(now) + 1));
        assert_eq!(verify_totp(s, &code(step_of(now) - 2), now), None);
        assert_eq!(verify_totp(s, "12345", now), None);
        assert_eq!(verify_totp(s, "abcdef", now), None);
        let spaced = format!("{} {}", &code(step_of(now))[..3], &code(step_of(now))[3..]);
        assert!(verify_totp(s, &spaced, now).is_some());
    }

    #[test]
    fn base32_matches_rfc4648() {
        assert_eq!(base32(b""), "");
        assert_eq!(base32(b"f"), "MY");
        assert_eq!(base32(b"foobar"), "MZXW6YTBOI");
        assert_eq!(base32(b"12345678901234567890"), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    }

    #[test]
    fn otpauth_uri_shape() {
        let u = otpauth_uri("kwame@fllare.test", b"12345678901234567890");
        assert_eq!(u, "otpauth://totp/Compact:kwame@fllare.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Compact&algorithm=SHA1&digits=6&period=30");
    }

    #[test]
    fn sealing_round_trips_and_binds_to_email() {
        let k = Keys::from_secret("0123456789abcdef0123456789abcdef").unwrap();
        let sealed = k.seal("a@x", b"secret!");
        assert_ne!(&sealed[12..], b"secret!");
        assert_eq!(k.open("a@x", &sealed).unwrap().as_slice(), b"secret!");
        assert!(k.open("b@x", &sealed).is_none(), "moved to another account");
        let other = Keys::from_secret("another-key-another-key-another").unwrap();
        assert!(other.open("a@x", &sealed).is_none(), "other server key");
        let mut bad = sealed.clone();
        bad[20] ^= 1;
        assert!(k.open("a@x", &bad).is_none(), "tampered");
        assert_ne!(k.seal("a@x", b"s"), k.seal("a@x", b"s"), "fresh nonce each time");
        assert!(Keys::from_secret("short").is_none());
    }

    #[test]
    fn recovery_codes_are_hashed_and_normalised() {
        let k = Keys::from_secret("0123456789abcdef0123456789abcdef").unwrap();
        let codes = new_recovery_codes();
        assert_eq!(codes.len(), RECOVERY_CODES);
        for c in &codes {
            assert_eq!(c.len(), 9);
            assert_eq!(&c[4..5], "-");
        }
        let h = k.recovery_hash("a@x", &codes[0]);
        assert_eq!(h.len(), 64);
        assert!(!h.contains(&normalise_recovery(&codes[0])));
        assert!(digest_eq(&h, &k.recovery_hash("a@x", &codes[0].to_uppercase().replace('-', " "))));
        assert!(!digest_eq(&h, &k.recovery_hash("b@x", &codes[0])));
    }
}
