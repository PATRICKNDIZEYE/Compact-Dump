// Agenda (spec §8): a scannable list grouped by day with sticky day headers.
import { MapPin, Users, Video } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { addDays, sameDay, startOfDay } from "@/calendarTime"
import { guestsOf, joinUrl, locationText, myStatus, span, type Occ } from "./model"
import { STATUS_LABEL } from "./ui"

interface Props {
  from: Date
  days: number
  occs: Occ[]
  now: Date
  me: string[]
  loading: boolean
  selectedKey?: string | null
  colorOf: (calId: string) => string
  onOpen: (o: Occ, rect: DOMRect) => void
  onMore: () => void
  onCreate: () => void
}

export function AgendaView(p: Props) {
  const groups = Array.from({ length: p.days }, (_, i) => addDays(p.from, i)).map((d) => {
    const s = startOfDay(d).getTime(), e = s + 86400000
    return { d, list: p.occs.filter((o) => o.start.getTime() < e && o.end.getTime() > s) }
  }).filter((g) => g.list.length || sameDay(g.d, p.now))
  const total = p.occs.length
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-cal="agenda">
      <div className="mx-auto w-full max-w-[760px] px-6 pb-10">
        {p.loading && !total && (
          <div className="flex flex-col gap-3 pt-6" role="status" aria-label="Loading events">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
        )}
        {groups.map(({ d, list }) => {
          const today = sameDay(d, p.now)
          return (
            <section key={d.toDateString()} aria-label={d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}>
              <h2 className="sticky top-0 z-10 flex h-8 items-center gap-2 border-b bg-background text-[13px] font-semibold">
                <span className={cn(today && "text-brand")}>{d.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}</span>
                {today && <span className="font-mono text-[11px] font-normal tracking-[0.04em] text-brand uppercase">Today</span>}
              </h2>
              {!list.length && <p className="flex h-10 items-center text-[13px] text-muted-foreground">Your day is clear.</p>}
              <ul>
                {list.map((o) => {
                  const st = myStatus(o.ev, p.me)
                  const gs = guestsOf(o.ev)
                  const loc = locationText(o.ev)
                  const past = o.end.getTime() < p.now.getTime()
                  return (
                    <li key={o.key}>
                      <button type="button" data-cal="agenda-row" onClick={(e) => p.onOpen(o, e.currentTarget.getBoundingClientRect())}
                        className={cn("flex h-10 w-full items-center gap-3 rounded-md px-2 text-start outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring", p.selectedKey === o.key && "bg-panel")}>
                        <span className="w-[104px] shrink-0 whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">{o.allDay ? "All day" : span(o.start, o.end)}</span>
                        <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ background: p.colorOf(o.calId) }} />
                        <span className={cn("min-w-0 flex-1 truncate text-[13px] font-medium", past && "text-muted-foreground", (st === "declined" || o.ev.status === "cancelled") && "line-through")}>{o.title}</span>
                        {joinUrl(o.ev) && <Video className="size-3.5 shrink-0 text-muted-foreground" aria-label="Has a video link" />}
                        {loc && <span className="hidden max-w-[180px] shrink-0 items-center gap-1 truncate text-xs text-muted-foreground md:flex"><MapPin className="size-3 shrink-0" aria-hidden="true" /><span className="truncate">{loc}</span></span>}
                        {gs.length > 1 && <span className="flex shrink-0 items-center gap-1 font-mono text-xs text-muted-foreground"><Users className="size-3" aria-hidden="true" />{gs.length}</span>}
                        {st && st !== "accepted" && <span className={cn("shrink-0 text-xs", st === "needs-action" ? "font-medium text-brand" : "text-muted-foreground")}>{STATUS_LABEL[st]}</span>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
        {!p.loading && !total && (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm text-ink-2">Nothing scheduled in the next {p.days} days.</p>
            <Button onClick={p.onCreate}>New event</Button>
          </div>
        )}
        <div className="flex justify-center pt-4">
          <Button variant="outline" size="sm" onClick={p.onMore} data-cal="agenda-more">Show the next 30 days</Button>
        </div>
      </div>
    </div>
  )
}
