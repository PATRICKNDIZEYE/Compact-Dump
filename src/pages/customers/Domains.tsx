import { useMemo } from 'react';
import { Link } from 'react-router';
import { Search, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { Unavailable } from '@/components/V2State';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/Feedback';
import { Pill } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDomains, type DomainQuery } from '@/lib/api/v2/people';
import { DOMAIN_STATUS_LABEL } from '@/lib/labels';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const STATUSES = ['pending', 'verified', 'records_ready', 'live'] as const;

export default function Domains() {
  const { get, set } = useUrlState(['q', 'problems', 'status']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const problems = get('problems') === '1'; const status = (STATUSES as readonly string[]).includes(get('status')) ? (get('status') as DomainQuery['status']) : undefined;
  const query = useMemo<DomainQuery>(() => ({ q: get('q') || undefined, problems: problems || undefined, status, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [get('q'), problems, status, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useDomains(query);
  const res = q.data?.available ? q.data.data : null;
  const active = !!(get('q') || problems || status);
  const clear = () => { setSearch(''); set({ q: null, problems: null, status: null }); };

  return (
    <>
      <PageHeader title="Domains" description="Every domain across all organizations, with the ones that need a look first in the filters." />
      {q.isPending ? <div className="rounded-lg border bg-card"><TableSkeleton cols={6} /></div>
        : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : !q.data?.available ? <Unavailable what="The domain directory" />
        : res && (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by problem">
              <Button size="sm" variant={problems ? 'outline' : 'default'} aria-pressed={!problems} onClick={() => set({ problems: null })}>All domains</Button>
              <Button size="sm" variant={problems ? 'default' : 'outline'} aria-pressed={problems} title="Failing records, a record that used to pass, or a claim lapsing within 2 days" onClick={() => set({ problems: problems ? null : '1' })}>Needs a look</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter domains">
              <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search domain or organization" aria-label="Search domains" className="h-8 ps-8" /></div>
              <Select value={status ?? 'any'} onValueChange={(v) => set({ status: v === 'any' ? null : v })}>
                <SelectTrigger size="sm" className="w-48" aria-label="Domain status"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="any">Any status</SelectItem>{STATUSES.map((st) => <SelectItem key={st} value={st}>{DOMAIN_STATUS_LABEL[st]}</SelectItem>)}</SelectContent>
              </Select>
              {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
            </div>
            {res.domains.length === 0 ? <EmptyState title={active ? 'No domains match these filters' : 'No domains yet'} body={active ? 'Try another filter.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table>
                  <caption className="sr-only">Domains, {res.total} results</caption>
                  <TableHeader><TableRow><TableHead>Domain</TableHead><TableHead>Organization</TableHead><TableHead>Status</TableHead><TableHead className="text-end">Records</TableHead><TableHead>Flags</TableHead><TableHead>Checked</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {res.domains.map((d) => (
                      <TableRow key={`${d.organization.id}/${d.domain}`} data-row={d.domain}>
                        <TableCell className="max-w-72"><Link to={`/organizations/${d.organization.id}/domains`} className="block truncate font-mono text-xs font-medium hover:underline">{d.domain}</Link>{d.primary && <span className="text-xs text-ink-4">Primary</span>}</TableCell>
                        <TableCell className="max-w-56"><Link to={`/organizations/${d.organization.id}`} className="block truncate hover:underline">{d.organization.name}</Link></TableCell>
                        <TableCell><Pill tone={d.mxLiveAt ? 'ok' : d.verified ? 'brand' : 'warn'}>{DOMAIN_STATUS_LABEL[d.status] ?? d.status}</Pill></TableCell>
                        <TableCell className="tnum text-end text-ink-2">{d.records.total ? `${d.records.ok} of ${d.records.total}` : '—'}</TableCell>
                        <TableCell className="whitespace-normal"><span className="flex flex-wrap gap-1">
                          {d.problems.recordsFailing && <Pill tone="bad" dot={false}>Records failing</Pill>}
                          {d.problems.regressions > 0 && <Pill tone="bad" dot={false}>{d.problems.regressions} used to pass</Pill>}
                          {d.problems.claimLapsingSoon && <Pill tone="warn" dot={false}>Claim lapsing soon</Pill>}
                          {!d.mxLiveAt && !d.problems.claimLapsingSoon && !d.problems.recordsFailing && d.problems.regressions === 0 && <Pill tone="neutral" dot={false}>Mail not live</Pill>}
                          </span></TableCell>
                        <TableCell className="whitespace-nowrap text-ink-2" title={d.checkedAt ? formatDateTime(d.checkedAt) : undefined}>{d.checkedAt ? formatRelative(d.checkedAt) : 'Not checked'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pager page={page} pageSize={PAGE_SIZE} total={res.total} onPage={(n) => set({ page: String(n) })} noun="domains" />
              </div>
            )}
          </div>
        )}
    </>
  );
}
