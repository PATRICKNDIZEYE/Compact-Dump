import { Link, Navigate, useNavigate, useParams } from 'react-router';
import { CalendarPlus, ChevronRight, KeyRound, MoreHorizontal, PauseCircle, PlayCircle, Undo2 } from 'lucide-react';
import { CopyButton } from '@/components/CodeReveal';
import { CardSkeleton, ErrorState } from '@/components/Feedback';
import { GatedButton, GatedMenuItem } from '@/components/Gate';
import { Pill, WorkspaceStatusPill } from '@/components/Pill';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError } from '@/lib/api/client';
import { useTimeline, useWorkspace } from '@/lib/api/hooks';
import type { WorkspaceDetail as WS } from '@/lib/api/types';
import { formatBytes, formatDate, formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useOrgActions } from './org/actions';
import { OrgActivity } from './org/OrgActivity';
import { OrgDanger } from './org/OrgDanger';
import { OrgDomains } from './org/OrgDomains';
import { OrgNotes } from './org/OrgNotes';
import { OrgOverview, orgFlags } from './org/OrgOverview';
import { OrgPeople } from './org/OrgPeople';

const TABS = [['overview', 'Overview'], ['people', 'People'], ['domains', 'Domains'], ['activity', 'Activity'], ['notes', 'Notes'], ['danger', 'Danger zone']] as const;
type TabId = (typeof TABS)[number][0];

function Summary({ ws }: { ws: WS }) {
  const u = ws.usage; const pct = u.quotaBytes ? (u.storageBytes / u.quotaBytes) * 100 : 0;
  const recs = ws.domains.reduce((a, d) => ({ ok: a.ok + (d.records?.ok ?? 0), total: a.total + (d.records?.total ?? 0) }), { ok: 0, total: 0 });
  const regressions = ws.domains.reduce((n, d) => n + (d.deliverability?.regressions.length ?? 0), 0);
  const withTwo = ws.people.filter((p) => p.twoFactor).length;
  const cell = 'px-4 py-3'; const lab = 'text-xs font-medium text-muted-foreground'; const num = 'tnum mt-1 text-lg font-semibold leading-none';
  return (
    <section aria-label="Summary" className="mb-5 grid divide-y rounded-lg border bg-card sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4" data-summary>
      <div className={cell} data-cell="health"><p className={lab}>Health</p><p className={num}>{recs.total ? `${recs.ok} of ${recs.total}` : '—'}</p><p className="mt-1.5 text-xs text-muted-foreground">{recs.total ? 'DNS records in place' : 'DNS not tracked'} · {regressions ? <span className="text-bad">{regressions} regression{regressions === 1 ? '' : 's'}</span> : 'no regressions'}</p></div>
      <div className={cell} data-cell="mail"><p className={lab}>Mail sent</p><p className={num}>{formatNumber(u.sent24h)}<span className="ms-1 text-xs font-normal text-muted-foreground">in 24 h</span></p><p className="mt-1.5 text-xs text-muted-foreground">{formatNumber(u.sent30d)} in 30 days</p></div>
      <div className={cell} data-cell="storage"><p className={lab}>Storage</p><p className={num}>{formatBytes(u.storageBytes)}</p>
        <div className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">{u.quotaBytes > 0 && <span className="h-1.5 w-16 rounded-full bg-muted" role="progressbar" aria-label="Storage used" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, pct)}%` }} /></span>}<span>{u.quotaBytes ? `of ${formatBytes(u.quotaBytes)}` : 'No quota'}</span></div></div>
      <div className={cell} data-cell="people"><p className={lab}>People</p><p className={num}>{formatNumber(u.users)}</p><p className="mt-1.5 text-xs text-muted-foreground">{ws.people.length ? `${Math.round((withTwo / ws.people.length) * 100)}% use two-step sign-in` : '—'}</p></div>
    </section>
  );
}

export default function OrganizationDetail() {
  const { id = '', tab } = useParams(); const nav = useNavigate();
  const q = useWorkspace(id); const ws = q.data;
  if (q.isPending) return <div className="grid gap-4"><CardSkeleton /><CardSkeleton /></div>;
  if (q.isError || !ws) {
    const nf = q.error instanceof ApiError && q.error.status === 404;
    return <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} title={nf ? 'Organization not found' : 'The organization could not be loaded'} />;
  }
  if (tab && !TABS.some(([k]) => k === tab)) return <Navigate to={`/organizations/${id}`} replace />;
  return <Detail ws={ws} tab={(tab ?? 'overview') as TabId} onTab={(t) => nav(t === 'overview' ? `/organizations/${id}` : `/organizations/${id}/${t}`)} />;
}

function Detail({ ws, tab, onTab }: { ws: WS; tab: TabId; onTab: (t: TabId) => void }) {
  const actions = useOrgActions(ws);
  const tl = useTimeline(ws.id);
  const suspendEvent = ws.status === 'suspended' ? tl.data?.events.find((e) => e.action === 'workspace.suspend') : undefined;
  const bootstrap = ws.source === 'bootstrap';
  const canExtend = ws.status !== 'deleted' && (ws.claim.pending || ws.claim.expired);
  const flagCount = orgFlags(ws).length;
  return (
    <>
      <Breadcrumb className="mb-3"><BreadcrumbList>
        <BreadcrumbItem>Customers</BreadcrumbItem><BreadcrumbSeparator><ChevronRight /></BreadcrumbSeparator>
        <BreadcrumbItem><BreadcrumbLink asChild><Link to="/organizations">Organizations</Link></BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator><ChevronRight /></BreadcrumbSeparator>
        <BreadcrumbItem><BreadcrumbPage>{ws.name}</BreadcrumbPage></BreadcrumbItem></BreadcrumbList></Breadcrumb>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 text-xl font-semibold tracking-tight">{ws.name}<WorkspaceStatusPill status={ws.status} />{bootstrap && <Pill tone="neutral" dot={false}>Server organization</Pill>}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"><span className="font-mono">{ws.primaryDomain}</span><span aria-hidden>·</span><span>Owner {ws.owner}</span><span aria-hidden>·</span><span className="font-mono text-xs">{ws.id}</span><CopyButton value={ws.id} label="Copy ID" /></p>
        </div>
        <div className="flex items-center gap-2">
          {ws.status === 'active' && <GatedButton perm="organizations.suspend" variant="outline" size="sm" onClick={() => actions.open('suspend')}><PauseCircle />Suspend</GatedButton>}
          {ws.status === 'suspended' && <GatedButton perm="organizations.suspend" size="sm" onClick={() => actions.open('restore')}><PlayCircle />Restore</GatedButton>}
          {ws.status === 'deleted' && <GatedButton perm="organizations.suspend" size="sm" onClick={() => actions.open('undelete')}><Undo2 />Restore from deletion</GatedButton>}
          {ws.status !== 'deleted' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm" aria-label="Actions"><MoreHorizontal />Actions</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuGroup><DropdownMenuLabel>Access</DropdownMenuLabel>
                  <GatedMenuItem perm="organizations.reset_access" onSelect={() => actions.open('reset')}><KeyRound />Reset owner access</GatedMenuItem></DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup><DropdownMenuLabel>Lifecycle</DropdownMenuLabel>
                  {canExtend ? <GatedMenuItem perm="organizations.claims" onSelect={() => actions.open('extend')}><CalendarPlus />Extend domain claim</GatedMenuItem> : <DropdownMenuItem disabled><CalendarPlus />Extend domain claim</DropdownMenuItem>}
                  <DropdownMenuItem onSelect={() => onTab('danger')}>Transfer ownership…</DropdownMenuItem>
                  {!bootstrap && <DropdownMenuItem variant="destructive" onSelect={() => onTab('danger')}>Delete…</DropdownMenuItem>}</DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {ws.status === 'suspended' && <p role="status" className="mb-4 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">Suspended{suspendEvent ? <> <span title={formatDateTime(suspendEvent.at)}>{formatRelative(suspendEvent.at)}</span> by {suspendEvent.actor}{suspendEvent.detail ? `: ${suspendEvent.detail}` : ''}</> : ''}. People cannot sign in; mail keeps arriving.</p>}
      {ws.status === 'claim_expired' && <p role="status" className="mb-4 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">The domain claim expired before the domain was proven, so the organization was closed. Extend the claim to reopen it.</p>}
      {ws.status === 'deleted' && <p role="status" className="mb-4 rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">Deleted {formatDate(ws.deletedAt)}. Everything is purged after {formatDate(ws.purgeAfter)}; restore it before then.</p>}
      {bootstrap && <p className="mb-4 text-sm text-muted-foreground">This is the server&apos;s own organization. It cannot be deleted from here.</p>}
      <Summary ws={ws} />
      <Tabs value={tab} onValueChange={(v) => onTab(v as TabId)} className="gap-5">
        <TabsList variant="line" aria-label="Organization sections">{TABS.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}{k === 'overview' && flagCount > 0 && <span className="tnum ms-1.5 rounded-full bg-warn-tint px-1.5 text-[11px] text-warn">{flagCount}<span className="sr-only"> open flags</span></span>}</TabsTrigger>)}</TabsList>
        <TabsContent value={tab}>
          {tab === 'overview' && <OrgOverview ws={ws} actions={actions} />}
          {tab === 'people' && <OrgPeople ws={ws} />}
          {tab === 'domains' && <OrgDomains ws={ws} />}
          {tab === 'activity' && <OrgActivity id={ws.id} />}
          {tab === 'notes' && <OrgNotes id={ws.id} />}
          {tab === 'danger' && <OrgDanger ws={ws} actions={actions} />}
        </TabsContent>
      </Tabs>
      {actions.dialog}
    </>
  );
}
