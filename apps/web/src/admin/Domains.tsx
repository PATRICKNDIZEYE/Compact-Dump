// Admin › Domains: every domain of the workspace, "Add domain", and a page per domain (records with live status
// read from the authoritative nameservers, registrar instructions, Cloudflare one-click, cut-over).
import { ChevronRight, Globe, Plus, Star } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import type { AdminNav } from "@/Admin"
import { AddDomainDialog } from "./domain/AddDomain"
import { DomainDetail } from "./domain/DomainDetail"
import { STATUS_WORDS, domains, type DomainSummary } from "./domain/api"
import { DeliverabilitySection } from "./Deliverability"
import { Empty, ErrorBox, PageHeader, SkeletonRows, Status, ago, errText } from "./ui"

/** `#/admin/domains/new` opens the add dialog (the Overview checklist links there). */
export const ADD_ROUTE = "new"

function StatusCell({ d }: { d: DomainSummary }) {
  if (d.primary) return <Status tone="ok">Primary</Status>
  const tone = d.status === "live" ? "ok" : d.status === "pending" ? "pending" : "warn"
  return <Status tone={tone}>{STATUS_WORDS[d.status]}</Status>
}

export function DomainsPage({ nav, openId }: { nav: AdminNav; openId?: string | null }) {
  const [list, setList] = useState<DomainSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => { domains.list().then((r) => { setList(r.domains); setError(null) }).catch((e) => setError(errText(e))) }, [])
  const showing = openId && openId !== ADD_ROUTE ? openId : null
  useEffect(() => { if (!showing) load() }, [load, showing])
  useEffect(() => { if (showing) return; const t = setInterval(load, 20000); return () => clearInterval(t) }, [load, showing])

  if (showing) return <DomainDetail key={showing} domain={showing} nav={nav} />
  const adding = openId === ADD_ROUTE

  return (
    <div data-admin-page="domains">
      <PageHeader title="Domains" subtitle="The domains your workspace sends and receives mail on."
        actions={<Button onClick={() => nav.go("domains", ADD_ROUTE)} data-add-domain-open><Plus /> Add domain</Button>} />
      <div className="flex flex-col gap-5 px-6 pt-4">
        {error && <ErrorBox message={error} onRetry={load} />}
        {!list && !error && <SkeletonRows n={2} />}
        {list && (
          <div className="overflow-hidden rounded-lg border bg-card">
            <table className="w-full text-[13px]" data-domains-table>
              <thead className="border-b bg-panel/60 text-xs text-muted-foreground">
                <tr className="h-9 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Domain</th><th>Status</th><th>Required records</th><th>DNS hosted at</th><th className="w-24">People</th><th className="w-8"><span className="sr-only">Open</span></th></tr>
              </thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.domain} className="h-12 cursor-pointer border-b last:border-b-0 hover:bg-panel/60 [&>td]:px-4" data-domain-row={d.domain} data-status={d.status} onClick={() => nav.go("domains", d.domain)}>
                    <td>
                      <button type="button" className="flex items-center gap-2 font-semibold outline-none focus-visible:underline" onClick={(e) => { e.stopPropagation(); nav.go("domains", d.domain) }}>
                        {d.primary ? <Star className="size-3.5 fill-current text-ink-2" aria-label="Primary domain" /> : <Globe className="size-3.5 text-ink-2" aria-hidden="true" />}{d.domain}
                      </button>
                    </td>
                    <td><StatusCell d={d} /></td>
                    <td className="tabular-nums text-ink-2">{d.records.total ? `${d.records.ok} of ${d.records.total}` : "—"}</td>
                    <td className="text-ink-2">{d.registrar ?? "—"}</td>
                    <td className="tabular-nums">{d.people}</td>
                    <td className="text-muted-foreground"><ChevronRight className="size-4" aria-hidden="true" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 1 && (
              <Empty action={<Button variant="outline" size="sm" onClick={() => nav.go("domains", ADD_ROUTE)}><Plus /> Add a domain</Button>}>
                Bring your own domain to give people addresses like name@yourcompany.com.
              </Empty>
            )}
          </div>
        )}
        {list && list.some((d) => !d.primary && d.checkedAt) && <p className="text-xs text-muted-foreground">Added domains are re-checked at their own nameservers every few minutes until they are ready. Last check {ago(list.filter((d) => d.checkedAt).map((d) => d.checkedAt!).sort().at(-1))}.</p>}
        <DeliverabilitySection nav={nav} />
      </div>
      {adding && <AddDomainDialog onClose={() => nav.go("domains")} onAdded={(d) => nav.go("domains", d)} />}
    </div>
  )
}
