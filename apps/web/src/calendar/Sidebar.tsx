// Left sidebar (spec §1): mini-month, then the calendar list with colour checkboxes.
import { Check, ChevronLeft, ChevronRight, MoreHorizontal, Plus } from "lucide-react"
import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Skeleton } from "@/components/ui/skeleton"
import { Eyebrow, Hint, Key } from "@/frame/bits"
import { addMonths, isoWeek, monthMatrix, sameDay, startOfDay } from "@/calendarTime"
import { CAL_COLORS, COLOR_NAMES, calLabel, type Cal } from "./model"
import { Swatch } from "./ui"
import { weekdayNames } from "@/lib/timeFormat"


/** `touch` makes every control 44px (the phone month picker). */
export function MiniMonth({ anchor, from, to, now, onPick, touch }: { anchor: Date; from: Date; to: Date; now: Date; onPick: (d: Date) => void; touch?: boolean }) {
  const [month, setMonth] = useState(() => new Date(anchor.getFullYear(), anchor.getMonth(), 1))
  useEffect(() => { setMonth(new Date(anchor.getFullYear(), anchor.getMonth(), 1)) }, [anchor])
  const days = monthMatrix(month, true)
  const inRange = (d: Date) => d.getTime() >= startOfDay(from).getTime() && d.getTime() < to.getTime()
  const title = month.toLocaleDateString([], { month: "long", year: "numeric" })
  return (
    <div className={cn("px-4 pt-3 pb-2", touch && "px-3 pb-4")} data-cal="mini-month">
      <div className={cn("flex h-7 items-center", touch && "h-11")}>
        <span className={cn("flex-1 text-[13px] font-semibold", touch && "text-base")} aria-live="polite">{title}</span>
        <button type="button" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}
          className={cn("inline-flex size-6 items-center justify-center rounded-md text-ink-2 outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring", touch && "size-11")}><ChevronLeft className="size-4 stroke-[1.5]" aria-hidden="true" /></button>
        <button type="button" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}
          className={cn("inline-flex size-6 items-center justify-center rounded-md text-ink-2 outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring", touch && "size-11")}><ChevronRight className="size-4 stroke-[1.5]" aria-hidden="true" /></button>
      </div>
      <div className="mt-1 grid grid-cols-7" role="grid" aria-label={title}>
        <div role="row" className="contents">
          {weekdayNames("narrow2").map((w) => <span key={w} role="columnheader" className={cn("flex h-6 items-center justify-center font-mono text-[11px] uppercase text-muted-foreground", touch && "h-8")}>{w}</span>)}
        </div>
        {Array.from({ length: days.length / 7 }, (_, r) => (
          <div key={r} role="row" className="contents">
            {days.slice(r * 7, r * 7 + 7).map((d, i) => {
              const sel = inRange(d)
              const prevSel = i > 0 && inRange(days[r * 7 + i - 1]!)
              const nextSel = i < 6 && inRange(days[r * 7 + i + 1]!)
              const today = sameDay(d, now)
              const out = d.getMonth() !== month.getMonth()
              return (
                <div key={i} role="gridcell" aria-selected={sel} className={cn("flex h-7 items-center justify-center", touch && "h-11", sel && "bg-panel-2", sel && !prevSel && "rounded-s-full", sel && !nextSel && "rounded-e-full")}>
                  <button type="button" onClick={() => onPick(d)} aria-label={d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                    aria-current={today ? "date" : undefined}
                    className={cn("flex size-7 items-center justify-center rounded-full text-xs tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring", touch && "size-11 text-sm",
                      today ? "bg-brand font-semibold text-brand-foreground" : out ? "text-muted-foreground hover:bg-panel-2" : "text-foreground hover:bg-panel-2")}>
                    {d.getDate()}
                  </button>
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <p className="sr-only">Week {isoWeek(anchor)}</p>
    </div>
  )
}

function NameInput({ initial, placeholder, onDone }: { initial: string; placeholder: string; onDone: (v: string) => void }) {
  const [v, setV] = useState(initial)
  return (
    <form className="px-1 py-0.5" onSubmit={(e) => { e.preventDefault(); onDone(v.trim()) }}>
      <input autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} data-cal="calendar-name"
        onBlur={() => onDone(v.trim())} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onDone("") } }}
        className="h-7 w-full rounded-md border border-line-strong bg-card px-2 text-[13px] outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30" />
    </form>
  )
}

interface ListProps {
  cals: Cal[] | null
  error: string | null
  account: string
  colorOf: (c: Cal) => string
  onToggle: (c: Cal) => void
  onOnly: (c: Cal) => void
  onRename: (c: Cal, name: string) => Promise<void>
  onColor: (c: Cal, color: string) => Promise<void>
  onCreate: (name: string, color: string) => Promise<void>
  onRetry: () => void
}

export function CalendarList(p: ListProps) {
  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
  const used = new Set((p.cals ?? []).map((c) => p.colorOf(c)))
  const nextColor = CAL_COLORS.find((c) => !used.has(c)) ?? CAL_COLORS[(p.cals?.length ?? 0) % CAL_COLORS.length]!
  return (
    <section className="px-2 pb-3" aria-label="Calendars" data-cal="calendar-list">
      <div className="group/sec flex h-8 items-center ps-2.5 pe-1.5">
        <Eyebrow className="flex-1">My calendars</Eyebrow>
        <Hint label="New calendar">
          <button type="button" aria-label="New calendar" data-cal="add-calendar" onClick={() => setAdding(true)}
            className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </Hint>
      </div>
      <p className="truncate px-2.5 pb-1 text-[11px] text-muted-foreground" title={p.account}>{p.account}</p>
      {p.error && (
        <div className="mx-2.5 my-1 flex items-center gap-2 text-xs text-muted-foreground" role="alert">
          <span className="flex-1">Couldn’t load calendars.</span>
          <button type="button" onClick={p.onRetry} className="font-medium text-brand underline-offset-2 hover:underline">Try again</button>
        </div>
      )}
      {!p.cals && !p.error && <div className="flex flex-col gap-2 px-2.5 py-1" role="status" aria-label="Loading calendars">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-4 w-4/5" />)}</div>}
      {p.cals && !p.cals.length && <p className="px-2.5 py-1 text-xs text-muted-foreground">No calendars yet.</p>}
      <ul className="flex flex-col gap-px">
        {p.cals?.map((c) => {
          const color = p.colorOf(c)
          const on = c.isVisible !== false
          if (renaming === c.id) return <li key={c.id}><NameInput initial={calLabel(c)} placeholder="Calendar name" onDone={(v) => { setRenaming(null); if (v && v !== calLabel(c)) void p.onRename(c, v) }} /></li>
          return (
            <li key={c.id} className="group/row flex h-7 items-center rounded-md pe-1 hover:bg-panel-2" data-cal="calendar-row">
              <button type="button" role="checkbox" aria-checked={on} onClick={() => p.onToggle(c)}
                className="flex h-7 min-w-0 flex-1 items-center gap-2.5 rounded-md ps-2.5 text-start text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                <span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center rounded-[3px] border-[1.5px]" style={{ borderColor: color, background: on ? color : "transparent" }}>
                  {on && <Check className="size-2.5 stroke-[3] text-white" />}
                </span>
                <span className={cn("min-w-0 flex-1 truncate", on ? "text-foreground" : "text-muted-foreground")}>{calLabel(c)}</span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={`Options for ${calLabel(c)}`}
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none group-hover/row:opacity-100 hover:bg-panel hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:opacity-100">
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side="right" className="w-52 rounded-lg">
                  <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => setRenaming(c.id)}>Rename</DropdownMenuItem>
                  <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onOnly(c)}>Show only this calendar</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Colour</DropdownMenuLabel>
                  <div className="grid grid-cols-4 gap-1 px-1.5 pb-1.5" role="group" aria-label="Colour">
                    {CAL_COLORS.map((k) => (
                      <DropdownMenuItem key={k} aria-label={COLOR_NAMES[k]} data-color={k} onSelect={() => void p.onColor(c, k)}
                        className="flex h-8 items-center justify-center rounded-md p-0">
                        <span className="flex size-5 items-center justify-center rounded-[4px]" style={{ background: k }}>
                          {k === color && <Check className="size-3 stroke-[3] text-white" aria-hidden="true" />}
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          )
        })}
      </ul>
      {adding && (
        <div className="flex items-center gap-1 ps-1.5">
          <Swatch color={nextColor} className="ms-1" />
          <div className="flex-1"><NameInput initial="" placeholder="New calendar name" onDone={(v) => { setAdding(false); if (v) void p.onCreate(v, nextColor) }} /></div>
        </div>
      )}
    </section>
  )
}

export function SidebarFooter({ onCollapse }: { onCollapse: () => void }) {
  return (
    <div className="border-t px-2 py-2">
      <button type="button" onClick={onCollapse} className="flex h-[30px] w-full items-center gap-2 rounded-md px-2.5 text-start text-[13px] text-ink-2 outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex-1">Hide sidebar</span><Key>[</Key>
      </button>
    </div>
  )
}

