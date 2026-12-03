// Admin › Import: copy a mailbox from Gmail, Outlook or any IMAP server into a person's Compact mailbox, and bring contacts and calendars from files.
import { Download, FileUp, Plus, RotateCw, Trash2 } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { cn } from "@/lib/utils"
import { admin, type AdminUser } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { Confirm, Empty, ErrorBox, PageHeader, Panel, SkeletonRows, Status, ago, errText } from "../ui"
import { adminImport, importCalendar, importContacts, presets as loadPresets, type FileResult, type ImportApi, type ImportJob, type Preset, type SourceInput, type TestResult } from "./api"
import { active, megabytes, orderPresets, percent, stateLabel } from "./format"

/** Jobs, refreshed every 2 seconds while one is running. */
export function useJobs(api: ImportApi) {
  const [jobs, setJobs] = useState<ImportJob[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => api.list().then((j) => { setJobs(j); setError(null) }).catch((e) => setError(errText(e))), [api])
  useEffect(() => { void load() }, [load])
  const running = jobs ? active(jobs) : false
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => { void load() }, 2000)
    return () => clearInterval(t)
  }, [running, load])
  return { jobs, error, reload: load }
}

function JobCard({ job, api, onChange }: { job: ImportJob; api: ImportApi; onChange: () => void }) {
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pct = percent(job)
  const live = job.state === "queued" || job.state === "running"
  const sync = async () => { setBusy(true); setError(null); try { await api.sync(job.id); onChange() } catch (e) { setError(errText(e)) } finally { setBusy(false) } }
  const p = job.progress
  return (
    <article className="rounded-lg border bg-card" data-import-job={job.id} data-state={job.state} aria-label={`Import into ${job.target}`}>
      <header className="flex flex-wrap items-center gap-3 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[13px] font-semibold">{job.source.username} <span className="font-normal text-muted-foreground">to</span> {job.target}</h2>
          <p className="font-mono text-xs text-muted-foreground">{job.source.host}:{job.source.port}</p>
        </div>
        <Status tone={job.state === "complete" ? "ok" : job.state === "failed" ? "bad" : "pending"}>{stateLabel(job.state)}</Status>
        <Button variant="outline" size="sm" onClick={sync} disabled={busy || live} title="Copies only what arrived since the last pass. Run it after you switch MX to catch the mail that reached the old provider in between.">
          <RotateCw className={busy || live ? "animate-spin" : undefined} /> {job.state === "failed" ? "Resume" : "Sync again"}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setRemoving(true)}><Trash2 /> Remove</Button>
      </header>
      <div className="flex flex-col gap-3 px-4 py-3 text-[13px]">
        <div className="flex items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-2" role="progressbar" aria-label={`Import progress for ${job.target}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <div className={cn("h-full rounded-full", job.state === "failed" ? "bg-destructive" : "bg-foreground")} style={{ width: `${pct}%` }} />
          </div>
          <span className="w-10 text-end text-xs tabular-nums text-muted-foreground">{pct}%</span>
        </div>
        <p className="text-xs text-muted-foreground" data-import-phase>{job.phase}{live && p.total ? ` · ${p.done} of ${p.total} in this pass` : ""}</p>
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Copied</dt><dd className="font-medium tabular-nums" data-import-copied>{p.imported}</dd></div>
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Failed</dt><dd className="font-medium tabular-nums">{p.failed}</dd></div>
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Skipped</dt><dd className="font-medium tabular-nums">{p.skipped}</dd></div>
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Size</dt><dd className="font-medium tabular-nums">{megabytes(p.bytes)}</dd></div>
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Last pass</dt><dd className="font-medium">{job.lastSyncAt ? ago(job.lastSyncAt) : "Not yet"}</dd></div>
        </dl>
        {job.error && <p className="text-xs text-destructive" role="alert">{job.error}</p>}
        {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
        {job.folders.length > 0 && (
          <table className="w-full text-xs">
            <caption className="sr-only">Folders copied for {job.target}</caption>
            <thead className="border-b text-muted-foreground"><tr className="h-7 [&>th]:text-start [&>th]:font-medium"><th>Source folder</th><th>Compact folder</th><th className="text-end">Copied</th></tr></thead>
            <tbody>{job.folders.map((f) => (
              <tr key={f.name} className="h-7 border-b last:border-b-0" data-folder={f.name}>
                <td className="font-mono">{f.name}</td><td>{f.dest}</td><td className="text-end tabular-nums">{f.done} of {f.total}{f.failed ? ` · ${f.failed} failed` : ""}</td>
              </tr>))}</tbody>
          </table>
        )}
        <p className="text-xs text-muted-foreground">{job.passwordStored ? "The source password is saved encrypted so this import can resume and sync again. Removing the import deletes it." : "The saved source password was deleted."}</p>
      </div>
      {removing && <Confirm title="Remove this import?" action="Remove import" destructive onClose={() => setRemoving(false)}
        description="This stops the import and deletes the saved source password. Mail already copied stays in the mailbox."
        onConfirm={async () => { await api.remove(job.id); setRemoving(false); onChange() }} />}
    </article>
  )
}

export function JobList({ api, jobs, error, reload, onStart }: { api: ImportApi; jobs: ImportJob[] | null; error: string | null; reload: () => void; onStart: () => void }) {
  if (error && !jobs) return <ErrorBox message={error} onRetry={reload} />
  if (!jobs) return <SkeletonRows n={3} />
  if (jobs.length === 0) return <Empty action={<Button onClick={onStart}><Plus /> Start import</Button>}>No imports yet. Copy a mailbox from Gmail, Outlook or any IMAP server.</Empty>
  return <div className="flex flex-col gap-4">{jobs.map((j) => <JobCard key={j.id} job={j} api={api} onChange={reload} />)}</div>
}

const BLANK: SourceInput = { host: "", port: 993, security: "tls", username: "", password: "", insecure: false }

/** The start-import sheet. `people` adds the "who gets the mail" step (admins); omit it to import into your own mailbox. */
export function StartImport({ api, people, onClose, onStarted }: { api: ImportApi; people?: AdminUser[]; onClose: () => void; onStarted: () => void }) {
  const [list, setList] = useState<Preset[]>([])
  const [target, setTarget] = useState<string>("")
  const [preset, setPreset] = useState<Preset | null>(null)
  const [src, setSrc] = useState<SourceInput>(BLANK)
  const [advanced, setAdvanced] = useState(false)
  const [tested, setTested] = useState<TestResult | null>(null)
  const [busy, setBusy] = useState<"test" | "start" | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { loadPresets().then((p) => setList(orderPresets(p))).catch(() => undefined) }, [])
  const choose = (p: Preset) => { setPreset(p); setTested(null); setSrc((s) => ({ ...s, host: p.host, port: p.port, security: p.security, preset: p.id })) }
  const edit = (patch: Partial<SourceInput>) => { setTested(null); setSrc((s) => ({ ...s, ...patch })) }
  const ready = Boolean(preset && src.host.trim() && src.username.trim() && src.password && (!people || target))
  const run = async (kind: "test" | "start") => {
    setBusy(kind); setError(null)
    try {
      if (kind === "test") setTested(await api.test(src))
      else { await api.create(src, target || undefined); onStarted(); onClose() }
    } catch (e) { setError(errText(e)) } finally { setBusy(null) }
  }
  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent className="w-[560px] gap-0 p-0 sm:max-w-[560px]" data-import-wizard>
        <div className="flex h-full flex-col">
          <SheetHeader className="border-b px-5 py-4">
            <SheetTitle>Start an import</SheetTitle>
            <SheetDescription>Copy mail from another provider. Your source mailbox is only read, never changed.</SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
            {people && (
              <Field>
                <FieldLabel htmlFor="imp-target">1. Who receives the mail</FieldLabel>
                <Select value={target} onValueChange={setTarget}>
                  <SelectTrigger id="imp-target" className="w-full"><SelectValue placeholder="Choose a person" /></SelectTrigger>
                  <SelectContent>{people.map((u) => <SelectItem key={u.id} value={u.email}>{u.name} · {u.email}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            )}
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-[13px] font-medium">{people ? "2. Where the mail is now" : "1. Where your mail is now"}</legend>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Mail provider">
                {list.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-checked={preset?.id === p.id} data-preset={p.id} onClick={() => choose(p)}
                    className={cn("rounded-lg border px-3 py-2 text-start text-[13px] outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring", preset?.id === p.id && "border-foreground bg-panel")}>
                    <span className="block font-medium">{p.name}</span>
                    {p.host && <span className="block font-mono text-[11px] text-muted-foreground">{p.host}</span>}
                  </button>
                ))}
              </div>
            </fieldset>
            {preset && (
              <>
                <section className="rounded-lg border bg-panel px-4 py-3 text-[13px]" aria-label="How to get an app password" data-import-help>
                  <h3 className="mb-1 font-medium">Use an app password</h3>
                  <ol className="list-decimal ps-4 text-ink-2">{preset.help.map((h, i) => <li key={i}>{h}</li>)}</ol>
                  {preset.helpUrl && <a className="mt-2 inline-block text-xs underline" href={preset.helpUrl} target="_blank" rel="noreferrer">Open the provider’s page</a>}
                </section>
                <div className="grid grid-cols-2 gap-3">
                  <Field className="col-span-2"><FieldLabel htmlFor="imp-user">Username (full email address)</FieldLabel><Input id="imp-user" value={src.username} onChange={(e) => edit({ username: e.target.value })} autoComplete="off" spellCheck={false} /></Field>
                  <Field className="col-span-2"><FieldLabel htmlFor="imp-pass">App password</FieldLabel><Input id="imp-pass" type="password" value={src.password} onChange={(e) => edit({ password: e.target.value })} autoComplete="off" /></Field>
                  {preset.id === "other" && <>
                    <Field><FieldLabel htmlFor="imp-host">IMAP server</FieldLabel><Input id="imp-host" value={src.host} onChange={(e) => edit({ host: e.target.value })} spellCheck={false} placeholder="imap.example.com" /></Field>
                    <Field><FieldLabel htmlFor="imp-port">Port</FieldLabel><Input id="imp-port" type="number" value={src.port} onChange={(e) => edit({ port: Number(e.target.value) || 993 })} /></Field>
                  </>}
                </div>
                <details className="text-[13px]" open={advanced} onToggle={(e) => setAdvanced((e.target as HTMLDetailsElement).open)}>
                  <summary className="cursor-pointer text-ink-2">Advanced</summary>
                  <div className="mt-3 flex flex-col gap-3">
                    <Field>
                      <FieldLabel htmlFor="imp-sec">Connection security</FieldLabel>
                      <Select value={src.security} onValueChange={(v) => edit({ security: v })}>
                        <SelectTrigger id="imp-sec" className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="tls">TLS (port 993)</SelectItem><SelectItem value="starttls">STARTTLS (port 143)</SelectItem><SelectItem value="none">None (development servers only)</SelectItem></SelectContent>
                      </Select>
                    </Field>
                    <label className="flex items-center gap-2"><Checkbox checked={Boolean(src.insecure)} onCheckedChange={(c) => edit({ insecure: c === true })} aria-label="Skip certificate check" /> <span>Skip certificate check <span className="text-muted-foreground">(self-signed development servers; refused on production servers)</span></span></label>
                  </div>
                </details>
                {tested && (
                  <section className="rounded-lg border" aria-label="Folders found" data-import-test>
                    <header className="border-b px-3 py-2 text-[13px] font-medium" data-import-total={tested.totalMessages}>{tested.totalMessages.toLocaleString()} messages in {tested.folders.filter((f) => !f.skip).length} folders will be copied</header>
                    <table className="w-full text-xs"><tbody>{tested.folders.map((f) => (
                      <tr key={f.name} className={cn("h-7 border-b last:border-b-0 [&>td]:px-3", f.skip && "text-muted-foreground")} data-test-folder={f.name}>
                        <td className="font-mono">{f.name}</td>
                        <td>{f.skip ? `Skipped: ${f.skip}` : `to ${f.mapsTo}`}</td>
                        <td className="text-end tabular-nums">{f.skip ? "" : f.messages.toLocaleString()}</td>
                      </tr>))}</tbody></table>
                  </section>
                )}
              </>
            )}
            {error && <FieldError role="alert">{error}</FieldError>}
            {!tested && preset && <FieldDescription>Test the connection first to see which folders will be copied.</FieldDescription>}
          </div>
          <SheetFooter className="flex-row justify-end gap-2 border-t px-5 py-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={Boolean(busy)}>Cancel</Button>
            <Button type="button" variant="outline" onClick={() => run("test")} disabled={!ready || Boolean(busy)} data-import-test-btn>{busy === "test" ? "Testing…" : "Test connection"}</Button>
            <Button type="button" onClick={() => run("start")} disabled={!ready || !tested || Boolean(busy)} data-import-start>{busy === "start" ? "Starting…" : "Start import"}</Button>
          </SheetFooter>
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** Contacts (.vcf) and calendars (.ics) from files, into the signed-in person's own account. */
export function FilesPanel() {
  return (
    <Panel title="Contacts and calendars" bodyClassName="grid gap-4 p-4 md:grid-cols-2" id="import-files">
      <FileCard kind="contacts" title="Contacts (.vcf)" help="Export a vCard file from Google Contacts, Outlook or Apple Contacts. People already in your contacts (same email) are skipped." accept=".vcf,text/vcard" run={importContacts} />
      <FileCard kind="calendar" title="Calendar (.ics)" help="Export an iCalendar file from your old calendar. Events already here are skipped, and nobody is emailed an invitation." accept=".ics,text/calendar" run={importCalendar} />
    </Panel>
  )
}

function FileCard({ kind, title, help, accept, run }: { kind: string; title: string; help: string; accept: string; run: (f: File) => Promise<FileResult> }): ReactNode {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<FileResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pick = async (f?: File) => {
    if (!f) return
    setBusy(true); setError(null); setResult(null)
    try { setResult(await run(f)) } catch (e) { setError(errText(e)) } finally { setBusy(false); if (input.current) input.current.value = "" }
  }
  return (
    <div className="flex flex-col gap-2 text-[13px]" data-file-import={kind}>
      <h3 className="font-medium">{title}</h3>
      <p className="text-xs text-muted-foreground">{help}</p>
      <input ref={input} type="file" accept={accept} className="sr-only" aria-label={`Choose a ${title} file`} onChange={(e) => void pick(e.target.files?.[0])} />
      <div><Button variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}><FileUp /> {busy ? "Importing…" : "Choose file"}</Button></div>
      {result && <p role="status" data-file-result className="text-xs"><Download className="me-1 inline size-3" aria-hidden="true" />{result.imported} imported, {result.skipped} already there, {result.failed} failed{result.failed && result.reason ? ` (${result.reason})` : ""}</p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

export function ImportPage({ nav }: { nav: AdminNav }) {
  const { jobs, error, reload } = useJobs(adminImport)
  const [people, setPeople] = useState<AdminUser[] | null>(null)
  const [starting, setStarting] = useState(false)
  useEffect(() => { admin.users().then(setPeople).catch(() => setPeople([])) }, [])
  return (
    <div data-admin-page="import">
      <PageHeader title="Import" subtitle={`Copy existing mail into ${nav.domain} mailboxes, then do a final catch-up pass after you switch MX.`}
        actions={<Button onClick={() => setStarting(true)} disabled={!people} data-start-import><Plus /> Start import</Button>} />
      <div className="flex flex-col gap-5 px-6 pt-4">
        <JobList api={adminImport} jobs={jobs} error={error} reload={reload} onStart={() => setStarting(true)} />
        <FilesPanel />
      </div>
      {starting && people && <StartImport api={adminImport} people={people} onClose={() => setStarting(false)} onStarted={reload} />}
    </div>
  )
}
