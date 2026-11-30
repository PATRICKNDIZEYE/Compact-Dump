// "Meet": the Calendar's own event editor, opened here with the contact already a guest and the next
// free half hour in working hours selected. Saving sends a real invitation (Stalwart iTIP).
// Loaded lazily so the calendar code only downloads when someone schedules a meeting.
import { useEffect, useMemo, useState } from "react"

import { CalendarApi, type Person } from "@/calendar/api"
import { EventEditor } from "@/calendar/EventEditor"
import { blankDraft, eventFromDraft, myStatus, occurrences, type Cal, type Draft, type JEvent } from "@/calendar/model"
import { addDays, userTimeZone } from "@/calendarTime"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import type { JmapClient } from "@/jmap"
import type { Contact } from "./model"
import { message } from "./ui"

interface Props { client: JmapClient; contact: Contact; onClose: () => void; onDone: (text: string) => void }

export default function MeetDialog({ client, contact, onClose, onDone }: Props) {
  const api = useMemo(() => new CalendarApi(client), [client])
  const tz = userTimeZone()
  const [ready, setReady] = useState<{ cals: Cal[]; people: Person[]; me: { addresses: string[]; name: string; email: string }; draft: Draft; events: JEvent[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const [cals, me] = await Promise.all([api.calendars(), api.myAddresses()])
        const now = new Date()
        const [people, events] = await Promise.all([api.people(me.addresses).catch(() => []), api.window(now, addDays(now, 6)).catch(() => [] as JEvent[])])
        // Next free 30 minutes between 08:00 and 18:00 on a weekday.
        const busy = occurrences(events, now, addDays(now, 6), tz).filter((o) => !o.allDay && o.ev.freeBusyStatus !== "free" && myStatus(o.ev, me.addresses) !== "declined")
        let s = new Date(Math.ceil(now.getTime() / 1800000) * 1800000), end = new Date(s.getTime() + 1800000)
        for (let i = 0; i < 6 * 48; i++, s = new Date(s.getTime() + 1800000)) {
          const h = s.getHours(), dow = s.getDay()
          if (h < 8 || h >= 18 || dow === 0 || dow === 6) continue
          const e = new Date(s.getTime() + 1800000)
          if (!busy.some((o) => o.start < e && o.end > s)) { end = e; break }
        }
        const start = new Date(end.getTime() - 1800000)
        const cal = cals.find((c) => c.isDefault) ?? cals[0]
        if (!cal) throw new Error("There’s no calendar to add the meeting to.")
        const draft = { ...blankDraft(start, end, cal.id), title: `Meeting with ${contact.name}`, guests: [{ name: contact.name, email: contact.emails[0] ?? "" }] }
        if (live) setReady({ cals, people, me, draft, events })
      } catch (e) { if (live) setError(message(e)) }
    })()
    return () => { live = false }
  }, [api, contact, tz])

  if (error) {
    return (
      <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
        <DialogContent className="max-w-sm gap-3"><DialogTitle>Couldn’t open the calendar</DialogTitle><DialogDescription role="alert">{error}</DialogDescription></DialogContent>
      </Dialog>
    )
  }
  if (!ready) return null
  const save = async (d: Draft, send: boolean) => {
    await api.create(eventFromDraft(d, tz, { email: ready.me.email, name: ready.me.name }), send)
    const n = d.guests.length
    onDone(send && n ? `Invitation sent to ${n} ${n === 1 ? "guest" : "guests"}` : "Event created")
  }
  return (
    <EventEditor draft={ready.draft} cals={ready.cals} colorOf={() => "#5C6672"} people={ready.people} me={ready.me} tz={tz} api={api} series={false}
      conflicts={(s, e) => occurrences(ready.events, s, e, tz).filter((o) => !o.allDay && o.ev.freeBusyStatus !== "free")} onSave={save} onClose={onClose} />
  )
}
