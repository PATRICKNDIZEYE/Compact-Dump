import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Bookmark, Download, Filter, Search, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { SignupStatusPill } from '@/components/Pill';
import { SignupDrawer } from '@/pages/SignupDrawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api/endpoints';
import { errorMessage, useSignups } from '@/lib/api/hooks';
import { SIGNUP_STATUSES, SIGNUP_STEPS, type SignupQuery, type SignupStatus, type SignupStep } from '@/lib/api/types';
import { deleteFilter, loadSavedFilters, saveFilter, type SavedFilter } from '@/lib/saved-filters';
import { formatRelative, formatDateTime, humanize } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const FILTER_KEYS = ['q', 'status', 'step', 'from', 'to'] as const;
const STEP_LABEL: Record<SignupStep, string> = { email: 'Signup started', verify: 'Email verified', company: 'Company details', workspace: 'Workspace created', domain: 'Domain proven', live: 'Mail live' };

function SortHead({ label, field, sort, onSort, className }: { label: string; field: string; sort: string; onSort: (s: string) => void; className?: string }) {
  const [cur, dir] = sort.split(':'); const active = cur === field;
  const Icon = !active ? ArrowUpDown : dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead className={className} aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="-ms-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:text-foreground" onClick={() => onSort(`${field}:${active && dir === 'desc' ? 'asc' : 'desc'}`)}>
        {label}<Icon className={`size-3 ${active ? '' : 'opacity-40'}`} aria-hidden />
      </button>
    </TableHead>
  );
}

function SavedViews({ current, onApply }: { current: Record<string, string>; onApply: (p: Record<string, string>) => void }) {
  const [list, setList] = useState<SavedFilter[]>(() => loadSavedFilters('signups'));
  const [name, setName] = useState(''); const [open, setOpen] = useState(false);
  const hasFilters = Object.values(current).some(Boolean);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" size="sm"><Bookmark />Saved views{list.length > 0 && <span className="tnum text-muted-foreground">{list.length}</span>}</Button></PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        {list.length === 0 ? <p className="text-sm text-muted-foreground">No saved views yet. Set some filters, name them below, and they appear here.</p> : (
          <ul className="grid gap-0.5" aria-label="Saved views">
            {list.map((f) => (
              <li key={f.name} className="flex items-center gap-1">
                <button type="button" className="flex-1 truncate rounded px-2 py-1.5 text-start text-sm hover:bg-muted" onClick={() => { onApply(f.params); setOpen(false); }}>{f.name}</button>
                <Button variant="ghost" size="icon-xs" aria-label={`Delete saved view ${f.name}`} onClick={() => setList(deleteFilter('signups', f.name))}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        )}
        <form className="mt-1 flex gap-2 border-t pt-3" onSubmit={(e) => { e.preventDefault(); if (!name.trim() || !hasFilters) return; setList(saveFilter('signups', name, current)); setName(''); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this view" aria-label="Saved view name" className="h-8" />
          <Button type="submit" size="sm" disabled={!name.trim() || !hasFilters}>Save</Button>
        </form>
        {!hasFilters && <p className="text-xs text-muted-foreground">Apply at least one filter to save a view.</p>}
      </PopoverContent>
    </Popover>
  );
}

export default function Signups() {
  const { get, set, params } = useUrlState(['q', 'status', 'step', 'from', 'to', 'sort']);
  const toast = useToast();
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));

  const statuses = get('status').split(',').filter((s): s is SignupStatus => (SIGNUP_STATUSES as readonly string[]).includes(s));
  const page = Math.max(1, Number(get('page')) || 1); const sort = get('sort') || 'started_at:desc';
  const query = useMemo<SignupQuery>(() => ({ q: get('q'), status: statuses.length ? statuses : undefined, step: (get('step') || undefined) as SignupStep | undefined, from: get('from') || undefined, to: get('to') || undefined, page, page_size: PAGE_SIZE, sort }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useSignups(query);
  const current = Object.fromEntries(FILTER_KEYS.map((k) => [k, get(k)]));
  const active = Object.values(current).some(Boolean);
  const [exporting, setExporting] = useState(false);
  const openId = get('id');

  async function exportCsv() {
    setExporting(true);
    try { await api.signups.exportCsv(query); toast.success(`Exported ${q.data?.total ?? ''} signups to CSV.`.replace('  ', ' ')); }
    catch (e) { toast.error(`Export failed. ${errorMessage(e)}`); } finally { setExporting(false); }
  }

  return (
    <>
      <PageHeader title="Signups" description="Everyone who started signing up, including those who never finished."
        actions={<Button variant="outline" size="sm" onClick={() => void exportCsv()} disabled={exporting || !q.data?.total}>{exporting ? <Spinner /> : <Download />}Export CSV</Button>} />
      <div className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter signups">
          <div className="relative w-64"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search email, company or domain" aria-label="Search signups" className="h-8 ps-8" /></div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Filter />Status{statuses.length > 0 && <span className="tnum rounded bg-brand-tint px-1 text-brand">{statuses.length}</span>}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-48">
              {SIGNUP_STATUSES.map((s) => (
                <DropdownMenuCheckboxItem key={s} checked={statuses.includes(s)} onSelect={(e) => e.preventDefault()}
                  onCheckedChange={(c) => set({ status: (c ? [...statuses, s] : statuses.filter((x) => x !== s)).join(',') })}>{humanize(s)}</DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Select value={get('step') || 'any'} onValueChange={(v) => set({ step: v === 'any' ? null : v })}>
            <SelectTrigger size="sm" className="w-44" aria-label="Furthest step reached"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="any">Any step reached</SelectItem>{SIGNUP_STEPS.map((s) => <SelectItem key={s} value={s}>{STEP_LABEL[s]}</SelectItem>)}</SelectContent>
          </Select>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">From<Input type="date" value={get('from')} max={get('to') || undefined} onChange={(e) => set({ from: e.target.value })} className="h-8 w-36" /></label>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">To<Input type="date" value={get('to')} min={get('from') || undefined} onChange={(e) => set({ to: e.target.value })} className="h-8 w-36" /></label>
          <SavedViews current={current} onApply={(p) => set({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, p[k] ?? null])), page: null })} />
          {active && <Button variant="ghost" size="sm" onClick={() => { setSearch(''); set({ q: null, status: null, step: null, from: null, to: null }); }}><X />Clear</Button>}
        </div>
        {q.isPending ? <TableSkeleton cols={6} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data && (
          q.data.items.length === 0 ? <EmptyState title={active ? 'No signups match these filters' : 'No signups yet'} body={active ? 'Try removing a filter or widening the date range.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={() => { setSearch(''); set({ q: null, status: null, step: null, from: null, to: null }); }}>Clear filters</Button> : undefined} /> : (
            <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
              <Table>
                <caption className="sr-only">Signups, {q.data.total} results</caption>
                <TableHeader><TableRow>
                  <SortHead label="Email" field="email" sort={sort} onSort={(s) => set({ sort: s })} />
                  <SortHead label="Company" field="company_name" sort={sort} onSort={(s) => set({ sort: s })} />
                  <SortHead label="Furthest step" field="last_step" sort={sort} onSort={(s) => set({ sort: s })} />
                  <SortHead label="Status" field="status" sort={sort} onSort={(s) => set({ sort: s })} />
                  <TableHead>Source</TableHead>
                  <SortHead label="Started" field="started_at" sort={sort} onSort={(s) => set({ sort: s })} />
                  <SortHead label="Last activity" field="last_activity_at" sort={sort} onSort={(s) => set({ sort: s })} />
                </TableRow></TableHeader>
                <TableBody>
                  {q.data.items.map((s) => (
                    <TableRow key={s.id} data-row={s.id} className="cursor-pointer" data-state={openId === s.id ? 'selected' : undefined} onClick={() => set({ id: s.id }, { replace: false })}>
                      <TableCell className="max-w-64">
                        <button type="button" className="block max-w-full truncate text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); set({ id: s.id }, { replace: false }); }} aria-label={`Open signup ${s.email}`}>{s.email}</button>
                        {!s.email_verified && s.status !== 'blocked' && <span className="text-xs text-ink-4">Email not verified</span>}
                      </TableCell>
                      <TableCell className="max-w-56"><span className="block truncate">{s.company_name ?? <span className="text-ink-4">—</span>}</span>{s.domain && <span className="block truncate font-mono text-xs text-ink-4">{s.domain}</span>}</TableCell>
                      <TableCell className="text-ink-2">{STEP_LABEL[s.last_step]}</TableCell>
                      <TableCell><SignupStatusPill status={s.status} /></TableCell>
                      <TableCell className="max-w-40 truncate text-ink-2">{s.source ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2"><time dateTime={s.started_at} title={formatDateTime(s.started_at)}>{formatRelative(s.started_at)}</time></TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2"><time dateTime={s.last_activity_at} title={formatDateTime(s.last_activity_at)}>{formatRelative(s.last_activity_at)}</time></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager page={q.data.page} pageSize={q.data.page_size} total={q.data.total} onPage={(p) => set({ page: String(p) })} noun="signups" />
            </div>
          )
        )}
      </div>
      <SignupDrawer id={openId || null} onClose={() => set({ id: null }, { replace: false })} />
    </>
  );
}
