// Small shared calendar pieces: the flat status toast, colour fills, RSVP icons.
import { Check, CircleHelp, X } from "lucide-react"
import type { CSSProperties } from "react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import { Key } from "@/frame/bits"
import type { PartStat } from "./model"

/** Same flat dark toast as the frame's (bottom-left), with an optional Undo. */
export function notify(text: string, undo?: () => void) {
  toast.custom((t) => (
    <div className="flex h-10 w-fit max-w-[440px] items-center gap-3 rounded-md bg-foreground ps-3.5 pe-1.5 text-[13px] text-background" role="status" data-cal="toast">
      <span className="truncate">{text}</span>
      {undo && (
        <button type="button" data-cal="undo" onClick={() => { toast.dismiss(t); undo() }} className="flex h-7 items-center gap-1.5 rounded px-2 font-semibold text-background hover:bg-background/15">
          Undo <Key tone="onInk">Z</Key>
        </button>
      )}
      {!undo && <span className="w-1.5" />}
    </div>
  ), { id: "fllare-status", duration: undo ? 6000 : 4000, toasterId: "frame" })
}

/**
 * Calendar colour as a flat tint over the page background (14 % light, 26 % dark), never an alpha stack.
 * Use with the `tint` class so the percentage follows the theme.
 */
export const tint = "[--p:14%] dark:[--p:19%]"
export const tintStrong = "[--p:20%] dark:[--p:26%]"
export const fill = (c: string): CSSProperties => ({ "--c": c, background: `color-mix(in srgb, ${c} var(--p), var(--background))` } as CSSProperties)

export function Swatch({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-2.5 shrink-0 rounded-[3px]", className)} style={{ background: color }} />
}

export const STATUS_LABEL: Record<PartStat, string> = {
  accepted: "Going", declined: "Not going", tentative: "Maybe", "needs-action": "Awaiting reply", delegated: "Delegated",
}

export function RsvpIcon({ status, className }: { status: PartStat; className?: string }) {
  const base = cn("inline-flex size-4 shrink-0 items-center justify-center rounded-full [&_svg]:size-2.5 [&_svg]:stroke-[2.5]", className)
  if (status === "accepted") return <span className={cn(base, "bg-foreground text-background")} aria-label="Going" role="img"><Check /></span>
  if (status === "declined") return <span className={cn(base, "border border-line-strong text-muted-foreground")} aria-label="Not going" role="img"><X /></span>
  if (status === "tentative") return <span className={cn(base, "border border-dashed border-ink-2 text-ink-2")} aria-label="Maybe" role="img"><CircleHelp className="size-3!" /></span>
  return <span className={cn(base, "border border-dashed border-line-strong")} aria-label="Awaiting reply" role="img" />
}

export const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)

/** Per-device calendar preferences (view, density, panels) in localStorage under fllare.*. */
export const prefs = {
  get<T>(k: string, d: T): T {
    try { const v = localStorage.getItem(`fllare.${k}`); return v === null ? d : (JSON.parse(v) as T) } catch { return d }
  },
  set(k: string, v: unknown) { try { localStorage.setItem(`fllare.${k}`, JSON.stringify(v)) } catch { /* storage full or blocked */ } },
}
