// Mail nav (spec §6): Compose split button, personal folders with counts, LABELS with dots,
// VIEWS (saved searches) with counts, SHARED INBOXES (assigned to me · open), collapsible section
// headers and a pinned footer (shortcuts, rules, customize).
import {
  AlarmClock, Archive, Ban, BellRing, ChevronDown, ChevronRight, Clock3, FileText, Filter, Inbox, Keyboard, Paperclip,
  Palette, PenLine, Plus, Reply, Search, Send, SlidersHorizontal, Star, Trash2, UserRound, Users, type LucideIcon,
} from "lucide-react"
import { useState, type DragEvent, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { Hint, Key, LabelDot } from "@/frame/bits"
import type { Mailbox } from "@/jmap"
import { LABEL_PALETTE, labelColor, prefs, sameLoc, VIEW_LABEL, type Loc, type SavedView, type ViewId } from "@/mail/model"

export interface SharedNavItem { id: string; name: string; email: string; open?: number; mine?: number }

interface Props {
  boxes: Mailbox[]
  loc: Loc
  counts: Record<string, number>
  savedViews: SavedView[]
  canSchedule: boolean
  onCompose: (opts?: { window?: boolean; schedule?: boolean }) => void
  onPick: (l: Loc) => void
  onNewLabel: (name: string) => Promise<void>
  onNewView: (name: string, q: string) => void
  onHelp: () => void
  onDropTo: (mailboxId: string, ids: string[]) => void
  shared: SharedNavItem[]
  onRules: () => void
  onLabelColor: (name: string, color: string | null) => void
}

const navItem = "nav-item group/item flex h-[30px] pointer-coarse:h-11 w-full items-center gap-2 rounded-md px-2.5 text-start text-[13px] outline-none transition-colors duration-[120ms] ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"

function Item({ icon: Icon, dot, label, count, pair, unread, active, onClick, drop, className }: {
  icon?: LucideIcon; dot?: string; label: string; count?: number; pair?: { mine: number; open: number }; unread?: boolean; active: boolean; onClick: () => void; drop?: (ids: string[]) => void; className?: string
}) {
  const [over, setOver] = useState(false)
  const dnd = drop ? {
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes("application/x-fllare-ids")) { e.preventDefault(); setOver(true) } },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => { e.preventDefault(); setOver(false); const ids = e.dataTransfer.getData("application/x-fllare-ids"); if (ids) drop(ids.split(",")) },
  } : {}
  const strong = unread && !active
  return (
    <button type="button" onClick={onClick} aria-current={active ? "page" : undefined} {...dnd}
      aria-label={pair ? `${label}: ${pair.mine} assigned to you, ${pair.open} open` : undefined}
      className={cn(navItem, active ? "bg-brand-tint font-semibold text-brand" : "text-ink-2 hover:bg-panel-2", over && "bg-brand-tint", strong && "font-semibold text-foreground", className)}>
      {Icon ? <Icon className={cn("size-4 shrink-0 stroke-[1.5]", active ? "text-brand" : "text-muted-foreground")} aria-hidden="true" />
        : <span className="flex size-4 shrink-0 items-center justify-center"><LabelDot name={dot ?? label} /></span>}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count ? <span className={cn("font-mono text-xs tabular-nums", active ? "text-brand" : strong ? "font-semibold text-foreground" : "text-muted-foreground")}>{count > 9999 ? "9999+" : count}</span> : null}
      {pair && (
        <span className={cn("font-mono text-xs tabular-nums", active ? "text-brand" : "text-muted-foreground")} aria-hidden="true">
          <span className={cn(pair.mine > 0 && !active && "font-semibold text-foreground")}>{pair.mine}</span>
          <span className="px-0.5 opacity-60">·</span>{pair.open}
        </span>
      )}
    </button>
  )
}

function Section({ id, title, children, onAdd, addLabel }: { id: string; title: string; children: ReactNode; onAdd?: () => void; addLabel?: string }) {
  const [open, setOpen] = useState(() => prefs.get(`nav.${id}`, true))
  return (
    <section className="mt-3">
      <div className="group/sec flex h-7 pointer-coarse:h-11 items-center pe-1.5">
        <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); prefs.set(`nav.${id}`, !open) }}
          className="flex h-7 pointer-coarse:h-11 flex-1 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {title}
          {open ? <ChevronDown className="size-3" aria-hidden="true" /> : <ChevronRight className="size-3" aria-hidden="true" />}
        </button>
        {onAdd && (
          <Hint label={addLabel ?? "Add"}>
            <button type="button" aria-label={addLabel ?? "Add"} onClick={onAdd}
              className="inline-flex size-6 pointer-coarse:size-11 items-center justify-center rounded-md text-muted-foreground opacity-0 pointer-coarse:opacity-100 group-hover/sec:opacity-100 hover:bg-panel-2 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring">
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          </Hint>
        )}
      </div>
      {open && <div className="flex flex-col gap-0.5">{children}</div>}
    </section>
  )
}

function InlineAdd({ placeholder, onDone, second }: { placeholder: string; second?: string; onDone: (a: string, b: string) => void }) {
  const [a, setA] = useState("")
  const [b, setB] = useState("")
  return (
    <form className="flex flex-col gap-1 px-1 py-1" onSubmit={(e) => { e.preventDefault(); if (a.trim()) onDone(a.trim(), b.trim()) }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onDone("", "") } }}>
      <input autoFocus value={a} onChange={(e) => setA(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="py-0 h-7 rounded-md border border-line-strong bg-card px-2 text-[13px] outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30" />
      {second && <input value={b} onChange={(e) => setB(e.target.value)} placeholder={second} aria-label={second}
        className="py-0 h-7 rounded-md border border-line-strong bg-card px-2 font-mono text-xs outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30" />}
      <button type="submit" className="sr-only">Save</button>
    </form>
  )
}

const ROLE: { role: string; label: string; icon: LucideIcon }[] = [
  { role: "inbox", label: "Inbox", icon: Inbox },
]

export function MailNav(p: Props) {
  const [more, setMore] = useState(false)
  const [adding, setAdding] = useState<"label" | "view" | null>(null)
  const [show, setShow] = useState(() => prefs.get("nav.show", { labels: true, views: true }))
  const by = (r: string) => p.boxes.find((b) => b.role === r)
  const labels = p.boxes.filter((b) => !b.role).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  const isBox = (id?: string) => Boolean(id) && p.loc.kind === "box" && p.loc.id === id
  const isView = (id: ViewId) => sameLoc(p.loc, { kind: "view", id })
  const box = (role: string, label: string, icon: LucideIcon, count: "unread" | "total" | "none" = "none") => {
    const b = by(role)
    if (!b) return null
    const n = count === "unread" ? b.unreadEmails : count === "total" ? b.totalEmails : 0
    return <Item key={role} icon={icon} label={label} count={n} unread={count === "unread" && b.unreadEmails > 0} active={isBox(b.id)} onClick={() => p.onPick({ kind: "box", id: b.id })} drop={(ids) => p.onDropTo(b.id, ids)} />
  }
  const view = (id: ViewId, icon: LucideIcon) => (
    <Item key={id} icon={icon} label={VIEW_LABEL[id]} count={p.counts[id]} active={isView(id)} onClick={() => p.onPick({ kind: "view", id })} />
  )

  return (
    <div className="flex h-full w-full flex-col bg-panel">
      <div className="p-3">
        <div className="flex h-9 pointer-coarse:h-11 overflow-hidden rounded-md bg-brand text-brand-foreground">
          <Hint label="New email" keys="C">
            <button type="button" onClick={() => p.onCompose()} className="nav-compose flex min-w-0 flex-1 items-center gap-2 ps-3 pe-2 text-[13px] font-semibold outline-none hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-panel">
              <PenLine className="size-4 stroke-[1.75]" aria-hidden="true" />
              <span className="flex-1 text-start">Compose</span>
              <Key tone="onBrand" className="pointer-coarse:hidden">C</Key>
            </button>
          </Hint>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="More ways to compose" className="flex w-8 pointer-coarse:w-11 items-center justify-center border-s border-white/25 outline-none hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-ring">
                <ChevronDown className="size-4" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 rounded-lg">
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onCompose()}><PenLine /> New email<Key className="ms-auto">C</Key></DropdownMenuItem>
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onCompose({ window: true })}><PenLine /> New email in a window<span className="ms-auto flex gap-0.5"><Key>⇧</Key><Key>C</Key></span></DropdownMenuItem>
              {p.canSchedule && <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onCompose({ schedule: true })}><Clock3 /> Schedule message</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <nav aria-label="Folders" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <div className="flex flex-col gap-0.5">
          {ROLE.map((r) => box(r.role, r.label, r.icon, "unread"))}
          {view("starred", Star)}
          {view("snoozed", AlarmClock)}
          {view("reminders", BellRing)}
          {box("drafts", "Drafts", FileText, "total")}
          {p.canSchedule && view("scheduled", Clock3)}
          {box("sent", "Sent", Send)}
          {box("archive", "Archive", Archive)}
          <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className={cn(navItem, "text-muted-foreground hover:bg-panel-2 hover:text-foreground")}>
            {more ? <ChevronDown className="size-4 stroke-[1.5]" aria-hidden="true" /> : <ChevronRight className="size-4 stroke-[1.5]" aria-hidden="true" />}
            {more ? "Less" : "More"}
          </button>
          {more && (
            <>
              {box("junk", "Spam", Ban, "unread")}
              {box("trash", "Trash", Trash2)}
            </>
          )}
        </div>

        {show.labels && (
          <Section id="labels" title="Labels" onAdd={() => setAdding("label")} addLabel="New label">
            {labels.map((l) => (
              <div key={l.id} className="group/lbl relative">
                <Item dot={l.name} label={l.name} count={l.unreadEmails || undefined} unread={l.unreadEmails > 0} active={isBox(l.id)} className="pe-8"
                  onClick={() => p.onPick({ kind: "box", id: l.id })} drop={(ids) => p.onDropTo(l.id, ids)} />
                <LabelColor name={l.name} onPick={(c) => p.onLabelColor(l.name, c)} />
              </div>
            ))}
            {!labels.length && adding !== "label" && <p className="px-2.5 py-1 text-xs text-muted-foreground">No labels yet.</p>}
            {adding === "label" && <InlineAdd placeholder="Label name" onDone={(a) => { setAdding(null); if (a) void p.onNewLabel(a) }} />}
          </Section>
        )}

        {show.views && (
          <Section id="views" title="Views" onAdd={() => setAdding("view")} addLabel="New view">
            {view("needs-reply", Reply)}
            {view("vip", UserRound)}
            {view("attach-week", Paperclip)}
            {p.savedViews.map((v) => (
              <Item key={v.id} icon={Search} label={v.name} count={p.counts[`saved:${v.id}`]} active={p.loc.kind === "saved" && p.loc.id === v.id}
                onClick={() => p.onPick({ kind: "saved", id: v.id, name: v.name, q: v.q })} />
            ))}
            {adding === "view" && <InlineAdd placeholder="View name" second="Search, e.g. from:tom has:attachment" onDone={(a, b) => { setAdding(null); if (a) p.onNewView(a, b || a) }} />}
          </Section>
        )}
        {p.shared.length > 0 && (
          <Section id="shared" title="Shared inboxes">
            {p.shared.map((g) => (
              <Item key={g.id} icon={Users} label={g.name} pair={{ mine: g.mine ?? 0, open: g.open ?? 0 }}
                active={p.loc.kind === "shared" && p.loc.id === g.id} onClick={() => p.onPick({ kind: "shared", id: g.id, name: g.name })} />
            ))}
          </Section>
        )}
      </nav>

      <div className="flex flex-col gap-0.5 border-t px-2 py-2">
        <button type="button" onClick={p.onHelp} className={cn(navItem, "text-ink-2 hover:bg-panel-2")}>
          <Keyboard className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" /><span className="flex-1">Keyboard shortcuts</span><Key>?</Key>
        </button>
        <button type="button" data-nav-rules onClick={p.onRules} className={cn(navItem, "text-ink-2 hover:bg-panel-2")}>
          <Filter className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" /><span className="flex-1">Rules</span>
        </button>
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={cn(navItem, "text-ink-2 hover:bg-panel-2")}>
              <SlidersHorizontal className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />Customize sidebar
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="start" className="w-56 gap-1 rounded-lg p-2">
            {(["labels", "views"] as const).map((k) => (
              <label key={k} className="flex h-8 items-center justify-between rounded-md px-1.5 text-[13px]">
                Show {k === "labels" ? "Labels" : "Views"}
                <Switch checked={show[k]} onCheckedChange={(v) => { const n = { ...show, [k]: v }; setShow(n); prefs.set("nav.show", n) }} aria-label={`Show ${k}`} />
              </label>
            ))}
          </PopoverContent>
        </Popover>
      </div>
    </div>
  )
}

/** Colour swatches for a label (stored per user in the `mail.labelcolors` preference). */
function LabelColor({ name, onPick }: { name: string; onPick: (c: string | null) => void }) {
  const current = labelColor(name)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label={`Colour for ${name}`}
          className="absolute inset-y-0 end-1 my-auto inline-flex size-6 pointer-coarse:size-11 items-center justify-center rounded-md text-muted-foreground opacity-0 pointer-coarse:opacity-100 outline-none group-hover/lbl:opacity-100 hover:bg-panel-2 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:opacity-100">
          <Palette className="size-3.5" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="right" align="start" className="w-auto gap-2 rounded-lg p-2">
        <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={`Colour for ${name}`}>
          {LABEL_PALETTE.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={c === current} aria-label={c} onClick={() => onPick(c)}
              className={cn("size-6 rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring", c === current && "ring-2 ring-foreground ring-offset-1 ring-offset-popover")}
              style={{ background: c }} />
          ))}
        </div>
        <button type="button" onClick={() => onPick(null)} className="h-7 rounded-md px-2 text-start text-xs text-muted-foreground hover:bg-panel-2 hover:text-foreground">Reset to default</button>
      </PopoverContent>
    </Popover>
  )
}
