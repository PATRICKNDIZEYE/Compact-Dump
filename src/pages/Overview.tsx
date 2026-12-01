import { Link } from 'react-router';
import { AlertOctagon, AlertTriangle, ArrowDownRight, ArrowUpRight, Info, RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { Sparkline, TrendChart, FunnelChart } from '@/components/charts/Charts';
import { CardSkeleton, EmptyState, ErrorState, Spinner } from '@/components/Feedback';
import { Pill, severityTone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { useOverview } from '@/lib/api/hooks';
import { formatDelta, formatNumber, formatPercent, formatRelative, formatDateTime } from '@/lib/format';
import type { Alert, Kpi } from '@/lib/api/types';
import { cn } from '@/lib/utils';

function KpiTile({ k }: { k: Kpi }) {
  const value = k.unit === 'percent' ? formatPercent(k.value) : formatNumber(k.value);
  // Fewer abandoned signups or suspensions is good news; the arrow shows direction, the colour shows whether it is good.
  const goodWhenDown = k.id === 'abandoned' || k.id === 'suspended';
  const d = k.delta_pct; const good = d === null || d === 0 ? null : goodWhenDown ? d < 0 : d > 0;
  return (
    <div className="rounded-lg border bg-card p-4" data-kpi={k.id}>
      <p className="text-xs font-medium text-muted-foreground">{k.label}</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="tnum text-[28px] font-semibold leading-none tracking-tight">{value}</p>
        <Sparkline values={k.series} className="h-8 w-24 shrink-0" />
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        {d !== null && d !== 0 && <span className={cn('inline-flex items-center gap-0.5 font-medium', good ? 'text-ok' : 'text-bad')}>{d > 0 ? <ArrowUpRight className="size-3" aria-hidden /> : <ArrowDownRight className="size-3" aria-hidden />}{formatDelta(d)}</span>}
        <span>{k.period}</span>
      </p>
    </div>
  );
}

const SEV_ICON = { critical: AlertOctagon, warning: AlertTriangle, info: Info } as const;
function AlertRow({ a }: { a: Alert }) {
  const Icon = SEV_ICON[a.severity];
  const body = (
    <div className="flex gap-3 px-4 py-3">
      <Icon className={cn('mt-0.5 size-4 shrink-0', a.severity === 'critical' ? 'text-bad' : a.severity === 'warning' ? 'text-warn' : 'text-brand')} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">{a.title}<Pill tone={severityTone[a.severity]} dot={false}>{a.severity}</Pill></p>
        <p className="mt-0.5 text-sm text-muted-foreground">{a.body}</p>
        <p className="mt-1 text-xs text-ink-4" title={formatDateTime(a.raised_at)}>{formatRelative(a.raised_at)}</p>
      </div>
    </div>
  );
  return a.href ? <Link to={a.href} className="block hover:bg-muted/60 focus-visible:bg-muted/60">{body}</Link> : body;
}

export default function Overview() {
  const q = useOverview();
  const o = q.data;
  return (
    <>
      <PageHeader title="Overview" description="Signups, workspaces and platform alerts at a glance."
        actions={<>
          {o && <span className="text-xs text-muted-foreground">Updated {formatRelative(o.generated_at)}</span>}
          <Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button>
        </>} />
      {q.isPending ? (
        <div className="grid gap-4 md:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}</div>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : o && (
        <div className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{o.kpis.map((k) => <KpiTile key={k.id} k={k} />)}</div>
          <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
            <Section title="Signup funnel" description="Everyone who started signing up, by the furthest step reached" id="funnel"><div className="p-4"><FunnelChart steps={o.funnel} /></div></Section>
            <Section title="Needs attention" description={`${o.alerts.length} open`} id="alerts">
              {o.alerts.length ? <ul className="divide-y">{o.alerts.map((a) => <li key={a.id}><AlertRow a={a} /></li>)}</ul> : <EmptyState title="Nothing needs attention" body="No open alerts right now." />}
            </Section>
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            {o.trends.map((t) => <Section key={t.id} title={t.label} description="Last 30 days" id={`trend-${t.id}`}><div className="p-4"><TrendChart label={t.label} points={t.points} /></div></Section>)}
          </div>
        </div>
      )}
    </>
  );
}
