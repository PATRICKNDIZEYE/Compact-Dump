import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { AlertOctagon, AlertTriangle, ArrowRight, CheckCircle2, Info, RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { FunnelChart } from '@/components/charts/Charts';
import { CardSkeleton, ErrorState, Spinner } from '@/components/Feedback';
import { Kpi } from '@/components/Kpi';
import { Pill, severityTone, healthLabel } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api/endpoints';
import { useHealth, useOverview } from '@/lib/api/hooks';
import { useApprovals, useV2 } from '@/lib/api/v2';
import { useOperator } from '@/lib/auth';
import { buildAttention, readFunnel, type AttentionItem, type IncidentsResponse, type Severity } from '@/lib/home';
import { formatBytes, formatDateTime, formatNumber, formatPercent, formatRelative } from '@/lib/format';
import { actionLabel } from '@/lib/labels';
import { overallStatus } from '@/lib/health';
import { isStuck } from '@/lib/onboarding';
import { can } from '@/lib/permissions';
import { cn } from '@/lib/utils';

const ICON = { critical: AlertOctagon, warning: AlertTriangle, info: Info } as const;
const GROUP: Record<Severity, string> = { critical: 'Critical', warning: 'Warning', info: 'For your information' };

function AttentionRow({ a }: { a: AttentionItem }) {
  const Icon = ICON[a.level];
  return (
    <li data-attention={a.key} className="flex items-start gap-3 px-4 py-3">
      <Icon className={cn('mt-0.5 size-4 shrink-0', a.level === 'critical' ? 'text-bad' : a.level === 'warning' ? 'text-warn' : 'text-brand')} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{a.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{a.detail}</p>
      </div>
      <Button asChild variant="outline" size="sm" className="shrink-0"><Link to={a.href}>{a.action}<ArrowRight /></Link></Button>
    </li>
  );
}

function useTick(ms: number) { const [, set] = useState(0); useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]); }

function NeedsAttention({ items, total, checkedAt }: { items: AttentionItem[]; total: number; checkedAt: number }) {
  useTick(5000);
  const secs = Math.max(0, Math.round((Date.now() - checkedAt) / 1000));
  const ago = secs < 5 ? 'just now' : secs < 60 ? `${secs} s ago` : formatRelative(new Date(checkedAt).toISOString());
  const groups = (['critical', 'warning', 'info'] as Severity[]).map((l) => [l, items.filter((i) => i.level === l)] as const).filter(([, g]) => g.length);
  return (
    <Section title="Needs attention" description={total ? `${total} open${total > items.length ? `, showing the ${items.length} most urgent` : ''}` : undefined} id="attention">
      {items.length === 0 ? (
        <div data-state="empty" className="flex items-center gap-3 px-4 py-5"><CheckCircle2 className="size-5 text-ok" aria-hidden /><div><p className="text-sm font-medium">Nothing needs attention</p><p className="text-sm text-muted-foreground">Last checked {ago}.</p></div></div>
      ) : (
        <div>
          {groups.map(([l, g]) => (
            <div key={l} className="border-b last:border-b-0">
              <h3 className="flex items-center gap-2 bg-muted/50 px-4 py-1.5 text-xs font-medium uppercase tracking-wide text-ink-2"><Pill tone={severityTone[l]} dot={false}>{GROUP[l]}</Pill><span className="tnum">{g.length}</span></h3>
              <ul className="divide-y">{g.map((a) => <AttentionRow key={a.key} a={a} />)}</ul>
            </div>
          ))}
          <p className="border-t px-4 py-2 text-xs text-ink-4">Last checked {ago}.</p>
        </div>
      )}
    </Section>
  );
}

function Cell({ to, label, children, sub, tone }: { to: string; label: string; children: React.ReactNode; sub?: React.ReactNode; tone?: 'ok' | 'warn' | 'bad' | 'neutral' }) {
  return (
    <Link to={to} data-cell={label} className="flex flex-col gap-1.5 bg-card px-4 py-3 hover:bg-muted/50 focus-visible:bg-muted/50">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <span className="flex items-center gap-2 text-sm font-semibold">{tone && <span aria-hidden className={cn('size-2 rounded-full', { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', neutral: 'bg-ink-4' }[tone])} />}{children}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </Link>
  );
}

function PlatformStrip() {
  const h = useHealth(false); const d = useV2<{ complaintRate?: number | null }>(['home', 'deliverability'], '/deliverability');
  const hd = h.data;
  const status = hd ? overallStatus(hd) : null;
  const failing = hd?.jobs.filter((j) => j.status === 'failing' || j.status === 'stale').length;
  const rate = d.data?.available ? d.data.data.complaintRate : undefined;
  return (
    <section aria-label="Platform" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-5">
      <Cell to="/platform/health" label="Service health" tone={status ? ({ ok: 'ok', degraded: 'warn', down: 'bad', unknown: 'neutral' } as const)[status] : 'neutral'}>{status ? healthLabel[status] : '—'}</Cell>
      <Cell to="/mail/queue" label="Outbound queue" sub={hd?.queue.available === false ? 'Not reporting' : 'waiting to be delivered'}><span className="tnum">{hd?.queue.available === false ? '—' : formatNumber(hd?.queue.messages ?? null)}</span> {hd?.queue.available !== false && 'messages'}</Cell>
      <Cell to="/mail/deliverability" label="Deliverability" sub={typeof rate === 'number' ? 'spam complaint rate' : undefined}>{typeof rate === 'number' ? <span className="tnum">{formatPercent(rate, 2)}</span> : <span className="font-normal text-muted-foreground">Not connected yet</span>}</Cell>
      <Cell to="/platform/backups" label="Backups" tone={hd ? (hd.backup.configured && hd.backup.found && hd.backup.ok !== false && (hd.backup.ageHours ?? 0) <= 26 ? 'ok' : hd.backup.configured ? 'warn' : 'neutral') : 'neutral'} sub={hd?.backup.configured ? 'since the last backup' : undefined}>{hd?.backup.configured ? <span className="tnum">{hd.backup.ageHours === null ? '—' : `${Math.round(hd.backup.ageHours ?? 0)} h`}</span> : <span className="font-normal text-muted-foreground">Not configured</span>}</Cell>
      <Cell to="/platform/jobs" label="Background jobs" tone={failing === undefined ? 'neutral' : failing ? 'warn' : 'ok'} sub={hd ? `${hd.jobs.length} scheduled` : undefined}>{failing === undefined ? '—' : failing ? `${failing} failing` : 'All healthy'}</Cell>
    </section>
  );
}

function RecentActivity() {
  const q = useQuery({ queryKey: ['home', 'recent'], queryFn: ({ signal }) => api.audit.list({ limit: 8 }, signal), staleTime: 15_000 });
  return (
    <Section title="Recent activity" description="The last staff actions" id="recent" actions={<Link to="/staff/audit" className="text-xs text-brand hover:underline">View audit log</Link>}>
      {q.isPending ? <p role="status" className="px-4 py-5 text-sm text-muted-foreground">Loading activity…</p>
        : q.isError ? <p role="alert" className="px-4 py-5 text-sm text-bad">Activity could not be loaded. <button type="button" className="underline" onClick={() => void q.refetch()}>Try again</button></p>
        : q.data.events.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground">No activity recorded yet.</p>
        : <ul className="divide-y">{q.data.events.map((e) => (
          <li key={e.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5" data-recent={e.action}>
            <div className="min-w-0"><p className="truncate text-sm">{actionLabel(e.action)}{e.target && <span className="text-muted-foreground"> · {e.target}</span>}</p><p className="truncate text-xs text-ink-4">{e.operator}</p></div>
            <time className="shrink-0 text-xs text-ink-4" dateTime={e.at} title={formatDateTime(e.at)}>{formatRelative(e.at)}</time>
          </li>))}</ul>}
    </Section>
  );
}

export default function Home() {
  const me = useOperator();
  const q = useOverview(); const o = q.data;
  const signups = useQuery({ queryKey: ['home', 'onboarding'], staleTime: 30_000, queryFn: async () => { const [run, wl] = await Promise.all([api.signups.list({ status: 'in_progress', limit: 500 }), api.signups.list({ status: 'waitlist', limit: 1 })]); return { stuck: run.signups.filter((s) => isStuck(s)).length, waitlist: wl.total }; } });
  const approvals = useApprovals('pending');
  const incidents = useV2<IncidentsResponse>(['incidents'], '/incidents');
  const abuse = useV2<{ total: number }>(['home', 'abuse'], '/abuse-reports', { status: 'open', limit: 1 });
  const mine = approvals.data?.available ? approvals.data.data.approvals.filter((a) => a.requestedBy !== me.email && can(me.role, 'approval.decide')).length : 0;
  const attention = o ? buildAttention({ alerts: o.alerts, stuck: signups.data?.stuck ?? 0, waitlist: signups.data?.waitlist ?? 0, abuseOpen: abuse.data?.available ? abuse.data.data.total : null, incidents: incidents.data?.available ? incidents.data.data.incidents : [], approvalsForMe: mine }) : null;
  const pipeline = o ? readFunnel(o.funnel) : null;
  const stuck = signups.data?.stuck ?? 0;
  const usedPct = o && o.storage.quotaBytes ? (o.storage.usedBytes / o.storage.quotaBytes) * 100 : 0;
  return (
    <>
      <PageHeader title="Home" description="What needs you right now, then how the platform and customers are doing."
        actions={<>
          {o && <span className="text-xs text-muted-foreground" title={formatDateTime(o.generatedAt)}>Updated {formatRelative(o.generatedAt)}</span>}
          <Button variant="outline" size="sm" onClick={() => { void q.refetch(); void signups.refetch(); void approvals.refetch(); }} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button>
        </>} />
      {q.isPending ? (
        <div className="grid gap-4 md:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}</div>
      ) : q.isError || !o || !attention || !pipeline ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : (
        <div className="grid gap-5">
          <NeedsAttention items={attention.items} total={attention.total} checkedAt={q.dataUpdatedAt} />
          <PlatformStrip />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi id="organizations" label="Active organizations" value={formatNumber(o.workspaces.active)} sub={`of ${formatNumber(o.workspaces.total)} · ${o.workspaces.suspended} suspended · ${o.workspaces.deleted} deleted`} href="/organizations" />
            <Kpi id="mailboxes" label="Mailboxes" value={formatNumber(o.mailboxes)} sub={`${formatNumber(o.signups.last7d)} signups in 7 days`} href="/people" />
            <Kpi id="storage" label="Storage used" value={formatBytes(o.storage.usedBytes)} sub={o.storage.quotaBytes ? `${formatPercent(usedPct)} of ${formatBytes(o.storage.quotaBytes)} allotted` : 'No quota set'} />
            <Kpi id="sent" label="Messages sent, 24 h" value={formatNumber(o.mailVolume.sent24h)} sub={`${formatNumber(o.mailVolume.sent7d)} in 7 days · ${formatNumber(o.mailVolume.sent30d)} in 30 days`} series={o.mailVolume.perDay.slice(-14).map((d) => d.sent)} href="/mail/queue" />
          </div>
          <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
            <Section title="Onboarding pipeline" description="People who started in the last 30 days, by the furthest stage they reached" id="funnel"
              actions={<Link to="/onboarding" className={cn('text-xs hover:underline', stuck ? 'font-medium text-warn' : 'text-brand')} data-stuck={stuck}>{stuck ? `${stuck} stuck` : 'Open onboarding'}</Link>}>
              <div className="grid gap-4 p-4">
                <FunnelChart stages={pipeline.stages} />
                {pipeline.adoption && <p className="border-t pt-3 text-sm text-muted-foreground" data-adoption>Organizations with two or more people: <span className="tnum font-medium text-foreground">{pipeline.adoption.withTeam} of {pipeline.adoption.of}</span></p>}
              </div>
            </Section>
            <RecentActivity />
          </div>
        </div>
      )}
    </>
  );
}
