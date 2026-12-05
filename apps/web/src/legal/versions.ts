// One place for the versions of Compact's legal documents.
//
// Signup sends the Terms version back to the gateway (`POST /api/v1/signup/create {termsVersion}`), which
// accepts only its own `TERMS_VERSION` (services/gateway/src/signup.rs) and records
// `legal.accept terms=<v>; privacy=<v>` in the security log. The Terms and the Privacy Policy therefore share
// that version, and `versions.test.ts` fails if this file and the gateway drift apart. When counsel signs off
// a new text, change both together.

/** Accepted at signup; must equal `TERMS_VERSION` in services/gateway/src/signup.rs. */
export const TERMS_VERSION = "2026-12-01-draft"

/** The date shown as "Last updated" on every policy (ISO, rendered without a locale-specific format). */
export const LEGAL_UPDATED = "2026-12-01"

export type LegalDocId = "terms" | "privacy" | "cookies" | "acceptable-use" | "dpa" | "subprocessors" | "security" | "contact"

/** Each document's version. Terms and Privacy are accepted together at signup, so they move together. */
export const LEGAL_VERSIONS: Record<LegalDocId, string> = {
  terms: TERMS_VERSION,
  privacy: TERMS_VERSION,
  cookies: TERMS_VERSION,
  "acceptable-use": TERMS_VERSION,
  dpa: TERMS_VERSION,
  subprocessors: TERMS_VERSION,
  security: TERMS_VERSION,
  contact: TERMS_VERSION,
}

/** Where people write to. The founder confirms these mailboxes exist before launch. */
export const SUPPORT_EMAIL = "support@runcompact.com"
export const PRIVACY_EMAIL = "privacy@runcompact.com"
export const LEGAL_EMAIL = "legal@runcompact.com"
export const SECURITY_EMAIL = "security@runcompact.com"
