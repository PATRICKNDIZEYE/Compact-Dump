// Admin › Reports (spec §3.9): mail volume per day and storage per person, counted from the mailboxes themselves.
import { RotateCw } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { PersonAvatar } from "@/frame/bits"
import { admin, type Reports } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { BarChart, ErrorBox, PageHeader, Panel, Stat, errText, size } from "./ui"

const dayLabel = (iso: string, n: number) => new Date(`${iso}T00:00:00Z`).toLocaleDateString([], n <= 7 ? { weekday: "short", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" })

export function ReportsPage({ nav }: { nav: AdminNav }) {
  const [days, setDays] = useState("7")
  const [data, setData] = useState<Reports | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<"chart" | "table">("chart")
  const load = useCallback((refresh = false) => {
    setError(null); setBusy(true)
    admin.reports(Number(days), refresh).then(setData).catch((e) => setError(errText(e))).finally(() => setBusy(false))
  }, [days])
  useEffect(() => { setData(null); load() }, [load])
  const maxUsed = Math.max(1, ...(data?.storage.map((s) => s.usedBytes) ?? [1]))
  const n = Number(days)

  return (
    <div data-admin-page="reports">
      <PageHeader title="Reports" subtitle="Mail traffic and storage across the workspace."
        actions={<>
          <Select value={days} onValueChange={setDays}><SelectTrigger className="h-8 w-36" aria-label="Period"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="7">Last 7 days</SelectItem><SelectItem value="14">Last 14 days</SelectItem><SelectItem value="30">Last 30 days</SelectItem></SelectContent></Select>
          <Button variant="outline" size="sm" onClick={() => load(true)} disabled={busy}><RotateCw className={busy ? "animate-spin" : undefined} /> Recount</Button>
        </>} />
      <div className="flex flex-col gap-5 px-6 pt-5">
        {error && <ErrorBox message={error} onRetry={() => load()} />}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {data ? <>
            <Stat label="Received" value={data.mail.totals.received.toLocaleString()} sub={`${(data.mail.totals.received / n).toFixed(1)} a day`} />
            <Stat label="Sent" value={data.mail.totals.sent.toLocaleString()} sub={`${(data.mail.totals.sent / n).toFixed(1)} a day`} />
            <Stat label="Bounce notices" value={data.mail.totals.bounced} sub={data.mail.totals.sent ? `${((data.mail.totals.bounced / data.mail.totals.sent) * 100).toFixed(1)} % of sent` : "Nothing sent"} />
            <Stat label="Web sign-ins" value={data.signins.ok} sub={`${data.signins.failed} failed attempts`} onClick={() => nav.go("security")} />
          </> : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[100px] rounded-lg" />)}
        </div>

        <Panel title="Mail per day" action={
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground">UTC days</span>
            <div role="radiogroup" aria-label="Show as" className="inline-flex rounded-md border bg-panel p-0.5">
              {(["chart", "table"] as const).map((v) => <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={cn("h-6 rounded px-2 text-xs capitalize", view === v ? "border bg-background font-medium" : "text-muted-foreground")}>{v}</button>)}
            </div>
          </div>} bodyClassName="p-4">
          {!data ? <Skeleton className="h-[230px]" /> : view === "chart" ? (
            <BarChart label="Messages received and sent per day" height={200}
              data={data.mail.days.map((d) => ({ key: d.date, label: dayLabel(d.date, n), values: [d.received, d.sent] }))}
              series={[{ name: "Received", className: "bg-brand" }, { name: "Sent", className: "bg-muted-foreground" }]} />
          ) : (
            <table className="w-full text-[13px]" data-mail-table>
              <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-2 [&>th]:text-start [&>th]:font-medium"><th>Day</th><th className="!text-end">Received</th><th className="!text-end">Sent</th></tr></thead>
              <tbody>{data.mail.days.map((d) => <tr key={d.date} className="h-8 border-b last:border-b-0 [&>td]:px-2"><td className="font-mono text-xs">{d.date}</td><td className="text-end tabular-nums">{d.received}</td><td className="text-end tabular-nums">{d.sent}</td></tr>)}</tbody>
            </table>
          )}
          {data && <p className="mt-3 text-xs text-muted-foreground">Counted from {data.mail.mailboxes} mailboxes{data.mail.unavailable ? ` (${data.mail.unavailable} couldn’t be read)` : ""}. Received is everything that arrived in any folder; sent is what’s in Sent. Refreshed every 5 minutes.</p>}
        </Panel>

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Storage per person" action={data && <span className="text-xs text-muted-foreground">{size(data.storage.reduce((a, s) => a + s.usedBytes, 0))} in total</span>}>
            {!data ? <div className="p-4"><Skeleton className="h-48" /></div> : (
              <ul data-storage>{data.storage.map((s) => (
                <li key={s.id} className="grid h-10 grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_88px] items-center gap-3 border-b px-4 text-[13px] last:border-b-0">
                  <button type="button" onClick={() => nav.go("people", s.id)} className="flex min-w-0 items-center gap-2 text-start hover:underline"><PersonAvatar name={s.name} email={s.email} size={20} /><span className="truncate">{s.name}</span></button>
                  <div className="h-2 overflow-hidden rounded-full bg-panel-2" role="img" aria-label={`${size(s.usedBytes)}`}><div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(s.usedBytes ? 1 : 0, (s.usedBytes / maxUsed) * 100)}%` }} /></div>
                  <span className="text-end font-mono text-xs tabular-nums">{size(s.usedBytes)}</span>
                </li>
              ))}</ul>
            )}
          </Panel>
          <Panel title="Mail per person" action={<span className="text-xs text-muted-foreground">Last {n} days</span>}>
            {!data ? <div className="p-4"><Skeleton className="h-48" /></div> : (
              <table className="w-full text-[13px]">
                <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Person</th><th className="!text-end">Received</th><th className="!text-end">Sent</th></tr></thead>
                <tbody>{[...data.mail.users].sort((a, b) => b.received + b.sent - a.received - a.sent).map((u) => (
                  <tr key={u.email} className="h-10 border-b last:border-b-0 [&>td]:px-4"><td className="truncate">{u.email}</td><td className="text-end tabular-nums">{u.received}</td><td className="text-end tabular-nums">{u.sent}</td></tr>
                ))}</tbody>
              </table>
            )}
          </Panel>
        </div>
        <p className="text-xs text-muted-foreground">Delivery traces and spam statistics come from the mail server’s telemetry, which this edition doesn’t provide, so they aren’t shown.</p>
      </div>
    </div>
  )
}
