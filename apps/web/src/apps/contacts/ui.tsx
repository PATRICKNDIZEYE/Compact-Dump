// Small shared pieces of the Contacts app. Flat, tokens only.
import { Check, ChevronDown, ChevronRight, Copy, Plus, X } from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { IconBtn } from "@/frame/bits"
import { prefs } from "@/mail/model"

/** Media-query hook: phones are under 768px, "compact" is under 1024px (the left nav collapses). */
export const mq = (q: string) => () => useSyncExternalStore(
  (cb) => { const m = window.matchMedia(q); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb) },
  () => window.matchMedia(q).matches, () => false,
)
export const useIsPhone = mq("(max-width: 767px)")
export const useIsCompact = mq("(max-width: 1023px)")

export const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Skeleton bar with the opacity pulse the rest of the app uses (no shimmer gradient). */
export const Bar = ({ className }: { className?: string }) => <span className={cn("inline-block rounded-[4px] bg-panel-2 animate-[pulse_1.2s_ease-in-out_infinite]", className)} aria-hidden="true" />

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <IconBtn label={done ? "Copied" : label} onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500) }) }}>
      {done ? <Check /> : <Copy />}
    </IconBtn>
  )
}

/** Collapsible section of the record's side panels. */
export function Section({ id, title, count, action, children, defaultOpen = true }: { id: string; title: string; count?: number; action?: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(() => prefs.get(`contacts.sec.${id}`, defaultOpen))
  return (
    <section className="border-b px-4">
      <div className="flex h-10 items-center gap-2 pointer-coarse:h-11">
        <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); prefs.set(`contacts.sec.${id}`, !open) }}
          className="flex flex-1 items-center gap-1.5 text-start text-[13px] font-semibold outline-none pointer-coarse:h-11 focus-visible:ring-2 focus-visible:ring-ring">
          {open ? <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" /> : <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}
          {title}
          {count !== undefined && <span className="font-mono text-[11px] font-normal text-muted-foreground">{count}</span>}
        </button>
        {action}
      </div>
      {open && <div className="pb-3">{children}</div>}
    </section>
  )
}

/**
 * A value that turns into an input when clicked. Enter or blur saves, Esc cancels. `onSave` may throw; the
 * message shows under the field and the field stays open.
 */
export function EditableText({ label, value, onSave, placeholder = "Add", mono, readOnly, validate, type = "text", link }: {
  label: string; value: string; onSave: (v: string) => Promise<void> | void; placeholder?: string; mono?: boolean; readOnly?: boolean
  validate?: (v: string) => string | null; type?: string; link?: string
}) {
  const [editing, setEditing] = useState(false)
  const [v, setV] = useState(value)
  const [err, setErr] = useState<string | null>(null)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!editing) setV(value) }, [value, editing])
  useEffect(() => { if (editing) { ref.current?.focus(); ref.current?.select() } }, [editing])
  const commit = async () => {
    const next = v.trim()
    if (next === value) { setEditing(false); setErr(null); return }
    const bad = validate?.(next)
    if (bad) { setErr(bad); return }
    try { await onSave(next); setEditing(false); setErr(null) } catch (e) { setErr(message(e)) }
  }
  const row = "flex min-h-8 flex-col justify-center py-1"
  const text = cn("truncate text-[13px]", mono && "font-mono text-xs")
  if (editing) {
    return (
      <div className={row}>
        <span className="text-[11px] leading-4 text-muted-foreground">{label}</span>
        <input ref={ref} type={type} value={v} aria-label={label} aria-invalid={err ? true : undefined} aria-describedby={err ? `${label}-err` : undefined}
          onChange={(e) => { setV(e.target.value); setErr(null) }} onBlur={() => void commit()}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void commit() } else if (e.key === "Escape") { e.stopPropagation(); setV(value); setErr(null); setEditing(false) } }}
          className={cn("h-7 w-full rounded-md border border-brand bg-card px-2 outline-none ring-2 ring-ring/30 pointer-coarse:h-11 pointer-coarse:text-base", mono ? "font-mono text-xs" : "text-[13px]")} />
        {err && <span id={`${label}-err`} role="alert" className="mt-0.5 text-xs text-destructive">{err}</span>}
      </div>
    )
  }
  return (
    <div className={row}>
      <span className="text-[11px] leading-4 text-muted-foreground">{label}</span>
      {readOnly ? <span className={cn(text, !value && "text-muted-foreground")}>{value || "—"}</span>
        : (
          <button type="button" onClick={() => setEditing(true)} aria-label={`${label}: ${value || "empty"}. Edit`}
            className={cn("-mx-1 flex h-6 items-center rounded px-1 text-start outline-none pointer-coarse:min-h-11 pointer-coarse:w-full hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring", !value && "text-muted-foreground")}>
            {value && link ? <a href={link} onClick={(e) => e.stopPropagation()} className={cn(text, "text-brand hover:underline")}>{value}</a> : <span className={text}>{value || placeholder}</span>}
          </button>
        )}
    </div>
  )
}

/** Several values of one kind (emails, phones): each editable, removable, plus an add row. */
export function EditableList({ label, values, onSave, placeholder, mono, readOnly, validate, hrefOf }: {
  label: string; values: string[]; onSave: (next: string[]) => Promise<void>; placeholder: string; mono?: boolean; readOnly?: boolean; validate?: (v: string) => string | null; hrefOf?: (v: string) => string
}) {
  const [adding, setAdding] = useState(false)
  const [v, setV] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const add = async () => {
    const next = v.trim()
    if (!next) { setAdding(false); return }
    const bad = validate?.(next)
    if (bad) { setErr(bad); return }
    try { await onSave([...values, next]); setV(""); setAdding(false); setErr(null) } catch (e) { setErr(message(e)) }
  }
  return (
    <div className="flex flex-col">
      {values.map((x, i) => (
        <div key={`${x}-${i}`} className="group/val flex items-end gap-1">
          <div className="min-w-0 flex-1">
            <EditableText label={i === 0 ? label : `${label} ${i + 1}`} value={x} mono={mono} readOnly={readOnly} validate={validate} link={hrefOf?.(x)}
              onSave={(nv) => onSave(nv ? values.map((y, j) => (j === i ? nv : y)) : values.filter((_, j) => j !== i))} />
          </div>
          {!readOnly && <IconBtn label={`Remove ${x}`} className="mb-0.5 opacity-0 group-hover/val:opacity-100 focus-visible:opacity-100" onClick={() => void onSave(values.filter((_, j) => j !== i))}><X /></IconBtn>}
        </div>
      ))}
      {!values.length && <div className="flex min-h-8 flex-col justify-center py-1"><span className="text-[11px] leading-4 text-muted-foreground">{label}</span><span className="text-[13px] text-muted-foreground">—</span></div>}
      {!readOnly && (adding ? (
        <div className="flex flex-col py-1">
          <input autoFocus value={v} aria-label={`New ${label.toLowerCase()}`} placeholder={placeholder} onChange={(e) => { setV(e.target.value); setErr(null) }} onBlur={() => void add()}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add() } else if (e.key === "Escape") { e.stopPropagation(); setV(""); setErr(null); setAdding(false) } }}
            className={cn("h-7 w-full rounded-md border border-brand bg-card px-2 outline-none ring-2 ring-ring/30 pointer-coarse:h-11 pointer-coarse:text-base", mono ? "font-mono text-xs" : "text-[13px]")} />
          {err && <span role="alert" className="mt-0.5 text-xs text-destructive">{err}</span>}
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="-mx-1 flex h-6 w-fit items-center gap-1 rounded px-1 text-xs pointer-coarse:h-11 pointer-coarse:text-[13px] text-muted-foreground outline-none hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <Plus className="size-3" aria-hidden="true" />Add {label.toLowerCase()}
        </button>
      ))}
    </div>
  )
}

/** Save an attachment through a temporary authenticated link. */
export async function downloadAttachment(client: import("@/jmap").JmapClient, a: import("@/jmap").Attachment): Promise<void> {
  const url = await client.blobUrl(a)
  const el = document.createElement("a")
  el.href = url; el.download = a.name || "file"; el.rel = "noopener"
  document.body.appendChild(el); el.click(); el.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
