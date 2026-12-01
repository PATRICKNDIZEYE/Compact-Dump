import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Download, Search, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { Pill, WorkspaceStatusPill } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api/endpoints';
import { errorMessage, useWorkspaces } from '@/lib/api/hooks';
import type { WorkspaceQuery } from '@/lib/api/types';
import { PROOF_LABEL, WS_STATUS_LABEL } from '@/lib/labels';
import { formatBytes, formatDate, formatNumber, formatRelative, humanize } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const STATUSES = ['active', 'pending', 'suspended', 'claim_expired', 'deleted'] as const;

export default function Workspaces() {
  const { get, set, params } = useUrlState(['q', 'status']);
  const toast = useToast();
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const status = (STATUSES as readonly string[]).includes(get('status')) ? (get('status') as WorkspaceQuery['status']) : undefined;
  const query = useMemo<WorkspaceQuery>(() => ({ q: get('q') || undefined, status }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useWorkspaces(query);
  const active = !!(get('q') || get('status'));
  const clear = () => { setSearch(''); set({ q: null, status: null }); };
  const [exporting, setExporting] = useState(false);
  // The API returns every match at once, so paging is done here.
  const all = q.data?.workspaces ?? [];
  const rows = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function exportCsv() {
    setExporting(true);
    try { await api.workspaces.exportCsv(query); toast.success('Workspaces exported to CSV.'); }
    catch (e) { toast.error(`Export failed. ${errorMessage(e)}`); } finally { setExporting(false); }
  }

  return (
    <>
      <PageHeader title="Workspaces" description="Every customer workspace on the platform."
        actions={<Button variant="outline" size="sm" onClick={() => void exportCsv()} disabled={exporting || !q.data?.total}>{exporting ? <Spinner /> : <Download />}Export CSV</Button>} />
      <div className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter workspaces">
          <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, domain, owner or contact" aria-label="Search workspaces" className="h-8 ps-8" /></div>
          <Select value={status ?? 'any'} onValueChange={(v) => set({ status: v === 'any' ? null : v })}>
            <SelectTrigger size="sm" className="w-56" aria-label="Status"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="any">Any status</SelectItem>{STATUSES.map((st) => <SelectItem key={st} value={st}>{WS_STATUS_LABEL[st]}</SelectItem>)}</SelectContent>
          </Select>
          {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
        </div>
        {q.isPending ? <TableSkeleton cols={6} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data && (
          all.length === 0 ? <EmptyState title={active ? 'No workspaces match' : 'No workspaces yet'} body={active ? 'Check the spelling or clear the filters.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
            <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
              <Table>
                <caption className="sr-only">Workspaces, {q.data.total} results</caption>
                <TableHeader><TableRow><TableHead>Workspace</TableHead><TableHead>Owner</TableHead><TableHead>Status</TableHead><TableHead>Domain</TableHead><TableHead className="text-end">People</TableHead><TableHead className="text-end">Storage</TableHead><TableHead>Created</TableHead><TableHead>Last active</TableHead></TableRow></TableHeader>
                <TableBody>
                  {rows.map((w) => (
                    <TableRow key={w.id} data-row={w.id}>
                      <TableCell className="max-w-72"><Link to={`/workspaces/${w.id}`} className="block truncate font-medium hover:underline">{w.name}</Link><span className="block truncate font-mono text-xs text-ink-4">{w.primaryDomain}</span></TableCell>
                      <TableCell className="max-w-56"><span className="block truncate">{w.owner}</span></TableCell>
                      <TableCell><WorkspaceStatusPill status={w.status} /></TableCell>
                      <TableCell><Pill tone={w.domain.live ? 'ok' : w.domain.verified ? 'brand' : 'warn'}>{humanize(w.domain.status)}</Pill><span className="mt-0.5 block text-xs text-ink-4">{PROOF_LABEL[w.domain.proof] ?? w.domain.proof}</span></TableCell>
                      <TableCell className="tnum text-end">{formatNumber(w.users)}</TableCell>
                      <TableCell className="tnum whitespace-nowrap text-end text-ink-2">{formatBytes(w.storageBytes)}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2">{formatDate(w.createdAt)}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2">{formatRelative(w.lastActivityAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager page={page} pageSize={PAGE_SIZE} total={all.length} onPage={(p) => set({ page: String(p) })} noun="workspaces" />
            </div>
          )
        )}
      </div>
    </>
  );
}
