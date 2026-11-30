// Settings layout and save patterns (settings spec §1–§3): sticky page header, 720px form column + 300px right rail,
// instant-save toggle rows, and a dirty-state Save bar for text forms (with a leave guard).
import { useEffect, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"

/** Text forms with unsaved changes register here so leaving the section asks first. */
export const dirtyForms = new Set<string>()
export function useDirty(key: string, dirty: boolean) {
  useEffect(() => {
    if (dirty) dirtyForms.add(key); else dirtyForms.delete(key)
    return () => { dirtyForms.delete(key) }
  }, [key, dirty])
}

export interface SettingsCtx {
  notify: (text: string, undo?: () => void) => void
}

export function SettingsPage({ title, description, children, rail, wide }: { title: string; description: string; children: ReactNode; rail?: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="sticky top-0 z-10 border-b bg-background px-8 pt-6 pb-4">
        <h1 className="text-xl leading-7 font-semibold tracking-[-0.02em]">{title}</h1>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>
      </header>
      <div className="flex gap-12 px-8 pt-6 pb-12">
        <div className={cn("flex min-w-0 flex-1 flex-col gap-8", wide ? "max-w-[1000px]" : "max-w-[720px]")}>{children}</div>
        {rail && <aside className="hidden w-[300px] shrink-0 flex-col gap-4 xl:flex" aria-label="About this page">{rail}</aside>}
      </div>
    </div>
  )
}

/** Right-rail card. */
export function RailCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border bg-panel p-4 text-[13px]">
      <h2 className="mb-2 text-[11px] leading-4 font-semibold tracking-[0.06em] text-muted-foreground uppercase">{title}</h2>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  )
}

/** Card with a footer Save bar: Save disabled until dirty, "Unsaved changes" while dirty. */
export function FormCard({ title, children, dirty, busy, onSave, onCancel, saveLabel = "Save", footerLeft, saved }: {
  title?: string; children: ReactNode; dirty: boolean; busy?: boolean; onSave: () => void; onCancel: () => void; saveLabel?: string; footerLeft?: ReactNode; saved?: boolean
}) {
  return (
    <form className="rounded-lg border bg-card" onSubmit={(e) => { e.preventDefault(); if (dirty && !busy) onSave() }} data-form-card>
      {title && <header className="border-b px-4 py-2.5 text-[13px] font-semibold">{title}</header>}
      <div className="flex flex-col gap-4 px-4 py-4">{children}</div>
      <footer className="flex min-h-12 items-center gap-2 border-t px-4 py-2">
        <span className="text-xs text-muted-foreground" role="status">{dirty ? "Unsaved changes" : saved ? <span data-saved>Saved</span> : footerLeft}</span>
        <Button type="button" variant="outline" size="sm" className="ms-auto" disabled={!dirty || busy} onClick={onCancel}>Cancel</Button>
        <Button type="submit" size="sm" disabled={!dirty || busy}>{busy ? "Saving…" : saveLabel}</Button>
      </footer>
    </form>
  )
}

/** Inline toggle row: title + switch, helper below (settings §2). Saves instantly. */
export function ToggleRow({ id, label, help, checked, onChange, disabled, locked }: { id: string; label: string; help?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; locked?: string }) {
  return (
    <div className="flex min-h-14 items-center gap-6 border-b px-4 py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="text-[13px] font-medium">{label}</label>
        {help && <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>}
        {locked && <p className="mt-0.5 text-xs text-muted-foreground">{locked}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} data-toggle />
    </div>
  )
}

/** Labelled choice row with a segmented control. Saves instantly. */
export function ChoiceRow<T extends string>({ label, help, value, options, onChange, name }: { label: string; help?: ReactNode; value: T; options: [T, string][]; onChange: (v: T) => void; name: string }) {
  return (
    <div className="flex min-h-14 flex-col gap-2 border-b px-4 py-3 last:border-b-0 sm:flex-row sm:items-center sm:gap-6">
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium" id={`${name}-label`}>{label}</div>
        {help && <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>}
      </div>
      <div role="radiogroup" aria-labelledby={`${name}-label`} className="inline-flex w-fit shrink-0 rounded-lg border bg-panel p-0.5" data-choice={name}>
        {options.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => value !== v && onChange(v)}
            className={cn("h-7 rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", value === v ? "border bg-background text-foreground" : "text-ink-2 hover:text-foreground")}>{l}</button>
        ))}
      </div>
    </div>
  )
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-lg border bg-card", className)}>{children}</div>
}
