// Admin › Workspace: the name and company profile collected at signup, editable by owners and admins, and the
// first-run setup card that brings a new owner back to the domain, import and team steps.
import { ArrowRight, Check } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import type { AdminNav } from "@/Admin"
import { OPEN_SETUP_EVENT, useSetupState } from "@/onboarding/SetupHost"
import { workspace, type Company, type WorkspaceSettings } from "@/signup/api"
import { PROVIDER_LABELS, SIZE_LABELS } from "@/signup/model"
import { ErrorBox, PageHeader, Panel, Row, errText } from "./ui"

export function WorkspacePage({ nav }: { nav: AdminNav }) {
  const [ws, setWs] = useState<WorkspaceSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [form, setForm] = useState<Company | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    setError(null)
    workspace.get().then((w) => {
      setWs(w); setName(w.name)
      const p = w.profile
      setForm({ companyName: p.companyName ?? w.name, website: p.website ?? "", size: p.size ?? "", industry: p.industry ?? "", currentProvider: p.currentProvider ?? "", plannedMailboxes: p.plannedMailboxes ?? 1, country: p.country ?? "" })
    }).catch((e) => setError(errText(e)))
  }, [])
  useEffect(() => { load() }, [load])

  const save = async () => {
    if (!form) return
    setBusy(true)
    try { const w = await workspace.put({ name: name.trim(), profile: form }); setWs(w); nav.notify("Workspace saved") } catch (e) { nav.notify(errText(e)) } finally { setBusy(false) }
  }
  const set = <K extends keyof Company>(k: K, v: Company[K]) => setForm((f) => (f ? { ...f, [k]: v } : f))

  return (
    <div data-admin-page="workspace">
      <PageHeader title="Workspace" subtitle="Your company’s details. Only owners and admins see this page." />
      <div className="flex flex-col gap-5 px-6 pt-5">
        {error && <ErrorBox message={error} onRetry={load} />}
        {!ws || !form ? <Skeleton className="h-80" /> : (
          <Panel title="Company profile" footer={<Button size="sm" onClick={() => void save()} disabled={busy || !name.trim() || !form.companyName.trim()} className="ms-auto" data-save-workspace>{busy ? "Saving…" : "Save"}</Button>}>
            <Row label="Workspace name" help="What your team sees." htmlFor="ws-name"><Input id="ws-name" className="w-72" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></Row>
            <Row label="Primary domain"><span className="font-mono text-[13px]">{ws.primaryDomain}</span></Row>
            <Row label="Owner"><span className="text-[13px]">{ws.owner}{ws.profile.ownerTitle ? ` · ${ws.profile.ownerTitle}` : ""}</span></Row>
            <Row label="Company or legal name" htmlFor="ws-company"><Input id="ws-company" className="w-72" value={form.companyName} onChange={(e) => set("companyName", e.target.value)} /></Row>
            <Row label="Website" htmlFor="ws-web"><Input id="ws-web" className="w-72" value={form.website} onChange={(e) => set("website", e.target.value)} /></Row>
            <Row label="Company size" htmlFor="ws-size">
              <Select value={form.size} onValueChange={(v) => set("size", v)}><SelectTrigger id="ws-size" className="w-72"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{ws.choices.sizes.map((s) => <SelectItem key={s} value={s}>{SIZE_LABELS[s] ?? s}</SelectItem>)}</SelectContent></Select>
            </Row>
            <Row label="Industry" htmlFor="ws-industry">
              <Select value={form.industry} onValueChange={(v) => set("industry", v)}><SelectTrigger id="ws-industry" className="w-72"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{ws.choices.industries.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
            </Row>
            <Row label="Email before Compact" htmlFor="ws-provider">
              <Select value={form.currentProvider} onValueChange={(v) => set("currentProvider", v)}><SelectTrigger id="ws-provider" className="w-72"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{ws.choices.providers.map((s) => <SelectItem key={s} value={s}>{PROVIDER_LABELS[s] ?? s}</SelectItem>)}</SelectContent></Select>
            </Row>
            <Row label="Planned mailboxes" htmlFor="ws-boxes"><Input id="ws-boxes" type="number" min={1} className="w-32" value={form.plannedMailboxes || ""} onChange={(e) => set("plannedMailboxes", Number(e.target.value))} /></Row>
          </Panel>
        )}
      </div>
    </div>
  )
}

/** Overview card for a workspace that came from signup and hasn't finished setting up. */
export function SetupCard() {
  const { state } = useSetupState()
  if (!state?.isAdmin || state.workspace?.source !== "signup") return null
  const steps = [
    { id: "domain", title: `Connect ${state.workspace.primaryDomain}`, done: Boolean(state.domain?.recordsReady) },
    { id: "import", title: "Bring your existing email", done: state.steps?.import === "done" },
    { id: "team", title: "Invite your team", done: state.steps?.team === "done" },
  ]
  if (steps.every((s) => s.done)) return null
  return (
    <section className="rounded-lg border bg-card" aria-label="Finish setting up" data-setup-card>
      <header className="flex min-h-12 items-center gap-3 border-b px-4 py-2">
        <h2 className="flex-1 text-[13px] font-semibold">Finish setting up</h2>
        <span className="text-xs text-muted-foreground tabular-nums">{steps.filter((s) => s.done).length} of {steps.length} done</span>
        <Button size="sm" onClick={() => window.dispatchEvent(new Event(OPEN_SETUP_EVENT))} data-continue-setup>Continue setup <ArrowRight /></Button>
      </header>
      <ol>
        {steps.map((s) => (
          <li key={s.id} className="flex min-h-11 items-center gap-3 border-b px-4 py-2 text-[13px] last:border-b-0" data-step={s.id} data-done={s.done}>
            <span className={cn("flex size-5 items-center justify-center rounded-full border", s.done && "border-foreground bg-foreground text-background")} aria-hidden="true">{s.done && <Check className="size-3" />}</span>
            <span className={cn(s.done && "text-muted-foreground line-through")}>{s.title}<span className="sr-only">{s.done ? " (done)" : " (to do)"}</span></span>
          </li>
        ))}
      </ol>
    </section>
  )
}
