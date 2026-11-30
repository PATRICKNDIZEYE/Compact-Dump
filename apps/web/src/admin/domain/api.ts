// Client for the "bring your domain" API (/api/v1/admin/domains/*, see services/gateway/src/domains_setup.rs).
import { AdminError } from "@/adminApi"
import { authHeaders } from "@/jmap"

export type RecordStatus = "ok" | "missing" | "conflict" | "unknown"
export type DomainStatus = "pending" | "verified" | "records_ready" | "live"

export interface DomainRecord {
  id: string; group: string; type: string; name: string; value: string; purpose: string; required: boolean
  status: RecordStatus; detail: string; found: string[]
}
export interface RegistrarInfo { id: string; name: string; url: string; steps: string[]; notes: string[]; oneClick: boolean }
export interface DomainWarning { id: string; level: "info" | "warn"; title: string; body: string }
export interface DomainReport {
  domain: string; primary: boolean; status: DomainStatus; verified: boolean; recordsReady: boolean
  verification: { name: string; value: string; status: RecordStatus; detail: string } | null
  nameservers: string[]; delegated: boolean | null; registrar: RegistrarInfo | null; genericSteps: string[]
  records: DomainRecord[]; warnings: DomainWarning[]; mailHost: string
  mx: { hosts: string[]; ttl: number | null; ours: boolean; elsewhere: boolean }
  spfLookups: { count: number; limit: number; incomplete: boolean } | null
  checkedAt: string | null; nextCheckAt: string | null; addedAt: string | null; notified?: boolean; devTrusted?: boolean; people?: number
}
export interface DomainSummary {
  domain: string; primary: boolean; people: number; status: DomainStatus; verified: boolean; registrar: string | null
  records: { ok: number; total: number }; addedAt: string | null; checkedAt: string | null
}
export interface CutoverStep { id: string; title: string; status: "done" | "todo" | "doing" | "waiting" | "skipped"; detail: string }
export interface Cutover {
  domain: string; steps: CutoverStep[]; current: string | null; mailHost: string
  mx: DomainReport["mx"]; imports: { jobs: number; firstPassDone: boolean; lastSyncAt: string | null }
}
export interface WrittenRecord { type: string; name: string; outcome: "created" | "updated" | "unchanged" | "kept" | "failed"; detail: string }
export interface CloudflareResult { zone: { id: string; name: string }; written: WrittenRecord[]; failed: number; tokenStored: boolean; report: DomainReport }

async function req<T>(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<T> {
  const res = await fetch(`/api/v1/admin/domains${path}`, {
    method,
    headers: { ...authHeaders(), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...extra },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (res.status === 204) return undefined as T
  const json = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & T
  if (!res.ok) {
    const raw = json.error?.message
    throw new AdminError(raw ? raw.charAt(0).toUpperCase() + raw.slice(1) + (/[.!?]$/.test(raw) ? "" : ".") : `Request failed (${res.status}).`, res.status, json.error?.code)
  }
  return json
}

const enc = encodeURIComponent

export const domains = {
  list: () => req<{ primary: string; domains: DomainSummary[] }>("GET", ""),
  add: (domain: string) => req<DomainReport>("POST", "", { domain }),
  get: (d: string) => req<DomainReport>("GET", `/${enc(d)}`),
  check: (d: string) => req<DomainReport>("POST", `/${enc(d)}/check`, {}),
  remove: (d: string) => req<void>("DELETE", `/${enc(d)}`, undefined, { "x-fllare-confirm": d }),
  sendSteps: (d: string, to: string[], note: string) => req<{ sentTo: string[] }>("POST", `/${enc(d)}/send-steps`, { to, note }),
  cloudflareVerify: (d: string, token: string) => req<{ ok: true; zone: { id: string; name: string } }>("POST", `/${enc(d)}/cloudflare/verify`, { token }),
  cloudflareApply: (d: string, token: string, includeMx: boolean) => req<CloudflareResult>("POST", `/${enc(d)}/cloudflare/apply`, { token, includeMx }),
  cutover: (d: string) => req<Cutover>("GET", `/${enc(d)}/cutover`),
}

/** Hostname as a label inside a zone: `_dmarc.acme.com` in `acme.com` is `_dmarc`, the apex is `@`. Some registrars want this form. */
export function relativeHost(name: string, domain: string): string {
  if (name === domain) return "@"
  return name.endsWith(`.${domain}`) ? name.slice(0, -(domain.length + 1)) : name
}

export const STATUS_WORDS: Record<DomainStatus, string> = {
  pending: "Waiting for ownership proof", verified: "Adding records", records_ready: "Records ready", live: "Live",
}

/** Required records first, then recommended; within each, the setup order. */
const ORDER = ["verify", "mx", "spf", "dkim", "dmarc", "mta_sts", "tls_rpt", "autoconfig", "srv"]
export function sortRecords(rs: DomainRecord[]): DomainRecord[] {
  return [...rs].sort((a, b) => Number(b.required) - Number(a.required) || ORDER.indexOf(a.group) - ORDER.indexOf(b.group))
}

export const GROUP_TITLES: Record<string, string> = {
  verify: "Ownership", mx: "Receive mail", spf: "SPF", dkim: "DKIM", dmarc: "DMARC", mta_sts: "MTA-STS", tls_rpt: "TLS reporting", autoconfig: "Mail app setup", srv: "App discovery",
}

export function ttlWords(secs: number | null): string {
  if (secs === null) return "—"
  if (secs >= 86400) return `${Math.round(secs / 86400)} day${secs >= 172800 ? "s" : ""}`
  if (secs >= 3600) return `${Math.round(secs / 3600)} h`
  return secs >= 120 ? `${Math.round(secs / 60)} min` : `${secs} s`
}
