import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { V2State } from '@/components/V2State';
import { useRestrictions } from '@/lib/api/v2/safety';
import { Plus, Trash2 } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { GatedButton, useCan } from '@/components/Gate';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { Pill } from '@/components/Pill';
import { TechDetails } from '@/components/TechDetails';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { errorMessage, qk, useAction } from '@/lib/api/hooks';
import type { BlockKind } from '@/lib/api/types';
import { formatDate, formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { useUrlState } from '@/lib/use-url-state';

const KIND_LABEL: Record<BlockKind, string> = { email: 'Email address', domain: 'Domain', free_mail: 'Consumer mail provider', free_mail_allow: 'Allowed provider' };
const KIND_HELP: Record<BlockKind, string> = {
  email: 'No signups from this address.', domain: 'No signups from this domain, as contact address or organization domain.',
  free_mail: 'Treat this provider as consumer mail: never accepted as an organization domain.', free_mail_allow: 'Stop treating a built-in consumer provider as consumer mail.',
};

export default function Blocks() {
  const { get, set } = useUrlState(); const tab = get('tab') === 'suspended' ? 'suspended' : 'blocks';
  return (
    <>
      <PageHeader title="Blocks & suspensions" description="Enforcement: who may not sign up, and which organizations are suspended or closed." />
      <Tabs value={tab} onValueChange={(v) => set({ tab: v === 'blocks' ? null : v }, { replace: false })} className="gap-5">
        <TabsList variant="line" aria-label="Enforcement"><TabsTrigger value="blocks">Blocks</TabsTrigger><TabsTrigger value="suspended">Suspended organizations</TabsTrigger></TabsList>
        <TabsContent value="blocks"><BlocksTab /></TabsContent>
        <TabsContent value="suspended"><SuspendedTab /></TabsContent>
      </Tabs>
    </>
  );
}

function BlocksTab() {
  const toast = useToast(); const can = useCan('blocks.manage');
  const q = useQuery({ queryKey: qk.blocklist, queryFn: api.settings.blocklist });
  const [kind, setKind] = useState<BlockKind>('domain'); const [value, setValue] = useState(''); const [note, setNote] = useState(''); const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ kind: BlockKind; value: string } | null>(null);
  const add = useAction(() => api.settings.addBlock(kind, value.trim(), note.trim()), { success: 'Added to the blocklist.', invalidate: [qk.blocklist, ['audit']], toastError: false });
  const remove = useAction((e: { kind: BlockKind; value: string }) => api.settings.removeBlock(e.kind, e.value), { success: 'Removed from the blocklist.', invalidate: [qk.blocklist, ['audit']], toastError: false });
  return (
    <div className="grid gap-5">
      <Section title="Add a block" description={can.allowed ? 'Takes effect at once.' : undefined} id="block-add">
        {can.allowed ? (
          <form className="grid gap-3 p-4 md:grid-cols-[12rem_1fr_1.2fr_auto] md:items-start" noValidate onSubmit={(e) => {
            e.preventDefault(); setFieldErr(null);
            add.mutate(undefined, { onSuccess: () => { setValue(''); setNote(''); }, onError: (x) => { const m = errorMessage(x); if (x instanceof ApiError && (x.code === 'invalid_value' || x.code === 'invalid_kind')) setFieldErr(m); else toast.error(m); } });
          }}>
            <div className="grid gap-1.5"><Label htmlFor="b-kind">Type</Label><Select value={kind} onValueChange={(v) => setKind(v as BlockKind)}><SelectTrigger id="b-kind" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(KIND_LABEL) as BlockKind[]).map((k) => <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>)}</SelectContent></Select></div>
            <div className="grid gap-1.5"><Label htmlFor="b-value">{kind === 'email' ? 'Email address' : 'Domain'}</Label><Input id="b-value" value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === 'email' ? 'name@example.com' : 'example.com'} aria-invalid={!!fieldErr} aria-describedby={fieldErr ? 'b-err' : 'b-help'} />{fieldErr ? <p id="b-err" role="alert" className="text-xs text-bad">{fieldErr}</p> : <p id="b-help" className="text-xs text-muted-foreground">{KIND_HELP[kind]}</p>}</div>
            <div className="grid gap-1.5"><Label htmlFor="b-note">Note</Label><Input id="b-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Why is this here?" /></div>
            <Button type="submit" className="md:mt-[1.375rem]" disabled={!value.trim() || add.isPending}>{add.isPending ? <Spinner /> : <Plus />}Add</Button>
          </form>
        ) : <p className="px-4 py-4 text-sm text-muted-foreground" data-testid="blocks-readonly">{can.reason}</p>}
      </Section>
      <Section title="Blocks" description="Entries added here, on top of the built-in lists." id="block-list">
        {q.isPending ? <TableSkeleton rows={3} cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data.entries.length === 0 ? <EmptyState title="Nothing is blocked" body="Entries you add appear here." /> : (
          <Table><caption className="sr-only">Blocks</caption>
            <TableHeader><TableRow><TableHead>Value</TableHead><TableHead>Type</TableHead><TableHead>Note</TableHead><TableHead>Added</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{q.data.entries.map((b) => (
              <TableRow key={`${b.kind}/${b.value}`} data-block={b.value}><TableCell className="font-mono text-xs">{b.value}</TableCell><TableCell>{KIND_LABEL[b.kind]}</TableCell><TableCell className="max-w-72 truncate text-ink-2">{b.note || '—'}</TableCell>
                <TableCell className="text-ink-2" title={formatDateTime(b.createdAt)}>{formatDate(b.createdAt)}<span className="block text-xs text-ink-4">{b.createdBy}</span></TableCell>
                <TableCell className="text-end"><GatedButton perm="blocks.manage" variant="ghost" size="sm" onClick={() => setRemoving({ kind: b.kind, value: b.value })} aria-label={`Remove ${b.value} from the blocklist`}><Trash2 />Remove</GatedButton></TableCell></TableRow>))}</TableBody>
          </Table>
        )}
        {q.data && q.data.freeMailDefaults.length > 0 && (
          <div className="border-t px-4 py-3">
            <p className="mb-2 text-xs text-muted-foreground">{q.data.freeMailDefaults.length} consumer mail providers are never accepted as an organization domain. Add an “Allowed provider” entry to lift one.</p>
            <TechDetails summary="Built-in consumer mail providers"><p className="break-words font-mono text-[11px]">{q.data.freeMailDefaults.join(', ')}</p></TechDetails>
          </div>
        )}
      </Section>
      {removing && <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(null)} spec={{ title: `Remove ${removing.value}?`, description: removing.kind === 'email' || removing.kind === 'domain' ? 'Signups from this address or domain are accepted again.' : 'The consumer-mail rule for this provider returns to its default.', confirmLabel: 'Remove block', onConfirm: () => remove.mutateAsync(removing) }} />}
    </div>
  );
}

function SuspendedTab() {
  const q = useRestrictions();
  return (
    <V2State q={q} what="Suspensions and restrictions">{(d) => (
      <div className="grid gap-5">
        <Section title="Suspended and closed organizations" description="Suspended organizations cannot sign in; mail keeps arriving. Closed ones lost their domain claim." id="suspended">
          {d.suspendedOrganizations.length === 0 ? <EmptyState title="No suspended organizations" body="Suspensions appear here with who made them and why." /> : (
            <Table><caption className="sr-only">Suspended and closed organizations</caption>
              <TableHeader><TableRow><TableHead>Organization</TableHead><TableHead>Status</TableHead><TableHead>Suspended</TableHead><TableHead>Reason</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
              <TableBody>{d.suspendedOrganizations.map((w) => (
                <TableRow key={w.id} data-row={w.id}>
                  <TableCell className="max-w-64"><Link to={`/organizations/${w.id}`} className="block truncate font-medium hover:underline">{w.name}</Link><span className="block truncate font-mono text-xs text-ink-4">{w.primaryDomain}</span></TableCell>
                  <TableCell><Pill tone="warn">{w.kind === 'suspended' ? 'Suspended' : 'Claim expired'}</Pill></TableCell>
                  <TableCell className="whitespace-nowrap text-ink-2">{w.suspension?.at ? <span title={formatDateTime(w.suspension.at)}>{formatRelative(w.suspension.at)}<span className="block text-xs text-ink-4">by {w.suspension.by}</span></span> : '—'}</TableCell>
                  <TableCell className="max-w-72 whitespace-normal text-ink-2">{w.kind === 'claim_expired' ? 'The domain was not proven in time.' : w.suspension?.reason || <span className="text-ink-4">No reason recorded</span>}</TableCell>
                  <TableCell className="text-end"><Button variant="ghost" size="sm" asChild><Link to={`/organizations/${w.id}`}>Open</Link></Button></TableCell>
                </TableRow>))}</TableBody></Table>)}
        </Section>
        <Section title="Suspended people" description="People an organization's own admins suspended. Staff do not suspend individual people." id="suspended-people">
          {d.suspendedPeople.length === 0 ? <EmptyState title="No suspended people" className="py-8" /> : (
            <Table><caption className="sr-only">Suspended people</caption><TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Suspended</TableHead><TableHead>By</TableHead></TableRow></TableHeader>
              <TableBody>{d.suspendedPeople.map((p) => <TableRow key={p.email}><TableCell className="font-mono text-xs">{p.email}</TableCell><TableCell className="text-ink-2" title={formatDateTime(p.suspendedAt)}>{formatRelative(p.suspendedAt)}</TableCell><TableCell className="text-ink-2">{p.suspendedBy}</TableCell></TableRow>)}</TableBody></Table>)}
        </Section>
        <Section title="Sending limit overrides" description="Organizations on a custom limit. Change them under Sending limits." id="overrides">
          {d.sendingLimitOverrides.length === 0 ? <EmptyState title="No overrides" className="py-8" /> : (
            <Table><caption className="sr-only">Sending limit overrides</caption><TableHeader><TableRow><TableHead>Organization</TableHead><TableHead className="text-end">Per day</TableHead><TableHead className="text-end">Per hour</TableHead><TableHead>Why</TableHead></TableRow></TableHeader>
              <TableBody>{d.sendingLimitOverrides.map((o) => <TableRow key={o.id}><TableCell><Link to={`/organizations/${o.id}`} className="font-medium hover:underline">{o.name}</Link></TableCell><TableCell className="tnum text-end">{formatNumber(o.limits.daily)}</TableCell><TableCell className="tnum text-end">{formatNumber(o.limits.hourly)}</TableCell><TableCell className="max-w-64 whitespace-normal text-xs text-ink-2">{o.limits.override?.reason}</TableCell></TableRow>)}</TableBody></Table>)}
          <p className="border-t px-4 py-2 text-xs"><Link to="/safety/limits" className="text-brand hover:underline">Open sending limits</Link></p>
        </Section>
      </div>)}</V2State>
  );
}
