// Sort, filter builder and column chooser for the list toolbar (spec §2).
import { ArrowDownUp, Columns3, Filter as FilterIcon, Plus, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { COLS, type ColId } from "./ContactsTable"
import { FIELD_LABEL, OP_LABEL, OPS_FOR, needsValue, type Filter, type FilterField, type SortKey, type SortSpec } from "./model"

const FIELDS = Object.keys(FIELD_LABEL) as FilterField[]
const ghost = "h-7 gap-1.5 border-dashed px-2.5 text-[13px] font-normal text-ink-2"

export const filterText = (f: Filter) => `${FIELD_LABEL[f.field]} ${OP_LABEL[f.op]}${needsValue(f.op) ? ` ${f.field === "lastContacted" ? f.value : `“${f.value}”`}` : ""}`

export function FilterButton({ filters, groups, onChange }: { filters: Filter[]; groups: string[]; onChange: (f: Filter[]) => void }) {
  const set = (i: number, patch: Partial<Filter>) => onChange(filters.map((f, j) => {
    if (j !== i) return f
    const next = { ...f, ...patch }
    if (patch.field && patch.field !== f.field) { next.op = OPS_FOR[next.field][0]!; next.value = next.field === "source" ? "contact" : "" }
    return next
  }))
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn(ghost, filters.length > 0 && "border-solid border-brand bg-brand-tint text-brand")} aria-label={filters.length ? `Filter, ${filters.length} active` : "Filter"}>
          <FilterIcon className="size-3.5" />Filter{filters.length > 0 && <span className="font-mono text-xs">{filters.length}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[560px] max-w-[calc(100vw-24px)] gap-2 rounded-lg p-3" aria-label="Filters">
        {filters.length === 0 && <p className="px-1 py-1 text-[13px] text-muted-foreground">No filters yet. Contacts must match every filter you add.</p>}
        {filters.map((f, i) => (
          <div key={i} className="flex items-center gap-2" data-filter-row>
            <span className="w-11 shrink-0 text-xs text-muted-foreground">{i === 0 ? "Where" : "And"}</span>
            <Select value={f.field} onValueChange={(v) => set(i, { field: v as FilterField })}>
              <SelectTrigger size="sm" aria-label="Filter field" className="h-7 w-[130px] text-[13px]"><SelectValue /></SelectTrigger>
              <SelectContent>{FIELDS.map((x) => <SelectItem key={x} value={x}>{FIELD_LABEL[x]}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={f.op} onValueChange={(v) => set(i, { op: v as Filter["op"] })}>
              <SelectTrigger size="sm" aria-label="Filter condition" className="h-7 w-[150px] text-[13px]"><SelectValue /></SelectTrigger>
              <SelectContent>{OPS_FOR[f.field].map((o) => <SelectItem key={o} value={o}>{OP_LABEL[o]}</SelectItem>)}</SelectContent>
            </Select>
            {needsValue(f.op) && (f.field === "source" ? (
              <Select value={f.value || "contact"} onValueChange={(v) => set(i, { value: v })}>
                <SelectTrigger size="sm" aria-label="Filter value" className="h-7 flex-1 text-[13px]"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="contact">Contact</SelectItem><SelectItem value="colleague">Colleague</SelectItem></SelectContent>
              </Select>
            ) : f.field === "group" ? (
              <Select value={f.value} onValueChange={(v) => set(i, { value: v })}>
                <SelectTrigger size="sm" aria-label="Filter value" className="h-7 flex-1 text-[13px]"><SelectValue placeholder="Choose a group" /></SelectTrigger>
                <SelectContent>{groups.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
              </Select>
            ) : (
              <input value={f.value} onChange={(e) => set(i, { value: e.target.value })} aria-label="Filter value" inputMode={f.field === "lastContacted" ? "numeric" : undefined} placeholder={f.field === "lastContacted" ? "Days" : "Value"}
                className="h-7 min-w-0 flex-1 rounded-md border bg-card px-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30" />
            ))}
            {!needsValue(f.op) && <span className="flex-1" />}
            <button type="button" aria-label="Remove filter" onClick={() => onChange(filters.filter((_, j) => j !== i))} className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" /></button>
          </div>
        ))}
        <div className="flex items-center justify-between pt-1">
          <Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-[13px]" onClick={() => onChange([...filters, { field: "company", op: "contains", value: "" }])}><Plus className="size-3.5" />Add filter</Button>
          {filters.length > 0 && <Button variant="ghost" size="sm" className="h-7 px-2 text-[13px] text-muted-foreground" onClick={() => onChange([])}>Remove all</Button>}
        </div>
      </PopoverContent>
    </Popover>
  )
}

const SORTS: { key: SortKey; label: string }[] = [{ key: "name", label: "Name" }, { key: "company", label: "Company" }, { key: "email", label: "Email" }, { key: "title", label: "Job title" }, { key: "last", label: "Last contacted" }, { key: "count", label: "Emails" }]

export function SortButton({ sort, onChange }: { sort: SortSpec; onChange: (s: SortSpec) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={ghost} aria-label={`Sort: ${SORTS.find((s) => s.key === sort.key)?.label}, ${sort.dir === "asc" ? "ascending" : "descending"}`}>
          <ArrowDownUp className="size-3.5" />Sort<span className="text-muted-foreground">{SORTS.find((s) => s.key === sort.key)?.label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48 rounded-lg">
        <DropdownMenuLabel className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Sort by</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={sort.key} onValueChange={(v) => onChange({ ...sort, key: v as SortKey })}>
          {SORTS.map((s) => <DropdownMenuRadioItem key={s.key} value={s.key} className="h-8 text-[13px]">{s.label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={sort.dir} onValueChange={(v) => onChange({ ...sort, dir: v as "asc" | "desc" })}>
          <DropdownMenuRadioItem value="asc" className="h-8 text-[13px]">Ascending</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="desc" className="h-8 text-[13px]">Descending</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ColumnsButton({ cols, onChange, onReset }: { cols: ColId[]; onChange: (c: ColId[]) => void; onReset: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-7 gap-1.5 px-2.5 text-[13px] font-normal text-ink-2" aria-label="Columns"><Columns3 className="size-3.5" />Columns</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 rounded-lg">
        {COLS.map((c) => (
          <DropdownMenuCheckboxItem key={c.id} checked={cols.includes(c.id)} onSelect={(e) => e.preventDefault()} className="h-8 text-[13px]"
            onCheckedChange={(on) => onChange(on ? COLS.map((x) => x.id).filter((id) => id === c.id || cols.includes(id)) : cols.filter((id) => id !== c.id))}>{c.label}</DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <button type="button" onClick={onReset} className="h-8 w-full rounded-md px-1.5 text-start text-[13px] text-muted-foreground hover:bg-accent hover:text-accent-foreground">Reset columns</button>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
