// Calendar JMAP helpers (RFC 8620 + JMAP Calendars as implemented by Stalwart 1.2.1).
//
// Scheduling: Stalwart 1.2.1 implements iTIP/iMIP itself. With `sendSchedulingMessages: true` on
// CalendarEvent/set it emails METHOD:REQUEST (SEQUENCE bumped on updates) to every attendee, METHOD:CANCEL
// on destroy, and METHOD:REPLY to the organiser when an attendee changes their participationStatus.
// Internal attendees also get the event delivered into their calendar. So the client never builds
// iCalendar mail itself (that would double-send); it only sets the flag. Verified 30 Nov 2026 against
// the dev server (see qa/e2e_calendar.mjs for the round trip).
import { CALENDARS, CORE, JmapError, authHeaders, getResponse, type Invocation, type Json, type JmapClient } from "@/jmap"
import { type Cal, type JEvent, type PartStat } from "./model"

const PRINCIPALS = "urn:ietf:params:jmap:principals"
const AVAILABILITY = "urn:ietf:params:jmap:principals:availability"
const PARSE = "urn:ietf:params:jmap:calendars:parse"
const USING = [CORE, CALENDARS]
const iso = (d: Date) => d.toISOString().replace(/\.\d+Z$/, "Z")

type SetErr = { type: string; description?: string }
function firstErr(res: { notCreated?: Record<string, SetErr>; notUpdated?: Record<string, SetErr>; notDestroyed?: Record<string, SetErr> }): string | null {
  const e = Object.values(res.notCreated ?? {})[0] ?? Object.values(res.notUpdated ?? {})[0] ?? Object.values(res.notDestroyed ?? {})[0]
  return e ? e.description || e.type : null
}
const clean = <T,>(v: T) => JSON.parse(JSON.stringify(v)) as Json

export interface Person { name: string; email: string; source: "directory" | "contacts" }
export type FreeBusy = { state: "free" } | { state: "busy"; at: { start: Date; end: Date }[] } | { state: "unavailable" }

export class CalendarApi {
  constructor(private readonly client: JmapClient) {}
  get accountId() { return this.client.accountId }

  /** Stalwart allows 4 concurrent requests per account and answers 429 beyond that: back off and retry. */
  async call(calls: Invocation[], using = USING) {
    for (let attempt = 0; ; attempt++) {
      try { return await this.client.call(calls, using) } catch (e) {
        if (!(e instanceof JmapError && e.status === 429) || attempt >= 5) throw e
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1) + Math.random() * 300))
      }
    }
  }

  /* ---- calendars ---- */

  async calendars(): Promise<Cal[]> {
    const r = await this.call([["Calendar/get", { accountId: this.accountId, properties: ["name", "color", "isDefault", "isVisible", "sortOrder", "myRights"] }, "c"]])
    return getResponse<{ list: Cal[] }>(r, "c").list.sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name))
  }

  async createCalendar(name: string, color: string): Promise<string> {
    const r = await this.call([["Calendar/set", { accountId: this.accountId, create: { n: { name, color, isVisible: true, isSubscribed: true } } }, "s"]])
    const res = getResponse<{ created?: Record<string, { id: string }>; notCreated?: Record<string, SetErr> }>(r, "s")
    const bad = firstErr(res)
    if (bad) throw new Error(bad)
    return res.created?.n?.id ?? ""
  }

  async updateCalendar(id: string, patch: Partial<Pick<Cal, "name" | "color" | "isVisible">>): Promise<void> {
    const r = await this.call([["Calendar/set", { accountId: this.accountId, update: { [id]: clean(patch) } }, "s"]])
    const bad = firstErr(getResponse(r, "s"))
    if (bad) throw new Error(bad)
  }

  /* ---- events ---- */

  /** Recurring series, cached by the all-events query state (refetched only when something changed). */
  private series: { state: string; list: JEvent[] } | null = null

  /**
   * Events in [from, to) plus every recurring series. Stalwart's range filter doesn't index open-ended
   * recurrences, so series are fetched separately and expanded on the client. Objects are always fetched
   * whole: Stalwart 1.2.1 drops recurrenceRules when CalendarEvent/get is given a properties list.
   */
  async window(from: Date, to: Date, withSeries = true): Promise<JEvent[]> {
    const calls: Invocation[] = [
      ["CalendarEvent/query", { accountId: this.accountId, filter: { after: iso(from), before: iso(to) } }, "q"],
      ["CalendarEvent/get", { accountId: this.accountId, "#ids": { resultOf: "q", name: "CalendarEvent/query", path: "/ids" } }, "g"],
    ]
    if (withSeries) calls.push(["CalendarEvent/query", { accountId: this.accountId }, "aq"])
    const r = await this.call(calls)
    const list = getResponse<{ list: JEvent[] }>(r, "g").list
    if (!withSeries) return list
    const all = getResponse<{ ids: string[]; queryState?: string }>(r, "aq")
    if (!this.series || !all.queryState || this.series.state !== all.queryState) {
      const evs = await this.get(all.ids)
      this.series = { state: all.queryState ?? "", list: evs.filter((e) => e.recurrenceRules?.length) }
    }
    const have = new Set(list.map((e) => e.id))
    return [...list, ...this.series.list.filter((e) => !have.has(e.id))]
  }

  async get(ids: string[]): Promise<JEvent[]> {
    const out: JEvent[] = []
    for (let i = 0; i < ids.length; i += 400) {
      const r = await this.call([["CalendarEvent/get", { accountId: this.accountId, ids: ids.slice(i, i + 400) }, "g"]])
      out.push(...getResponse<{ list: JEvent[] }>(r, "g").list)
    }
    return out
  }

  async create(ev: Omit<JEvent, "id">, send: boolean): Promise<string> {
    const r = await this.call([["CalendarEvent/set", { accountId: this.accountId, create: { n: clean({ "@type": "Event", ...ev }) }, ...(send ? { sendSchedulingMessages: true } : {}) }, "s"]])
    const res = getResponse<{ created?: Record<string, { id: string }>; notCreated?: Record<string, SetErr> }>(r, "s")
    const bad = firstErr(res)
    if (bad) throw new Error(bad)
    return res.created?.n?.id ?? ""
  }

  /** Patch (JMAP PatchObject: top-level properties or JSON-pointer paths). */
  async update(id: string, patch: Record<string, unknown>, send: boolean): Promise<void> {
    const r = await this.call([["CalendarEvent/set", { accountId: this.accountId, update: { [id]: clean(patch) }, ...(send ? { sendSchedulingMessages: true } : {}) }, "s"]])
    const bad = firstErr(getResponse(r, "s"))
    if (bad) throw new Error(bad)
  }

  async destroy(id: string, send: boolean): Promise<void> {
    const r = await this.call([["CalendarEvent/set", { accountId: this.accountId, destroy: [id], ...(send ? { sendSchedulingMessages: true } : {}) }, "s"]])
    const bad = firstErr(getResponse(r, "s"))
    if (bad) throw new Error(bad)
  }

  /** My RSVP. Stalwart emails METHOD:REPLY to the organiser and updates their copy. */
  async rsvp(id: string, participantKey: string, status: PartStat): Promise<void> {
    await this.update(id, { [`participants/${participantKey}/participationStatus`]: status }, true)
  }

  async byUid(uid: string): Promise<JEvent | null> {
    const r = await this.call([
      ["CalendarEvent/query", { accountId: this.accountId, filter: { uid } }, "q"],
      ["CalendarEvent/get", { accountId: this.accountId, "#ids": { resultOf: "q", name: "CalendarEvent/query", path: "/ids" } }, "g"],
    ])
    return getResponse<{ list: JEvent[] }>(r, "g").list[0] ?? null
  }

  /** Parse an iCalendar blob (an invitation's text/calendar part) into JSCalendar. */
  async parse(blobId: string): Promise<JEvent[]> {
    const r = await this.call([["CalendarEvent/parse", { accountId: this.accountId, blobIds: [blobId] }, "p"]], [CORE, CALENDARS, PARSE])
    const parsed = getResponse<{ parsed?: Record<string, JEvent[] | null> }>(r, "p").parsed ?? {}
    return parsed[blobId] ?? []
  }

  /** Every address that is "me" for scheduling (identities + participant identities). */
  async myAddresses(): Promise<{ addresses: string[]; name: string; email: string }> {
    const r = await this.call([
      ["ParticipantIdentity/get", { accountId: this.accountId }, "p"],
      ["Identity/get", { accountId: this.accountId }, "i"],
    ], [CORE, CALENDARS, "urn:ietf:params:jmap:mail", "urn:ietf:params:jmap:submission"])
    const out = new Set<string>([this.client.session.username.toLowerCase()])
    let name = "", email = this.client.session.username
    try {
      const pis = getResponse<{ list: { name?: string; calendarAddress?: string; isDefault?: boolean }[] }>(r, "p").list
      for (const p of pis) if (p.calendarAddress) out.add(p.calendarAddress.replace(/^mailto:/i, "").toLowerCase())
      const def = pis.find((p) => p.isDefault) ?? pis[0]
      if (def?.name) name = def.name
      if (def?.calendarAddress) email = def.calendarAddress.replace(/^mailto:/i, "")
    } catch { /* not fatal */ }
    try {
      const ids = getResponse<{ list: { name?: string; email: string }[] }>(r, "i").list
      for (const i of ids) out.add(i.email.toLowerCase())
      if (!name && ids[0]?.name) name = ids[0].name
    } catch { /* not fatal */ }
    return { addresses: [...out], name, email }
  }

  /* ---- people and availability ---- */

  async people(me: string[]): Promise<Person[]> {
    const [recent, dir] = await Promise.all([
      this.client.contacts().catch(() => [] as { name: string; email: string }[]),
      fetch("/api/v1/directory", { headers: authHeaders() }).then((r) => (r.ok ? (r.json() as Promise<{ name: string; email: string }[]>) : [])).catch(() => []),
    ])
    const seen = new Set(me)
    const out: Person[] = []
    for (const [list, source] of [[dir, "directory"], [recent, "contacts"]] as const) {
      for (const p of list) {
        const k = p.email.toLowerCase()
        if (seen.has(k)) continue
        seen.add(k)
        out.push({ name: p.name || "", email: p.email, source })
      }
    }
    return out
  }

  /**
   * Busy times for a colleague. Only possible when their calendar account is shared with me (it then
   * appears in the session); Stalwart doesn't let users look up other principals otherwise.
   */
  async freeBusy(email: string, from: Date, to: Date): Promise<FreeBusy> {
    const accounts = this.client.session.accounts as Record<string, { name?: string; accountCapabilities?: Record<string, { principalId?: string }> }>
    const hit = Object.entries(accounts).find(([id, a]) => id !== this.accountId && a.name?.toLowerCase() === email.toLowerCase())
    if (!hit) return { state: "unavailable" }
    const principalId = hit[1].accountCapabilities?.["urn:ietf:params:jmap:principals:owner"]?.principalId ?? hit[0]
    try {
      const r = await this.call([["Principal/getAvailability", { accountId: this.accountId, id: principalId, utcStart: iso(from), utcEnd: iso(to) }, "a"]], [CORE, CALENDARS, PRINCIPALS, AVAILABILITY])
      const list = getResponse<{ list: { utcStart: string; utcEnd: string; busyStatus?: string }[] }>(r, "a").list
      const at = list.filter((b) => b.busyStatus !== "free").map((b) => ({ start: new Date(b.utcStart), end: new Date(b.utcEnd) }))
      return at.length ? { state: "busy", at } : { state: "free" }
    } catch { return { state: "unavailable" } }
  }
}
