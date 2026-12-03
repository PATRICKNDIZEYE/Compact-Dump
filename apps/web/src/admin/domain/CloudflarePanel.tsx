// Cloudflare one-click: paste a scoped API token, check it, and Compact writes the records. The token is used
// for the request only; it is not stored.
import { Check, CircleAlert, KeyRound } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Chip, Panel, errText } from "../ui"
import { domains, type CloudflareResult, type DomainReport } from "./api"

const OUTCOME: Record<string, string> = { created: "Added", updated: "Updated", unchanged: "Already there", kept: "Left alone", failed: "Failed" }

export function CloudflarePanel({ domain, detected, mxFirst, onDone }: { domain: string; detected: boolean; mxFirst?: boolean; onDone: (r: DomainReport) => void }) {
  const [open, setOpen] = useState(detected || Boolean(mxFirst))
  useEffect(() => { if (detected) setOpen(true) }, [detected])
  const [token, setToken] = useState("")
  const [includeMx, setIncludeMx] = useState(Boolean(mxFirst))
  const [zone, setZone] = useState<string | null>(null)
  const [busy, setBusy] = useState<"verify" | "apply" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CloudflareResult | null>(null)

  const verify = async () => {
    setBusy("verify"); setError(null); setZone(null)
    try { setZone((await domains.cloudflareVerify(domain, token)).zone.name) } catch (e) { setError(errText(e)) } finally { setBusy(null) }
  }
  const apply = async () => {
    setBusy("apply"); setError(null)
    try {
      const r = await domains.cloudflareApply(domain, token, includeMx)
      setResult(r); setToken(""); onDone(r.report)
    } catch (e) { setError(errText(e)) } finally { setBusy(null) }
  }

  if (!open) {
    return (
      <div data-cloudflare>
        <Panel title="Cloudflare one-click">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13px]">
            <span className="min-w-0 flex-1 text-muted-foreground">Is your DNS on Cloudflare? Paste an API token and we publish every record for you.</span>
            <Button variant="outline" size="sm" onClick={() => setOpen(true)}><KeyRound /> Use Cloudflare</Button>
          </div>
        </Panel>
      </div>
    )
  }
  return (
    <div data-cloudflare>
      <Panel title={<span className="flex items-center gap-2">Cloudflare one-click {detected && <Chip>Your DNS is on Cloudflare</Chip>}</span>}>
        <div className="flex flex-col gap-4 px-4 py-4 text-[13px]">
          <ol className="flex list-decimal flex-col gap-1 ps-5 text-ink-2">
            <li>In Cloudflare open <b className="font-medium">My Profile</b>, then <b className="font-medium">API Tokens</b>, then <b className="font-medium">Create Token</b>.</li>
            <li>Pick the <b className="font-medium">Edit zone DNS</b> template. Under Zone Resources choose <b className="font-medium">Include › Specific zone › {domain.split(".").slice(-2).join(".")}</b>.</li>
            <li>Create it and paste the token here. It is used once and not saved.</li>
          </ol>
          <Field>
            <FieldLabel htmlFor="cf-token">API token</FieldLabel>
            <Input id="cf-token" type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => { setToken(e.target.value); setZone(null); setResult(null) }} placeholder="Paste the token" />
            <FieldDescription>Scoped to one zone with DNS edit only. It cannot read or change anything else in your account.</FieldDescription>
          </Field>
          <label className="flex items-start gap-2 text-[13px]">
            <Checkbox checked={includeMx} onCheckedChange={(c) => setIncludeMx(c === true)} aria-label="Also switch the MX record now" className="mt-0.5" />
            <span><b className="font-medium">Also switch the MX record to Compact now.</b> <span className="text-muted-foreground">Leave this off while people still receive mail somewhere else. New mail goes to Compact as soon as DNS updates (see Cut-over).</span></span>
          </label>
          {error && <FieldError role="alert" data-cf-error>{error}</FieldError>}
          {zone && !result && <p className="flex items-center gap-2" data-cf-zone><Check className="size-4" aria-hidden="true" /> Token works. Found the zone <b className="font-medium">{zone}</b>.</p>}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={verify} disabled={busy !== null || token.trim().length < 20} data-cf-verify>{busy === "verify" ? "Checking…" : "Check token"}</Button>
            <Button onClick={apply} disabled={busy !== null || !zone} data-cf-apply>{busy === "apply" ? "Writing records…" : "Write the records"}</Button>
          </div>
          {result && (
            <div className="flex flex-col gap-2" data-cf-result>
              <p className="flex items-center gap-2 font-medium">
                {result.failed ? <CircleAlert className="size-4" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
                {result.failed ? `${result.failed} record${result.failed === 1 ? "" : "s"} could not be written.` : `Done in zone ${result.zone.name}. We re-checked the nameservers.`}
              </p>
              <ul className="overflow-hidden rounded-lg border">
                {result.written.map((w, i) => (
                  <li key={i} className="flex items-start gap-3 border-b px-3 py-2 last:border-b-0" data-outcome={w.outcome}>
                    <span className="w-14 shrink-0 font-mono text-xs">{w.type}</span>
                    <span className="min-w-0 flex-1 font-mono text-xs break-all">{w.name}</span>
                    <span className="shrink-0 text-xs"><b className="font-medium">{OUTCOME[w.outcome]}</b><span className="block text-muted-foreground">{w.detail}</span></span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">The token was used for this request only. It was not stored, logged or put in the audit trail. DNS changes can take a few minutes to show at the nameservers; the status above updates by itself.</p>
            </div>
          )}
        </div>
      </Panel>
    </div>
  )
}
