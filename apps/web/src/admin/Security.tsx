// Admin › Security (spec §3.7): two-step policy, password policy, web sessions, sign-in activity.
import { Lock, RotateCw, Search } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { admin, type SecurityPolicy, type SessionRow, type SignInRow, type TwoFactorPolicy } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { SigninResult } from "./UserDetail"
import { SingleSignOn } from "./sso/SingleSignOn"
import { Chip, Empty, ErrorBox, PageHeader, Panel, Row, SkeletonRows, Status, ago, device, errText, stamp } from "./ui"

type Tab = "auth" | "password" | "sso" | "sessions" | "activity"
const TABS: [Tab, string][] = [["auth", "Two-step sign-in"], ["password", "Password policy"], ["sso", "Single sign-on"], ["sessions", "Sessions"], ["activity", "Sign-in activity"]]

export function SecurityPage({ nav }: { nav: AdminNav }) {
  const [tab, setTab] = useState<Tab>("auth")
  const [policy, setPolicy] = useState<SecurityPolicy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => { setError(null); admin.security().then(setPolicy).catch((e) => setError(errText(e))) }, [])
  useEffect(() => { load() }, [load])
  const save = async (patch: { twoFactor?: TwoFactorPolicy; minPasswordLength?: number }, msg: string) => {
    try { setPolicy(await admin.setSecurity(patch)); nav.notify(msg) } catch (e) { nav.notify(errText(e)) }
  }
  return (
    <div data-admin-page="security">
      <PageHeader title="Security" subtitle="How people sign in, and who is signed in now." />
      <div className="flex gap-6 px-6 pt-5">
        <nav aria-label="Security sections" className="flex w-[200px] shrink-0 flex-col max-md:hidden">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)} aria-current={tab === k ? "page" : undefined}
              className={cn("relative flex h-8 items-center rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === k ? "bg-panel text-foreground" : "text-ink-2 hover:bg-panel hover:text-foreground")}>
              {tab === k && <span className="absolute inset-y-1.5 start-0 w-0.5 rounded-full bg-brand" aria-hidden="true" />}{label}
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          {error && <ErrorBox message={error} onRetry={load} />}
          {tab === "auth" && <Auth policy={policy} nav={nav} onSave={save} />}
          {tab === "password" && <PasswordPolicy policy={policy} onSave={save} />}
          {tab === "sso" && <SingleSignOn nav={nav} />}
          {tab === "sessions" && <Sessions nav={nav} />}
          {tab === "activity" && <Activity />}
        </div>
      </div>
    </div>
  )
}

function Rail({ children }: { children: React.ReactNode }) {
  return <aside className="hidden w-[280px] shrink-0 flex-col gap-3 text-[13px] xl:flex">{children}</aside>
}

function Auth({ policy, nav, onSave }: { policy: SecurityPolicy | null; nav: AdminNav; onSave: (p: { twoFactor: TwoFactorPolicy }, m: string) => Promise<void> }) {
  if (!policy) return <Skeleton className="h-60" />
  const opts: [TwoFactorPolicy, string, string][] = [["off", "Off", "People choose for themselves"], ["admins", "Admins", "Required for workspace admins"], ["everyone", "Everyone", "Required for every person"]]
  const using = policy.people - policy.withoutTwoFactor.length
  return (
    <div className="flex gap-6">
      <div className="flex max-w-[720px] min-w-0 flex-1 flex-col gap-5">
        <Panel title="Require two-step sign-in">
          <div className="flex flex-col gap-3 px-4 py-4">
            <p className="text-[13px] text-muted-foreground">After their password, people enter a 6-digit code from an authenticator app. When it’s required and someone hasn’t set it up, Compact walks them through it at their next sign-in.</p>
            <div role="radiogroup" aria-label="Two-step sign-in requirement" className="inline-flex w-fit rounded-lg border bg-panel p-0.5" data-policy>
              {opts.map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={policy.twoFactor === v} disabled={!policy.available && v !== "off"}
                  onClick={() => policy.twoFactor !== v && void onSave({ twoFactor: v }, `Two-step sign-in: ${label.toLowerCase()}`)}
                  className={cn("h-8 min-w-24 rounded-md px-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40", policy.twoFactor === v ? "border bg-background text-foreground" : "text-ink-2 hover:text-foreground")}>{label}</button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{opts.find((o) => o[0] === policy.twoFactor)![2]}. Changes apply at each person’s next sign-in; current sessions continue.</p>
            {!policy.available && <p className="text-xs text-destructive">Two-step sign-in needs FLLARE_SECRET_KEY on the server. Ask whoever runs Compact to set it.</p>}
          </div>
          <Row label="Methods" help="Authenticator apps (TOTP) and single-use recovery codes. Passkeys and security keys aren’t available yet."><Chip>Authenticator app</Chip><Chip>Recovery codes</Chip></Row>
          <Row label="Mail apps" help={policy.protectsMailApps ? "With two-step on, a person’s password no longer works in mail apps (IMAP and SMTP); they create app passwords in Settings." : "This server doesn’t restrict passwords in mail apps yet (FLLARE_GATEWAY_EGRESS is not set), so two-step sign-in protects web sign-in only."}>
            {policy.protectsMailApps ? <Status tone="ok">Protected</Status> : <Status tone="warn">Web only</Status>}
          </Row>
        </Panel>
        <Panel title="People without two-step sign-in" action={<span className="text-xs text-muted-foreground tabular-nums">{policy.withoutTwoFactor.length}</span>}>
          {policy.withoutTwoFactor.length === 0 ? <Empty>Everyone uses two-step sign-in.</Empty> : (
            <ul data-without>{policy.withoutTwoFactor.map((e) => (
              <li key={e} className="flex h-10 items-center gap-2 border-b px-4 text-[13px] last:border-b-0">
                <span className="flex-1">{e}</span>
                {policy.adminsWithoutTwoFactor.includes(e) && <Chip>Admin</Chip>}
                {(policy.twoFactor === "everyone" || (policy.twoFactor === "admins" && policy.adminsWithoutTwoFactor.includes(e))) && <Status tone="warn">Asked at next sign-in</Status>}
              </li>
            ))}</ul>
          )}
        </Panel>
      </div>
      <Rail>
        <div className="rounded-lg border bg-panel p-4">
          <div className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Adoption</div>
          <div className="mt-2 text-[28px] leading-8 tracking-[-0.03em] tabular-nums">{using}<span className="text-base text-muted-foreground"> / {policy.people}</span></div>
          <p className="mt-1 text-xs text-muted-foreground">people sign in with a second step.</p>
        </div>
        <div className="rounded-lg border p-4 text-xs text-muted-foreground">
          <p className="mb-1 font-medium text-foreground">Lost phone?</p>
          Open the person in <button type="button" className="text-brand underline-offset-2 hover:underline" onClick={() => nav.go("people")}>People</button> and choose <i>Reset two-step sign-in</i>. Every change here is written to the audit log.
        </div>
      </Rail>
    </div>
  )
}

function PasswordPolicy({ policy, onSave }: { policy: SecurityPolicy | null; onSave: (p: { minPasswordLength: number }, m: string) => Promise<void> }) {
  const [n, setN] = useState<string>("")
  useEffect(() => { if (policy) setN(String(policy.minPasswordLength)) }, [policy])
  if (!policy) return <Skeleton className="h-40" />
  const v = Number(n)
  const valid = Number.isInteger(v) && v >= 8 && v <= 128
  const dirty = v !== policy.minPasswordLength
  return (
    <div className="flex max-w-[720px] flex-col gap-5">
      <Panel title="Password policy" footer={<>
        <span className="text-xs text-muted-foreground">{dirty ? "Unsaved changes" : ""}</span>
        <Button variant="outline" size="sm" className="ms-auto" disabled={!dirty} onClick={() => setN(String(policy.minPasswordLength))}>Cancel</Button>
        <Button size="sm" disabled={!dirty || !valid} onClick={() => void onSave({ minPasswordLength: v }, "Password policy saved")}>Save</Button>
      </>}>
        <Row label="Minimum length" help="Between 8 and 128 characters. Applies when people change their password." htmlFor="p-min">
          <Input id="p-min" type="number" min={8} max={128} value={n} onChange={(e) => setN(e.target.value)} className="w-24 text-end tabular-nums" aria-invalid={!valid || undefined} />
          <span className="text-[13px] text-muted-foreground">characters</span>
        </Row>
        <Row label="Temporary passwords" help="Passwords you create or reset are 20 random characters and are shown to you once."><Status tone="ok">Always strong</Status></Row>
        <Row label="Failed sign-in lockout" help="After repeated wrong passwords or codes from one address, sign-in pauses for 10 minutes."><Status tone="ok">On</Status></Row>
      </Panel>
      <div className="rounded-lg border bg-panel px-4 py-3 text-[13px]">
        <span className="flex items-center gap-2 font-medium"><Lock className="size-3.5" aria-hidden="true" />What people see</span>
        <p className="mt-1 text-muted-foreground">“Use at least {valid ? v : policy.minPasswordLength} characters.” Longer passphrases are encouraged; there are no composition rules or forced expiry, following current NIST guidance.</p>
      </div>
    </div>
  )
}

function Sessions({ nav }: { nav: AdminNav }) {
  const [rows, setRows] = useState<SessionRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => { setError(null); admin.sessions().then(setRows).catch((e) => setError(errText(e))) }, [])
  useEffect(() => { load() }, [load])
  return (
    <Panel title="Active web sessions" action={<Button variant="ghost" size="sm" onClick={load}><RotateCw /> Refresh</Button>}>
      {error ? <div className="p-4"><ErrorBox message={error} onRetry={load} /></div> : !rows ? <SkeletonRows n={3} /> : rows.length === 0 ? <Empty>No one is signed in.</Empty> : (
        <table className="w-full text-[13px]" data-sessions>
          <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Person</th><th>Device</th><th>IP address</th><th>Signed in</th><th>Last seen</th><th className="w-24"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{rows.map((s) => (
            <tr key={s.id} className="h-11 border-b last:border-b-0 [&>td]:px-4">
              <td>{s.email}{s.current && <Chip className="ms-2">This session</Chip>}</td><td>{device(s.agent)}</td><td className="font-mono text-xs">{s.ip || "—"}</td>
              <td className="text-muted-foreground">{ago(s.createdAt)}</td><td className="text-muted-foreground">{ago(s.lastSeen)}</td>
              <td className="text-end">{!s.current && <Button variant="ghost" size="sm" onClick={() => void admin.revokeSession(s.id).then(() => { nav.notify("Session signed out"); load() }).catch((e) => nav.notify(errText(e)))}>Sign out</Button>}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">Sessions end after 8 hours without use, or 7 days after sign-in, whichever comes first.</p>
    </Panel>
  )
}

function Activity() {
  const [rows, setRows] = useState<SignInRow[] | null>(null)
  const [days, setDays] = useState("30")
  const [q, setQ] = useState("")
  const [result, setResult] = useState("all")
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => { setError(null); setRows(null); admin.signins({ days: Number(days) }).then(setRows).catch((e) => setError(errText(e))) }, [days])
  useEffect(() => { load() }, [load])
  const shown = useMemo(() => (rows ?? []).filter((r) => (!q || r.email.includes(q.toLowerCase()) || r.ip.includes(q)) && (result === "all" || (result === "ok" ? r.result === "ok" : r.result !== "ok" && r.result !== "password_ok"))), [rows, q, result])
  return (
    <Panel title="Sign-in activity" action={<span className="text-xs text-muted-foreground tabular-nums">{shown.length} events</span>}>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        <InputGroup className="h-8 w-64"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Person or IP address" aria-label="Filter sign-ins" /></InputGroup>
        <Select value={result} onValueChange={setResult}><SelectTrigger className="h-8 w-36" aria-label="Result"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">All results</SelectItem><SelectItem value="ok">Successful</SelectItem><SelectItem value="failed">Failed</SelectItem></SelectContent></Select>
        <Select value={days} onValueChange={setDays}><SelectTrigger className="h-8 w-36" aria-label="Period"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="1">Last 24 hours</SelectItem><SelectItem value="7">Last 7 days</SelectItem><SelectItem value="30">Last 30 days</SelectItem><SelectItem value="90">Last 90 days</SelectItem></SelectContent></Select>
      </div>
      {error ? <div className="p-4"><ErrorBox message={error} onRetry={load} /></div> : !rows ? <SkeletonRows /> : shown.length === 0 ? <Empty>No sign-ins in this period.</Empty> : (
        <table className="w-full text-[13px]" data-signins>
          <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th className="w-36">Time</th><th>Person</th><th>Result</th><th>Source</th><th>IP address</th></tr></thead>
          <tbody>{shown.slice(0, 300).map((r, i) => (
            <tr key={i} className="h-10 border-b last:border-b-0 [&>td]:px-4">
              <td className="font-mono text-xs text-muted-foreground">{stamp(r.at)}</td><td>{r.email}</td><td><SigninResult r={r.result} /></td><td>Web · {device(r.agent)}</td><td className="font-mono text-xs">{r.ip || "—"}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">Compact records web sign-ins. Mail apps connect to the mail server directly and aren’t listed here.</p>
    </Panel>
  )
}
