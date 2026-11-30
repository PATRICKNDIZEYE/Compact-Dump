// Admin › Overview (spec §3.1): org strip, stat tiles, people summary + mail traffic, needs attention. Real data only.
import { ArrowRight, Check, Globe, Inbox, KeyRound, RotateCw, ShieldAlert, HardDrive, UserPlus, UsersRound, CircleCheck, TrendingDown, type LucideIcon } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { admin, type Overview } from "@/adminApi"
import { prefsApi } from "@/lib/api"
import { cn } from "@/lib/utils"
import type { AdminNav } from "@/Admin"
import { BarChart, ErrorBox, PageHeader, Panel, Stat, Status, errText, size, stamp } from "./ui"
import { SetupCard } from "./Workspace"
import { useSetupState } from "@/onboarding/SetupHost"

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString([], { weekday: "short", timeZone: "UTC" })

export const FIRST_RUN_PREF = "admin.firstrun.hidden"

/** The set-up steps for a fresh workspace, each marked done from what the workspace really has. */
export function firstRunSteps(d: Overview, go: AdminNav["go"]): { id: string; icon: LucideIcon; title: string; help: string; done: boolean; action: string; go: () => void }[] {
  return [
    { id: "dns", icon: Globe, title: "Verify your domain’s DNS", help: "Publish the MX, SPF, DKIM and DMARC records so mail is delivered and trusted.", done: d.dns.total > 0 && d.dns.ok === d.dns.total, action: "Open DNS setup", go: () => go("domains") },
    { id: "domain", icon: Globe, title: "Bring your own domain", help: "Use addresses like name@yourcompany.com. We guide the DNS records and check them for you.", done: (d.domains ?? 1) > 1, action: "Add a domain", go: () => go("domains", "new") },
    { id: "people", icon: UserPlus, title: "Add your people", help: "Everyone gets a mailbox, calendar, contacts and files.", done: d.users.total > 1, action: "Add people", go: () => go("people") },
    { id: "2fa", icon: ShieldAlert, title: "Set a two-step sign-in policy", help: "Ask admins, or everyone, for a second step when signing in.", done: d.twoFactorPolicy !== "off", action: "Choose a policy", go: () => go("security") },
    { id: "shared", icon: Inbox, title: "Create a shared inbox", help: "One address like support@ that a team reads and answers together.", done: d.sharedInboxes > 0, action: "Create one", go: () => go("shared") },
  ]
}

function FirstRun({ data, nav }: { data: Overview; nav: AdminNav }) {
  const [hidden, setHidden] = useState<boolean | null>(null)
  useEffect(() => { prefsApi.all().then((p) => setHidden(p[FIRST_RUN_PREF] === true)).catch(() => setHidden(false)) }, [])
  const steps = firstRunSteps(data, nav.go)
  const done = steps.filter((s) => s.done).length
  if (hidden !== false || done === steps.length) return null
  return (
    <section className="rounded-lg border bg-card" aria-label="Set up your workspace" data-first-run>
      <header className="flex min-h-12 items-center gap-3 border-b px-4 py-2">
        <h2 className="flex-1 text-[13px] font-semibold">Set up your workspace</h2>
        <span className="text-xs text-muted-foreground tabular-nums" data-first-run-progress>{done} of {steps.length} done</span>
        <Button variant="ghost" size="sm" onClick={() => { setHidden(true); void prefsApi.put(FIRST_RUN_PREF, true) }}>Hide</Button>
      </header>
      <ol>
        {steps.map((s) => (
          <li key={s.id} className="flex min-h-14 items-center gap-3 border-b px-4 py-2.5 text-[13px] last:border-b-0" data-step={s.id} data-done={s.done}>
            <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", s.done && "border-foreground bg-foreground text-background")} aria-hidden="true">{s.done ? <Check className="size-3" /> : <s.icon className="size-3 text-ink-2" />}</span>
            <span className="min-w-0 flex-1"><span className={cn("block font-medium", s.done && "text-muted-foreground line-through")}>{s.title}<span className="sr-only">{s.done ? " (done)" : " (to do)"}</span></span><span className="block text-xs text-muted-foreground">{s.help}</span></span>
            {!s.done && <Button variant="outline" size="sm" onClick={s.go}>{s.action}</Button>}
          </li>
        ))}
      </ol>
    </section>
  )
}

export function OverviewPage({ nav }: { nav: AdminNav }) {
  const [data, setData] = useState<Overview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback((refresh = false) => {
    setError(null); setBusy(true)
    admin.overview(refresh).then(setData).catch((e) => setError(errText(e))).finally(() => setBusy(false))
  }, [])
  useEffect(() => { load() }, [load])
  // A workspace from signup follows its own setup sequence (the card above); the older checklist would repeat it.
  const setup = useSetupState().state
  const fromSignup = setup?.workspace?.source === "signup"

  const workspace = nav.domain.split(".")[0]!.replace(/^./, (c) => c.toUpperCase())
  const attention: { icon: typeof Globe; text: string; action: string; go: () => void }[] = []
  if (data) {
    for (const r of data.dns.records.filter((r) => r.status !== "ok")) {
      attention.push({ icon: Globe, text: `${r.purpose.split(/[.:(]/)[0]} (${r.type}) is ${r.status === "missing" ? "not published" : "not verified yet"} for ${data.domain}.`, action: "Open DNS setup", go: () => nav.go("domains") })
    }
    for (const r of data.deliverability?.regressions ?? []) {
      attention.push({ icon: TrendingDown, text: `${r.label} stopped passing on ${stamp(r.since)}: ${r.detail}.`, action: "See the checks", go: () => nav.go("domains") })
    }
    if (data.requiredWithoutTwoFactor.length) {
      attention.push({ icon: ShieldAlert, text: `${data.requiredWithoutTwoFactor.length} ${data.requiredWithoutTwoFactor.length === 1 ? "person has" : "people have"} not set up two-step sign-in, which your policy requires. They’ll be asked at their next sign-in.`, action: "See who", go: () => nav.go("security") })
    }
    for (const q of data.nearQuota) attention.push({ icon: HardDrive, text: `${q.email} has used ${Math.round((q.usedBytes / q.quotaBytes) * 100)} % of ${size(q.quotaBytes)}.`, action: "Adjust storage", go: () => nav.go("people", q.id) })
    if (data.users.suspended) attention.push({ icon: KeyRound, text: `${data.users.suspended} suspended ${data.users.suspended === 1 ? "account" : "accounts"} still counted in your people list.`, action: "Review", go: () => nav.go("people") })
    if (data.mail.totals?.bounced) attention.push({ icon: Globe, text: `${data.mail.totals.bounced} bounce ${data.mail.totals.bounced === 1 ? "notice" : "notices"} arrived in the last 7 days.`, action: "View report", go: () => nav.go("reports") })
  }

  return (
    <div data-admin-page="overview">
      <PageHeader title="Overview" subtitle="Your workspace at a glance."
        actions={<>
          <Button variant="ghost" size="sm" onClick={() => nav.go("people")}><UserPlus /> Add person</Button>
          <Button variant="ghost" size="sm" onClick={() => nav.go("groups")}><UsersRound /> Add group</Button>
          <Button variant="ghost" size="sm" onClick={() => nav.go("domains")}><Globe /> DNS setup</Button>
          <Button variant="outline" size="sm" onClick={() => load(true)} disabled={busy} aria-label="Refresh overview"><RotateCw className={busy ? "animate-spin" : undefined} /> Refresh</Button>
        </>} />
      <div className="flex flex-col gap-5 px-6 pt-5">
        {error && <ErrorBox message={error} onRetry={() => load()} />}
        <SetupCard />
        {data && setup && !fromSignup && <FirstRun data={data} nav={nav} />}
        <section className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-card px-4 py-3" aria-label="Organisation">
          <span className="flex size-12 items-center justify-center rounded-lg border bg-panel text-lg font-semibold" aria-hidden="true">{workspace[0]}</span>
          <div className="min-w-0 flex-1">
            <div className="text-xl leading-7 font-semibold tracking-[-0.02em]">{workspace}</div>
            <div className="font-mono text-xs text-muted-foreground">{nav.domain} · primary domain</div>
          </div>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-[13px]">
            <div><dt className="text-xs text-muted-foreground">Plan</dt><dd className="font-medium">Not chosen yet</dd></div>
            <div><dt className="text-xs text-muted-foreground">Seats in use</dt><dd className="font-medium tabular-nums">{data ? data.users.total : "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Admins</dt><dd className="font-medium tabular-nums">{data ? data.users.admins : "—"}</dd></div>
          </dl>
          <Button variant="link" size="sm" className="px-0" onClick={() => nav.go("billing")}>Plan &amp; seats <ArrowRight /></Button>
        </section>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {data ? <>
            <Stat label="People" value={data.users.total} sub={`${data.users.active} active · ${data.users.suspended} suspended`} onClick={() => nav.go("people")} />
            <Stat label="Storage used" value={size(data.storage.usedBytes)} sub={data.storage.quotaBytes ? `of ${size(data.storage.quotaBytes)} allocated${data.storage.unlimited ? ` · ${data.storage.unlimited} without a limit` : ""}` : "No limits set"} />
            <Stat label="Mail, last 7 days" value={(data.mail.totals?.received ?? 0).toLocaleString()} sub={data.mail.error ? "Counts unavailable" : `received · ${(data.mail.totals?.sent ?? 0).toLocaleString()} sent`} onClick={() => nav.go("reports")} />
            <Stat label="Delivery health" value={`${data.dns.ok}/${data.dns.total}`} sub={data.dns.total ? (data.dns.ok === data.dns.total ? "DNS records verified" : "DNS records verified · fix the rest") : "DNS not checked"} onClick={() => nav.go("domains")} />
          </> : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[100px] rounded-lg" />)}
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <Panel title="People" className="lg:col-span-5" bodyClassName="flex flex-col gap-4 p-4">
            {data ? <>
              <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`${data.users.active} active, ${data.users.suspended} suspended`}>
                {data.users.active > 0 && <span className="h-full rounded-s-full bg-foreground" style={{ flex: data.users.active }} />}
                {data.users.suspended > 0 && <span className="h-full rounded-e-full bg-panel-2" style={{ flex: data.users.suspended }} />}
              </div>
              <dl className="grid grid-cols-2 gap-y-2 text-[13px]">
                <dt className="flex items-center gap-2"><span className="size-2 rounded-[2px] bg-foreground" aria-hidden="true" />Active</dt><dd className="text-end tabular-nums">{data.users.active}</dd>
                <dt className="flex items-center gap-2"><span className="size-2 rounded-[2px] bg-panel-2" aria-hidden="true" />Suspended</dt><dd className="text-end tabular-nums">{data.users.suspended}</dd>
                <dt className="text-muted-foreground">Two-step sign-in on</dt><dd className="text-end tabular-nums">{data.users.twoFactor} of {data.users.total}</dd>
                <dt className="text-muted-foreground">Groups</dt><dd className="text-end tabular-nums">{data.groups}</dd>
                <dt className="text-muted-foreground">Shared inboxes</dt><dd className="text-end tabular-nums">{data.sharedInboxes}</dd>
              </dl>
            </> : <Skeleton className="h-32" />}
          </Panel>
          <Panel title="Mail traffic" className="lg:col-span-7" action={<span className="text-xs text-muted-foreground">Last 7 days · UTC</span>} bodyClassName="p-4">
            {data ? data.mail.error ? <p className="text-[13px] text-muted-foreground">Counts are unavailable right now: {data.mail.error}</p> : (
              <>
                <BarChart label="Messages received and sent per day" height={150}
                  data={data.mail.days.map((d) => ({ key: d.date, label: day(d.date), values: [d.received, d.sent] }))}
                  series={[{ name: "Received", className: "bg-brand" }, { name: "Sent", className: "bg-muted-foreground" }]} />
                <div className="mt-3 flex flex-wrap gap-6 border-t pt-3 text-[13px]">
                  <span><span className="text-muted-foreground">Received</span> <b className="font-medium tabular-nums">{data.mail.totals.received.toLocaleString()}</b></span>
                  <span><span className="text-muted-foreground">Sent</span> <b className="font-medium tabular-nums">{data.mail.totals.sent.toLocaleString()}</b></span>
                  <span><span className="text-muted-foreground">Bounce notices</span> <b className="font-medium tabular-nums">{data.mail.totals.bounced}</b></span>
                  <Button variant="link" size="sm" className="ms-auto h-auto px-0" onClick={() => nav.go("reports")}>View reports <ArrowRight /></Button>
                </div>
              </>
            ) : <Skeleton className="h-[190px]" />}
          </Panel>
        </div>

        <Panel title="Needs attention" action={data && <span className="text-xs text-muted-foreground tabular-nums">{attention.length} {attention.length === 1 ? "item" : "items"}</span>}>
          {!data ? <div className="p-4"><Skeleton className="h-16" /></div> : attention.length === 0 ? (
            <div className="flex items-center gap-2 px-4 py-4 text-[13px]"><CircleCheck className="size-4" aria-hidden="true" />Nothing needs your attention.</div>
          ) : (
            <ul data-attention>
              {attention.map((a, i) => (
                <li key={i} className="flex min-h-11 items-center gap-3 border-b px-4 py-2 text-[13px] last:border-b-0">
                  <a.icon className="size-4 shrink-0 stroke-[1.5] text-ink-2" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{a.text}</span>
                  <Button variant="link" size="sm" className="h-auto px-0" onClick={a.go}>{a.action}</Button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {data?.dns.checkedAt && <p className="text-xs text-muted-foreground"><Status tone="pending">DNS last checked {new Date(data.dns.checkedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}; mail counts from {data.mail.mailboxes} mailboxes{data.mail.unavailable ? ` (${data.mail.unavailable} unavailable)` : ""}.</Status></p>}
      </div>
    </div>
  )
}
