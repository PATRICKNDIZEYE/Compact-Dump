// Admin › People › person (spec §3.3): header with actions, 200px sub-nav, profile, aliases, groups, security, storage.
import { ArrowLeft, KeyRound, LogOut, MoreHorizontal, Plus, ShieldOff, Trash2, UserCheck, UserX, X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { PersonAvatar } from "@/frame/bits"
import { admin, LOCAL_PART, type UserDetail } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { QUOTAS } from "./People"
import { Chip, Confirm, ConfirmTyped, CopyButton, Empty, ErrorBox, Meter, Mono, Panel, Row, SecretDialog, Status, ago, device, errText, size, stamp } from "./ui"
import { workspace } from "@/signup/api"

type Tab = "profile" | "aliases" | "groups" | "security" | "storage"
const TABS: [Tab, string][] = [["profile", "Profile"], ["aliases", "Aliases"], ["groups", "Groups"], ["security", "Security"], ["storage", "Storage"]]

export function UserPage({ nav, id }: { nav: AdminNav; id: string }) {
  const [u, setU] = useState<UserDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>("profile")
  const [secret, setSecret] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<null | "delete" | "suspend" | "reset2fa">(null)
  const load = useCallback(() => { setError(null); admin.user(id).then(setU).catch((e) => setError(errText(e))) }, [id])
  useEffect(() => { load() }, [load])

  const act = async (label: string, fn: () => Promise<unknown>) => {
    try { await fn(); nav.notify(label); load() } catch (e) { nav.notify(errText(e)) }
  }
  if (error) return <div className="p-6"><ErrorBox message={error} onRetry={load} /></div>
  const suspended = u?.status === "suspended"

  return (
    <div data-admin-page="user">
      <div className="sticky top-0 z-10 border-b bg-background px-6 py-4">
        <button type="button" onClick={() => nav.go("people")} className="mb-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> People</button>
        {!u ? <Skeleton className="h-10 w-80" /> : (
          <div className="flex flex-wrap items-center gap-3">
            <PersonAvatar name={u.name} email={u.email} size={40} />
            <div className="min-w-0 flex-1">
              <h1 className="flex flex-wrap items-center gap-2 text-xl leading-7 font-semibold tracking-[-0.02em]">{u.name}
                {u.isYou && <Chip>You</Chip>}<Chip className="capitalize">{u.role}</Chip>
                {suspended ? <Status tone="bad" className="text-xs">Suspended</Status> : <Status tone="ok" className="text-xs">Active</Status>}
              </h1>
              <p className="flex items-center gap-1 text-[13px] text-muted-foreground">{u.email}<CopyButton text={u.email} label="Copy address" /></p>
            </div>
            <Button variant="outline" onClick={() => void admin.reset(u.id).then((r) => setSecret(r.tempPassword)).catch((e) => nav.notify(errText(e)))}><KeyRound /> Reset password</Button>
            {!u.isYou && (suspended
              ? <Button variant="outline" onClick={() => void act("Reactivated", () => admin.unsuspend(u.id))}><UserCheck /> Reactivate</Button>
              : <Button variant="outline" onClick={() => setConfirm("suspend")} data-suspend><UserX /> Suspend</Button>)}
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="More actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={() => void act("Signed out everywhere", () => admin.signOut(u.id))}><LogOut /> Sign out everywhere</DropdownMenuItem>
                {u.twoFactor && <DropdownMenuItem onSelect={() => setConfirm("reset2fa")}><ShieldOff /> Reset two-step sign-in</DropdownMenuItem>}
                {!u.isYou && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => setConfirm("delete")}><Trash2 /> Delete person</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      <div className="flex gap-6 px-6 pt-5">
        <nav aria-label="Person sections" className="flex w-[200px] shrink-0 flex-col max-md:hidden">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
              className={cn("relative flex h-8 items-center rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === k ? "bg-panel text-foreground" : "text-ink-2 hover:bg-panel hover:text-foreground")}>
              {tab === k && <span className="absolute inset-y-1.5 start-0 w-0.5 rounded-full bg-brand" aria-hidden="true" />}{label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-1">
          {!u ? <Skeleton className="h-48" /> : (
            <div className="flex max-w-[760px] flex-col gap-5">
              <select aria-label="Section" value={tab} onChange={(e) => setTab(e.target.value as Tab)} className="h-8 rounded-md border bg-background px-2 text-[13px] md:hidden">
                {TABS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              {tab === "profile" && <Profile u={u} nav={nav} onSaved={load} onDelete={() => setConfirm("delete")} onSuspend={() => setConfirm("suspend")} />}
              {tab === "aliases" && <Aliases u={u} nav={nav} onSaved={load} />}
              {tab === "groups" && <Groups u={u} nav={nav} />}
              {tab === "security" && <Security u={u} nav={nav} reload={load} onReset2fa={() => setConfirm("reset2fa")} />}
              {tab === "storage" && <Storage u={u} nav={nav} onSaved={load} />}
            </div>
          )}
        </div>
      </div>

      {secret && u && <SecretDialog title="Password reset" secret={secret} onDone={() => setSecret(null)}
        description={<>Share this temporary password with <b className="text-foreground">{u.email}</b> through a channel you trust. Their other sessions were signed out.</>} />}
      {confirm === "delete" && u && <ConfirmTyped title={`Delete ${u.email}?`} value={u.email} action="Delete permanently" onClose={() => setConfirm(null)}
        description="Their mailbox and all mail, contacts, calendars and files are permanently deleted. This can’t be undone."
        onConfirm={async () => { await admin.remove(u.id, u.email); nav.notify(`${u.email} deleted`); nav.go("people") }} />}
      {confirm === "suspend" && u && <Confirm title={`Suspend ${u.name}?`} action="Suspend" destructive onClose={() => setConfirm(null)}
        description="They’re signed out everywhere and can’t sign in on the web or in mail apps (their password and app passwords stop working). Mail keeps arriving. You can reactivate them at any time."
        onConfirm={async () => { await admin.suspend(u.id); setConfirm(null); nav.notify(`${u.email} suspended`); load() }} />}
      {confirm === "reset2fa" && u && <Confirm title="Reset two-step sign-in?" action="Reset" onClose={() => setConfirm(null)}
        description={`Use this when ${u.name} has lost their authenticator. Their codes and recovery codes stop working and they’re signed out.${u.twoFactorRequired ? " Your policy requires two-step sign-in, so they’ll set it up again at their next sign-in." : ""}`}
        onConfirm={async () => { await admin.resetTwoFactor(u.id); setConfirm(null); nav.notify("Two-step sign-in reset"); load() }} />}
    </div>
  )
}

function SaveBar({ dirty, busy, onSave, onCancel }: { dirty: boolean; busy: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <>
      <span className="text-xs text-muted-foreground">{dirty ? "Unsaved changes" : ""}</span>
      <Button variant="outline" size="sm" className="ms-auto" disabled={!dirty || busy} onClick={onCancel}>Cancel</Button>
      <Button size="sm" disabled={!dirty || busy} onClick={onSave}>{busy ? "Saving…" : "Save"}</Button>
    </>
  )
}

function Profile({ u, nav, onSaved, onDelete, onSuspend }: { u: UserDetail; nav: AdminNav; onSaved: () => void; onDelete: () => void; onSuspend: () => void }) {
  const [name, setName] = useState(u.name)
  const [busy, setBusy] = useState(false)
  const save = async () => { setBusy(true); try { await admin.update(u.id, { name: name.trim() }); nav.notify("Profile saved"); onSaved() } catch (e) { nav.notify(errText(e)) } setBusy(false) }
  return <>
    <Panel title="Profile" footer={<SaveBar dirty={name.trim() !== u.name && Boolean(name.trim())} busy={busy} onSave={() => void save()} onCancel={() => setName(u.name)} />}>
      <Row label="Display name" help="Shown to people they email and in the directory." htmlFor="u-name"><Input id="u-name" className="w-72" value={name} onChange={(e) => setName(e.target.value)} maxLength={128} /></Row>
      <Row label="Email address"><Mono className="text-[13px]">{u.email}</Mono></Row>
      <Row label="Role" help={u.role === "owner" ? "The owner created the workspace and can change everything." : "Admins manage people, domains and security for the whole workspace."}>
        <span className="flex items-center gap-3 text-[13px]"><span className="capitalize" data-role={u.role}>{u.role}</span>
          {!u.isYou && u.role !== "owner" && <Button variant="outline" size="sm" disabled={busy} data-role-toggle
            onClick={async () => { setBusy(true); try { await workspace.setRole(u.id, u.role === "admin" ? "member" : "admin"); nav.notify(u.role === "admin" ? "No longer an admin" : "Now an admin"); onSaved() } catch (e) { nav.notify(errText(e)) } setBusy(false) }}>
            {u.role === "admin" ? "Remove admin role" : "Make admin"}</Button>}
        </span>
      </Row>
      <Row label="Created"><span className="text-[13px] text-muted-foreground">{u.createdAt ? new Date(u.createdAt).toLocaleDateString([], { dateStyle: "medium" }) : "—"}</span></Row>
    </Panel>
    {!u.isYou && (
      <section className="rounded-lg border border-destructive/40">
        <header className="border-b border-destructive/40 px-4 py-2.5 text-[13px] font-semibold">Danger zone</header>
        {u.status === "active" && <Row label="Suspend" help="Block every way of signing in. Mail keeps arriving."><Button variant="outline" size="sm" className="text-destructive" onClick={onSuspend}>Suspend</Button></Row>}
        <Row label="Delete person" help="Permanently delete their mailbox and everything in it."><Button variant="outline" size="sm" className="text-destructive" onClick={onDelete}>Delete…</Button></Row>
      </section>
    )}
  </>
}

function Aliases({ u, nav, onSaved }: { u: UserDetail; nav: AdminNav; onSaved: () => void }) {
  const [list, setList] = useState(u.aliases)
  const [add, setAdd] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = list.join() !== u.aliases.join()
  const push = () => {
    const l = add.trim().toLowerCase()
    if (!LOCAL_PART.test(l)) { setError("Use letters, numbers, dots, dashes or underscores."); return }
    const full = `${l}@${nav.domain}`
    if (!list.includes(full)) setList([...list, full])
    setAdd(""); setError(null)
  }
  const save = async () => { setBusy(true); setError(null); try { await admin.aliases(u.id, list); nav.notify("Aliases saved"); onSaved() } catch (e) { setError(errText(e)) } setBusy(false) }
  return (
    <Panel title="Aliases" action={<span className="text-xs text-muted-foreground">{list.length} of 20</span>}
      footer={<SaveBar dirty={dirty} busy={busy} onSave={() => void save()} onCancel={() => { setList(u.aliases); setError(null) }} />}>
      <p className="border-b px-4 py-3 text-[13px] text-muted-foreground">Mail sent to an alias arrives in {u.name}’s inbox. Aliases are extra addresses, not separate mailboxes.</p>
      <ul data-aliases>
        <li className="flex h-10 items-center gap-2 border-b px-4 text-[13px]"><Mono className="flex-1 text-[13px]">{u.email}</Mono><Chip>Primary</Chip></li>
        {list.map((a) => (
          <li key={a} className="flex h-10 items-center gap-2 border-b px-4 text-[13px]">
            <Mono className="flex-1 text-[13px]">{a}</Mono>
            <Button variant="ghost" size="icon-xs" aria-label={`Remove ${a}`} onClick={() => setList(list.filter((x) => x !== a))}><X /></Button>
          </li>
        ))}
      </ul>
      <form className="flex items-center gap-2 px-4 py-3" onSubmit={(e) => { e.preventDefault(); push() }}>
        <InputGroup className="w-80">
          <InputGroupInput aria-label="New alias" placeholder="sales" value={add} onChange={(e) => setAdd(e.target.value.replace(/\s/g, ""))} spellCheck={false} />
          <InputGroupAddon align="inline-end"><InputGroupText>@{nav.domain}</InputGroupText></InputGroupAddon>
        </InputGroup>
        <Button type="submit" variant="outline" size="sm" disabled={!add}><Plus /> Add alias</Button>
        {error && <span role="alert" className="text-xs text-destructive">{error}</span>}
      </form>
    </Panel>
  )
}

function Groups({ u, nav }: { u: UserDetail; nav: AdminNav }) {
  return <>
    <Panel title="Groups" action={<Button variant="link" size="sm" className="h-auto px-0" onClick={() => nav.go("groups")}>Manage groups</Button>}>
      {u.groups.length === 0 ? <Empty>Not in any group.</Empty> : u.groups.map((g) => (
        <button key={g.id} type="button" onClick={() => nav.go("groups", g.id)} className="flex h-11 w-full items-center gap-3 border-b px-4 text-start text-[13px] last:border-b-0 hover:bg-panel/60">
          <span className="font-medium">{g.name}</span><Mono className="text-muted-foreground">{g.email}</Mono><span className="ms-auto text-xs text-muted-foreground">{g.members.length} members</span>
        </button>
      ))}
    </Panel>
    <Panel title="Shared inboxes" action={<Button variant="link" size="sm" className="h-auto px-0" onClick={() => nav.go("shared")}>Manage shared inboxes</Button>}>
      {u.sharedInboxes.length === 0 ? <Empty>No shared inboxes.</Empty> : u.sharedInboxes.map((g) => (
        <div key={g.id} className="flex h-11 items-center gap-3 border-b px-4 text-[13px] last:border-b-0"><span className="font-medium">{g.name}</span><Mono className="text-muted-foreground">{g.email}</Mono></div>
      ))}
    </Panel>
  </>
}

function Security({ u, nav, reload, onReset2fa }: { u: UserDetail; nav: AdminNav; reload: () => void; onReset2fa: () => void }) {
  return <>
    <Panel title="Two-step sign-in">
      <Row label={u.twoFactor ? "On" : "Off"} help={u.twoFactor ? "Signs in with a password and a code from an authenticator app." : u.twoFactorRequired ? "Required by your policy: they’ll set it up at their next sign-in." : "Only their password protects this account."}>
        {u.twoFactor ? <Button variant="outline" size="sm" onClick={onReset2fa}>Reset</Button> : u.twoFactorRequired ? <Status tone="warn">Pending setup</Status> : <Button variant="link" size="sm" className="px-0" onClick={() => nav.go("security")}>Require it</Button>}
      </Row>
    </Panel>
    <Panel title={`Active sessions`} action={<span className="text-xs text-muted-foreground">{u.sessions.length}</span>}>
      {u.sessions.length === 0 ? <Empty>Not signed in on the web anywhere.</Empty> : u.sessions.map((s) => (
        <div key={s.id} className="flex min-h-12 items-center gap-3 border-b px-4 py-2 text-[13px] last:border-b-0">
          <div className="min-w-0 flex-1"><div className="font-medium">{device(s.agent)}</div><div className="text-xs text-muted-foreground"><span className="font-mono">{s.ip || "unknown IP"}</span> · signed in {ago(s.createdAt)} · last seen {ago(s.lastSeen)}</div></div>
          <Button variant="ghost" size="sm" onClick={() => void admin.revokeSession(s.id).then(() => { nav.notify("Session signed out"); reload() }).catch((e) => nav.notify(errText(e)))}>Sign out</Button>
        </div>
      ))}
    </Panel>
    <Panel title="Recent sign-ins" action={<Button variant="link" size="sm" className="h-auto px-0" onClick={() => nav.go("security")}>All sign-ins</Button>}>
      {u.signins.length === 0 ? <Empty>No web sign-ins recorded yet.</Empty> : (
        <table className="w-full text-[13px]"><tbody>
          {u.signins.slice(0, 10).map((s, i) => (
            <tr key={i} className="h-9 border-b last:border-b-0 [&>td]:px-4">
              <td className="font-mono text-xs text-muted-foreground">{stamp(s.at)}</td><td><SigninResult r={s.result} /></td><td className="font-mono text-xs">{s.ip}</td><td className="text-muted-foreground">{device(s.agent)}</td>
            </tr>
          ))}
        </tbody></table>
      )}
    </Panel>
  </>
}

export function SigninResult({ r }: { r: string }) {
  const map: Record<string, [string, "ok" | "bad" | "warn" | "pending"]> = {
    ok: ["Signed in", "ok"], password_ok: ["Password OK, code pending", "pending"], invalid_credentials: ["Wrong password", "bad"],
    invalid_code: ["Wrong code", "bad"], code_used: ["Code reused", "bad"], suspended: ["Blocked: suspended", "bad"], secret_key_missing: ["Server error", "warn"],
  }
  // Single sign-on refusals are recorded as sso_<reason>.
  if (r === "sso_required") return <Status tone="bad">Blocked: SSO only</Status>
  if (r.startsWith("sso_")) return <Status tone="bad">{`SSO refused: ${r.slice(4).replace(/_/g, " ")}`}</Status>
  const [label, tone] = map[r] ?? [r, "warn"]
  return <Status tone={tone}>{label}</Status>
}

function Storage({ u, nav, onSaved }: { u: UserDetail; nav: AdminNav; onSaved: () => void }) {
  const init = u.quotaBytes ? String(u.quotaBytes) : "none"
  const [q, setQ] = useState(init)
  const [busy, setBusy] = useState(false)
  const options = Array.from(new Set([...QUOTAS, ...(u.quotaBytes ? [u.quotaBytes] : [])])).sort((a, b) => a - b)
  const save = async () => { setBusy(true); try { await admin.update(u.id, { quotaBytes: q === "none" ? null : Number(q) }); nav.notify("Storage limit saved"); onSaved() } catch (e) { nav.notify(errText(e)) } setBusy(false) }
  return (
    <Panel title="Storage" footer={<SaveBar dirty={q !== init} busy={busy} onSave={() => void save()} onCancel={() => setQ(init)} />}>
      <div className="flex flex-col gap-2 border-b px-4 py-4">
        <div className="flex items-baseline gap-2"><span className="text-2xl font-normal tracking-[-0.03em] tabular-nums">{size(u.usedBytes ?? 0)}</span><span className="text-[13px] text-muted-foreground">used {u.quotaBytes ? `of ${size(u.quotaBytes)}` : "· no limit"}</span></div>
        {u.quotaBytes ? <Meter used={u.usedBytes ?? 0} total={u.quotaBytes} label="Storage used" /> : null}
        <p className="text-xs text-muted-foreground">Mail, contacts, calendars and files all count toward this limit.</p>
      </div>
      <Row label="Storage limit" help="When it’s full, new mail is refused until they free up space." htmlFor="u-quota">
        <Select value={q} onValueChange={setQ}>
          <SelectTrigger id="u-quota" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent>
            {options.map((o) => <SelectItem key={o} value={String(o)}>{size(o)}</SelectItem>)}
            <SelectItem value="none">No limit</SelectItem>
          </SelectContent>
        </Select>
      </Row>
    </Panel>
  )
}
