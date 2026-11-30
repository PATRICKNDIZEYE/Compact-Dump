// Client for signup, joining from an invitation, first-run setup, the workspace profile and the operator page
// (services/gateway/src/{signup,workspaces,operator}.rs). Signup drafts are identified by a random token the
// browser keeps in localStorage (only its hash is stored on the server), so a person can leave and come back.
import { rewriteSession, type Session } from "@/jmap"

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) { super(message) }
}

const TOKEN_KEY = "fllare.signup"
export const signupToken = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
}

/** Server messages are lower-case fragments; show them as sentences. */
const sentence = (s: string) => { const t = s.charAt(0).toUpperCase() + s.slice(1); return /[.!?]$/.test(t) ? t : `${t}.` }

async function call<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { "x-fllare-request": "1", ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...extra },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return undefined as T
  const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & T
  if (!res.ok) {
    const m = json.error?.message
    throw new ApiError(m ? sentence(m) : res.status === 429 ? "Too many attempts. Wait a moment and try again." : `Something went wrong (${res.status}).`, res.status, json.error?.code)
  }
  return json
}

const withToken = () => ({ "x-fllare-signup": signupToken.get() ?? "" })

export interface SignupConfig {
  mode: "open" | "invite" | "closed"; inviteRequired: boolean; sizes: string[]; industries: string[]; providers: string[]
  termsVersion: string; minPasswordLength: number; twoFactorAvailable: boolean
}
export interface About { name: string; email: string; title: string; phone: string; inviteCode?: string }
export interface Company {
  companyName: string; website: string; size: string; industry: string; currentProvider: string; plannedMailboxes: number; country: string
}
export interface Draft {
  email: string; domain: string; about: { name?: string; title?: string; phone?: string }; company: Company | null
  step: "company" | "verify" | "secure"; verified: boolean; codeSent: boolean; resendIn: number; sendsLeft: number
  twoFactor: "off" | "pending" | "on"; twoFactorAvailable: boolean; suggested: { workspaceName: string; website: string }
  termsVersion: string; minPasswordLength: number; delivery?: "sent" | "logged"; expiresIn?: number
}

export const signup = {
  config: () => call<SignupConfig>("GET", "/api/v1/signup/config"),
  start: (a: About) => call<{ token: string; draft: Draft }>("POST", "/api/v1/signup/start", a),
  draft: () => call<Draft>("GET", "/api/v1/signup/draft", undefined, withToken()),
  about: (a: Omit<About, "email">) => call<Draft>("PUT", "/api/v1/signup/draft/about", a, withToken()),
  company: (c: Company) => call<Draft>("PUT", "/api/v1/signup/draft/company", c, withToken()),
  sendCode: () => call<Draft>("POST", "/api/v1/signup/code", undefined, withToken()),
  verify: (code: string) => call<Draft>("POST", "/api/v1/signup/verify", { code }, withToken()),
  twoFactorSetup: () => call<{ secret: string; otpauth: string }>("POST", "/api/v1/signup/2fa/setup", undefined, withToken()),
  twoFactorEnable: (code: string) => call<{ recoveryCodes: string[] }>("POST", "/api/v1/signup/2fa/enable", { code }, withToken()),
  twoFactorRemove: () => call<Draft>("POST", "/api/v1/signup/2fa/remove", undefined, withToken()),
  create: async (password: string, termsVersion: string, workspaceName: string): Promise<Session> =>
    rewriteSession(await call<Session>("POST", "/api/v1/signup/create", { password, acceptTerms: true, termsVersion, workspaceName }, withToken()), window.location.origin),
}

export const join = {
  lookup: (token: string) => call<{ email: string; workspace: string; minPasswordLength: number }>("POST", "/api/v1/join/lookup", { token }),
  accept: async (token: string, password: string): Promise<Session | { signIn: true; email: string }> => {
    const r = await call<Session | { signIn: true; email: string }>("POST", "/api/v1/join/accept", { token, password })
    return "signIn" in r ? r : rewriteSession(r, window.location.origin)
  },
}

export type StepState = "todo" | "done" | "skipped" | "later"
export interface Onboarding {
  workspace: { id: string; name: string; primaryDomain: string; source: "bootstrap" | "signup"; status: string } | null
  role: "owner" | "admin" | "member"; isAdmin: boolean; complete: boolean
  steps?: { domain: StepState; import: StepState; team: StepState }
  bannerDismissed?: boolean
  domain?: { domain: string; status: string; verified: boolean; recordsReady: boolean; live: boolean; registrar: string | null }
  currentProvider?: string
}
export const onboarding = {
  get: () => call<Onboarding>("GET", "/api/v1/onboarding"),
  put: (patch: { step?: "domain" | "import" | "team"; state?: StepState; complete?: boolean; bannerDismissed?: boolean }) => call<Onboarding>("PUT", "/api/v1/onboarding", patch),
}

export interface InviteResult { email: string; status: "invited" | "exists" | "error"; link?: string; delivery?: "sent" | "logged" | "failed"; error?: string; message?: string }
export const team = {
  invite: (people: { email: string; name?: string }[]) => call<{ results: InviteResult[] }>("POST", "/api/v1/admin/invites", { people }),
  list: () => call<{ email: string; invitedBy: string; createdAt: string; expiresAt: string; status: "pending" | "accepted" | "expired" }[]>("GET", "/api/v1/admin/invites"),
}

export interface WorkspaceSettings {
  id: string; name: string; primaryDomain: string; createdAt: string; owner: string; plan: string | null; status: string; source: string
  role: "owner" | "admin"; profile: Partial<Company> & { ownerTitle?: string; ownerPhone?: string }
  choices: { sizes: string[]; industries: string[]; providers: string[] }
}
export const workspace = {
  get: () => call<WorkspaceSettings>("GET", "/api/v1/admin/workspace"),
  put: (patch: { name?: string; profile?: Company }) => call<WorkspaceSettings>("PUT", "/api/v1/admin/workspace", patch),
  setRole: (id: string, role: "admin" | "member") => call<{ email: string; role: string }>("PUT", `/api/v1/admin/users/${encodeURIComponent(id)}/role`, { role }),
}

export interface OperatorWorkspace {
  id: string; name: string; primaryDomain: string; createdAt: string; owner: string; status: "active" | "suspended"; source: string
  users: number; domain: { status: string; verified: boolean; live: boolean }; companySize: string | null
}
export const operator = {
  me: () => call<{ isOperator: boolean }>("GET", "/api/v1/operator/me"),
  workspaces: () => call<{ workspaces: OperatorWorkspace[]; signupMode: string }>("GET", "/api/v1/operator/workspaces"),
  suspend: (id: string) => call<{ sessionsEnded: number }>("POST", `/api/v1/operator/workspaces/${encodeURIComponent(id)}/suspend`, {}),
  unsuspend: (id: string) => call<object>("POST", `/api/v1/operator/workspaces/${encodeURIComponent(id)}/unsuspend`, {}),
  invites: () => call<{ invites: { hint: string; note: string; createdBy: string; createdAt: string; expiresAt: string; usedAt: string | null; usedBy: string | null }[]; signupMode: string }>("GET", "/api/v1/operator/invites"),
  createInvite: (note: string, days: number) => call<{ code: string }>("POST", "/api/v1/operator/invites", { note, days }),
}
