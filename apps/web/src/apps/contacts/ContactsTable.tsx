// The contacts table (spec §2): 36px rows, frozen name column, resizable columns, company chips,
// last contacted from mail, optional grouping by company, inline edit (double-click), keyboard cursor.
import { useVirtualizer } from "@tanstack/react-virtual"
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Users } from "lucide-react"
import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"

import { cn } from "@/lib/utils"
import { Checkbox } from "@/components/ui/checkbox"
import { LabelChip, PersonAvatar } from "@/frame/bits"
import { relTime, statFor, type Contact, type SortKey, type SortSpec, type Stat } from "./model"
import { Bar } from "./ui"

export type ColId = "company" | "email" | "phone" | "title" | "groups" | "last" | "count"
export interface ColDef { id: ColId; label: string; sort?: SortKey; w: number; min: number; right?: boolean; edit?: "company" | "email" | "phone" | "title" }
export const COLS: ColDef[] = [
  { id: "company", label: "Company", sort: "company", w: 150, min: 100, edit: "company" },
  { id: "email", label: "Email", sort: "email", w: 220, min: 120, edit: "email" },
  { id: "last", label: "Last contacted", sort: "last", w: 120, min: 100 },
  { id: "phone", label: "Phone", w: 140, min: 90, edit: "phone" },
  { id: "title", label: "Job title", sort: "title", w: 160, min: 90, edit: "title" },
  { id: "groups", label: "Groups", w: 160, min: 90 },
  { id: "count", label: "Emails", sort: "count", w: 80, min: 60, right: true },
]
export const DEFAULT_COLS: ColId[] = ["company", "email", "last", "phone", "title", "groups", "count"]
export const NAME_W = 230
const CHECK_W = 40

export type Row = { t: "group"; key: string; label: string; count: number; collapsed: boolean } | { t: "contact"; c: Contact }

interface Props {
  rows: Row[]
  loading: boolean
  stats: Map<string, Stat>
  statsReady: boolean
  cols: ColId[]
  widths: Record<string, number>
  sort: SortSpec
  selected: Set<string>
  cursor: string | null
  onSort: (k: SortKey) => void
  onResize: (id: ColId, w: number) => void
  onSelect: (c: Contact, shift: boolean) => void
  onSelectAll: (on: boolean) => void
  onCursor: (id: string) => void
  onOpen: (c: Contact) => void
  onCompany: (name: string) => void
  onToggleGroup: (key: string) => void
  onEdit: (c: Contact, col: "company" | "email" | "phone" | "title", value: string) => Promise<void>
  onQuick: (c: Contact) => void
  empty: React.ReactNode
}

const Cell = ({ w, right, children, className }: { w: number; right?: boolean; children: React.ReactNode; className?: string }) =>
  <div style={{ width: w }} className={cn("flex h-full shrink-0 items-center overflow-hidden px-3 text-[13px]", right && "justify-end", className)}>{children}</div>

function EditCell({ value, mono, onDone }: { value: string; mono?: boolean; onDone: (v: string | null) => void }) {
  const [v, setV] = useState(value)
  const done = useRef(false)
  const finish = (x: string | null) => { if (done.current) return; done.current = true; onDone(x) }
  return (
    <input autoFocus value={v} aria-label="Edit value" onChange={(e) => setV(e.target.value)} onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(v.trim())} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") finish(v.trim()); else if (e.key === "Escape") finish(null) }}
      className={cn("-mx-1 h-7 w-full rounded-md border border-brand bg-card px-1.5 outline-none ring-2 ring-ring/30", mono ? "font-mono text-xs" : "text-[13px]")} />
  )
}

const ContactRow = memo(function ContactRow(p: {
  c: Contact; stat: Stat; statsReady: boolean; cols: ColDef[]; widths: Record<string, number>; checked: boolean; cursor: boolean; selecting: boolean
  onSelect: Props["onSelect"]; onCursor: Props["onCursor"]; onOpen: Props["onOpen"]; onCompany: Props["onCompany"]; onEdit: Props["onEdit"]; onQuick: Props["onQuick"]
}) {
  const { c } = p
  const [editing, setEditing] = useState<string | null>(null)
  const w = (d: ColDef) => p.widths[d.id] ?? d.w
  const bg = p.checked ? "bg-brand-tint-2" : p.cursor ? "bg-panel" : "bg-background"
  const editable = c.source === "book"
  const finish = async (d: ColDef, v: string | null, current: string) => {
    setEditing(null)
    if (v === null || v === current || !d.edit) return
    await p.onEdit(c, d.edit, v)
  }
  const startEdit = (d: ColDef) => { if (editable && d.edit) setEditing(d.id) }
  return (
    <div role="row" data-contact-row data-contact-id={c.id} aria-selected={p.checked} onMouseDown={() => p.onCursor(c.id)}
      className={cn("group/row relative flex h-9 w-max min-w-full items-stretch border-b border-border/70 hover:bg-panel", bg)}>
      {p.cursor && <span className="pointer-events-none absolute inset-y-0 start-0 z-20 w-[3px] bg-brand" aria-hidden="true" />}
      <div role="gridcell" className={cn("sticky start-0 z-10 flex h-full shrink-0 items-center border-e border-transparent group-hover/row:bg-panel", bg)} style={{ width: CHECK_W + NAME_W }}>
        <span className="flex w-10 shrink-0 items-center justify-center">
          <Checkbox checked={p.checked} onClick={(e) => { e.stopPropagation(); p.onSelect(c, e.shiftKey) }} aria-label={`Select ${c.name}`}
            className={cn("size-4 rounded-[4px] border-line-strong bg-card", p.checked || p.selecting ? "" : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100")} />
        </span>
        <button type="button" onClick={() => p.onOpen(c)} onKeyDown={(e) => { if (e.key === " ") { e.preventDefault(); p.onQuick(c) } }} aria-label={`Open ${c.name}`}
          className="flex h-full min-w-0 flex-1 items-center gap-2 pe-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <PersonAvatar name={c.name} email={c.emails[0]} size={20} />
          <span className="min-w-0 truncate text-[13px] font-medium">{c.name}</span>
          {c.source === "directory" && <span className="shrink-0 rounded-[4px] bg-panel-2 px-1 text-[10px] leading-4 font-medium text-ink-2">Colleague</span>}
        </button>
      </div>
      {p.cols.map((d) => {
        const common = { key: d.id, w: w(d), right: d.right }
        const dbl = { onDoubleClick: () => startEdit(d) }
        if (editing === d.id) {
          const cur = d.id === "company" ? c.company : d.id === "email" ? c.emails[0] ?? "" : d.id === "phone" ? c.phones[0] ?? "" : c.title
          return <Cell {...common}><EditCell value={cur} mono={d.id === "email" || d.id === "phone"} onDone={(v) => void finish(d, v, cur)} /></Cell>
        }
        if (d.id === "company") return (
          <Cell {...common}><span {...dbl} className="flex min-w-0 flex-1">{c.company ? <button type="button" onClick={() => p.onCompany(c.company)} aria-label={`Open company ${c.company}`} className="min-w-0 truncate rounded text-brand outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">{c.company}</button> : <span className="text-muted-foreground/60">—</span>}</span></Cell>
        )
        if (d.id === "email") return <Cell {...common}><span {...dbl} className="min-w-0 flex-1 truncate font-mono text-xs">{c.emails[0] ?? <span className="text-muted-foreground/60">—</span>}{c.emails.length > 1 && <span className="ms-1.5 text-muted-foreground">+{c.emails.length - 1}</span>}</span></Cell>
        if (d.id === "phone") return <Cell {...common}><span {...dbl} className="min-w-0 flex-1 truncate font-mono text-xs">{c.phones[0] ?? <span className="text-muted-foreground/60">—</span>}</span></Cell>
        if (d.id === "title") return <Cell {...common}><span {...dbl} className="min-w-0 flex-1 truncate text-ink-2">{c.title || <span className="text-muted-foreground/60">—</span>}</span></Cell>
        if (d.id === "groups") return (
          <Cell {...common} className="gap-1">
            {c.groups.slice(0, 2).map((g) => <LabelChip key={g} name={g} className="max-w-[84px]" />)}
            {c.groups.length > 2 && <span className="font-mono text-[11px] text-muted-foreground">+{c.groups.length - 2}</span>}
          </Cell>
        )
        if (d.id === "last") return <Cell {...common}><span className="font-mono text-xs text-ink-2" title={p.stat.last ? new Date(p.stat.last).toLocaleString() : undefined}>{p.stat.last ? relTime(p.stat.last) : p.statsReady ? <span className="text-muted-foreground/60">—</span> : <Bar className="h-2.5 w-12" />}</span></Cell>
        return <Cell {...common}><span className="font-mono text-xs text-ink-2">{p.stat.count || (p.statsReady ? <span className="text-muted-foreground/60">—</span> : "")}</span></Cell>
      })}
    </div>
  )
})

export function ContactsTable(p: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const cols = p.cols.map((id) => COLS.find((c) => c.id === id)!).filter(Boolean)
  const w = (d: ColDef) => p.widths[d.id] ?? d.w
  const total = CHECK_W + NAME_W + cols.reduce((s, d) => s + w(d), 0)
  const virt = useVirtualizer({ count: p.rows.length, getScrollElement: () => scroller.current, estimateSize: (i) => (p.rows[i]?.t === "group" ? 32 : 36), overscan: 12 })
  const contacts = p.rows.filter((r): r is Extract<Row, { t: "contact" }> => r.t === "contact")
  const allOn = contacts.length > 0 && contacts.every((r) => p.selected.has(r.c.id))
  const someOn = contacts.some((r) => p.selected.has(r.c.id))

  // Keep the keyboard cursor in view.
  useEffect(() => { const i = p.rows.findIndex((r) => r.t === "contact" && r.c.id === p.cursor); if (i >= 0) virt.scrollToIndex(i, { align: "auto" }) }, [p.cursor]) // eslint-disable-line react-hooks/exhaustive-deps

  const drag = (d: ColDef, e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault()
    const startX = e.clientX, start = w(d)
    const move = (ev: globalThis.PointerEvent) => p.onResize(d.id, Math.max(d.min, start + ev.clientX - startX))
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up) }
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up)
  }
  const resizeKey = (d: ColDef, e: KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); p.onResize(d.id, Math.max(d.min, w(d) - 16)) }
    if (e.key === "ArrowRight") { e.preventDefault(); p.onResize(d.id, w(d) + 16) }
  }

  return (
    <div ref={scroller} role="grid" aria-label="Contacts" aria-rowcount={p.rows.length} className="min-h-0 flex-1 overflow-auto">
      <div role="row" style={{ minWidth: total }} className="sticky top-0 z-30 flex h-8 w-max min-w-full items-stretch border-b bg-background">
        <div role="columnheader" className="sticky start-0 z-10 flex h-full shrink-0 items-center bg-background" style={{ width: CHECK_W + NAME_W }}>
          <span className="flex w-10 shrink-0 items-center justify-center">
            <Checkbox checked={allOn ? true : someOn ? "indeterminate" : false} onCheckedChange={(v) => p.onSelectAll(v === true)} aria-label="Select all contacts" className="size-4 rounded-[4px] border-line-strong bg-card" />
          </span>
          <HeadBtn label="Name" sorted={p.sort.key === "name" ? p.sort.dir : null} onClick={() => p.onSort("name")} />
        </div>
        {cols.map((d) => (
          <div key={d.id} role="columnheader" aria-sort={d.sort && p.sort.key === d.sort ? (p.sort.dir === "asc" ? "ascending" : "descending") : undefined} style={{ width: w(d) }} className={cn("relative flex h-full shrink-0 items-center", d.right && "justify-end")}>
            {d.sort ? <HeadBtn label={d.label} sorted={p.sort.key === d.sort ? p.sort.dir : null} right={d.right} onClick={() => p.onSort(d.sort!)} /> : <span className="px-3 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{d.label}</span>}
            <span role="separator" aria-orientation="vertical" aria-label={`Resize ${d.label} column`} aria-valuenow={w(d)} aria-valuemin={d.min} aria-valuemax={600} tabIndex={0} onPointerDown={(e) => drag(d, e)} onKeyDown={(e) => resizeKey(d, e)}
              className="absolute inset-y-1.5 end-0 z-10 w-2 cursor-col-resize rounded-sm outline-none after:absolute after:inset-y-0 after:end-0 after:w-px after:bg-border hover:after:bg-brand focus-visible:ring-2 focus-visible:ring-ring" />
          </div>
        ))}
      </div>
      {p.loading ? (
        <div aria-hidden="true">{Array.from({ length: 12 }, (_, i) => (
          <div key={i} className="flex h-9 items-center gap-3 border-b border-border/70 ps-[52px]"><Bar className="size-5 rounded-full" /><Bar className="h-2.5 w-[130px]" /><Bar className="ms-24 h-2.5 w-[100px]" /><Bar className="ms-10 h-2.5 w-[150px]" /><Bar className="ms-10 h-2.5 w-[90px]" /></div>
        ))}</div>
      ) : !p.rows.length ? p.empty : (
        <div style={{ height: virt.getTotalSize(), minWidth: total, position: "relative" }}>
          {virt.getVirtualItems().map((v) => {
            const r = p.rows[v.index]!
            return (
              <div key={v.key} style={{ position: "absolute", top: 0, insetInlineStart: 0, transform: `translateY(${v.start}px)`, height: v.size, minWidth: "100%" }}>
                {r.t === "group" ? (
                  <button type="button" aria-expanded={!r.collapsed} onClick={() => p.onToggleGroup(r.key)}
                    className="sticky start-0 flex h-8 w-full items-center gap-2 border-b bg-panel px-3 text-start text-[13px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" style={{ maxWidth: "100vw" }}>
                    {r.collapsed ? <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" /> : <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />}
                    <Users className="size-3.5 stroke-[1.5] text-muted-foreground" aria-hidden="true" />{r.label}<span className="font-mono text-xs font-normal text-muted-foreground">{r.count}</span>
                  </button>
                ) : (
                  <ContactRow c={r.c} stat={statFor(r.c, p.stats)} statsReady={p.statsReady} cols={cols} widths={p.widths} checked={p.selected.has(r.c.id)} cursor={p.cursor === r.c.id} selecting={p.selected.size > 0}
                    onSelect={p.onSelect} onCursor={p.onCursor} onOpen={p.onOpen} onCompany={p.onCompany} onEdit={p.onEdit} onQuick={p.onQuick} />
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function HeadBtn({ label, sorted, onClick, right }: { label: string; sorted: "asc" | "desc" | null; onClick: () => void; right?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={`Sort by ${label}`}
      className={cn("flex h-full items-center gap-1 px-3 text-[11px] font-semibold tracking-[0.06em] uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", sorted ? "text-foreground" : "text-muted-foreground", right && "ms-auto")}>
      {label}{sorted === "asc" ? <ArrowUp className="size-3" aria-hidden="true" /> : sorted === "desc" ? <ArrowDown className="size-3" aria-hidden="true" /> : null}
    </button>
  )
}
