// Admin › Billing (spec §3.10): seats from the real people count and storage defaults. No payment provider is
// connected (that needs the founder's decision), so there are no plans, prices or invoices to show.
import { CreditCard } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { admin, type AdminUser } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { QUOTAS } from "./People"
import { ErrorBox, PageHeader, Panel, Row, errText, size } from "./ui"

export function BillingPage({ nav }: { nav: AdminNav }) {
  const [users, setUsers] = useState<AdminUser[] | null>(null)
  const [storage, setStorage] = useState<{ defaultQuotaBytes: number; withoutLimit: string[] } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    setError(null)
    admin.users().then(setUsers).catch((e) => setError(errText(e)))
    admin.storage().then(setStorage).catch((e) => setError(errText(e)))
  }, [])
  useEffect(() => { load() }, [load])
  const active = users?.filter((u) => u.status === "active").length ?? 0
  const suspended = (users?.length ?? 0) - active
  const allocated = users?.reduce((a, u) => a + (u.quotaBytes ?? 0), 0) ?? 0
  const used = users?.reduce((a, u) => a + (u.usedBytes ?? 0), 0) ?? 0
  const setStore = async (patch: { defaultQuotaBytes?: number; applyToUnlimited?: boolean }, msg: string) => {
    setBusy(true)
    try { setStorage(await admin.setStorage(patch)); nav.notify(msg); admin.users().then(setUsers).catch(() => undefined) } catch (e) { nav.notify(errText(e)) }
    setBusy(false)
  }

  return (
    <div data-admin-page="billing">
      <PageHeader title="Billing" subtitle="Seats and storage for your workspace." />
      <div className="flex flex-col gap-5 px-6 pt-5">
        {error && <ErrorBox message={error} onRetry={load} />}
        <div className="flex items-start gap-3 rounded-lg border bg-panel px-4 py-3 text-[13px]" role="status" data-billing-status>
          <CreditCard className="mt-0.5 size-4 shrink-0 stroke-[1.5]" aria-hidden="true" />
          <div><p className="font-medium">Billing isn’t connected yet.</p>
            <p className="text-muted-foreground">Plans, prices, payment methods and invoices will appear here once billing is set up. Nothing is charged today.</p></div>
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Seats">
            {!users ? <div className="p-4"><Skeleton className="h-28" /></div> : (
              <table className="w-full text-[13px]">
                <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Seat type</th><th className="!text-end">In use</th></tr></thead>
                <tbody>
                  <tr className="h-10 border-b [&>td]:px-4"><td>Active people</td><td className="text-end tabular-nums">{active}</td></tr>
                  <tr className="h-10 border-b [&>td]:px-4"><td>Suspended people <span className="text-xs text-muted-foreground">(still hold a mailbox)</span></td><td className="text-end tabular-nums">{suspended}</td></tr>
                  <tr className="h-10 font-medium [&>td]:px-4"><td>Total seats</td><td className="text-end tabular-nums" data-seats>{users.length}</td></tr>
                </tbody>
              </table>
            )}
            <div className="border-t px-4 py-2.5"><Button variant="link" size="sm" className="h-auto px-0" onClick={() => nav.go("people")}>Manage people</Button></div>
          </Panel>
          <Panel title="Storage">
            {!users || !storage ? <div className="p-4"><Skeleton className="h-28" /></div> : <>
              <Row label="In use" help={`Across ${users.length} mailboxes.`}><span className="font-mono text-[13px] tabular-nums">{size(used)}</span></Row>
              <Row label="Allocated" help={storage.withoutLimit.length ? `${storage.withoutLimit.length} ${storage.withoutLimit.length === 1 ? "person has" : "people have"} no limit.` : "Every mailbox has a limit."}><span className="font-mono text-[13px] tabular-nums">{size(allocated)}</span></Row>
              <Row label="Default per person" help="New people get this limit. Change one person’s limit on their page." htmlFor="b-quota">
                <Select value={String(storage.defaultQuotaBytes)} onValueChange={(v) => void setStore({ defaultQuotaBytes: Number(v) }, "Default storage saved")}>
                  <SelectTrigger id="b-quota" className="w-32" disabled={busy}><SelectValue /></SelectTrigger>
                  <SelectContent>{Array.from(new Set([...QUOTAS, storage.defaultQuotaBytes])).sort((a, b) => a - b).map((q) => <SelectItem key={q} value={String(q)}>{size(q)}</SelectItem>)}</SelectContent>
                </Select>
              </Row>
              {storage.withoutLimit.length > 0 && <Row label="People without a limit" help={storage.withoutLimit.join(", ")}><Button variant="outline" size="sm" disabled={busy} onClick={() => void setStore({ applyToUnlimited: true }, "Default storage applied")}>Apply default</Button></Row>}
            </>}
          </Panel>
        </div>
      </div>
    </div>
  )
}
