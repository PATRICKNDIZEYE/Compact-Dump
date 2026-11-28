import { useEffect, useMemo, useState } from "react"

import { cn } from "@/lib/utils"
import { AFRICA_DOTS, KIGALI, MAP_COLS, MAP_ROWS } from "@/components/africa-dots"

/** Live time in the data centre's zone, e.g. "14:32". */
function useZoneTime(tz: string) {
  const fmt = useMemo(() => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }), [tz])
  const [now, setNow] = useState(() => fmt.format(new Date()))
  useEffect(() => {
    const t = setInterval(() => setNow(fmt.format(new Date())), 15000)
    return () => clearInterval(t)
  }, [fmt])
  return now
}

/**
 * Dotted map of Africa with the Kigali region marked.
 * Flat by design: no glow, no gradients. The ring pulse stops under prefers-reduced-motion.
 */
export function ResidencyMap({ className }: { className?: string }) {
  const dots = useMemo(() => AFRICA_DOTS.split(" ").map((p) => p.split(",").map(Number) as [number, number]), [])
  const time = useZoneTime("Africa/Kigali")
  const left = `${(KIGALI.x / MAP_COLS) * 100}%`
  const top = `${(KIGALI.y / MAP_ROWS) * 100}%`

  return (
    <div className={cn("relative aspect-[57/59] w-full", className)}>
      <svg viewBox={`-0.5 -0.5 ${MAP_COLS} ${MAP_ROWS}`} className="absolute inset-0 size-full text-foreground/20" aria-hidden="true">
        {dots.map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={0.27} fill="currentColor" />
        ))}
      </svg>
      <span className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left, top }} aria-hidden="true">
        <span className="absolute left-1/2 top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#FF5A1F] opacity-60 motion-safe:animate-ping" />
        <span className="relative block size-2.5 rounded-full bg-[#FF5A1F] ring-2 ring-background" />
      </span>
      <div className="absolute ms-5 flex flex-col gap-0.5 rounded-md border bg-background px-2.5 py-1.5" style={{ left, top, transform: "translateY(-50%)" }}>
        <span className="whitespace-nowrap text-sm font-medium text-foreground">Kigali, Rwanda</span>
        <span className="whitespace-nowrap font-mono text-xs text-muted-foreground tabular-nums">{time} CAT</span>
      </div>
    </div>
  )
}
