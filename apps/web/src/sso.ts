// Single sign-on on the sign-in page: identifier-first discovery, the redirect to the
// identity provider, and picking up the result when the browser comes back (see CONTRACT.md).
import { APP_PATH } from "./appPath"
import type { PendingSignIn } from "./settings/TwoStep"

export type ProviderId = "google" | "microsoft" | "oidc"
export interface SignInProvider { id: ProviderId; name: string; label: string }
/** What `GET /api/v1/auth/discover` says applies to an email's domain (never whether the person exists). */
export interface SignInMethods { domain: string; password: boolean; ssoOnly: boolean; providers: SignInProvider[] }

export async function discover(email: string): Promise<SignInMethods> {
  const res = await fetch(`/api/v1/auth/discover?email=${encodeURIComponent(email)}`)
  if (!res.ok) throw new Error(`discover ${res.status}`)
  return res.json() as Promise<SignInMethods>
}

/** Where "Continue with …" goes: a full-page navigation to the gateway, which redirects to the provider. */
export function startUrl(provider: ProviderId, email: string, returnTo = APP_PATH): string {
  const q = new URLSearchParams({ provider, email, return: returnTo })
  return `/api/v1/auth/sso/start?${q.toString()}`
}

/** Sentences for the error codes the gateway puts in `/#sso_error=<code>`. */
const ERRORS: Record<string, string> = {
  cancelled: "Sign-in was cancelled at your identity provider.",
  no_account: "There’s no Compact mailbox for that account yet. Ask your workspace admin to add you.",
  already_linked: "This mailbox is already connected to a different sign-in account. Ask your workspace admin to disconnect it first.",
  wrong_workspace: "That account is connected to a different Compact workspace.",
  email_domain_mismatch: "That account’s email address isn’t on one of this workspace’s domains.",
  email_unverified: "Your identity provider says this email address isn’t verified.",
  wrong_workspace_domain: "That Google account isn’t managed by your company’s Google Workspace.",
  personal_account: "Personal Microsoft accounts can’t sign in. Use your work or school account.",
  wrong_tenant: "That Microsoft account belongs to a different organisation than this workspace.",
  suspended: "This account is suspended. Contact your workspace admin.",
  unavailable: "That sign-in option isn’t available for this workspace.",
  provider_unreachable: "Couldn’t reach your identity provider. Try again in a minute.",
  expired: "That sign-in took too long or was already used. Start again.",
  state_mismatch: "That sign-in didn’t start in this browser. Start again here.",
  too_many_attempts: "Too many attempts. Wait 10 minutes, then try again.",
  busy: "Compact is busy. Try again in a minute.",
}

export function describeSsoError(code: string): string {
  return ERRORS[code] ?? "Single sign-on didn’t work. Try again, or contact your workspace admin."
}

/** Read and clear `#sso_error=…` / `#sso=…` that the gateway's redirect left in the URL. */
export function takeSsoFragment(): { error?: string; handoff?: string } {
  const h = window.location.hash
  const m = /^#sso(_error)?=([A-Za-z0-9_-]{1,64})$/.exec(h)
  if (!m) return {}
  window.history.replaceState(null, "", window.location.pathname + window.location.search)
  return m[1] ? { error: m[2] } : { handoff: m[2] }
}

/** `POST /api/v1/auth/sso/handoff`: the second step a provider sign-in still needs. */
export async function takeHandoff(id: string): Promise<PendingSignIn> {
  const res = await fetch("/api/v1/auth/sso/handoff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) })
  if (!res.ok) throw new Error("expired")
  const j = (await res.json()) as { twoFactor: "verify" | "setup"; challenge: string; email: string; secret?: string; otpauth?: string }
  return { kind: j.twoFactor, challenge: j.challenge, email: j.email, secret: j.secret, otpauth: j.otpauth }
}

/** sessionStorage key: the settings page to reopen after an SSO confirmation round trip. */
export const SETTINGS_REOPEN_KEY = "fllare.settings.reopen"

/** Leave for the provider to confirm it's you, then come back to the same settings page. */
export function confirmWithProvider(provider: ProviderId, email: string, section: string) {
  sessionStorage.setItem(SETTINGS_REOPEN_KEY, section)
  window.location.assign(startUrl(provider, email, APP_PATH))
}
