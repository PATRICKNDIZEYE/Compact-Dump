// Mail rules (Settings-style dialog): filters, muted conversations and blocked senders. Saving
// compiles the list to Sieve and installs it on the server (see rules.ts), so rules run at
// delivery even when Compact is closed.
import { Pencil, Plus, Trash2, X } from "lucide-react"
import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Switch } from "@/components/ui/switch"
import { Eyebrow } from "@/frame/bits"
import type { Mailbox } from "@/jmap"
import { folderLabel } from "@/util"
import {
  FIELD_LABEL, newRuleId, normalizeActions, OP_LABEL, ruleProblem, type Action, type Condition, type Field, type Op, type Rule, type RuleKind,
} from "@/mail/rules"

type Final = "keep" | "archive" | "move" | "delete" | "junk"

const input = "py-0 h-8 rounded-md border border-line-strong bg-card px-2.5 text-[13px] outline-none focus:border-ring"
const select = "h-8 rounded-md border border-line-strong bg-card px-2 text-[13px]"

export function summarize(r: Rule, boxes: Mailbox[]): string {
  const cond = r.conditions.map((c) => (c.field === "has-attachment" ? (c.op === "not-contains" ? "no attachment" : "has attachment") : `${FIELD_LABEL[c.field].toLowerCase()} ${OP_LABEL[c.op]} “${c.value}”`)).join(r.match === "any" ? " or " : " and ")
  const name = (id: string) => boxes.find((b) => b.id === id)?.name
  const act = normalizeActions(r.actions).map((a) => {
    switch (a.type) {
      case "read": return "mark read"
      case "star": return "star"
      case "forward": return `forward to ${a.to}`
      case "label": return `label “${name(a.mailboxId) ?? a.name}”`
      case "move": return `move to ${name(a.mailboxId) ?? a.name}`
      case "archive": return "skip the inbox"
      case "delete": return "delete"
      case "junk": return "send to Spam"
    }
  }).join(", ")
  return `If ${cond || "…"} → ${act || "…"}`
}

export function RulesDialog({ open, onOpenChange, rules, boxes, draft, onSave }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  rules: Rule[]
  boxes: Mailbox[]
  /** Open straight into the editor with this rule (from "Create filter…"). */
  draft: Rule | null
  onSave: (rules: Rule[]) => Promise<void>
}) {
  const [tab, setTab] = useState<RuleKind>("filter")
  const [edit, setEdit] = useState<Rule | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { if (open) { setEdit(draft); setError(null); setTab(draft?.kind ?? "filter") } }, [open, draft])

  const save = async (next: Rule[]) => {
    setBusy(true); setError(null)
    try { await onSave(next); return true } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t save the rules."); return false } finally { setBusy(false) }
  }
  const shown = rules.filter((r) => r.kind === tab)
  const TABS: { id: RuleKind; label: string }[] = [{ id: "filter", label: "Rules" }, { id: "mute", label: "Muted" }, { id: "block", label: "Blocked" }]

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o) }}>
      <DialogContent className="max-w-[640px] gap-0 rounded-lg p-0 sm:max-w-[640px]">
        <div className="border-b px-5 pt-4 pb-3">
          <DialogTitle className="text-[15px] font-semibold">Mail rules</DialogTitle>
          <DialogDescription className="mt-0.5 text-[13px] text-muted-foreground">Rules run on the server as mail arrives, on every device, even when Compact is closed.</DialogDescription>
        </div>
        {edit ? (
          <RuleEditor rule={edit} boxes={boxes} busy={busy} error={error}
            onCancel={() => { setEdit(null); setError(null) }}
            onSave={async (r) => {
              const exists = rules.some((x) => x.id === r.id)
              const ok = await save(exists ? rules.map((x) => (x.id === r.id ? r : x)) : [...rules, r])
              if (ok) { setEdit(null); setTab(r.kind) }
            }} />
        ) : (
          <>
            <div className="flex h-10 items-stretch gap-1 border-b px-3" role="tablist" aria-label="Rule types">
              {TABS.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
                  className={cn("relative px-2.5 text-[13px]", tab === t.id ? "font-semibold text-foreground" : "font-medium text-ink-2 hover:text-foreground")}>
                  {t.label}<span className="ms-1.5 font-mono text-xs text-muted-foreground">{rules.filter((r) => r.kind === t.id).length}</span>
                  {tab === t.id && <span className="absolute inset-x-2.5 -bottom-px h-0.5 bg-brand" aria-hidden="true" />}
                </button>
              ))}
            </div>
            {error && <p role="alert" className="border-b px-5 py-2 text-[13px] text-destructive">{error}</p>}
            <ul className="max-h-80 overflow-y-auto py-1">
              {shown.length === 0 && (
                <li className="px-5 py-6 text-center text-[13px] text-muted-foreground">
                  {tab === "filter" ? "No rules yet. Add one to label, move, forward or file mail as it arrives."
                    : tab === "mute" ? "No muted conversations. Mute one from the details panel (I) of a conversation."
                    : "No blocked senders. Block one from the details panel (I) of a conversation."}
                </li>
              )}
              {shown.map((r) => (
                <li key={r.id} className="flex items-center gap-3 border-b px-4 py-2.5 last:border-0">
                  <span className="grid min-w-0 flex-1">
                    <span className="truncate text-[13px] font-semibold">{r.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{summarize(r, boxes)}</span>
                  </span>
                  {r.kind === "filter" && (
                    <button type="button" aria-label={`Edit ${r.name}`} onClick={() => setEdit(r)} disabled={busy}
                      className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-panel-2 hover:text-foreground"><Pencil className="size-4" aria-hidden="true" /></button>
                  )}
                  <button type="button" aria-label={`${r.kind === "filter" ? "Delete" : r.kind === "mute" ? "Unmute" : "Unblock"} ${r.name}`} disabled={busy}
                    onClick={() => void save(rules.filter((x) => x.id !== r.id))}
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-panel-2 hover:text-foreground"><Trash2 className="size-4" aria-hidden="true" /></button>
                  <Switch checked={r.enabled} disabled={busy} onCheckedChange={(v) => void save(rules.map((x) => (x.id === r.id ? { ...x, enabled: v } : x)))} aria-label={`${r.name} on`} />
                </li>
              ))}
            </ul>
            <div className="flex items-center gap-2 border-t px-5 py-3">
              <button type="button" disabled={busy}
                onClick={() => setEdit({ id: newRuleId(), name: "", kind: "filter", enabled: true, match: "all", conditions: [{ field: "from", op: "contains", value: "" }], actions: [] })}
                className="flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-3 text-[13px] font-medium hover:bg-panel"><Plus className="size-4" aria-hidden="true" />New rule</button>
              {busy && <span className="text-xs text-muted-foreground">Saving…</span>}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function RuleEditor({ rule, boxes, busy, error, onCancel, onSave }: {
  rule: Rule; boxes: Mailbox[]; busy: boolean; error: string | null; onCancel: () => void; onSave: (r: Rule) => Promise<void>
}) {
  const labels = boxes.filter((b) => !b.role).sort((a, b) => a.name.localeCompare(b.name))
  // "Move" files into a label only; Archive, Trash and Spam have their own choices.
  const folders = labels
  const [name, setName] = useState(rule.name)
  const [match, setMatch] = useState(rule.match)
  const [conds, setConds] = useState<Condition[]>(rule.conditions)
  const has = (t: Action["type"]) => rule.actions.some((a) => a.type === t)
  const [read, setRead] = useState(has("read"))
  const [star, setStar] = useState(has("star"))
  const [label, setLabel] = useState(rule.actions.find((a): a is Extract<Action, { type: "label" }> => a.type === "label")?.mailboxId ?? "")
  const [fwd, setFwd] = useState(rule.actions.find((a): a is Extract<Action, { type: "forward" }> => a.type === "forward")?.to ?? "")
  const [fwdOn, setFwdOn] = useState(has("forward"))
  const moveA = rule.actions.find((a): a is Extract<Action, { type: "move" }> => a.type === "move")
  const [final, setFinal] = useState<Final>(moveA ? "move" : has("archive") ? "archive" : has("delete") ? "delete" : has("junk") ? "junk" : "keep")
  const [moveTo, setMoveTo] = useState(moveA?.mailboxId ?? "")

  const build = (): Rule => {
    const actions: Action[] = []
    if (read) actions.push({ type: "read" })
    if (star) actions.push({ type: "star" })
    if (fwdOn) actions.push({ type: "forward", to: fwd.trim() })
    const lb = boxes.find((b) => b.id === label)
    if (lb) actions.push({ type: "label", mailboxId: lb.id, name: lb.name })
    const mb = boxes.find((b) => b.id === moveTo)
    if (final === "move" && mb) actions.push({ type: "move", mailboxId: mb.id, name: mb.name })
    if (final === "archive" || final === "delete" || final === "junk") actions.push({ type: final })
    const conditions = conds.map((c) => ({ ...c, value: c.field === "has-attachment" ? "" : c.value.trim() }))
    const auto = conditions[0] ? `${FIELD_LABEL[conditions[0].field]} ${conditions[0].value}`.trim() : "Rule"
    return { ...rule, name: name.trim() || auto, match, conditions, actions }
  }
  const draft = build()
  const problem = ruleProblem(draft) ?? (final === "move" && !moveTo ? "Choose where to move the mail." : null)
  const setCond = (i: number, c: Partial<Condition>) => setConds((cs) => cs.map((x, j) => (j === i ? { ...x, ...c } : x)))

  return (
    <form className="flex flex-col" onSubmit={(e) => { e.preventDefault(); if (!problem && !busy) void onSave(draft) }}>
      <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto px-5 py-4">
        <label className="flex flex-col gap-1.5">
          <Eyebrow>Name</Eyebrow>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Receipts" aria-label="Rule name" className={input} />
        </label>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 flex items-center gap-2"><Eyebrow>When mail arrives and</Eyebrow>
            <select value={match} onChange={(e) => setMatch(e.target.value as "all" | "any")} aria-label="Match" className={cn(select, "h-7 text-xs")}>
              <option value="all">all conditions match</option>
              <option value="any">any condition matches</option>
            </select>
          </legend>
          {conds.map((c, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <select value={c.field} onChange={(e) => setCond(i, { field: e.target.value as Field })} aria-label={`Condition ${i + 1} field`} className={cn(select, "w-44")}>
                {(["from", "to", "subject", "list-id", "has-attachment"] as Field[]).map((f) => <option key={f} value={f}>{FIELD_LABEL[f]}</option>)}
                {c.field === "thread" && <option value="thread">{FIELD_LABEL.thread}</option>}
              </select>
              {c.field === "has-attachment" ? (
                <select value={c.op === "not-contains" ? "no" : "yes"} onChange={(e) => setCond(i, { op: e.target.value === "no" ? "not-contains" : "contains" })} aria-label={`Condition ${i + 1} value`} className={cn(select, "flex-1")}>
                  <option value="yes">yes</option><option value="no">no</option>
                </select>
              ) : (
                <>
                  <select value={c.op} onChange={(e) => setCond(i, { op: e.target.value as Op })} aria-label={`Condition ${i + 1} match`} className={cn(select, "w-36")}>
                    {(["contains", "is", "not-contains"] as Op[]).map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
                  </select>
                  <input value={c.value} onChange={(e) => setCond(i, { value: e.target.value })} aria-label={`Condition ${i + 1} value`} placeholder={c.field === "from" ? "name@company.com" : c.field === "list-id" ? "list.example.com" : "text"} className={cn(input, "min-w-0 flex-1 font-mono text-xs")} />
                </>
              )}
              <button type="button" aria-label={`Remove condition ${i + 1}`} disabled={conds.length === 1} onClick={() => setConds((cs) => cs.filter((_, j) => j !== i))}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-panel-2 hover:text-foreground disabled:opacity-30"><X className="size-4" aria-hidden="true" /></button>
            </div>
          ))}
          <button type="button" onClick={() => setConds((cs) => [...cs, { field: "subject", op: "contains", value: "" }])} className="flex h-7 w-fit items-center gap-1 rounded-md px-2 text-[13px] text-ink-2 hover:bg-panel">
            <Plus className="size-3.5" aria-hidden="true" />Add condition</button>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5"><Eyebrow>Do this</Eyebrow></legend>
          <label className="flex h-8 items-center gap-2.5 text-[13px]"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} className="size-4" />Mark as read</label>
          <label className="flex h-8 items-center gap-2.5 text-[13px]"><input type="checkbox" checked={star} onChange={(e) => setStar(e.target.checked)} className="size-4" />Star it</label>
          <label className="flex min-h-8 items-center gap-2.5 text-[13px]">
            <span className="w-28 shrink-0">Apply label</span>
            <select value={label} onChange={(e) => setLabel(e.target.value)} aria-label="Apply label" className={cn(select, "flex-1")}>
              <option value="">No label</option>
              {labels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
          <div className="flex min-h-8 items-center gap-2.5 text-[13px]">
            <label className="flex w-28 shrink-0 items-center gap-2.5"><input type="checkbox" checked={fwdOn} onChange={(e) => setFwdOn(e.target.checked)} className="size-4" />Forward to</label>
            <input value={fwd} onChange={(e) => { setFwd(e.target.value); setFwdOn(true) }} aria-label="Forward to address" placeholder="name@company.com" className={cn(input, "flex-1 font-mono text-xs")} />
          </div>
          <div role="radiogroup" aria-label="Then" className="mt-1 flex flex-col gap-1">
            {([["keep", "Keep it in the Inbox"], ["archive", "Skip the Inbox (archive it)"], ["move", "Move it to"], ["delete", "Delete it"], ["junk", "Send it to Spam"]] as [Final, string][]).map(([v, l]) => (
              <label key={v} className="flex min-h-8 items-center gap-2.5 text-[13px]">
                <input type="radio" name="final" checked={final === v} onChange={() => setFinal(v)} className="size-4" />
                <span className={cn(v === "move" && "w-[86px] shrink-0")}>{l}</span>
                {v === "move" && (
                  <select value={moveTo} onChange={(e) => { setMoveTo(e.target.value); setFinal("move") }} aria-label="Move to" className={cn(select, "flex-1")}>
                    <option value="">Choose…</option>
                    {folders.map((b) => <option key={b.id} value={b.id}>{folderLabel(b)}</option>)}
                  </select>
                )}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="flex items-center gap-2 border-t px-5 py-3">
        <p role={error ? "alert" : undefined} className={cn("min-w-0 flex-1 truncate text-xs", error ? "text-destructive" : "text-muted-foreground")}>{error ?? problem ?? summarize(draft, boxes)}</p>
        <button type="button" onClick={onCancel} disabled={busy} className="h-8 rounded-md px-3 text-[13px] hover:bg-panel">Cancel</button>
        <button type="submit" disabled={Boolean(problem) || busy} className="h-8 rounded-md bg-brand px-3 text-[13px] font-semibold text-brand-foreground hover:bg-brand-hover disabled:opacity-40">{busy ? "Saving…" : "Save rule"}</button>
      </div>
    </form>
  )
}
