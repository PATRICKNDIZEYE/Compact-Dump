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
import { usePeople, type PeopleQuery } from '@/lib/api/v2/people';
import { roleLabel } from '@/lib/labels';
import { formatBytes, formatDate, formatDateTime, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;

export default function People() {
  const { get, set } = useUrlState(['q', 'status', 'twoFactor']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const status = (['active', 'suspended', 'organization_closed'] as string[]).includes(get('status')) ? (get('status') as PeopleQuery['status']) : undefined;
  const twoFactor = get('twoFactor') === 'on' ? true : get('twoFactor') === 'off' ? false : undefined;
  const query = useMemo<PeopleQuery>(() => ({ q: get('q') || undefined, status, twoFactor, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [get('q'), status, twoFactor, page]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = usePeople(query);
  const active = !!(get('q') || status || get('twoFactor'));
  const clear = () => { setSearch(''); set({ q: null, status: null, twoFactor: null }); };
  const res = q.data?.available ? q.data.data : null;

  return (
    <>
      <PageHeader title="People" description="Every mailbox across all organizations. Read-only: people manage themselves in the customer app. Last sign-in counts web app sign-ins only." />
      {q.isPending ? <div className="rounded-lg border bg-card"><TableSkeleton cols={6} /></div>
        : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : !q.data?.available ? <Unavailable what="The people directory" />
        : (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter people">
              <div className="relative w-96"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or organization" aria-label="Search people" className="h-8 ps-8" /></div>
              <Select value={status ?? 'any'} onValueChange={(v) => set({ status: v === 'any' ? null : v })}>
                <SelectTrigger size="sm" className="w-44" aria-label="Status"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="any">Any status</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="suspended">Suspended</SelectItem><SelectItem value="organization_closed">Organization closed</SelectItem></SelectContent>
              </Select>
              <Select value={get('twoFactor') || 'any'} onValueChange={(v) => set({ twoFactor: v === 'any' ? null : v })}>
                <SelectTrigger size="sm" className="w-52" aria-label="Two-step sign-in"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="any">Any two-step state</SelectItem><SelectItem value="on">Two-step on</SelectItem><SelectItem value="off">Two-step off</SelectItem></SelectContent>
              </Select>
              {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
            </div>
            {res && res.people.length === 0 ? <EmptyState title={active ? 'No people match these filters' : 'No people yet'} body={active ? 'Check the spelling or clear the filters.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : res && (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table>
                  <caption className="sr-only">People, {res.total} results</caption>
                  <TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Organization</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead>Two-step</TableHead><TableHead className="text-end">Storage</TableHead><TableHead>Last sign-in</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {res.people.map((p) => (
                      <TableRow key={`${p.organization.id}/${p.email}`} data-row={p.email}>
                        <TableCell className="max-w-64"><span className="block truncate font-medium">{p.name ?? p.email}</span>{p.name && <span className="block truncate text-xs text-ink-4">{p.email}</span>}</TableCell>
                        <TableCell className="max-w-56"><Link to={`/organizations/${p.organization.id}`} className="block truncate hover:underline">{p.organization.name}</Link></TableCell>
                        <TableCell>{roleLabel(p.role)}</TableCell>
                        <TableCell><Pill tone={p.status === 'active' ? 'ok' : 'warn'}>{p.status === 'active' ? 'Active' : p.status === 'suspended' ? 'Suspended' : 'Organization closed'}</Pill></TableCell>
                        <TableCell>{p.twoFactor ? 'On' : <span className="text-warn">Off</span>}</TableCell>
                        <TableCell className="tnum whitespace-nowrap text-end text-ink-2">{p.usedBytes === null ? '—' : `${formatBytes(p.usedBytes)}${p.quotaBytes ? ` of ${formatBytes(p.quotaBytes)}` : ''}`}</TableCell>
                        <TableCell className="whitespace-nowrap text-ink-2" title={p.lastSignInAt ? formatDateTime(p.lastSignInAt) : `Joined ${formatDate(p.createdAt)}`}>{p.lastSignInAt ? formatRelative(p.lastSignInAt) : 'Never'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pager page={page} pageSize={PAGE_SIZE} total={res.total} onPage={(n) => set({ page: String(n) })} noun="people" />
              </div>
            )}
          </div>
        )}
    </>
  );
}
