import { useMemo, useState } from 'react';
import { Download, Search, X } from 'lucide-react';
import { DefList, PageHeader, Section } from '@/components/PageHeader';
import { DatePicker } from '@/components/DatePicker';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { Pill } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api } from '@/lib/api/endpoints';
import { errorMessage, useAudit, useSettings } from '@/lib/api/hooks';
import type { AuditEvent, AuditQuery } from '@/lib/api/types';
import { useOperator } from '@/lib/auth';
import { formatDateTime, formatRelative } from '@/lib/format';
import { actionLabel, resultLabel } from '@/lib/labels';
import { useToast } from '@/lib/toast';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';
import { cn } from '@/lib/utils';

export const ACTION_GROUPS: [string, string][] = [['workspace', 'Organization'], ['signup', 'Signup'], ['invite', 'Invite code'], ['blocklist', 'Blocks'], ['settings', 'Settings'], ['approval', 'Approvals'], ['auth', 'Sign-in'], ['access', 'Access denied'], ['system', 'System'], ['audit', 'Audit exports'], ['request', 'Every request']];
export const PRESETS: { id: string; label: string; action: string }[] = [
  { id: 'suspensions', label: 'Suspensions', action: 'workspace.suspend' }, { id: 'settings', label: 'Settings changes', action: 'settings' }, { id: 'signins', label: 'Sign-ins', action: 'auth' },
];
const KEYS = ['q', 'operator', 'action', 'from', 'to', 'requests'];
export const isOk = (r: string) => r === 'ok' || /^2\d\d$/.test(r);

export default function Audit() {
  const { get, set, params } = useUrlState(KEYS); const toast = useToast(); const me = useOperator();
  const settings = useSettings();
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const query = useMemo<AuditQuery>(() => ({ q: get('q') || undefined, operator: get('operator') || undefined, action: get('action') || undefined, from: get('from') || undefined, to: get('to') || undefined, includeRequests: get('requests') === '1' }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useAudit(query); const active = KEYS.some((k) => get(k));
  const [exporting, setExporting] = useState(false); const [open, setOpen] = useState<AuditEvent | null>(null);
  const clear = () => { setSearch(''); set({ q: null, operator: null, action: null, from: null, to: null, requests: null }); };
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];
  const ownOnly = me.role === 'support';
  const staffOptions = [...(settings.data?.operators.map((o) => o.email) ?? []), 'system'];
  return (
    <>
      <PageHeader title="Audit log" description="Every staff sign-in and action, newest first. Individual requests are hidden unless you ask for them."
        actions={<Button variant="outline" size="sm" disabled={exporting || events.length === 0} onClick={async () => { setExporting(true); try { await api.audit.exportCsv(query); toast.success('Audit log exported to CSV.'); } catch (e) { toast.error(`Export failed. ${errorMessage(e)}`); } finally { setExporting(false); } }}>{exporting ? <Spinner /> : <Download />}Export CSV</Button>} />
      {ownOnly && <p role="status" data-testid="own-only" className="mb-4 rounded-md bg-secondary px-3 py-2 text-sm text-ink-2">Your role sees your own actions only.</p>}
      <Section title="Activity" id="audit">
        <div className="flex flex-wrap items-center gap-1.5 border-b px-3 pt-3" role="group" aria-label="Saved views">
          <span className="me-1 text-xs text-muted-foreground">Views</span>
          {PRESETS.map((p) => <Button key={p.id} size="sm" variant={get('action') === p.action ? 'default' : 'outline'} aria-pressed={get('action') === p.action} onClick={() => set({ action: get('action') === p.action ? null : p.action })}>{p.label}</Button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter audit log">
          <div className="relative w-60"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search target or detail" aria-label="Search audit log" className="h-8 ps-8" /></div>
          {!ownOnly && <Select value={get('operator') || 'any'} onValueChange={(v) => set({ operator: v === 'any' ? null : v })}><SelectTrigger size="sm" className="w-52" aria-label="Staff member"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="any">Any staff member</SelectItem>{staffOptions.map((e) => <SelectItem key={e} value={e}>{e}</SelectItem>)}</SelectContent></Select>}
          <Select value={ACTION_GROUPS.some(([k]) => k === get('action')) ? get('action') : get('action') ? 'custom' : 'any'} onValueChange={(v) => set({ action: v === 'any' ? null : v })}><SelectTrigger size="sm" className="w-48" aria-label="Action"><SelectValue>{PRESETS.find((p) => p.action === get('action'))?.label ?? undefined}</SelectValue></SelectTrigger><SelectContent><SelectItem value="any">Any action</SelectItem>{ACTION_GROUPS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
          <DatePicker label="From" value={get('from')} max={get('to') || undefined} onChange={(v) => set({ from: v })} />
          <DatePicker label="To" value={get('to')} min={get('from') || undefined} onChange={(v) => set({ to: v })} />
          <label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={get('requests') === '1'} onCheckedChange={(c) => set({ requests: c === true ? '1' : null })} />Include requests</label>
          {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
        </div>
        {q.isPending ? <TableSkeleton cols={6} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : events.length === 0 ? <EmptyState title="No events match these filters" body={active ? 'Widen the date range or clear the filters.' : undefined} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
          <div className={q.isFetching && !q.isFetchingNextPage ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
            <Table><caption className="sr-only">Audit log, {events.length} entries loaded</caption>
              <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Staff</TableHead><TableHead>Action</TableHead><TableHead>Target</TableHead><TableHead>Result</TableHead><TableHead>IP</TableHead></TableRow></TableHeader>
              <TableBody>{events.map((a) => (
                <TableRow key={a.id} data-audit={a.action} className="cursor-pointer" onClick={() => setOpen(a)}>
                  <TableCell className="whitespace-nowrap text-ink-2"><time dateTime={a.at} title={formatDateTime(a.at)}>{formatRelative(a.at)}</time><span className="block text-xs text-ink-4">{formatDateTime(a.at)}</span></TableCell>
                  <TableCell className="max-w-48 truncate">{a.operator}</TableCell>
                  <TableCell><button type="button" className="text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); setOpen(a); }} aria-label={`Open details: ${actionLabel(a.action)}, ${a.target || a.operator}`}>{actionLabel(a.action)}</button><span className="block font-mono text-[11px] text-ink-4">{a.action}</span></TableCell>
                  <TableCell className="max-w-80 whitespace-normal break-words">{a.target || '—'}{a.detail && <span className="block text-xs text-ink-4">{a.detail}</span>}</TableCell>
                  <TableCell><Pill tone={isOk(a.result) ? 'ok' : 'bad'} dot={false}>{resultLabel(a.result)}</Pill></TableCell>
                  <TableCell className="font-mono text-xs text-ink-2">{a.ip}</TableCell>
                </TableRow>))}</TableBody>
            </Table>
            <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
              <p className="tnum" aria-live="polite">{events.length} entries loaded</p>
              {q.hasNextPage ? <Button variant="outline" size="sm" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>{q.isFetchingNextPage && <Spinner />}Load older</Button> : <span>That is everything</span>}
            </div>
          </div>
        )}
      </Section>
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md" aria-describedby={undefined}>
          {open && <>
            <SheetHeader className="border-b pe-12"><SheetTitle>{actionLabel(open.action)}</SheetTitle><SheetDescription asChild><div className="flex items-center gap-2"><Pill tone={isOk(open.result) ? 'ok' : 'bad'} dot={false}>{resultLabel(open.result)}</Pill><span className={cn('font-mono text-xs')}>{open.action}</span></div></SheetDescription></SheetHeader>
            <div className="p-4"><DefList className="grid-cols-[7rem_1fr]" items={[
              { label: 'When', value: `${formatDateTime(open.at)} (${formatRelative(open.at)})` }, { label: 'Staff', value: open.operator }, { label: 'Target', value: open.target || '—' },
              { label: 'Detail', value: open.detail || '—' }, { label: 'IP address', value: <span className="font-mono text-xs">{open.ip}</span> }, { label: 'Entry', value: <span className="font-mono text-xs">#{open.id}</span> },
            ]} /></div>
          </>}
        </SheetContent>
      </Sheet>
    </>
  );
}
