// Month view (spec §8): weeks × 7 days, chips per day (dot + title + time; all-day filled),
// "+N more" day list, drag chips between days, click a day's empty space to create.
import { useEffect, useRef, useState, type DragEvent } from "react"

import { cn } from "@/lib/utils"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { addDays, daysBetween, monthMatrix, sameDay, startOfDay } from "@/calendarTime"
import { hm, myStatus, type Occ } from "./model"
import { fill, tintStrong } from "./ui"

interface Props {
  anchor: Date
  occs: Occ[]
  now: Date
  me: string[]
  loading: boolean
  selectedKey?: string | null
  colorOf: (calId: string) => string
  canMove: (o: Occ) => boolean
  onOpen: (o: Occ, rect: DOMRect) => void
  onCreate: (day: Date, rect: DOMRect) => void
  onMove: (o: Occ, start: Date, end: Date) => void
  onDay: (d: Date) => void
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

function Chip({ o, color, me, now, selected, draggable, onOpen }: { o: Occ; color: string; me: string[]; now: Date; selected: boolean; draggable: boolean; onOpen: (rect: DOMRect) => void }) {
  const st = myStatus(o.ev, me)
  const off = st === "declined" || o.ev.status === "cancelled"
  const past = o.end.getTime() < now.getTime()
  const strip = o.allDay || o.end.getTime() - o.start.getTime() >= 86400000
  return (
    <button type="button" data-cal="month-chip" data-key={o.key} draggable={draggable}
      onDragStart={(e) => { e.dataTransfer.setData("application/x-fllare-occ", o.key); e.dataTransfer.effectAllowed = "move" }}
      onClick={(e) => { e.stopPropagation(); onOpen(e.currentTarget.getBoundingClientRect()) }}
      aria-label={`${o.title}${strip ? ", all day" : `, ${hm(o.start)}`}`}
      className={cn("flex h-5 w-full min-w-0 shrink-0 items-center gap-1.5 rounded-[4px] px-1.5 text-start text-xs outline-none focus-visible:outline-[1.5px] focus-visible:outline-brand",
        strip ? cn(tintStrong, "font-medium") : "hover:bg-panel", selected && "outline-[1.5px] outline-brand",
        (st === "needs-action" || st === "tentative") && strip && "border border-dashed bg-background!", draggable && "cursor-grab")}
      style={strip ? { ...fill(color), borderColor: color } : undefined}>
      {!strip && <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", st === "needs-action" && "border border-brand bg-transparent!")} style={{ background: color }} />}
      <span className={cn("min-w-0 flex-1 truncate", off && "line-through", past ? "text-muted-foreground" : "text-foreground")}>{o.title}</span>
      {!strip && <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{hm(o.start)}</span>}
    </button>
  )
}

export function MonthView(p: Props) {
  const days = monthMatrix(p.anchor)
  const weeks = days.length / 7
  const box = useRef<HTMLDivElement>(null)
  const [rowH, setRowH] = useState(120)
  const [over, setOver] = useState<number | null>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setRowH(el.clientHeight / weeks))
    ro.observe(el)
    return () => ro.disconnect()
  }, [weeks])
  const fit = Math.max(1, Math.floor((rowH - 30) / 24))
  const perDay = days.map((d) => {
    const s = startOfDay(d).getTime(), e = s + 86400000
    return p.occs.filter((o) => o.start.getTime() < e && o.end.getTime() > s)
      .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime())
  })
  const drop = (i: number) => (e: DragEvent) => {
    e.preventDefault(); setOver(null)
    const key = e.dataTransfer.getData("application/x-fllare-occ")
    const o = p.occs.find((x) => x.key === key)
    if (!o) return
    const delta = daysBetween(o.start, days[i]!)
    if (!delta) return
    p.onMove(o, addDays(o.start, delta), addDays(o.end, delta))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-cal="month">
      <div className="grid grid-cols-7 border-b">
        {WEEKDAYS.map((w) => <span key={w} className="h-8 border-s ps-2.5 font-mono text-[11px] leading-8 tracking-[0.04em] text-muted-foreground uppercase first:border-s-0">{w}</span>)}
      </div>
      <div ref={box} className="grid min-h-0 flex-1 grid-cols-7" style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }} role="grid" aria-label={p.anchor.toLocaleDateString([], { month: "long", year: "numeric" })}>
        {Array.from({ length: weeks }, (_, r) => (
          <div key={r} role="row" className="contents">
            {days.slice(r * 7, r * 7 + 7).map((d, c) => {
              const i = r * 7 + c
              const list = perDay[i]!
              const shown = list.length > fit ? list.slice(0, fit - 1) : list
              const more = list.length - shown.length
              const today = sameDay(d, p.now)
              const out = d.getMonth() !== p.anchor.getMonth()
              const wkend = c >= 5
              return (
                <div key={i} role="gridcell" data-cal="month-cell"
                  onDragOver={(e) => { if (e.dataTransfer.types.includes("application/x-fllare-occ")) { e.preventDefault(); setOver(i) } }}
                  onDragLeave={() => setOver((v) => (v === i ? null : v))} onDrop={drop(i)}
                  onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.fill) p.onCreate(d, e.currentTarget.getBoundingClientRect()) }}
                  className={cn("flex min-h-0 flex-col gap-1 overflow-hidden border-s border-b px-1 pb-1 first:border-s-0", c === 0 && "border-s-0", wkend && "bg-[color-mix(in_srgb,var(--sidebar)_45%,var(--background))]", over === i && "bg-brand-tint")}>
                  <div className="flex h-7 shrink-0 items-center justify-end pe-0.5" data-fill="1">
                    <button type="button" onClick={() => p.onDay(d)} aria-label={`Show ${d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}`} aria-current={today ? "date" : undefined}
                      className={cn("flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1 text-xs tabular-nums outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring",
                        today ? "bg-brand font-semibold text-brand-foreground hover:bg-brand" : out ? "text-muted-foreground" : "font-medium text-foreground")}>
                      {d.getDate() === 1 ? d.toLocaleDateString([], { day: "numeric", month: "short" }) : d.getDate()}
                    </button>
                  </div>
                  {p.loading && !p.occs.length && c % 3 === 0 && <Skeleton className="h-4 w-4/5" />}
                  {shown.map((o) => (
                    <Chip key={o.key} o={o} color={p.colorOf(o.calId)} me={p.me} now={p.now} selected={p.selectedKey === o.key} draggable={p.canMove(o)} onOpen={(rect) => p.onOpen(o, rect)} />
                  ))}
                  {more > 0 && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <button type="button" data-cal="more" className="h-5 shrink-0 rounded-[4px] px-1.5 text-start text-[11px] font-medium text-ink-2 outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring">+{more} more</button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-[280px] gap-1 rounded-lg p-2">
                        <p className="px-1.5 pb-1 text-[13px] font-semibold">{d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</p>
                        {list.map((o) => <Chip key={o.key} o={o} color={p.colorOf(o.calId)} me={p.me} now={p.now} selected={false} draggable={false} onOpen={(rect) => p.onOpen(o, rect)} />)}
                      </PopoverContent>
                    </Popover>
                  )}
                  <div className="min-h-0 flex-1" data-fill="1" />
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
