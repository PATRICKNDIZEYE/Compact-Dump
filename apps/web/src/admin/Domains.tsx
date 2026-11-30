// Admin › Domains (spec §3.5): the workspace domain, its DNS records with a live check, and a step-by-step setup wizard.
import { Check, ChevronLeft, ChevronRight, Mail, RotateCw, Star, Wand2 } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { admin, type DnsRecord } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { DeliverabilitySection } from "./Deliverability"
import { CopyButton, ErrorBox, Mono, PageHeader, Panel, SkeletonRows, Status, errText } from "./ui"

/** MX → receive, SPF, DKIM (algo), DMARC. */
export function recordKind(r: DnsRecord): { key: "mx" | "spf" | "dkim" | "dmarc"; label: string } {
  if (r.type === "MX") return { key: "mx", label: "Receive mail" }
  if (/^v=spf1/i.test(r.value)) return { key: "spf", label: "SPF" }
  if (/DKIM1/i.test(r.value)) return { key: "dkim", label: `DKIM${/k=ed25519/i.test(r.value) ? " (Ed25519)" : " (RSA)"}` }
  return { key: "dmarc", label: "DMARC" }
}
const ORDER = { mx: 0, spf: 1, dkim: 2, dmarc: 3 }
const STEPS: { key: "mx" | "spf" | "dkim" | "dmarc"; title: string; why: string }[] = [
  { key: "mx", title: "Receive mail", why: "An MX record tells the internet to deliver mail for your domain to Fllare." },
  { key: "spf", title: "Authorise sending", why: "SPF lists the servers allowed to send as your domain, so your mail isn’t treated as spoofed." },
  { key: "dkim", title: "Sign outgoing mail", why: "DKIM publishes the public keys that prove each message really came from you and wasn’t changed." },
  { key: "dmarc", title: "Enforce the policy", why: "DMARC tells receivers to reject mail that fails SPF and DKIM, which protects people from fake mail in your name." },
]

function statusOf(r: DnsRecord) {
  return r.status === "ok" ? <Status tone="ok">Detected</Status> : r.status === "missing" ? <Status tone="bad">Missing</Status> : <Status tone="pending">Not checked</Status>
}

function RecordTable({ records }: { records: DnsRecord[] }) {
  return (
    <table className="dns-table w-full text-[13px]">
      <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th className="w-28">Type</th><th className="w-64">Host</th><th>Value</th><th className="w-28">Status</th></tr></thead>
      <tbody>
        {records.map((r, i) => (
          <tr key={`${r.name}-${i}`} className="border-b align-top last:border-b-0 [&>td]:px-4 [&>td]:py-2.5">
            <td><span className="dns-rtype font-mono text-xs font-medium">{r.type}</span><span className="block text-xs text-muted-foreground">{recordKind(r).label}</span></td>
            <td><span className="flex items-start gap-1"><Mono>{r.name}</Mono><CopyButton text={r.name} label="Copy host" /></span></td>
            <td><span className="flex items-start gap-1"><Mono className="line-clamp-3">{r.value}</Mono><CopyButton text={r.value} label="Copy value" /></span></td>
            <td className={cn("dns-state", r.status)}>{statusOf(r)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function DomainsPage({ nav }: { nav: AdminNav }) {
  const [records, setRecords] = useState<DnsRecord[] | null>(null)
  const [people, setPeople] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [checkedAt, setCheckedAt] = useState<Date | null>(null)
  const [wizard, setWizard] = useState<number | null>(null)
  const check = useCallback(() => {
    setChecking(true); setError(null)
    admin.dns().then((d) => { setRecords([...d.records].sort((a, b) => ORDER[recordKind(a).key] - ORDER[recordKind(b).key])); setCheckedAt(new Date()) })
      .catch((e) => setError(errText(e))).finally(() => setChecking(false))
  }, [])
  useEffect(() => { check(); admin.users().then((u) => setPeople(u.length)).catch(() => undefined) }, [check])

  const ok = records?.filter((r) => r.status === "ok").length ?? 0
  const health = (k: string) => { const rs = records?.filter((r) => recordKind(r).key === k) ?? []; return rs.length > 0 && rs.every((r) => r.status === "ok") }
  const mailto = records ? `mailto:?subject=${encodeURIComponent(`DNS records for ${nav.domain}`)}&body=${encodeURIComponent(`Please add these DNS records for ${nav.domain}:\n\n${records.map((r) => `${r.type}  ${r.name}\n${r.value}\n`).join("\n")}`)}` : undefined

  return (
    <div data-admin-page="domains">
      <PageHeader title="Domains" subtitle="The domain your workspace sends and receives mail on, and the DNS records it needs."
        actions={<>
          <Button variant="outline" onClick={check} disabled={checking}><RotateCw className={checking ? "animate-spin" : undefined} /> Verify records</Button>
          <Button onClick={() => setWizard(Math.max(0, STEPS.findIndex((s) => !health(s.key))))} disabled={!records}><Wand2 /> Setup guide</Button>
        </>} />
      <div className="flex flex-col gap-5 px-6 pt-4">
        {error && <ErrorBox message={error} onRetry={check} />}
        <div className="overflow-hidden rounded-lg border bg-card">
          <table className="w-full text-[13px]">
            <thead className="border-b bg-panel/60 text-xs text-muted-foreground"><tr className="h-9 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Domain</th><th>Status</th><th>Records</th><th className="w-24">People</th></tr></thead>
            <tbody><tr className="h-12 [&>td]:px-4">
              <td><span className="flex items-center gap-2 font-semibold"><Star className="size-3.5 fill-current text-ink-2" aria-label="Primary domain" />{nav.domain}</span></td>
              <td>{!records ? "—" : ok === records.length ? <Status tone="ok">Verified</Status> : <Status tone="warn">{records.length - ok} of {records.length} records to fix</Status>}</td>
              <td><span className="flex gap-3">{(["mx", "spf", "dkim", "dmarc"] as const).map((k) => (
                <span key={k} className="inline-flex items-center gap-1 font-mono text-xs uppercase">{health(k) ? <Check className="size-3.5" aria-hidden="true" /> : <span className="size-1.5 rounded-full bg-destructive" aria-hidden="true" />}{k}<span className="sr-only">{health(k) ? " verified" : " not verified"}</span></span>
              ))}</span></td>
              <td className="tabular-nums">{people ?? "—"}</td>
            </tr></tbody>
          </table>
        </div>

        <Panel title="DNS records" action={<span className="text-xs text-muted-foreground">{checkedAt ? `Checked ${checkedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · ${ok} of ${records?.length ?? 0} detected` : "Checking…"}</span>}>
          <ol className="flex flex-col gap-1 border-b bg-panel px-4 py-3 text-[13px] text-ink-2">
            <li>1. Sign in to the company where you registered {nav.domain} (your DNS host).</li>
            <li>2. Add each record below exactly as shown. Copy the host and value with the copy buttons.</li>
            <li>3. Come back and press <b className="font-medium">Verify records</b>. Changes can take from a few minutes up to a day to appear.</li>
          </ol>
          {!records ? <SkeletonRows n={4} /> : <RecordTable records={records} />}
          <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
            <Button variant="outline" size="sm" asChild><a href={mailto}><Mail /> Send to your DNS admin</a></Button>
            <span className="text-xs text-muted-foreground">Opens an email with every record, ready to forward.</span>
          </div>
        </Panel>
        <DeliverabilitySection nav={nav} />
        <p className="text-xs text-muted-foreground">Adding a second domain to a workspace isn’t available yet: every person’s address is on {nav.domain}.</p>
      </div>
      {wizard !== null && records && <Wizard step={wizard} records={records} domain={nav.domain} checking={checking} onVerify={check} onStep={setWizard} onClose={() => setWizard(null)} />}
    </div>
  )
}

function Wizard({ step, records, domain, checking, onVerify, onStep, onClose }: { step: number; records: DnsRecord[]; domain: string; checking: boolean; onVerify: () => void; onStep: (n: number) => void; onClose: () => void }) {
  const done = step >= STEPS.length
  const s = STEPS[Math.min(step, STEPS.length - 1)]!
  const rs = records.filter((r) => recordKind(r).key === s.key)
  const passed = (k: string) => { const x = records.filter((r) => recordKind(r).key === k); return x.length > 0 && x.every((r) => r.status === "ok") }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90vh] w-full max-w-3xl flex-col gap-0 p-0 sm:max-w-3xl" data-dns-wizard>
        <header className="flex items-center gap-3 border-b px-5 py-3 pe-12">
          <DialogTitle className="flex-1 text-sm font-semibold">Set up mail for {domain}</DialogTitle>
          <DialogDescription className="sr-only">Four DNS steps, each with a live check.</DialogDescription>
        </header>
        <ol className="flex border-b px-5" aria-label="Steps">
          {STEPS.map((x, i) => (
            <li key={x.key} className="flex-1">
              <button type="button" onClick={() => onStep(i)} aria-current={i === step ? "step" : undefined}
                className={cn("flex h-11 w-full items-center gap-2 border-b-2 text-start text-[13px]", i === step ? "border-brand font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
                <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-[11px]", passed(x.key) && "border-foreground bg-foreground text-background")}>{passed(x.key) ? <Check className="size-3" /> : i + 1}</span>
                <span className="truncate">{x.title}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {done ? (
            <div className="flex flex-col gap-2 py-6 text-[13px]">
              <p className="text-base font-semibold">{STEPS.every((x) => passed(x.key)) ? "All records are in place." : "You’ve been through every step."}</p>
              <p className="text-muted-foreground">{STEPS.every((x) => passed(x.key)) ? "Mail to and from your domain is routed, authorised, signed and protected." : `${STEPS.filter((x) => !passed(x.key)).map((x) => x.title.toLowerCase()).join(", ")} still ${STEPS.filter((x) => !passed(x.key)).length === 1 ? "needs" : "need"} attention. DNS changes can take a while to appear; verify again later.`}</p>
            </div>
          ) : <>
            <p className="mb-3 text-[13px] text-ink-2">{s.why}</p>
            <div className="overflow-hidden rounded-lg border bg-card">{rs.length ? <RecordTable records={rs} /> : <p className="p-4 text-[13px] text-muted-foreground">Stalwart doesn’t recommend a record for this step.</p>}</div>
          </>}
        </div>
        <footer className="flex items-center gap-2 border-t px-5 py-3">
          <Button variant="outline" onClick={onVerify} disabled={checking}><RotateCw className={checking ? "animate-spin" : undefined} /> Verify</Button>
          <span className="text-xs text-muted-foreground">{done ? "" : passed(s.key) ? "Detected. You can continue." : "Not detected yet."}</span>
          <Button variant="ghost" className="ms-auto" disabled={step === 0} onClick={() => onStep(step - 1)}><ChevronLeft /> Back</Button>
          {done ? <Button onClick={onClose}>Finish</Button> : <Button onClick={() => onStep(step + 1)}>{step === STEPS.length - 1 ? "Review" : "Next"} <ChevronRight /></Button>}
        </footer>
      </DialogContent>
    </Dialog>
  )
}
