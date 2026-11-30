// Send split button (spec §8.4): "Send ⌘↵" plus Send later…, Send + archive, Remind me if no reply.
import { Archive, BellRing, Check, ChevronDown, Clock3, Loader2 } from "lucide-react"
import { useState } from "react"

import { cn } from "@/lib/utils"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { Eyebrow, Key } from "@/frame/bits"
import { presetHint } from "@/mail/model"

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

export interface SendOpts { at?: Date; archive?: boolean; remind?: boolean }

export function sendLaterPresets(now = new Date()): { label: string; at: Date }[] {
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1); tomorrow.setHours(8, 0, 0, 0)
  const afternoon = new Date(now); afternoon.setDate(now.getDate() + 1); afternoon.setHours(13, 0, 0, 0)
  const monday = new Date(now); monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7)); monday.setHours(8, 0, 0, 0)
  return [
    { label: "Tomorrow morning", at: tomorrow },
    { label: "Tomorrow afternoon", at: afternoon },
    { label: "Monday morning", at: monday },
  ]
}

export function SendButton({ busy, disabled, canSchedule, maxDelay, canArchive, remind, onRemind, onSend, scheduleOpen, onScheduleOpen }: {
  busy?: boolean; disabled?: boolean; canSchedule: boolean; maxDelay: number; canArchive?: boolean
  remind: boolean; onRemind: (on: boolean) => void; onSend: (o: SendOpts) => void
  scheduleOpen?: boolean; onScheduleOpen?: (o: boolean) => void
}) {
  const [innerLater, setInnerLater] = useState(false)
  const later = scheduleOpen ?? innerLater
  const setLater = (o: boolean) => { setInnerLater(o); onScheduleOpen?.(o) }
  const [custom, setCustom] = useState("")
  const limit = Date.now() + maxDelay * 1000
  const pick = (at: Date) => { setLater(false); onSend({ at, remind }) }
  return (
    <Popover open={later} onOpenChange={setLater}>
      <PopoverAnchor asChild>
        <div className="flex h-8 pointer-coarse:h-11 overflow-hidden rounded-md bg-brand text-brand-foreground">
          <button type="submit" disabled={disabled || busy} className="send-btn flex h-full items-center gap-2 rounded-none bg-brand ps-3 pe-2.5 text-[13px] font-semibold text-brand-foreground outline-none hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-60">
            {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}Send
            <span className="flex gap-0.5 pointer-coarse:hidden"><Key tone="onBrand">{isMac ? "⌘" : "Ctrl"}</Key><Key tone="onBrand">↵</Key></span>
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="More send options" disabled={disabled || busy} className="flex w-7 pointer-coarse:w-11 items-center justify-center border-s border-white/25 outline-none hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60">
                <ChevronDown className="size-4" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="w-60 rounded-lg">
              {canSchedule && <DropdownMenuItem className="h-8 gap-2.5 text-[13px]" onSelect={() => setTimeout(() => setLater(true), 0)}><Clock3 /> Send later…</DropdownMenuItem>}
              {canArchive && <DropdownMenuItem className="h-8 gap-2.5 text-[13px]" onSelect={() => onSend({ archive: true, remind })}><Archive /> Send + archive</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="h-8 gap-2.5 text-[13px]" onSelect={(e) => { e.preventDefault(); onRemind(!remind) }}>
                <BellRing /> Remind me if no reply <Check className={cn("ms-auto text-brand", !remind && "invisible")} />
              </DropdownMenuItem>
              {remind && <DropdownMenuLabel className="pt-0 text-xs font-normal text-muted-foreground">Shows under Reminders until someone replies.</DropdownMenuLabel>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </PopoverAnchor>
      <PopoverContent side="top" align="end" className="w-64 gap-0 rounded-lg p-1">
        <div className="flex h-7 items-center px-2"><Eyebrow>Send later</Eyebrow></div>
        {sendLaterPresets().filter((p) => p.at.getTime() < limit).map((p) => (
          <button key={p.label} type="button" onClick={() => pick(p.at)} className="flex h-8 w-full items-center rounded-md px-2 text-[13px] hover:bg-panel">
            {p.label}<span className="ms-auto font-mono text-xs text-muted-foreground">{presetHint(p.at)}</span>
          </button>
        ))}
        <form className="mt-1 flex items-center gap-1.5 border-t px-1 pt-1.5 pb-1" onSubmit={(e) => { e.preventDefault(); const d = new Date(custom); if (d.getTime() > Date.now() && d.getTime() < limit) pick(d) }}>
          <input type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Send at"
            className="py-0 h-7 min-w-0 flex-1 rounded-md border border-line-strong bg-card px-1.5 font-mono text-xs outline-none focus:border-ring" />
          <button type="submit" disabled={!custom} className="h-7 rounded-md bg-brand px-2 text-xs font-semibold text-brand-foreground hover:bg-brand-hover disabled:opacity-40">Schedule</button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
