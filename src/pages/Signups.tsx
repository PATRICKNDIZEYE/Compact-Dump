import { useMemo, useState } from 'react';
import { Bookmark, Download, Search, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { SignupStatusPill } from '@/components/Pill';
import { SignupDrawer } from '@/pages/SignupDrawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api/endpoints';
import { errorMessage, useSignups } from '@/lib/api/hooks';
import type { SignupChoice, SignupQuery, SignupStatus } from '@/lib/api/types';
import { CHOICE_LABEL, SIGNUP_STATUSES, STATUS_HELP, STATUS_LABEL, STEP_LABEL } from '@/lib/labels';
import { deleteFilter, loadSavedFilters, saveFilter, type SavedFilter } from '@/lib/saved-filters';
import { formatRelative, formatDateTime, formatNumber } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const FILTER_KEYS = ['q', 'status', 'choice', 'from', 'to'] as const;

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
  const { get, set, params } = useUrlState(['q', 'status', 'choice', 'from', 'to']);
  const toast = useToast();
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));

  const status = (SIGNUP_STATUSES as string[]).includes(get('status')) ? (get('status') as SignupStatus) : undefined;
  const choice = (['email', 'no_email', 'none'] as string[]).includes(get('choice')) ? (get('choice') as SignupChoice) : undefined;
  const page = Math.max(1, Number(get('page')) || 1);
  const filters = useMemo<SignupQuery>(() => ({ q: get('q'), status, choice, from: get('from') || undefined, to: get('to') || undefined }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = useMemo<SignupQuery>(() => ({ ...filters, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [filters, page]);
  const q = useSignups(query);
  const current = Object.fromEntries(FILTER_KEYS.map((k) => [k, get(k)]));
  const active = Object.values(current).some(Boolean);
  const [exporting, setExporting] = useState(false);
  const openId = get('id');
  const clear = () => { setSearch(''); set({ q: null, status: null, choice: null, from: null, to: null }); };
  const counts = q.data?.counts ?? {};

  async function exportCsv() {
    setExporting(true);
    try { await api.signups.exportCsv(filters); toast.success('Signups exported to CSV.'); }
    catch (e) { toast.error(`Export failed. ${errorMessage(e)}`); } finally { setExporting(false); }
  }

  return (
    <>
      <PageHeader title="Signups" description="Everyone who started signing up, including those who never finished."
        actions={<Button variant="outline" size="sm" onClick={() => void exportCsv()} disabled={exporting || !q.data?.total}>{exporting ? <Spinner /> : <Download />}Export CSV</Button>} />
      <div className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by status">
          <Button size="sm" variant={status ? 'outline' : 'default'} aria-pressed={!status} onClick={() => set({ status: null })}>All</Button>
          {SIGNUP_STATUSES.map((st) => (
            <Button key={st} size="sm" variant={status === st ? 'default' : 'outline'} aria-pressed={status === st} title={STATUS_HELP[st]} onClick={() => set({ status: status === st ? null : st })}>
              {STATUS_LABEL[st]}<span className="tnum opacity-70">{formatNumber(counts[st] ?? 0)}</span>
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter signups">
          <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search contact, company, domain or workspace" aria-label="Search signups" className="h-8 ps-8" /></div>
          <Select value={choice ?? 'any'} onValueChange={(v) => set({ choice: v === 'any' ? null : v })}>
            <SelectTrigger size="sm" className="w-56" aria-label="Domain choice"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="any">Any domain choice</SelectItem>{(Object.keys(CHOICE_LABEL) as SignupChoice[]).map((c) => <SelectItem key={c} value={c}>{CHOICE_LABEL[c]}</SelectItem>)}</SelectContent>
          </Select>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">From<Input type="date" value={get('from')} max={get('to') || undefined} onChange={(e) => set({ from: e.target.value })} className="h-8 w-36" /></label>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">To<Input type="date" value={get('to')} min={get('from') || undefined} onChange={(e) => set({ to: e.target.value })} className="h-8 w-36" /></label>
          <SavedViews current={current} onApply={(p) => set({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, p[k] ?? null])), page: null })} />
          {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
        </div>
        {q.isPending ? <TableSkeleton cols={6} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data && (
          q.data.signups.length === 0 ? <EmptyState title={active ? 'No signups match these filters' : 'No signups yet'} body={active ? 'Try removing a filter or widening the date range.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
            <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
              <Table>
                <caption className="sr-only">Signups, {q.data.total} results</caption>
                <TableHeader><TableRow>
                  <TableHead>Contact</TableHead><TableHead>Company</TableHead><TableHead>Furthest step</TableHead><TableHead>Status</TableHead><TableHead>Started</TableHead><TableHead>Last activity</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {q.data.signups.map((s) => (
                    <TableRow key={s.id} data-row={s.id} className="cursor-pointer" data-state={openId === s.id ? 'selected' : undefined} onClick={() => set({ id: s.id }, { replace: false })}>
                      <TableCell className="max-w-72">
                        <button type="button" className="block max-w-full truncate text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); set({ id: s.id }, { replace: false }); }} aria-label={`Open signup ${s.contact}`}>{s.contact}</button>
                        {s.name && <span className="block truncate text-xs text-ink-4">{s.name}</span>}
                      </TableCell>
                      <TableCell className="max-w-56"><span className="block truncate">{s.company?.companyName ?? <span className="text-ink-4">—</span>}</span>{s.domain && <span className="block truncate font-mono text-xs text-ink-4">{s.domain}</span>}</TableCell>
                      <TableCell className="text-ink-2">{STEP_LABEL[s.step]}</TableCell>
                      <TableCell><SignupStatusPill status={s.status} /></TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2"><time dateTime={s.createdAt} title={formatDateTime(s.createdAt)}>{formatRelative(s.createdAt)}</time></TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2"><time dateTime={s.lastActivityAt} title={formatDateTime(s.lastActivityAt)}>{formatRelative(s.lastActivityAt)}</time></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager page={page} pageSize={PAGE_SIZE} total={q.data.total} onPage={(p) => set({ page: String(p) })} noun="signups" />
            </div>
          )
        )}
      </div>
      <SignupDrawer id={openId || null} onClose={() => set({ id: null }, { replace: false })} />
    </>
  );
}
