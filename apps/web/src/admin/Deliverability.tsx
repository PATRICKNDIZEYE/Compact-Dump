// Admin › Domains › Deliverability: scheduled DNS checks with history, and DMARC aggregate reports. Real data only.
import { Inbox, RotateCw } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { admin, type CheckStatus, type Deliverability, type DeliverabilityCheck, type DmarcSummary } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { Confirm, CopyButton, ErrorBox, Mono, Panel, Status, ago, errText, stamp } from "./ui"

const WORD: Record<CheckStatus, string> = { ok: "Passing", warn: "Needs a look", fail: "Failing", unknown: "Not checked" }
const TONE = { ok: "ok", warn: "warn", fail: "bad", unknown: "pending" } as const
const BAR: Record<CheckStatus, string> = { ok: "bg-foreground", warn: "bg-muted-foreground", fail: "bg-destructive", unknown: "border bg-background" }

export function StatusWord({ s }: { s: CheckStatus }) {
  return <Status tone={TONE[s]}>{WORD[s]}</Status>
}

/** One bar per check run, oldest first. The words are in the label, so colour is never the only signal. */
export function HistoryBars({ history }: { history: DeliverabilityCheck["history"] }) {
  const count = (s: CheckStatus) => history.filter((h) => h.status === s).length
  const label = history.length ? `Last ${history.length} checks: ${count("ok")} passing, ${count("warn")} needing a look, ${count("fail")} failing` : "No checks yet"
  return (
    <span role="img" aria-label={label} title={label} className="flex h-4 items-end gap-px" data-history>
      {history.length === 0 ? <span className="text-xs text-muted-foreground">—</span> : history.map((h, i) => <span key={i} className={cn("h-full w-1.5 rounded-[1px]", BAR[h.status])} />)}
    </span>
  )
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)} %` : "—")

function DmarcPanel({ d, onChange, nav }: { d: DmarcSummary; onChange: (d: DmarcSummary) => void; nav: AdminNav }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stop, setStop] = useState(false)
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(null); try { await f() } catch (e) { setError(errText(e)) } setBusy(false) }
  if (!d.enabled) {
    return (
      <Panel title="DMARC reports" bodyClassName="flex flex-col gap-3 px-4 py-4">
        <p className="max-w-2xl text-[13px] text-ink-2">Mail providers send a daily summary of the mail they received in your domain’s name, and whether it passed. Collecting them shows who really sends as you, and when someone is faking your address.</p>
        <p className="max-w-2xl text-[13px] text-ink-2">Compact creates a mailbox, <Mono>{d.suggestedAddress}</Mono>, reads the reports sent to it and keeps a summary here. You then add it to your DMARC record as <Mono>rua=mailto:{d.suggestedAddress}</Mono>.</p>
        {error && <ErrorBox message={error} />}
        <div><Button disabled={busy} onClick={() => void run(async () => { onChange(await admin.enableDmarc()); nav.notify("Collecting DMARC reports") })}><Inbox /> Start collecting reports</Button></div>
      </Panel>
    )
  }
  const sources = d.sources ?? []
  const total = sources.reduce((n, s) => n + s.messages, 0)
  const aligned = sources.reduce((n, s) => n + s.aligned, 0)
  return (
    <Panel title="DMARC reports" action={
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">{d.lastChecked ? `Mailbox read ${ago(d.lastChecked)}` : "Not read yet"}</span>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(async () => { const r = await admin.fetchDmarc(); onChange(r.dmarc); nav.notify(r.stored ? `${r.stored} new ${r.stored === 1 ? "report" : "reports"}` : "No new reports") })}><RotateCw className={busy ? "animate-spin" : undefined} /> Fetch now</Button>
      </div>}
      footer={<><span className="text-xs text-muted-foreground">Reports go to </span><Mono>{d.address}</Mono><CopyButton text={`rua=mailto:${d.address}`} label="Copy rua tag" /><Button variant="ghost" size="sm" className="ms-auto" onClick={() => setStop(true)}>Stop collecting</Button></>}>
      {error && <div className="px-4 pt-3"><ErrorBox message={error} /></div>}
      {d.error && <p className="px-4 pt-3 text-[13px] text-destructive" role="alert">The last read failed: {d.error}</p>}
      {sources.length === 0 ? (
        <div className="flex flex-col gap-1 px-4 py-5 text-[13px]" data-dmarc-empty>
          <p className="font-medium">No reports yet.</p>
          <p className="max-w-2xl text-muted-foreground">Add <Mono>rua=mailto:{d.address}</Mono> to your DMARC record. Providers such as Google and Microsoft send their first report within a day or two.</p>
        </div>
      ) : (
        <>
          <p className="px-4 pt-3 text-[13px] text-ink-2" data-dmarc-total>{total.toLocaleString()} {total === 1 ? "message" : "messages"} in the last {d.days} days from {sources.length} {sources.length === 1 ? "address" : "addresses"}: {pct(aligned, total)} passed DMARC. {d.reports} {d.reports === 1 ? "report" : "reports"} received.</p>
          <table className="mt-2 w-full text-[13px]" data-dmarc-table>
            <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Sending address</th><th className="text-end">Messages</th><th className="text-end">Passed</th><th className="text-end">Failed</th><th className="text-end">SPF pass</th><th className="text-end">DKIM pass</th><th>Result</th></tr></thead>
            <tbody>{sources.map((s) => (
              <tr key={s.ip} className="h-10 border-b last:border-b-0 [&>td]:px-4" data-dmarc-source={s.ip}>
                <td><Mono>{s.ip}</Mono></td>
                <td className="text-end tabular-nums">{s.messages.toLocaleString()}</td>
                <td className="text-end tabular-nums">{s.aligned.toLocaleString()}</td>
                <td className="text-end tabular-nums">{s.failed.toLocaleString()}</td>
                <td className="text-end tabular-nums">{pct(s.spfPass, s.messages)}</td>
                <td className="text-end tabular-nums">{pct(s.dkimPass, s.messages)}</td>
                <td>{s.failed === 0 ? <Status tone="ok">Pass</Status> : s.aligned === 0 ? <Status tone="bad">Fail</Status> : <Status tone="warn">Partly failing</Status>}</td>
              </tr>))}
            </tbody>
          </table>
        </>
      )}
      {stop && <Confirm title="Stop collecting DMARC reports?" description={<>Compact stops reading <Mono>{d.address}</Mono> and deletes the summaries it kept. The mailbox itself stays; remove it from People if you no longer need it.</>} action="Stop collecting" destructive
        onConfirm={async () => { await admin.disableDmarc(); setStop(false); onChange({ enabled: false, suggestedAddress: d.address }); nav.notify("Stopped collecting DMARC reports") }} onClose={() => setStop(false)} />}
    </Panel>
  )
}

export function DeliverabilitySection({ nav }: { nav: AdminNav }) {
  const [data, setData] = useState<Deliverability | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { admin.deliverability().then(setData).catch((e) => setError(errText(e))) }, [])
  const check = useCallback(() => {
    setBusy(true); setError(null)
    admin.checkDeliverability().then(setData).catch((e) => setError(errText(e))).finally(() => setBusy(false))
  }, [])
  const never = data && !data.checkedAt
  return (
    <>
      <Panel title="Deliverability monitoring" id="deliverability"
        action={<div className="flex items-center gap-3">
          <span className="text-xs text-muted-foreground" data-checked>{data ? (data.checkedAt ? `Checked ${ago(data.checkedAt)} · every ${data.intervalMinutes >= 60 ? `${Math.round(data.intervalMinutes / 60)} h` : `${data.intervalMinutes} min`}` : "Not checked yet") : "Loading…"}</span>
          <Button variant="outline" size="sm" onClick={check} disabled={busy}><RotateCw className={busy ? "animate-spin" : undefined} /> Check now</Button>
        </div>}>
        {error && <div className="p-4"><ErrorBox message={error} onRetry={check} /></div>}
        {!data ? <div className="p-4"><Skeleton className="h-40" /></div> : never ? (
          <p className="px-4 py-5 text-[13px] text-muted-foreground">The first check runs shortly after the gateway starts, then on a schedule. Press <b className="font-medium">Check now</b> to run it right away.</p>
        ) : (
          <table className="w-full text-[13px]" data-deliverability>
            <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th className="w-44">Check</th><th className="w-36">Status</th><th>What we found</th><th className="w-44">Recent checks</th><th className="w-28">Since</th></tr></thead>
            <tbody>{data.checks.map((c) => (
              <tr key={c.id} className="border-b align-top last:border-b-0 [&>td]:px-4 [&>td]:py-2.5" data-check={c.id} data-status={c.status}>
                <td><span className="font-medium">{c.label}</span>{!c.required && <span className="block text-xs text-muted-foreground">Recommended</span>}</td>
                <td><StatusWord s={c.status} />{c.regressed && <span className="mt-0.5 block text-xs text-destructive" data-regressed>Used to pass</span>}</td>
                <td className="text-ink-2">{c.detail}</td>
                <td><HistoryBars history={c.history} /></td>
                <td className="whitespace-nowrap text-muted-foreground" title={c.since ? stamp(c.since) : undefined}>{c.since ? ago(c.since) : "—"}</td>
              </tr>))}
            </tbody>
          </table>
        )}
        {data && data.changes.length > 0 && (
          <div className="border-t px-4 py-3" data-changes>
            <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">Recent changes</h3>
            <ul className="flex flex-col gap-1 text-[13px]">
              {data.changes.slice(0, 6).map((c, i) => <li key={i}><span className="text-muted-foreground">{stamp(c.at)}</span> · {c.label} went from {WORD[c.from].toLowerCase()} to {WORD[c.to].toLowerCase()}</li>)}
            </ul>
          </div>
        )}
      </Panel>
      {data && <DmarcPanel d={data.dmarc} nav={nav} onChange={(d) => setData({ ...data, dmarc: d })} />}
    </>
  )
}
