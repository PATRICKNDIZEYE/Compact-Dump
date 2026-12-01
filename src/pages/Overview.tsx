import { Link } from 'react-router';
import { AlertOctagon, AlertTriangle, Info, RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { Sparkline, TrendChart, FunnelChart } from '@/components/charts/Charts';
import { CardSkeleton, EmptyState, ErrorState, Spinner } from '@/components/Feedback';
import { Pill, severityTone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { useOverview } from '@/lib/api/hooks';
import { formatBytes, formatDateTime, formatNumber, formatPercent, formatRelative } from '@/lib/format';
import type { Alert, Overview as OverviewData } from '@/lib/api/types';
import { cn } from '@/lib/utils';

type Tile = { id: string; label: string; value: string; sub: string; series?: number[] };

function tiles(o: OverviewData): Tile[] {
  const w = o.workspaces;
  const usedPct = o.storage.quotaBytes ? (o.storage.usedBytes / o.storage.quotaBytes) * 100 : 0;
  return [
    { id: 'signups', label: 'Signups, last 7 days', value: formatNumber(o.signups.last7d), sub: `${formatNumber(o.signups.today)} today · ${formatNumber(o.signups.last30d)} in 30 days`, series: o.signups.perDay.slice(-14).map((d) => d.signups) },
    { id: 'workspaces', label: 'Active workspaces', value: formatNumber(w.active), sub: `of ${formatNumber(w.total)} · ${w.suspended} suspended · ${w.deleted} deleted` },
    { id: 'pending', label: 'Awaiting domain proof', value: formatNumber(w.pendingDomain), sub: 'workspaces with an unproven domain claim' },
    { id: 'mailboxes', label: 'Mailboxes', value: formatNumber(o.mailboxes), sub: 'people, not system accounts' },
    { id: 'storage', label: 'Storage used', value: formatBytes(o.storage.usedBytes), sub: o.storage.quotaBytes ? `${formatPercent(usedPct)} of ${formatBytes(o.storage.quotaBytes)} allotted` : 'No quota set' },
    { id: 'mail', label: 'Messages sent, last 7 days', value: formatNumber(o.mailVolume.sent7d), sub: `${formatNumber(o.mailVolume.sent24h)} in 24 h · ${formatNumber(o.mailVolume.sent30d)} in 30 days`, series: o.mailVolume.perDay.slice(-14).map((d) => d.sent) },
  ];
}

function KpiTile({ t }: { t: Tile }) {
  return (
    <div className="rounded-lg border bg-card p-4" data-kpi={t.id}>
      <p className="text-xs font-medium text-muted-foreground">{t.label}</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="tnum text-[28px] font-semibold leading-none tracking-tight">{t.value}</p>
        {t.series && <Sparkline values={t.series} className="h-8 w-24 shrink-0" />}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">{t.sub}</p>
    </div>
  );
}

const SEV_ICON = { critical: AlertOctagon, warning: AlertTriangle, info: Info } as const;
const HEALTH_KINDS = new Set(['engine', 'backup', 'queue', 'errors', 'job']);
function alertHref(a: Alert): string | null {
  if (a.target) return `/workspaces/${a.target}`;
  if (HEALTH_KINDS.has(a.kind)) return '/health';
  return '/workspaces';
}
function AlertRow({ a }: { a: Alert }) {
  const Icon = SEV_ICON[a.level]; const href = alertHref(a);
  const body = (
    <div className="flex gap-3 px-4 py-3">
      <Icon className={cn('mt-0.5 size-4 shrink-0', a.level === 'critical' ? 'text-bad' : a.level === 'warning' ? 'text-warn' : 'text-brand')} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">{a.title}<Pill tone={severityTone[a.level]} dot={false}>{a.level}</Pill></p>
        <p className="mt-0.5 text-sm text-muted-foreground">{a.detail}</p>
      </div>
    </div>
  );
  return href ? <Link to={href} className="block hover:bg-muted/60 focus-visible:bg-muted/60">{body}</Link> : body;
}

export default function Overview() {
  const q = useOverview();
  const o = q.data;
  return (
    <>
      <PageHeader title="Overview" description="Signups, workspaces and platform alerts at a glance."
        actions={<>
          {o && <span className="text-xs text-muted-foreground" title={formatDateTime(o.generatedAt)}>Updated {formatRelative(o.generatedAt)}</span>}
          <Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button>
        </>} />
      {q.isPending ? (
        <div className="grid gap-4 md:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : o && (
        <div className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{tiles(o).map((t) => <KpiTile key={t.id} t={t} />)}</div>
          <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
            <Section title="Signup funnel" description="Signups started in the last 30 days, by the furthest step reached" id="funnel"><div className="p-4"><FunnelChart steps={o.funnel} /></div></Section>
            <Section title="Needs attention" description={`${o.alerts.length} open`} id="alerts">
              {o.alerts.length ? <ul className="divide-y">{o.alerts.map((a, i) => <li key={`${a.kind}-${a.target ?? ''}-${i}`}><AlertRow a={a} /></li>)}</ul> : <EmptyState title="Nothing needs attention" body="No open alerts right now." />}
            </Section>
          </div>
          <div className="grid gap-5 lg:grid-cols-2">
            <Section title="Signups per day" description="Last 30 days" id="trend-signups"><div className="p-4"><TrendChart label="Signups per day" points={o.signups.perDay.map((d) => ({ date: d.day, value: d.signups }))} /></div></Section>
            <Section title="Messages sent per day" description="Last 30 days" id="trend-mail"><div className="p-4"><TrendChart label="Messages sent per day" points={o.mailVolume.perDay.map((d) => ({ date: d.day, value: d.sent }))} />{o.mailVolume.note && <p className="mt-3 text-xs text-muted-foreground">{o.mailVolume.note}</p>}</div></Section>
          </div>
        </div>
      )}
    </>
  );
}
