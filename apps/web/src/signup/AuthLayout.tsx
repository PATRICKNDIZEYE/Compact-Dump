// The frame shared by sign-in, signup and joining: the form on paper (left) and a brand panel on the panel tone
// (right, desktop only), with a short brand strip under the form on phones. Flat: hairlines and type only.
import type { ReactNode } from "react"
import { Check, Moon, Sun } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Wordmark } from "@/Wordmark"
import { AuthFooter } from "@/auth/AuthFooter"

export function AuthLayout({ theme, onToggleTheme, side, children, wide, footer, strip, topRight, assist }: {
  theme: string; onToggleTheme: () => void
  /** The desktop panel on the right. Without it the page is a single centred column. */
  side?: ReactNode
  children: ReactNode
  wide?: boolean
  /** Extra items at the end of the footer row. */
  footer?: ReactNode
  /** Shown under the form below the desktop breakpoint (where the side panel is hidden). */
  strip?: ReactNode
  /** Beside the theme switch in the header, e.g. "Sign in". */
  topRight?: ReactNode
  /** The "Need a hand?" launcher, in the header. */
  assist?: ReactNode
}) {
  const dark = theme === "t-dark"
  return (
    <div className={cn("grid min-h-svh bg-background text-foreground", side && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]")} data-auth-layout>
      <div className="flex min-w-0 flex-col px-5 py-5 sm:px-8 md:px-12 md:py-8">
        <header className="flex items-center justify-between gap-4">
          <a href="/" aria-label="Compact home" className="flex items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"><Wordmark height={22} /></a>
          <div className="flex items-center gap-2">
            {topRight}
            {assist}
            <Button variant="ghost" size="icon" onClick={onToggleTheme} aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}>
              {dark ? <Sun /> : <Moon />}
            </Button>
          </div>
        </header>
        <main className="flex flex-1 flex-col items-center py-10 md:justify-center md:py-14">
          <div className={cn("flex w-full flex-col gap-12", wide ? "max-w-xl" : "max-w-[400px]")}>
            {children}
            {strip}
          </div>
        </main>
        <AuthFooter extra={footer} />
      </div>
      {side && (
        <aside className="relative hidden overflow-hidden border-s bg-muted p-12 lg:sticky lg:top-0 lg:flex lg:h-svh lg:flex-col xl:p-16" data-auth-side>
          {side}
        </aside>
      )}
    </div>
  )
}

/** The title block of every auth screen: optional spot illustration, display headline, one supporting line. */
export function AuthHeading({ title, text, art, eyebrow }: { title: ReactNode; text?: ReactNode; art?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      {art && <div className="mb-3 w-[120px] text-foreground" aria-hidden="true">{art}</div>}
      {eyebrow && <p className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">{eyebrow}</p>}
      <h1 className="text-[32px] leading-[1.1] font-normal tracking-[-0.035em] text-balance">{title}</h1>
      {text && <p className="text-[15px] leading-6 text-pretty text-muted-foreground">{text}</p>}
    </div>
  )
}

/** Vertical step list for the side panel; the current step is marked with the accent. */
export function StepList({ steps, current, done, title, intro, children }: {
  steps: readonly { id: string; title: string; hint?: string }[]; current: string; done: (id: string) => boolean; title: string; intro?: ReactNode; children?: ReactNode
}) {
  return (
    <div className="flex h-full max-w-md flex-col gap-10">
      <div className="flex flex-col gap-4">
        <p className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">New workspace</p>
        <h2 className="text-[40px] leading-[1.05] font-normal tracking-[-0.04em] text-balance">{title}</h2>
        {intro && <p className="text-[15px] leading-6 text-muted-foreground text-balance">{intro}</p>}
      </div>
      <ol className="flex flex-col border-t border-line-strong" aria-label="Progress">
        {steps.map((s, i) => {
          const isDone = done(s.id)
          const isCurrent = s.id === current
          return (
            <li key={s.id} className="flex items-start gap-4 border-b border-line-strong py-3.5 text-sm" aria-current={isCurrent ? "step" : undefined} data-progress-step={s.id} data-done={isDone}>
              <span className={cn("mt-px flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong font-mono text-[11px] tabular-nums",
                isCurrent && "border-brand bg-brand text-brand-foreground", isDone && !isCurrent && "border-foreground bg-foreground text-background")}>
                {isDone && !isCurrent ? <Check className="size-3" aria-hidden="true" /> : i + 1}
                {isDone && !isCurrent && <span className="sr-only">Done: </span>}
              </span>
              <span className="flex flex-col gap-0.5">
                <span className={cn(isCurrent ? "font-medium" : isDone ? "text-foreground" : "text-muted-foreground")}>{s.title}</span>
                {s.hint && isCurrent && <span className="text-[13px] text-muted-foreground">{s.hint}</span>}
              </span>
            </li>
          )
        })}
      </ol>
      {children && <div className="mt-auto">{children}</div>}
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
