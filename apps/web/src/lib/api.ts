// Typed client for the gateway's own API (`/api/v1/*`, see CONTRACT.md): preferences, snooze and
// reminder schedules, and shared inboxes. Uses the cookie session and the CSRF header.

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message) }
}

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { "x-fllare-request": "1", ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.status === 204) return undefined as T
  const json = await res.json().catch(() => null) as ({ error?: { code?: string; message?: string } } & T) | null
  if (!res.ok) {
    const msg = res.status === 413 ? "That is too large to save." : json?.error?.message ?? `Server returned ${res.status}.`
    throw new ApiError(msg, res.status, json?.error?.code ?? "error")
  }
  return json as T
}

/* ---------------- preferences ---------------- */

export const prefsApi = {
  all: () => request<Record<string, unknown>>("GET", "/api/v1/prefs"),
  put: (key: string, value: unknown) => request<void>("PUT", `/api/v1/prefs/${encodeURIComponent(key)}`, value),
  remove: (key: string) => request<void>("DELETE", `/api/v1/prefs/${encodeURIComponent(key)}`),
}

/* ---------------- snooze and reminders ---------------- */

const acctQ = (a?: string) => (a ? `?accountId=${encodeURIComponent(a)}` : "")

export interface Reminder { emailId: string; threadId: string; until: string }

export const mailApi = {
  /** `{emailId: until}` for every pending snooze (of a shared account when `accountId` is given). */
  snoozes: (accountId?: string) => request<Record<string, string>>("GET", `/api/v1/mail/snooze${acctQ(accountId)}`),
  snooze: (emailIds: string[], until: Date, accountId?: string) =>
    request<{ count: number; until: string }>("POST", "/api/v1/mail/snooze", { emailIds, until: until.toISOString(), ...(accountId ? { accountId } : {}) }),
  unsnooze: (emailId: string, accountId?: string) => request<void>("DELETE", `/api/v1/mail/snooze/${encodeURIComponent(emailId)}${acctQ(accountId)}`),
  reminders: () => request<Reminder[]>("GET", "/api/v1/mail/remind"),
  remind: (emailId: string, threadId: string, until: Date) =>
    request<Reminder>("POST", "/api/v1/mail/remind", { emailId, threadId, until: until.toISOString() }),
  unremind: (emailId: string) => request<void>("DELETE", `/api/v1/mail/remind/${encodeURIComponent(emailId)}`),
}

/* ---------------- shared inboxes ---------------- */

export interface SharedNote { id: number; author: string; body: string; createdAt: string }
export interface SharedThread {
  accountId: string; threadId: string; status: "open" | "done"; assignee: string | null
  updatedBy: string | null; updatedAt: string | null; notes: SharedNote[]
}
export interface SharedInbox { id: string; email: string; name: string; members: string[] }

const sh = (acct: string) => `/api/v1/shared/${encodeURIComponent(acct)}`
const th = (acct: string, thread: string) => `${sh(acct)}/threads/${encodeURIComponent(thread)}`

export const sharedApi = {
  members: (acct: string) => request<{ email: string; name: string }[]>("GET", `${sh(acct)}/members`),
  assignments: (acct: string) => request<Record<string, string>>("GET", `${sh(acct)}/assignments`),
  thread: (acct: string, thread: string) => request<SharedThread>("GET", th(acct, thread)),
  update: (acct: string, thread: string, patch: { assignee?: string | null; status?: "open" | "done" }) =>
    request<SharedThread>("PUT", th(acct, thread), patch),
  addNote: (acct: string, thread: string, body: string) => request<SharedNote>("POST", `${th(acct, thread)}/notes`, { body }),
  deleteNote: (acct: string, thread: string, id: number) => request<void>("DELETE", `${th(acct, thread)}/notes/${id}`),
}

export const sharedAdminApi = {
  list: () => request<SharedInbox[]>("GET", "/api/v1/admin/shared-inboxes"),
  create: (localPart: string, name: string, members: string[]) =>
    request<SharedInbox>("POST", "/api/v1/admin/shared-inboxes", { localPart, name, members }),
  setMembers: (id: string, members: string[]) => request<SharedInbox>("PUT", `/api/v1/admin/shared-inboxes/${encodeURIComponent(id)}/members`, { members }),
  remove: (id: string, email: string) =>
    request<void>("DELETE", `/api/v1/admin/shared-inboxes/${encodeURIComponent(id)}`, undefined, { "x-fllare-confirm": email }),
}
