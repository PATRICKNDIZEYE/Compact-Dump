import { useMemo } from 'react';
import { Link } from 'react-router';
import { Search, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/Feedback';
import { WorkspaceStatusPill } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useWorkspaces } from '@/lib/api/hooks';
import type { WorkspaceQuery, WorkspaceStatus } from '@/lib/api/types';
import { formatDate, formatNumber, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;

export default function Workspaces() {
  const { get, set, params } = useUrlState(['q', 'status']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const query = useMemo<WorkspaceQuery>(() => ({ q: get('q'), status: (get('status') || undefined) as WorkspaceStatus | undefined, page, page_size: PAGE_SIZE }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useWorkspaces(query);
  const active = !!(get('q') || get('status'));
  const clear = () => { setSearch(''); set({ q: null, status: null }); };

  return (
    <>
      <PageHeader title="Workspaces" description="Every customer workspace on the platform." />
      <div className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter workspaces">
          <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, domain or owner email" aria-label="Search workspaces" className="h-8 ps-8" /></div>
          <Select value={get('status') || 'any'} onValueChange={(v) => set({ status: v === 'any' ? null : v })}>
            <SelectTrigger size="sm" className="w-40" aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="any">Any status</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="suspended">Suspended</SelectItem><SelectItem value="deleted">Deleted</SelectItem></SelectContent>
          </Select>
          {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
        </div>
        {q.isPending ? <TableSkeleton cols={6} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data && (
          q.data.items.length === 0 ? <EmptyState title={active ? 'No workspaces match' : 'No workspaces yet'} body={active ? 'Check the spelling or clear the filters.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
            <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
              <Table>
                <caption className="sr-only">Workspaces, {q.data.total} results</caption>
                <TableHeader><TableRow><TableHead>Workspace</TableHead><TableHead>Owner</TableHead><TableHead>Status</TableHead><TableHead>Plan</TableHead><TableHead className="text-end">People</TableHead><TableHead>Created</TableHead><TableHead>Last active</TableHead></TableRow></TableHeader>
                <TableBody>
                  {q.data.items.map((w) => (
                    <TableRow key={w.id} data-row={w.id}>
                      <TableCell className="max-w-72"><Link to={`/workspaces/${w.id}`} className="block truncate font-medium hover:underline">{w.name}</Link><span className="block truncate font-mono text-xs text-ink-4">{w.primary_domain}</span></TableCell>
                      <TableCell className="max-w-56"><span className="block truncate">{w.owner.name}</span><span className="block truncate text-xs text-ink-4">{w.owner.email}</span></TableCell>
                      <TableCell><WorkspaceStatusPill status={w.status} /></TableCell>
                      <TableCell className="text-ink-2">{w.plan}</TableCell>
                      <TableCell className="tnum text-end">{formatNumber(w.people_count)}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2">{formatDate(w.created_at)}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2">{formatRelative(w.last_active_at)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager page={q.data.page} pageSize={q.data.page_size} total={q.data.total} onPage={(p) => set({ page: String(p) })} noun="workspaces" />
            </div>
          )
        )}
      </div>
    </>
  );
}
