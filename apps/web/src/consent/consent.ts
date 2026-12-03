// Cookie and device-storage consent: what Compact stores, the person's choice, and keeping that choice.
//
// What is true today (keep this list honest when anything changes, and bump CONSENT_VERSION when a new
// purpose is added so everyone is asked again):
// - Strictly necessary, always on: the `fllare_session` cookie (keeps you signed in; HttpOnly, SameSite=Strict),
//   the `fllare_sso` cookie (only during a single sign-on round trip, up to 10 minutes), the signup draft token,
//   the "signed in before" hint and this consent record. CSRF protection uses a request header, not a cookie.
// - Preferences, optional: appearance and layout choices remembered on this device (theme, mail layout,
//   calendar view and density, time format, week start, admin sidebar, help prompts you dismissed). Turned off,
//   Compact still works and honours those choices, but forgets them on this device when the tab closes.
// - Analytics: Compact uses no analytics, advertising or third-party trackers, so there is nothing to allow.
//
// The choice lives in localStorage (first party, never sent with requests) and, for a signed-in person, in the
// account's preferences (`PUT /api/v1/prefs/consent`) so it follows them to other devices.
import { LEGAL_VERSIONS } from "@/legal/versions"

/** Bump when the purposes change; older choices are then asked for again. */
export const CONSENT_VERSION = 1
export const CONSENT_KEY = "fllare.consent"
/** Window events: open the cookie settings from anywhere, and announce a saved choice. */
export const OPEN_COOKIE_SETTINGS = "fllare:cookie-settings"
export const CONSENT_CHANGED = "fllare:consent-changed"

export interface Consent {
  /** CONSENT_VERSION when the choice was made. */
  v: number
  necessary: true
  preferences: boolean
  /** Always false: there is no analytics to allow. Kept so a future version can ask explicitly. */
  analytics: false
  /** ISO time of the choice. */
  at: string
  /** The Cookie Policy version shown when the choice was made. */
  policy: string
}

/** Device keys that only remember preferences (cleared when Preferences is off). */
export const PREFERENCE_KEYS = [
  "fllare.theme", "fllare.layout", "fllare.cal.view", "fllare.cal.density", "fllare.timeFormat", "fllare.weekStart",
  "fllare.admin.nav", "fllare.help.muted",
] as const

/** Cookies and storage we actually set, for the banner and the Cookie Policy. */
export const STORAGE_INVENTORY: { name: string; kind: "Cookie" | "Local storage"; category: "necessary" | "preferences"; purpose: string; lifetime: string }[] = [
  { name: "fllare_session", kind: "Cookie", category: "necessary", purpose: "Keeps you signed in. HttpOnly and SameSite=Strict, so scripts and other sites can’t read or send it.", lifetime: "Until you sign out; at most 7 days, or 8 hours idle" },
  { name: "fllare_sso", kind: "Cookie", category: "necessary", purpose: "Ties a single sign-on round trip to this browser, so nobody can finish a sign-in you didn’t start.", lifetime: "Up to 10 minutes, only while signing in with SSO" },
  { name: "fllare.signup", kind: "Local storage", category: "necessary", purpose: "Lets you leave signup and continue where you stopped. Only a random token; your answers stay on the server.", lifetime: "Until the workspace is created or the draft expires" },
  { name: "fllare.signedin", kind: "Local storage", category: "necessary", purpose: "Remembers that this browser was signed in, so the app loads faster. Holds no credentials.", lifetime: "Until you sign out" },
  { name: "fllare.consent", kind: "Local storage", category: "necessary", purpose: "Remembers the choice you make here.", lifetime: "Until you change it, or we ask again after the purposes change" },
  { name: "fllare.theme, fllare.layout, fllare.cal.*, fllare.timeFormat, fllare.weekStart, fllare.admin.nav, fllare.help.muted", kind: "Local storage", category: "preferences", purpose: "Remembers light or dark, layout, calendar view, time format and help prompts you dismissed on this device.", lifetime: "Until you clear them or turn Preferences off" },
]

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">
const local = (): Store | null => { try { return window.localStorage } catch { return null } }

function valid(x: unknown): x is Consent {
  if (!x || typeof x !== "object") return false
  const c = x as Partial<Consent>
  return typeof c.v === "number" && c.necessary === true && typeof c.preferences === "boolean" && typeof c.at === "string"
}

/** The saved choice, or null when there is none, it is unreadable, or it was made for an older version. */
export function readConsent(store: Store | null = local()): Consent | null {
  try {
    const raw = store?.getItem(CONSENT_KEY)
    if (!raw) return null
    const c = JSON.parse(raw) as unknown
    if (!valid(c) || c.v !== CONSENT_VERSION) return null
    return { ...c, analytics: false }
  } catch { return null }
}

/** Build a choice for now (pure; exported for tests and the server copy). */
export function makeConsent(preferences: boolean, now: Date = new Date()): Consent {
  return { v: CONSENT_VERSION, necessary: true, preferences, analytics: false, at: now.toISOString(), policy: LEGAL_VERSIONS.cookies }
}

/** Save a choice on this device, apply it, and tell the rest of the app. */
export function saveConsent(preferences: boolean, store: Store | null = local(), now: Date = new Date()): Consent {
  const c = makeConsent(preferences, now)
  try { store?.setItem(CONSENT_KEY, JSON.stringify(c)) } catch { /* storage blocked: the choice applies for this visit */ }
  applyConsent(c, store)
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(CONSENT_CHANGED, { detail: c }))
  return c
}

/** Preferences off: forget what this device remembers (the current visit keeps working from memory). */
export function applyConsent(c: Consent | null, store: Store | null = local()) {
  if (!c || c.preferences) return
  for (const k of PREFERENCE_KEYS) { try { store?.removeItem(k) } catch { /* ignore */ } }
}

/** True when preference keys may be kept on this device. */
export const preferencesAllowed = (store: Store | null = local()) => readConsent(store)?.preferences === true

let installed = false
/**
 * Respect the choice everywhere without touching every screen: while Preferences is off, the apps may still
 * write their device keys for the current visit, and they are removed when the page is hidden for good.
 */
export function installConsentGuard() {
  if (installed || typeof window === "undefined") return
  installed = true
  applyConsent(readConsent())
  window.addEventListener("pagehide", () => { const c = readConsent(); if (c && !c.preferences) applyConsent(c) })
}

/** Open the cookie settings (footer links, Settings). */
export const openCookieSettings = () => window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS))

/* ---- The account's copy (signed-in people) ---- */

const PREF_URL = "/api/v1/prefs/consent"

/** Store the choice on the account. Best effort: the device copy is the one that decides. */
export async function pushConsent(c: Consent): Promise<void> {
  await fetch(PREF_URL, { method: "PUT", credentials: "include", headers: { "content-type": "application/json", "x-fllare-request": "1" }, body: JSON.stringify(c) }).catch(() => undefined)
}

/**
 * After sign-in: if this device has a choice, keep the account in step; if it has none but the account does,
 * adopt it here (so a person isn't asked again on each device).
 */
export async function syncConsentWithAccount(store: Store | null = local()): Promise<Consent | null> {
  const mine = readConsent(store)
  if (mine) { await pushConsent(mine); return mine }
  try {
    const r = await fetch("/api/v1/prefs", { credentials: "include", headers: { "x-fllare-request": "1" } })
    if (!r.ok) return null
    const all = (await r.json()) as Record<string, unknown>
    const theirs = all.consent
    if (valid(theirs) && theirs.v === CONSENT_VERSION) {
      try { store?.setItem(CONSENT_KEY, JSON.stringify(theirs)) } catch { /* ignore */ }
      applyConsent(theirs, store)
      window.dispatchEvent(new CustomEvent(CONSENT_CHANGED, { detail: theirs }))
      return theirs
    }
  } catch { /* offline: ask on this device */ }
  return null
}
