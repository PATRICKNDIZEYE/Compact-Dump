// Account security API (`/api/v1/account/*` and the second sign-in step, see CONTRACT.md).
import { rewriteSession, type Session } from "@/jmap"

export class AccountError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly attemptsLeft?: number) { super(message) }
}

const MESSAGES: Record<string, string> = {
  wrong_password: "Your current password isn’t correct.",
  invalid_code: "That code isn’t valid. Check the time on your phone and try the newest code.",
  code_used: "That code was already used. Wait for the next one.",
  challenge_expired: "That took too long. Sign in again.",
  password_too_short: "That password is too short.",
  password_unchanged: "Choose a password you haven’t just used.",
  required_by_policy: "Your organisation requires two-step sign-in, so it can’t be turned off.",
  secret_key_missing: "Two-step sign-in isn’t available on this server yet.",
  too_many_attempts: "Too many attempts. Wait a few minutes and try again.",
  account_suspended: "This account is suspended. Contact your workspace admin.",
  sso_required: "Your workspace signs in with single sign-on.",
  sso_session: "You signed in with single sign-on, so your workspace manages your password.",
  reauth_required: "Confirm it’s you with your sign-in provider first.",
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { "x-fllare-request": "1", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return undefined as T
  const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string; attemptsLeft?: number } } & T
  if (!res.ok) {
    const code = json.error?.code ?? "error"
    let msg = MESSAGES[code] ?? (json.error?.message ? json.error.message.charAt(0).toUpperCase() + json.error.message.slice(1) + "." : `Request failed (${res.status}).`)
    if (code === "password_too_short" && json.error?.message) msg = `Use ${json.error.message.replace(/^use /, "")}.`
    throw new AccountError(msg, res.status, code, json.error?.attemptsLeft)
  }
  return json
}

export interface SecurityState {
  email: string
  twoFactor: { enabled: boolean; enabledAt: string | null; recoveryCodesLeft: number; required: boolean; available: boolean; protectsMailApps: boolean }
  minPasswordLength: number
  /** How this session signed in and what the workspace allows (single sign-on). */
  signIn?: SignInFacts
}
export interface SignInFacts {
  signedInWith: "google" | "microsoft" | "oidc" | null
  signedInWithName: string | null
  confirmedAt: string
  /** Seconds left in which an SSO session may make sensitive changes without confirming again. */
  reauthLeft: number
  ssoOnly: boolean
  breakGlass: boolean
  providers: { id: "google" | "microsoft" | "oidc"; name: string }[]
  identities: { provider: string; createdAt: string; lastUsed: string | null }[]
}
export interface MySession { id: string; ip: string; agent: string; createdAt: string; lastSeen: string; current: boolean }
export interface MySignIn { at: string; ip: string; agent: string; result: string }
export interface AppPassword { id: string; name: string; createdAt: string; expiresAt: string | null }

export const account = {
  security: () => req<SecurityState>("GET", "/api/v1/account/security"),
  changePassword: (current: string, next: string) => req<void>("POST", "/api/v1/account/password", { current, next }),
  setup: () => req<{ secret: string; otpauth: string }>("POST", "/api/v1/account/2fa/setup", {}),
  /** Throw away a setup that was started but not confirmed (idempotent). */
  cancelSetup: () => req<void>("POST", "/api/v1/account/2fa/cancel", {}),
  enable: (code: string) => req<{ recoveryCodes: string[] }>("POST", "/api/v1/account/2fa/enable", { code }),
  /** `password` is omitted in a recently confirmed single sign-on session. */
  disable: (password: string | null, code: string) => req<void>("POST", "/api/v1/account/2fa/disable", password === null ? { code } : { password, code }),
  recoveryCodes: (code: string) => req<{ recoveryCodes: string[] }>("POST", "/api/v1/account/2fa/recovery-codes", { code }),
  sessions: () => req<MySession[]>("GET", "/api/v1/account/sessions"),
  revoke: (id: string) => req<void>("DELETE", `/api/v1/account/sessions/${encodeURIComponent(id)}`),
  revokeOthers: () => req<{ count: number }>("POST", "/api/v1/account/sessions/revoke-others", {}),
  signins: () => req<MySignIn[]>("GET", "/api/v1/account/signins"),
  appPasswords: () => req<AppPassword[]>("GET", "/api/v1/account/app-passwords"),
  /** `password` is omitted in a recently confirmed single sign-on session. */
  createAppPassword: (name: string, password: string | null) => req<{ id: string; name: string; secret: string }>("POST", "/api/v1/account/app-passwords", password === null ? { name } : { name, password }),
  deleteAppPassword: (id: string) => req<void>("DELETE", `/api/v1/account/app-passwords/${encodeURIComponent(id)}`),
}

/* ---------------- sign-in with a second step ---------------- */

export type SignIn =
  | { kind: "session"; session: Session }
  | { kind: "verify"; challenge: string }
  | { kind: "setup"; challenge: string; secret: string; otpauth: string }

/** `POST /api/v1/auth/login`: a session, or a second step to complete. */
export async function signIn(email: string, password: string, origin = window.location.origin): Promise<SignIn> {
  const res = await fetch("/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })
  const json = (await res.json().catch(() => null)) as (Record<string, unknown> & { error?: { code?: string } }) | null
  if (!res.ok) {
    const code = json?.error?.code ?? ""
    const err = new AccountError(MESSAGES[code] ?? (res.status === 401 ? "That email and password don’t match." : `Server returned ${res.status}.`), res.status, code)
    throw err
  }
  if (json?.twoFactor === "verify") return { kind: "verify", challenge: String(json.challenge) }
  if (json?.twoFactor === "setup") return { kind: "setup", challenge: String(json.challenge), secret: String(json.secret), otpauth: String(json.otpauth) }
  return { kind: "session", session: rewriteSession(json as unknown as Session, origin) }
}

/** `POST /api/v1/auth/login/verify`: finish the second step. */
export async function verifySignIn(challenge: string, code: string, origin = window.location.origin): Promise<{ session: Session; recoveryCodes?: string[]; recoveryCodesLeft?: number }> {
  const r = await req<{ session: Session; recoveryCodes?: string[]; recoveryCodesLeft?: number }>("POST", "/api/v1/auth/login/verify", { challenge, code })
  return { ...r, session: rewriteSession(r.session, origin) }
}
