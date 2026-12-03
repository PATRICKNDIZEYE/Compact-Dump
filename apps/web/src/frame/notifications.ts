// Notification centre data: real events only. New mail from people (not newsletters or automated senders),
// calendar invitations, meetings starting within 15 minutes, and snoozed mail that has come back.
// Read state lives in prefs key `notifications.seen` (falls back to memory until the prefs API exists).
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { zonedToUtc } from "@/calendarTime"
import { displayName } from "@/util"
import { CALENDARS, CORE, getResponse, LIST_PROPS, MAIL, type CalEvent, type Email, type Invocation, type JmapClient, type JmapResponse, type Json } from "@/jmap"
import { snoozeStore } from "@/mail/model"
import { getPref, setPref } from "@/mail/editor/templatesStore"

export type NoteKind = "mail" | "invite" | "meeting" | "snooze"
export interface Note { id: string; kind: NoteKind; title: string; body: string; at: Date; email?: Email; startsInMin?: number }

export const SEEN_KEY = "notifications.seen"
/** Settings › Notifications: which kinds appear in the bell and as desktop notifications (all on by default). */
export const TYPES_KEY = "notifications.types"
export type NoteTypes = Record<NoteKind, boolean>
export const ALL_TYPES: NoteTypes = { mail: true, invite: true, meeting: true, snooze: true }
interface Seen { all: string | null; ids: string[] }
const EMPTY: Seen = { all: null, ids: [] }

const CAL: Json = { operator: "OR", conditions: [{ subject: "Invitation:" }, { subject: "Updated invitation" }, { header: ["Content-Type", "text/calendar"] }] }
const iso = (d: Date) => d.toISOString().replace(/\.\d+Z$/, "Z")

export function isUnread(n: Note, s: Seen): boolean {
  if (n.kind === "meeting") return !s.ids.includes(n.id)
  return !s.ids.includes(n.id) && !(s.all && n.at.getTime() <= new Date(s.all).getTime())
}

/** Today / Earlier, newest first. */
export function groupNotes(notes: Note[], now = new Date()): { label: string; items: Note[] }[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const sorted = [...notes].sort((a, b) => b.at.getTime() - a.at.getTime())
  const today = sorted.filter((n) => n.at.getTime() >= start)
  const earlier = sorted.filter((n) => n.at.getTime() < start)
  return [{ label: "Today", items: today }, { label: "Earlier", items: earlier }].filter((g) => g.items.length)
}

async function fetchNotes(client: JmapClient, inboxId: string | undefined, me: string): Promise<Note[]> {
  const out: Note[] = []
  const now = new Date()
  const acc = client.accountId
  const hasCal = Boolean((client.session.capabilities as Record<string, unknown> | undefined)?.[CALENDARS])
  const peopleF: Json = { operator: "AND", conditions: [{ inMailbox: inboxId ?? "" }, { notKeyword: "$seen" }, { after: iso(new Date(now.getTime() - 3 * 86400000)) },
    { operator: "NOT", conditions: [{ header: ["List-Id"] }, { header: ["List-Unsubscribe"] }, { from: me }, { from: "noreply" }, { from: "no-reply" }, { from: "notifications@" }, { from: "mailer-daemon" }, { from: "postmaster" }, { from: "Mail Delivery" }, CAL] }] }
  const inviteF: Json = { operator: "AND", conditions: [{ inMailbox: inboxId ?? "" }, { notKeyword: "$seen" }, { after: iso(new Date(now.getTime() - 7 * 86400000)) }, CAL] }
  const ref = (id: string, name: string): Json => ({ resultOf: id, name, path: "/ids" })
  // One request for everything: two mail queries and the next fifteen minutes of the calendar.
  const calls: Invocation[] = inboxId ? [
    ["Email/query", { accountId: acc, filter: peopleF, sort: [{ property: "receivedAt", isAscending: false }], limit: 30 }, "pq"],
    ["Email/get", { accountId: acc, "#ids": ref("pq", "Email/query"), properties: LIST_PROPS }, "pg"],
    ["Email/query", { accountId: acc, filter: inviteF, sort: [{ property: "receivedAt", isAscending: false }], limit: 10 }, "iq"],
    ["Email/get", { accountId: acc, "#ids": ref("iq", "Email/query"), properties: LIST_PROPS }, "ig"],
  ] : []
  if (hasCal) calls.push(
    ["CalendarEvent/query", { accountId: acc, filter: { after: iso(now), before: iso(new Date(now.getTime() + 15 * 60000)) } }, "cq"],
    ["CalendarEvent/get", { accountId: acc, "#ids": ref("cq", "CalendarEvent/query"), properties: ["title", "start", "timeZone", "duration", "showWithoutTime", "location"] }, "cg"],
  )
  let resp: JmapResponse | null = null
  if (calls.length) resp = await client.call(calls, [CORE, MAIL, ...(hasCal ? [CALENDARS] : [])]).catch(() => null)
  const list = <T,>(id: string): T[] => { try { return resp ? getResponse<{ list: T[] }>(resp, id).list : [] } catch { return [] } }
  const people = { emails: list<Email>("pg") }
  const invites = { emails: list<Email>("ig") }
  const meetings = list<CalEvent>("cg")
  for (const e of people.emails) out.push({ id: `mail:${e.id}`, kind: "mail", title: displayName(e.from), body: e.subject || "(no subject)", at: new Date(e.receivedAt), email: e })
  for (const e of invites.emails) out.push({ id: `invite:${e.id}`, kind: "invite", title: displayName(e.from), body: e.subject || "Calendar invitation", at: new Date(e.receivedAt), email: e })
  for (const ev of meetings) {
    if (ev.showWithoutTime) continue
    const start = ev.timeZone ? zonedToUtc(ev.start, ev.timeZone) : new Date(ev.start)
    const mins = Math.ceil((start.getTime() - now.getTime()) / 60000)
    if (mins < 0 || mins > 15) continue
    out.push({ id: `meeting:${ev.id}:${ev.start}`, kind: "meeting", title: ev.title || "Meeting", body: ev.location || "", at: start, startsInMin: mins })
  }
  // Snoozed mail that has returned in the last day.
  try {
    const due = Object.entries(snoozeStore.all()).filter(([, t]) => { const ms = new Date(t).getTime(); return ms <= now.getTime() && ms > now.getTime() - 86400000 })
    if (due.length) {
      const mails = await client.getEmails(due.map(([id]) => id)).catch(() => [] as Email[])
      for (const [id, t] of due) {
        const e = mails.find((m) => m.id === id)
        if (e && !e.keywords?.$seen && !out.some((n) => n.id === `mail:${id}`)) out.push({ id: `snooze:${id}`, kind: "snooze", title: displayName(e.from), body: `Back from snooze: ${e.subject || "(no subject)"}`, at: new Date(t), email: e })
      }
    }
  } catch { /* snooze bookkeeping is best-effort */ }
  return out
}

/** Desktop notification, only when the user turned them on in Settings and the tab is in the background. */
function desktop(n: Note, onClick: () => void) {
  const allowed = localStorage.getItem("fllare.notify") === "1" && "Notification" in window && Notification.permission === "granted"
  if (!allowed || !document.hidden) return
  const title = n.kind === "meeting" ? n.title : n.title
  const body = n.kind === "meeting" ? `Starts in ${n.startsInMin} min${n.body ? ` · ${n.body}` : ""}` : n.kind === "invite" ? `Invitation: ${n.body}` : n.body
  const note = new Notification(title, { body, icon: "/icon-192.png", tag: n.id })
  note.onclick = () => { window.focus(); onClick(); note.close() }
}

export function useNotifications(opts: { client: JmapClient; tick: number; inboxId?: string; me: string; onOpen: (n: Note) => void }) {
  const [notes, setNotes] = useState<Note[]>([])
  const [seen, setSeen] = useState<Seen>(EMPTY)
  const [loaded, setLoaded] = useState(false)
  const known = useRef<Set<string> | null>(null)
  const cb = useRef(opts)
  cb.current = opts

  useEffect(() => { void getPref<Seen>(SEEN_KEY, EMPTY).then((s) => setSeen({ all: s?.all ?? null, ids: Array.isArray(s?.ids) ? s.ids : [] })) }, [])

  const refresh = useCallback(async () => {
    const types = { ...ALL_TYPES, ...(await getPref<Partial<NoteTypes>>(TYPES_KEY, ALL_TYPES).catch(() => ALL_TYPES)) }
    const list = (await fetchNotes(cb.current.client, cb.current.inboxId, cb.current.me)).filter((n) => types[n.kind] !== false)
    setNotes(list); setLoaded(true)
    const prev = known.current
    known.current = new Set(list.map((n) => n.id))
    if (!prev) return
    const fresh = list.filter((n) => !prev.has(n.id))
    for (const n of fresh.slice(0, 3)) desktop(n, () => cb.current.onOpen(n))
    if (fresh.length > 3) { if (localStorage.getItem("fllare.notify") === "1" && "Notification" in window && Notification.permission === "granted" && document.hidden) new Notification("Compact", { body: `${fresh.length - 3} more notifications`, icon: "/icon-192.png", tag: "fllare-more" }) }
  }, [])

  useEffect(() => { void refresh() }, [opts.tick, opts.inboxId, refresh])
  useEffect(() => { const t = setInterval(() => void refresh(), 60000); return () => clearInterval(t) }, [refresh])

  const persist = (s: Seen) => { setSeen(s); void setPref(SEEN_KEY, s).catch(() => undefined) }
  const markRead = (id: string) => { if (!seen.ids.includes(id)) persist({ ...seen, ids: [...seen.ids, id].slice(-300) }) }
  const markAll = () => persist({ all: new Date().toISOString(), ids: notes.filter((n) => n.kind === "meeting").map((n) => n.id).concat(seen.ids).slice(-300) })
  const unread = useMemo(() => notes.filter((n) => isUnread(n, seen)).length, [notes, seen])
  return { notes, seen, unread, loaded, markRead, markAll }
}
