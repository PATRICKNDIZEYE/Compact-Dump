import { useState } from 'react';
import { Link } from 'react-router';
import { CheckCircle2, AlertTriangle, XCircle, HelpCircle, RefreshCw, X } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { CardSkeleton, EmptyState, ErrorState, Spinner } from '@/components/Feedback';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { GatedButton } from '@/components/Gate';
import { HealthPill, Pill } from '@/components/Pill';
import { TechDetails } from '@/components/TechDetails';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api/endpoints';
import { qk, useAction, useHealth } from '@/lib/api/hooks';
import { useV2 } from '@/lib/api/v2';
import type { ErrorGroup } from '@/lib/api/types';
import { deriveChecks, overallStatus, type Check, type Status } from '@/lib/health';
import type { IncidentsResponse } from '@/lib/home';
import { formatDateTime, formatNumber, formatRelative, humanize } from '@/lib/format';
import { cn } from '@/lib/utils';

const ICON = { ok: CheckCircle2, degraded: AlertTriangle, down: XCircle, unknown: HelpCircle } as const;
const EDGE: Record<Status, string> = { ok: 'border-l-ok', degraded: 'border-l-warn', down: 'border-l-bad', unknown: 'border-l-ink-4' };
const ICON_COLOR: Record<Status, string> = { ok: 'text-ok', degraded: 'text-warn', down: 'text-bad', unknown: 'text-ink-4' };
const SERVICES = ['engine', 'gateway', 'queue', 'errors'];

function CheckCard({ c, checkedAt }: { c: Check; checkedAt: string }) {
  const Icon = ICON[c.status];
  return (
    <article data-check={c.id} data-status={c.status} className={cn('flex flex-col rounded-lg border border-l-4 bg-card p-4', EDGE[c.status])}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2"><Icon className={cn('size-4', ICON_COLOR[c.status])} aria-hidden /><h3 className="text-sm font-semibold">{c.name}</h3></div>
        <HealthPill status={c.status} />
      </header>
      <p className="mt-2 text-sm">{c.summary}</p>
      {c.note && <p className="mt-2 rounded bg-secondary px-2 py-1 text-xs text-ink-2">{c.note}</p>}
      {c.details.length > 0 && (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
          {c.details.map((d) => <div key={d.label} className="contents"><dt className="text-muted-foreground">{d.label}</dt><dd className="tnum break-words text-end">{d.value}</dd></div>)}
        </dl>
      )}
      {c.rule && <TechDetails summary="How this is decided" className="mt-3"><p className="text-ink-2">{c.rule}</p></TechDetails>}
      <p className="mt-auto border-t pt-2 text-xs text-ink-4 [&:not(:first-child)]:mt-3" title={formatDateTime(checkedAt)}>Checked {formatRelative(checkedAt)}</p>
    </article>
  );
}

function IncidentStrip() {
  const q = useV2<IncidentsResponse>(['incidents'], '/incidents');
  if (!q.data?.available) return null;
  const open = q.data.data.incidents.filter((i) => i.status !== 'resolved');
  return (
    <Section title="Active incidents" id="incidents" actions={<Link to="/platform/incidents" className="text-xs text-brand hover:underline">Incidents & maintenance</Link>}>
      {open.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">No active incidents.</p> : (
        <ul className="divide-y">{open.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-incident={i.id}>
            <Pill tone={i.severity === 'incident' ? 'bad' : 'warn'}>{humanize(i.status)}</Pill>
            <span className="text-sm font-medium">{i.title}</span>
            <span className="text-xs text-muted-foreground">{i.components.join(', ')}</span>
            <span className="ms-auto text-xs text-ink-4" title={formatDateTime(i.updatedAt)}>Updated {formatRelative(i.updatedAt)}</span>
          </li>))}</ul>
      )}
    </Section>
  );
}

function ErrorRow({ e, onDismiss }: { e: ErrorGroup; onDismiss: () => void }) {
  return (
    <TableRow data-error={e.fingerprint}>
      <TableCell className="max-w-96 whitespace-normal">
        <p className="font-mono text-xs font-medium">{e.message}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{[e.route, e.version && `build ${e.version}`].filter(Boolean).join(' · ')}</p>
        {e.stack && <details className="mt-1 text-xs"><summary className="cursor-pointer text-ink-2">Stack</summary><pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 font-mono text-[11px]" tabIndex={0}>{e.stack}</pre></details>}
      </TableCell>
      <TableCell><Pill tone={e.source === 'server' ? 'bad' : 'neutral'} dot={false}>{e.source === 'server' ? 'Server' : 'App'}</Pill></TableCell>
      <TableCell className="tnum text-end">{formatNumber(e.count)}</TableCell>
      <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(e.lastSeen)}>{formatRelative(e.lastSeen)}</TableCell>
      <TableCell className="text-end"><GatedButton perm="system.dismiss_error" variant="ghost" size="sm" onClick={onDismiss} aria-label={`Dismiss error group: ${e.message}`}><X />Dismiss</GatedButton></TableCell>
    </TableRow>
  );
}

export default function Health() {
  const q = useHealth(); const h = q.data;
  const [dismissing, setDismissing] = useState<ErrorGroup | null>(null);
  const dismiss = useAction((fp: string) => api.dismissError(fp), { success: 'Error group dismissed.', invalidate: [qk.health, ['audit']], toastError: false });
  const overall = h ? overallStatus(h) : null;
  const banner = overall && ({ ok: ['All systems operational', 'ok'], degraded: ['Some systems need attention', 'warn'], down: ['A system is down or failing', 'bad'], unknown: ['Status unknown', 'neutral'] } as const)[overall];
  const checks = h ? deriveChecks(h).filter((c) => SERVICES.includes(c.id)) : [];
  const groups = h?.errors?.groups ?? [];
  return (
    <>
      <PageHeader title="Service health" description="Live state of the mail engine, gateway, queue and errors. Refreshes every 30 seconds while you are here."
        actions={<>{h?.checkedAt && <span className="text-xs text-muted-foreground" title={formatDateTime(h.checkedAt)}>Checked {formatRelative(h.checkedAt)}</span>}<Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button></>} />
      {q.isPending ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <CardSkeleton key={i} />)}</div>
        : q.isError && !h ? <ErrorState error={q.error} title="Health check unavailable" onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : h && banner && overall && (
          <div className="grid gap-5">
            {q.isError && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">The last refresh failed. Showing the previous results.</p>}
            <div role="status" data-overall={overall} className={cn('flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium', { ok: 'bg-ok-tint text-ok', warn: 'bg-warn-tint text-warn', bad: 'bg-bad-tint text-bad', neutral: 'bg-secondary text-ink-2' }[banner[1]])}>
              {(() => { const I = ICON[overall]; return <I className="size-4" aria-hidden />; })()}{banner[0]}
            </div>
            <IncidentStrip />
            <section aria-label="Services" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{checks.map((c) => <CheckCard key={c.id} c={c} checkedAt={h.checkedAt ?? ''} />)}</section>
            <p className="text-xs text-muted-foreground">Backups are on <Link to="/platform/backups" className="text-brand hover:underline">Backups</Link>, scheduled work on <Link to="/platform/jobs" className="text-brand hover:underline">Background jobs</Link>, and versions on <Link to="/platform/engine" className="text-brand hover:underline">Engine & versions</Link>.</p>
            <Section title="Error groups" description={`Grouped by cause, kept ${h.errors?.retentionDays ?? 0} days. Dismiss a group once it is understood.`} id="errors">
              {groups.length === 0 ? <EmptyState title="No errors recorded" body="Server and app errors appear here, grouped." /> : (
                <Table>
                  <caption className="sr-only">Error groups</caption>
                  <TableHeader><TableRow><TableHead>Error</TableHead><TableHead>Source</TableHead><TableHead className="text-end">Events</TableHead><TableHead>Last seen</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                  <TableBody>{groups.map((e) => <ErrorRow key={e.fingerprint} e={e} onDismiss={() => setDismissing(e)} />)}</TableBody>
                </Table>
              )}
            </Section>
          </div>
        )}
      {dismissing && <ConfirmDialog open onOpenChange={(o) => !o && setDismissing(null)} spec={{ title: 'Dismiss this error group?', description: <>It disappears from this list and from the alert counts until the same error happens again. Recorded in the audit log.<p className="mt-2 break-words font-mono text-xs">{dismissing.message}</p></>, confirmLabel: 'Dismiss', onConfirm: () => dismiss.mutateAsync(dismissing.fingerprint) }} />}
    </>
  );
}
