import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Lock, Plus, Search, Trash2, X } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Pill, type Tone } from '@/components/Pill';
import { Unavailable } from '@/components/V2State';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorMessage, useAction } from '@/lib/api/hooks';
import { REASONS, REASON_HELP, REASON_LABEL, SCOPE_LABEL, suppressionApi, useSuppressions, type Suppression, type SuppressionQuery, type SuppressionReason, type SuppressionScope } from '@/lib/api/v2/mail';
import { formatDate, formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const REASON_TONE: Record<SuppressionReason, Tone> = { hard_bounce: 'bad', soft_bounce: 'warn', complaint: 'bad', manual: 'neutral' };
const SCOPES: SuppressionScope[] = ['platform', 'organization', 'domain'];

function Expiry({ s }: { s: Suppression }) {
  if (s.reason === 'complaint') return <span className="text-ink-2">Never expires</span>;
  if (!s.expiresAt) return <span className="text-ink-2">Until removed</span>;
  const past = Date.parse(s.expiresAt) < Date.now();
  return <span className="text-ink-2" title={formatDateTime(s.expiresAt)}>{past ? 'Expired' : 'Expires'} {formatRelative(s.expiresAt)}</span>;
}

function AddDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [address, setAddress] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null);
  const add = useAction(() => suppressionApi.add({ address: address.trim(), note: note.trim() }), { success: 'Address suppressed.', invalidate: [['v2', 'mail', 'suppressions'], ['audit']], toastError: false });
  useEffect(() => { if (open) { setAddress(''); setNote(''); setErr(null); } }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form className="contents" onSubmit={(e) => { e.preventDefault(); setErr(null); add.mutate(undefined, { onSuccess: () => onOpenChange(false), onError: (x) => setErr(errorMessage(x)) }); }}>
          <DialogHeader><DialogTitle>Suppress an address</DialogTitle><DialogDescription>Mail to this address is refused for every organization until you remove it. Recorded in the audit log.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="sup-address">Email address</Label><Input id="sup-address" type="email" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="name@company.example" autoComplete="off" /></div>
          <div className="grid gap-1.5"><Label htmlFor="sup-note">Why (optional)</Label><Input id="sup-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Asked to stop by phone" /></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={!address.trim() || add.isPending}>{add.isPending && <Spinner />}Suppress address</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function Suppressions() {
  const { get, set, params } = useUrlState(['q', 'reason', 'scope']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const reason = (REASONS as string[]).includes(get('reason')) ? (get('reason') as SuppressionReason) : undefined;
  const scope = (SCOPES as string[]).includes(get('scope')) ? (get('scope') as SuppressionScope) : undefined;
  const page = Math.max(1, Number(get('page')) || 1);
  const query = useMemo<SuppressionQuery>(() => ({ q: get('q') || undefined, reason, scope, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useSuppressions(query);
  const [adding, setAdding] = useState(false); const [removing, setRemoving] = useState<Suppression | null>(null);
  const remove = useAction((id: string) => suppressionApi.remove(id), { success: 'Suppression removed.', invalidate: [['v2', 'mail', 'suppressions'], ['audit']], toastError: false });
  const active = !!(get('q') || reason || scope);
  const clear = () => { setSearch(''); set({ q: null, reason: null, scope: null }); };
  const res = q.data;

  return (
    <>
      <PageHeader title="Suppressions" description="Addresses Fllare will not send to, and why. Hard bounces and complaints are added automatically."
        actions={<GatedButton perm="suppression.manage" size="sm" onClick={() => setAdding(true)}><Plus />Suppress an address</GatedButton>} />
      {q.isPending ? <div className="rounded-lg border bg-card"><TableSkeleton cols={6} /></div>
        : q.isError && !res ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : !res || !res.available ? <Unavailable what="Suppressions" />
        : (() => { const d = res.data; const total = REASONS.reduce((a, r) => a + d.counts[r], 0); return (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by reason">
              <Button size="sm" variant={reason ? 'outline' : 'default'} aria-pressed={!reason} onClick={() => set({ reason: null })}>All<span className="tnum font-normal">{formatNumber(total)}</span></Button>
              {REASONS.map((r) => <Button key={r} size="sm" variant={reason === r ? 'default' : 'outline'} aria-pressed={reason === r} title={REASON_HELP[r]} onClick={() => set({ reason: reason === r ? null : r })}>{REASON_LABEL[r]}<span className="tnum font-normal">{formatNumber(d.counts[r])}</span></Button>)}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter suppressions">
              <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search address, organization or note" aria-label="Search suppressions" className="h-8 ps-8" /></div>
              <Select value={scope ?? 'any'} onValueChange={(v) => set({ scope: v === 'any' ? null : v })}>
                <SelectTrigger size="sm" className="w-48" aria-label="Scope"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="any">Any scope</SelectItem>{SCOPES.map((s) => <SelectItem key={s} value={s}>{SCOPE_LABEL[s]}</SelectItem>)}</SelectContent>
              </Select>
              {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
            </div>
            {d.suppressions.length === 0 ? <EmptyState title={active ? 'No suppressions match these filters' : 'Nothing is suppressed'} body={active ? 'Try another reason or clear the filters.' : 'Addresses appear here after hard bounces, spam complaints, or when staff add them.'} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table>
                  <caption className="sr-only">Suppressions, {d.total} results</caption>
                  <TableHeader><TableRow><TableHead>Address</TableHead><TableHead>Reason</TableHead><TableHead>Applies to</TableHead><TableHead>Added</TableHead><TableHead>Expiry</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                  <TableBody>
                    {d.suppressions.map((s) => (
                      <TableRow key={s.id} data-row={s.id}>
                        <TableCell className="max-w-72"><span className="block truncate font-mono text-xs font-medium">{s.address}</span>{s.note && <span className="block truncate text-xs text-ink-4">{s.note}</span>}</TableCell>
                        <TableCell><Pill tone={REASON_TONE[s.reason]}>{REASON_LABEL[s.reason]}</Pill></TableCell>
                        <TableCell className="max-w-56">{s.workspaceId ? <Link to={`/organizations/${s.workspaceId}`} className="block truncate hover:underline">{s.workspaceName}</Link> : <span>{SCOPE_LABEL[s.scope]}</span>}{s.workspaceId && <span className="block text-xs text-ink-4">{SCOPE_LABEL[s.scope]}</span>}</TableCell>
                        <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(s.createdAt)}>{formatDate(s.createdAt)}</TableCell>
                        <TableCell className="whitespace-nowrap"><Expiry s={s} /></TableCell>
                        <TableCell className="text-end">{s.readOnly
                          ? <span className="inline-flex items-center gap-1 text-xs text-ink-4" title="Spam complaints cannot be removed here"><Lock className="size-3" aria-hidden />Locked</span>
                          : <GatedButton perm="suppression.manage" variant="ghost" size="sm" onClick={() => setRemoving(s)} aria-label={`Remove ${s.address} from suppressions`}><Trash2 />Remove</GatedButton>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pager page={page} pageSize={PAGE_SIZE} total={d.total} onPage={(p) => set({ page: String(p) })} noun="suppressions" />
              </div>
            )}
          </div>); })()}
      <AddDialog open={adding} onOpenChange={setAdding} />
      {removing && <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(null)} spec={{ title: `Remove ${removing.address}?`, description: 'Mail to this address is attempted again. If it bounces or is reported again it will be suppressed again. Recorded in the audit log.', confirmLabel: 'Remove suppression', onConfirm: () => remove.mutateAsync(removing.id) }} />}
    </>
  );
}
