// Time grid for Day, 3 days and Week (spec §3, §4): sticky day header and all-day strip, hour gutter
// (plus an optional second time zone), events in overlap lanes, the now line, and pointer interactions:
// drag-select to create, drag to move (across days too), drag the bottom edge to resize.
import { ChevronDown, ChevronUp, Repeat, Video } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { Key } from "@/frame/bits"
import { addDays, daysBetween, layoutLanes, minutesOfDay, sameDay, snap, startOfDay, utcToZoned } from "@/calendarTime"
import { joinUrl, myStatus, span, type Occ } from "./model"
import { fill, tint, tintStrong } from "./ui"
import { fmtHM, fmtHour } from "@/lib/timeFormat"

export const GUTTER = 56
export const GUTTER2 = 48
const MIN_COL = 96
export const GUTTER_COMPACT = 44

export interface GridProps {
  days: Date[]
  occs: Occ[]
  hour: number
  now: Date
  tz: string
  tz2?: string | null
  me: string[]
  loading: boolean
  selectedKey?: string | null
  pending?: { start: Date; end: Date; allDay?: boolean } | null
  scrollKey: string
  colorOf: (calId: string) => string
  canMove: (o: Occ) => boolean
  onCreate: (start: Date, end: Date, rect: DOMRect, allDay?: boolean) => void
  onOpen: (o: Occ, rect: DOMRect) => void
  onChange: (o: Occ, start: Date, end: Date) => void
  onDay: (d: Date) => void
  /** Phone layout: narrow hour gutter, 44px minimum event height, tap to create, no drag gestures. */
  compact?: boolean
}

type Drag =
  | { kind: "create"; day: number; anchor: number; cur: number; x: number; y: number; moved: boolean }
  | { kind: "move" | "resize"; o: Occ; day0: number; min0: number; x: number; y: number; moved: boolean; delta: number }

const zoneAbbr = (tz: string, at: Date) => new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? tz

/** One event in the grid (spec §4 anatomy). */
function Block({ o, color, top, height, left, width, lane, me, now, selected, ghost, dim, draggable, label, onPointerDown, onOpen, resize }: {
  o: Occ; color: string; top: number; height: number; left: string; width: string; lane: number; me: string[]; now: Date; selected?: boolean; ghost?: boolean; dim?: boolean
  draggable: boolean; label?: string; onPointerDown?: (e: RPointerEvent<HTMLElement>, kind: "move" | "resize") => void; onOpen?: (rect: DOMRect) => void; resize?: boolean
}) {
  const st = myStatus(o.ev, me)
  const cancelled = o.ev.status === "cancelled"
  const declined = st === "declined"
  const tentative = st === "tentative"
  const needs = st === "needs-action"
  const past = o.end.getTime() < now.getTime()
  const oneLine = height < 36
  const lines = Math.max(1, Math.floor((height - 8 - 14) / 15))
  const link = joinUrl(o.ev)
  const icons = (link || o.rid) && (
    <span className="me-0.5 inline-flex translate-y-[1px] items-center gap-0.5 text-muted-foreground">
      {link && <Video className="size-3 stroke-[1.75]" aria-hidden="true" />}
      {o.rid && <Repeat className="size-3 stroke-[1.75]" aria-hidden="true" />}
    </span>
  )
  const status = cancelled ? ", cancelled" : declined ? ", declined" : tentative ? ", maybe" : needs ? ", awaiting your reply" : ""
  return (
    <button
      type="button"
      data-cal={ghost ? "ghost" : "event"}
      data-key={o.key}
      data-status={st ?? "none"}
      aria-label={`${o.title}, ${span(o.start, o.end)}${status}`}
      tabIndex={ghost ? -1 : 0}
      onPointerDown={(e) => onPointerDown?.(e, "move")}
      onClick={(e) => onOpen?.(e.currentTarget.getBoundingClientRect())}
      className={cn(
        "group/ev absolute flex flex-col overflow-hidden rounded-e-[4px] rounded-s-[2px] border-s-[3px] text-start outline-none transition-[border-width] duration-100",
        tint, "hover:z-20! hover:border-s-4 focus-visible:outline-[1.5px] focus-visible:outline-brand focus-visible:outline-offset-0",
        oneLine ? "justify-center px-1.5" : "px-1.5 pt-1",
        lane > 0 && "outline outline-1 outline-background", "@container",
        selected && "z-20 outline-[1.5px] outline-brand",
        (declined || cancelled) && "border-dashed bg-background! [border-inline-start-width:1px] hover:[border-inline-start-width:1px]",
        tentative && "border border-dashed bg-background!",
        needs && "border border-dashed border-brand bg-background!",
        draggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        dim && "opacity-40",
        ghost && "pointer-events-none z-30 opacity-90",
      )}
      style={{ ...fill(color), top, height, left, width, borderInlineStartColor: color, ...(tentative ? { borderColor: color } : {}), zIndex: selected || ghost ? undefined : 1 + lane }}
    >
      {oneLine ? (
        <span className={cn("flex min-w-0 items-baseline gap-1 text-xs leading-4", (declined || cancelled) && "line-through", past ? "text-muted-foreground" : "text-foreground")}>
          {icons}
          <span className="min-w-0 truncate font-medium">{o.title}</span>
          <span className="hidden shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums @[96px]:inline">{label ?? span(o.start, o.end).split(" – ")[0]}</span>
        </span>
      ) : (
        <>
          <span className={cn("text-xs leading-[15px] font-medium", (declined || cancelled) && "line-through", past ? "text-muted-foreground" : "text-foreground")}
            style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines, overflow: "hidden" }}>
            {icons}{o.title}
          </span>
          <span className="mt-px truncate font-mono text-[11px] leading-[14px] text-muted-foreground tabular-nums"><span className="@[86px]:hidden">{label ? label.split(" – ")[0] : span(o.start, o.end).split(" – ")[0]}</span><span className="hidden @[86px]:inline">{label ?? span(o.start, o.end)}</span></span>
          {cancelled && height >= 52 && <span className="text-[11px] text-muted-foreground">Cancelled</span>}
        </>
      )}
      {resize && draggable && (
        <span aria-hidden="true" onPointerDown={(e) => { e.stopPropagation(); onPointerDown?.(e, "resize") }} data-cal="resize"
          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize" />
      )}
    </button>
  )
}

export function TimeGrid(p: GridProps) {
  const { days, hour } = p
  const n = days.length
  const first = days[0]!
  const scroller = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const suppress = useRef(false)
  const [ghost, setGhost] = useState<Drag | null>(null)
  const [allOpen, setAllOpen] = useState(false)
  const minH = p.compact ? 44 : 20
  const tap = useRef<{ x: number; y: number } | null>(null)
  const tapOk = useRef(false)
  const gutter = (p.compact ? GUTTER_COMPACT : GUTTER) + (p.tz2 && !p.compact ? GUTTER2 : 0)
  const dayStart = (i: number) => startOfDay(days[i]!).getTime()

  // Start the day at 07:00, or an hour before now when today is visible.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const today = days.some((d) => sameDay(d, p.now))
    el.scrollTop = Math.max(0, ((today ? minutesOfDay(p.now) - 60 : 7 * 60) / 60) * hour)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.scrollKey, hour])

  /* ---- split occurrences into the all-day strip and timed columns ---- */
  const isStrip = (o: Occ) => o.allDay || o.end.getTime() - o.start.getTime() >= 86400000
  const strip = useMemo(() => {
    const items = p.occs.filter(isStrip).map((o) => ({
      o, c0: Math.max(0, daysBetween(first, o.start)), c1: Math.min(n - 1, daysBetween(first, new Date(o.end.getTime() - 1))),
    })).filter((x) => x.c1 >= 0 && x.c0 <= n - 1).sort((a, b) => a.c0 - b.c0 || (b.c1 - b.c0) - (a.c1 - a.c0))
    const rows: number[][] = []
    const placed = items.map((it) => {
      let r = 0
      while (rows[r]?.some((c) => c >= it.c0 && c <= it.c1)) r++
      ;(rows[r] ??= []).push(...Array.from({ length: it.c1 - it.c0 + 1 }, (_, k) => it.c0 + k))
      return { ...it, row: r }
    })
    return { placed, rows: rows.length }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.occs, first.getTime(), n])
  const maxRows = allOpen ? strip.rows : Math.min(strip.rows, 3)
  const hiddenPerCol = (c: number) => strip.placed.filter((x) => x.row >= maxRows && c >= x.c0 && c <= x.c1).length

  const columns = useMemo(() => days.map((_, i) => {
    const s = dayStart(i)
    const items = p.occs.filter((o) => !isStrip(o) && o.end.getTime() > s && o.start.getTime() < s + 86400000).map((o) => {
      const a = Math.max(0, (o.start.getTime() - s) / 60000)
      const b = Math.min(1440, (o.end.getTime() - s) / 60000)
      return { o, start: a, end: Math.max(b, a + (minH / hour) * 60), realEnd: b }
    })
    return layoutLanes(items)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [p.occs, days, hour])

  /* ---- pointer maths ---- */
  const geo = () => {
    const r = body.current!.getBoundingClientRect()
    return { top: r.top, left: r.left + gutter, colW: (r.width - gutter) / n }
  }
  const minuteAt = (y: number) => Math.min(1440, Math.max(0, ((y - geo().top) / hour) * 60))
  const dayAt = (x: number) => { const g = geo(); return Math.min(n - 1, Math.max(0, Math.floor((x - g.left) / g.colW))) }
  const rectFor = (day: number, a: number, b: number) => {
    const g = geo()
    return new DOMRect(g.left + day * g.colW, g.top + (a / 60) * hour, g.colW, ((b - a) / 60) * hour)
  }

  const onBodyDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("[data-cal=event],[data-cal=more]")) return
    const x = e.clientX - geo().left
    if (x < 0) return
    if (e.pointerType === "touch") { tap.current = { x: e.clientX, y: e.clientY }; return } // touch scrolls; a still tap creates
    e.currentTarget.setPointerCapture(e.pointerId)
    const m = Math.floor(minuteAt(e.clientY) / 15) * 15
    drag.current = { kind: "create", day: dayAt(e.clientX), anchor: m, cur: m, x: e.clientX, y: e.clientY, moved: false }
  }
  const onEventDown = (o: Occ, day: number) => (e: RPointerEvent<HTMLElement>, kind: "move" | "resize") => {
    if (e.button !== 0 || !p.canMove(o) || e.pointerType === "touch") return
    e.stopPropagation()
    if (kind === "resize") body.current!.setPointerCapture(e.pointerId)
    drag.current = { kind, o, day0: day, min0: minuteAt(e.clientY), x: e.clientX, y: e.clientY, moved: false, delta: 0 }
  }
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return
    if (!d.moved && !body.current!.hasPointerCapture(e.pointerId)) body.current!.setPointerCapture(e.pointerId)
    d.moved = true
    if (d.kind === "create") d.cur = minuteAt(e.clientY)
    else if (d.kind === "move") d.delta = (dayAt(e.clientX) - d.day0) * 1440 + snap(minuteAt(e.clientY) - d.min0)
    else d.delta = snap(minuteAt(e.clientY) - d.min0)
    setGhost({ ...d })
  }
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const t = tap.current
    tap.current = null
    if (t && e.pointerType === "touch") { tapOk.current = Math.hypot(e.clientX - t.x, e.clientY - t.y) <= 10; return }
    const d = drag.current
    drag.current = null
    setGhost(null)
    if (!d) return
    if (d.kind === "create") {
      let a = Math.min(d.anchor, Math.floor(d.cur / 15) * 15)
      let b = Math.max(d.anchor + 15, Math.ceil(d.cur / 15) * 15)
      if (!d.moved) { a = d.anchor; b = Math.min(1440, d.anchor + 60) }
      const s0 = dayStart(d.day)
      p.onCreate(new Date(s0 + a * 60000), new Date(s0 + b * 60000), rectFor(d.day, a, b))
      return
    }
    if (!d.moved) return // a click: the button's onClick opens the popover
    suppress.current = true
    setTimeout(() => { suppress.current = false }, 0)
    if (!d.delta) return
    const { o } = d
    if (d.kind === "move") p.onChange(o, new Date(o.start.getTime() + d.delta * 60000), new Date(o.end.getTime() + d.delta * 60000))
    else p.onChange(o, o.start, new Date(Math.max(o.start.getTime() + 15 * 60000, o.end.getTime() + d.delta * 60000)))
    void e
  }

  // A still touch tap creates on `click` (not on pointerup), so the browser's follow-up click can't land on the editor that opens.
  const onBodyClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!tapOk.current) return
    tapOk.current = false
    if ((e.target as HTMLElement).closest("[data-cal=event],[data-cal=more]")) return
    const day = dayAt(e.clientX)
    const a = Math.floor(minuteAt(e.clientY) / 30) * 30
    const s0 = dayStart(day)
    p.onCreate(new Date(s0 + a * 60000), new Date(s0 + Math.min(1440, a + 60) * 60000), rectFor(day, a, Math.min(1440, a + 60)))
  }

  const ghostTimes = (d: Drag | null) => {
    if (!d || d.kind === "create") return null
    if (d.kind === "move") return { o: d.o, start: new Date(d.o.start.getTime() + d.delta * 60000), end: new Date(d.o.end.getTime() + d.delta * 60000) }
    return { o: d.o, start: d.o.start, end: new Date(Math.max(d.o.start.getTime() + 15 * 60000, d.o.end.getTime() + d.delta * 60000)) }
  }
  const g = ghostTimes(ghost)

  /* ---- now ---- */
  const nowMin = minutesOfDay(p.now)
  const todayIdx = days.findIndex((d) => sameDay(d, p.now))
  const hourLabel = (h: number, tz?: string) => {
    if (!tz) return fmtHour(h)
    const t = utcToZoned(new Date(first.getFullYear(), first.getMonth(), first.getDate(), h), tz)
    return fmtHM(new Date(2000, 0, 1, Number(t.slice(11, 13)), Number(t.slice(14, 16))))
  }

  const cols = { gridTemplateColumns: `${gutter}px repeat(${n}, minmax(${MIN_COL}px, 1fr))` }
  const empty = !p.loading && p.occs.length === 0
  const pend = p.pending && !p.pending.allDay ? p.pending : null

  const timedGhost = (start: Date, end: Date, children?: ReactNode) => {
    const i = days.findIndex((d) => sameDay(d, start))
    if (i < 0) return null
    const a = minutesOfDay(start), b = Math.min(1440, a + (end.getTime() - start.getTime()) / 60000)
    return (
      <div className="pointer-events-none absolute z-30" style={{ top: (a / 60) * hour, height: Math.max(minH, ((b - a) / 60) * hour - 1), left: `calc(${gutter}px + (100% - ${gutter}px) * ${i / n} + 2px)`, width: `calc((100% - ${gutter}px) / ${n} - 4px)` }}>
        {children}
      </div>
    )
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto" data-cal="grid" role="region" aria-label="Schedule">
      <div style={{ minWidth: gutter + n * MIN_COL }}>
        {/* Sticky header: days + all-day strip */}
        <div className="sticky top-0 z-40 border-b bg-background">
          <div className="grid" style={cols}>
            <div className="flex items-end justify-end gap-0 pb-1.5 font-mono text-[10px] text-muted-foreground uppercase">
              {p.tz2 && !p.compact && <span className="w-12 pe-2 text-end" title={p.tz2}>{zoneAbbr(p.tz2, first)}</span>}
              <span className={cn("pe-2 text-end", p.compact ? "w-11" : "w-14")} title={p.tz}>{zoneAbbr(p.tz, first)}</span>
            </div>
            {days.map((d, i) => {
              const today = sameDay(d, p.now)
              const wkend = d.getDay() === 0 || d.getDay() === 6
              return (
                <div key={i} data-cal="day-head" className={cn("flex h-14 items-center border-s ps-2.5", wkend && "bg-[color-mix(in_srgb,var(--sidebar)_45%,var(--background))]")}>
                  <button type="button" onClick={() => p.onDay(d)} aria-label={`Show ${d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}`}
                    aria-current={today ? "date" : undefined}
                    className="flex items-center gap-2 rounded-md px-1 py-0.5 outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
                    <span className={cn("font-mono text-[11px] tracking-[0.04em] uppercase", today ? "text-brand" : "text-muted-foreground")}>{d.toLocaleDateString([], { weekday: "short" })}</span>
                    <span className={cn("flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-xl leading-none font-medium tabular-nums tracking-[-0.02em]", today && "bg-brand text-brand-foreground")}>{d.getDate()}</span>
                  </button>
                </div>
              )
            })}
          </div>
          {/* All-day strip */}
          <div className="grid border-t" style={cols} data-cal="all-day">
            <div className={cn("flex min-h-7 items-start justify-end gap-1 pt-1.5", p.compact ? "pe-1" : "pe-2")}>
              {strip.rows > 3 && (
                <button type="button" onClick={() => setAllOpen(!allOpen)} aria-label={allOpen ? "Collapse all-day events" : "Show all all-day events"} aria-expanded={allOpen}
                  className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-panel hover:text-foreground">
                  {allOpen ? <ChevronUp className="size-3.5" aria-hidden="true" /> : <ChevronDown className="size-3.5" aria-hidden="true" />}
                </button>
              )}
              <span className={cn("font-mono leading-5 whitespace-nowrap text-muted-foreground", p.compact ? "text-[9px]" : "text-[10px] uppercase")}>{p.compact ? "All-day" : "All day"}</span>
            </div>
            <div className="relative grid gap-y-1 py-1" style={{ gridColumn: `2 / span ${n}`, gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, gridAutoRows: "20px", minHeight: 28 }}
              onDoubleClick={(e) => {
                if ((e.target as HTMLElement).closest("[data-cal=chip]")) return
                const r = e.currentTarget.getBoundingClientRect()
                const i = Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n)))
                p.onCreate(days[i]!, addDays(days[i]!, 1), new DOMRect(r.left + (r.width / n) * i, r.top, r.width / n, r.height), true)
              }}>
              {days.map((_, i) => <span key={i} aria-hidden="true" className="pointer-events-none absolute inset-y-0 border-s" style={{ left: `${(i / n) * 100}%` }} />)}
              {strip.placed.filter((x) => x.row < maxRows).map(({ o, c0, c1, row }) => {
                const c = p.colorOf(o.calId)
                const st = myStatus(o.ev, p.me)
                return (
                  <button key={o.key} type="button" data-cal="chip" onClick={(e) => p.onOpen(o, e.currentTarget.getBoundingClientRect())}
                    aria-label={`${o.title}, all day`}
                    className={cn("relative z-10 mx-0.5 flex h-5 min-w-0 items-center gap-1 overflow-hidden rounded-[4px] px-1.5 text-start text-xs font-medium outline-none focus-visible:outline-[1.5px] focus-visible:outline-brand", tintStrong,
                      p.selectedKey === o.key && "outline-[1.5px] outline-brand", st === "declined" && "line-through", (st === "needs-action" || st === "tentative") && "border border-dashed bg-background!")}
                    style={{ ...fill(c), gridColumn: `${c0 + 1} / ${c1 + 2}`, gridRow: row + 1, borderColor: c }}>
                    <span className="truncate">{o.title}</span>
                  </button>
                )
              })}
              {!allOpen && strip.rows > 3 && days.map((_, i) => {
                const h = hiddenPerCol(i)
                return h ? (
                  <button key={`m${i}`} type="button" onClick={() => setAllOpen(true)} className="z-10 mx-0.5 h-5 rounded-[4px] px-1.5 text-start text-[11px] font-medium text-ink-2 hover:bg-panel"
                    style={{ gridColumn: i + 1, gridRow: 4 }}>+{h} more</button>
                ) : null
              })}
              {p.pending?.allDay && (() => {
                const i = days.findIndex((d) => sameDay(d, p.pending!.start))
                return i < 0 ? null : <span className="pointer-events-none z-10 mx-0.5 h-5 rounded-[4px] border-[1.5px] border-brand bg-brand-tint" style={{ gridColumn: i + 1, gridRow: Math.min(strip.rows, maxRows) + 1 }} />
              })()}
            </div>
          </div>
        </div>

        {/* Body */}
        <div ref={body} className="relative grid select-none pointer-fine:touch-none pointer-coarse:touch-pan-y" style={{ ...cols, height: 24 * hour }} data-cal="grid-body"
          onPointerDown={onBodyDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; tap.current = null; setGhost(null) }}
          onClick={onBodyClick} onClickCapture={(e) => { if (suppress.current) { e.stopPropagation(); e.preventDefault() } }}>
          {/* gutter */}
          <div className="relative flex" aria-hidden="true">
            {p.tz2 && !p.compact && (
              <div className="relative w-12 border-e border-dashed">
                {Array.from({ length: 24 }, (_, h) => h > 0 && (
                  <span key={h} className="absolute right-2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground/80 tabular-nums" style={{ top: h * hour }}>{hourLabel(h, p.tz2!)}</span>
                ))}
              </div>
            )}
            <div className={cn("relative", p.compact ? "w-11" : "w-14")}>
              {Array.from({ length: 24 }, (_, h) => {
                const nearNow = todayIdx >= 0 && Math.abs(nowMin - h * 60) < 15
                return h > 0 && !nearNow && <span key={h} className="absolute right-2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground tabular-nums" style={{ top: h * hour }}>{hourLabel(h)}</span>
              })}
              {todayIdx >= 0 && <span className="absolute right-2 -translate-y-1/2 font-mono text-[11px] font-semibold text-brand tabular-nums" style={{ top: (nowMin / 60) * hour }}>{String(p.now.getHours()).padStart(2, "0")}:{String(p.now.getMinutes()).padStart(2, "0")}</span>}
            </div>
          </div>
          {days.map((d, i) => {
            const wkend = d.getDay() === 0 || d.getDay() === 6
            const lanes = columns[i]!
            const hidden = lanes.filter((x) => x.lane >= 3)
            return (
              <div key={i} role="group" aria-label={d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
                className={cn("relative border-s", wkend && "bg-[color-mix(in_srgb,var(--sidebar)_45%,var(--background))]")}>
                {p.loading && !p.occs.length && i % 2 === 0 && (
                  <div className="pointer-events-none absolute inset-x-1 flex flex-col gap-2" style={{ top: 9 * hour }} role="status" aria-label="Loading events">
                    <Skeleton className="h-10 w-full" /><Skeleton className="h-16 w-full" style={{ marginTop: hour }} /><Skeleton className="h-6 w-full" />
                  </div>
                )}
                {lanes.filter((x) => x.lane < 3).map((x) => {
                  const k = Math.min(x.lanes, 3)
                  // Wide columns cascade (40 % overlap, spec §4); narrow week columns sit side by side.
                  const w = n > 1 || x.lane === k - 1 ? 100 / k : Math.min((100 / k) * 1.6, 100 - (x.lane / k) * 100)
                  const top = (x.start / 60) * hour
                  const h = Math.max(minH, ((x.realEnd - x.start) / 60) * hour - 1)
                  const draggingThis = g && g.o.key === x.o.key
                  return (
                    <Block key={x.o.key} o={x.o} color={p.colorOf(x.o.calId)} top={top} height={h} lane={x.lane} me={p.me} now={p.now}
                      left={`calc(${(x.lane / k) * 100}% + 2px)`} width={`calc(${w}% - 4px)`} selected={p.selectedKey === x.o.key} dim={Boolean(draggingThis)}
                      draggable={p.canMove(x.o)} resize={sameDay(x.o.start, new Date(x.o.end.getTime() - 1)) || x.realEnd < 1440}
                      onPointerDown={onEventDown(x.o, i)} onOpen={(rect) => { if (!suppress.current) p.onOpen(x.o, rect) }} />
                  )
                })}
                {hidden.length > 0 && [...new Set(hidden.map((x) => Math.floor(x.start / 60)))].map((hr) => {
                  const cnt = hidden.filter((x) => Math.floor(x.start / 60) === hr).length
                  return (
                    <button key={hr} type="button" data-cal="more" onClick={() => p.onDay(d)} aria-label={`${cnt} more events, open the day`}
                      className="absolute right-0.5 z-10 h-5 min-w-6 pointer-coarse:h-11 pointer-coarse:min-w-11 rounded-[4px] border bg-background px-1 font-mono text-[11px] text-ink-2 hover:bg-panel"
                      style={{ top: hr * hour + 2 }}>+{cnt}</button>
                  )
                })}
                {todayIdx === i && (
                  <span className="pointer-events-none absolute inset-x-0 z-30 h-0.5 -translate-y-1/2 bg-brand" style={{ top: (nowMin / 60) * hour }} aria-hidden="true">
                    <span className="absolute -left-1 top-1/2 size-2 -translate-y-1/2 rounded-full bg-brand" />
                  </span>
                )}
                {todayIdx >= 0 && todayIdx !== i && (
                  <span className="pointer-events-none absolute inset-x-0 z-[5] h-px bg-brand/35" style={{ top: (nowMin / 60) * hour }} aria-hidden="true" />
                )}
              </div>
            )
          })}
          {/* hour + half-hour lines across all columns */}
          <div className="pointer-events-none absolute inset-y-0 right-0 z-0" style={{ left: gutter }} aria-hidden="true">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h}>
                {h > 0 && <span className="absolute inset-x-0 border-t" style={{ top: h * hour }} />}
                {hour >= 48 && <span className="absolute inset-x-0 border-t border-dashed border-border/60" style={{ top: h * hour + hour / 2 }} />}
              </span>
            ))}
          </div>
          {/* drag ghosts */}
          {ghost?.kind === "create" && (() => {
            const a = Math.min(ghost.anchor, Math.floor(ghost.cur / 15) * 15), b = Math.max(ghost.anchor + 15, Math.ceil(ghost.cur / 15) * 15)
            const s0 = dayStart(ghost.day)
            return timedGhost(new Date(s0 + a * 60000), new Date(s0 + b * 60000),
              <div className="relative size-full rounded-[4px] border-[1.5px] border-brand bg-brand-tint" data-cal="create-ghost">
                <span className="absolute -top-6 left-0 rounded-[4px] bg-foreground px-1.5 py-0.5 font-mono text-[11px] text-background tabular-nums">{span(new Date(s0 + a * 60000), new Date(s0 + b * 60000))}</span>
              </div>)
          })()}
          {g && timedGhost(g.start, g.end, (
            <div className="relative size-full">
              <Block o={{ ...g.o, start: g.start, end: g.end }} color={p.colorOf(g.o.calId)} top={0} height={Math.max(minH, ((g.end.getTime() - g.start.getTime()) / 3600000) * hour - 1)} left="0" width="100%" lane={0}
                me={p.me} now={p.now} ghost draggable={false} />
              <span className="absolute -top-6 left-0 z-40 rounded-[4px] bg-foreground px-1.5 py-0.5 font-mono text-[11px] text-background tabular-nums" data-cal="drag-time">{span(g.start, g.end)}</span>
            </div>
          ))}
          {pend && !ghost && timedGhost(pend.start, pend.end, <div className="size-full rounded-[4px] border-[1.5px] border-brand bg-brand-tint" data-cal="pending" />)}
        </div>
      </div>
    </div>
      {empty && (
        <div className="pointer-events-none absolute inset-x-0 top-1/2 z-40 flex justify-center" style={{ paddingLeft: gutter }} data-cal="empty">
          <p className="flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm text-ink-2">Nothing scheduled. Press <Key>C</Key> to create an event</p>
        </div>
      )}
    </div>
  )
}
