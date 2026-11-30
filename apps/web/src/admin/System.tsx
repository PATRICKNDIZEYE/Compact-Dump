// Admin › System health: is the service up, is it backed up, and what is going wrong in people's browsers. Real data only.
import { ChevronDown, ChevronRight, RotateCw } from "lucide-react"
import { Fragment, useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { admin, type ErrorGroup, type SystemHealth } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { Chip, device, ErrorBox, ago, Empty, PageHeader, Panel, Status, errText, size, stamp } from "./ui"

export function uptime(seconds: number): string {
  if (seconds < 90) return `${seconds} s`
  const m = Math.floor(seconds / 60)
  if (m < 90) return `${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h} h ${m % 60} min`
  return `${Math.floor(h / 24)} days ${h % 24} h`
}

/** A backup older than this is "late": nightly backups plus some slack. */
export const BACKUP_LATE_HOURS = 36

function Card({ label, children, sub }: { label: string; children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="flex min-h-[100px] flex-col gap-1 rounded-lg border bg-card p-4">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="text-[15px] leading-6 font-medium">{children}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

function BackupCard({ b }: { b: SystemHealth["backup"] }) {
  if (!b.configured) return <Card label="Last backup" sub="The gateway doesn’t know where backups are written. Set FLLARE_BACKUP_MARKER (see deploy/BACKUPS.md).">{<Status tone="off">Not set up</Status>}</Card>
  if (!b.found) return <Card label="Last backup" sub="No backup has reported yet. Run scripts/backup.sh, then schedule it nightly.">{<Status tone="bad">Never</Status>}</Card>
  if (b.readable === false) return <Card label="Last backup" sub="The backup marker file can’t be read.">{<Status tone="bad">Unreadable</Status>}</Card>
  const late = (b.ageHours ?? 0) > BACKUP_LATE_HOURS
  const tone = !b.at ? "bad" : b.lastError || late ? "warn" : "ok"
  return (
    <Card label="Last backup"
      sub={<>
        {b.at ? <>{b.file ? `${size(b.bytes)} · ` : ""}{b.encrypted ? "encrypted" : "not encrypted"} · {b.verified ? "restore-checked" : "not restore-checked"}</> : "No backup has completed yet."}
        {b.lastError && <span className="block text-destructive" data-backup-error>Latest attempt failed {ago(b.lastError.at).toLowerCase()}: {b.lastError.error}</span>}
      </>}>
      <Status tone={tone}>{b.at ? `${ago(b.at)}${late ? " (late)" : ""}` : "Failed"}</Status>
    </Card>
  )
}

function Row({ g, open, onToggle, onDismiss }: { g: ErrorGroup; open: boolean; onToggle: () => void; onDismiss: () => void }) {
  return (
    <Fragment>
      <tr className="border-b align-top [&>td]:px-4 [&>td]:py-2.5" data-error-row data-fingerprint={g.fingerprint}>
        <td className="w-8 ps-2">
          <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} details for ${g.message.slice(0, 60)}`} className="inline-flex size-6 items-center justify-center rounded hover:bg-panel-2">
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </button>
        </td>
        <td className="max-w-0 min-w-64">
          <div className="line-clamp-2 font-mono text-xs break-words" data-error-message>{g.message}</div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground"><span>{g.route || "—"}</span><span>build {g.version || "unknown"}</span></div>
        </td>
        <td><Chip>{g.source === "server" ? "Server" : "Browser"}</Chip></td>
        <td className="text-end tabular-nums" data-error-count>{g.count.toLocaleString()}</td>
        <td className="whitespace-nowrap text-muted-foreground" title={stamp(g.lastSeen)}>{ago(g.lastSeen)}</td>
        <td className="text-end"><Button variant="ghost" size="sm" onClick={onDismiss} aria-label={`Dismiss: ${g.message.slice(0, 60)}`}>Dismiss</Button></td>
      </tr>
      {open && (
        <tr className="border-b bg-panel/50"><td />
          <td colSpan={5} className="px-4 py-3">
            <dl className="mb-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
              <dt className="text-muted-foreground">First seen</dt><dd>{stamp(g.firstSeen)}</dd>
              <dt className="text-muted-foreground">Last seen</dt><dd>{stamp(g.lastSeen)}</dd>
              {g.source === "client" && <><dt className="text-muted-foreground">Browser</dt><dd>{device(g.agent)}</dd></>}
              {g.user && <><dt className="text-muted-foreground">Person</dt><dd className="font-mono">{g.user}</dd></>}
            </dl>
            <pre className="max-h-56 overflow-auto rounded-md border bg-background p-3 font-mono text-xs leading-5 whitespace-pre-wrap" data-error-stack>{g.stack || "No stack was reported."}</pre>
          </td>
        </tr>
      )}
    </Fragment>
  )
}

export function SystemPage({ nav }: { nav: AdminNav }) {
  const [data, setData] = useState<SystemHealth | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(() => {
    setError(null); setBusy(true)
    admin.system().then(setData).catch((e) => setError(errText(e))).finally(() => setBusy(false))
  }, [])
  useEffect(() => { load() }, [load])
  const dismiss = (g: ErrorGroup) => {
    admin.dismissError(g.fingerprint).then(() => { setData((d) => d && { ...d, errors: { ...d.errors, groups: d.errors.groups.filter((x) => x.fingerprint !== g.fingerprint) } }); nav.notify("Dismissed. It comes back if it happens again.") }).catch((e) => nav.notify(errText(e)))
  }
  const groups = data?.errors.groups ?? []

  return (
    <div data-admin-page="system">
      <PageHeader title="System health" subtitle="Whether Fllare is running, backed up, and what is going wrong for people."
        actions={<Button variant="outline" size="sm" onClick={load} disabled={busy} aria-label="Refresh system health"><RotateCw className={busy ? "animate-spin" : undefined} /> Refresh</Button>} />
      <div className="flex flex-col gap-5 px-6 pt-5">
        {error && <ErrorBox message={error} onRetry={load} />}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {data ? <>
            <Card label="Mail server" sub={`Answered in ${data.stalwart.latencyMs} ms`}><Status tone={data.stalwart.reachable ? "ok" : "bad"}>{data.stalwart.reachable ? "Reachable" : "Not reachable"}</Status></Card>
            <Card label="Outgoing queue" sub={data.queue.available ? "Messages waiting to be delivered or retried" : data.queue.reason}>
              {data.queue.available ? <Status tone={(data.queue.messages ?? 0) > 50 ? "warn" : "ok"}>{data.queue.messages} {data.queue.messages === 1 ? "message" : "messages"}</Status> : <Status tone="off">Not available</Status>}
            </Card>
            <BackupCard b={data.backup} />
            <Card label="Gateway" sub={<>Up {uptime(data.gateway.uptimeSeconds)}{data.gateway.production ? "" : " · development mode"}</>}><span className="font-mono text-[13px]" data-version>{data.gateway.version}+{data.gateway.build}</span></Card>
          </> : Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[100px] rounded-lg" />)}
        </div>

        <Panel title="Errors people ran into" action={data && <span className="text-xs text-muted-foreground tabular-nums">{data.errors.last24h} in the last 24 hours · kept {data.errors.retentionDays} days</span>}>
          {!data ? <div className="p-4"><Skeleton className="h-24" /></div> : groups.length === 0 ? (
            <Empty>No errors reported. Crashes in the browser and server errors show up here, grouped by cause.</Empty>
          ) : (
            <table className="w-full text-[13px]" data-errors>
              <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th className="w-8"><span className="sr-only">Details</span></th><th>Error</th><th className="w-24">Where</th><th className="w-20 text-end">Times</th><th className="w-28">Last seen</th><th className="w-24"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{groups.map((g) => <Row key={g.fingerprint} g={g} open={open === g.fingerprint} onToggle={() => setOpen(open === g.fingerprint ? null : g.fingerprint)} onDismiss={() => dismiss(g)} />)}</tbody>
            </table>
          )}
        </Panel>
        <p className="text-xs text-muted-foreground">Reports hold the error text, the screen, the app build and the browser type. They never include mail, and email addresses are masked.</p>
      </div>
    </div>
  )
}
