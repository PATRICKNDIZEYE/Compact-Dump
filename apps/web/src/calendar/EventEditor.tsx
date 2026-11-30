// Full event editor (spec §6): title, time, all-day, repeat, guests with free/busy, video link,
// location, calendar, reminder, busy/free, notes. Saving with guests sends real invitations (Stalwart iTIP).
import { AlignLeft, Bell, CalendarDays, Clock3, MapPin, Repeat, Trash2, Users, Video, X } from "lucide-react"
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { PersonAvatar } from "@/frame/bits"
import { describeRule, zonedToUtc, type DayCode } from "@/calendarTime"
import type { CalendarApi, FreeBusy, Person } from "./api"
import { calLabel, draftError, type Cal, type Draft, type Occ } from "./model"
import { GuestInput } from "./GuestInput"
import { STATUS_LABEL } from "./ui"

interface Props {
  draft: Draft
  cals: Cal[]
  colorOf: (c: Cal) => string
  people: Person[]
  me: { email: string; name: string; addresses: string[] }
  tz: string
  api: CalendarApi
  series: boolean
  /** My own events overlapping a time range (excluding the one being edited). */
  conflicts: (start: Date, end: Date) => Occ[]
  onSave: (d: Draft, send: boolean) => Promise<void>
  onDelete?: () => void
  onClose: () => void
  /** Phone: a full-screen sheet with 44px controls. */
  phone?: boolean
}

const WEEK: DayCode[] = ["mo", "tu", "we", "th", "fr", "sa", "su"]
const REMINDERS: [number, string][] = [[-1, "No reminder"], [0, "At start time"], [5, "5 minutes before"], [10, "10 minutes before"], [15, "15 minutes before"], [30, "30 minutes before"], [60, "1 hour before"], [1440, "1 day before"]]

function Row({ icon, label, children, className }: { icon: ReactNode; label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid grid-cols-[20px_1fr] items-start gap-x-3", className)}>
      <span className="flex h-8 items-center text-muted-foreground [&_svg]:size-4 [&_svg]:stroke-[1.5]" aria-hidden="true" title={label}>{icon}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

const domainOf = (e: string) => e.split("@")[1]?.toLowerCase() ?? ""

export function EventEditor({ draft, cals, colorOf, people, me, tz, api, series, conflicts, onSave, onDelete, onClose, phone }: Props) {
  const [d, setD] = useState(draft)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [send, setSend] = useState(true)
  const [fb, setFb] = useState<Record<string, FreeBusy | "loading">>({})
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const writable = cals.filter((c) => c.myRights?.mayWriteAll !== false || c.myRights?.mayWriteOwn)
  const hadGuests = draft.guests.length > 0

  const range = useMemo(() => {
    try {
      if (d.allDay) return { s: new Date(`${d.startDate}T00:00:00`), e: new Date(new Date(`${d.endDate}T00:00:00`).getTime() + 86400000) }
      return { s: zonedToUtc(`${d.startDate}T${d.startTime}:00`, tz), e: zonedToUtc(`${d.endDate}T${d.endTime}:00`, tz) }
    } catch { return null }
  }, [d.allDay, d.startDate, d.startTime, d.endDate, d.endTime, tz])
  const mine = range && range.e > range.s ? conflicts(range.s, range.e) : []

  // Free/busy for each guest at the chosen time (only colleagues whose calendars are shared with me).
  const guestKey = d.guests.map((g) => g.email).join(",")
  useEffect(() => {
    if (!range || range.e <= range.s || !d.guests.length) return
    let live = true
    const t = setTimeout(() => {
      for (const g of d.guests) {
        setFb((x) => ({ ...x, [g.email]: "loading" }))
        api.freeBusy(g.email, range.s, range.e).then((r) => { if (live) setFb((x) => ({ ...x, [g.email]: r })) })
      }
    }, 350)
    return () => { live = false; clearTimeout(t) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guestKey, range?.s.getTime(), range?.e.getTime()])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const bad = draftError(d)
    if (bad) { setError(bad); return }
    setBusy(true); setError(null)
    try { await onSave(d, (d.guests.length > 0 || hadGuests) && send) } catch (x) { setError(x instanceof Error ? x.message : "Couldn’t save the event."); setBusy(false) }
  }

  // Keep the end after the start when the start moves (keeps the duration).
  const moveStart = (date: string, time: string) => {
    if (d.allDay) {
      const span = (new Date(d.endDate).getTime() - new Date(d.startDate).getTime())
      const end = new Date(new Date(date).getTime() + Math.max(0, span)).toISOString().slice(0, 10)
      set({ startDate: date, endDate: end })
      return
    }
    const old = new Date(`${d.startDate}T${d.startTime}:00`).getTime(), oldEnd = new Date(`${d.endDate}T${d.endTime}:00`).getTime()
    const ns = new Date(`${date}T${time}:00`).getTime()
    if (Number.isNaN(old) || Number.isNaN(ns) || Number.isNaN(oldEnd)) { set({ startDate: date, startTime: time }); return }
    const ne = new Date(ns + Math.max(15 * 60000, oldEnd - old))
    const pad = (n: number) => String(n).padStart(2, "0")
    set({ startDate: date, startTime: time, endDate: `${ne.getFullYear()}-${pad(ne.getMonth() + 1)}-${pad(ne.getDate())}`, endTime: `${pad(ne.getHours())}:${pad(ne.getMinutes())}` })
  }

  const ruleText = d.freq === "none" ? "" : describeRule({
    frequency: d.freq, interval: d.interval, ...(d.freq === "weekly" ? { byDay: d.days.map((day) => ({ day })) } : {}),
    ...(d.ends === "count" ? { count: d.count } : d.ends === "until" ? { until: `${d.until}T23:59:59` } : {}),
  }, `${d.startDate}T${d.startTime || "00:00"}:00`)

  const fbText = (email: string) => {
    const s = fb[email]
    if (domainOf(email) !== domainOf(me.email)) return <span className="text-muted-foreground">External · free/busy unavailable</span>
    if (!s || s === "loading") return <span className="text-muted-foreground">Checking…</span>
    if (s.state === "free") return <span className="text-ink-2">Free</span>
    if (s.state === "busy") return <span className="font-medium text-foreground">Busy at this time</span>
    return <span className="text-muted-foreground">Free/busy unavailable</span>
  }

  const field = "h-8 rounded-md text-[13px] pointer-coarse:h-11 pointer-coarse:text-base"
  const trig = "data-[size=default]:pointer-coarse:h-11 pointer-coarse:text-base"
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent data-cal="editor" showCloseButton={false} onFocusOutside={(e) => e.preventDefault()} className={cn("gap-0 overflow-hidden rounded-lg p-0 sm:max-w-[720px] max-h-[calc(100vh-48px)]", phone && "inset-0 top-0 start-0 h-svh max-h-svh w-screen max-w-none translate-x-0 translate-y-0 rounded-none ring-0 sm:max-w-none")}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void submit(e as unknown as FormEvent) } }}>
        <form onSubmit={submit} className={cn("flex min-h-0 flex-col", phone ? "h-svh" : "max-h-[calc(100vh-48px)]")}>
          <div className={cn("flex h-12 shrink-0 items-center gap-2 border-b px-5", phone && "h-14 px-3")}>
            <DialogTitle className="flex-1 text-[15px] font-semibold">{d.id ? "Edit event" : "New event"}</DialogTitle>
            <DialogDescription className="sr-only">Title, time, guests, place and notes for this event.</DialogDescription>
            <Button type="button" variant="ghost" size="icon" className="size-7 pointer-coarse:size-11" aria-label="Close" onClick={onClose} disabled={busy}><X aria-hidden="true" /></Button>
          </div>

          <div className={cn("flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4", phone && "px-3")}>
            <div className="grid grid-cols-[20px_1fr] gap-x-3">
              <span />
              <input id="ev-title" autoFocus value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="Add a title" aria-label="Title"
                className="h-11 w-full rounded-md border border-transparent bg-transparent px-2 -mx-2 text-xl font-medium tracking-[-0.02em] outline-none placeholder:text-muted-foreground hover:border-border focus:border-ring focus:ring-2 focus:ring-ring/30" />
            </div>
            {series && <p className="-mt-2 ps-8 text-xs text-muted-foreground">Changes apply to every event in this series.</p>}

            <Row icon={<Clock3 />} label="Time">
              <div className="flex flex-wrap items-center gap-2">
                <Input id="ev-date" type="date" aria-label="Start date" value={d.startDate} onChange={(e) => moveStart(e.target.value, d.startTime)} className={cn(field, "w-[150px]")} />
                {!d.allDay && <Input id="ev-from" type="time" step={900} aria-label="Start time" value={d.startTime} onChange={(e) => moveStart(d.startDate, e.target.value)} className={cn(field, "w-[110px] font-mono")} />}
                <span className="text-muted-foreground">–</span>
                {!d.allDay && <Input id="ev-to" type="time" step={900} aria-label="End time" value={d.endTime} onChange={(e) => set({ endTime: e.target.value })} className={cn(field, "w-[110px] font-mono")} />}
                <Input id="ev-end-date" type="date" aria-label="End date" value={d.endDate} onChange={(e) => set({ endDate: e.target.value })} className={cn(field, "w-[150px]")} />
              </div>
              <div className="mt-2 flex items-center gap-4 text-[13px]">
                <label className="flex min-h-8 items-center gap-2 pointer-coarse:min-h-11"><Switch checked={d.allDay} onCheckedChange={(v) => set({ allDay: v })} aria-label="All day" data-cal="all-day-switch" /> All day</label>
                {!d.allDay && <span className="text-xs text-muted-foreground">{tz.replace(/_/g, " ")}</span>}
              </div>
            </Row>

            <Row icon={<Repeat />} label="Repeat">
              <div className="flex flex-wrap items-center gap-2">
                <Select value={d.freq} onValueChange={(v) => set({ freq: v as Draft["freq"] })}>
                  <SelectTrigger aria-label="Repeat" className={cn("h-8 w-[170px] text-[13px]", trig)} data-cal="repeat"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Does not repeat</SelectItem>
                    <SelectItem value="daily">Daily</SelectItem>
                    <SelectItem value="weekly">Weekly</SelectItem>
                    <SelectItem value="monthly">Monthly</SelectItem>
                    <SelectItem value="yearly">Yearly</SelectItem>
                  </SelectContent>
                </Select>
                {d.freq !== "none" && (
                  <>
                    <label className="flex items-center gap-1.5 text-[13px] text-ink-2">every
                      <Input type="number" min={1} max={99} value={d.interval} aria-label="Repeat interval" onChange={(e) => set({ interval: Math.max(1, Number(e.target.value) || 1) })} className={cn(field, "w-14 font-mono")} />
                      {{ daily: "days", weekly: "weeks", monthly: "months", yearly: "years" }[d.freq]}
                    </label>
                    <Select value={d.ends} onValueChange={(v) => set({ ends: v as Draft["ends"] })}>
                      <SelectTrigger aria-label="Ends" className={cn("h-8 w-[130px] text-[13px]", trig)}><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="never">Never ends</SelectItem>
                        <SelectItem value="until">Ends on</SelectItem>
                        <SelectItem value="count">Ends after</SelectItem>
                      </SelectContent>
                    </Select>
                    {d.ends === "until" && <Input type="date" aria-label="Repeat until" value={d.until} onChange={(e) => set({ until: e.target.value })} className={cn(field, "w-[150px]")} />}
                    {d.ends === "count" && <label className="flex items-center gap-1.5 text-[13px] text-ink-2"><Input type="number" min={1} max={999} aria-label="Number of times" value={d.count} onChange={(e) => set({ count: Math.max(1, Number(e.target.value) || 1) })} className={cn(field, "w-16 font-mono")} /> times</label>}
                  </>
                )}
              </div>
              {d.freq === "weekly" && (
                <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label="Repeat on">
                  {WEEK.map((day) => {
                    const on = d.days.includes(day)
                    return (
                      <button key={day} type="button" aria-pressed={on} aria-label={{ mo: "Monday", tu: "Tuesday", we: "Wednesday", th: "Thursday", fr: "Friday", sa: "Saturday", su: "Sunday" }[day]}
                        onClick={() => set({ days: on ? (d.days.length > 1 ? d.days.filter((x) => x !== day) : d.days) : [...d.days, day].sort((a, b) => WEEK.indexOf(a) - WEEK.indexOf(b)) })}
                        className={cn("flex size-8 items-center justify-center rounded-full border text-xs font-medium outline-none pointer-coarse:size-11 focus-visible:ring-2 focus-visible:ring-ring",
                          on ? "border-brand bg-brand text-brand-foreground" : "text-ink-2 hover:bg-panel")}>
                        {day.slice(0, 2).replace(/^./, (c) => c.toUpperCase())}
                      </button>
                    )
                  })}
                </div>
              )}
              {ruleText && <p className="mt-1.5 text-xs text-muted-foreground">{ruleText}</p>}
            </Row>

            <Row icon={<Users />} label="Guests">
              <GuestInput people={people} exclude={[...me.addresses, ...d.guests.map((g) => g.email)]} onAdd={(g) => set({ guests: [...d.guests, g] })} />
              {(mine.length > 0 || d.guests.length > 0) && (
                <ul className="mt-2 flex flex-col" data-cal="editor-guests">
                  <li className="flex h-9 items-center gap-2.5 text-[13px]">
                    <PersonAvatar name={me.name || me.email} email={me.email} size={24} />
                    <span className="min-w-0 flex-1 truncate">{me.name || me.email} <span className="text-muted-foreground">(you{d.guests.length ? ", organiser" : ""})</span></span>
                    <span className="shrink-0 text-xs">{mine.length ? <span className="font-medium">Busy: {mine[0]!.title}{mine.length > 1 ? ` +${mine.length - 1}` : ""}</span> : <span className="text-ink-2">Free</span>}</span>
                  </li>
                  {d.guests.map((g) => (
                    <li key={g.email} className="group/g flex h-9 items-center gap-2.5 text-[13px] pointer-coarse:h-11" data-cal="editor-guest">
                      <PersonAvatar name={g.name || g.email} email={g.email} size={24} />
                      <span className="min-w-0 flex-1 truncate">{g.name || g.email}{g.name && <span className="ms-1.5 text-xs text-muted-foreground">{g.email}</span>}</span>
                      {g.status && g.status !== "needs-action" && <span className="shrink-0 text-xs text-ink-2">{STATUS_LABEL[g.status]}</span>}
                      <span className="shrink-0 text-xs" data-cal="freebusy">{fbText(g.email)}</span>
                      <button type="button" aria-label={`Remove ${g.name || g.email}`} onClick={() => set({ guests: d.guests.filter((x) => x.email !== g.email) })}
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded-md pointer-coarse:size-11 text-muted-foreground hover:bg-panel hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="size-3.5" aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
              )}
            </Row>

            <Row icon={<Video />} label="Video call">
              <Input id="ev-video" value={d.video} onChange={(e) => set({ video: e.target.value })} placeholder="Video call link (https://…)" aria-label="Video call link" className={field} inputMode="url" />
            </Row>
            <Row icon={<MapPin />} label="Location">
              <Input id="ev-loc" value={d.location} onChange={(e) => set({ location: e.target.value })} placeholder="Add a location" aria-label="Location" className={field} />
            </Row>
            <Row icon={<CalendarDays />} label="Calendar">
              <div className="flex flex-wrap items-center gap-2">
                <Select value={d.calId} onValueChange={(v) => set({ calId: v })}>
                  <SelectTrigger aria-label="Calendar" className={cn("h-8 min-w-[200px] text-[13px]", trig)} data-cal="calendar-select"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {writable.map((c) => (
                      <SelectItem key={c.id} value={c.id}><span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: colorOf(c) }} />{calLabel(c)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={d.busy ? "busy" : "free"} onValueChange={(v) => set({ busy: v === "busy" })}>
                  <SelectTrigger aria-label="Show me as" className={cn("h-8 w-[110px] text-[13px]", trig)}><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="busy">Busy</SelectItem><SelectItem value="free">Free</SelectItem></SelectContent>
                </Select>
              </div>
            </Row>
            <Row icon={<Bell />} label="Reminder">
              <Select value={String(d.reminder)} onValueChange={(v) => set({ reminder: Number(v) })}>
                <SelectTrigger aria-label="Reminder" className={cn("h-8 w-[200px] text-[13px]", trig)}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {[...REMINDERS, ...(REMINDERS.some(([m]) => m === d.reminder) ? [] : [[d.reminder, `${d.reminder} minutes before`] as [number, string]])].map(([m, label]) => <SelectItem key={m} value={String(m)}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Row>
            <Row icon={<AlignLeft />} label="Description">
              <Textarea id="ev-desc" rows={4} value={d.description} onChange={(e) => set({ description: e.target.value })} placeholder="Add a description or agenda" aria-label="Description" className="min-h-[88px] text-[13px] pointer-coarse:text-base" />
            </Row>
            {error && <p role="alert" className="ms-8 rounded-md border border-destructive/40 px-3 py-2 text-[13px] text-destructive">{error}</p>}
          </div>

          <div className={cn("flex shrink-0 flex-wrap items-center gap-2 border-t px-5 py-3", phone && "px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]")}>
            {onDelete && (
              <Button type="button" variant="ghost" data-cal="editor-delete" className="text-destructive hover:text-destructive pointer-coarse:h-11" onClick={onDelete} disabled={busy}>
                <Trash2 aria-hidden="true" /> Delete
              </Button>
            )}
            {(d.guests.length > 0 || hadGuests) && (
              <label className="ms-auto flex items-center gap-2 text-[13px] text-ink-2">
                <Checkbox checked={send} onCheckedChange={(v) => setSend(v === true)} aria-label="Email guests" data-cal="send-invites" />
                {d.id ? "Email guests about changes" : "Email invitations to guests"}
              </label>
            )}
            <div className={cn("flex gap-2", !(d.guests.length > 0 || hadGuests) && "ms-auto", phone && "w-full [&>button]:flex-1")}>
              <Button type="button" variant="outline" onClick={onClose} disabled={busy} className="pointer-coarse:h-11 pointer-coarse:px-4">Cancel</Button>
              <Button type="submit" data-cal="save" disabled={busy} className="pointer-coarse:h-11 pointer-coarse:px-4">{busy ? "Saving…" : d.guests.length && send ? (d.id ? "Save and send" : "Send invitations") : "Save"}</Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

