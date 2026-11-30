// Split inbox settings (spec §7.2): Active / Inactive splits, add a split from a rule, preset library.
import { GripVertical, Plus, Trash2 } from "lucide-react"
import { useState } from "react"

import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { Eyebrow } from "@/frame/bits"
import type { Mailbox } from "@/jmap"
import { BUILTIN_SPLITS, type SplitDef, type SplitPrefs, type SplitRule } from "@/mail/model"

const RULES: { kind: SplitRule["kind"]; label: string; hint: string }[] = [
  { kind: "domain", label: "From domains", hint: "acme.com, northwind.io" },
  { kind: "to", label: "Sent to address", hint: "sales@yourcompany.com" },
  { kind: "label", label: "Has label", hint: "Label name" },
  { kind: "query", label: "Matches search", hint: "invoice OR receipt" },
]

export function SplitSettings({ open, onOpenChange, prefs, labels, onChange }: { open: boolean; onOpenChange: (o: boolean) => void; prefs: SplitPrefs; labels: Mailbox[]; onChange: (p: SplitPrefs) => void }) {
  const [tab, setTab] = useState<"active" | "inactive">("active")
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
  const [kind, setKind] = useState<SplitRule["kind"]>("domain")
  const [value, setValue] = useState("")
  const all: SplitDef[] = [...BUILTIN_SPLITS, ...prefs.custom]
  const shown = all.filter((s) => (tab === "active") !== prefs.inactive.includes(s.id))
  const toggle = (id: string, on: boolean) => onChange({ ...prefs, inactive: on ? prefs.inactive.filter((x) => x !== id) : [...prefs.inactive, id] })
  const add = () => {
    if (!name.trim() || !value.trim()) return
    const def: SplitDef = { id: `c-${Date.now().toString(36)}`, name: name.trim(), description: `${RULES.find((r) => r.kind === kind)!.label}: ${value.trim()}`, builtin: false, rule: { kind, value: value.trim() } }
    onChange({ ...prefs, custom: [...prefs.custom, def] })
    setAdding(false); setName(""); setValue(""); setTab("active")
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[560px] gap-0 rounded-lg p-0 sm:max-w-[560px]">
        <div className="border-b px-5 pt-4 pb-3">
          <DialogTitle className="text-[15px] font-semibold">Split inbox</DialogTitle>
          <DialogDescription className="mt-0.5 text-[13px] text-muted-foreground">Each conversation lands in the first split that matches. The rest go to Other.</DialogDescription>
          <label className="mt-3 flex items-center justify-between text-[13px] font-medium">
            Show splits above the Inbox
            <Switch checked={prefs.enabled} onCheckedChange={(v) => onChange({ ...prefs, enabled: v })} aria-label="Show splits above the Inbox" />
          </label>
        </div>
        <div className="flex h-10 items-stretch gap-1 border-b px-3" role="tablist" aria-label="Splits">
          {(["active", "inactive"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cn("relative px-2.5 text-[13px] capitalize", tab === t ? "font-semibold text-foreground" : "font-medium text-ink-2 hover:text-foreground")}>
              {t}
              {tab === t && <span className="absolute inset-x-2.5 -bottom-px h-0.5 bg-brand" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <ul className="max-h-72 overflow-y-auto py-1">
          {shown.length === 0 && <li className="px-5 py-6 text-center text-[13px] text-muted-foreground">No {tab} splits.</li>}
          {shown.map((s) => (
            <li key={s.id} className="flex items-center gap-3 border-b px-4 py-2.5 last:border-0">
              <GripVertical className="size-4 shrink-0 text-ink-4" aria-hidden="true" />
              <span className="grid min-w-0 flex-1">
                <span className="text-[13px] font-semibold">{s.name}</span>
                <span className="truncate text-xs text-muted-foreground">{s.description}</span>
              </span>
              {!s.builtin && (
                <button type="button" aria-label={`Delete ${s.name}`} onClick={() => onChange({ ...prefs, custom: prefs.custom.filter((c) => c.id !== s.id) })}
                  className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-panel-2 hover:text-foreground"><Trash2 className="size-4" aria-hidden="true" /></button>
              )}
              <Switch checked={!prefs.inactive.includes(s.id)} onCheckedChange={(v) => toggle(s.id, v)} aria-label={`${s.name} split`} />
            </li>
          ))}
        </ul>
        <div className="border-t px-5 py-3">
          {adding ? (
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); add() }}>
              <Eyebrow>New split</Eyebrow>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Customers" aria-label="Split name"
                className="py-0 h-8 rounded-md border border-line-strong bg-card px-2.5 text-[13px] outline-none focus:border-ring" />
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Rule">
                {RULES.map((r) => (
                  <button key={r.kind} type="button" role="radio" aria-checked={kind === r.kind} onClick={() => setKind(r.kind)}
                    className={cn("h-7 rounded-md border px-2.5 text-[13px]", kind === r.kind ? "border-brand bg-brand-tint text-brand" : "border-line-strong text-ink-2 hover:bg-panel")}>{r.label}</button>
                ))}
              </div>
              {kind === "label" ? (
                <select value={value} onChange={(e) => setValue(e.target.value)} aria-label="Label" className="h-8 rounded-md border border-line-strong bg-card px-2 text-[13px]">
                  <option value="">Choose a label…</option>
                  {labels.map((l) => <option key={l.id} value={l.name}>{l.name}</option>)}
                </select>
              ) : (
                <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={RULES.find((r) => r.kind === kind)!.hint} aria-label="Rule value"
                  className="py-0 h-8 rounded-md border border-line-strong bg-card px-2.5 font-mono text-xs outline-none focus:border-ring" />
              )}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setAdding(false)} className="h-8 rounded-md px-3 text-[13px] hover:bg-panel">Cancel</button>
                <button type="submit" disabled={!name.trim() || !value.trim()} className="h-8 rounded-md bg-brand px-3 text-[13px] font-semibold text-brand-foreground hover:bg-brand-hover disabled:opacity-40">Add split</button>
              </div>
            </form>
          ) : (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setAdding(true)} className="flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-3 text-[13px] font-medium hover:bg-panel"><Plus className="size-4" aria-hidden="true" />Add split</button>
              <span className="text-xs text-muted-foreground">Library:</span>
              {[{ n: "CRM", k: "domain" as const }, { n: "Receipts", k: "query" as const }].map((x) => (
                <button key={x.n} type="button" onClick={() => { setAdding(true); setName(x.n); setKind(x.k); setValue(x.k === "query" ? "receipt OR invoice" : "") }}
                  className="h-7 rounded-md bg-panel px-2 text-xs text-ink-2 hover:bg-panel-2">{x.n}</button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
