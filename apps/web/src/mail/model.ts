// Pure mail model for the v2 frame: label colours, time formats, date groups, split inbox and view
// filters, search operators, and the per-user preferences that sync through the gateway
// (VIPs, notes, splits, saved views, label colours, rules). Snooze and reminder times live on the
// server (see lib/api.ts mailApi); only device layout choices stay in localStorage.
import { useSyncExternalStore } from "react"

import type { Email, Json, Mailbox } from "@/jmap"
import { mailApi, prefsApi } from "@/lib/api"

/* ---------------- labels ---------------- */

/** Muted label-dot palette (spec §2). Label colours are user data, never the accent. */
export const LABEL_PALETTE = ["#8B6F47", "#5B7C6B", "#7A5C8C", "#9A5B4F", "#4F6F8C", "#8C7A3E", "#5E5E5E", "#3F7F7F"] as const

export function hashIndex(s: string, n: number): number {
  let h = 2166136261
  for (const c of s.toLowerCase()) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  return h % n
}
/** A label's colour: the user's choice (synced preference `mail.labelcolors`), else a stable hash. */
export const labelColor = (name: string): string => {
  const chosen = synced.data[LABEL_COLORS] as Record<string, string> | undefined
  const c = chosen?.[name.toLowerCase()]
  return c && (LABEL_PALETTE as readonly string[]).includes(c) ? c : LABEL_PALETTE[hashIndex(name, LABEL_PALETTE.length)]!
}

/** Labels are mailboxes without a role (an email can be in several). */
export const isLabel = (b: Mailbox) => !b.role
export function labelsOf(e: Pick<Email, "mailboxIds">, labels: Mailbox[]): Mailbox[] {
  return labels.filter((l) => e.mailboxIds?.[l.id])
}

/* ---------------- time ---------------- */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const pad = (n: number) => String(n).padStart(2, "0")
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/** "11:42" today, "Tue" this week, "Nov 8" this year, "8 Nov 2025" older (spec §7.4). */
export function rowTime(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const today = startOfDay(now).getTime()
  if (d.getTime() >= today) return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (d.getTime() >= today - 6 * 86400000) return DAYS[d.getDay()]!
  if (d.getFullYear() === now.getFullYear()) return `${MONTHS[d.getMonth()]} ${d.getDate()}`
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

export const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`

/** "Back 16:00" today, "Back Tue" this week, "Back Nov 8" later. */
export function backLabel(d: Date, now = new Date()): string {
  const sameDay = startOfDay(d).getTime() === startOfDay(now).getTime()
  if (sameDay) return `Back ${clock(d)}`
  if (d.getTime() - now.getTime() < 6 * 86400000) return `Back ${DAYS[d.getDay()]}`
  return `Back ${MONTHS[d.getMonth()]} ${d.getDate()}`
}

/** Date-group headers: Today, Yesterday, This week, Last week, then the month (spec §7.3). */
export function dateGroup(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const today = startOfDay(now).getTime()
  const t = d.getTime()
  if (t >= today) return "Today"
  if (t >= today - 86400000) return "Yesterday"
  const dow = (now.getDay() + 6) % 7 // Monday = 0
  const weekStart = today - dow * 86400000
  if (t >= weekStart) return "This week"
  if (t >= weekStart - 7 * 86400000) return "Last week"
  const month = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][d.getMonth()]!
  return d.getFullYear() === now.getFullYear() ? month : `${month} ${d.getFullYear()}`
}

export function fileSize(n?: number): string {
  if (!n) return ""
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${Math.round(n / 1024)} KB`
  return `${(n / 1048576).toFixed(1)} MB`
}

/* ---------------- splits (spec §7.2) ---------------- */

export interface SplitCtx { inboxId: string; domain: string; vips: string[] }
export type SplitRule = { kind: "domain" | "to" | "label" | "query"; value: string }
export interface SplitDef { id: string; name: string; description: string; builtin: boolean; rule?: SplitRule }

export const BUILTIN_SPLITS: SplitDef[] = [
  { id: "important", name: "Important", description: "Starred conversations and people you marked as VIP", builtin: true },
  { id: "calendar", name: "Calendar", description: "Meeting invitations and replies", builtin: true },
  { id: "team", name: "Team", description: "Colleagues on your company domain", builtin: true },
  { id: "newsletters", name: "Newsletters", description: "Mail with a List-Id or List-Unsubscribe header", builtin: true },
  { id: "notifications", name: "Notifications", description: "Automated senders such as noreply@ and notifications@", builtin: true },
]
export const OTHER_SPLIT: SplitDef = { id: "other", name: "Other", description: "Everything else in your inbox", builtin: true }

const OR = (conditions: Json[]): Json => ({ operator: "OR", conditions })
const AND = (conditions: Json[]): Json => ({ operator: "AND", conditions })
const NOT = (conditions: Json[]): Json => ({ operator: "NOT", conditions })
/** A valid filter that matches nothing (unknown mailbox ids are a server error). */
export const NOTHING: Json = AND([{ hasKeyword: "$seen" }, { notKeyword: "$seen" }])

/** The raw rule for one split, before precedence is applied. */
function ruleFilter(s: SplitDef, ctx: SplitCtx, labels: Mailbox[]): Json | null {
  switch (s.id) {
    case "important": return OR([{ hasKeyword: "$flagged" }, ...ctx.vips.map((v) => ({ from: v }))])
    case "calendar": return OR([{ subject: "Invitation:" }, { subject: "Updated invitation" }, { subject: "Accepted:" }, { subject: "Declined:" }, { header: ["Content-Type", "text/calendar"] }])
    case "team": return ctx.domain ? { from: `@${ctx.domain}` } : null
    case "newsletters": return OR([{ header: ["List-Id"] }, { header: ["List-Unsubscribe"] }])
    case "notifications": return OR(["noreply", "no-reply", "donotreply", "do-not-reply", "notifications@", "notification@", "alerts@", "mailer-daemon"].map((f) => ({ from: f })))
  }
  const r = s.rule
  if (!r || !r.value.trim()) return null
  if (r.kind === "domain") return OR(r.value.split(/[\s,]+/).filter(Boolean).map((d) => ({ from: `@${d.replace(/^@/, "")}` })))
  if (r.kind === "to") return { to: r.value.trim() }
  if (r.kind === "label") { const l = labels.find((x) => x.name.toLowerCase() === r.value.trim().toLowerCase()); return l ? { inMailbox: l.id } : null }
  return { text: r.value.trim() }
}

/**
 * Splits partition the inbox: each split takes what matches its rule and no earlier split.
 * Calendar invitations win first, so an invite from a colleague lands in Calendar.
 */
export function splitFilters(active: SplitDef[], ctx: SplitCtx, labels: Mailbox[]): Record<string, Json> {
  const order = [...active].sort((a, b) => (a.id === "calendar" ? -1 : b.id === "calendar" ? 1 : 0))
  const out: Record<string, Json> = {}
  const earlier: Json[] = []
  for (const s of order) {
    const f = ruleFilter(s, ctx, labels)
    if (!f) { out[s.id] = NOTHING; continue }
    out[s.id] = AND([{ inMailbox: ctx.inboxId }, f, ...(earlier.length ? [NOT(earlier.slice())] : [])])
    earlier.push(f)
  }
  out.other = AND([{ inMailbox: ctx.inboxId }, ...(earlier.length ? [NOT(earlier)] : [])])
  return out
}

/* ---------------- views (spec §6 VIEWS, and the Personal pseudo-folders) ---------------- */

export type ViewId = "starred" | "snoozed" | "reminders" | "scheduled" | "needs-reply" | "vip" | "attach-week"

export function viewFilter(id: ViewId, ctx: { inboxId?: string; sentId?: string; trashId?: string; junkId?: string; vips: string[]; me: string }): Json | null {
  const notBin: Json[] = [ctx.trashId, ctx.junkId].filter(Boolean).length ? [{ inMailboxOtherThan: [ctx.trashId, ctx.junkId].filter(Boolean) as string[] }] : []
  switch (id) {
    case "starred": return AND([{ hasKeyword: "$flagged" }, ...notBin])
    case "snoozed": return AND([{ hasKeyword: "$snoozed" }, ...notBin])
    case "reminders": return AND([OR([{ hasKeyword: "$remind" }, { hasKeyword: "$reminder" }]), ...notBin])
    case "needs-reply": {
      const after = new Date(Date.now() - 14 * 86400000).toISOString().replace(/\.\d+Z$/, "Z")
      return ctx.inboxId ? AND([{ inMailbox: ctx.inboxId }, { notKeyword: "$answered" }, { after }, NOT([{ from: ctx.me }, { header: ["List-Id"] }, { header: ["List-Unsubscribe"] }, { from: "noreply" }, { from: "no-reply" }, { from: "notifications@" }])]) : null
    }
    case "vip": return ctx.vips.length ? AND([OR(ctx.vips.map((v) => ({ from: v }))), ...notBin]) : null
    case "attach-week": {
      const after = new Date(Date.now() - 7 * 86400000).toISOString().replace(/\.\d+Z$/, "Z")
      return AND([{ hasAttachment: true }, { after }, ...notBin])
    }
    case "scheduled": return null // EmailSubmission-based, see MailApp
  }
}

export const VIEW_LABEL: Record<ViewId, string> = {
  starred: "Starred", snoozed: "Snoozed", reminders: "Reminders", scheduled: "Scheduled",
  "needs-reply": "Needs reply", vip: "From VIPs", "attach-week": "Has attachment · this week",
}

/* ---------------- search operators (spec §10) ---------------- */

export type TokenKey = "from" | "to" | "has" | "is" | "label" | "in" | "after" | "before" | "subject"
export interface Token { key: TokenKey; value: string }
export const OPERATORS: TokenKey[] = ["from", "to", "subject", "has", "is", "label", "in", "after", "before"]

/** Split "from:megan invoice is:unread" into tokens and free text. Quoted values are supported. */
export function parseQuery(q: string): { tokens: Token[]; text: string } {
  const tokens: Token[] = []
  const rest: string[] = []
  const re = /(\w+):("([^"]*)"|\S+)|("[^"]*"|\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(q))) {
    const key = m[1]?.toLowerCase() as TokenKey | undefined
    if (key && OPERATORS.includes(key)) tokens.push({ key, value: (m[3] ?? m[2] ?? "").trim() })
    else rest.push(m[0])
  }
  return { tokens: tokens.filter((t) => t.value), text: rest.join(" ").trim() }
}

export const tokenText = (t: Token) => `${t.key}:${/\s/.test(t.value) ? `"${t.value}"` : t.value}`

function dayIso(v: string): string | null {
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString().replace(/\.\d+Z$/, "Z")
}

/** Tokens + text → JMAP filter. Unknown label or folder names match nothing rather than everything. */
export function searchFilter(text: string, tokens: Token[], boxes: Mailbox[]): Json {
  const conds: Json[] = []
  if (text) conds.push({ text })
  const byName = (v: string) => boxes.find((b) => b.name.toLowerCase() === v.toLowerCase() || (b.role ?? "") === v.toLowerCase())
  for (const t of tokens) {
    const v = t.value
    if (t.key === "from") conds.push({ from: v })
    else if (t.key === "to") conds.push({ to: v })
    else if (t.key === "subject") conds.push({ subject: v })
    else if (t.key === "has" && /^attach/.test(v)) conds.push({ hasAttachment: true })
    else if (t.key === "is" && v === "unread") conds.push({ notKeyword: "$seen" })
    else if (t.key === "is" && v === "read") conds.push({ hasKeyword: "$seen" })
    else if (t.key === "is" && /^(starred|flagged)$/.test(v)) conds.push({ hasKeyword: "$flagged" })
    else if (t.key === "label" || t.key === "in") { const b = byName(v); conds.push(b ? { inMailbox: b.id } : NOTHING) }
    else if (t.key === "after") { const d = dayIso(v); if (d) conds.push({ after: d }) }
    else if (t.key === "before") { const d = dayIso(v); if (d) conds.push({ before: d }) }
  }
  if (!conds.length) return null
  return conds.length === 1 ? conds[0]! : AND(conds)
}

/** Split text into plain and matched runs for highlighting (case-insensitive, every term). */
export function highlight(text: string, query: string): { t: string; hit: boolean }[] {
  const terms = query.split(/\s+/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter((s) => s.length > 1)
  if (!terms.length || !text) return [{ t: text, hit: false }]
  const re = new RegExp(`(${terms.join("|")})`, "gi")
  return text.split(re).map((t, i) => ({ t, hit: i % 2 === 1 })).filter((p) => p.t)
}

/* ---------------- device-only view state (layout, widths, collapsed sections) ---------------- */

function readJson<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback } catch { return fallback }
}
function writeJson(key: string, v: unknown) { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* storage full or blocked */ } }

/** Layout choices that belong to this screen, not the account (list width, collapsed sections). */
export const prefs = {
  get: <T,>(k: string, d: T) => readJson<T>(`fllare.${k}`, d),
  set: (k: string, v: unknown) => writeJson(`fllare.${k}`, v),
}

export const recentSearches = {
  get: () => readJson<string[]>("fllare.recentSearches", []),
  add: (q: string) => { const l = [q, ...recentSearches.get().filter((x) => x !== q)].slice(0, 5); writeJson("fllare.recentSearches", l) },
}

/* ---------------- synced preferences (gateway /api/v1/prefs) ---------------- */

export const VIPS = "mail.vips"
export const NOTES = "mail.notes"
export const SPLITS = "mail.splits"
export const VIEWS = "mail.views"
export const LABEL_COLORS = "mail.labelcolors"

/** localStorage keys from before preferences synced, and where they moved. */
const LEGACY: Record<string, string> = { "fllare.vips": VIPS, "fllare.notes": NOTES, "fllare.splits": SPLITS, "fllare.views": VIEWS }

type SyncState = "idle" | "loading" | "ready" | "error"
const synced = {
  data: {} as Record<string, unknown>,
  state: "idle" as SyncState,
  version: 0,
  listeners: new Set<() => void>(),
  timers: new Map<string, ReturnType<typeof setTimeout>>(),
  loading: null as Promise<void> | null,
  onError: (_msg: string) => undefined as void,
}
const emit = () => { synced.version++; for (const l of synced.listeners) l() }

export const syncedPrefs = {
  get: <T,>(key: string, fallback: T): T => (key in synced.data ? (synced.data[key] as T) : fallback),
  has: (key: string) => key in synced.data,
  get state() { return synced.state },
  /** Where save failures are reported (the mail app shows a toast). */
  onError(fn: (msg: string) => void) { synced.onError = fn },
  /** Update now, save to the server shortly after (writes to one key coalesce). */
  set(key: string, value: unknown) {
    synced.data = { ...synced.data, [key]: value }
    emit()
    clearTimeout(synced.timers.get(key))
    synced.timers.set(key, setTimeout(() => {
      synced.timers.delete(key)
      prefsApi.put(key, synced.data[key]).catch((e: Error) => synced.onError(`Couldn’t save: ${e.message}`))
    }, 300))
  },
  /** Update and save now; rejects if the server refuses (used where the caller must know). */
  async save(key: string, value: unknown): Promise<void> {
    clearTimeout(synced.timers.get(key)); synced.timers.delete(key)
    await prefsApi.put(key, value)
    synced.data = { ...synced.data, [key]: value }
    emit()
  },
  /** Load from the server once per page, moving any pre-sync localStorage values up first. */
  load(): Promise<void> {
    if (synced.loading) return synced.loading
    synced.state = "loading"
    synced.loading = (async () => {
      const server = await prefsApi.all()
      for (const [old, key] of Object.entries(LEGACY)) {
        let raw: string | null = null
        try { raw = localStorage.getItem(old) } catch { /* blocked */ }
        if (raw === null) continue
        try {
          if (!(key in server)) { const v = JSON.parse(raw) as unknown; await prefsApi.put(key, v); server[key] = v }
          localStorage.removeItem(old)
        } catch { /* keep the local copy and try again next load */ }
      }
      await migrateSnoozes()
      try { localStorage.removeItem("fllare.activity") } catch { /* device-only history, superseded */ }
      synced.data = { ...server, ...synced.data }
      synced.state = "ready"
      emit()
    })().catch((e: Error) => { synced.state = "error"; synced.loading = null; emit(); throw e })
    return synced.loading
  },
  subscribe(fn: () => void) { synced.listeners.add(fn); return () => { synced.listeners.delete(fn) } },
  /** Tests only. */
  reset() { synced.data = {}; synced.state = "idle"; synced.loading = null; synced.version = 0; for (const t of synced.timers.values()) clearTimeout(t); synced.timers.clear() },
}

/** Snooze return times kept by older builds on this device: hand them to the server once. */
async function migrateSnoozes() {
  let old: Record<string, string> = {}
  try { old = JSON.parse(localStorage.getItem("fllare.snooze") ?? "{}") as Record<string, string> } catch { return }
  const byTime = new Map<string, string[]>()
  for (const [id, at] of Object.entries(old)) byTime.set(at, [...(byTime.get(at) ?? []), id])
  for (const [at, ids] of byTime) {
    const d = new Date(at)
    if (Number.isNaN(d.getTime())) continue
    for (let i = 0; i < ids.length; i += 500) await mailApi.snooze(ids.slice(i, i + 500), d)
  }
  localStorage.removeItem("fllare.snooze")
}

/**
 * Snooze return times, mirrored from the server (`GET /api/v1/mail/snooze`; the gateway wakes them).
 * `all()` also keeps items that came back during this page's life, at their return time, so the
 * notification centre can say "Back from snooze".
 */
const snoozed = { pending: {} as Record<string, string>, returned: {} as Record<string, string> }
export const snoozeStore = {
  all: (): Record<string, string> => ({ ...snoozed.returned, ...snoozed.pending }),
  pending: (): Record<string, string> => snoozed.pending,
  get: (id: string): string | undefined => snoozed.pending[id],
  /** Fetch the server list; returns the ids that came back since the last refresh. */
  async refresh(): Promise<string[]> {
    const next = await mailApi.snoozes()
    const back = Object.keys(snoozed.pending).filter((id) => !(id in next) && new Date(snoozed.pending[id]!).getTime() <= Date.now() + 60000)
    for (const id of back) snoozed.returned[id] = snoozed.pending[id]!
    snoozed.pending = next
    emit()
    return back
  },
  /** Local update after a successful API call (the next refresh confirms it). */
  put(ids: string[], until: Date) { const p = { ...snoozed.pending }; for (const id of ids) p[id] = until.toISOString(); snoozed.pending = p; emit() },
  drop(ids: string[]) { const p = { ...snoozed.pending }; for (const id of ids) delete p[id]; snoozed.pending = p; emit() },
}

/** Re-render on any synced preference change; returns the store version. */
export function useSyncedPrefs(): number {
  return useSyncExternalStore(syncedPrefs.subscribe, () => synced.version)
}

/** One synced preference with a setter. */
export function usePref<T>(key: string, fallback: T): [T, (v: T) => void] {
  useSyncedPrefs()
  return [syncedPrefs.get(key, fallback), (v: T) => syncedPrefs.set(key, v)]
}

export function presetHint(d: Date, now = new Date()): string {
  const sameDay = startOfDay(d).getTime() === startOfDay(now).getTime()
  return sameDay ? clock(d) : `${DAYS[d.getDay()]} ${clock(d)}`
}

export function snoozePresets(now = new Date()): { id: string; label: string; at: Date }[] {
  const later = new Date(now); later.setHours(now.getHours() + 3, 0, 0, 0)
  const evening = new Date(now); evening.setHours(18, 0, 0, 0)
  const laterToday = now.getHours() < 15 ? evening : later
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1); tomorrow.setHours(9, 0, 0, 0)
  const nextWeek = new Date(now); nextWeek.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7)); nextWeek.setHours(9, 0, 0, 0)
  return [
    { id: "later", label: "Later today", at: laterToday },
    { id: "tomorrow", label: "Tomorrow", at: tomorrow },
    { id: "next-week", label: "Next week", at: nextWeek },
  ]
}

/** Private notes about people, keyed by lower-cased address (synced). */
export const MAX_NOTE = 2000
export const notesStore = {
  get: (email: string) => syncedPrefs.get<Record<string, string>>(NOTES, {})[email.toLowerCase()] ?? "",
  set: (email: string, note: string) => {
    const all = { ...syncedPrefs.get<Record<string, string>>(NOTES, {}) }
    const v = note.slice(0, MAX_NOTE)
    if (v.trim()) all[email.toLowerCase()] = v; else delete all[email.toLowerCase()]
    syncedPrefs.set(NOTES, all)
  },
}

/** VIPs (synced). `null` until the user has chosen any. */
export const vipStore = {
  get: (): string[] | null => syncedPrefs.get<string[] | null>(VIPS, null),
  set: (v: string[]) => syncedPrefs.set(VIPS, v),
}

export interface SplitPrefs { enabled: boolean; inactive: string[]; custom: SplitDef[] }
export const DEFAULT_SPLITS: SplitPrefs = { enabled: true, inactive: [], custom: [] }
export const splitPrefs = {
  get: (): SplitPrefs => syncedPrefs.get<SplitPrefs>(SPLITS, DEFAULT_SPLITS),
  set: (p: SplitPrefs) => syncedPrefs.set(SPLITS, p),
}

export function activeSplits(p: SplitPrefs): SplitDef[] {
  return [...BUILTIN_SPLITS, ...p.custom].filter((s) => !p.inactive.includes(s.id))
}

export const labelColors = {
  get: () => syncedPrefs.get<Record<string, string>>(LABEL_COLORS, {}),
  set: (name: string, color: string | null) => {
    const all = { ...labelColors.get() }
    if (color) all[name.toLowerCase()] = color; else delete all[name.toLowerCase()]
    syncedPrefs.set(LABEL_COLORS, all)
  },
}

/** The person a conversation is "with": the latest sender who isn't me, else the first recipient. */
export function counterpart(msgs: Email[], me: string): { name: string; email: string } | null {
  const lower = me.toLowerCase()
  for (let i = msgs.length - 1; i >= 0; i--) {
    const f = msgs[i]!.from?.[0]
    if (f && f.email.toLowerCase() !== lower) return { name: f.name || f.email, email: f.email }
  }
  const t = msgs[0]?.to?.find((a) => a.email.toLowerCase() !== lower)
  return t ? { name: t.name || t.email, email: t.email } : null
}

export const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? ""

/* ---------------- where the list is pointed ---------------- */

export type Loc =
  | { kind: "box"; id: string }
  | { kind: "view"; id: ViewId }
  | { kind: "saved"; id: string; name: string; q: string }
  | { kind: "search"; q: string }
  | { kind: "shared"; id: string; name: string }

export const sameLoc = (a: Loc, b: Loc) =>
  a.kind === b.kind && (a.kind === "search" ? a.q === (b as { q: string }).q : (a as { id: string }).id === (b as { id: string }).id)

export interface SavedView { id: string; name: string; q: string }
export const savedViews = {
  get: () => syncedPrefs.get<SavedView[]>(VIEWS, []),
  set: (v: SavedView[]) => syncedPrefs.set(VIEWS, v),
}
