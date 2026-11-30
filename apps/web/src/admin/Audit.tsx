// Admin › Audit log (spec §3.8): append-only trail of admin and security actions, filterable, cursor-paged, exportable.
import { Download, Search, X } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { PersonAvatar } from "@/frame/bits"
import { admin, type AuditEvent } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { CopyButton, Empty, ErrorBox, PageHeader, SkeletonRows, Status, errText } from "./ui"

const SENTENCES: Record<string, string> = {
  "user.create": "added a person", "user.delete": "deleted a person", "user.reset_password": "reset a password", "user.suspend": "suspended a person",
  "user.unsuspend": "reactivated a person", "user.sign_out": "signed a person out everywhere", "user.reset_2fa": "reset two-step sign-in", "user.update": "changed a profile or storage limit",
  "user.aliases": "changed aliases", "group.create": "created a group", "group.update": "changed a group", "group.delete": "deleted a group",
  "shared_inbox.create": "created a shared inbox", "shared_inbox.members": "changed shared inbox members", "shared_inbox.delete": "deleted a shared inbox",
  "security.two_factor_policy": "changed the two-step rule", "security.password_policy": "changed the password policy", "session.revoke": "signed out a session",
  "storage.default_quota": "changed the default storage", "storage.apply_default": "applied the default storage",
  "account.password_change": "changed their password", "account.2fa_enable": "turned on two-step sign-in", "account.2fa_disable": "turned off two-step sign-in",
  "account.recovery_codes": "made new recovery codes", "account.recovery_code_used": "signed in with a recovery code", "account.session_revoke": "signed out a session",
  "account.sessions_revoke_others": "signed out other sessions", "account.app_password_create": "created an app password", "account.app_password_delete": "deleted an app password",
}
const RANGES: [string, string, number][] = [["24h", "Last 24 hours", 86400], ["7d", "Last 7 days", 7 * 86400], ["30d", "Last 30 days", 30 * 86400], ["all", "All time", 0]]

const fmt = (iso: string, utc: boolean) => utc ? iso.replace("T", " ").replace("Z", " UTC") : new Date(iso).toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false })

export function AuditPage({ nav: _nav }: { nav: AdminNav }) {
  const [events, setEvents] = useState<AuditEvent[] | null>(null)
  const [actions, setActions] = useState<string[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [range, setRange] = useState("30d")
  const [actor, setActor] = useState("")
  const [target, setTarget] = useState("")
  const [action, setAction] = useState("all")
  const [utc, setUtc] = useState(false)
  const [open, setOpen] = useState<AuditEvent | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const query = useCallback((before?: number) => {
    const secs = RANGES.find((r) => r[0] === range)![2]
    return admin.audit({ actor: actor.trim(), target: target.trim(), action: action === "all" ? undefined : action, from: secs ? Math.floor(Date.now() / 1000) - secs : undefined, before, limit: 100 })
  }, [range, actor, target, action])
  const load = useCallback(() => {
    setError(null)
    query().then((r) => { setEvents(r.events); setActions(r.actions); setNext(r.nextBefore) }).catch((e) => setError(errText(e)))
  }, [query])
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])
  const more = () => { if (!next) return; setLoadingMore(true); query(next).then((r) => { setEvents((e) => [...(e ?? []), ...r.events]); setNext(r.nextBefore) }).catch((e) => setError(errText(e))).finally(() => setLoadingMore(false)) }
  const exportCsv = () => {
    const rows = [["time_utc", "actor", "action", "target", "result", "ip"], ...(events ?? []).map((e) => [e.at, e.actor, e.action, e.target, e.result, e.ip])]
    const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
    const a = document.createElement("a")
    a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(esc).join(",")).join("\n") + "\n"], { type: "text/csv" }))
    a.download = "audit-log.csv"; a.click()
  }
  const groups = Array.from(new Set(actions.map((a) => a.split(".")[0]!)))
  const chips = [actor && { l: `Actor: ${actor}`, c: () => setActor("") }, target && { l: `Target: ${target}`, c: () => setTarget("") }, action !== "all" && { l: `Event: ${action}`, c: () => setAction("all") }].filter(Boolean) as { l: string; c: () => void }[]

  return (
    <div data-admin-page="audit">
      <PageHeader title="Audit log" subtitle="Every admin and account-security action, newest first. Entries can’t be edited or deleted."
        actions={<Button variant="outline" onClick={exportCsv} disabled={!events?.length}><Download /> Export CSV</Button>} />
      <div className="flex flex-col gap-3 px-6 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={range} onValueChange={setRange}><SelectTrigger className="h-8 w-36" aria-label="Date range"><SelectValue /></SelectTrigger>
            <SelectContent>{RANGES.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select>
          <InputGroup className="h-8 w-56"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={actor} onChange={(e) => setActor(e.target.value)} placeholder="Actor" aria-label="Filter by actor" /></InputGroup>
          <Select value={action} onValueChange={setAction}><SelectTrigger className="h-8 w-56" aria-label="Event type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All events</SelectItem>
              {groups.map((g) => <SelectItem key={g} value={g}>All {g.replace("_", " ")} events</SelectItem>)}
              {actions.map((a) => <SelectItem key={a} value={a}><span className="font-mono text-xs">{a}</span></SelectItem>)}
            </SelectContent></Select>
          <InputGroup className="h-8 w-56"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target" aria-label="Filter by target" /></InputGroup>
          <span className="ms-auto flex items-center gap-2"><Switch id="a-utc" checked={utc} onCheckedChange={setUtc} /><Label htmlFor="a-utc" className="text-xs font-normal text-muted-foreground">UTC</Label></span>
        </div>
        {chips.length > 0 && <div className="flex flex-wrap gap-2">{chips.map((c) => (
          <span key={c.l} className="inline-flex h-7 items-center gap-1 rounded-md border bg-card ps-2 pe-1 text-xs">{c.l}<button type="button" onClick={c.c} aria-label={`Remove ${c.l}`} className="rounded p-0.5 hover:bg-panel-2"><X className="size-3" /></button></span>
        ))}</div>}
        {error && <ErrorBox message={error} onRetry={load} />}
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="audit w-full min-w-[900px] text-[13px]">
            <thead className="border-b bg-panel/60 text-xs text-muted-foreground"><tr className="h-9 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th className="w-44">Time</th><th className="w-56">Actor</th><th>Event</th><th className="w-64">Target</th><th className="w-28">IP</th><th className="w-28">Result</th></tr></thead>
            <tbody>
              {events === null ? <tr><td colSpan={6}><SkeletonRows /></td></tr> : events.length === 0 ? <tr><td colSpan={6}><Empty>No events match these filters.</Empty></td></tr> : events.map((e) => (
                <tr key={e.id} onClick={() => setOpen(e)} className="h-11 cursor-pointer border-b last:border-b-0 hover:bg-panel/60 [&>td]:px-4" data-action={e.action}>
                  <td className="font-mono text-xs whitespace-nowrap text-muted-foreground">{fmt(e.at, utc)}</td>
                  <td><span className="flex items-center gap-2"><PersonAvatar name={e.actor} email={e.actor} size={20} /><span className="truncate">{e.actor}</span></span></td>
                  <td className="max-w-0"><button type="button" className="block w-full truncate text-start outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={(x) => { x.stopPropagation(); setOpen(e) }} title={SENTENCES[e.action]}><code className="font-mono text-xs">{e.action}</code> <span className="text-muted-foreground">{SENTENCES[e.action] ?? ""}</span></button></td>
                  <td className="max-w-0"><span className="block truncate" title={e.target}>{e.target}</span></td>
                  <td className="font-mono text-xs">{e.ip || "—"}</td>
                  <td>{e.result === "ok" ? <Status tone="ok">Success</Status> : <Status tone="bad">{e.result.replace(/_/g, " ")}</Status>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && <div className="border-t px-4 py-2"><Button variant="ghost" size="sm" onClick={more} disabled={loadingMore}>{loadingMore ? "Loading…" : "Load older events"}</Button></div>}
        </div>
      </div>
      <Sheet open={Boolean(open)} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-[420px] gap-0 p-0 sm:max-w-[420px]">
          {open && <>
            <SheetHeader className="border-b px-5 py-4">
              <SheetTitle className="font-mono text-sm">{open.action}</SheetTitle>
              <SheetDescription>{open.actor} {SENTENCES[open.action] ?? open.action}{open.target ? ` · ${open.target}` : ""}</SheetDescription>
            </SheetHeader>
            <div className="flex flex-col gap-3 p-5">
              <div className="flex items-center justify-between"><span className="text-xs font-semibold tracking-[0.06em] text-muted-foreground uppercase">Event</span><CopyButton text={JSON.stringify(open, null, 2)} label="Copy JSON" withText /></div>
              <pre className="overflow-x-auto rounded-lg border bg-panel p-3 font-mono text-xs leading-5">{JSON.stringify(open, null, 2)}</pre>
            </div>
          </>}
        </SheetContent>
      </Sheet>
    </div>
  )
}
