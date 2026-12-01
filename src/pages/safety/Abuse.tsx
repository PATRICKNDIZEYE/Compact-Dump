import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ExternalLink, Search, ShieldAlert, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { V2State } from '@/components/V2State';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { GatedButton } from '@/components/Gate';
import { EmptyState } from '@/components/Feedback';
import { DefList } from '@/components/PageHeader';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAction } from '@/lib/api/hooks';
import { ABUSE_STATUS_LABEL, OUTCOME_LABEL, SOURCE_LABEL, setAbuseStatus, useAbuseReports, type AbuseOutcome, type AbuseReport, type AbuseStatus } from '@/lib/api/v2/safety';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const STATUSES: AbuseStatus[] = ['open', 'investigating', 'resolved'];
const TONE: Record<AbuseStatus, Tone> = { open: 'warn', investigating: 'brand', resolved: 'neutral' };
const OUTCOMES = Object.keys(OUTCOME_LABEL) as AbuseOutcome[];

const StatusPill = ({ s }: { s: AbuseStatus }) => <Pill tone={TONE[s]}>{ABUSE_STATUS_LABEL[s]}</Pill>;

export default function Abuse() {
  const { get, set } = useUrlState(['q', 'status']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const status = (STATUSES as string[]).includes(get('status')) ? (get('status') as AbuseStatus) : undefined;
  const page = Math.max(1, Number(get('page')) || 1);
  const query = useMemo(() => ({ status, q: get('q') || undefined, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [status, get('q'), page]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useAbuseReports(query);
  const openId = get('id');
  const active = !!(get('q') || status);
  // A report stays open in the drawer even when a status change moves it out of the filtered list.
  const seen = useRef(new Map<string, AbuseReport>());
  if (q.data?.available) for (const r of q.data.data.reports) seen.current.set(r.id, r);

  return (
    <>
      <PageHeader title="Abuse reports" description="Reports of spam, phishing and other misuse, and what was done about them." />
      <V2State q={q} what="Abuse reports">
        {(d) => (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by status">
              <Button size="sm" variant={status ? 'outline' : 'default'} aria-pressed={!status} onClick={() => set({ status: null })}>All<span className="tnum opacity-70">{formatNumber(d.counts.open + d.counts.investigating + d.counts.resolved)}</span></Button>
              {STATUSES.map((s) => <Button key={s} size="sm" variant={status === s ? 'default' : 'outline'} aria-pressed={status === s} onClick={() => set({ status: status === s ? null : s })}>{ABUSE_STATUS_LABEL[s]}<span className="tnum opacity-70">{formatNumber(d.counts[s])}</span></Button>)}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter abuse reports">
              <div className="relative w-80"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search report, summary or organization" aria-label="Search abuse reports" className="h-8 ps-8" /></div>
              {active && <Button variant="ghost" size="sm" onClick={() => { setSearch(''); set({ q: null, status: null }); }}><X />Clear</Button>}
            </div>
            {d.reports.length === 0 ? <EmptyState title={active ? 'No reports match these filters' : 'No abuse reports'} body={active ? undefined : 'Reports from feedback loops, the abuse mailbox and automatic detection appear here.'} /> : (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table>
                  <caption className="sr-only">Abuse reports, {d.total} results</caption>
                  <TableHeader><TableRow><TableHead>Report</TableHead><TableHead>Organization</TableHead><TableHead>Status</TableHead><TableHead>Outcome</TableHead><TableHead>Assignee</TableHead><TableHead>Opened</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {d.reports.map((r) => (
                      <TableRow key={r.id} data-row={r.id} className="cursor-pointer" data-state={openId === r.id ? 'selected' : undefined} onClick={() => set({ id: r.id }, { replace: false })}>
                        <TableCell className="max-w-md whitespace-normal">
                          <button type="button" className="block text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); set({ id: r.id }, { replace: false }); }}>{r.summary}</button>
                          <span className="block text-xs text-ink-4"><span className="font-mono">{r.id}</span> · {SOURCE_LABEL[r.source]}</span>
                        </TableCell>
                        <TableCell>{r.workspaceName ?? <span className="text-ink-4">Not linked</span>}</TableCell>
                        <TableCell><StatusPill s={r.status} /></TableCell>
                        <TableCell className="text-ink-2">{r.outcome ? OUTCOME_LABEL[r.outcome] : '—'}</TableCell>
                        <TableCell className="max-w-40 truncate text-ink-2">{r.assignee ?? <span className="text-ink-4">Unassigned</span>}</TableCell>
                        <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(r.openedAt)}>{formatRelative(r.openedAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pager page={page} pageSize={PAGE_SIZE} total={d.total} onPage={(p) => set({ page: String(p) })} noun="reports" />
              </div>
            )}
            <ReportDrawer report={d.reports.find((r) => r.id === openId) ?? seen.current.get(openId) ?? null} onClose={() => set({ id: null }, { replace: false })} />
          </div>
        )}
      </V2State>
    </>
  );
}

function ReportDrawer({ report: listed, onClose }: { report: AbuseReport | null; onClose: () => void }) {
  const [latest, setLatest] = useState<AbuseReport | null>(null);
  const report = listed && latest && latest.id === listed.id && latest.updatedAt >= listed.updatedAt ? latest : listed;
  const [dlg, setDlg] = useState<'resolve' | null>(null); const [outcome, setOutcome] = useState<AbuseOutcome | ''>('');
  const act = useAction((v: { status: AbuseStatus; outcome?: AbuseOutcome; note?: string }) => setAbuseStatus(report!.id, v).then((r) => { setLatest(r); return r; }), { success: (r) => `Report ${r.id} is now ${ABUSE_STATUS_LABEL[r.status].toLowerCase()}.`, invalidate: [['v2'], ['nav-badge'], ['audit']], toastError: false });
  const spec: ConfirmSpec = { title: 'Resolve this report?', description: 'Record what was done. The outcome and your note are kept in the audit log.', confirmLabel: 'Resolve report', canSubmit: !!outcome, reason: { label: 'Note', placeholder: 'e.g. Warned the owner and asked them to clean the list' },
    children: (
      <RadioGroup value={outcome} onValueChange={(v) => setOutcome(v as AbuseOutcome)} aria-label="Outcome" className="gap-2">
        {OUTCOMES.map((o) => <div key={o} className="flex items-center gap-2"><RadioGroupItem id={`out-${o}`} value={o} /><Label htmlFor={`out-${o}`}>{OUTCOME_LABEL[o]}</Label></div>)}
      </RadioGroup>),
    onConfirm: ({ reason }) => act.mutateAsync({ status: 'resolved', outcome: outcome as AbuseOutcome, note: reason }) };
  return (
    <Sheet open={!!report} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg" aria-describedby={undefined}>
        {report && (
          <>
            <SheetHeader className="border-b pe-12">
              <SheetTitle className="text-base">Abuse report <span className="font-mono">{report.id}</span></SheetTitle>
              <SheetDescription asChild><div className="flex flex-wrap items-center gap-2"><StatusPill s={report.status} /><span className="text-xs">{SOURCE_LABEL[report.source]}</span></div></SheetDescription>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Report actions">
                {report.status === 'open' && <GatedButton perm="abuse.manage" size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ status: 'investigating' })}><Search />Start investigating</GatedButton>}
                {report.status !== 'resolved' && <GatedButton perm="abuse.manage" size="sm" onClick={() => { setOutcome(''); setDlg('resolve'); }}><ShieldAlert />Resolve</GatedButton>}
                {report.status === 'resolved' && <GatedButton perm="abuse.manage" size="sm" variant="outline" disabled={act.isPending} onClick={() => act.mutate({ status: 'open' })}>Reopen</GatedButton>}
              </div>
            </SheetHeader>
            <div className="grid gap-4 p-4">
              <p className="text-sm">{report.summary}</p>
              <DefList items={[
                { label: 'Organization', value: report.workspaceId ? <Link className="inline-flex items-center gap-1 text-brand hover:underline" to={`/organizations/${report.workspaceId}`}>{report.workspaceName}<ExternalLink className="size-3" aria-hidden /></Link> : 'Not linked to an organization' },
                { label: 'Outcome', value: report.outcome ? OUTCOME_LABEL[report.outcome] : 'None yet' },
                { label: 'Assignee', value: report.assignee ?? 'Unassigned' },
                { label: 'Opened', value: formatDateTime(report.openedAt) }, { label: 'Last updated', value: formatDateTime(report.updatedAt) },
              ]} />
              {report.workspaceId && (
                <div className="rounded-md border p-3 text-sm">
                  <p className="font-medium">Take action on the organization</p>
                  <p className="mt-1 text-xs text-muted-foreground">Suspending and ownership changes are done on the organization page. Sending limits are set under Trust &amp; safety.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" asChild><Link to={`/organizations/${report.workspaceId}/danger`}>Suspend or restrict</Link></Button>
                    <Button size="sm" variant="outline" asChild><Link to="/safety/limits">Sending limits</Link></Button>
                  </div>
                </div>
              )}
            </div>
            {dlg && <ConfirmDialog open onOpenChange={(o) => !o && setDlg(null)} spec={spec} />}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
