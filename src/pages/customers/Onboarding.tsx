import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Bookmark, Download, Search, Ticket, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { DatePicker } from '@/components/DatePicker';
import { Pager } from '@/components/Pager';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { Pill, SignupStatusPill } from '@/components/Pill';
import { SignupDrawer } from '@/pages/customers/SignupDrawer';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api/endpoints';
import { errorMessage, qk, useSettings } from '@/lib/api/hooks';
import type { Signup, SignupChoice, SignupQuery, SignupStatus } from '@/lib/api/types';
import { CHOICE_LABEL } from '@/lib/labels';
import { FLAG_LABEL, STAGES, flagsFor, idleFor, isStuck, stageLabel, type StageId } from '@/lib/onboarding';
import { deleteFilter, loadSavedFilters, saveFilter, type SavedFilter } from '@/lib/saved-filters';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 25;
const FILTER_KEYS = ['q', 'choice', 'from', 'to'] as const;
const TABS = ['needs', 'progress', 'waitlist', 'completed', 'dead'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { needs: 'Needs action', progress: 'In progress', waitlist: 'Waitlist', completed: 'Completed', dead: 'Dead' };
const TAB_HELP: Record<Tab, string> = {
  needs: 'Stuck signups and waitlist requests waiting for approval', progress: 'Active or idle, not yet abandoned', waitlist: 'Asked for access in invite-only mode, including approved',
  completed: 'The organization was created', dead: 'Abandoned (no activity for 48 hours) or expired (older than 30 days)',
};
const POLICY_LABEL = { open: 'Open', invite: 'Invite only', closed: 'Closed' } as const;

function SavedViews({ current, onApply }: { current: Record<string, string>; onApply: (p: Record<string, string>) => void }) {
  const [list, setList] = useState<SavedFilter[]>(() => loadSavedFilters('onboarding'));
  const [name, setName] = useState(''); const [open, setOpen] = useState(false);
  const hasFilters = Object.values(current).some(Boolean);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button variant="outline" size="sm"><Bookmark />Saved views{list.length > 0 && <span className="tnum text-muted-foreground">{list.length}</span>}</Button></PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <p className="mb-2 text-xs text-muted-foreground">Saved in this browser only. They are not shared with the team.</p>
        {list.length === 0 ? <p className="text-sm text-muted-foreground">No saved views yet. Set some filters, name them below, and they appear here.</p> : (
          <ul className="grid gap-0.5" aria-label="Saved views">
            {list.map((f) => (
              <li key={f.name} className="flex items-center gap-1">
                <button type="button" className="flex-1 truncate rounded px-2 py-1.5 text-start text-sm hover:bg-muted" onClick={() => { onApply(f.params); setOpen(false); }}>{f.name}</button>
                <Button variant="ghost" size="icon-xs" aria-label={`Delete saved view ${f.name}`} onClick={() => setList(deleteFilter('onboarding', f.name))}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        )}
        <form className="mt-1 flex gap-2 border-t pt-3" onSubmit={(e) => { e.preventDefault(); if (!name.trim() || !hasFilters) return; setList(saveFilter('onboarding', name, current)); setName(''); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name this view" aria-label="Saved view name" className="h-8" />
          <Button type="submit" size="sm" disabled={!name.trim() || !hasFilters}>Save</Button>
        </form>
        {!hasFilters && <p className="mt-2 text-xs text-muted-foreground">Apply at least one filter to save a view.</p>}
      </PopoverContent>
    </Popover>
  );
}

const useList = (q: SignupQuery, enabled = true) => useQuery({ queryKey: qk.signups(q), queryFn: ({ signal }) => api.signups.list(q, signal), enabled, placeholderData: (p) => p });
const byNewest = (a: Signup, b: Signup) => b.createdAt.localeCompare(a.createdAt);

export default function Onboarding() {
  const { get, set, params } = useUrlState(['q', 'choice', 'from', 'to', 'tab', 'stage']);
  const toast = useToast(); const settings = useSettings();
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const tab: Tab = (TABS as readonly string[]).includes(get('tab')) ? (get('tab') as Tab) : 'needs';
  const stage = STAGES.some((s) => s.id === get('stage')) ? (get('stage') as StageId) : null;
  const choice = (['email', 'no_email', 'none'] as string[]).includes(get('choice')) ? (get('choice') as SignupChoice) : undefined;
  const page = Math.max(1, Number(get('page')) || 1);
  const filters = useMemo<SignupQuery>(() => ({ q: get('q') || undefined, choice, from: get('from') || undefined, to: get('to') || undefined }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const big = (status: SignupStatus, on = true) => useList({ ...filters, status, limit: 500 }, on); // eslint-disable-line react-hooks/rules-of-hooks
  const run = big('in_progress'); const wait = big('waitlist');
  const appr = big('approved', tab === 'waitlist'); const aband = big('abandoned', tab === 'dead'); const exp = big('expired', tab === 'dead');
  const done = useList({ ...filters, status: 'completed', limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }, tab === 'completed');
  const block = useQuery({ queryKey: qk.blocklist, queryFn: api.settings.blocklist, staleTime: 60_000 });
  const consumer = useMemo(() => { const s = new Set(block.data?.freeMailDefaults ?? []); for (const e of block.data?.entries ?? []) { if (e.kind === 'free_mail') s.add(e.value); if (e.kind === 'free_mail_allow') s.delete(e.value); } return s; }, [block.data]);

  const now = Date.now();
  const counts = run.data?.counts ?? wait.data?.counts ?? {};
  const running = run.data?.signups ?? []; const waiting = wait.data?.signups ?? [];
  const stuck = running.filter((s) => isStuck(s, now)).sort((a, b) => a.lastActivityAt.localeCompare(b.lastActivityAt));
  const stageRows = (r: Signup[]) => (stage && stage !== 'created' && stage !== 'waitlist' ? r.filter((s) => s.step === stage) : r);
  const rowsByTab: Record<Tab, Signup[] | null> = {
    needs: run.data && wait.data ? [...stageRows(stuck), ...(stage ? [] : [...waiting].sort(byNewest))] : null,
    progress: run.data ? stageRows(running) : null,
    waitlist: wait.data && appr.data ? [...waiting, ...appr.data.signups].sort(byNewest) : null,
    completed: done.data?.signups ?? null,
    dead: aband.data && exp.data ? [...aband.data.signups, ...exp.data.signups].sort(byNewest) : null,
  };
  const live = { needs: run, progress: run, waitlist: wait.isError ? wait : appr, completed: done, dead: aband.isError ? aband : exp }[tab];
  const rows = rowsByTab[tab];
  const total = tab === 'completed' ? done.data?.total ?? 0 : rows?.length ?? 0;
  const visible = rows ? (tab === 'completed' ? rows : rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)) : [];
  const tabCount: Record<Tab, number | null> = { needs: run.data && wait.data ? stuck.length + (counts.waitlist ?? 0) : null, progress: counts.in_progress ?? null, waitlist: (counts.waitlist ?? 0) + (counts.approved ?? 0), completed: counts.completed ?? null, dead: (counts.abandoned ?? 0) + (counts.expired ?? 0) };

  const current = Object.fromEntries(FILTER_KEYS.map((k) => [k, get(k)]));
  const active = Object.values(current).some(Boolean) || !!stage;
  const clear = () => { setSearch(''); set({ q: null, choice: null, from: null, to: null, stage: null }); };
  const openId = get('id');
  const [exporting, setExporting] = useState(false);
  async function exportCsv() {
    setExporting(true);
    try { await api.signups.exportCsv(filters); toast.success('Onboarding exported to CSV.'); }
    catch (e) { toast.error(`Export failed. ${errorMessage(e)}`); } finally { setExporting(false); }
  }
  const mode = settings.data?.signupMode.effective as keyof typeof POLICY_LABEL | undefined;
  const board = STAGES.map((s) => {
    const inStage = running.filter((r) => r.step === s.id);
    const n = s.id === 'created' ? counts.completed : s.id === 'waitlist' ? counts.waitlist : inStage.length;
    return { ...s, n: n ?? 0, stuck: s.id === 'created' || s.id === 'waitlist' ? 0 : inStage.filter((r) => isStuck(r, now)).length };
  });
  const pickStage = (id: StageId) => {
    if (stage === id) return set({ stage: null, page: null });
    set({ stage: id, tab: id === 'created' ? 'completed' : id === 'waitlist' ? 'waitlist' : 'progress', page: null });
  };

  return (
    <>
      <PageHeader title="Onboarding" description="Everyone who started setting up, by stage. Find who is stuck and unblock them."
        actions={<>
          {mode && <Link to="/settings/signup" className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs hover:border-line-strong" data-testid="policy-chip"><span className="text-muted-foreground">Signup policy</span><span className="font-medium">{POLICY_LABEL[mode]}</span></Link>}
          <Button variant="outline" size="sm" asChild><Link to="/settings/invites"><Ticket />Invite codes</Link></Button>
          <Button variant="outline" size="sm" onClick={() => void exportCsv()} disabled={exporting}>{exporting ? <Spinner /> : <Download />}Export CSV</Button>
        </>} />

      <ol className="mb-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-4 xl:grid-cols-7" aria-label="Pipeline stages">
        {board.map((s, i) => (
          <li key={s.id} className="bg-card">
            <button type="button" aria-pressed={stage === s.id} data-stage={s.id} onClick={() => pickStage(s.id)} aria-label={`${s.label}: ${s.n}${s.stuck ? `, ${s.stuck} stuck` : ''}`}
              className={cn('flex h-full w-full flex-col items-start gap-1 px-3.5 py-3 text-start hover:bg-muted/60', stage === s.id && 'bg-brand-tint')}>
              <span className="flex w-full items-center justify-between text-xs font-medium text-muted-foreground"><span>{s.label}</span>{i < 5 && <span aria-hidden className="text-ink-4">›</span>}</span>
              <span className="tnum text-2xl font-semibold leading-none tracking-tight">{run.isPending && s.id !== 'created' && s.id !== 'waitlist' ? '–' : formatNumber(s.n)}</span>
              <span className={cn('text-xs', s.stuck ? 'font-medium text-warn' : 'text-ink-4')}>{s.id === 'created' ? 'Completed' : s.id === 'waitlist' ? 'Awaiting approval' : s.stuck ? `${s.stuck} stuck` : 'None stuck'}</span>
            </button>
          </li>
        ))}
      </ol>

      <div className="rounded-lg border bg-card">
        <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by queue">
          {TABS.map((t) => (
            <Button key={t} size="sm" variant={tab === t ? 'default' : 'outline'} aria-pressed={tab === t} title={TAB_HELP[t]} onClick={() => set({ tab: t === 'needs' ? null : t, stage: null, page: null })}>
              {TAB_LABEL[t]}{tabCount[t] !== null && <span className="tnum opacity-70">{formatNumber(tabCount[t])}</span>}
            </Button>
          ))}
          {stage && <Pill tone="brand" dot={false} className="ms-2">Stage: {stageLabel(stage)}</Pill>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter onboarding">
          <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search contact, company or domain" aria-label="Search onboarding" className="h-8 ps-8" /></div>
          <Select value={choice ?? 'any'} onValueChange={(v) => set({ choice: v === 'any' ? null : v })}>
            <SelectTrigger size="sm" className="w-56" aria-label="Domain choice"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="any">Any domain choice</SelectItem>{(Object.keys(CHOICE_LABEL) as SignupChoice[]).map((c) => <SelectItem key={c} value={c}>{CHOICE_LABEL[c]}</SelectItem>)}</SelectContent>
          </Select>
          <DatePicker label="Started from" value={get('from')} max={get('to') || undefined} onChange={(v) => set({ from: v })} />
          <DatePicker label="Started to" value={get('to')} min={get('from') || undefined} onChange={(v) => set({ to: v })} />
          <SavedViews current={current} onApply={(p) => set({ ...Object.fromEntries(FILTER_KEYS.map((k) => [k, p[k] ?? null])), page: null })} />
          {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
        </div>
        {!rows && live.isPending ? <TableSkeleton cols={7} /> : !rows && live.isError ? <ErrorState error={live.error} onRetry={() => void live.refetch()} retrying={live.isFetching} className="m-4" /> : rows && (
          rows.length === 0 && total === 0 ? (
            <EmptyState title={active ? 'No signups match these filters' : tab === 'needs' ? 'No stuck signups' : `Nothing in ${TAB_LABEL[tab].toLowerCase()}`}
              body={active ? 'Try removing a filter or widening the date range.' : tab === 'needs' ? 'Everyone who started in the last 7 days is moving.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} />
          ) : (
            <div className={live.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={live.isFetching}>
              <Table>
                <caption className="sr-only">{TAB_LABEL[tab]}, {total} signups</caption>
                <TableHeader><TableRow>
                  <TableHead>Contact</TableHead><TableHead>Company</TableHead><TableHead>Furthest step</TableHead><TableHead>Status</TableHead><TableHead>Started</TableHead><TableHead>Last activity</TableHead><TableHead>Stuck for</TableHead><TableHead>Flags</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {visible.map((s) => { const st = isStuck(s, now); const flags = flagsFor(s, consumer); return (
                    <TableRow key={s.id} data-row={s.id} data-stuck={st || undefined} className="cursor-pointer" data-state={openId === s.id ? 'selected' : undefined} onClick={() => set({ id: s.id }, { replace: false })}>
                      <TableCell className="max-w-64">
                        <button type="button" className="block max-w-full truncate text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); set({ id: s.id }, { replace: false }); }} aria-label={`Open signup ${s.contact}`}>{s.contact}</button>
                        {s.name && <span className="block truncate text-xs text-ink-4">{s.name}</span>}
                      </TableCell>
                      <TableCell className="max-w-52"><span className="block truncate">{s.company?.companyName ?? <span className="text-ink-4">—</span>}</span>{s.domain && <span className="block truncate font-mono text-xs text-ink-4">{s.domain}</span>}</TableCell>
                      <TableCell className="text-ink-2">{stageLabel(s.step)}</TableCell>
                      <TableCell><SignupStatusPill status={s.status} /></TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2"><time dateTime={s.createdAt} title={formatDateTime(s.createdAt)}>{formatRelative(s.createdAt)}</time></TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2"><time dateTime={s.lastActivityAt} title={formatDateTime(s.lastActivityAt)}>{formatRelative(s.lastActivityAt)}</time></TableCell>
                      <TableCell className="tnum whitespace-nowrap">{st ? <span className="font-medium text-warn">{idleFor(s.lastActivityAt, now)}</span> : <span className="text-ink-4">—</span>}</TableCell>
                      <TableCell>{flags.length ? <span className="flex flex-wrap gap-1">{flags.map((f) => <Pill key={f} tone="warn" dot={false}>{FLAG_LABEL[f]}</Pill>)}</span> : <span className="text-ink-4">—</span>}</TableCell>
                    </TableRow>); })}
                </TableBody>
              </Table>
              <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={(p) => set({ page: String(p) })} noun="signups" />
            </div>
          )
        )}
      </div>
      <SignupDrawer id={openId || null} onClose={() => set({ id: null }, { replace: false })} />
    </>
  );
}
