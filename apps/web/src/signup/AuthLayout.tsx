// The frame shared by signup, joining and the legal pages: the sign-in page's split layout, with any
// side panel on the right (a progress list for signup). Flat: borders and type only.
import type { ReactNode } from "react"
import { Moon, Sun } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Wordmark } from "@/Wordmark"

export function AuthLayout({ theme, onToggleTheme, side, children, wide, footer, assist }: {
  theme: string; onToggleTheme: () => void; side?: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode; /** The "Need a hand?" launcher. */ assist?: ReactNode
}) {
  const dark = theme === "t-dark"
  return (
    <div className={cn("grid min-h-svh bg-background text-foreground", side && "lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]")}>
      <div className="flex min-w-0 flex-col p-5 md:p-10">
        <div className="flex items-center justify-between">
          <a href="/" aria-label="Fllare home" className="flex items-center"><Wordmark height={22} /></a>
          <div className="flex items-center gap-1">{assist}<Button variant="ghost" size="icon" onClick={onToggleTheme} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>
            {dark ? <Sun /> : <Moon />}
          </Button></div>
        </div>
        <div className="flex flex-1 justify-center py-8 md:items-center md:py-12">
          <div className={cn("w-full", wide ? "max-w-xl" : "max-w-md")}>{children}</div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>© 2026 Fllare</span>
          <a href="/legal/terms" className="underline-offset-4 hover:text-foreground hover:underline">Terms</a>
          <a href="/legal/privacy" className="underline-offset-4 hover:text-foreground hover:underline">Privacy</a>
          {footer}
        </div>
      </div>
      {side && <aside className="relative hidden flex-col justify-center border-s bg-muted/40 p-10 lg:flex xl:p-16">{side}</aside>}
    </div>
  )
}

/** Vertical step list for the side panel; the current step is marked with the accent. */
export function StepList({ steps, current, done, title, intro }: {
  steps: readonly { id: string; title: string }[]; current: string; done: (id: string) => boolean; title: string; intro?: ReactNode
}) {
  return (
    <div className="flex max-w-sm flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold tracking-tight text-balance">{title}</h2>
        {intro && <p className="text-muted-foreground text-balance">{intro}</p>}
      </div>
      <ol className="flex flex-col" aria-label="Progress">
        {steps.map((s, i) => {
          const isDone = done(s.id)
          const isCurrent = s.id === current
          return (
            <li key={s.id} className="flex items-center gap-3 py-2 text-sm" aria-current={isCurrent ? "step" : undefined} data-progress-step={s.id} data-done={isDone}>
              <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full border font-mono text-xs tabular-nums",
                isCurrent && "border-brand bg-brand text-brand-foreground", isDone && !isCurrent && "border-foreground bg-foreground text-background")}>
                {isDone && !isCurrent ? "✓" : i + 1}
              </span>
              <span className={cn(isCurrent ? "font-medium" : "text-muted-foreground")}>{s.title}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** Compact progress for phones and the top of each step: "Step 2 of 5 · Your company" and a segmented bar. */
export function StepBar({ steps, current }: { steps: readonly { id: string; title: string }[]; current: string }) {
  const i = Math.max(0, steps.findIndex((s) => s.id === current))
  return (
    <div className="flex flex-col gap-2" data-step-bar>
      <p className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">Step {i + 1} of {steps.length} · {steps[i]?.title}</p>
      <div className="flex gap-1" aria-hidden="true">
        {steps.map((s, j) => <span key={s.id} className={cn("h-1 flex-1 rounded-full", j < i ? "bg-foreground" : j === i ? "bg-brand" : "bg-border")} />)}
      </div>
    </div>
  )
}
