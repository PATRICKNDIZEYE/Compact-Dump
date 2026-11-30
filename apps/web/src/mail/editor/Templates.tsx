// Template picker (searchable) and the template manager dialog.
import { Plus, Trash2 } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Eyebrow } from "@/frame/bits"
import { loadTemplates, newTemplateId, prefsPersisted, saveTemplates, VARIABLES, type Template } from "@/mail/editor/templatesStore"

/** Popover body: search, Enter inserts. */
export function TemplatePicker({ onPick, onManage }: { onPick: (t: Template) => void; onManage: () => void }) {
  const [list, setList] = useState<Template[] | null>(null)
  useEffect(() => { let live = true; void loadTemplates().then((l) => { if (live) setList(l) }); return () => { live = false } }, [])
  return (
    <Command className="rounded-lg! p-0">
      <CommandInput placeholder="Search templates" aria-label="Search templates" autoFocus />
      {(
        <CommandList className="max-h-60 p-1">
          {list === null ? <p className="px-2 py-3 text-xs text-muted-foreground">Loading…</p> : (
            <>
              {list.length === 0 && <CommandItem disabled value="none" className="justify-center py-3 text-[13px] text-muted-foreground">No templates yet.</CommandItem>}
              <CommandEmpty className="px-2 py-4 text-center text-[13px] text-muted-foreground">No template matches.</CommandEmpty>
              {list.map((t) => (
                <CommandItem key={t.id} value={`${t.name} ${t.body}`} onSelect={() => onPick(t)} className="h-auto flex-col items-start gap-0 py-1.5">
                  <span className="text-[13px] font-medium">{t.name}</span>
                  <span className="line-clamp-1 text-xs text-muted-foreground">{t.body.replace(/\s+/g, " ")}</span>
                </CommandItem>
              ))}
            </>
          )}
        </CommandList>
      )}
      <div className="border-t p-1">
        <Button type="button" variant="ghost" size="sm" className="w-full justify-start text-[13px]" onClick={onManage}>Manage templates…</Button>
      </div>
    </Command>
  )
}

/** Create, edit and delete templates. Saved on every explicit Save. */
export function TemplateManager({ open, onOpenChange, onChanged }: { open: boolean; onOpenChange: (o: boolean) => void; onChanged?: () => void }) {
  const [list, setList] = useState<Template[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    void loadTemplates().then((l) => { setList(l); setSel(l[0]?.id ?? null); setErr(null) })
  }, [open])
  const cur = list.find((t) => t.id === sel)
  const patch = (p: Partial<Template>) => setList((l) => l.map((t) => (t.id === sel ? { ...t, ...p } : t)))
  const add = () => { const t = { id: newTemplateId(), name: "", body: "" }; setList((l) => [...l, t]); setSel(t.id) }
  const remove = () => { setList((l) => l.filter((t) => t.id !== sel)); setSel(null) }
  const save = async () => {
    const clean = list.filter((t) => t.name.trim() || t.body.trim()).map((t) => ({ ...t, name: t.name.trim() || "Untitled" }))
    setBusy(true); setErr(null)
    try { await saveTemplates(clean); onChanged?.(); onOpenChange(false) } catch { setErr("Couldn’t save your templates. Try again.") } finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[720px] gap-0 rounded-lg p-0 sm:max-w-[720px]" aria-describedby="tpl-desc">
        <div className="border-b px-5 py-4">
          <DialogTitle className="text-[15px] font-semibold">Templates</DialogTitle>
          <DialogDescription id="tpl-desc" className="text-[13px] text-muted-foreground">
            Type <kbd className="font-mono">;</kbd> at the start of a line to insert one. Variables: {VARIABLES.map((v) => `{${v}}`).join(", ")}.
          </DialogDescription>
        </div>
        <div className="grid h-[360px] grid-cols-[220px_1fr]">
          <div className="flex min-h-0 flex-col border-e bg-panel">
            <ul className="min-h-0 flex-1 overflow-y-auto p-1.5" aria-label="Templates">
              {list.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setSel(t.id)} aria-current={t.id === sel ? "true" : undefined}
                    className={`flex h-8 w-full items-center rounded-md px-2 text-start text-[13px] ${t.id === sel ? "bg-brand-tint font-semibold text-brand" : "text-ink-2 hover:bg-panel-2"}`}>
                    <span className="truncate">{t.name || "Untitled"}</span>
                  </button>
                </li>
              ))}
              {list.length === 0 && <li className="px-2 py-3 text-xs text-muted-foreground">No templates yet. Create one to reuse a reply.</li>}
            </ul>
            <div className="border-t p-1.5"><Button type="button" variant="ghost" size="sm" className="w-full justify-start gap-2 text-[13px]" onClick={add}><Plus className="size-4" aria-hidden="true" />New template</Button></div>
          </div>
          <div className="flex min-h-0 flex-col gap-3 p-4">
            {cur ? (
              <>
                <label className="grid gap-1"><Eyebrow>Name</Eyebrow><Input value={cur.name} onChange={(e) => patch({ name: e.target.value })} aria-label="Template name" placeholder="Meeting follow-up" /></label>
                <label className="grid min-h-0 flex-1 gap-1"><Eyebrow>Text</Eyebrow>
                  <Textarea value={cur.body} onChange={(e) => patch({ body: e.target.value })} aria-label="Template text" className="min-h-0 flex-1 resize-none" placeholder={"Hi {first_name},\n\nThanks for your time today…\n\n{my_name}"} />
                </label>
                <div><Button type="button" variant="ghost" size="sm" className="gap-2 text-destructive" onClick={remove}><Trash2 className="size-4" aria-hidden="true" />Delete template</Button></div>
              </>
            ) : <p className="m-auto text-[13px] text-muted-foreground">Select a template, or create a new one.</p>}
          </div>
        </div>
        <DialogFooter className="items-center border-t px-5 py-3 sm:justify-between">
          <span className="text-xs text-muted-foreground" role={err ? "alert" : undefined}>{err ?? (prefsPersisted ? "" : "Saved for this session only until the server supports synced preferences.")}</span>
          <span className="flex gap-2"><Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="button" onClick={() => void save()} disabled={busy}>Save</Button></span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
