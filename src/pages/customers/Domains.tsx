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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useDomains, type DomainProblem, type DomainQuery } from '@/lib/api/v2/people';
import { DOMAIN_STATUS_LABEL } from '@/lib/labels';
import { formatDate, formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const CHIPS: { id: DomainProblem | 'all'; label: string; help: string }[] = [
  { id: 'all', label: 'All', help: 'Every domain' },
  { id: 'records', label: 'Records failing', help: 'A DNS record that used to be right no longer is' },
  { id: 'claim', label: 'Claim expiring', help: 'Domain not proven yet and the claim period is running out' },
  { id: 'not_live', label: 'Mail not live', help: 'Mail is not flowing through this domain yet' },
];

export default function Domains() {
  const { get, set } = useUrlState(['q', 'problem']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const problem = (['records', 'claim', 'not_live'] as string[]).includes(get('problem')) ? (get('problem') as DomainProblem) : undefined;
  const query = useMemo<DomainQuery>(() => ({ q: get('q') || undefined, problem, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [get('q'), problem, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useDomains(query);
  const res = q.data?.available ? q.data.data : null;
  const active = !!(get('q') || problem);
  const clear = () => { setSearch(''); set({ q: null, problem: null }); };

  return (
    <>
      <PageHeader title="Domains" description="Every domain across all organizations, with the ones that need a look first in the filters." />
      {q.isPending ? <div className="rounded-lg border bg-card"><TableSkeleton cols={6} /></div>
        : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : !q.data?.available ? <Unavailable what="The domain directory" />
        : res && (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by problem">
              {CHIPS.map((c) => { const on = (problem ?? 'all') === c.id; const n = c.id === 'all' ? res.counts.all : res.counts[c.id];
                return <Button key={c.id} size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} title={c.help} onClick={() => set({ problem: c.id === 'all' ? null : c.id })}>{c.label}<span className={on ? "tnum" : "tnum opacity-70"}>{formatNumber(n)}</span></Button>; })}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter domains">
              <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search domain or organization" aria-label="Search domains" className="h-8 ps-8" /></div>
              {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
            </div>
            {res.domains.length === 0 ? <EmptyState title={active ? 'No domains match these filters' : 'No domains yet'} body={active ? 'Try another filter.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table>
                  <caption className="sr-only">Domains, {res.total} results</caption>
                  <TableHeader><TableRow><TableHead>Domain</TableHead><TableHead>Organization</TableHead><TableHead>Status</TableHead><TableHead className="text-end">Records</TableHead><TableHead>Flags</TableHead><TableHead>Checked</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {res.domains.map((d) => (
                      <TableRow key={`${d.workspaceId}/${d.domain}`} data-row={d.domain}>
                        <TableCell className="max-w-72"><Link to={`/organizations/${d.workspaceId}/domains`} className="block truncate font-mono text-xs font-medium hover:underline">{d.domain}</Link>{d.primary && <span className="text-xs text-ink-4">Primary</span>}</TableCell>
                        <TableCell className="max-w-56"><Link to={`/organizations/${d.workspaceId}`} className="block truncate hover:underline">{d.workspaceName}</Link></TableCell>
                        <TableCell><Pill tone={d.live ? 'ok' : d.verified ? 'brand' : 'warn'}>{DOMAIN_STATUS_LABEL[d.status] ?? d.status}</Pill></TableCell>
                        <TableCell className="tnum text-end text-ink-2">{d.recordsTotal ? `${d.recordsOk} of ${d.recordsTotal}` : '—'}</TableCell>
                        <TableCell className="whitespace-normal"><span className="flex flex-wrap gap-1">
                          {d.regressions > 0 && <Pill tone="bad" dot={false}>{d.regressions} record{d.regressions === 1 ? '' : 's'} failing</Pill>}
                          {d.claimExpiresAt && <Pill tone="warn" dot={false}><span title={formatDate(d.claimExpiresAt)}>Claim ends in {d.claimDaysLeft ?? 0} d</span></Pill>}
                          {!d.live && !d.claimExpiresAt && d.regressions === 0 && <Pill tone="neutral" dot={false}>Mail not live</Pill>}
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
