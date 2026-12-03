// Admin › People (spec §3.2): toolbar, status tabs, search + filters, dense table, bulk bar, add sheet, CSV import.
import { Download, FileUp, KeyRound, LogOut, MoreHorizontal, Plus, Search, ShieldCheck, ShieldOff, Trash2, UserCheck, UserX, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { PersonAvatar } from "@/frame/bits"
import { admin, LOCAL_PART, type AdminUser, type ImportResult } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { Chip, ConfirmTyped, CopyButton, Empty, ErrorBox, Meter, PageHeader, SecretDialog, SkeletonRows, Status, ago, errText, size } from "./ui"

type Tab = "all" | "active" | "suspended"
const GB = 1024 ** 3
export const QUOTAS = [1, 5, 15, 30, 50, 100].map((g) => g * GB)

function download(name: string, rows: string[][]) {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n") + "\n"], { type: "text/csv" })
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function PeoplePage({ nav }: { nav: AdminNav }) {
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("all")
  const [q, setQ] = useState("")
  const [twoStep, setTwoStep] = useState<"any" | "on" | "off">("any")
  const [role, setRole] = useState<"any" | "admin" | "member">("any")
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [secrets, setSecrets] = useState<{ title: string; rows: { email: string; password: string }[] } | null>(null)
  const [deleting, setDeleting] = useState<AdminUser[] | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => { setError(null); admin.users().then((u) => { setUsers(u); setSel(new Set()) }).catch((e) => setError(errText(e))) }, [])
  useEffect(() => { load() }, [load])

  const isMe = (u: AdminUser) => u.email === nav.me.toLowerCase()
  const counts = { all: users?.length ?? 0, active: users?.filter((u) => u.status === "active").length ?? 0, suspended: users?.filter((u) => u.status === "suspended").length ?? 0 }
  const shown = useMemo(() => (users ?? []).filter((u) => {
    if (tab !== "all" && u.status !== tab) return false
    if (twoStep !== "any" && u.twoFactor !== (twoStep === "on")) return false
    if (role !== "any" && u.role !== role) return false
    const s = q.trim().toLowerCase()
    return !s || u.name.toLowerCase().includes(s) || u.email.includes(s) || u.aliases.some((a) => a.includes(s))
  }), [users, tab, q, twoStep, role])
  const selected = (users ?? []).filter((u) => sel.has(u.id))
  const allShown = shown.length > 0 && shown.every((u) => sel.has(u.id))

  const bulk = async (label: string, fn: (u: AdminUser) => Promise<unknown>, list = selected) => {
    setBusy(true)
    const failed: string[] = []
    for (const u of list) { try { await fn(u) } catch (e) { failed.push(`${u.email}: ${errText(e)}`) } }
    setBusy(false)
    nav.notify(failed.length ? `${label}: ${list.length - failed.length} done, ${failed.length} failed` : `${label}: ${list.length} ${list.length === 1 ? "person" : "people"}`)
    if (failed.length) setError(failed.join(" · "))
    load()
  }
  const resetPasswords = async (list: AdminUser[]) => {
    setBusy(true)
    const rows: { email: string; password: string }[] = []
    const failed: string[] = []
    for (const u of list) { try { rows.push({ email: u.email, password: (await admin.reset(u.id)).tempPassword }) } catch (e) { failed.push(`${u.email}: ${errText(e)}`) } }
    setBusy(false)
    if (failed.length) setError(failed.join(" · "))
    if (rows.length) setSecrets({ title: rows.length === 1 ? "Password reset" : `${rows.length} passwords reset`, rows })
  }
  const filters = [twoStep !== "any" && { label: `Two-step: ${twoStep}`, clear: () => setTwoStep("any") }, role !== "any" && { label: `Role: ${role}`, clear: () => setRole("any") }].filter(Boolean) as { label: string; clear: () => void }[]

  return (
    <div data-admin-page="people">
      <PageHeader title={<span className="flex items-center gap-2">People {users && <Chip className="tabular-nums">{users.length}</Chip>}</span>}
        subtitle={`Everyone with a mailbox on ${nav.domain}.`}
        actions={<>
          <Button variant="outline" onClick={() => setImporting(true)}><FileUp /> Import CSV</Button>
          <Button variant="outline" disabled={!users?.length} onClick={() => download(`people-${nav.domain}.csv`, [["name", "email", "status", "role", "two_step", "aliases", "used_bytes", "quota_bytes", "last_sign_in"], ...(users ?? []).map((u) => [u.name, u.email, u.status, u.role, u.twoFactor ? "on" : "off", u.aliases.join(" "), String(u.usedBytes ?? 0), String(u.quotaBytes ?? ""), u.lastSignIn ?? ""])])}><Download /> Export</Button>
          <Button onClick={() => setAdding(true)} data-add-person><Plus /> Add person</Button>
        </>}>
        <div className="mt-3 flex gap-5" role="tablist" aria-label="Status">
          {(["all", "active", "suspended"] as Tab[]).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
              className={cn("relative h-9 text-[13px] font-medium capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === t ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {t} <span className="ms-1 font-mono text-[11px] text-muted-foreground tabular-nums">{counts[t]}</span>
              {tab === t && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-brand" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </PageHeader>

      <div className="flex flex-col gap-3 px-6 pt-4">
        {selected.length > 0 ? (
          <div className="flex h-9 flex-wrap items-center gap-1 rounded-md border border-brand/40 bg-brand-tint px-2 text-[13px]" data-bulk-bar>
            <span className="px-2 font-medium tabular-nums">{selected.length} selected</span>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void bulk("Suspended", (u) => admin.suspend(u.id), selected.filter((u) => u.status === "active" && !isMe(u)))}><UserX /> Suspend</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void bulk("Reactivated", (u) => admin.unsuspend(u.id), selected.filter((u) => u.status === "suspended"))}><UserCheck /> Reactivate</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void resetPasswords(selected)}><KeyRound /> Reset password</Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void bulk("Signed out", (u) => admin.signOut(u.id))}><LogOut /> Sign out</Button>
            <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" disabled={busy || selected.every(isMe)} onClick={() => setDeleting(selected.filter((u) => !isMe(u)))}><Trash2 /> Delete</Button>
            <Button variant="ghost" size="sm" className="ms-auto" onClick={() => setSel(new Set())}><X /> Clear</Button>
          </div>
        ) : (
          <div className="flex h-9 flex-wrap items-center gap-2">
            <InputGroup className="h-8 w-72">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or alias" aria-label="Search people" />
            </InputGroup>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm">Filter{filters.length ? ` · ${filters.length}` : ""}</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-56">
                <DropdownMenuLabel>Two-step sign-in</DropdownMenuLabel>
                {(["any", "on", "off"] as const).map((v) => <DropdownMenuCheckboxItem key={v} checked={twoStep === v} onCheckedChange={() => setTwoStep(v)}>{v === "any" ? "Any" : v === "on" ? "On" : "Off"}</DropdownMenuCheckboxItem>)}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Role</DropdownMenuLabel>
                {(["any", "admin", "member"] as const).map((v) => <DropdownMenuCheckboxItem key={v} checked={role === v} onCheckedChange={() => setRole(v)} className="capitalize">{v}</DropdownMenuCheckboxItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
            {filters.map((f) => (
              <span key={f.label} className="inline-flex h-7 items-center gap-1 rounded-md border bg-card ps-2 pe-1 text-xs">{f.label}
                <button type="button" onClick={f.clear} aria-label={`Remove filter ${f.label}`} className="rounded p-0.5 hover:bg-panel-2"><X className="size-3" /></button>
              </span>
            ))}
            <span className="ms-auto text-xs text-muted-foreground tabular-nums">{shown.length} of {users?.length ?? 0}</span>
          </div>
        )}

        {error && <ErrorBox message={error} onRetry={load} />}
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="people-table w-full min-w-[880px] text-[13px]">
            <thead className="border-b bg-panel/60 text-xs text-muted-foreground">
              <tr className="h-9 text-start [&>th]:px-3 [&>th]:text-start [&>th]:font-medium">
                <th className="w-10 !px-4"><Checkbox aria-label="Select all shown" checked={allShown} onCheckedChange={(v) => setSel(v ? new Set(shown.map((u) => u.id)) : new Set())} /></th>
                <th>Name</th><th className="w-24">Role</th><th className="w-28">Status</th><th className="w-24">Two-step</th><th className="w-44">Storage</th><th className="w-28">Last sign-in</th><th className="w-10"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {users === null ? <tr><td colSpan={8}><SkeletonRows /></td></tr> : shown.length === 0 ? (
                <tr><td colSpan={8}><Empty action={users.length === 0 ? <Button onClick={() => setAdding(true)}><Plus /> Add person</Button> : undefined}>{users.length === 0 ? "No people yet." : "No one matches these filters."}</Empty></td></tr>
              ) : shown.map((u) => (
                <tr key={u.id} className={cn("h-11 border-b last:border-b-0 hover:bg-panel/60 [&>td]:px-3", sel.has(u.id) && "bg-brand-tint/60 hover:bg-brand-tint/60")} data-email={u.email}>
                  <td className="!px-4"><Checkbox aria-label={`Select ${u.email}`} checked={sel.has(u.id)} onCheckedChange={(v) => { const n = new Set(sel); if (v) n.add(u.id); else n.delete(u.id); setSel(n) }} /></td>
                  <td>
                    <button type="button" onClick={() => nav.go("people", u.id)} className="flex min-w-0 items-center gap-2.5 py-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <PersonAvatar name={u.name} email={u.email} size={28} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-semibold">{u.name}{isMe(u) && <Chip className="you">You</Chip>}</span>
                        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">{u.email}{u.aliases.length > 0 && <Chip className="h-4 px-1 font-mono text-[10px]" >+{u.aliases.length}</Chip>}</span>
                      </span>
                    </button>
                  </td>
                  <td className="capitalize">{u.role}</td>
                  <td>{u.status === "active" ? <Status tone="ok">Active</Status> : <Status tone="bad">Suspended</Status>}</td>
                  <td>{u.twoFactor ? <Status tone="ok">On</Status> : <Status tone="off">Off</Status>}</td>
                  <td>
                    <div className="flex flex-col gap-1">
                      <span className="font-mono text-xs tabular-nums">{size(u.usedBytes ?? 0)}<span className="text-muted-foreground"> / {u.quotaBytes ? size(u.quotaBytes) : "no limit"}</span></span>
                      {u.quotaBytes ? <Meter used={u.usedBytes ?? 0} total={u.quotaBytes} label={`Storage used by ${u.email}`} className="w-32" /> : null}
                    </div>
                  </td>
                  <td className="text-muted-foreground" title={u.lastSignIn ? new Date(u.lastSignIn).toLocaleString() : "No web sign-in recorded"}>{ago(u.lastSignIn)}</td>
                  <td>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${u.email}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem onSelect={() => nav.go("people", u.id)}>Open</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void resetPasswords([u])}><KeyRound /> Reset password</DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void bulk("Signed out", (x) => admin.signOut(x.id), [u])}><LogOut /> Sign out everywhere</DropdownMenuItem>
                        {u.twoFactor && <DropdownMenuItem onSelect={() => void bulk("Two-step reset", (x) => admin.resetTwoFactor(x.id), [u])}><ShieldOff /> Reset two-step sign-in</DropdownMenuItem>}
                        {!isMe(u) && (u.status === "active"
                          ? <DropdownMenuItem onSelect={() => void bulk("Suspended", (x) => admin.suspend(x.id), [u])}><UserX /> Suspend</DropdownMenuItem>
                          : <DropdownMenuItem onSelect={() => void bulk("Reactivated", (x) => admin.unsuspend(x.id), [u])}><UserCheck /> Reactivate</DropdownMenuItem>)}
                        {!isMe(u) && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => setDeleting([u])}><Trash2 /> Delete</DropdownMenuItem></>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-3.5" aria-hidden="true" />Last sign-in counts web sign-ins through Compact; mail apps using app passwords are not included.</p>
      </div>

      {adding && <AddPersonSheet nav={nav} onClose={() => setAdding(false)} onCreated={(email, pw) => { setAdding(false); setSecrets({ title: `${email} added`, rows: [{ email, password: pw }] }); load() }} />}
      {importing && <ImportDialog nav={nav} existing={users ?? []} onClose={() => { setImporting(false); load() }} />}
      {secrets && (secrets.rows.length === 1
        ? <SecretDialog title={secrets.title} secret={secrets.rows[0]!.password} onDone={() => setSecrets(null)}
            description={<>Share this temporary password with <b className="text-foreground">{secrets.rows[0]!.email}</b> through a channel you trust. It won’t be shown again.</>} />
        : <PasswordsDialog title={secrets.title} rows={secrets.rows} onDone={() => setSecrets(null)} />)}
      {deleting && (
        <ConfirmTyped title={deleting.length === 1 ? `Delete ${deleting[0]!.email}?` : `Delete ${deleting.length} people?`}
          description={<>Their mailboxes and all mail, contacts, calendars and files are permanently deleted. This can’t be undone.{deleting.length > 1 && <span className="mt-2 block font-mono text-xs">{deleting.map((u) => u.email).join(", ")}</span>}</>}
          value={deleting.length === 1 ? deleting[0]!.email : `delete ${deleting.length} people`} action="Delete permanently"
          onClose={() => setDeleting(null)}
          onConfirm={async () => { const list = deleting; setDeleting(null); await bulk("Deleted", (u) => admin.remove(u.id, u.email), list) }} />
      )}
    </div>
  )
}

function PasswordsDialog({ title, rows, onDone }: { title: string; rows: { email: string; password: string }[]; onDone: () => void }) {
  const all = rows.map((r) => `${r.email}\t${r.password}`).join("\n")
  return (
    <Dialog open onOpenChange={(o) => !o && onDone()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Share each temporary password with its owner through a channel you trust. They won’t be shown again.</DialogDescription>
        </DialogHeader>
        <div className="secret-box max-h-72 overflow-y-auto rounded-lg border">
          {rows.map((r) => (
            <div key={r.email} className="flex items-center gap-2 border-b px-3 py-1.5 last:border-b-0">
              <span className="min-w-0 flex-1 truncate text-[13px]">{r.email}</span><code className="font-mono text-xs">{r.password}</code><CopyButton text={r.password} label={`Copy password for ${r.email}`} />
            </div>
          ))}
        </div>
        <DialogFooter><CopyButton text={all} label="Copy all" withText /><Button onClick={onDone}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function AddPersonSheet({ nav, onClose, onCreated }: { nav: AdminNav; onClose: () => void; onCreated: (email: string, pw: string) => void }) {
  const [first, setFirst] = useState("")
  const [last, setLast] = useState("")
  const [local, setLocal] = useState("")
  const [touched, setTouched] = useState(false)
  const [quota, setQuota] = useState<string>("default")
  const [deflt, setDeflt] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [domainList, setDomainList] = useState<string[]>([nav.domain])
  const [dom, setDom] = useState(nav.domain)
  useEffect(() => { admin.storage().then((s) => setDeflt(s.defaultQuotaBytes)).catch(() => undefined) }, [])
  useEffect(() => { admin.me().then((m) => { if (m.domains?.length) setDomainList(m.domains) }).catch(() => undefined) }, [])
  const suggested = [first, last].filter(Boolean).join(".").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9._-]/g, "")
  const addr = touched ? local : suggested
  const valid = LOCAL_PART.test(addr)
  const name = [first.trim(), last.trim()].filter(Boolean).join(" ")
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid) { setError("Use letters, numbers, dots, dashes or underscores."); return }
    setBusy(true); setError(null)
    try {
      const r = await admin.create(addr, name, dom === nav.domain ? undefined : dom)
      if (quota !== "default") await admin.update(r.user.id, { quotaBytes: Number(quota) }).catch(() => undefined)
      onCreated(r.user.email, r.tempPassword)
    } catch (x) { setError(errText(x)); setBusy(false) }
  }
  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent className="w-[480px] gap-0 p-0 sm:max-w-[480px]">
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader className="border-b px-5 py-4">
            <SheetTitle>Add a person</SheetTitle>
            <SheetDescription>They get a mailbox, calendar, contacts and files on {dom}, and a temporary password.</SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
            <div className="grid grid-cols-2 gap-3">
              <Field><FieldLabel htmlFor="a-first">First name</FieldLabel><Input id="a-first" autoFocus value={first} onChange={(e) => setFirst(e.target.value)} required /></Field>
              <Field><FieldLabel htmlFor="a-last">Last name</FieldLabel><Input id="a-last" value={last} onChange={(e) => setLast(e.target.value)} /></Field>
            </div>
            <Field>
              <FieldLabel htmlFor="a-local">Email address</FieldLabel>
              <InputGroup>
                <InputGroupInput id="a-local" value={addr} onChange={(e) => { setTouched(true); setLocal(e.target.value.toLowerCase().replace(/\s/g, "")) }} spellCheck={false} autoComplete="off" aria-invalid={addr && !valid ? true : undefined} />
                <InputGroupAddon align="inline-end"><InputGroupText>@{dom}</InputGroupText></InputGroupAddon>
              </InputGroup>
            </Field>
            {domainList.length > 1 && (
              <Field>
                <FieldLabel htmlFor="a-domain">Domain</FieldLabel>
                <Select value={dom} onValueChange={setDom}>
                  <SelectTrigger id="a-domain" className="w-full" data-person-domain><SelectValue /></SelectTrigger>
                  <SelectContent>{domainList.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
                </Select>
              </Field>
            )}
            <Field>
              <FieldLabel htmlFor="a-quota">Storage limit</FieldLabel>
              <Select value={quota} onValueChange={setQuota}>
                <SelectTrigger id="a-quota" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Workspace default{deflt ? ` (${size(deflt)})` : ""}</SelectItem>
                  {QUOTAS.map((q) => <SelectItem key={q} value={String(q)}>{size(q)}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Password</FieldLabel>
              <FieldDescription>A 20-character temporary password is generated and shown once after you add them. Ask them to change it in Settings › Security.</FieldDescription>
            </Field>
            {error && <FieldError role="alert">{error}</FieldError>}
          </div>
          <SheetFooter className="flex-row justify-end gap-2 border-t px-5 py-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !first.trim() || !addr}>{busy ? "Adding…" : "Add person"}</Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}

/** One CSV line into cells (quotes and doubled quotes handled). */
export function splitCsvLine(l: string): string[] {
  const out: string[] = []
  let cur = "", quoted = false
  for (let i = 0; i < l.length; i++) {
    const c = l[i]!
    if (quoted) {
      if (c === '"') { if (l[i + 1] === '"') { cur += '"'; i++ } else quoted = false } else cur += c
    } else if (c === '"') quoted = true
    else if (c === ",") { out.push(cur.trim()); cur = "" } else cur += c
  }
  out.push(cur.trim())
  return out
}

interface Parsed { localPart: string; name: string; problem: string | null }

/** CSV with a header row: `name,email` (or `first,last,email` / `username`). Addresses must be on the workspace domain. */
export function parseCsv(text: string, domain: string, existing: Set<string>): Parsed[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!lines.length) return []
  const cells = lines.map(splitCsvLine)
  const head = cells[0]!.map((h) => h.toLowerCase())
  const hasHead = head.some((h) => /^(name|email|e-mail|first|first name|last|last name|username|address)$/.test(h))
  const idx = (re: RegExp) => head.findIndex((h) => re.test(h))
  const iEmail = hasHead ? idx(/^(email|e-mail|address|username)$/) : cells[0]!.findIndex((c) => c.includes("@"))
  const iName = hasHead ? idx(/^name$/) : iEmail === 0 ? 1 : 0
  const iFirst = hasHead ? idx(/^first( name)?$/) : -1
  const iLast = hasHead ? idx(/^last( name)?$/) : -1
  const seen = new Set<string>()
  return (hasHead ? cells.slice(1) : cells).filter((r) => r.some(Boolean)).map((r) => {
    const raw = (r[iEmail] ?? "").toLowerCase()
    const [local, dom] = raw.includes("@") ? raw.split("@") as [string, string] : [raw, domain]
    const name = iName >= 0 && r[iName] ? r[iName]! : [r[iFirst] ?? "", r[iLast] ?? ""].join(" ").trim()
    let problem: string | null = null
    if (dom !== domain) problem = `Not on ${domain}`
    else if (!LOCAL_PART.test(local)) problem = "Invalid address"
    else if (existing.has(`${local}@${domain}`)) problem = "Already exists"
    else if (seen.has(local)) problem = "Duplicate row"
    seen.add(local)
    return { localPart: local, name: name || local, problem }
  })
}

function ImportDialog({ nav, existing, onClose }: { nav: AdminNav; existing: AdminUser[]; onClose: () => void }) {
  const [text, setText] = useState("")
  const [results, setResults] = useState<ImportResult[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const rows = useMemo(() => parseCsv(text, nav.domain, new Set(existing.map((u) => u.email))), [text, nav.domain, existing])
  const ok = rows.filter((r) => !r.problem)
  const run = async () => {
    setBusy(true); setError(null)
    try { setResults((await admin.import(ok.map(({ localPart, name }) => ({ localPart, name })))).results) } catch (e) { setError(errText(e)) }
    setBusy(false)
  }
  const created = results?.filter((r) => r.tempPassword) ?? []
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{results ? "Import finished" : "Import people from CSV"}</DialogTitle>
          <DialogDescription>{results ? `${created.length} added. Download their temporary passwords now; they won’t be shown again.` : <>One person per line with a header row, for example <code className="font-mono text-xs">name,email</code>. Up to 100 at a time, all on {nav.domain}.</>}</DialogDescription>
        </DialogHeader>
        {!results ? <>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild><label className="cursor-pointer"><FileUp /> Choose file<input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.text().then(setText) }} /></label></Button>
            <span className="text-xs text-muted-foreground">or paste below</span>
          </div>
          <Textarea aria-label="CSV" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={`name,email\nGrace Uwase,grace@${nav.domain}`} className="font-mono text-xs" />
          {rows.length > 0 && (
            <div className="max-h-56 overflow-y-auto rounded-lg border" data-import-preview>
              <table className="w-full text-[13px]">
                <thead className="sticky top-0 border-b bg-panel text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-3 [&>th]:text-start [&>th]:font-medium"><th>Name</th><th>Address</th><th>Check</th></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={i} className="h-8 border-b last:border-b-0 [&>td]:px-3"><td>{r.name}</td><td className="font-mono text-xs">{r.localPart}@{nav.domain}</td>
                    <td>{r.problem ? <Status tone="bad">{r.problem}</Status> : <Status tone="ok">Ready</Status>}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {rows.length > 100 && <FieldError>Import at most 100 people at a time.</FieldError>}
        </> : (
          <div className="max-h-72 overflow-y-auto rounded-lg border">
            {results.map((r) => (
              <div key={r.email} className="flex h-9 items-center gap-3 border-b px-3 text-[13px] last:border-b-0">
                <span className="min-w-0 flex-1 truncate">{r.email}</span>
                {r.tempPassword ? <Status tone="ok">Added</Status> : <Status tone="bad">{r.message ?? r.status}</Status>}
              </div>
            ))}
          </div>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
        <DialogFooter>
          {!results ? <>
            <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button onClick={() => void run()} disabled={busy || !ok.length || ok.length > 100}>{busy ? "Importing…" : `Import ${ok.length} ${ok.length === 1 ? "person" : "people"}`}</Button>
          </> : <>
            {created.length > 0 && <Button variant="outline" onClick={() => download(`new-people-${nav.domain}.csv`, [["email", "temporary_password"], ...created.map((r) => [r.email, r.tempPassword!])])}><Download /> Download passwords</Button>}
            <Button onClick={onClose}>Done</Button>
          </>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
