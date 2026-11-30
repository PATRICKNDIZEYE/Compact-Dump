// Shared pieces of the admin console and Settings (spec admin §1, settings §2). Flat: hairlines and tints only.
import { Check, CircleAlert, CircleCheck, CircleDashed, CircleMinus, Copy, type LucideIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

export const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")

/** Bytes as a short size: 820 KB, 4.2 MB, 15 GB. */
export function size(n?: number | null): string {
  if (n === undefined || n === null) return "—"
  if (n < 1024 * 1024) return `${Math.max(0, Math.round(n / 1024))} KB`
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`
  const g = n / 1024 ** 3
  return `${g.toFixed(g < 10 && g % 1 > 0.05 ? 1 : 0)} GB`
}

/** "3 min ago", "yesterday", "12 Nov". */
export function ago(iso?: string | null, now = Date.now()): string {
  if (!iso) return "Never"
  const t = new Date(iso).getTime()
  const s = Math.round((now - t) / 1000)
  if (s < 60) return "Just now"
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  if (s < 2 * 86400) return "Yesterday"
  if (s < 7 * 86400) return `${Math.round(s / 86400)} days ago`
  return new Date(t).toLocaleDateString([], { day: "numeric", month: "short", year: new Date(t).getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" })
}

export function stamp(iso: string): string {
  return new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

/** "Chrome on macOS" from a user agent. */
export function device(agent: string): string {
  if (!agent) return "Unknown device"
  const b = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : /curl|python|reqwest/i.test(agent) ? "Script" : "Browser"
  const os = /iPhone|iPad/.test(agent) ? "iOS" : /Android/.test(agent) ? "Android" : /Mac OS X|Macintosh/.test(agent) ? "macOS" : /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : ""
  return os ? `${b} on ${os}` : b
}

/** Page header (admin §1): title 20/28, subtitle 13 muted, actions right; hairline below; sticky. */
export function PageHeader({ title, subtitle, actions, children, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn("sticky top-0 z-10 border-b bg-background px-6 pt-5", children ? "pb-0" : "pb-4", className)}>
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl leading-7 font-semibold tracking-[-0.02em]">{title}</h1>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  )
}

/** Bordered card on paper; optional 40px header row with a title left and an action right. */
export function Panel({ title, action, children, className, bodyClassName, id, footer }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; id?: string; footer?: ReactNode }) {
  return (
    <section id={id} className={cn("rounded-lg border bg-card", className)}>
      {(title || action) && (
        <header className="flex min-h-10 items-center gap-3 border-b px-4 py-2">
          <h2 className="flex-1 text-[13px] font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
      {footer && <footer className="flex min-h-11 items-center gap-3 border-t px-4 py-2">{footer}</footer>}
    </section>
  )
}

/** Section heading above a card (settings §2). */
export function Section({ title, description, children, className, action }: { title: string; description?: ReactNode; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** Policy row: label + helper on the left, control on the right (admin §3.6). */
export function Row({ label, help, children, htmlFor, className }: { label: ReactNode; help?: ReactNode; children?: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cn("flex min-h-14 flex-col gap-2 border-b px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:gap-6", className)}>
      <div className="min-w-0 flex-1">
        {htmlFor ? <label htmlFor={htmlFor} className="text-[13px] font-medium">{label}</label> : <div className="text-[13px] font-medium">{label}</div>}
        {help && <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  )
}

/** Stat tile (admin §3.1): 11px uppercase label, 28px number, 12px secondary line. */
export function Stat({ label, value, sub, onClick, className }: { label: string; value: ReactNode; sub?: ReactNode; onClick?: () => void; className?: string }) {
  const body = (
    <>
      <span className="text-[11px] leading-4 font-semibold tracking-[0.06em] text-muted-foreground uppercase">{label}</span>
      <span className={cn("mt-2 text-[28px] leading-8 font-normal tracking-[-0.03em] tabular-nums", onClick && "text-brand")}>{value}</span>
      {sub && <span className="mt-1 truncate text-xs text-muted-foreground">{sub}</span>}
    </>
  )
  const cls = cn("flex min-h-[100px] min-w-0 flex-col rounded-lg border bg-card px-4 py-3 text-start", className)
  return onClick
    ? <button type="button" onClick={onClick} className={cn(cls, "outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring")}>{body}</button>
    : <div className={cls}>{body}</div>
}

type Tone = "ok" | "warn" | "bad" | "off" | "pending"
const TONE: Record<Tone, { icon: LucideIcon; cls: string }> = {
  ok: { icon: CircleCheck, cls: "text-foreground" },
  warn: { icon: CircleAlert, cls: "text-ink-2" },
  bad: { icon: CircleAlert, cls: "text-destructive" },
  off: { icon: CircleMinus, cls: "text-muted-foreground" },
  pending: { icon: CircleDashed, cls: "text-muted-foreground" },
}

/** Status as icon + word, never colour alone (admin §3.2). */
export function Status({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  const { icon: Icon, cls } = TONE[tone]
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[13px] whitespace-nowrap", className)}>
      <Icon className={cn("size-3.5 shrink-0 stroke-[1.75]", cls)} aria-hidden="true" />
      <span className={tone === "bad" ? "text-destructive" : undefined}>{children}</span>
    </span>
  )
}

/** Outline chip (Admin, You, Primary…). */
export function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex h-5 shrink-0 items-center rounded-[4px] border px-1.5 text-[11px] leading-none font-medium text-ink-2", className)}>{children}</span>
}

/** 4px usage bar; the fill is ink, or the danger colour at ≥ 90 %. */
export function Meter({ used, total, label, className }: { used: number; total?: number | null; label: string; className?: string }) {
  const pct = total ? Math.min(100, (used / total) * 100) : 0
  return (
    <div className={cn("h-1 w-full overflow-hidden rounded-full bg-panel-2", className)} role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <div className={cn("h-full rounded-full", pct >= 90 ? "bg-destructive" : "bg-foreground")} style={{ width: `${Math.max(total ? 1.5 : 0, pct)}%` }} />
    </div>
  )
}

export function CopyButton({ text, label = "Copy", withText = false, className }: { text: string; label?: string; withText?: boolean; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button type="button" variant="ghost" size={withText ? "sm" : "icon-xs"} className={cn(done && "text-brand", className)} aria-label={`${label}: ${text.slice(0, 40)}`}
      onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }) }}>
      {done ? <Check /> : <Copy />}{withText && (done ? "Copied" : label)}
    </Button>
  )
}

/** Shown once: a temporary password or secret. */
export function SecretDialog({ title, description, secret, onDone }: { title: string; description: ReactNode; secret: string; onDone: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onDone()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="secret-box flex items-center justify-between gap-2 rounded-lg border bg-panel px-3 py-2">
          <code className="font-mono text-sm break-all">{secret}</code>
          <CopyButton text={secret} withText />
        </div>
        <DialogFooter><Button onClick={onDone}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Irreversible action: type the exact value to enable the button. */
export function ConfirmTyped({ title, description, value, action, onConfirm, onClose }: { title: string; description: ReactNode; value: string; action: string; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = typed.trim().toLowerCase() === value.toLowerCase()
  const go = async () => {
    setBusy(true); setError(null)
    try { await onConfirm() } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return (
    <AlertDialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <Field>
          <FieldLabel htmlFor="confirm-typed">Type <b className="font-mono font-medium">{value}</b> to confirm</FieldLabel>
          <Input id="confirm-typed" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} autoComplete="off"
            onKeyDown={(e) => { if (e.key === "Enter" && ready && !busy) { e.preventDefault(); void go() } }} />
        </Field>
        {error && <FieldError role="alert">{error}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" className="confirm-typed" disabled={busy || !ready} onClick={(e) => { e.preventDefault(); void go() }}>{busy ? "Working…" : action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** Simple yes/no confirmation. */
export function Confirm({ title, description, action, destructive, onConfirm, onClose }: { title: string; description: ReactNode; action: string; destructive?: boolean; onConfirm: () => Promise<void>; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <AlertDialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error && <FieldError role="alert">{error}</FieldError>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant={destructive ? "destructive" : "default"} className="confirm-action" disabled={busy}
            onClick={(e) => { e.preventDefault(); setBusy(true); setError(null); onConfirm().catch((x) => { setError(errText(x)); setBusy(false) }) }}>
            {busy ? "Working…" : action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function ErrorBox({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={cn("flex flex-wrap items-center gap-3 rounded-lg border bg-card px-4 py-3 text-[13px]", className)}>
      <CircleAlert className="size-4 text-destructive" aria-hidden="true" />
      <span className="min-w-0 flex-1"><b className="font-medium">Couldn’t load this.</b> <span className="text-muted-foreground">{message}</span></span>
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  )
}

export function SkeletonRows({ n = 5, className }: { n?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col", className)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex h-11 items-center gap-3 border-b px-4 last:border-b-0">
          <Skeleton className="size-7 rounded-full" /><Skeleton className="h-3 w-48" /><Skeleton className="ms-auto h-3 w-20" />
        </div>
      ))}
    </div>
  )
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center text-[13px] text-muted-foreground">
      <p>{children}</p>
      {action}
    </div>
  )
}

/** Truncated text with the full value in a tooltip. */
export function Trunc({ children, full, className }: { children: ReactNode; full: string; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild><span className={cn("block truncate", className)}>{children}</span></TooltipTrigger>
      <TooltipContent className="max-w-sm break-all">{full}</TooltipContent>
    </Tooltip>
  )
}

/** Flat grouped bar chart: one bar per series per category, hover tooltip, legend, baseline grid. */
export function BarChart({ data, series, height = 180, label, format = (n) => n.toLocaleString() }: {
  data: { key: string; label: string; values: number[] }[]
  series: { name: string; className: string }[]
  height?: number
  label: string
  format?: (n: number) => string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...data.flatMap((d) => d.values))
  const nice = (() => { const p = 10 ** Math.floor(Math.log10(max)); const m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p })()
  const ticks = [0, nice / 2, nice]
  return (
    <figure className="flex flex-col gap-3" aria-label={label}>
      {series.length > 1 && (
        <figcaption className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
          {series.map((s) => <span key={s.name} className="inline-flex items-center gap-1.5"><span className={cn("size-2 rounded-[2px]", s.className)} aria-hidden="true" />{s.name}</span>)}
        </figcaption>
      )}
      <div className="relative flex" style={{ height }}>
        <div className="relative w-10 shrink-0" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="absolute end-2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground tabular-nums" style={{ top: `${100 - (t / nice) * 100}%` }}>{format(t)}</span>
          ))}
        </div>
        <div className="relative flex flex-1 items-end gap-[2px] border-b" role="list">
          {ticks.slice(1).map((t) => <div key={t} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-border" style={{ top: `${100 - (t / nice) * 100}%` }} aria-hidden="true" />)}
          {data.map((d, i) => (
            <div key={d.key} role="listitem" tabIndex={0} aria-label={`${d.label}: ${d.values.map((v, j) => `${series[j]?.name} ${format(v)}`).join(", ")}`}
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              className={cn("relative flex h-full min-w-0 flex-1 items-end justify-center gap-[2px] rounded-t-[4px] px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring", hover === i && "bg-panel")}>
              {d.values.map((v, j) => (
                <div key={j} className={cn("min-w-0 flex-1 max-w-6 rounded-t-[4px]", series[j]?.className)} style={{ height: `${(v / nice) * 100}%`, minHeight: v ? 2 : 0 }} />
              ))}
              {hover === i && (
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 w-max -translate-x-1/2 rounded-md border bg-popover px-2.5 py-1.5 text-xs">
                  <div className="mb-0.5 font-medium">{d.label}</div>
                  {d.values.map((v, j) => (
                    <div key={j} className="flex items-center gap-2 text-muted-foreground">
                      <span className={cn("size-2 rounded-[2px]", series[j]?.className)} aria-hidden="true" />{series[j]?.name}
                      <span className="ms-auto ps-3 font-mono text-foreground tabular-nums">{format(v)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="flex ps-10" aria-hidden="true">
        {data.map((d, i) => (
          <span key={d.key} className="min-w-0 flex-1 truncate text-center font-mono text-[11px] text-muted-foreground">
            {data.length <= 14 || i % Math.ceil(data.length / 10) === 0 ? d.label : ""}
          </span>
        ))}
      </div>
    </figure>
  )
}

/** Mono 12 key/value line used in DNS and detail panes. */
export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={cn("font-mono text-xs break-all", className)}>{children}</code>
}
