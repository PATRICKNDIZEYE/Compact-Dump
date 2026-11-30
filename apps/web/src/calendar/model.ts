// Pure calendar model: JSCalendar (RFC 8984 / jscalendarbis as served by Stalwart 1.2.1) events,
// occurrences in a time window, participants and RSVP, calendar colours, and editor drafts.
import { fmtHM } from "@/lib/timeFormat"
import {
  DAY_CODES, addDays, dateKey, durationMinutes, expandRule, naive, fromNaive, startOfDay, timeKey, toDuration, utcToZoned, zonedToUtc,
  type DayCode, type RRule,
} from "@/calendarTime"

/* ---------------- types ---------------- */

export type PartStat = "needs-action" | "accepted" | "declined" | "tentative" | "delegated"

export interface Participant {
  "@type"?: "Participant"
  name?: string | null
  email?: string | null
  calendarAddress?: string | null
  sendTo?: Record<string, string> | null
  roles?: Record<string, boolean> | null
  participationStatus?: PartStat | null
  expectReply?: boolean | null
  kind?: string | null
}

export interface Alert { "@type"?: "Alert"; trigger?: { "@type"?: string; offset?: string; relativeTo?: string }; action?: string }

export interface JEvent {
  id: string
  uid?: string
  calendarIds: Record<string, boolean>
  title?: string | null
  description?: string | null
  start: string
  timeZone?: string | null
  duration?: string | null
  showWithoutTime?: boolean | null
  locations?: Record<string, { "@type"?: string; name?: string | null; uri?: string | null }> | null
  virtualLocations?: Record<string, { "@type"?: string; uri: string; name?: string | null }> | null
  participants?: Record<string, Participant> | null
  organizerCalendarAddress?: string | null
  recurrenceRules?: RRule[] | null
  recurrenceOverrides?: Record<string, Partial<JEvent> & { excluded?: boolean }> | null
  recurrenceId?: string | null
  status?: "confirmed" | "tentative" | "cancelled" | null
  freeBusyStatus?: "busy" | "free" | null
  privacy?: string | null
  sequence?: number | null
  alerts?: Record<string, Alert> | null
  method?: string | null
}

export const EVENT_PROPS = [
  "uid", "calendarIds", "title", "description", "start", "timeZone", "duration", "showWithoutTime", "locations", "virtualLocations",
  "participants", "organizerCalendarAddress", "recurrenceRules", "recurrenceOverrides", "status", "freeBusyStatus", "privacy", "sequence", "alerts",
]

export interface Cal {
  id: string
  name: string
  color?: string | null
  isDefault?: boolean
  isVisible?: boolean
  sortOrder?: number
  myRights?: { mayWriteAll?: boolean; mayWriteOwn?: boolean; mayRSVP?: boolean; mayDelete?: boolean }
}

/** One thing on the grid: a plain event, or one occurrence of a recurring series. */
export interface Occ {
  key: string
  ev: JEvent
  /** Wall-clock recurrence id when this is an occurrence of a series. */
  rid?: string
  title: string
  start: Date
  end: Date
  allDay: boolean
  calId: string
}

/* ---------------- calendar colours ---------------- */

/** Calendar identity colours (spec §4): muted data colours, never the interface accent. */
export const CAL_COLORS = ["#2B7A8C", "#3F7F4F", "#6B4FA3", "#5C6672", "#A33D6B", "#8A6A3F", "#B8860B", "#C9542B"] as const
export const COLOR_NAMES: Record<string, string> = {
  "#C9542B": "Rust", "#B8860B": "Ochre", "#3F7F4F": "Moss", "#2B7A8C": "Teal", "#6B4FA3": "Iris", "#A33D6B": "Plum", "#5C6672": "Slate", "#8A6A3F": "Walnut",
}
const HEX = /^#[0-9a-f]{6}$/i
export function calColor(cal: Cal | undefined, index = 0): string {
  if (cal?.color && HEX.test(cal.color)) return cal.color.toUpperCase()
  return CAL_COLORS[((index % CAL_COLORS.length) + CAL_COLORS.length) % CAL_COLORS.length]!
}
/** Stalwart names the default calendar "Stalwart Calendar (user@…)"; show it as the person's calendar. */
export function calLabel(cal: Cal): string {
  return /^Stalwart Calendar\b/.test(cal.name) ? "My calendar" : cal.name || "Untitled"
}

/* ---------------- occurrences ---------------- */

const isAllDay = (ev: JEvent) => Boolean(ev.showWithoutTime)

function instance(ev: JEvent, startLocal: string, tz: string, rid?: string, patch?: Partial<JEvent>): Occ {
  const merged: JEvent = patch ? { ...ev, ...patch, id: ev.id } : ev
  const allDay = isAllDay(merged)
  const mins = durationMinutes(merged.duration ?? (allDay ? "P1D" : "PT1H"))
  let start: Date
  if (allDay) { const [y, m, d] = startLocal.slice(0, 10).split("-").map(Number); start = new Date(y!, m! - 1, d!) }
  else start = zonedToUtc(startLocal, merged.timeZone || tz)
  const end = allDay ? addDays(start, Math.max(1, Math.round(mins / 1440))) : new Date(start.getTime() + Math.max(0, mins) * 60000)
  return {
    key: rid ? `${ev.id}~${rid}` : ev.id, ev: merged, rid, title: merged.title?.trim() || "(no title)", start, end, allDay,
    calId: Object.keys(ev.calendarIds ?? {}).find((k) => ev.calendarIds[k]) ?? "",
  }
}

/** Every occurrence of `events` overlapping [from, to), with recurring series expanded client-side. */
export function occurrences(events: JEvent[], from: Date, to: Date, tz: string): Occ[] {
  const out: Occ[] = []
  const seen = new Set<string>()
  for (const ev of events) {
    if (seen.has(ev.id)) continue
    seen.add(ev.id)
    const rule = ev.recurrenceRules?.[0]
    if (!rule) { out.push(instance(ev, ev.start, tz)); continue }
    const zone = isAllDay(ev) ? tz : ev.timeZone || tz
    const span = durationMinutes(ev.duration ?? "PT1H") * 60000
    const lo = utcToZoned(new Date(from.getTime() - span - 86400000), zone)
    const hi = utcToZoned(new Date(to.getTime() + 86400000), zone)
    const overrides = ev.recurrenceOverrides ?? {}
    const done = new Set<string>()
    for (const rid of expandRule(ev.start, rule, lo, hi)) {
      done.add(rid)
      const ov = overrides[rid]
      if (ov?.excluded) continue
      const { start: s, ...rest } = ov ?? {}
      out.push(instance(ev, (s as string | undefined) ?? rid, tz, rid, ov ? rest : undefined))
    }
    // Occurrences moved into this window from outside it.
    for (const [rid, ov] of Object.entries(overrides)) {
      if (done.has(rid) || ov.excluded || !ov.start) continue
      const { start: s, ...rest } = ov
      out.push(instance(ev, s as string, tz, rid, rest))
    }
  }
  return out.filter((o) => o.end.getTime() > from.getTime() && o.start.getTime() < to.getTime())
    .sort((a, b) => a.start.getTime() - b.start.getTime() || b.end.getTime() - a.end.getTime())
}

/* ---------------- participants ---------------- */

export const addrOf = (p: Participant): string =>
  (p.calendarAddress?.replace(/^mailto:/i, "") || p.email || p.sendTo?.imip?.replace(/^mailto:/i, "") || "").trim().toLowerCase()

export function organizerAddr(ev: JEvent): string | undefined {
  if (ev.organizerCalendarAddress) return ev.organizerCalendarAddress.replace(/^mailto:/i, "").toLowerCase()
  const owner = Object.values(ev.participants ?? {}).find((p) => p.roles?.owner)
  return owner ? addrOf(owner) || undefined : undefined
}

export const hasGuests = (ev: JEvent, me: string[]) => Object.values(ev.participants ?? {}).some((p) => !me.includes(addrOf(p)))

/** True when I may change the event: it has no participants, or I organise it. */
export function iOrganize(ev: JEvent, me: string[]): boolean {
  if (!ev.participants || !Object.keys(ev.participants).length) return true
  const org = organizerAddr(ev)
  return !org || me.includes(org)
}

export function myKey(ev: JEvent, me: string[]): string | undefined {
  return Object.entries(ev.participants ?? {}).find(([, p]) => me.includes(addrOf(p)))?.[0]
}

/** My participation status, when I'm an invited attendee (not the organiser). */
export function myStatus(ev: JEvent, me: string[]): PartStat | null {
  const k = myKey(ev, me)
  if (!k) return null
  return (ev.participants![k]!.participationStatus ?? "needs-action") as PartStat
}

export interface Guest { key: string; name: string; email: string; status: PartStat; organizer: boolean }
export function guestsOf(ev: JEvent): Guest[] {
  const org = organizerAddr(ev)
  return Object.entries(ev.participants ?? {})
    .map(([key, p]) => ({ key, name: p.name?.trim() || "", email: addrOf(p), status: (p.participationStatus ?? "needs-action") as PartStat, organizer: Boolean(org && addrOf(p) === org) }))
    .filter((g) => g.email)
    .sort((a, b) => Number(b.organizer) - Number(a.organizer) || (a.name || a.email).localeCompare(b.name || b.email))
}

export function rsvpCounts(gs: Guest[]): { yes: number; no: number; maybe: number; pending: number } {
  const c = { yes: 0, no: 0, maybe: 0, pending: 0 }
  for (const g of gs) {
    if (g.status === "accepted") c.yes++
    else if (g.status === "declined") c.no++
    else if (g.status === "tentative") c.maybe++
    else c.pending++
  }
  return c
}

/* ---------------- location and links ---------------- */

const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+/i
export const locationText = (ev: JEvent) => Object.values(ev.locations ?? {}).map((l) => l.name?.trim()).filter(Boolean)[0] ?? ""
export const videoLink = (ev: JEvent) => Object.values(ev.virtualLocations ?? {}).map((v) => v.uri).find((u) => /^https?:\/\//i.test(u ?? "")) ?? ""
/** A link to join: the video link, else the first URL in the location or the description. */
export function joinUrl(ev: JEvent): string {
  return videoLink(ev) || locationText(ev).match(URL_RE)?.[0] || ev.description?.match(URL_RE)?.[0] || ""
}
export function joinLabel(url: string): string {
  try {
    const h = new URL(url).hostname.replace(/^www\./, "")
    if (h.includes("zoom.")) return "Join Zoom"
    if (h === "meet.google.com") return "Join Google Meet"
    if (h.includes("teams.")) return "Join Teams"
    return "Join meeting"
  } catch { return "Join meeting" }
}

/* ---------------- formatting ---------------- */

export const hm = (d: Date) => fmtHM(d) // honours Settings › Appearance › time format
export const span = (a: Date, b: Date) => `${hm(a)} – ${hm(b)}`
export function durationText(min: number): string {
  if (min < 60) return `${min}m`
  const h = Math.floor(min / 60), m = min % 60
  if (h >= 24 && !m && h % 24 === 0) return `${h / 24}d`
  return m ? `${h}h ${m}m` : `${h}h`
}
export function whenText(o: Occ): string {
  const day = (d: Date) => d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })
  if (o.allDay) {
    const last = addDays(o.end, -1)
    return startOfDay(last).getTime() === startOfDay(o.start).getTime() ? `${day(o.start)} · All day` : `${day(o.start)} – ${day(last)} · All day`
  }
  if (startOfDay(o.start).getTime() === startOfDay(new Date(o.end.getTime() - 1)).getTime()) return `${day(o.start)} · ${span(o.start, o.end)}`
  return `${day(o.start)} ${hm(o.start)} – ${day(o.end)} ${hm(o.end)}`
}

/* ---------------- drafts (the editor's form state) ---------------- */

export type Freq = "none" | "daily" | "weekly" | "monthly" | "yearly"
export interface DraftGuest { name: string; email: string; status?: PartStat; key?: string }
export interface Draft {
  id?: string
  title: string
  allDay: boolean
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  calId: string
  location: string
  video: string
  description: string
  guests: DraftGuest[]
  freq: Freq
  interval: number
  days: DayCode[]
  ends: "never" | "until" | "count"
  until: string
  count: number
  reminder: number
  busy: boolean
}

export function blankDraft(start: Date, end: Date, calId: string, allDay = false): Draft {
  const endDay = allDay ? addDays(end, -1) : end
  return {
    title: "", allDay, startDate: dateKey(start), startTime: timeKey(start), endDate: dateKey(endDay), endTime: timeKey(end), calId,
    location: "", video: "", description: "", guests: [], freq: "none", interval: 1, days: [DAY_CODES[start.getDay()]!], ends: "never",
    until: dateKey(addDays(start, 30)), count: 10, reminder: 10, busy: true,
  }
}

export function draftFrom(ev: JEvent, tz: string, me: string[]): Draft {
  const o = instance(ev, ev.start, tz)
  const d = blankDraft(o.start, o.end, o.calId, o.allDay)
  const rule = ev.recurrenceRules?.[0]
  const alert = Object.values(ev.alerts ?? {})[0]
  const off = alert?.trigger?.offset ? durationMinutes(alert.trigger.offset.replace(/^-/, "")) : -1
  return {
    ...d,
    id: ev.id,
    title: ev.title ?? "",
    location: locationText(ev),
    video: videoLink(ev),
    description: ev.description ?? "",
    guests: guestsOf(ev).filter((g) => !me.includes(g.email)).map((g) => ({ name: g.name, email: g.email, status: g.status, key: g.key })),
    freq: rule && ["daily", "weekly", "monthly", "yearly"].includes(rule.frequency) ? (rule.frequency as Freq) : "none",
    interval: rule?.interval ?? 1,
    days: rule?.byDay?.length ? rule.byDay.map((x) => x.day) : d.days,
    ends: rule?.count ? "count" : rule?.until ? "until" : "never",
    until: rule?.until ? rule.until.slice(0, 10) : d.until,
    count: rule?.count ?? 10,
    reminder: alert ? off : -1,
    busy: ev.freeBusyStatus !== "free",
  }
}

/** Validation message, or null when the draft can be saved. */
export function draftError(d: Draft): string | null {
  if (!d.title.trim()) return "Give the event a title."
  if (!d.startDate || !d.endDate) return "Pick a date."
  if (d.allDay ? d.endDate < d.startDate : `${d.endDate}T${d.endTime}` <= `${d.startDate}T${d.startTime}`) return "The end must be after the start."
  if (d.video.trim() && !/^https?:\/\/\S+$/i.test(d.video.trim())) return "The video link must start with https://"
  const bad = d.guests.find((g) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(g.email))
  if (bad) return `${bad.email} isn't an email address.`
  if (d.freq !== "none" && d.ends === "until" && d.until < d.startDate) return "The repeat must end after the first event."
  return null
}

/**
 * The JSCalendar properties for a draft. `prev` keeps participant ids and statuses stable on edits.
 * Times are saved in `tz`; all-day events are floating dates with showWithoutTime.
 */
export function eventFromDraft(d: Draft, tz: string, me: { email: string; name: string }, prev?: JEvent): Omit<JEvent, "id"> {
  let start: string, duration: string
  if (d.allDay) {
    start = `${d.startDate}T00:00:00`
    duration = toDuration(Math.max(1, Math.round((naive(d.endDate) - naive(d.startDate)) / 86400000) + 1) * 1440)
  } else {
    start = `${d.startDate}T${d.startTime}:00`
    const mins = Math.round((zonedToUtc(`${d.endDate}T${d.endTime}:00`, tz).getTime() - zonedToUtc(start, tz).getTime()) / 60000)
    duration = toDuration(Math.max(5, mins))
  }
  let participants: Record<string, Participant> | null = null
  if (d.guests.length) {
    participants = {}
    const prevParts = prev?.participants ?? {}
    const mineKey = Object.entries(prevParts).find(([, p]) => addrOf(p) === me.email.toLowerCase())?.[0] ?? "me"
    participants[mineKey] = {
      "@type": "Participant", name: prevParts[mineKey]?.name || me.name || me.email, calendarAddress: `mailto:${me.email}`,
      roles: { owner: true, attendee: true }, participationStatus: "accepted", kind: "individual",
    }
    d.guests.forEach((g, i) => {
      const email = g.email.trim().toLowerCase()
      const key = g.key && g.key !== mineKey ? g.key : Object.entries(prevParts).find(([, p]) => addrOf(p) === email)?.[0] ?? `g${i + 1}${Date.now().toString(36).slice(-3)}`
      participants![key] = {
        "@type": "Participant", name: g.name || null, calendarAddress: `mailto:${email}`, roles: { attendee: true }, kind: "individual",
        participationStatus: g.status ?? "needs-action", expectReply: true,
      }
    })
  }
  let rule: RRule | null = null
  if (d.freq !== "none") {
    rule = { "@type": "RecurrenceRule", frequency: d.freq, ...(d.interval > 1 ? { interval: d.interval } : {}) }
    if (d.freq === "weekly" && d.days.length) rule.byDay = d.days.map((day) => ({ "@type": "NDay", day }))
    if (d.ends === "count") rule.count = Math.max(1, d.count)
    if (d.ends === "until") rule.until = `${d.until}T23:59:59`
  }
  const prevRule = prev?.recurrenceRules?.[0]
  const sameRule = prevRule && rule && JSON.stringify({ ...prevRule, "@type": undefined }) === JSON.stringify({ ...rule, "@type": undefined })
  return {
    calendarIds: { [d.calId]: true },
    title: d.title.trim(),
    description: d.description.trim() || null,
    start,
    timeZone: d.allDay ? null : tz,
    duration,
    showWithoutTime: d.allDay,
    locations: d.location.trim() ? { l1: { "@type": "Location", name: d.location.trim() } } : null,
    virtualLocations: d.video.trim() ? { v1: { "@type": "VirtualLocation", uri: d.video.trim(), name: "Video call" } } : null,
    participants,
    organizerCalendarAddress: participants ? `mailto:${me.email}` : null,
    recurrenceRules: rule ? [rule] : null,
    // Changing the rule drops per-occurrence edits that may no longer line up.
    recurrenceOverrides: rule && sameRule ? prev?.recurrenceOverrides ?? null : null,
    freeBusyStatus: d.busy ? "busy" : "free",
    alerts: d.reminder >= 0 ? { a1: { "@type": "Alert", trigger: { "@type": "OffsetTrigger", offset: `-${d.reminder ? toDuration(d.reminder) : "PT0S"}`, relativeTo: "start" }, action: "display" } } : null,
  }
}

/** Patch that moves an event (or one occurrence) to a new start/end. */
export function movePatch(o: Occ, start: Date, end: Date, tz: string): Record<string, unknown> {
  const zone = o.ev.timeZone || tz
  const mins = Math.round((end.getTime() - start.getTime()) / 60000)
  if (o.allDay) {
    const s = `${dateKey(start)}T00:00:00`
    const dur = toDuration(Math.max(1, Math.round(mins / 1440)) * 1440)
    return o.rid ? { [`recurrenceOverrides/${o.rid}`]: { ...(o.ev.recurrenceOverrides?.[o.rid] ?? {}), start: s, duration: dur } } : { start: s, duration: dur }
  }
  const s = utcToZoned(start, zone)
  if (o.rid) return { [`recurrenceOverrides/${o.rid}`]: { ...(o.ev.recurrenceOverrides?.[o.rid] ?? {}), start: s, duration: toDuration(mins) } }
  return { start: s, duration: toDuration(mins), ...(o.ev.timeZone ? {} : { timeZone: tz }) }
}

/** Attendee addresses written the way Stalwart needs them to send iTIP (mailto: calendarAddress). */
export function schedulable(ev: JEvent, me: string): Partial<JEvent> | null {
  if (!ev.participants || !Object.keys(ev.participants).length) return null
  const parts: Record<string, Participant> = {}
  for (const [k, p] of Object.entries(ev.participants)) {
    const a = addrOf(p)
    parts[k] = { ...p, ...(a ? { calendarAddress: `mailto:${a}` } : {}) }
    delete parts[k]!.email
    delete (parts[k] as Record<string, unknown>).iCalendar
  }
  return { participants: parts, organizerCalendarAddress: ev.organizerCalendarAddress ?? `mailto:${organizerAddr(ev) ?? me}` }
}

export { fromNaive }
