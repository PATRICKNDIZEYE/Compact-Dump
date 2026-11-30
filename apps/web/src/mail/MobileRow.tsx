// Phone conversation row (72px): avatar, sender and time, subject, preview. Swipe left to archive,
// swipe right to snooze. Touch only: the keyboard and mouse use MailRow's buttons.
import { AlarmClock, Archive, CalendarClock, CalendarDays, Paperclip, Star, Sun } from "lucide-react"
import { memo, useRef, useState, type PointerEvent as RPointerEvent } from "react"

import { cn } from "@/lib/utils"
import { Checkbox } from "@/components/ui/checkbox"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { LabelChip, PersonAvatar } from "@/frame/bits"
import type { Email, Mailbox } from "@/jmap"
import { backLabel, labelsOf, presetHint, rowTime, snoozePresets } from "@/mail/model"
import { displayName } from "@/util"

const THRESHOLD = 88 // px of travel that commits a swipe
const MAX = 140

interface Props {
  email: Email
  labels: Mailbox[]
  sentLike: boolean
  quiet: boolean
  checked: boolean
  selecting: boolean
  snoozedUntil?: string
  canArchive: boolean
  onOpen: (e: Email) => void
  onCheck: (e: Email, ev: { shift: boolean }) => void
  onArchive: (e: Email) => void
  onSnooze: (e: Email, until: Date) => void
}

export const MobileRow = memo(function MobileRow(p: Props) {
  const e = p.email
  const unread = !e.keywords?.$seen && !e.keywords?.$draft
  const strong = unread && !p.quiet
  const flagged = Boolean(e.keywords?.$flagged)
  const who = p.sentLike ? `To: ${displayName(e.to)}` : displayName(e.from)
  const whoEmail = (p.sentLike ? e.to : e.from)?.[0]?.email
  const count = (e.threadSize ?? 1) > 1 ? e.threadSize : 0
  const chips = labelsOf(e, p.labels)
  const subject = e.subject || "(no subject)"
  const time = p.snoozedUntil ? backLabel(new Date(p.snoozedUntil)) : rowTime(e.receivedAt)
  const name = `${unread ? "Unread. " : ""}${who}. ${subject}. ${rowTime(e.receivedAt)}${count ? `. ${count} messages` : ""}`

  const [dx, setDx] = useState(0)
  const [drag, setDrag] = useState(false)
  const st = useRef<{ x: number; y: number; id: number; mode: "idle" | "swipe" | "scroll" } | null>(null)
  const suppress = useRef(false)

  const down = (ev: RPointerEvent<HTMLDivElement>) => {
    if (ev.pointerType === "mouse" || p.selecting) return
    st.current = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, mode: "idle" }
  }
  const move = (ev: RPointerEvent<HTMLDivElement>) => {
    const s = st.current
    if (!s || s.id !== ev.pointerId || s.mode === "scroll") return
    const mx = ev.clientX - s.x, my = ev.clientY - s.y
    if (s.mode === "idle") {
      if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) { s.mode = "scroll"; return }
      if (Math.abs(mx) < 10) return
      s.mode = "swipe"; setDrag(true); suppress.current = true
      try { ev.currentTarget.setPointerCapture(ev.pointerId) } catch { /* the pointer may already be gone */ }
    }
    const lim = p.canArchive ? -MAX : 0
    setDx(Math.max(lim, Math.min(MAX, mx)))
  }
  const [snoozeOpen, setSnoozeOpen] = useState(false)
  const end = () => {
    const s = st.current
    st.current = null
    if (!s || s.mode !== "swipe") return
    setDrag(false)
    const v = dx
    setDx(0)
    if (v <= -THRESHOLD && p.canArchive) p.onArchive(e)
    else if (v >= THRESHOLD) setSnoozeOpen(true)
    setTimeout(() => { suppress.current = false }, 0)
  }

  return (
    <div role="listitem" data-unread={unread ? "true" : undefined} data-swiping={drag ? "true" : undefined} className="mail-item relative h-[72px] touch-pan-y overflow-hidden select-none">
      {/* revealed under the row while it travels */}
      <div className="absolute inset-0 flex items-center justify-between" aria-hidden="true">
        <span className={cn("flex h-full w-1/2 items-center ps-5 bg-brand text-brand-foreground", dx > 0 ? "opacity-100" : "opacity-0")}><AlarmClock className="size-5 stroke-[1.5]" /><span className="ms-2 text-sm font-medium">Snooze</span></span>
        <span className={cn("flex h-full w-1/2 items-center justify-end pe-5 bg-foreground text-background", dx < 0 ? "opacity-100" : "opacity-0")}><span className="me-2 text-sm font-medium">Archive</span><Archive className="size-5 stroke-[1.5]" /></span>
      </div>
      <div
        className={cn("relative flex h-full w-full bg-background", !drag && "transition-transform duration-[160ms] ease-out motion-reduce:transition-none")}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      >
        <button type="button" aria-label={name} className="absolute inset-0 z-0 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          onClick={(ev) => { if (suppress.current) { ev.preventDefault(); return } if (p.selecting) p.onCheck(e, { shift: false }); else p.onOpen(e) }} />
        <span className="pointer-events-none absolute inset-x-0 start-4 bottom-0 h-px bg-border" aria-hidden="true" />
        {strong && <span className="pointer-events-none absolute start-1.5 top-[30px] z-10 size-1.5 rounded-full bg-brand" aria-hidden="true" />}
        <div className="pointer-events-none relative z-10 flex w-full min-w-0 items-center gap-3 ps-3 pe-4">
          {/* the avatar is the select handle: a 44px target */}
          <span className="pointer-events-auto flex size-11 shrink-0 items-center justify-center" onClick={(ev) => { ev.stopPropagation(); p.onCheck(e, { shift: false }) }}>
            {p.selecting || p.checked
              ? <Checkbox checked={p.checked} aria-label={`Select ${who}`} className="size-5 rounded-[4px] border-line-strong bg-card" />
              : <PersonAvatar name={who.replace(/^To: /, "")} email={whoEmail} size={40} />}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span className="flex h-5 items-center gap-1.5">
              <span className={cn("min-w-0 truncate text-[15px] leading-5", strong ? "font-semibold text-foreground" : p.quiet ? "text-muted-foreground" : "text-ink-2")}>{who}</span>
              {count ? <span className="shrink-0 font-mono text-xs text-muted-foreground">({count})</span> : null}
              <span className="ms-auto flex shrink-0 items-center gap-1.5 ps-2">
                {flagged && <Star className="mail-flag size-3.5 fill-current stroke-[1.5] text-ink-2" aria-label="Starred" />}
                {e.hasAttachment && <Paperclip className="size-3.5 stroke-[1.5] text-muted-foreground" aria-label="Has attachment" />}
                {p.snoozedUntil && <AlarmClock className="size-3.5 stroke-[1.5] text-muted-foreground" aria-label="Snoozed" />}
                <time dateTime={e.receivedAt} className={cn("font-mono text-xs tabular-nums", strong ? "font-semibold text-foreground" : "text-muted-foreground")}>{time}</time>
              </span>
            </span>
            <span className={cn("truncate text-sm leading-[18px]", strong ? "font-semibold text-foreground" : "text-ink-2")}>
              {e.keywords?.$draft && <span className="me-1.5 text-xs font-semibold text-destructive">Draft</span>}{subject}
            </span>
            <span className="flex h-[18px] items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-[13px] leading-[18px] text-muted-foreground">{e.preview}</span>
              {chips.slice(0, 1).map((l) => <LabelChip key={l.id} name={l.name} className="max-w-[88px]" />)}
            </span>
          </span>
        </div>
      </div>
      {snoozeOpen && <SnoozeSheet open onOpenChange={setSnoozeOpen} onPick={(d) => { setSnoozeOpen(false); p.onSnooze(e, d) }} />}
    </div>
  )

})

const ICON = { later: AlarmClock, tomorrow: Sun, "next-week": CalendarDays } as const

/** Bottom sheet with the snooze presets and a custom date, 52px rows. */
export function SnoozeSheet({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (d: Date) => void }) {
  const [custom, setCustom] = useState("")
  const presets = snoozePresets()
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" showCloseButton={false} className="gap-0 rounded-t-xl pb-[env(safe-area-inset-bottom)]">
        <SheetTitle className="px-4 pt-4 pb-1 text-[15px] font-semibold">Snooze until</SheetTitle>
        <SheetDescription className="sr-only">Pick when this conversation should return to your inbox.</SheetDescription>
        <div className="flex flex-col py-1">
          {presets.map((s) => {
            const Icon = ICON[s.id as keyof typeof ICON] ?? AlarmClock
            return (
              <button key={s.id} type="button" onClick={() => onPick(s.at)} className="flex h-[52px] items-center gap-3 px-4 text-start text-[15px] outline-none active:bg-panel focus-visible:bg-panel">
                <Icon className="size-5 stroke-[1.5] text-muted-foreground" aria-hidden="true" />{s.label}
                <span className="ms-auto font-mono text-xs text-muted-foreground">{presetHint(s.at)}</span>
              </button>
            )
          })}
          <form className="flex items-center gap-2 border-t px-4 py-3" onSubmit={(ev) => { ev.preventDefault(); const d = new Date(custom); if (!Number.isNaN(d.getTime()) && d.getTime() > Date.now()) onPick(d) }}>
            <CalendarClock className="size-5 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
            <input type="datetime-local" value={custom} onChange={(ev) => setCustom(ev.target.value)} aria-label="Custom date and time"
              className="h-11 min-w-0 flex-1 rounded-md border border-line-strong bg-card px-2 text-base outline-none focus:border-ring" />
            <button type="submit" disabled={!custom} className="h-11 rounded-md bg-brand px-4 text-[15px] font-semibold text-brand-foreground disabled:opacity-40">Set</button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  )
}
