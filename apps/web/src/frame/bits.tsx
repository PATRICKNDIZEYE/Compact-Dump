// Small shared pieces of the v2 frame. Flat: hairlines and tints only, no shadows.
import { forwardRef, type ComponentProps, type CSSProperties, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { hashIndex, LABEL_PALETTE, labelColor } from "@/mail/model"
import { initials } from "@/util"

/** Key cap: Geist Mono 11, 18px tall, paper fill, 1px hairline, radius 4 (spec §13). */
export function Key({ children, className, tone = "default" }: { children: ReactNode; className?: string; tone?: "default" | "onBrand" | "onInk" }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[4px] border px-1 font-mono text-[11px] leading-none font-normal not-italic",
        tone === "default" && "border-border bg-background text-muted-foreground",
        tone === "onBrand" && "border-white/30 bg-transparent text-white/70",
        tone === "onInk" && "border-background/25 bg-transparent text-background/80",
        className,
      )}
    >
      {children}
    </kbd>
  )
}

export function Keys({ keys, tone }: { keys: string; tone?: "default" | "onBrand" | "onInk" }) {
  return <span className="inline-flex items-center gap-0.5">{keys.split(" ").map((k, i) => <Key key={i} tone={tone}>{k}</Key>)}</span>
}

/** Tooltip body: label plus key caps, e.g. "Archive  E". */
export function Hint({ label, keys, children, side = "bottom" }: { label: string; keys?: string; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  // Touch screens have no hover, and a tooltip left open after a tap swallows the next Escape press.
  if (typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches) return <>{children}</>
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} className="gap-2 rounded-md px-2 py-1">
        {label}{keys && <Keys keys={keys} tone="onInk" />}
      </TooltipContent>
    </Tooltip>
  )
}

type IconBtnProps = ComponentProps<"button"> & { label: string; keys?: string; size?: 28 | 32; active?: boolean; side?: "top" | "bottom" | "left" | "right" }

/** Square ghost icon button with a tooltip that teaches the shortcut. */
export const IconBtn = forwardRef<HTMLButtonElement, IconBtnProps>(function IconBtn({ label, keys, size = 28, active, side, className, children, ...rest }, ref) {
  return (
    <Hint label={label} keys={keys} side={side}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-md text-ink-2 transition-colors duration-[120ms] ease-out outline-none hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 aria-expanded:bg-panel-2 [&_svg]:size-4 [&_svg]:stroke-[1.5]",
          size === 28 ? "size-7" : "size-8 [&_svg]:size-[18px]",
          "pointer-coarse:size-11", // touch targets are at least 44px
          active && "bg-brand-tint text-brand hover:bg-brand-tint hover:text-brand",
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    </Hint>
  )
})

/** The person's colour: their email (or name) hashed onto the 8 label-dot colours. */
// People skip the neutral grey swatch so every avatar carries a hue.
const PEOPLE = LABEL_PALETTE.filter((c) => c !== "#5E5E5E")
export const personColor = (key: string) => PEOPLE[hashIndex(key.trim().toLowerCase(), PEOPLE.length)]!

/**
 * Initials avatar (spec §7.4): the person's colour as a ~24 % tint behind initials in that colour at
 * full strength. Dark mode uses a deeper tint with the colour lifted toward white so it stays legible.
 */
export function PersonAvatar({ name, email, size = 24, className }: { name: string; email?: string; size?: number; className?: string }) {
  const c = personColor(email || name)
  const style = { "--c": c, width: size, height: size, fontSize: size <= 16 ? 8 : size <= 24 ? 10 : size <= 32 ? 12 : Math.round(size * 0.36) } as CSSProperties
  return (
    <span
      aria-hidden="true"
      style={style}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold tracking-[0.02em] select-none",
        "bg-[color-mix(in_srgb,var(--c)_24%,var(--background))] text-(--c)",
        "dark:bg-[color-mix(in_srgb,var(--c)_48%,var(--background))] dark:text-[color-mix(in_srgb,var(--c)_30%,white)]",
        className,
      )}
    >
      {size <= 16 ? initials(name || email || "?").slice(0, 1) : initials(name || email || "?")}
    </span>
  )
}

export function LabelDot({ name, className }: { name: string; className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block size-1.5 shrink-0 rounded-full", className)} style={{ background: labelColor(name) }} />
}

/** Label chip: text on panel with a 6px dot, never a coloured fill (spec §2, §7.4). */
export function LabelChip({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 max-w-[120px] shrink-0 items-center gap-1.5 rounded-[4px] bg-panel px-1.5 text-[11px] leading-none font-medium text-ink-2", className)}>
      <LabelDot name={name} />
      <span className="truncate">{name}</span>
    </span>
  )
}

/** 11/600 uppercase section label. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("text-[11px] leading-4 font-semibold tracking-[0.06em] text-muted-foreground uppercase", className)}>{children}</span>
}

/** Count badge: Mono 10, white on accent, radius 8 (bell and rail). */
export function CountBadge({ n, className }: { n: number; className?: string }) {
  if (!n) return null
  return (
    <span className={cn("inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 font-mono text-[10px] leading-none font-medium text-brand-foreground tabular-nums", className)}>
      {n > 99 ? "99+" : n}
    </span>
  )
}
