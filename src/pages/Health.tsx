import { CheckCircle2, AlertTriangle, XCircle, HelpCircle, RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { CardSkeleton, ErrorState, Spinner } from '@/components/Feedback';
import { HealthPill, Pill, healthTone } from '@/components/Pill';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { useHealth } from '@/lib/api/hooks';
import type { HealthCheck, HealthStatus } from '@/lib/api/types';
import { formatDateTime, formatDuration, formatNumber, formatRelative, humanize } from '@/lib/format';
import { cn } from '@/lib/utils';

const ICON = { ok: CheckCircle2, degraded: AlertTriangle, down: XCircle, unknown: HelpCircle } as const;
const EDGE: Record<HealthStatus, string> = { ok: 'border-l-ok', degraded: 'border-l-warn', down: 'border-l-bad', unknown: 'border-l-ink-4' };
const ICON_COLOR: Record<HealthStatus, string> = { ok: 'text-ok', degraded: 'text-warn', down: 'text-bad', unknown: 'text-ink-4' };

function detailValue(k: string, v: string | number | boolean | null): string {
  if (v === null) return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string' && /_at$/.test(k)) return formatRelative(v);
  if (typeof v === 'number') return k.endsWith('_s') ? formatDuration(v * 1000) : k.endsWith('_ms') ? formatDuration(v) : k.endsWith('_pct') ? `${v}%` : k.endsWith('_gb') ? `${v} GB` : k.endsWith('_h') ? `${v} h` : k.endsWith('_min') ? `${v} min` : formatNumber(v);
  return v;
}
const detailLabel = (k: string) => humanize(k.replace(/_(at|s|ms|pct|gb|h|min)$/, ''));

function CheckCard({ c }: { c: HealthCheck }) {
  const Icon = ICON[c.status];
  const mismatch = c.id === 'mail_engine' && c.detail.running_version !== c.detail.pinned_version;
  return (
    <article data-check={c.id} data-status={c.status} className={cn('rounded-lg border border-l-4 bg-card p-4', EDGE[c.status])}>
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2"><Icon className={cn('size-4', ICON_COLOR[c.status])} aria-hidden /><h3 className="text-sm font-semibold">{c.name}</h3></div>
        <HealthPill status={c.status} />
      </header>
      <p className="mt-2 text-sm">{c.summary}</p>
      {mismatch && <p className="mt-2 rounded bg-warn-tint px-2 py-1 text-xs text-warn">Running version differs from the pinned version.</p>}
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
        {Object.entries(c.detail).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{detailLabel(k)}</dt><dd className="tnum text-end">{detailValue(k, v)}</dd></div>)}
      </dl>
      <p className="mt-3 border-t pt-2 text-xs text-ink-4"><span title={formatDateTime(c.last_checked_at)}>Checked {formatRelative(c.last_checked_at)}</span>{c.latency_ms !== null && <> · {formatDuration(c.latency_ms)}</>}</p>
    </article>
  );
}

export default function Health() {
  const q = useHealth(); const h = q.data;
  const banner = h && ({ ok: ['All systems operational', 'ok'], degraded: ['Some systems are degraded', 'warn'], down: ['A system is down', 'bad'], unknown: ['Status unknown', 'neutral'] } as const)[h.overall];
  const suite = h?.contract_suite;
  return (
    <>
      <PageHeader title="System health" description="Live checks of the mail engine, gateway, queue, backups and background work. Refreshes every 30 seconds."
        actions={<>{h && <span className="text-xs text-muted-foreground">Updated {formatRelative(h.generated_at)}</span>}<Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button></>} />
      {q.isPending ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}</div>
        : q.isError && !h ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : h && banner && (
          <div className="grid gap-5">
            {q.isError && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">The last refresh failed. Showing the previous results.</p>}
            <div role="status" data-overall={h.overall} className={cn('flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium', { ok: 'bg-ok-tint text-ok', warn: 'bg-warn-tint text-warn', bad: 'bg-bad-tint text-bad', neutral: 'bg-secondary text-ink-2' }[banner[1]])}>
              {(() => { const I = ICON[h.overall]; return <I className="size-4" aria-hidden />; })()}{banner[0]}
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{h.checks.map((c) => <CheckCard key={c.id} c={c} />)}</div>
            <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
              <Section title="Error groups" description="Last 24 hours, client and server" id="errors">
                <Table>
                  <caption className="sr-only">Error groups</caption>
                  <TableHeader><TableRow><TableHead>Error</TableHead><TableHead>Source</TableHead><TableHead className="text-end">Events</TableHead><TableHead>Last seen</TableHead></TableRow></TableHeader>
                  <TableBody>{h.error_groups.map((e) => (
                    <TableRow key={e.id}><TableCell className="max-w-96 whitespace-normal"><p className="font-mono text-xs font-medium">{e.title}</p><p className="mt-0.5 text-xs text-muted-foreground">{e.sample}</p></TableCell>
                      <TableCell><Pill tone={e.kind === 'server_5xx' ? 'bad' : 'neutral'} dot={false}>{e.kind === 'server_5xx' ? 'Server 5xx' : 'Client'}</Pill></TableCell>
                      <TableCell className="tnum text-end">{formatNumber(e.count_24h)}</TableCell><TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(e.last_seen_at)}>{formatRelative(e.last_seen_at)}</TableCell></TableRow>))}</TableBody>
                </Table>
              </Section>
              {suite && (
                <Section title="Engine contract suite" description="Adapter tests against the pinned mail engine" id="contract">
                  <div className="grid gap-3 p-4 text-sm" data-contract={suite.status}>
                    <Pill tone={suite.status === 'pass' ? 'ok' : suite.status === 'fail' ? 'bad' : 'neutral'} className="w-fit">{suite.status === 'pass' ? 'Passing' : suite.status === 'fail' ? 'Failing' : 'Unknown'}</Pill>
                    <p className="tnum"><b className="text-2xl font-semibold">{suite.passed}</b> <span className="text-muted-foreground">of {suite.total} passed{suite.failed > 0 && `, ${suite.failed} failed`}</span></p>
                    <p className="text-xs text-muted-foreground">Engine {suite.engine_version ?? '—'} · run {formatRelative(suite.run_at)}</p>
                    {suite.failures.length > 0 && <ul className="list-disc ps-5 text-bad">{suite.failures.map((f) => <li key={f}>{f}</li>)}</ul>}
                  </div>
                </Section>
              )}
            </div>
            <Section title="Background jobs" id="jobs">
              <Table>
                <caption className="sr-only">Background jobs</caption>
                <TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Schedule</TableHead><TableHead>Last run</TableHead><TableHead>Result</TableHead><TableHead className="text-end">Duration</TableHead><TableHead>Next run</TableHead></TableRow></TableHeader>
                <TableBody>{h.jobs.map((j) => (
                  <TableRow key={j.name} data-job={j.name}>
                    <TableCell className="font-mono text-xs font-medium">{j.name}</TableCell><TableCell className="text-ink-2">{j.schedule}</TableCell>
                    <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(j.last_run_at)}>{formatRelative(j.last_run_at)}</TableCell>
                    <TableCell className="whitespace-normal"><Pill tone={healthTone[j.last_status === 'ok' ? 'ok' : j.last_status === 'failed' ? 'down' : j.last_status === 'running' ? 'degraded' : 'unknown']}>{humanize(j.last_status)}</Pill>{j.last_error && <p className="mt-1 max-w-72 text-xs text-bad">{j.last_error}</p>}</TableCell>
                    <TableCell className="tnum text-end">{formatDuration(j.duration_ms)}</TableCell><TableCell className="whitespace-nowrap text-ink-2">{formatRelative(j.next_run_at)}</TableCell>
                  </TableRow>))}</TableBody>
              </Table>
            </Section>
          </div>
        )}
    </>
  );
}
