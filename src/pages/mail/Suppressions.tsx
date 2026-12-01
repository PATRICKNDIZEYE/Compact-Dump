import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Plus, Search, Trash2, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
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
import { api } from '@/lib/api/endpoints';
import { errorMessage, useAction } from '@/lib/api/hooks';
import { REASONS, REASON_HELP, REASON_LABEL, suppressionApi, useSuppressions, type Suppression, type SuppressionQuery, type SuppressionReason } from '@/lib/api/v2/mail';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const PAGE_SIZE = 25;
const REASON_TONE: Record<SuppressionReason, Tone> = { hard_bounce: 'bad', complaint: 'bad', manual: 'neutral' };

function AddDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [org, setOrg] = useState(''); const [address, setAddress] = useState(''); const [why, setWhy] = useState(''); const [err, setErr] = useState<string | null>(null);
  const orgs = useQuery({ queryKey: ['workspaces', {}], queryFn: ({ signal }) => api.workspaces.list({}, signal), enabled: open, staleTime: 30_000 });
  const add = useAction(() => suppressionApi.add({ workspaceId: org, address: address.trim(), reason: why.trim() }), { success: 'Address suppressed.', invalidate: [['v2', 'suppressions'], ['audit']], toastError: false });
  useEffect(() => { if (open) { setOrg(''); setAddress(''); setWhy(''); setErr(null); } }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form className="contents" onSubmit={(e) => { e.preventDefault(); setErr(null); add.mutate(undefined, { onSuccess: () => onOpenChange(false), onError: (x) => setErr(errorMessage(x)) }); }}>
          <DialogHeader><DialogTitle>Suppress an address</DialogTitle><DialogDescription>Mail from this organization to the address is refused until you remove the suppression. Recorded in the audit log.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="sup-org">Organization</Label>
            <Select value={org} onValueChange={setOrg}><SelectTrigger id="sup-org" className="w-full"><SelectValue placeholder={orgs.isPending ? 'Loading…' : 'Choose an organization'} /></SelectTrigger><SelectContent>{(orgs.data?.workspaces ?? []).filter((w) => w.status === 'active').map((w) => <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid gap-1.5"><Label htmlFor="sup-address">Email address</Label><Input id="sup-address" type="email" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="name@company.example" autoComplete="off" /></div>
          <div className="grid gap-1.5"><Label htmlFor="sup-why">Reason</Label><Input id="sup-why" value={why} maxLength={200} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. Asked to stop by phone" /></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={!org || !address.trim() || !why.trim() || add.isPending}>{add.isPending && <Spinner />}Suppress address</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function Suppressions() {
  const { get, set, params } = useUrlState(['q', 'reason']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const reason = (REASONS as string[]).includes(get('reason')) ? (get('reason') as SuppressionReason) : undefined;
  const page = Math.max(1, Number(get('page')) || 1);
  const query = useMemo<SuppressionQuery>(() => ({ q: get('q') || undefined, reason, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useSuppressions(query);
  const [adding, setAdding] = useState(false); const [removing, setRemoving] = useState<Suppression | null>(null);
  const remove = useAction((v: { s: Suppression; reason: string }) => suppressionApi.remove(v.s, v.reason), { success: 'Suppression removed.', invalidate: [['v2', 'suppressions'], ['audit']], toastError: false });
  const res = q.data?.available ? q.data.data : null; const active = !!(get('q') || reason);
  const clear = () => { setSearch(''); set({ q: null, reason: null }); };
  const total = res ? Object.values(res.counts).reduce((a, n) => a + n, 0) : 0;
  return (
    <>
      <PageHeader title="Suppressions" description="Addresses an organization must not send to: hard bounces, spam complaints and ones staff added. Sends to them are refused."
        actions={res && <GatedButton perm="suppressions.manage" size="sm" onClick={() => setAdding(true)}><Plus />Suppress an address</GatedButton>} />
      {q.isPending ? <div className="rounded-lg border bg-card"><TableSkeleton cols={6} /></div>
        : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : !res ? <Unavailable what="Suppressions" />
        : (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by reason">
              <Button size="sm" variant={reason ? 'outline' : 'default'} aria-pressed={!reason} onClick={() => set({ reason: null })}>All<span className="tnum opacity-70">{formatNumber(total)}</span></Button>
              {REASONS.map((r) => <Button key={r} size="sm" variant={reason === r ? 'default' : 'outline'} aria-pressed={reason === r} title={REASON_HELP[r]} onClick={() => set({ reason: reason === r ? null : r })}>{REASON_LABEL[r]}<span className="tnum opacity-70">{formatNumber(res.counts[r] ?? 0)}</span></Button>)}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter suppressions">
              <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search part of an address" aria-label="Search suppressions" className="h-8 ps-8" /></div>
              {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
            </div>
            {res.suppressions.length === 0 ? <EmptyState title={active ? 'No suppressions match' : 'Nothing is suppressed'} body={active ? 'Try another filter.' : 'Hard bounces and spam complaints appear here automatically.'} action={active ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined} /> : (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table><caption className="sr-only">Suppressions, {res.total} results</caption>
                  <TableHeader><TableRow><TableHead>Address</TableHead><TableHead>Organization</TableHead><TableHead>Reason</TableHead><TableHead>Detail</TableHead><TableHead>Added</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                  <TableBody>{res.suppressions.map((s) => (
                    <TableRow key={`${s.workspaceId}/${s.address}`} data-suppression={s.address}>
                      <TableCell className="max-w-64"><span className="block truncate font-mono text-xs font-medium">{s.address}</span></TableCell>
                      <TableCell className="max-w-48">{s.organization ? <Link to={`/organizations/${s.organization.id}`} className="block truncate hover:underline">{s.organization.name}</Link> : '—'}</TableCell>
                      <TableCell><Pill tone={REASON_TONE[s.reason]}>{REASON_LABEL[s.reason]}</Pill></TableCell>
                      <TableCell className="max-w-64 whitespace-normal text-ink-2">{s.detail || '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(s.createdAt)}>{formatRelative(s.createdAt)}<span className="block text-xs text-ink-4">{s.createdBy}</span></TableCell>
                      <TableCell className="text-end"><GatedButton perm="suppressions.manage" variant="ghost" size="sm" onClick={() => setRemoving(s)} aria-label={`Remove suppression for ${s.address}`}><Trash2 />Remove</GatedButton></TableCell>
                    </TableRow>))}</TableBody></Table>
                <Pager page={page} pageSize={PAGE_SIZE} total={res.total} onPage={(p) => set({ page: String(p) })} noun="suppressions" />
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">{res.enforcement}</p>
              </div>)}
          </div>)}
      <AddDialog open={adding} onOpenChange={setAdding} />
      {removing && <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(null)} spec={{ title: `Remove the suppression for ${removing.address}?`, description: removing.reason === 'complaint' ? 'This person marked mail from the organization as spam. Removing the suppression lets the organization email them again; only do it if they asked.' : 'The organization can send to this address again. Recorded in the audit log.', confirmLabel: 'Remove suppression', destructive: removing.reason === 'complaint', reason: { label: 'Reason', required: true }, onConfirm: ({ reason: r }) => remove.mutateAsync({ s: removing, reason: r }) }} />}
    </>
  );
}
