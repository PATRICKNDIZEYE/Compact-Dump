// Client for "Need a hand?" (gateway: services/gateway/src/support, CONTRACT.md › Support assistant).
// Members use their cookie session; visitors in the middle of signup use their signup token. Every write
// carries the CSRF header. Replies stream as server-sent events over a POST (fetch + ReadableStream).
import { signupToken } from "@/signup/api"
import { parseSse, type StreamEvent } from "./model"

export type Who = "member" | "visitor"

/** An anonymous signup visitor's conversation token (this tab only; issued by the server, sent back as a header). */
const ANON_KEY = "fllare.support.anon"
export const anonToken = {
  get: () => sessionStorage.getItem(ANON_KEY),
  set: (t: string) => sessionStorage.setItem(ANON_KEY, t),
}

export class SupportError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) { super(message) }
}

export interface Source { id: string; title: string }
export interface NavLink { go: "domains" | "import" | "people" | "app-passwords" | "security"; label: string }
export interface ActionCard {
  /** Single-use confirmation token (present while proposed). */
  token?: string
  id: string; kind: string; title: string; detail: string; confirmLabel: string
  status: "proposed" | "running" | "done" | "failed" | "cancelled" | "expired"; result?: string | null
}
export interface SupportMessage {
  id: number; author: "customer" | "assistant" | "staff" | "system"; authorLabel: string; kind: "text" | "event" | "share"
  body: string; createdAt: string; sources: Source[]; links: NavLink[]; actions: ActionCard[]; offerHandoff: boolean
  share?: { subject: string; snippet: string; sharedAt: string } | null
  event?: string | null
}
export interface Conversation {
  id: string; subject: string; status: "open" | "pending" | "solved"; mode: "assistant" | "human"; statusLabel: string
  createdAt: string; updatedAt: string; unread: number; rating: "up" | "down" | null; handedOffAt: string | null
  replyTo: string | null; shared: Record<string, unknown>; surface: string; assistantAvailable: boolean
  messages?: SupportMessage[]
}
export interface Hours { configured: boolean; open: boolean | null; nextOpenAt: string | null; replyWithinHours: number }
export interface Status {
  assistant: { available: boolean; kind: "claude" | "test" | null; reason: "switched_off" | "not_configured" | "daily_limit" | null }
  hours: Hours
  actor: { kind: Who | "anonymous"; isAdmin: boolean } | null
}
export interface Article { id: string; title: string; summary: string; body?: string }
export interface Context { surface: string; route?: string; step?: string; errorCode?: string }

const sentence = (s: string) => { const t = s.charAt(0).toUpperCase() + s.slice(1); return /[.!?]$/.test(t) ? t : `${t}.` }

function headers(who: Who, json: boolean): Record<string, string> {
  const h: Record<string, string> = { "x-fllare-request": "1" }
  if (json) h["Content-Type"] = "application/json"
  if (who === "visitor") {
    const t = signupToken.get()
    if (t) h["x-fllare-signup"] = t
    else { const a = anonToken.get(); if (a) h["x-fllare-support-anon"] = a }
  }
  return h
}

async function call<T>(who: Who, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, { method, headers: headers(who, body !== undefined), body: body === undefined ? undefined : JSON.stringify(body) })
  if (res.status === 204) return undefined as T
  const j = (await res.json().catch(() => null)) as ({ error?: { code?: string; message?: string } } & T) | null
  if (!res.ok) throw new SupportError(j?.error?.message ? sentence(j.error.message) : `Something went wrong (${res.status}).`, res.status, j?.error?.code ?? "error")
  return j as T
}

const conv = (id: string) => `/api/v1/support/conversations/${encodeURIComponent(id)}`

export function supportApi(who: Who) {
  return {
    status: () => call<Status>(who, "GET", "/api/v1/support/status"),
    unread: () => call<{ unread: number }>(who, "GET", "/api/v1/support/unread"),
    list: () => call<{ conversations: Conversation[]; unread: number }>(who, "GET", "/api/v1/support/conversations"),
    create: async (ctx: Context) => {
      const c = await call<Conversation & { anonToken?: string }>(who, "POST", "/api/v1/support/conversations", ctx)
      if (c.anonToken) anonToken.set(c.anonToken)
      return c
    },
    get: (id: string) => call<Conversation>(who, "GET", conv(id)),
    read: (id: string) => call<void>(who, "POST", `${conv(id)}/read`),
    handoff: (id: string, reason?: string) => call<Conversation>(who, "POST", `${conv(id)}/handoff`, { reason: reason ?? "" }),
    rate: (id: string, rating: "up" | "down", comment = "") => call<Conversation>(who, "POST", `${conv(id)}/rate`, { rating, comment }),
    transcript: (id: string) => call<{ sentTo: string; delivery: string }>(who, "POST", `${conv(id)}/transcript`),
    share: (id: string, subject: string, snippet: string) => call<Conversation>(who, "POST", `${conv(id)}/share`, { subject, snippet }),
    confirm: (a: { id: string; token?: string }) => call<Conversation>(who, "POST", `/api/v1/support/actions/${encodeURIComponent(a.id)}/confirm`, { token: a.token ?? "" }),
    cancel: (a: { id: string; token?: string }) => call<Conversation>(who, "POST", `/api/v1/support/actions/${encodeURIComponent(a.id)}/cancel`, { token: a.token ?? "" }),
    searchHelp: (q: string) => call<{ articles: Article[] }>(who, "GET", `/api/v1/support/help?q=${encodeURIComponent(q)}`),
    article: (id: string) => call<Article>(who, "GET", `/api/v1/support/help/${encodeURIComponent(id)}`),
    /**
     * Send a message. With the assistant the answer streams (`onEvent` per event, resolves when the stream ends);
     * with the team the server answers JSON at once (`{message, conversation}`).
     */
    send: async (id: string, body: string, onEvent: (e: StreamEvent) => void, signal?: AbortSignal): Promise<{ conversation?: Conversation }> => {
      const res = await fetch(`${conv(id)}/messages`, { method: "POST", headers: headers(who, true), body: JSON.stringify({ body }), signal })
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
        throw new SupportError(j?.error?.message ? sentence(j.error.message) : `Something went wrong (${res.status}).`, res.status, j?.error?.code ?? "error")
      }
      if (!(res.headers.get("content-type") ?? "").includes("text/event-stream")) {
        const j = (await res.json()) as { conversation: Conversation }
        return { conversation: j.conversation }
      }
      const reader = res.body?.getReader()
      if (!reader) return {}
      const dec = new TextDecoder()
      let buf = ""
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const { events, rest } = parseSse(buf)
        buf = rest
        events.forEach(onEvent)
      }
      return {}
    },
  }
}
export type SupportApi = ReturnType<typeof supportApi>
