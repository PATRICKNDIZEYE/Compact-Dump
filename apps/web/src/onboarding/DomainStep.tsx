// "Connect yourcompany.com": the domain wizard's internals presented as simply as possible. One big live
// status, Cloudflare one-click when the DNS is there, otherwise the few records to add at the detected DNS
// host with plain-language help, "email these steps", and "I'll do this later". The MX record is never
// switched here: the person's current email keeps working until they choose to switch.
import { Check, ChevronDown, CircleDashed, Loader2, Lock, Mail, PartyPopper, RotateCw } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { CloudflarePanel } from "@/admin/domain/CloudflarePanel"
import { SendStepsDialog } from "@/admin/domain/SendSteps"
import { domains, relativeHost, type DomainRecord, type DomainReport } from "@/admin/domain/api"
import { CopyButton, Mono } from "@/admin/ui"
import { RECORD_HELP } from "@/signup/model"
import type { Onboarding } from "@/signup/api"
import { StuckHelper } from "@/help/StuckHelper"
import { useStuckDetector } from "@/help/useStuckDetector"
import { dnsHelp } from "@/help/content"

/** Waiting this long for DNS with the screen open offers specific help (where to click at the detected host). */
const DNS_HELP_AFTER_MS = 10 * 60_000

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")
const POLL_MS = 10_000

/** The records to show in the simple view: everything required except MX (switching mail comes later). */
export function simpleRecords(r: DomainReport): DomainRecord[] {
  return r.records.filter((x) => x.required && x.group !== "mx")
}

export function DomainStep({ domain, me, claim, onContinue, onLater }: { domain: string; me: string; claim?: Onboarding["claim"]; onContinue: () => void; onLater: () => void }) {
  const [report, setReport] = useState<DomainReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [send, setSend] = useState(false)
  const [sentTo, setSentTo] = useState<string[] | null>(null)
  const [optional, setOptional] = useState(false)
  const waiting = Boolean(report && !(report.verified && report.recordsReady))
  // Waiting is the normal state here, so only a long wait (or repeated failed checks) counts as stuck.
  const stuck = useStuckDetector(`onboarding-dns-${domain}`, { idleMs: DNS_HELP_AFTER_MS, quietMs: 30_000, enabled: waiting })

  const checkNow = useCallback(async () => {
    setChecking(true); setError(null)
    try { setReport(await domains.check(domain)) } catch (e) { setError(errText(e)) } finally { setChecking(false) }
  }, [domain])
  // A record that newly shows up is progress.
  const found = report?.records.filter((r) => r.status === "ok").length ?? 0
  useEffect(() => { if (found > 0) stuck.reportProgress() }, [found]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void checkNow() }, [checkNow])
  // The gateway re-checks the nameservers on its own; keep the status fresh while this screen is open.
  useEffect(() => {
    const t = setInterval(() => { domains.get(domain).then(setReport).catch(() => undefined) }, POLL_MS)
    return () => clearInterval(t)
  }, [domain])

  if (!report) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground" data-domain-step="loading">
        {error ? <><p role="alert">{error}</p><Button variant="outline" onClick={() => void checkNow()}>Try again</Button></> : <><Loader2 className="size-5 animate-spin" aria-hidden="true" />Looking up {domain}…</>}
      </div>
    )
  }

  const ready = report.verified && report.recordsReady
  const recs = simpleRecords(report)
  const okCount = recs.filter((r) => r.status === "ok").length
  const host = report.registrar
  const cloudflare = host?.id === "cloudflare"
  const optionalRecs = report.records.filter((r) => !r.required)
  const oldMail = report.mx.hosts.length > 0 && !report.mx.ours

  if (ready) {
    return (
      <div className="flex flex-col gap-6 animate-in fade-in duration-300" data-domain-step="connected">
        <div className="flex flex-col items-start gap-4 rounded-xl border p-6">
          <span className="flex size-10 items-center justify-center rounded-full bg-brand text-brand-foreground"><PartyPopper className="size-5" aria-hidden="true" /></span>
          <div className="flex flex-col gap-1">
            <h2 className="text-2xl font-semibold tracking-tight">{domain} is connected</h2>
            <p className="text-muted-foreground">Compact can now send mail as {domain}, signed and trusted. {report.mx.ours ? "Mail already arrives at Compact." : "Your current email keeps working: mail still arrives where it does today until you switch."}</p>
          </div>
        </div>
        {!report.mx.ours && (
          <ol className="flex flex-col gap-2 text-sm" data-next-steps>
            <li className="flex gap-3"><span className="font-mono text-muted-foreground">1</span><span><b className="font-medium">Bring your existing email in</b> (next step). Copying first means nothing is lost.</span></li>
            <li className="flex gap-3"><span className="font-mono text-muted-foreground">2</span><span><b className="font-medium">Then switch.</b> When you’re ready, Admin › Domains › {domain} › Cut-over changes one record (MX) so new mail arrives at Compact.</span></li>
          </ol>
        )}
        <Button size="lg" className="h-10 self-start" onClick={onContinue} data-domain-continue>Continue</Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6" data-domain-step="waiting">
      <div className="flex flex-col gap-2">
        <h2 className="text-2xl font-semibold tracking-tight">Connect {domain}</h2>
        <p className="text-muted-foreground">Add a few records where {domain}’s DNS is managed so Compact can send and receive as {domain}. Your current email keeps working until you switch.</p>
      </div>

      {claim?.pending && !report.verified && (
        <div className="flex items-start gap-3 rounded-lg border px-4 py-3 text-sm" data-claim-note>
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground"><b className="font-medium text-foreground">The first record proves {domain} is yours.</b> Until it’s found, inviting your team and sending mail outside Compact stay locked. {claim.daysLeft === 1 ? "1 day left" : `${claim.daysLeft} days left`}; after that the workspace closes until the record appears.</span>
        </div>
      )}
      <div className="flex items-center gap-4 rounded-xl border px-5 py-4" role="status" aria-live="polite" data-domain-status={report.status}>
        <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full border">
          {checking ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <CircleDashed className="size-5 text-brand" aria-hidden="true" />}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-lg font-medium">{okCount === 0 ? "Waiting for your DNS…" : `${okCount} of ${recs.length} records found`}</span>
          <span className="text-sm text-muted-foreground">Changes usually show up in 5–30 minutes. We keep checking, and email you when it’s done.</span>
        </span>
        <Button variant="ghost" size="sm" onClick={() => void checkNow()} disabled={checking} data-check-now><RotateCw /> Check now</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      {cloudflare ? (
        <CloudflarePanel domain={domain} detected onDone={setReport} />
      ) : (
        <section className="flex flex-col gap-3" data-manual-records>
          <h3 className="text-base font-medium">Here’s exactly what to add at {host ? host.name : "your DNS provider"}</h3>
          {host?.url && <p className="text-sm text-muted-foreground">Sign in at <a href={host.url} target="_blank" rel="noreferrer" className="text-brand underline underline-offset-4">{host.name}</a>, open the DNS settings for {domain}, and add each record below. Leave TTL on automatic.</p>}
          {!host && <p className="text-sm text-muted-foreground">Sign in where you bought {domain} (or where its DNS is managed), open its DNS settings, and add each record below.</p>}
          <ul className="flex flex-col gap-2">{recs.map((r) => <RecordCard key={r.id} r={r} domain={domain} />)}</ul>
          {optionalRecs.length > 0 && (
            <div>
              <button type="button" onClick={() => setOptional((o) => !o)} aria-expanded={optional} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
                <ChevronDown className={cn("size-4 transition-transform", optional && "rotate-180")} aria-hidden="true" /> {optional ? "Hide" : "Show"} {optionalRecs.length} optional records
              </button>
              {optional && <ul className="mt-2 flex flex-col gap-2">{optionalRecs.map((r) => <RecordCard key={r.id} r={r} domain={domain} />)}</ul>}
            </div>
          )}
        </section>
      )}

      {oldMail && <p className="text-sm text-muted-foreground" data-mx-note>Don’t change the MX record{report.mx.hosts.length ? ` (it points to ${report.mx.hosts[0]})` : ""}. That switch comes later, after your old mail is copied over.</p>}
      {sentTo && <p role="status" className="text-sm">Sent the steps to {sentTo.join(", ")}.</p>}
      <div className="flex flex-wrap items-center gap-3 border-t pt-5">
        <Button variant="outline" onClick={() => setSend(true)} data-email-steps><Mail /> Email these steps to someone who manages your domain</Button>
        <Button variant="ghost" className="ms-auto" onClick={onLater} data-domain-later>I’ll do this later</Button>
      </div>
      <StuckHelper surface="domain" detector={stuck} hints={dnsHelp({ domain, host: host ? { name: host.name, url: host.url, steps: host.steps } : null, onEmailSteps: () => setSend(true), onCheck: () => void checkNow() })} />
      {send && <SendStepsDialog domain={domain} me={me} onClose={() => setSend(false)} onSent={(to) => { setSentTo(to); setSend(false) }} />}
    </div>
  )
}

function RecordCard({ r, domain }: { r: DomainRecord; domain: string }) {
  const [help, setHelp] = useState(false)
  const h = RECORD_HELP[r.group]
  const rel = relativeHost(r.name, domain)
  const ok = r.status === "ok"
  return (
    <li className="rounded-lg border" data-record={r.id} data-status={r.status}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2">
        <span className={cn("flex size-5 items-center justify-center rounded-full border", ok && "border-foreground bg-foreground text-background")} aria-hidden="true">{ok && <Check className="size-3" />}</span>
        <span className="text-sm font-medium">{h?.title ?? r.purpose}</span>
        <span className="text-xs text-muted-foreground">{ok ? "Found" : r.status === "conflict" ? "Needs a change" : "Not found yet"}</span>
        {h && <button type="button" className="ms-auto text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" aria-expanded={help} onClick={() => setHelp((v) => !v)}>What is this?</button>}
      </div>
      {help && h && <p className="border-b bg-muted/40 px-4 py-2 text-sm text-muted-foreground" data-record-help>{h.text}</p>}
      <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-4 py-3 text-sm">
        <dt className="text-muted-foreground">Type</dt><dd><Mono>{r.type}</Mono></dd>
        <dt className="text-muted-foreground">Name</dt><dd className="flex items-start gap-1"><Mono className="break-all">{rel}</Mono><CopyButton text={rel} label={`Copy name of ${r.type} record`} /></dd>
        <dt className="text-muted-foreground">Value</dt><dd className="flex items-start gap-1"><Mono className="line-clamp-3 break-all">{r.value}</Mono><CopyButton text={r.value} label={`Copy value of ${r.type} record`} /></dd>
      </dl>
      {r.status === "conflict" && r.found.length > 0 && <p className="border-t px-4 py-2 text-xs text-muted-foreground">Today it says <Mono className="break-all">{r.found.join(" · ")}</Mono>. Edit that record to the value above instead of adding a second one.</p>}
    </li>
  )
}
