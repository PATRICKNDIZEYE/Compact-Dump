import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Navigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Download, Plus, Search, Trash2, X, Ban } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { Pager } from '@/components/Pager';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { CodeReveal } from '@/components/CodeReveal';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { errorMessage, qk, useAction, useAudit } from '@/lib/api/hooks';
import type { AuditQuery, BlockKind, CreatedInviteCode, InviteCode, SignupMode } from '@/lib/api/types';
import { formatDate, formatDateTime, formatRelative, humanize } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const TABS = [['signup', 'Signup mode'], ['invites', 'Invite codes'], ['blocklist', 'Blocklist'], ['operators', 'Operators'], ['audit', 'Audit log']] as const;

export default function Settings() {
  const { tab } = useParams(); const nav = useNavigate();
  if (!TABS.some(([k]) => k === tab)) return <Navigate to="/settings/signup" replace />;
  return (
    <>
      <PageHeader title="Settings" description="Platform-wide controls. Every change here is recorded in the audit log." />
      <Tabs value={tab} onValueChange={(v) => nav(`/settings/${v}`)} className="gap-5">
        <TabsList variant="line" aria-label="Settings sections">{TABS.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}</TabsList>
        <TabsContent value={tab!}>
          {tab === 'signup' && <SignupModeTab />}{tab === 'invites' && <InvitesTab />}{tab === 'blocklist' && <BlocklistTab />}{tab === 'operators' && <OperatorsTab />}{tab === 'audit' && <AuditTab />}
        </TabsContent>
      </Tabs>
    </>
  );
}

// ---- Signup mode
const MODES: { value: SignupMode; label: string; body: string }[] = [
  { value: 'open', label: 'Open', body: 'Anyone can create a workspace after verifying their email.' },
  { value: 'approval', label: 'Approval required', body: 'New signups wait in the review queue until an operator approves them.' },
  { value: 'invite_only', label: 'Invite only', body: 'Signing up needs a valid one-time invite code.' },
  { value: 'closed', label: 'Closed', body: 'No new signups. Existing workspaces are not affected.' },
];
function SignupModeTab() {
  const q = useQuery({ queryKey: qk.signupMode, queryFn: api.settings.signup });
  const [pick, setPick] = useState<SignupMode | null>(null); const [open, setOpen] = useState(false);
  const save = useAction((m: SignupMode) => api.settings.setSignupMode(m), { success: (_r, m) => `Signup mode is now ${MODES.find((x) => x.value === m)!.label.toLowerCase()}.`, invalidate: [qk.signupMode, ['audit']], toastError: false });
  if (q.isPending) return <TableSkeleton rows={4} cols={2} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  const cur = q.data.mode; const sel = pick ?? cur; const changed = sel !== cur;
  const spec: ConfirmSpec = { title: `Switch signups to “${MODES.find((m) => m.value === sel)!.label}”?`, description: MODES.find((m) => m.value === sel)!.body + ' This takes effect immediately for everyone.', confirmLabel: 'Change signup mode', destructive: sel === 'closed', onConfirm: async () => { await save.mutateAsync(sel); setPick(null); } };
  return (
    <Section title="Who can sign up" description={`Currently ${MODES.find((m) => m.value === cur)!.label.toLowerCase()}. Last changed ${formatDate(q.data.updated_at)} by ${q.data.updated_by}.`} id="mode">
      <div className="p-4">
        <RadioGroup value={sel} onValueChange={(v) => setPick(v as SignupMode)} aria-label="Signup mode" className="gap-3">
          {MODES.map((m) => (
            <label key={m.value} htmlFor={`mode-${m.value}`} className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[[data-state=checked]]:border-brand has-[[data-state=checked]]:bg-brand-tint">
              <RadioGroupItem id={`mode-${m.value}`} value={m.value} className="mt-0.5" />
              <span><span className="block text-sm font-medium">{m.label}{m.value === cur && <span className="ms-2 text-xs font-normal text-muted-foreground">Current</span>}</span><span className="block text-sm text-muted-foreground">{m.body}</span></span>
            </label>
          ))}
        </RadioGroup>
        <div className="mt-4 flex gap-2"><Button disabled={!changed} onClick={() => setOpen(true)}>Review change</Button>{changed && <Button variant="ghost" onClick={() => setPick(null)}>Discard</Button>}</div>
      </div>
      <ConfirmDialog open={open} onOpenChange={setOpen} spec={spec} />
    </Section>
  );
}

// ---- Invite codes
const INVITE_TONE: Record<InviteCode['status'], Tone> = { active: 'ok', used: 'neutral', expired: 'neutral', revoked: 'bad' };
function InvitesTab() {
  const q = useQuery({ queryKey: qk.invites, queryFn: api.settings.invites });
  const [creating, setCreating] = useState(false); const [reveal, setReveal] = useState<CreatedInviteCode | null>(null); const [revoking, setRevoking] = useState<InviteCode | null>(null);
  const revoke = useAction((id: string) => api.settings.revokeInvite(id), { success: 'Invite code revoked.', invalidate: [qk.invites, ['audit']], toastError: false });
  return (
    <Section title="Invite codes" description="One-time codes that let a specific person sign up. Stored hashed; shown once when created." id="invites"
      actions={<Button size="sm" onClick={() => setCreating(true)}><Plus />Create code</Button>}>
      {q.isPending ? <TableSkeleton rows={4} cols={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data.items.length === 0 ? <EmptyState title="No invite codes" body="Create one to let a specific person sign up." /> : (
        <Table><caption className="sr-only">Invite codes</caption>
          <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Note</TableHead><TableHead>Status</TableHead><TableHead>Created</TableHead><TableHead>Expires</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
          <TableBody>{q.data.items.map((i) => (
            <TableRow key={i.id}><TableCell className="font-mono text-xs">{i.hint}</TableCell><TableCell className="max-w-64 truncate">{i.note ?? '—'}{i.used_by && <span className="block text-xs text-ink-4">Used by {i.used_by}</span>}</TableCell>
              <TableCell><Pill tone={INVITE_TONE[i.status]}>{humanize(i.status)}</Pill></TableCell><TableCell className="text-ink-2">{formatDate(i.created_at)}<span className="block text-xs text-ink-4">{i.created_by}</span></TableCell>
              <TableCell className="text-ink-2">{i.expires_at ? formatDate(i.expires_at) : 'Never'}</TableCell>
              <TableCell className="text-end">{i.status === 'active' && <Button variant="ghost" size="sm" onClick={() => setRevoking(i)} aria-label={`Revoke invite code ${i.hint}`}><Ban />Revoke</Button>}</TableCell></TableRow>))}</TableBody>
        </Table>
      )}
      <CreateInvite open={creating} onOpenChange={setCreating} onCreated={setReveal} />
      <CodeReveal code={reveal} onClose={() => setReveal(null)} />
      {revoking && <ConfirmDialog open onOpenChange={(o) => !o && setRevoking(null)} spec={{ title: `Revoke ${revoking.hint}?`, description: 'The code stops working immediately. This cannot be undone.', confirmLabel: 'Revoke code', destructive: true, onConfirm: () => revoke.mutateAsync(revoking.id) }} />}
    </Section>
  );
}
function CreateInvite({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (c: CreatedInviteCode) => void }) {
  const [note, setNote] = useState(''); const [days, setDays] = useState('14'); const [err, setErr] = useState<string | null>(null);
  const create = useAction(() => api.settings.createInvite(note.trim(), days === 'never' ? null : Number(days)), { success: 'Invite code created.', invalidate: [qk.invites, ['audit']], toastError: false });
  useEffect(() => { if (open) { setNote(''); setDays('14'); setErr(null); } }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); setErr(null); create.mutate(undefined, { onSuccess: (c) => { onOpenChange(false); onCreated(c); }, onError: (x) => setErr(errorMessage(x)) }); }} className="contents">
          <DialogHeader><DialogTitle>Create invite code</DialogTitle><DialogDescription>Who is it for? The note helps the next operator understand why it exists.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="inv-note">Note</Label><Input id="inv-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Partner batch, Kigali Tech Week" /></div>
          <div className="grid gap-1.5"><Label htmlFor="inv-days">Expires</Label>
            <Select value={days} onValueChange={setDays}><SelectTrigger id="inv-days" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="7">In 7 days</SelectItem><SelectItem value="14">In 14 days</SelectItem><SelectItem value="30">In 30 days</SelectItem><SelectItem value="never">Never</SelectItem></SelectContent></Select></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={create.isPending}>{create.isPending && <Spinner />}Create code</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- Blocklist
function BlocklistTab() {
  const toast = useToast();
  const q = useQuery({ queryKey: qk.blocklist, queryFn: api.settings.blocklist });
  const [kind, setKind] = useState<BlockKind>('domain'); const [value, setValue] = useState(''); const [reason, setReason] = useState(''); const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ id: string; value: string } | null>(null);
  const add = useAction(() => api.settings.addBlock(kind, value.trim(), reason.trim()), { success: 'Added to the blocklist.', invalidate: [qk.blocklist, ['audit']], toastError: false });
  const remove = useAction((id: string) => api.settings.removeBlock(id), { success: 'Removed from the blocklist.', invalidate: [qk.blocklist, ['audit']], toastError: false });
  return (
    <div className="grid gap-5">
      <Section title="Block an email address or domain" description="Matching signups are rejected. Existing workspaces are not touched." id="block-add">
        <form className="grid gap-3 p-4 md:grid-cols-[9rem_1fr_1.2fr_auto] md:items-start" noValidate onSubmit={(e) => {
          e.preventDefault(); setFieldErr(null);
          add.mutate(undefined, { onSuccess: () => { setValue(''); setReason(''); }, onError: (x) => { const f = x instanceof ApiError ? x.fields?.value : undefined; setFieldErr(f ? errorMessage(x) : null); if (!f) toast.error(errorMessage(x)); } });
        }}>
          <div className="grid gap-1.5"><Label htmlFor="b-kind">Type</Label><Select value={kind} onValueChange={(v) => setKind(v as BlockKind)}><SelectTrigger id="b-kind" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="domain">Domain</SelectItem><SelectItem value="email">Email address</SelectItem></SelectContent></Select></div>
          <div className="grid gap-1.5"><Label htmlFor="b-value">{kind === 'domain' ? 'Domain' : 'Email address'}</Label><Input id="b-value" value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === 'domain' ? 'example.com' : 'name@example.com'} aria-invalid={!!fieldErr} aria-describedby={fieldErr ? 'b-err' : undefined} />{fieldErr && <p id="b-err" role="alert" className="text-xs text-bad">{fieldErr}</p>}</div>
          <div className="grid gap-1.5"><Label htmlFor="b-reason">Reason</Label><Input id="b-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this blocked?" /></div>
          <Button type="submit" className="md:mt-[1.375rem]" disabled={!value.trim() || add.isPending}>{add.isPending ? <Spinner /> : <Plus />}Block</Button>
        </form>
      </Section>
      <Section title="Blocklist" id="block-list">
        {q.isPending ? <TableSkeleton rows={3} cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data.items.length === 0 ? <EmptyState title="Nothing is blocked" body="Blocked domains and addresses appear here." /> : (
          <Table><caption className="sr-only">Blocklist</caption>
            <TableHeader><TableRow><TableHead>Value</TableHead><TableHead>Type</TableHead><TableHead>Reason</TableHead><TableHead>Added</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{q.data.items.map((b) => (
              <TableRow key={b.id}><TableCell className="font-mono text-xs">{b.value}</TableCell><TableCell>{humanize(b.kind)}</TableCell><TableCell className="max-w-72 truncate text-ink-2">{b.reason || '—'}</TableCell>
                <TableCell className="text-ink-2">{formatDate(b.created_at)}<span className="block text-xs text-ink-4">{b.created_by}</span></TableCell>
                <TableCell className="text-end"><Button variant="ghost" size="sm" onClick={() => setRemoving({ id: b.id, value: b.value })} aria-label={`Remove ${b.value} from the blocklist`}><Trash2 />Remove</Button></TableCell></TableRow>))}</TableBody>
          </Table>
        )}
      </Section>
      {removing && <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(null)} spec={{ title: `Unblock ${removing.value}?`, description: 'New signups from this address or domain will be accepted again.', confirmLabel: 'Remove from blocklist', onConfirm: () => remove.mutateAsync(removing.id) }} />}
    </div>
  );
}

// ---- Operators
function OperatorsTab() {
  const q = useQuery({ queryKey: qk.operators, queryFn: api.settings.operators });
  return (
    <Section title="Operators" description="Read-only. Operators are managed in the gateway configuration, not here." id="operators">
      {q.isPending ? <TableSkeleton rows={3} cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : (
        <Table><caption className="sr-only">Operators</caption>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Role</TableHead><TableHead>2-step</TableHead><TableHead>Last sign-in</TableHead></TableRow></TableHeader>
          <TableBody>{q.data.items.map((o) => (
            <TableRow key={o.id}><TableCell><span className="block font-medium">{o.name}</span><span className="block text-xs text-ink-4">{o.email}</span></TableCell><TableCell>{humanize(o.role)}</TableCell>
              <TableCell><Pill tone={o.totp_enrolled ? 'ok' : 'bad'}>{o.totp_enrolled ? 'Enrolled' : 'Not enrolled'}</Pill></TableCell><TableCell className="text-ink-2" title={formatDateTime(o.last_login_at)}>{formatRelative(o.last_login_at)}</TableCell></TableRow>))}</TableBody>
        </Table>
      )}
    </Section>
  );
}

// ---- Audit log
const ACTIONS = ['auth.login', 'signup.approve', 'signup.block', 'signup.resend', 'signup.export', 'workspace.suspend', 'workspace.restore', 'workspace.note', 'workspace.delete', 'workspace.undelete', 'workspace.transfer', 'workspace.reset_owner', 'workspace.extend_claim', 'invite.create', 'invite.revoke', 'blocklist.add', 'blocklist.remove', 'settings.signup_mode', 'audit.export'];
function AuditTab() {
  const { get, set, params } = useUrlState(['q', 'actor', 'action', 'from', 'to']); const toast = useToast();
  const ops = useQuery({ queryKey: qk.operators, queryFn: api.settings.operators });
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const page = Math.max(1, Number(get('page')) || 1);
  const query = useMemo<AuditQuery>(() => ({ q: get('q'), actor: get('actor') || undefined, action: get('action') || undefined, from: get('from') || undefined, to: get('to') || undefined, page, page_size: 25 }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useAudit(query); const active = ['q', 'actor', 'action', 'from', 'to'].some((k) => get(k));
  const [exporting, setExporting] = useState(false);
  const clear = () => { setSearch(''); set({ q: null, actor: null, action: null, from: null, to: null }); };
  return (
    <Section title="Platform audit log" description="Every operator sign-in and action, newest first." id="audit"
      actions={<Button variant="outline" size="sm" disabled={exporting || !q.data?.total} onClick={async () => { setExporting(true); try { await api.audit.exportCsv(query); toast.success('Audit log exported to CSV.'); } catch (e) { toast.error(`Export failed. ${errorMessage(e)}`); } finally { setExporting(false); } }}>{exporting ? <Spinner /> : <Download />}Export CSV</Button>}>
      <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter audit log">
        <div className="relative w-60"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search target or detail" aria-label="Search audit log" className="h-8 ps-8" /></div>
        <Select value={get('actor') || 'any'} onValueChange={(v) => set({ actor: v === 'any' ? null : v })}><SelectTrigger size="sm" className="w-44" aria-label="Actor"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="any">Any operator</SelectItem>{ops.data?.items.map((o) => <SelectItem key={o.id} value={o.name}>{o.name}</SelectItem>)}</SelectContent></Select>
        <Select value={get('action') || 'any'} onValueChange={(v) => set({ action: v === 'any' ? null : v })}><SelectTrigger size="sm" className="w-52" aria-label="Action"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="any">Any action</SelectItem>{ACTIONS.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}</SelectContent></Select>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">From<Input type="date" value={get('from')} max={get('to') || undefined} onChange={(e) => set({ from: e.target.value })} className="h-8 w-36" /></label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">To<Input type="date" value={get('to')} min={get('from') || undefined} onChange={(e) => set({ to: e.target.value })} className="h-8 w-36" /></label>
        {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
      </div>
      {q.isPending ? <TableSkeleton cols={5} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data && (q.data.items.length === 0 ? <EmptyState title="No matching entries" body={active ? 'Widen the date range or clear the filters.' : undefined} /> : (
        <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
          <Table><caption className="sr-only">Audit log, {q.data.total} entries</caption>
            <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Operator</TableHead><TableHead>Action</TableHead><TableHead>Target</TableHead><TableHead>IP</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.items.map((a) => (
              <TableRow key={a.id} data-audit={a.action}><TableCell className="whitespace-nowrap text-ink-2"><time dateTime={a.at}>{formatDateTime(a.at)}</time></TableCell><TableCell>{a.actor}</TableCell><TableCell className="font-mono text-xs">{a.action}</TableCell>
                <TableCell className="max-w-80 whitespace-normal">{a.target_label ?? '—'}{a.detail && <span className="block text-xs text-ink-4">{a.detail}</span>}</TableCell><TableCell className="font-mono text-xs text-ink-2">{a.ip}</TableCell></TableRow>))}</TableBody>
          </Table>
          <Pager page={q.data.page} pageSize={q.data.page_size} total={q.data.total} onPage={(p) => set({ page: String(p) })} noun="entries" />
        </div>
      ))}
    </Section>
  );
}
