import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowDown, ArrowUp, Download, Search, X } from 'lucide-react';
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
import { DOMAIN_STATUS_LABEL, PROOF_LABEL } from '@/lib/labels';
import { ORG_TABS, isOrgTab, isSortKey, matchTab, sortOrgs, tabCounts, type OrgTab, type SortKey } from '@/lib/organizations';
import { formatBytes, formatDate, formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const DOMAIN_FILTERS = ['pending', 'verified', 'records_ready', 'live'] as const;

function SortHead({ k, label, sort, dir, onSort, end }: { k: SortKey; label: string; sort: SortKey; dir: 'asc' | 'desc'; onSort: (k: SortKey) => void; end?: boolean }) {
  const on = sort === k;
  return (
    <TableHead aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={end ? 'text-end' : undefined}>
      <button type="button" onClick={() => onSort(k)} className={`inline-flex items-center gap-1 hover:text-foreground ${end ? 'flex-row-reverse' : ''}`}>
        {label}{on ? (dir === 'asc' ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />) : <span className="size-3" aria-hidden />}
      </button>
    </TableHead>
  );
}

export default function Organizations() {
  const { get, set } = useUrlState(['q', 'tab', 'domain', 'sort', 'dir']);
  const toast = useToast();
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const tab: OrgTab = isOrgTab(get('tab')) ? (get('tab') as OrgTab) : 'all';
  const domain = (DOMAIN_FILTERS as readonly string[]).includes(get('domain')) ? get('domain') : '';
  const sort: SortKey = isSortKey(get('sort')) ? (get('sort') as SortKey) : 'created';
  const dir: 'asc' | 'desc' = get('dir') === 'asc' ? 'asc' : get('dir') === 'desc' ? 'desc' : sort === 'name' || sort === 'owner' ? 'asc' : 'desc';
  const q = useWorkspaces({ q: get('q') || undefined });
  const all = useMemo(() => q.data?.workspaces ?? [], [q.data]);
  const counts = useMemo(() => tabCounts(all), [all]);
  const rows = useMemo(() => sortOrgs(all.filter((w) => matchTab(w, tab) && (!domain || w.domain.status === domain)), sort, dir), [all, tab, domain, sort, dir]);
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const active = !!(get('q') || get('tab') || domain);
  const clear = () => { setSearch(''); set({ q: null, tab: null, domain: null }); };
  const [exporting, setExporting] = useState(false);
  const onSort = (k: SortKey) => set({ sort: k, dir: sort === k ? (dir === 'asc' ? 'desc' : 'asc') : k === 'name' || k === 'owner' ? 'asc' : 'desc', page: null });

  async function exportCsv() {
    setExporting(true);
    try { await api.workspaces.exportCsv({ q: get('q') || undefined, status: tab === 'all' ? undefined : tab }); toast.success('Organizations exported to CSV.'); }
    catch (e) { toast.error(`Export failed. ${errorMessage(e)}`); } finally { setExporting(false); }
  }

  return (
    <>
      <PageHeader title="Organizations" description="Every customer organization on the platform. Open one to see its people, domains and history."
        actions={<Button variant="outline" size="sm" onClick={() => void exportCsv()} disabled={exporting || !rows.length}>{exporting ? <Spinner /> : <Download />}Export CSV</Button>} />
      <div className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by status">
          {ORG_TABS.map((t) => (
            <Button key={t.id} size="sm" variant={tab === t.id ? 'default' : 'outline'} aria-pressed={tab === t.id} onClick={() => set({ tab: t.id === 'all' ? null : t.id, page: null })}>
              {t.label}<span className="tnum font-normal">{q.data ? formatNumber(counts[t.id]) : '–'}</span>
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter organizations">
          <div className="relative w-80"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, domain, owner or contact" aria-label="Search organizations" className="h-8 ps-8" /></div>
          <Select value={domain || 'any'} onValueChange={(v) => set({ domain: v === 'any' ? null : v, page: null })}>
            <SelectTrigger size="sm" className="w-52" aria-label="Domain status"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="any">Any domain status</SelectItem>{DOMAIN_FILTERS.map((d) => <SelectItem key={d} value={d}>{DOMAIN_STATUS_LABEL[d]}</SelectItem>)}</SelectContent>
          </Select>
          {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
        </div>
        {q.isPending ? <TableSkeleton cols={8} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : (
          rows.length === 0 ? <EmptyState title={active ? 'No organizations match' : 'No organizations yet'} body={active ? 'Check the spelling or clear the filters.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
            <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
              <Table>
                <caption className="sr-only">Organizations, {rows.length} results</caption>
                <TableHeader><TableRow>
                  <SortHead k="name" label="Organization" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead k="owner" label="Owner" sort={sort} dir={dir} onSort={onSort} />
                  <TableHead>Status</TableHead><TableHead>Domain</TableHead>
                  <SortHead k="people" label="People" sort={sort} dir={dir} onSort={onSort} end />
                  <SortHead k="storage" label="Storage" sort={sort} dir={dir} onSort={onSort} end />
                  <SortHead k="created" label="Created" sort={sort} dir={dir} onSort={onSort} />
                  <SortHead k="active" label="Last active" sort={sort} dir={dir} onSort={onSort} />
                </TableRow></TableHeader>
                <TableBody>
                  {shown.map((w) => (
                    <TableRow key={w.id} data-row={w.id}>
                      <TableCell className="max-w-72"><Link to={`/organizations/${w.id}`} className="block truncate font-medium hover:underline">{w.name}</Link><span className="block truncate font-mono text-xs text-ink-4">{w.primaryDomain}</span></TableCell>
                      <TableCell className="max-w-56"><span className="block truncate">{w.owner}</span></TableCell>
                      <TableCell><WorkspaceStatusPill status={w.status} /></TableCell>
                      <TableCell><Pill tone={w.domain.live ? 'ok' : w.domain.verified ? 'brand' : 'warn'}>{DOMAIN_STATUS_LABEL[w.domain.status] ?? w.domain.status}</Pill><span className="mt-0.5 block text-xs text-ink-4">{PROOF_LABEL[w.domain.proof] ?? w.domain.proof}</span></TableCell>
                      <TableCell className="tnum text-end">{formatNumber(w.users)}</TableCell>
                      <TableCell className="tnum whitespace-nowrap text-end text-ink-2">{formatBytes(w.storageBytes)}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2">{formatDate(w.createdAt)}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(w.lastActivityAt)}>{formatRelative(w.lastActivityAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager page={page} pageSize={PAGE_SIZE} total={rows.length} onPage={(p) => set({ page: String(p) })} noun="organizations" />
            </div>
          )
        )}
      </div>
    </>
  );
}
