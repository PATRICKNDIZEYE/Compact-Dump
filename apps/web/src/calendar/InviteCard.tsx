// Actionable calendar invitation inside a message (iTIP over email, RFC 6047).
// Renders nothing unless the message has a text/calendar part. For a REQUEST it shows Yes/Maybe/No:
// if Stalwart already delivered the event into my calendar (internal senders) the reply updates that copy;
// otherwise (external senders) the event is imported first. Either way Stalwart emails the METHOD:REPLY.
// Usage in Mail: <InviteCard client={client} email={message} />
import { CalendarDays, Check, MapPin, Users } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import type { Email, JmapClient } from "@/jmap"
import { CalendarApi } from "./api"
import { EVENT_PROPS, guestsOf, locationText, myKey, occurrences, organizerAddr, whenText, type JEvent, type PartStat } from "./model"
import { STATUS_LABEL } from "./ui"

const isCal = (t?: string | null, n?: string | null) => /text\/calendar|application\/ics/i.test(t ?? "") || /\.ics$/i.test(n ?? "")

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; ev: JEvent; method: string; mine?: JEvent | null; me: string[]; myName: string; myEmail: string; defaultCal: string }

export function InviteCard({ client, email }: { client: JmapClient; email: Email }) {
  const part = email.attachments?.find((a) => isCal(a.type, a.name))
  const api = useMemo(() => new CalendarApi(client), [client])
  const [st, setSt] = useState<State>({ kind: "loading" })
  const [busy, setBusy] = useState<PartStat | "remove" | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!part) return
    let live = true
    setSt({ kind: "loading" }); setNote(null); setError(null)
    ;(async () => {
      const [parsed, who, cals] = await Promise.all([api.parse(part.blobId), api.myAddresses(), api.calendars()])
      const ev = parsed[0]
      if (!ev) throw new Error("This calendar attachment couldn’t be read.")
      const mine = ev.uid ? await api.byUid(ev.uid) : null
      if (live) setSt({ kind: "ready", ev, method: (ev.method ?? "request").toLowerCase(), mine, me: who.addresses, myName: who.name, myEmail: who.email, defaultCal: cals.find((c) => c.isDefault)?.id ?? cals[0]?.id ?? "" })
    })().catch((e) => { if (live) setSt({ kind: "error", message: e instanceof Error ? e.message : "Couldn’t read the invitation." }) })
    return () => { live = false }
  }, [api, part?.blobId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!part) return null
  if (st.kind === "loading") return <div className="my-3 flex max-w-[560px] flex-col gap-2 rounded-lg border p-4" role="status" aria-label="Loading invitation"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-5 w-2/3" /></div>
  if (st.kind === "error") return <p className="my-3 max-w-[560px] rounded-lg border px-4 py-3 text-[13px] text-muted-foreground" role="alert">{st.message}</p>

  const { ev, method, mine, me } = st
  const shown = mine ?? ev
  const occ = occurrences([{ ...shown, id: shown.id ?? "x", calendarIds: shown.calendarIds ?? {} }], new Date(0), new Date(8.64e15), Intl.DateTimeFormat().resolvedOptions().timeZone)[0]
  const guests = guestsOf(shown)
  const org = organizerAddr(ev)
  const orgGuest = guests.find((g) => g.email === org)
  const meKey = myKey(shown, me)
  const status = meKey ? (shown.participants?.[meKey]?.participationStatus ?? "needs-action") as PartStat : null
  const cancelled = method === "cancel" || shown.status === "cancelled"
  const replier = method === "reply" ? guests.find((g) => !me.includes(g.email)) : undefined
  const stale = mine && ev.sequence != null && mine.sequence != null && ev.sequence < mine.sequence
  const label = cancelled ? "Cancelled event" : method === "reply" ? "Reply" : (ev.sequence ?? 0) > 0 ? "Updated invitation" : "Invitation"

  const reply = async (s: PartStat) => {
    setBusy(s); setError(null)
    try {
      let target = mine
      if (!target) {
        // External invitation: import it into my calendar with my answer; Stalwart sends the REPLY.
        const base: Record<string, unknown> = {}
        for (const k of [...EVENT_PROPS, "uid", "sequence"]) if ((ev as unknown as Record<string, unknown>)[k] != null) base[k] = (ev as unknown as Record<string, unknown>)[k]
        const parts = { ...(ev.participants ?? {}) }
        const k = myKey(ev, me)
        if (!k) throw new Error("You aren’t on this invitation’s guest list.")
        parts[k] = { ...parts[k], participationStatus: s }
        const ev2 = { ...(base as Omit<JEvent, "id">), calendarIds: { [st.defaultCal]: true }, participants: parts }
        let id: string
        try { id = await api.create(ev2, true) } catch (x) {
          // The organiser's address can't be reached by email (e.g. its domain has no mail server):
          // keep the event, and say plainly that no reply went out.
          if (!(x instanceof Error && /scheduling method/i.test(x.message))) throw x
          id = await api.create(ev2, false)
          target = (await api.get([id]))[0] ?? null
          setSt({ ...st, mine: target })
          setNote(`Added to your calendar. Your reply couldn’t be emailed to ${org || "the organiser"}: their address doesn’t accept calendar replies.`)
          return
        }
        target = (await api.get([id]))[0] ?? null
      } else {
        const k = myKey(target, me)
        if (!k) throw new Error("You aren’t on this invitation’s guest list.")
        await api.rsvp(target.id, k, s)
        target = (await api.get([target.id]))[0] ?? target
      }
      setSt({ ...st, mine: target })
      setNote(`Reply sent to ${orgGuest?.name || org || "the organiser"}. ${s === "declined" ? "" : "It’s in your calendar."}`)
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t send your reply.") } finally { setBusy(null) }
  }
  const removeIt = async () => {
    if (!mine) return
    setBusy("remove"); setError(null)
    try { await api.destroy(mine.id, false); setSt({ ...st, mine: null }); setNote("Removed from your calendar.") } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t remove it.") } finally { setBusy(null) }
  }

  return (
    <section className="my-3 max-w-[560px] rounded-lg border bg-card p-4" aria-label={`${label}: ${ev.title ?? "event"}`} data-cal="invite-card" data-method={method}>
      <div className="flex items-center gap-2">
        <CalendarDays className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
        <span className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{label}</span>
        {mine && !cancelled && method !== "reply" && <span className="ms-auto text-xs text-muted-foreground">In your calendar</span>}
      </div>
      <h3 className={cn("mt-2 text-[15px] font-semibold", cancelled && "line-through")}>{shown.title || "(no title)"}</h3>
      {occ && <p className="mt-0.5 text-[13px] text-ink-2">{whenText(occ)}</p>}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {locationText(shown) && <span className="flex items-center gap-1"><MapPin className="size-3" aria-hidden="true" />{locationText(shown)}</span>}
        {guests.length > 0 && <span className="flex items-center gap-1"><Users className="size-3" aria-hidden="true" />{guests.length} guests · organiser {orgGuest?.name || org}</span>}
      </div>
      {stale && <p className="mt-2 text-xs text-muted-foreground">A newer version of this event is already in your calendar.</p>}

      {method === "reply" && replier && (
        <p className="mt-3 text-[13px]"><span className="font-medium">{replier.name || replier.email}</span> replied: {STATUS_LABEL[replier.status]}.{mine ? " Your event is up to date." : ""}</p>
      )}
      {cancelled && (
        <div className="mt-3 flex items-center gap-3">
          <p className="flex-1 text-[13px]">The organiser cancelled this event.</p>
          {mine && <Button variant="outline" size="sm" onClick={() => void removeIt()} disabled={busy !== null}>{busy === "remove" ? "Removing…" : "Remove from calendar"}</Button>}
        </div>
      )}
      {method === "request" && !cancelled && meKey && (
        <div className="mt-3 flex items-center gap-3">
          <span className="text-[13px] font-medium">Going?</span>
          <div className="flex h-7 overflow-hidden rounded-md border" role="radiogroup" aria-label="Your reply">
            {([["accepted", "Yes"], ["tentative", "Maybe"], ["declined", "No"]] as const).map(([s, l], i) => (
              <button key={s} type="button" role="radio" aria-checked={status === s && Boolean(mine)} disabled={busy !== null} onClick={() => void reply(s)} data-rsvp={s}
                className={cn("flex items-center gap-1 px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60", i > 0 && "border-s",
                  status === s && mine ? "bg-panel font-semibold" : "text-ink-2 hover:bg-panel")}>
                {status === s && mine && s === "accepted" && <Check className="size-3.5 stroke-[2.5] text-brand" aria-hidden="true" />}
                {busy === s ? "Sending…" : l}
              </button>
            ))}
          </div>
        </div>
      )}
      {note && <p className="mt-2 text-xs text-ink-2" role="status">{note}</p>}
      {error && <p className="mt-2 text-xs text-destructive" role="alert">{error}</p>}
    </section>
  )
}
