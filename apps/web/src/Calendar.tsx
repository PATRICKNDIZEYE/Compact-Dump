// Compact Calendar (UI v2, phase 2). Spec: Fllare_Design/research_v2/calendar/SPEC.md.
// Layout: sidebar (mini-month + calendars) | toolbar + Day/3 days/Week/Month/Agenda | right panel.
// Everything is live JMAP against Stalwart; invitations, updates, cancellations and replies are sent by
// Stalwart's own iTIP implementation (see src/calendar/api.ts).
import { ChevronDown, ChevronLeft, ChevronRight, PanelLeft, PanelRight, Plus, RotateCw, SlidersHorizontal } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Label } from "@/components/ui/label"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { IconBtn, Key } from "@/frame/bits"
import { addDays, addMonths, isoWeek, monthMatrix, startOfDay, startOfWeek, userTimeZone } from "./calendarTime"
import { Compose, type ComposeInit } from "./Compose"
import { parseAddresses, roleId, type JmapClient } from "./jmap"
import { CalendarApi, type Person } from "./calendar/api"
import { AgendaView } from "./calendar/AgendaView"
import { EventEditor } from "./calendar/EventEditor"
import { EventPopover } from "./calendar/EventPopover"
import {
  blankDraft, calColor, calLabel, draftFrom, eventFromDraft, guestsOf, hasGuests, iOrganize, movePatch, myKey, myStatus, occurrences, schedulable,
  type Cal, type Draft, type JEvent, type Occ, type PartStat,
} from "./calendar/model"
import { MonthView } from "./calendar/MonthView"
import { QuickCreate } from "./calendar/QuickCreate"
import { RightPanel } from "./calendar/RightPanel"
import { CalendarList, MiniMonth, SidebarFooter } from "./calendar/Sidebar"
import { TimeGrid } from "./calendar/TimeGrid"
import { isTyping, notify, prefs } from "./calendar/ui"

type View = "day" | "3day" | "week" | "month" | "agenda"
const VIEWS: { id: View; label: string; key: string }[] = [
  { id: "day", label: "Day", key: "D" }, { id: "3day", label: "3 days", key: "3" }, { id: "week", label: "Week", key: "W" },
  { id: "month", label: "Month", key: "M" }, { id: "agenda", label: "Agenda", key: "A" },
]
const DENSITY: Record<string, number> = { compact: 36, default: 48, roomy: 64 }
const PHONE_VIEWS: { id: View; label: string }[] = [{ id: "day", label: "Day" }, { id: "3day", label: "3 days" }, { id: "agenda", label: "Agenda" }]
const PHONE_HOUR = 64
const ZONES = ["UTC", "America/Los_Angeles", "America/New_York", "America/Sao_Paulo", "Europe/London", "Europe/Paris", "Europe/Berlin", "Africa/Lagos", "Africa/Kigali", "Africa/Nairobi", "Africa/Johannesburg", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"]
const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")

function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const mq = window.matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [q])
  return m
}

/** Apply a JMAP PatchObject locally (top-level keys, recurrenceOverrides/<rid>, participants/<k>/<prop>). */
function applyPatch(ev: JEvent, patch: Record<string, unknown>): JEvent {
  const out = { ...ev } as Record<string, unknown> & JEvent
  for (const [k, v] of Object.entries(patch)) {
    const ro = k.match(/^recurrenceOverrides\/(.+)$/)
    const pp = k.match(/^participants\/([^/]+)\/(.+)$/)
    if (ro) { const ov = { ...(out.recurrenceOverrides ?? {}) }; if (v === null) delete ov[ro[1]!]; else ov[ro[1]!] = v as JEvent; out.recurrenceOverrides = ov }
    else if (pp) out.participants = { ...out.participants, [pp[1]!]: { ...out.participants?.[pp[1]!], [pp[2]!]: v } }
    else if (v === null) delete out[k]
    else out[k] = v
  }
  return out
}

function rangeOf(view: View, anchor: Date, agendaDays: number): { from: Date; to: Date; days: Date[] } {
  const d = startOfDay(anchor)
  if (view === "day") return { from: d, to: addDays(d, 1), days: [d] }
  if (view === "3day") return { from: d, to: addDays(d, 3), days: [d, addDays(d, 1), addDays(d, 2)] }
  if (view === "week") { const s = startOfWeek(d); return { from: s, to: addDays(s, 7), days: Array.from({ length: 7 }, (_, i) => addDays(s, i)) } }
  if (view === "month") { const m = monthMatrix(d); return { from: m[0]!, to: addDays(m[m.length - 1]!, 1), days: m } }
  return { from: d, to: addDays(d, agendaDays), days: [] }
}

interface Props { client: JmapClient; onOpenNav: () => void }

interface Ask { title: string; body: string; yes: string; no?: string; destructive?: boolean; onYes: () => void; onNo?: () => void }

/** `onOpenNav` is kept for the shell's contract; phones navigate with the bottom tab bar instead. */
export function Calendar({ client }: Props) {
  const api = useMemo(() => new CalendarApi(client), [client])
  const tz = userTimeZone()
  const phone = useMedia("(max-width: 767px)")
  const wide = useMedia("(min-width: 1280px)")
  const narrow = useMedia("(max-width: 1279px)")
  const tablet = useMedia("(max-width: 1023px)") // below this the sidebar becomes a slide-over
  const [pickerOpen, setPickerOpen] = useState(false)
  const [sideSheet, setSideSheet] = useState(false)

  const [me, setMe] = useState<{ addresses: string[]; name: string; email: string }>({ addresses: [client.session.username.toLowerCase()], name: "", email: client.session.username })
  const [cals, setCals] = useState<Cal[] | null>(null)
  const [calErr, setCalErr] = useState<string | null>(null)
  const [viewPref, setViewPref] = useState<View>(() => prefs.get<View>("cal.view", "week"))
  const [phoneView, setPhoneView] = useState<View>(() => { const v = prefs.get<View>("cal.view.phone", "day"); return v === "3day" || v === "agenda" ? v : "day" })
  const view: View = phone ? phoneView : viewPref
  const [anchor, setAnchor] = useState(() => startOfDay(new Date()))
  const [agendaDays, setAgendaDays] = useState(30)
  const [events, setEvents] = useState<JEvent[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(() => new Date())
  const [density, setDensity] = useState(() => prefs.get("cal.density", "default"))
  const [tz2, setTz2] = useState<string | null>(() => prefs.get<string | null>("cal.tz2", null))
  const [sidebar, setSidebar] = useState(() => prefs.get("cal.sidebar", true))
  const [panelPref, setPanelPref] = useState(() => prefs.get("cal.panel", true))
  const [people, setPeople] = useState<Person[]>([])
  const [pop, setPop] = useState<{ o: Occ; rect: DOMRect } | null>(null)
  const [quick, setQuick] = useState<{ draft: Draft; start: Date; end: Date; rect: DOMRect } | null>(null)
  const [editor, setEditor] = useState<{ draft: Draft; ev?: JEvent } | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [hidden, setHidden] = useState<Set<string>>(() => new Set())
  const [upcoming, setUpcoming] = useState<Occ[] | null>(null)
  const [compose, setCompose] = useState<ComposeInit | null>(null)
  const undoRef = useRef<(() => void) | null>(null)
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const pending = useRef(new Map<ReturnType<typeof setTimeout>, () => Promise<void>>())
  const reqId = useRef(0)
  const hour = phone ? PHONE_HOUR : DENSITY[density] ?? 48
  const showPanel = wide && panelPref && !phone
  const showSidebar = sidebar && !phone && !tablet

  const { from, to, days } = rangeOf(view, anchor, agendaDays)
  const fromT = from.getTime(), toT = to.getTime()

  /* ---------------- loading ---------------- */

  const loadCals = useCallback(async () => {
    setCalErr(null)
    try { setCals(await api.calendars()) } catch (e) { setCalErr(msg(e)) }
  }, [api])

  const load = useCallback(async (quiet = false) => {
    const id = ++reqId.current
    if (!quiet) setLoading(true)
    setError(null)
    try {
      const list = await api.window(new Date(fromT - 86400000), new Date(toT + 86400000))
      if (id !== reqId.current) return
      setEvents(list)
    } catch (e) { if (id === reqId.current) setError(msg(e)) } finally { if (id === reqId.current) setLoading(false) }
  }, [api, fromT, toT])

  const loadUpcoming = useCallback(async () => {
    try {
      const n = new Date()
      const list = await api.window(new Date(n.getTime() - 86400000), new Date(n.getTime() + 2 * 86400000))
      setUpcoming(occurrences(list, n, new Date(n.getTime() + 36 * 3600000), tz).filter((o) => !o.allDay && o.end > n))
    } catch { setUpcoming([]) }
  }, [api, tz])

  useEffect(() => { void loadCals(); api.myAddresses().then(setMe).catch(() => undefined) }, [api, loadCals])
  useEffect(() => { void load() }, [load])
  useEffect(() => { if (showPanel) void loadUpcoming() }, [showPanel, loadUpcoming])
  useEffect(() => { api.people(me.addresses).then(setPeople).catch(() => undefined) }, [api, me.addresses])
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t) }, [])

  // Live: JMAP push (invitations arriving, replies updating guests), with a slow poll as the safety net.
  useEffect(() => {
    const ctl = new AbortController()
    let t: ReturnType<typeof setTimeout> | undefined
    const refresh = () => { clearTimeout(t); t = setTimeout(() => { void load(true); void loadCals(); if (showPanel) void loadUpcoming() }, 400) }
    void client.subscribe(refresh, ctl.signal).catch(() => undefined)
    const poll = setInterval(refresh, 120000)
    const focus = () => refresh()
    window.addEventListener("focus", focus)
    return () => { ctl.abort(); clearTimeout(t); clearInterval(poll); window.removeEventListener("focus", focus) }
  }, [client, load, loadCals, loadUpcoming, showPanel])

  // Deferred deletes commit when leaving the calendar.
  useEffect(() => () => { for (const [t, commit] of pending.current) { clearTimeout(t); void commit() } pending.current.clear() }, [])

  /* ---------------- derived ---------------- */

  const calIndex = useMemo(() => new Map((cals ?? []).map((c, i) => [c.id, i])), [cals])
  const colorOfCal = useCallback((c: Cal) => calColor(c, calIndex.get(c.id) ?? 0), [calIndex])
  const colorOf = useCallback((id: string) => { const c = cals?.find((x) => x.id === id); return calColor(c, calIndex.get(id) ?? 0) }, [cals, calIndex])
  const visible = useCallback((calId: string) => cals?.find((c) => c.id === calId)?.isVisible !== false, [cals])
  const defaultCal = cals?.find((c) => c.isDefault && c.isVisible !== false)?.id ?? cals?.find((c) => c.isVisible !== false)?.id ?? cals?.[0]?.id ?? ""
  const masters = useMemo(() => new Map((events ?? []).map((e) => [e.id, e])), [events])
  const occs = useMemo(() => occurrences(events ?? [], from, to, tz).filter((o) => visible(o.calId) && !hidden.has(o.ev.id) && !hidden.has(o.key)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [events, fromT, toT, tz, visible, hidden])
  const upNext = useMemo(() => upcoming?.filter((o) => visible(o.calId) && !hidden.has(o.ev.id) && !hidden.has(o.key) && myStatus(o.ev, me.addresses) !== "declined" && o.ev.status !== "cancelled").slice(0, 5) ?? null, [upcoming, visible, hidden, me.addresses])
  const writable = (calId: string) => { const r = cals?.find((c) => c.id === calId)?.myRights; return !r || r.mayWriteAll !== false || Boolean(r.mayWriteOwn) }
  const masterOf = (o: Occ) => masters.get(o.ev.id) ?? o.ev
  const canMove = useCallback((o: Occ) => o.ev.status !== "cancelled" && iOrganize(masters.get(o.ev.id) ?? o.ev, me.addresses) && writable(o.calId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [masters, me.addresses, cals])
  const conflicts = (ignoreId?: string) => (s: Date, e: Date) =>
    occurrences(events ?? [], s, e, tz).filter((o) => o.ev.id !== ignoreId && !o.allDay && o.ev.freeBusyStatus !== "free" && myStatus(o.ev, me.addresses) !== "declined" && o.ev.status !== "cancelled")

  /* ---------------- navigation ---------------- */

  const setView = (v: View) => {
    if (phone) { const pv: View = v === "3day" || v === "agenda" ? v : "day"; setPhoneView(pv); prefs.set("cal.view.phone", pv); return }
    setViewPref(v); prefs.set("cal.view", v)
  }
  const step = (dir: 1 | -1) => {
    setPop(null)
    if (view === "day") setAnchor((a) => addDays(a, dir))
    else if (view === "3day") setAnchor((a) => addDays(a, 3 * dir))
    else if (view === "week") setAnchor((a) => addDays(a, 7 * dir))
    else if (view === "month") setAnchor((a) => addMonths(a, dir))
    else setAnchor((a) => addDays(a, agendaDays * dir))
  }
  const today = () => { setPop(null); setAnchor(startOfDay(new Date())) }
  const goDay = (d: Date) => { setAnchor(startOfDay(d)); setView("day") }

  /* ---------------- mutations ---------------- */

  const localPatch = (id: string, patch: Record<string, unknown>) => setEvents((evs) => evs?.map((e) => (e.id === id ? applyPatch(e, patch) : e)) ?? evs)

  const save = async (d: Draft, send: boolean) => {
    const prev = d.id ? masters.get(d.id) : undefined
    const ev = eventFromDraft(d, tz, { email: me.email, name: me.name }, prev)
    if (d.id) await api.update(d.id, ev as Record<string, unknown>, send)
    else await api.create(ev, send)
    setEditor(null); setQuick(null)
    const n = d.guests.length
    notify(send && n ? (d.id ? `Saved. Update emailed to ${n} ${n === 1 ? "guest" : "guests"}` : `Invitation sent to ${n} ${n === 1 ? "guest" : "guests"}`) : d.id ? "Event saved" : "Event created")
    await load(true)
    if (showPanel) void loadUpcoming()
  }

  const move = (o: Occ, start: Date, end: Date) => {
    if (!canMove(o)) return
    const master = masterOf(o)
    const run = (send: boolean) => {
      const patch = movePatch(o, start, end, tz)
      const undoPatch = o.rid ? { [`recurrenceOverrides/${o.rid}`]: master.recurrenceOverrides?.[o.rid] ?? null } : { start: master.start, duration: master.duration ?? null, timeZone: master.timeZone ?? null }
      const extra = send ? schedulable(master, me.email) ?? {} : {}
      localPatch(master.id, patch)
      api.update(master.id, { ...patch, ...extra }, send).then(() => {
        const label = `Moved to ${start.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}${o.allDay ? "" : ` ${start.toTimeString().slice(0, 5)}`}`
        const undo = () => {
          localPatch(master.id, undoPatch)
          api.update(master.id, { ...undoPatch, ...extra }, send).then(() => { notify("Change undone"); void load(true) }).catch((e) => { notify(`Couldn’t undo: ${msg(e)}`); void load(true) })
        }
        undoRef.current = undo
        notify(send ? `${label}. Guests notified` : label, undo)
        void load(true)
      }).catch((e) => { localPatch(master.id, undoPatch); notify(`Couldn’t move the event: ${msg(e)}`) })
    }
    if (hasGuests(master, me.addresses)) {
      setAsk({ title: "Email the guests about this change?", body: `${guestsOf(master).length - 1} ${guestsOf(master).length - 1 === 1 ? "guest gets" : "guests get"} an updated invitation for “${o.title}”.`, yes: "Send update", no: "Don’t send", onYes: () => run(true), onNo: () => run(false) })
    } else run(false)
  }

  /** Delete with a 5 s undo: hidden now, destroyed on the server when the toast expires. */
  const deferred = (key: string, label: string, commit: () => Promise<void>) => {
    setHidden((h) => new Set(h).add(key))
    const restore = () => setHidden((h) => { const n = new Set(h); n.delete(key); return n })
    const t = setTimeout(() => {
      pending.current.delete(t)
      commit().then(() => load(true)).then(restore).catch((e) => { restore(); notify(`Couldn’t delete: ${msg(e)}`) })
    }, 5500)
    const run = async () => commit().then(restore)
    pending.current.set(t, run)
    const undo = () => { clearTimeout(t); pending.current.delete(t); restore(); notify("Event restored") }
    undoRef.current = undo
    notify(label, undo)
  }

  const remove = (o: Occ) => {
    setPop(null); setEditor(null); setSelected(null)
    const master = masterOf(o)
    const organizer = iOrganize(master, me.addresses)
    const guests = organizer && hasGuests(master, me.addresses)
    const whole = (send: boolean) => deferred(master.id, send ? "Event deleted. Guests will get a cancellation" : "Event deleted", () => api.destroy(master.id, send))
    const one = (send: boolean) => deferred(o.key, "This occurrence was deleted", async () => {
      await api.update(master.id, { [`recurrenceOverrides/${o.rid}`]: { excluded: true }, ...(send ? schedulable(master, me.email) ?? {} : {}) }, send)
    })
    if (o.rid && organizer) {
      setAsk({ title: "Delete a repeating event", body: `“${o.title}” repeats. Delete only this occurrence, or every event in the series?${guests ? " Guests are emailed a cancellation." : ""}`,
        yes: "All events", no: "Only this one", destructive: true, onYes: () => whole(Boolean(guests)), onNo: () => one(Boolean(guests)) })
    } else if (guests) {
      setAsk({ title: "Delete and notify guests?", body: `“${o.title}” will be removed from your calendar. Guests can be emailed a cancellation.`, yes: "Delete and send", no: "Delete without sending", destructive: true, onYes: () => whole(true), onNo: () => whole(false) })
    } else whole(false)
  }

  const rsvp = async (o: Occ, s: PartStat) => {
    const master = masterOf(o)
    const k = myKey(master, me.addresses)
    if (!k) throw new Error("You aren’t on the guest list for this event.")
    await api.rsvp(master.id, k, s)
    localPatch(master.id, { [`participants/${k}/participationStatus`]: s })
    setPop((p) => (p ? { ...p, o: { ...p.o, ev: applyPatch(p.o.ev, { [`participants/${k}/participationStatus`]: s }) } } : p))
    const org = guestsOf(master).find((g) => g.organizer)
    notify(`Reply sent to ${org?.name || org?.email || "the organiser"}`)
  }

  const openCreate = (start: Date, end: Date, rect: DOMRect, allDay = false) => {
    if (!cals?.length) { notify("Create a calendar first"); return }
    setPop(null); setSelected(null)
    if (phone) { setEditor({ draft: blankDraft(start, end, defaultCal, allDay) }); return } // phones skip the popover: full-screen editor
    setQuick({ draft: blankDraft(start, end, defaultCal, allDay), start, end, rect })
  }
  const newEvent = (guest?: { name: string; email: string }, at?: { start: Date; end: Date }) => {
    if (!cals?.length) { notify("Create a calendar first"); return }
    const n = new Date()
    const base = anchor.getTime() > n.getTime() || anchor.getTime() < startOfDay(n).getTime() ? new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), 9) : new Date(Math.ceil(n.getTime() / 1800000) * 1800000)
    const s = at?.start ?? base, e = at?.end ?? new Date(s.getTime() + 3600000)
    const d = blankDraft(s, e, defaultCal)
    if (guest) { d.guests = [guest]; d.title = `Meeting with ${guest.name || guest.email}` }
    setPop(null); setQuick(null)
    setEditor({ draft: d })
  }
  const edit = (o: Occ) => {
    const master = masterOf(o)
    setPop(null)
    setEditor({ draft: draftFrom(master, tz, me.addresses), ev: master })
  }

  /** Quick meeting: the next free 30 minutes in working hours (08:00–18:00) over the next 5 days. */
  const meet = async (p: { name: string; email: string }) => {
    const n = new Date()
    let list: JEvent[] = []
    try { list = await api.window(n, addDays(n, 6)) } catch { /* fall back to what's loaded */ list = events ?? [] }
    const busy = occurrences(list, n, addDays(n, 6), tz).filter((o) => !o.allDay && o.ev.freeBusyStatus !== "free" && myStatus(o.ev, me.addresses) !== "declined")
    let s = new Date(Math.ceil(n.getTime() / 1800000) * 1800000)
    for (let i = 0; i < 6 * 48; i++, s = new Date(s.getTime() + 1800000)) {
      const h = s.getHours(), dow = s.getDay()
      if (h < 8 || h >= 18 || dow === 0 || dow === 6) continue
      const e = new Date(s.getTime() + 1800000)
      if (!busy.some((o) => o.start < e && o.end > s)) { newEvent(p, { start: s, end: e }); return }
    }
    newEvent(p)
  }

  const emailGuests = (o: Occ) => {
    const to = guestsOf(masterOf(o)).filter((g) => !me.addresses.includes(g.email)).map((g) => g.email).join(", ")
    setPop(null)
    setCompose({ to, subject: o.title, body: "" })
  }
  const sendMail = async (c: { to: string; cc: string; bcc?: string; subject: string; body: string; attachments?: { blobId: string; name: string; type: string; size: number }[] }) => {
    const [boxes, ids] = await Promise.all([client.mailboxes(), client.identities()])
    const draftsId = roleId(boxes, "drafts"), sentId = roleId(boxes, "sent"), idn = ids[0]
    if (!draftsId || !sentId || !idn) throw new Error("Your Drafts or Sent folder or sending address is missing.")
    await client.sendEx({ identityId: idn.id, from: { name: idn.name || null, email: idn.email }, to: parseAddresses(c.to), cc: parseAddresses(c.cc), bcc: parseAddresses(c.bcc ?? ""), subject: c.subject, body: c.body, draftsId, sentId, attachments: c.attachments })
    setCompose(null)
    notify("Message sent")
  }

  /* ---------------- calendars ---------------- */

  const patchCal = async (c: Cal, patch: Partial<Cal>, okText?: string) => {
    setCals((l) => l?.map((x) => (x.id === c.id ? { ...x, ...patch } : x)) ?? l)
    try { await api.updateCalendar(c.id, patch); if (okText) notify(okText) } catch (e) { setCals((l) => l?.map((x) => (x.id === c.id ? c : x)) ?? l); notify(`Couldn’t update the calendar: ${msg(e)}`) }
  }
  const only = async (c: Cal) => {
    for (const x of cals ?? []) { const v = x.id === c.id; if ((x.isVisible !== false) !== v) await patchCal(x, { isVisible: v }) }
  }

  /* ---------------- keyboard ---------------- */

  const selectedOcc = occs.find((o) => o.key === selected) ?? (pop ? pop.o : null)
  // One stable window listener that always calls the latest handler; blockers are read from the DOM.
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => undefined)
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e)
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  }, [])
  {
    keyRef.current = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      const dialog = document.querySelector("[role=dialog]:not([data-cal-popover]):not([data-state=closed]), [role=alertdialog], [role=menu], [data-cal=quick-create], [data-cal=editor]")
      if (dialog || compose) return
      const k = e.key
      const act = (fn: () => void) => { e.preventDefault(); fn() }
      if (k === "Escape" && (pop || selected)) act(() => { setPop(null); setSelected(null) })
      else if (k === "d" || k === "D") act(() => setView("day"))
      else if (k === "3") act(() => setView("3day"))
      else if (k === "w" || k === "W") act(() => setView("week"))
      else if (k === "m" || k === "M") act(() => setView("month"))
      else if (k === "a" || k === "A") act(() => setView("agenda"))
      else if (k === "t" || k === "T") act(today)
      else if (k === "j" || k === "J" || k === "ArrowRight" || k === "n") act(() => step(1))
      else if (k === "k" || k === "K" || k === "ArrowLeft" || k === "p") act(() => step(-1))
      else if (k === "c" || k === "C") act(() => newEvent())
      else if (k === "[") act(() => { if (phone) return; if (tablet) setSideSheet((v) => !v); else { setSidebar(!sidebar); prefs.set("cal.sidebar", !sidebar) } })
      else if (k === "z" || k === "Z") { if (undoRef.current) act(() => { const u = undoRef.current; undoRef.current = null; u?.() }) }
      else if (k === "f" || k === "F") { if (showPanel) act(() => document.getElementById("cal-meet-with")?.focus()) }
      else if ((k === "e" || k === "E") && selectedOcc && canMove(selectedOcc)) act(() => edit(selectedOcc))
      else if ((k === "Backspace" || k === "Delete") && selectedOcc && writable(selectedOcc.calId)) act(() => remove(selectedOcc))
    }
  }

  /* ---------------- render ---------------- */

  const open = (o: Occ, rect: DOMRect) => { setQuick(null); setSelected(o.key); setPop({ o, rect }) }
  const wk = isoWeek(view === "month" ? addDays(from, 7) : from)
  const title = (() => {
    if (phone) {
      if (view === "day") return anchor.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })
      const last = addDays(to, -1)
      if (view === "3day") return `${from.toLocaleDateString([], { day: "numeric", month: "short" })} – ${last.toLocaleDateString([], { day: "numeric", month: "short" })}`
      return from.toLocaleDateString([], { month: "long", year: "numeric" })
    }
    if (view === "month") return anchor.toLocaleDateString([], { month: "long", year: "numeric" })
    if (view === "day") return anchor.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })
    if (view === "agenda") return `${from.toLocaleDateString([], { day: "numeric", month: "short" })} – ${addDays(to, -1).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}`
    const last = addDays(to, -1)
    if (from.getMonth() === last.getMonth()) return from.toLocaleDateString([], { month: "long", year: "numeric" })
    return `${from.toLocaleDateString([], { day: "numeric", month: "short" })} – ${last.toLocaleDateString([], { day: "numeric", month: "short", year: from.getFullYear() === last.getFullYear() ? undefined : "numeric" })}${from.getFullYear() === last.getFullYear() ? `, ${last.getFullYear()}` : ""}`
  })()
  const sidebarBody = (
    <div className="min-h-0 flex-1 overflow-y-auto">
            <MiniMonth anchor={anchor} from={view === "agenda" ? from : view === "month" ? new Date(anchor.getFullYear(), anchor.getMonth(), 1) : from}
              to={view === "agenda" ? addDays(from, 1) : view === "month" ? new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1) : to} now={now} onPick={(d) => { setPop(null); setAnchor(startOfDay(d)); setSideSheet(false) }} />
            <CalendarList cals={cals} error={calErr} account={me.email} colorOf={colorOfCal} onRetry={() => void loadCals()}
              onToggle={(c) => void patchCal(c, { isVisible: c.isVisible === false })}
              onOnly={(c) => void only(c)}
              onRename={(c, name) => patchCal(c, { name }, "Calendar renamed")}
              onColor={(c, color) => patchCal(c, { color })}
              onCreate={async (name, color) => {
                try { await api.createCalendar(name, color); await loadCals(); notify(`Created “${name}”`) } catch (e) { notify(`Couldn’t create the calendar: ${msg(e)}`) }
              }} />
          </div>
  )
  const popCal = pop ? cals?.find((c) => c.id === pop.o.calId) : undefined
  const anchorBox = (r: DOMRect) => <div style={{ position: "fixed", left: r.left, top: r.top, width: Math.max(1, r.width), height: Math.max(1, r.height), pointerEvents: "none" }} />

  return (
    <section className="flex h-full min-h-0 min-w-0 bg-background" aria-label="Calendar" data-cal="root">
      {showSidebar && (
        <aside className="flex w-[240px] shrink-0 flex-col border-e bg-panel" aria-label="Calendar sidebar" data-cal="sidebar">
          {sidebarBody}
          <SidebarFooter onCollapse={() => { setSidebar(false); prefs.set("cal.sidebar", false) }} />
        </aside>
      )}
      {tablet && !phone && (
        <Sheet open={sideSheet} onOpenChange={setSideSheet}>
          <SheetContent side="left" showCloseButton={false} className="w-[280px] gap-0 border-e bg-panel p-0" data-cal="sidebar-sheet" aria-describedby={undefined}>
            <SheetTitle className="sr-only">Calendars</SheetTitle>
            {sidebarBody}
          </SheetContent>
        </Sheet>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {phone ? (
        <header className="shrink-0 border-b" data-cal="toolbar">
          <div className="flex h-12 items-center gap-1 ps-3 pe-1">
            <h1 className="min-w-0 flex-1 text-xl font-semibold tracking-[-0.02em]" aria-live="polite" data-cal="title">
              <button type="button" onClick={() => setPickerOpen(true)} data-cal="date-picker" aria-haspopup="dialog" aria-label={`${title}. Choose a date`}
                className="-ms-2 flex h-11 max-w-full items-center gap-1 rounded-md px-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="truncate">{title}</span><ChevronDown className="size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
              </button>
            </h1>
            {view !== "agenda" && <>
              <IconBtn label={`Previous ${view === "3day" ? "3 days" : "day"}`} onClick={() => step(-1)} data-cal="prev" className="size-11 [&_svg]:size-5"><ChevronLeft /></IconBtn>
              <IconBtn label={`Next ${view === "3day" ? "3 days" : "day"}`} onClick={() => step(1)} data-cal="next" className="size-11 [&_svg]:size-5"><ChevronRight /></IconBtn>
            </>}
          </div>
          <div className="flex h-12 items-center gap-2 px-3 pb-1">
            <div className="flex h-11 min-w-0 flex-1 items-center rounded-md bg-panel" role="radiogroup" aria-label="View" data-cal="views">
              {PHONE_VIEWS.map((v) => (
                <button key={v.id} type="button" role="radio" aria-checked={view === v.id} onClick={() => setView(v.id)} data-view={v.id}
                  className={cn("h-full flex-1 rounded-md border px-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring", view === v.id ? "border-border bg-background font-semibold text-foreground" : "border-transparent text-ink-2")}>
                  {v.label}
                </button>
              ))}
            </div>
            <Button variant="outline" onClick={today} className="h-11 rounded-md px-3 text-sm" data-cal="today">Today</Button>
            <Button onClick={() => newEvent()} data-cal="new" aria-label="New event" className="size-11 rounded-md bg-brand p-0 text-brand-foreground hover:bg-brand-hover"><Plus className="size-5" aria-hidden="true" /></Button>
          </div>
        </header>
        ) : (
        <header className="flex h-12 shrink-0 items-center gap-1.5 border-b px-3" data-cal="toolbar">
          {!phone && !showSidebar && <IconBtn label={tablet ? "Show calendars" : "Show sidebar"} keys="[" onClick={() => { if (tablet) setSideSheet(true); else { setSidebar(true); prefs.set("cal.sidebar", true) } }}><PanelLeft /></IconBtn>}
          <h1 className="ms-1 min-w-0 truncate text-xl font-semibold tracking-[-0.02em]" aria-live="polite" data-cal="title">{title}</h1>
          {(view === "week" || view === "3day") && !tablet && <span className="shrink-0 font-mono text-[11px] text-muted-foreground" title="ISO week number">W{wk}</span>}
          <div className="flex-1" />
          <Button variant="outline" onClick={today} className="h-7 rounded-md px-2.5 text-[13px]" data-cal="today">Today</Button>
          <IconBtn label={`Previous ${view === "agenda" ? "period" : view === "3day" ? "3 days" : view}`} keys="K" onClick={() => step(-1)} data-cal="prev"><ChevronLeft /></IconBtn>
          <IconBtn label={`Next ${view === "agenda" ? "period" : view === "3day" ? "3 days" : view}`} keys="J" onClick={() => step(1)} data-cal="next"><ChevronRight /></IconBtn>
          {!phone && (narrow ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-7 gap-1 rounded-md px-2.5 text-[13px]" aria-label="Change view" data-cal="view-menu">{VIEWS.find((v) => v.id === view)!.label}<ChevronDown aria-hidden="true" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40 rounded-lg">
                <DropdownMenuRadioGroup value={view} onValueChange={(v) => setView(v as View)}>
                  {VIEWS.map((v) => <DropdownMenuRadioItem key={v.id} value={v.id} className="h-8 text-[13px]">{v.label}<Key className="ms-auto">{v.key}</Key></DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className="ms-1 flex h-7 items-center rounded-md border p-0.5" role="radiogroup" aria-label="View" data-cal="views">
              {VIEWS.map((v) => (
                <button key={v.id} type="button" role="radio" aria-checked={view === v.id} onClick={() => setView(v.id)} data-view={v.id} title={`${v.label} (${v.key})`}
                  className={cn("h-full rounded-[4px] px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring", view === v.id ? "bg-panel font-semibold text-foreground" : "text-ink-2 hover:text-foreground")}>
                  {v.label}
                </button>
              ))}
            </div>
          ))}
          {!phone && (
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" aria-label="View options: density and time zones" className="ms-1 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-ink-2 outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring" data-cal="options">
                  <span className="font-mono text-[11px] tabular-nums">{new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value}</span>
                  <SlidersHorizontal className="size-4 stroke-[1.5]" aria-hidden="true" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 gap-3 rounded-lg p-3">
                <div className="grid gap-1.5">
                  <Label className="text-xs text-muted-foreground">Density</Label>
                  <div className="flex h-7 rounded-md border p-0.5" role="radiogroup" aria-label="Density">
                    {(["compact", "default", "roomy"] as const).map((k) => (
                      <button key={k} type="button" role="radio" aria-checked={density === k} onClick={() => { setDensity(k); prefs.set("cal.density", k) }}
                        className={cn("flex-1 rounded-[4px] text-[13px] capitalize", density === k ? "bg-panel font-semibold" : "text-ink-2 hover:text-foreground")}>{k === "compact" ? "dense" : k}</button>
                    ))}
                  </div>
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs text-muted-foreground">Your time zone</Label>
                  <p className="text-[13px]">{tz.replace(/_/g, " ")}</p>
                </div>
                <div className="grid gap-1.5">
                  <Label className="text-xs text-muted-foreground" htmlFor="cal-tz2">Second time zone</Label>
                  <Select value={tz2 ?? "none"} onValueChange={(v) => { const z = v === "none" ? null : v; setTz2(z); prefs.set("cal.tz2", z) }}>
                    <SelectTrigger id="cal-tz2" className="h-8 w-full text-[13px]"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {ZONES.filter((z) => z !== tz).map((z) => <SelectItem key={z} value={z}>{z.replace(/_/g, " ")}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {wide && (
                  <label className="flex items-center justify-between text-[13px]">Show the side panel
                    <Switch checked={panelPref} onCheckedChange={(v) => { setPanelPref(v); prefs.set("cal.panel", v) }} aria-label="Show the side panel" />
                  </label>
                )}
              </PopoverContent>
            </Popover>
          )}
          {wide && !panelPref && !phone && <IconBtn label="Show the side panel" onClick={() => { setPanelPref(true); prefs.set("cal.panel", true) }}><PanelRight /></IconBtn>}
          <Button onClick={() => newEvent()} data-cal="new" aria-label="New event" className="ms-1 h-7 gap-1.5 rounded-md bg-brand px-2.5 text-[13px] text-brand-foreground hover:bg-brand-hover">
            <Plus aria-hidden="true" /><span className="hidden sm:inline">New event</span><Key tone="onBrand" className="hidden sm:inline-flex">C</Key>
          </Button>
        </header>
        )}

        {error && (
          <div className="flex h-10 shrink-0 items-center gap-3 border-b bg-panel px-4 text-[13px]" role="alert" data-cal="error">
            <span className="min-w-0 flex-1 truncate">Couldn’t sync your calendar. {error}</span>
            <Button variant="outline" size="sm" className="h-7" onClick={() => void load()}><RotateCw aria-hidden="true" /> Try again</Button>
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            {view === "month" ? (
              <MonthView anchor={anchor} occs={occs} now={now} me={me.addresses} loading={loading} selectedKey={selected} colorOf={colorOf} canMove={canMove}
                onOpen={open} onMove={move} onDay={goDay}
                onCreate={(d, rect) => openCreate(d, addDays(d, 1), rect, true)} />
            ) : view === "agenda" ? (
              <AgendaView from={from} days={agendaDays} occs={occs} now={now} me={me.addresses} loading={loading} selectedKey={selected} colorOf={colorOf}
                onOpen={open} onMore={() => setAgendaDays((n) => n + 30)} onCreate={() => newEvent()} phone={phone} />
            ) : (
              <div className="flex min-h-0 flex-1 flex-col pointer-coarse:touch-pan-y" data-cal="swipe"
                onPointerDown={phone ? (e) => { if (e.pointerType === "touch") swipe.current = { x: e.clientX, y: e.clientY } } : undefined}
                onPointerUp={phone ? (e) => {
                  const s0 = swipe.current; swipe.current = null
                  if (!s0 || e.pointerType !== "touch") return
                  const dx = e.clientX - s0.x, dy = e.clientY - s0.y
                  if (Math.abs(dx) > 56 && Math.abs(dx) > 1.6 * Math.abs(dy)) step(dx < 0 ? 1 : -1)
                } : undefined}
                onPointerCancel={() => { swipe.current = null }}>
              <TimeGrid compact={phone} days={days} occs={occs} hour={hour} now={now} tz={tz} tz2={tz2} me={me.addresses} loading={loading} selectedKey={selected}
                pending={quick ? { start: quick.start, end: quick.end, allDay: quick.draft.allDay } : null} scrollKey={`${view}:${fromT}`}
                colorOf={colorOf} canMove={canMove} onCreate={openCreate} onOpen={open} onChange={move} onDay={goDay} />
              </div>
            )}
          </div>
          {showPanel && <RightPanel upcoming={upNext} now={now} people={people} me={me.addresses} colorOf={colorOf} onOpen={open} onMeet={(p) => void meet(p)} />}
        </div>
      </div>

      {phone && (
        <Sheet open={Boolean(pop)} onOpenChange={(o) => { if (!o) setPop(null) }}>
          <SheetContent side="bottom" showCloseButton={false} data-cal-popover="" aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}
            className="gap-0 rounded-t-xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <SheetTitle className="sr-only">{pop?.o.title ?? "Event"}</SheetTitle>
            {pop && (
              <EventPopover sheet o={pop.o} calName={popCal ? calLabel(popCal) : "Calendar"} color={colorOf(pop.o.calId)} me={me.addresses} tz={tz}
                canEdit={canMove(pop.o)} canDelete={writable(pop.o.calId)} onClose={() => setPop(null)} onEdit={() => edit(pop.o)} onDelete={() => remove(pop.o)}
                onRsvp={(s) => rsvp(pop.o, s)} onEmail={() => emailGuests(pop.o)} />
            )}
          </SheetContent>
        </Sheet>
      )}
      <Sheet open={phone && pickerOpen} onOpenChange={setPickerOpen}>
        <SheetContent side="bottom" data-cal="picker" aria-describedby={undefined} className="gap-0 rounded-t-xl p-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <SheetTitle className="sr-only">Choose a date</SheetTitle>
          <div className="pt-8">
            <MiniMonth touch anchor={anchor} from={view === "agenda" ? from : from} to={view === "agenda" ? addDays(from, 1) : to} now={now}
              onPick={(d) => { setPop(null); setAnchor(startOfDay(d)); setPickerOpen(false) }} />
          </div>
        </SheetContent>
      </Sheet>
      <Popover open={!phone && Boolean(pop)} onOpenChange={(o) => { if (!o) setPop(null) }}>
        {pop && <PopoverAnchor asChild>{anchorBox(pop.rect)}</PopoverAnchor>}
        <PopoverContent side="right" align="start" sideOffset={8} collisionPadding={12} data-cal-popover="" aria-label={pop?.o.title ?? "Event"}
          className="w-[360px] gap-0 rounded-lg bg-background p-4" onOpenAutoFocus={(e) => e.preventDefault()} onCloseAutoFocus={(e) => e.preventDefault()}>
          {pop && (
            <EventPopover o={pop.o} calName={popCal ? calLabel(popCal) : "Calendar"} color={colorOf(pop.o.calId)} me={me.addresses} tz={tz}
              canEdit={canMove(pop.o)} canDelete={writable(pop.o.calId)} onClose={() => setPop(null)} onEdit={() => edit(pop.o)} onDelete={() => remove(pop.o)}
              onRsvp={(s) => rsvp(pop.o, s)} onEmail={() => emailGuests(pop.o)} />
          )}
        </PopoverContent>
      </Popover>

      <Popover open={!phone && Boolean(quick)} onOpenChange={(o) => { if (!o) setQuick(null) }}>
        {quick && <PopoverAnchor asChild>{anchorBox(quick.rect)}</PopoverAnchor>}
        <PopoverContent side="right" align="start" sideOffset={8} collisionPadding={12} className="w-[360px] gap-0 rounded-lg bg-background p-4" aria-label="New event" onCloseAutoFocus={(e) => e.preventDefault()}>
          {quick && cals && (
            <QuickCreate draft={quick.draft} start={quick.start} end={quick.end} cals={cals.filter((c) => writable(c.id))} colorOf={colorOfCal} people={people} me={me.addresses}
              onSave={(d) => save(d, d.guests.length > 0)} onMore={(d) => { setQuick(null); setEditor({ draft: d }) }} onClose={() => setQuick(null)} />
          )}
        </PopoverContent>
      </Popover>

      {editor && cals && (
        <EventEditor draft={editor.draft} cals={cals} colorOf={colorOfCal} people={people} me={me} tz={tz} api={api} series={Boolean(editor.ev?.recurrenceRules?.length)}
          conflicts={conflicts(editor.ev?.id)} phone={phone} onSave={save} onClose={() => setEditor(null)}
          onDelete={editor.ev ? () => { const ev = editor.ev!; remove(occurrences([ev], new Date(0), new Date(8.64e15), tz)[0] ?? { key: ev.id, ev, title: ev.title || "(no title)", start: new Date(), end: new Date(), allDay: false, calId: Object.keys(ev.calendarIds)[0] ?? "" }) } : undefined} />
      )}

      <AlertDialog open={Boolean(ask)} onOpenChange={(o) => { if (!o) setAsk(null) }}>
        <AlertDialogContent data-cal="ask">
          <AlertDialogHeader>
            <AlertDialogTitle>{ask?.title}</AlertDialogTitle>
            <AlertDialogDescription>{ask?.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            {ask?.no && <Button variant="outline" data-cal="ask-no" onClick={() => { const a = ask; setAsk(null); a.onNo?.() }}>{ask.no}</Button>}
            <AlertDialogAction variant={ask?.destructive ? "destructive" : "default"} data-cal="ask-yes" onClick={() => { const a = ask; setAsk(null); a?.onYes() }}>{ask?.yes}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {compose && (
        <Compose init={compose} from={me.email} onSend={sendMail} onUpload={(f) => client.upload(f)} contacts={people.map((p) => ({ name: p.name, email: p.email }))}
          onClose={() => setCompose(null)} domain={me.email.split("@")[1] ?? ""} />
      )}
    </section>
  )
}
