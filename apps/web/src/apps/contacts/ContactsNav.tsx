// Contacts sidebar (spec §1): New contact, the lists, groups, companies and saved views, and import/export.
import { Building2, ChevronDown, ChevronRight, Download, Filter, GitMerge, Plus, Repeat2, Upload, UserPlus, UserRound, Users, X, type LucideIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Hint, IconBtn, Key, LabelDot } from "@/frame/bits"
import { prefs } from "@/mail/model"
import { groupNameError } from "./api"

export type NavId = string // "all" | "frequent" | "colleagues" | "review" | `group:${name}` | `view:${id}`

export const navItem = "group/item flex h-[30px] w-full items-center gap-2 rounded-md px-2.5 text-start text-[13px] outline-none transition-colors duration-[120ms] ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"

function Item({ icon: Icon, dot, label, count, active, onClick, onRemove, removeLabel }: { icon?: LucideIcon; dot?: string; label: string; count?: number; active: boolean; onClick: () => void; onRemove?: () => void; removeLabel?: string }) {
  return (
    <div className="group/row relative">
      <button type="button" onClick={onClick} aria-current={active ? "page" : undefined}
        className={cn(navItem, onRemove && "pe-7", active ? "bg-brand-tint font-semibold text-brand" : "text-ink-2 hover:bg-panel-2")}>
        {Icon ? <Icon className={cn("size-4 shrink-0 stroke-[1.5]", active ? "text-brand" : "text-muted-foreground")} aria-hidden="true" />
          : <span className="flex size-4 shrink-0 items-center justify-center"><LabelDot name={dot ?? label} /></span>}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count !== undefined && <span className={cn("font-mono text-xs tabular-nums", active ? "text-brand" : "text-muted-foreground")}>{count}</span>}
      </button>
      {onRemove && (
        <button type="button" aria-label={removeLabel} onClick={onRemove}
          className="absolute inset-y-0 end-1 my-auto hidden size-5 items-center justify-center rounded text-muted-foreground group-hover/row:flex hover:bg-panel hover:text-foreground focus-visible:flex focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-3" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}

function Group({ id, title, children, onAdd, addLabel }: { id: string; title: string; children: ReactNode; onAdd?: () => void; addLabel?: string }) {
  const [open, setOpen] = useState(() => prefs.get(`contacts.nav.${id}`, true))
  return (
    <section className="mt-3">
      <div className="group/sec flex h-7 items-center pe-1.5">
        <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); prefs.set(`contacts.nav.${id}`, !open) }}
          className="flex h-7 flex-1 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {title}{open ? <ChevronDown className="size-3" aria-hidden="true" /> : <ChevronRight className="size-3" aria-hidden="true" />}
        </button>
        {onAdd && (
          <Hint label={addLabel ?? "Add"}>
            <button type="button" aria-label={addLabel ?? "Add"} onClick={onAdd}
              className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover/sec:opacity-100 hover:bg-panel-2 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring">
              <Plus className="size-3.5" aria-hidden="true" />
            </button>
          </Hint>
        )}
      </div>
      {open && <div className="flex flex-col gap-0.5">{children}</div>}
    </section>
  )
}

interface Props {
  nav: NavId
  counts: { all: number; frequent: number; colleagues: number; review: number }
  groups: { name: string; count: number }[]
  companies: { name: string; count: number }[]
  company: string | null
  views: { id: string; name: string; count: number }[]
  loading: boolean
  onPick: (n: NavId) => void
  onCompany: (name: string) => void
  onNew: () => void
  onNewGroup: (name: string) => string | null
  onDeleteGroup: (name: string) => void
  onDeleteView: (id: string) => void
  onImport: () => void
  onExport: (kind: "vcf" | "csv") => void
  onReview: () => void
}

export function ContactsNav(p: Props) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [allCompanies, setAllCompanies] = useState(false)
  const shownCompanies = allCompanies ? p.companies : p.companies.slice(0, 6)
  const is = (n: NavId) => p.nav === n && !p.company
  return (
    <div className="flex h-full w-[220px] shrink-0 flex-col border-e bg-panel" data-contacts-nav>
      <div className="p-3">
        <div className="flex h-9 overflow-hidden rounded-md bg-brand text-brand-foreground">
          <Hint label="New contact" keys="C">
            <button type="button" onClick={p.onNew} className="flex min-w-0 flex-1 items-center gap-2 ps-3 pe-2 text-[13px] font-semibold outline-none hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-panel">
              <UserPlus className="size-4 stroke-[1.75]" aria-hidden="true" /><span className="flex-1 text-start">New contact</span><Key tone="onBrand">C</Key>
            </button>
          </Hint>
        </div>
      </div>
      <nav aria-label="Contacts" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <div className="flex flex-col gap-0.5">
          <Item icon={UserRound} label="All contacts" count={p.loading ? undefined : p.counts.all} active={is("all")} onClick={() => p.onPick("all")} />
          <Item icon={Repeat2} label="Frequent" count={p.loading ? undefined : p.counts.frequent} active={is("frequent")} onClick={() => p.onPick("frequent")} />
          <Item icon={Users} label="Colleagues" count={p.loading ? undefined : p.counts.colleagues} active={is("colleagues")} onClick={() => p.onPick("colleagues")} />
          <Item icon={GitMerge} label="Needs review" count={p.loading ? undefined : p.counts.review} active={is("review")} onClick={p.onReview} />
        </div>
        <Group id="groups" title="Groups" onAdd={() => { setAdding(true); setErr(null) }} addLabel="New group">
          {p.groups.map((g) => <Item key={g.name} dot={g.name} label={g.name} count={g.count} active={is(`group:${g.name}`)} onClick={() => p.onPick(`group:${g.name}`)} onRemove={() => p.onDeleteGroup(g.name)} removeLabel={`Delete group ${g.name}`} />)}
          {!p.groups.length && !adding && <p className="px-2.5 py-1 text-xs text-muted-foreground">No groups yet.</p>}
          {adding && (
            <form className="flex flex-col gap-1 px-1 py-1" onSubmit={(e) => { e.preventDefault(); const bad = p.onNewGroup(name); if (bad) setErr(bad); else { setAdding(false); setName("") } }}
              onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setAdding(false); setName(""); setErr(null) } }}>
              <input autoFocus value={name} onChange={(e) => { setName(e.target.value); setErr(groupNameError(e.target.value) && e.target.value ? groupNameError(e.target.value) : null) }} placeholder="Group name" aria-label="Group name"
                className="h-7 rounded-md border border-line-strong bg-card px-2 text-[13px] outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30" />
              {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
              <button type="submit" className="sr-only">Create group</button>
            </form>
          )}
        </Group>
        <Group id="companies" title="Companies">
          {shownCompanies.map((c) => <Item key={c.name} icon={Building2} label={c.name} count={c.count} active={p.company === c.name} onClick={() => p.onCompany(c.name)} />)}
          {!p.companies.length && <p className="px-2.5 py-1 text-xs text-muted-foreground">Add a company to a contact to see it here.</p>}
          {p.companies.length > 6 && <button type="button" onClick={() => setAllCompanies(!allCompanies)} className={cn(navItem, "text-muted-foreground hover:bg-panel-2 hover:text-foreground")}>{allCompanies ? "Show fewer" : `Show all ${p.companies.length}`}</button>}
        </Group>
        {p.views.length > 0 && (
          <Group id="views" title="Views">
            {p.views.map((v) => <Item key={v.id} icon={Filter} label={v.name} count={v.count} active={is(`view:${v.id}`)} onClick={() => p.onPick(`view:${v.id}`)} onRemove={() => p.onDeleteView(v.id)} removeLabel={`Delete view ${v.name}`} />)}
          </Group>
        )}
      </nav>
      <div className="flex flex-col gap-0.5 border-t px-2 py-2">
        <button type="button" onClick={p.onImport} className={cn(navItem, "text-ink-2 hover:bg-panel-2")}><Upload className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />Import contacts</button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><button type="button" className={cn(navItem, "text-ink-2 hover:bg-panel-2")}><Download className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />Export contacts</button></DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-48 rounded-lg">
            <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onExport("vcf")}>vCard (.vcf)</DropdownMenuItem>
            <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onExport("csv")}>CSV (.csv)</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

export { IconBtn }
