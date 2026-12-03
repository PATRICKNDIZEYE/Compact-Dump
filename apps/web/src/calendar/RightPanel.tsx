// Right context panel (spec §1, §7, §9): up next with Join, quick meeting, and shortcuts.
import { Video } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Eyebrow, Key } from "@/frame/bits"
import { sameDay } from "@/calendarTime"
import type { Person } from "./api"
import { GuestInput } from "./GuestInput"
import { joinLabel, joinUrl, span, type Occ } from "./model"

interface Props {
  upcoming: Occ[] | null
  now: Date
  people: Person[]
  me: string[]
  colorOf: (calId: string) => string
  onOpen: (o: Occ, rect: DOMRect) => void
  onMeet: (p: { name: string; email: string }) => void
}

const SHORTCUTS: [string, string][] = [
  ["New event", "C"], ["Today", "T"], ["Previous · next", "K J"], ["Day · 3 days · Week", "D 3 W"], ["Month · Agenda", "M A"],
  ["Edit · delete selected", "E ⌫"], ["Quick meeting", "F"], ["Toggle sidebar", "["], ["Command menu", "⌘ K"],
]

function until(o: Occ, now: Date): string {
  const m = Math.round((o.start.getTime() - now.getTime()) / 60000)
  if (m <= 0) return o.end > now ? "Now" : ""
  if (m < 60) return `in ${m} min`
  if (sameDay(o.start, now)) return `in ${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`
  return o.start.toLocaleDateString([], { weekday: "short" })
}

export function RightPanel({ upcoming, now, people, me, colorOf, onOpen, onMeet }: Props) {
  return (
    <aside className="flex w-[280px] shrink-0 flex-col overflow-y-auto border-s bg-background" aria-label="Up next and quick meeting" data-cal="right-panel">
      <section className="border-b px-4 py-4">
        <Eyebrow>Up next</Eyebrow>
        {upcoming === null && <p className="mt-2 text-[13px] text-muted-foreground">Loading…</p>}
        {upcoming && !upcoming.length && <p className="mt-2 text-[13px] text-ink-2">No more meetings today.</p>}
        <ul className="mt-2 flex flex-col gap-1">
          {upcoming?.map((o, i) => {
            const link = joinUrl(o.ev)
            const soon = o.start.getTime() - now.getTime() < 15 * 60000 && o.end > now
            return (
              <li key={o.key}>
                <button type="button" onClick={(e) => onOpen(o, e.currentTarget.getBoundingClientRect())} data-cal="upnext"
                  className={cn("flex w-full gap-2.5 rounded-md px-2 py-1.5 text-start outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring", i === 0 && "bg-panel/60")}>
                  <span aria-hidden="true" className="mt-1 w-[3px] shrink-0 self-stretch rounded-full" style={{ background: colorOf(o.calId) }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{o.title}</span>
                    <span className="block font-mono text-[11px] text-muted-foreground tabular-nums">{o.allDay ? "All day" : span(o.start, o.end)} · {until(o, now)}</span>
                  </span>
                </button>
                {link && soon && (
                  <Button asChild size="sm" className="ms-[22px] mt-1 h-7 bg-brand px-2.5 text-xs text-brand-foreground hover:bg-brand-hover">
                    <a href={link} target="_blank" rel="noreferrer noopener"><Video aria-hidden="true" /> {joinLabel(link)}</a>
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      </section>
      <section className="border-b px-4 py-4">
        <div className="flex items-center justify-between"><Eyebrow>Quick meeting</Eyebrow><Key>F</Key></div>
        <p className="mt-1 mb-2 text-xs text-muted-foreground">Pick someone and Compact finds your next free half hour.</p>
        <GuestInput id="cal-meet-with" people={people} exclude={me} onAdd={onMeet} placeholder="Meet with…" />
      </section>
      <section className="px-4 py-4">
        <Eyebrow>Shortcuts</Eyebrow>
        <ul className="mt-2 flex flex-col gap-1.5">
          {SHORTCUTS.map(([label, keys]) => (
            <li key={label} className="flex items-center justify-between text-[13px] text-ink-2">
              {label}<span className="flex gap-0.5">{keys.split(" ").map((k) => <Key key={k}>{k}</Key>)}</span>
            </li>
          ))}
        </ul>
      </section>
    </aside>
  )
}
