// Snooze presets (spec §12.9): Later today, Tomorrow, Next week, Custom.
import { AlarmClock, CalendarClock, Sun, CalendarDays } from "lucide-react"
import { useState, type ReactNode } from "react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Eyebrow } from "@/frame/bits"
import { presetHint, snoozePresets } from "@/mail/model"

const ICON = { later: AlarmClock, tomorrow: Sun, "next-week": CalendarDays } as const

export function SnoozeMenu({ children, onPick, open, onOpenChange, title = "Snooze until" }: { children?: ReactNode; onPick: (d: Date) => void; open?: boolean; onOpenChange?: (o: boolean) => void; title?: string }) {
  const [inner, setInner] = useState(false)
  const isOpen = open ?? inner
  const set = (o: boolean) => { setInner(o); onOpenChange?.(o) }
  const [custom, setCustom] = useState("")
  const presets = snoozePresets()
  const pick = (d: Date) => { set(false); onPick(d) }
  return (
    <Popover open={isOpen} onOpenChange={set}>
      {children ? <PopoverTrigger asChild>{children}</PopoverTrigger> : <PopoverTrigger className="sr-only">Snooze</PopoverTrigger>}
      <PopoverContent align="end" className="w-64 gap-0 rounded-lg p-1" onClick={(e) => e.stopPropagation()}>
        <div className="flex h-7 items-center px-2"><Eyebrow>{title}</Eyebrow></div>
        {presets.map((p) => {
          const Icon = ICON[p.id as keyof typeof ICON] ?? AlarmClock
          return (
            <button key={p.id} type="button" onClick={() => pick(p.at)} className="flex h-8 pointer-coarse:h-11 w-full items-center gap-2.5 rounded-md px-2 text-[13px] outline-none hover:bg-panel focus-visible:bg-panel">
              <Icon className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />{p.label}
              <span className="ms-auto font-mono text-xs text-muted-foreground">{presetHint(p.at)}</span>
            </button>
          )
        })}
        <form className="mt-1 flex items-center gap-1.5 border-t px-1 pt-1.5 pb-1" onSubmit={(e) => { e.preventDefault(); const d = new Date(custom); if (!Number.isNaN(d.getTime()) && d.getTime() > Date.now()) pick(d) }}>
          <CalendarClock className="ms-1 size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
          <input type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom date and time"
            className="py-0 h-7 pointer-coarse:h-11 pointer-coarse:text-base min-w-0 flex-1 rounded-md border border-line-strong bg-card px-1.5 font-mono text-xs outline-none focus:border-ring" />
          <button type="submit" className="h-7 pointer-coarse:h-11 rounded-md bg-brand px-2 text-xs font-semibold text-brand-foreground hover:bg-brand-hover disabled:opacity-40" disabled={!custom}>Set</button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
