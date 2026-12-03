// One domain: where it stands, the ownership record, every DNS record with live status, where the DNS lives and
// how to edit it there, Cloudflare one-click, "send to my IT person", and the cut-over guide.
import { ArrowLeft, Check, CircleAlert, ExternalLink, Mail, RotateCw, Trash2, UserPlus } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import type { AdminNav } from "@/Admin"
import { Chip, ConfirmTyped, CopyButton, ErrorBox, Mono, PageHeader, Panel, SkeletonRows, ago, errText } from "../ui"
import { CloudflarePanel } from "./CloudflarePanel"
import { CutOverPanel } from "./CutOver"
import { RecordsTable, StatusBadge } from "./Records"
import { SendStepsDialog } from "./SendSteps"
import { STATUS_WORDS, domains, type DomainReport } from "./api"

const NEXT: Record<DomainReport["status"], string> = {
  pending: "Publish the ownership record below. Until it is found, nobody can get an address on this domain.",
  verified: "Ownership confirmed. Now publish the remaining records.",
  records_ready: "Ownership, SPF, DKIM and DMARC are in place. Mail is still delivered where it was; switch MX when you are ready (see Cut-over).",
  live: "Everything is in place and mail arrives at Compact.",
}

function Steps({ r }: { r: DomainReport }) {
  const items = [
    { label: "Domain added", done: true },
    { label: "Ownership proven", done: r.verified },
    { label: "Records published", done: r.recordsReady },
    { label: "Mail arriving here", done: r.mx.ours },
  ]
  const current = items.findIndex((i) => !i.done)
  return (
    <ol className="flex flex-wrap gap-x-6 gap-y-2 border-b px-6 py-3 text-[13px]" aria-label="Setup progress" data-steps>
      {items.map((s, i) => (
        <li key={s.label} className={cn("flex items-center gap-2", !s.done && i !== current && "text-muted-foreground")} aria-current={i === current ? "step" : undefined} data-step-done={s.done}>
          <span className={cn("flex size-5 items-center justify-center rounded-full border font-mono text-[11px]", s.done && "border-foreground bg-foreground text-background", i === current && "border-foreground")}>{s.done ? <Check className="size-3" aria-hidden="true" /> : i + 1}</span>
          <span className={cn(i === current && "font-medium")}>{s.label}</span>
        </li>
      ))}
    </ol>
  )
}

export function DomainDetail({ domain, nav }: { domain: string; nav: AdminNav }) {
  const [r, setR] = useState<DomainReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [sending, setSending] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [cutKey, setCutKey] = useState(0)
  const [cfMx, setCfMx] = useState(false)
  const cfRef = useRef<HTMLDivElement>(null)

  const apply = useCallback((rep: DomainReport) => { setR(rep); setCutKey((k) => k + 1) }, [])
  const load = useCallback(() => { domains.get(domain).then((x) => { setR(x); setError(null) }).catch((e) => setError(errText(e))) }, [domain])
  useEffect(() => { load() }, [load])
  // The server re-checks the authoritative nameservers by itself every few minutes; pick its answer up.
  useEffect(() => { const t = setInterval(() => domains.get(domain).then((x) => { setR((old) => (old && old.checkedAt === x.checkedAt ? old : x)) }).catch(() => undefined), 20000); return () => clearInterval(t) }, [domain])
  const check = async () => {
    setChecking(true); setError(null)
    try { apply(await domains.check(domain)) } catch (e) { setError(errText(e)) } finally { setChecking(false) }
  }

  const header = (
    <PageHeader
      title={<span className="flex flex-wrap items-center gap-3"><span data-domain-title>{domain}</span>{r && <Chip data-domain-status>{r.primary ? "Primary" : STATUS_WORDS[r.status]}</Chip>}</span>}
      subtitle={r ? (r.primary ? "Your workspace’s main domain." : r.checkedAt ? `Checked ${ago(r.checkedAt)} at the domain’s own nameservers${r.nextCheckAt ? ", then every few minutes until it is ready" : ""}.` : "Not checked yet.") : "Loading…"}
      actions={<>
        <Button variant="ghost" onClick={() => nav.go("domains")}><ArrowLeft /> All domains</Button>
        <Button variant="outline" onClick={check} disabled={checking} data-check-now><RotateCw className={checking ? "animate-spin" : undefined} /> Check now</Button>
        {r && !r.primary && <Button variant="outline" onClick={() => setRemoving(true)}><Trash2 /> Remove</Button>}
      </>}
    >
      {r && !r.primary && <div className="-mx-6 mt-4"><Steps r={r} /></div>}
    </PageHeader>
  )

  if (error && !r) return <div data-admin-page="domain">{header}<div className="px-6 pt-4"><ErrorBox message={error} onRetry={load} /></div></div>
  if (!r) return <div data-admin-page="domain">{header}<div className="px-6 pt-4"><SkeletonRows n={6} /></div></div>

  const reg = r.registrar
  const toFix = r.records.filter((x) => x.required && x.status !== "ok").length

  return (
    <div data-admin-page="domain" data-domain={domain} data-domain-state={r.status}>
      {header}
      <div className="flex flex-col gap-5 px-6 pt-4">
        {error && <ErrorBox message={error} onRetry={check} />}
        <div className={cn("flex items-start gap-3 rounded-lg border px-4 py-3 text-[13px]", r.status === "live" ? "bg-card" : "bg-panel")} data-banner>
          {r.status === "live" ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-ink-2" aria-hidden="true" />}
          <div className="min-w-0 flex-1">
            <p className="font-medium">{r.primary ? (toFix === 0 ? "All required records are in place." : `${toFix} required record${toFix === 1 ? "" : "s"} still need${toFix === 1 ? "s" : ""} attention.`) : NEXT[r.status]}</p>
            {!r.primary && r.status !== "live" && <p className="text-muted-foreground">We keep checking and email {nav.me} the moment everything passes{r.notified ? " (already sent once)" : ""}.</p>}
            {r.devTrusted && <p className="text-muted-foreground">This is a development server that trusts this domain without the ownership record.</p>}
          </div>
          {r.verified && !r.primary && <Button size="sm" variant="outline" onClick={() => nav.go("people")}><UserPlus /> Add people</Button>}
        </div>

        {r.warnings.map((w) => (
          <div key={w.id} className="flex items-start gap-3 rounded-lg border bg-card px-4 py-3 text-[13px]" data-warning={w.id} role="note">
            <CircleAlert className={cn("mt-0.5 size-4 shrink-0", w.level === "warn" ? "text-destructive" : "text-ink-2")} aria-hidden="true" />
            <div><p className="font-medium">{w.title}</p><p className="text-muted-foreground">{w.body}</p></div>
          </div>
        ))}

        {!r.primary && r.verification && (
          <Panel title="1. Prove you own the domain" action={<StatusBadge status={r.verification.status} />}>
            <div className="flex flex-col gap-2 px-4 py-3 text-[13px]" data-verification>
              <p className="text-ink-2">Add this TXT record at your DNS host. It proves the domain is yours, and it can stay in place.</p>
              <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[5rem_1fr]">
                <span className="text-xs text-muted-foreground">Type</span><Mono>TXT</Mono>
                <span className="text-xs text-muted-foreground">Host</span><span className="flex items-center gap-1"><Mono className="break-all">{r.verification.name}</Mono><CopyButton text={r.verification.name} label="Copy host" /></span>
                <span className="text-xs text-muted-foreground">Value</span><span className="flex items-center gap-1"><Mono className="break-all">{r.verification.value}</Mono><CopyButton text={r.verification.value} label="Copy value" /></span>
              </div>
            </div>
          </Panel>
        )}

        <Panel title={r.primary ? "DNS records" : "2. Publish the DNS records"}
          action={<span className="text-xs text-muted-foreground" data-record-count>{r.records.filter((x) => x.status === "ok").length} of {r.records.length} found</span>}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-panel px-4 py-2.5 text-[13px]" data-registrar={reg?.id ?? "unknown"}>
            {r.delegated === false ? <span>We couldn’t find nameservers for <b className="font-medium">{domain}</b>.</span>
              : reg ? <span>Your DNS is hosted at <b className="font-medium">{reg.name}</b>.</span>
              : <span>We couldn’t tell where your DNS is hosted.</span>}
            {r.nameservers.length > 0 && <span className="text-xs text-muted-foreground">Nameservers: <Mono>{r.nameservers.join(", ")}</Mono></span>}
          </div>
          <ol className="flex list-decimal flex-col gap-1 border-b px-4 py-3 ps-9 text-[13px] text-ink-2" data-registrar-steps>
            {(reg?.steps ?? r.genericSteps).map((s, i) => <li key={i}>{s}</li>)}
          </ol>
          {reg && reg.notes.length > 0 && <ul className="border-b px-4 py-2 text-xs text-muted-foreground">{reg.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          <RecordsTable records={r.records} domain={domain} />
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
            {reg && <Button variant="outline" size="sm" asChild><a href={reg.url} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open {reg.name}</a></Button>}
            <Button variant="outline" size="sm" onClick={() => setSending(true)} data-send-steps-open><Mail /> Send these steps to my IT person</Button>
            <span className="text-xs text-muted-foreground">DNS changes take minutes to a few hours to appear.</span>
          </div>
        </Panel>

        <div ref={cfRef}><CloudflarePanel key={`${cfMx}`} domain={domain} detected={reg?.id === "cloudflare"} mxFirst={cfMx} onDone={apply} /></div>

        {r.verified && <CutOverPanel domain={domain} nav={nav} refreshKey={cutKey} onSwitchWithCloudflare={() => { setCfMx(true); setTimeout(() => cfRef.current?.scrollIntoView({ block: "center" }), 50) }} />}

        {r.spfLookups && (
          <p className="text-xs text-muted-foreground" data-spf-lookups>SPF with Compact added needs {r.spfLookups.count} of {r.spfLookups.limit} allowed DNS lookups{r.spfLookups.incomplete ? " (an included record could not be read)" : ""}.</p>
        )}
      </div>
      {sending && <SendStepsDialog domain={domain} me={nav.me} onClose={() => setSending(false)} onSent={(to) => { setSending(false); nav.notify(`Steps sent to ${to.join(", ")}`) }} />}
      {removing && (
        <ConfirmTyped title={`Remove ${domain}?`} value={domain} action="Remove domain"
          description={<>This deletes the domain, its DKIM keys and its DMARC mailbox from the mail server. It is refused while people still have addresses on it. DNS records at your host are not touched.</>}
          onClose={() => setRemoving(false)}
          onConfirm={async () => { await domains.remove(domain); nav.notify(`${domain} removed`); nav.go("domains") }} />
      )}
    </div>
  )
}
