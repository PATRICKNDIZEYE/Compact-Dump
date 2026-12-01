import { useMemo } from 'react';
import { Link } from 'react-router';
import { Search, X } from 'lucide-react';
import { DefList, PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { Unavailable } from '@/components/V2State';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/Feedback';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useRequests, type RequestQuery, type RequestStatus, type SupportRequest } from '@/lib/api/v2/support';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const STATUSES: RequestStatus[] = ['open', 'pending', 'solved'];
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { open: 'Open', pending: 'Waiting on customer', solved: 'Solved' };
const TONE: Record<RequestStatus, Tone> = { open: 'brand', pending: 'warn', solved: 'ok' };

export default function Requests() {
  const { get, set } = useUrlState(['q', 'status']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const status = (STATUSES as string[]).includes(get('status')) ? (get('status') as RequestStatus) : undefined;
  const query = useMemo<RequestQuery>(() => ({ q: get('q') || undefined, status, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [get('q'), status, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useRequests(query);
  const res = q.data?.available ? q.data.data : null;
  const active = !!(get('q') || status);
  const clear = () => { setSearch(''); set({ q: null, status: null }); };
  const openId = get('id'); const open = res?.requests.find((r) => r.id === openId) ?? null;
  const total = res ? res.counts.open + res.counts.pending + res.counts.solved : 0;

  return (
    <>
      <PageHeader title="Requests" description="Help requests from customers, newest activity first. Read-only for now." />
      {q.isPending ? <div className="rounded-lg border bg-card"><TableSkeleton cols={6} /></div>
        : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : !q.data?.available ? <Unavailable what="Support requests" />
        : res && (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by status">
              <Button size="sm" variant={status ? 'outline' : 'default'} aria-pressed={!status} onClick={() => set({ status: null })}>All<span className={status ? "tnum opacity-70" : "tnum"}>{formatNumber(total)}</span></Button>
              {STATUSES.map((s) => <Button key={s} size="sm" variant={status === s ? 'default' : 'outline'} aria-pressed={status === s} onClick={() => set({ status: status === s ? null : s })}>{REQUEST_STATUS_LABEL[s]}<span className={status === s ? "tnum" : "tnum opacity-70"}>{formatNumber(res.counts[s])}</span></Button>)}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter requests">
              <div className="relative w-96"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search subject, requester or organization" aria-label="Search requests" className="h-8 ps-8" /></div>
              {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
            </div>
            {res.requests.length === 0 ? <EmptyState title={active ? 'No requests match these filters' : 'No requests yet'} body={active ? undefined : 'Requests from customers will appear here.'} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table>
                  <caption className="sr-only">Support requests, {res.total} results</caption>
                  <TableHeader><TableRow><TableHead>Request</TableHead><TableHead>Organization</TableHead><TableHead>Status</TableHead><TableHead>Assignee</TableHead><TableHead>Opened</TableHead><TableHead>Updated</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {res.requests.map((r) => (
                      <TableRow key={r.id} data-row={r.id} className="cursor-pointer" data-state={openId === r.id ? 'selected' : undefined} onClick={() => set({ id: r.id }, { replace: false })}>
                        <TableCell className="max-w-80"><button type="button" className="block max-w-full truncate text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); set({ id: r.id }, { replace: false }); }} aria-label={`Open request ${r.subject}`}>{r.subject}</button><span className="block truncate font-mono text-xs text-ink-4">{r.id}{r.priority === 'high' && <span className="ms-2 font-sans font-medium text-warn">High priority</span>}</span></TableCell>
                        <TableCell className="max-w-56 truncate">{r.workspaceName ?? <span className="text-ink-4">Not linked</span>}</TableCell>
                        <TableCell><Pill tone={TONE[r.status]}>{REQUEST_STATUS_LABEL[r.status]}</Pill></TableCell>
                        <TableCell className="text-ink-2">{r.assignee ?? <span className="text-warn">Unassigned</span>}</TableCell>
                        <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(r.openedAt)}>{formatRelative(r.openedAt)}</TableCell>
                        <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(r.updatedAt)}>{formatRelative(r.updatedAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pager page={page} pageSize={PAGE_SIZE} total={res.total} onPage={(n) => set({ page: String(n) })} noun="requests" />
              </div>
            )}
          </div>
        )}
      <Sheet open={!!open} onOpenChange={(o) => { if (!o) set({ id: null }, { replace: false }); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md" aria-describedby={undefined}>{open && <RequestBody r={open} />}</SheetContent>
      </Sheet>
    </>
  );
}

function RequestBody({ r }: { r: SupportRequest }) {
  return (
    <>
      <SheetHeader className="border-b pe-12"><SheetTitle className="text-base">{r.subject}</SheetTitle><SheetDescription asChild><div className="flex items-center gap-2"><Pill tone={TONE[r.status]}>{REQUEST_STATUS_LABEL[r.status]}</Pill><span className="font-mono text-xs">{r.id}</span></div></SheetDescription></SheetHeader>
      <div className="grid gap-4 p-4">
        <DefList items={[
          { label: 'Requester', value: r.requester },
          { label: 'Organization', value: r.workspaceId ? <Link className="text-brand hover:underline" to={`/organizations/${r.workspaceId}`}>{r.workspaceName}</Link> : 'Not linked' },
          { label: 'Priority', value: r.priority === 'high' ? 'High' : 'Normal' }, { label: 'Assignee', value: r.assignee ?? 'Unassigned' },
          { label: 'Opened', value: formatDateTime(r.openedAt) }, { label: 'Last update', value: formatDateTime(r.updatedAt) },
        ]} />
        <p className="text-xs text-muted-foreground">Replying and assigning will be added when requests are handled in the console.</p>
      </div>
    </>
  );
}
