import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Navigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Download, Plus, Search, Trash2, X, Ban, ChevronDown } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { CodeReveal, type RevealedCode } from '@/components/CodeReveal';
import { DefList } from '@/components/PageHeader';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { errorMessage, qk, useAction, useAudit, useSettings } from '@/lib/api/hooks';
import type { AuditQuery, BlockKind, Invite, SignupMode } from '@/lib/api/types';
import { formatDate, formatDateTime, formatDuration, humanize } from '@/lib/format';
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
  { value: 'open', label: 'Open', body: 'Anyone can start a workspace after verifying their email.' },
  { value: 'invite', label: 'Invite only', body: 'Starting a signup needs a valid one-time invite code. People without one can join the waitlist, and you approve them under Signups.' },
  { value: 'closed', label: 'Closed', body: 'No new signups. Existing workspaces are not affected.' },
];
type Pick = SignupMode | 'environment';
const modeName = (m: SignupMode) => MODES.find((x) => x.value === m)!.label.toLowerCase();
function SignupModeTab() {
  const q = useSettings();
  const [pick, setPick] = useState<Pick | null>(null); const [open, setOpen] = useState(false);
  const save = useAction((m: SignupMode | null) => api.settings.setSignupMode(m), { success: (r) => `Signups are now ${modeName(r.signupMode.effective)}.`, invalidate: [qk.settings, qk.invites, ['audit']], toastError: false });
  if (q.isPending) return <TableSkeleton rows={4} cols={2} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  const sm = q.data.signupMode; const env = sm.environment as SignupMode;
  const cur: Pick = sm.override ?? 'environment'; const sel = pick ?? cur; const changed = sel !== cur;
  const label = sel === 'environment' ? `Use the environment setting (${modeName(env)})` : MODES.find((m) => m.value === sel)!.label;
  const spec: ConfirmSpec = { title: `Switch signups to “${label}”?`, description: (sel === 'environment' ? 'The override is removed and the gateway follows its environment configuration again.' : MODES.find((m) => m.value === sel)!.body) + ' This takes effect immediately for everyone.', confirmLabel: 'Change signup mode', destructive: sel === 'closed', onConfirm: async () => { await save.mutateAsync(sel === 'environment' ? null : sel); setPick(null); } };
  return (
    <Section title="Who can sign up" description={`Currently ${modeName(sm.effective as SignupMode)}${sm.override ? ' (set here)' : ' (from the environment)'}.`} id="mode">
      <div className="p-4">
        <RadioGroup value={sel} onValueChange={(v) => setPick(v as Pick)} aria-label="Signup mode" className="gap-3">
          {MODES.map((m) => (
            <label key={m.value} htmlFor={`mode-${m.value}`} className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[[data-state=checked]]:border-brand has-[[data-state=checked]]:bg-brand-tint">
              <RadioGroupItem id={`mode-${m.value}`} value={m.value} className="mt-0.5" />
              <span><span className="block text-sm font-medium">{m.label}{m.value === sm.effective && <span className="ms-2 text-xs font-normal text-muted-foreground">Current</span>}</span><span className="block text-sm text-muted-foreground">{m.body}</span></span>
            </label>
          ))}
          <label htmlFor="mode-environment" className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-[[data-state=checked]]:border-brand has-[[data-state=checked]]:bg-brand-tint">
            <RadioGroupItem id="mode-environment" value="environment" className="mt-0.5" />
            <span><span className="block text-sm font-medium">Follow the environment ({modeName(env)})</span><span className="block text-sm text-muted-foreground">Remove the override. The gateway&apos;s own configuration (FLLARE_SIGNUP_MODE) decides.</span></span>
          </label>
        </RadioGroup>
        <div className="mt-4 flex gap-2"><Button disabled={!changed} onClick={() => setOpen(true)}>Review change</Button>{changed && <Button variant="ghost" onClick={() => setPick(null)}>Discard</Button>}</div>
      </div>
      <ConfirmDialog open={open} onOpenChange={setOpen} spec={spec} />
    </Section>
  );
}

// ---- Invite codes
const INVITE_TONE: Record<Invite['status'], Tone> = { active: 'ok', used: 'neutral', expired: 'neutral', revoked: 'bad' };
function InvitesTab() {
  const q = useQuery({ queryKey: qk.invites, queryFn: api.settings.invites });
  const [creating, setCreating] = useState(false); const [reveal, setReveal] = useState<RevealedCode | null>(null); const [revoking, setRevoking] = useState<Invite | null>(null);
  const revoke = useAction((id: string) => api.settings.revokeInvite(id), { success: 'Invite code revoked.', invalidate: [qk.invites, ['audit']], toastError: false });
  return (
    <Section title="Invite codes" description="One-time codes for signing up in invite-only mode. Stored hashed; shown once when created." id="invites"
      actions={<Button size="sm" onClick={() => setCreating(true)}><Plus />Create code</Button>}>
      {q.isPending ? <TableSkeleton rows={4} cols={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data.invites.length === 0 ? <EmptyState title="No invite codes" body="Create one to let a specific person sign up." /> : (
        <Table><caption className="sr-only">Invite codes</caption>
          <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Note</TableHead><TableHead>Status</TableHead><TableHead>Created</TableHead><TableHead>Expires</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
          <TableBody>{q.data.invites.map((i) => (
            <TableRow key={i.id}><TableCell className="font-mono text-xs">…{i.hint}</TableCell><TableCell className="max-w-64 truncate">{i.note || '—'}{i.usedBy && <span className="block text-xs text-ink-4">Used by {i.usedBy}</span>}{i.sentTo && <span className="block text-xs text-ink-4">Sent to {i.sentTo}</span>}</TableCell>
              <TableCell><Pill tone={INVITE_TONE[i.status]}>{humanize(i.status)}</Pill></TableCell><TableCell className="text-ink-2">{formatDate(i.createdAt)}<span className="block text-xs text-ink-4">{i.createdBy}</span></TableCell>
              <TableCell className="text-ink-2">{formatDate(i.expiresAt)}</TableCell>
              <TableCell className="text-end">{i.status === 'active' && <Button variant="ghost" size="sm" onClick={() => setRevoking(i)} aria-label={`Revoke invite code ending ${i.hint}`}><Ban />Revoke</Button>}</TableCell></TableRow>))}</TableBody>
        </Table>
      )}
      <CreateInvite open={creating} onOpenChange={setCreating} onCreated={setReveal} />
      <CodeReveal reveal={reveal} onClose={() => setReveal(null)} />
      {revoking && <ConfirmDialog open onOpenChange={(o) => !o && setRevoking(null)} spec={{ title: `Revoke the code ending ${revoking.hint}?`, description: 'The code stops working immediately. This cannot be undone.', confirmLabel: 'Revoke code', destructive: true, onConfirm: () => revoke.mutateAsync(revoking.id) }} />}
    </Section>
  );
}
function CreateInvite({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (c: RevealedCode) => void }) {
  const [note, setNote] = useState(''); const [days, setDays] = useState('30'); const [email, setEmail] = useState(''); const [err, setErr] = useState<string | null>(null);
  const create = useAction(() => api.settings.createInvite({ note: note.trim() || undefined, days: Number(days), email: email.trim() || undefined }), { success: 'Invite code created.', invalidate: [qk.invites, ['audit']], toastError: false });
  useEffect(() => { if (open) { setNote(''); setDays('30'); setEmail(''); setErr(null); } }, [open]);
  const n = Number(days); const daysOk = Number.isInteger(n) && n >= 1 && n <= 365;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); setErr(null); create.mutate(undefined, { onSuccess: (c) => { onOpenChange(false); onCreated(c); }, onError: (x) => setErr(errorMessage(x)) }); }} className="contents">
          <DialogHeader><DialogTitle>Create invite code</DialogTitle><DialogDescription>Who is it for? The note helps the next operator understand why it exists.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="inv-note">Note</Label><Input id="inv-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Partner batch, Founders Summit" /></div>
          <div className="grid gap-1.5"><Label htmlFor="inv-days">Valid for (days, 1 to 365)</Label><Input id="inv-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className="w-28" /></div>
          <div className="grid gap-1.5"><Label htmlFor="inv-email">Email the code to (optional)</Label><Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.example" /></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={create.isPending || !daysOk}>{create.isPending && <Spinner />}Create code</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- Blocklist
const KIND_LABEL: Record<BlockKind, string> = { email: 'Email address', domain: 'Domain', free_mail: 'Consumer mail provider', free_mail_allow: 'Allowed provider' };
const KIND_HELP: Record<BlockKind, string> = {
  email: 'No signups from this address.', domain: 'No signups from this domain, as contact address or workspace domain.',
  free_mail: 'Treat this provider as consumer mail: never accepted as a workspace domain.', free_mail_allow: 'Stop treating a built-in consumer provider as consumer mail.',
};
function BlocklistTab() {
  const toast = useToast();
  const q = useQuery({ queryKey: qk.blocklist, queryFn: api.settings.blocklist });
  const [kind, setKind] = useState<BlockKind>('domain'); const [value, setValue] = useState(''); const [note, setNote] = useState(''); const [fieldErr, setFieldErr] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ kind: BlockKind; value: string } | null>(null);
  const add = useAction(() => api.settings.addBlock(kind, value.trim(), note.trim()), { success: 'Added to the blocklist.', invalidate: [qk.blocklist, ['audit']], toastError: false });
  const remove = useAction((e: { kind: BlockKind; value: string }) => api.settings.removeBlock(e.kind, e.value), { success: 'Removed from the blocklist.', invalidate: [qk.blocklist, ['audit']], toastError: false });
  return (
    <div className="grid gap-5">
      <Section title="Add an entry" description="Takes effect at once." id="block-add">
        <form className="grid gap-3 p-4 md:grid-cols-[12rem_1fr_1.2fr_auto] md:items-start" noValidate onSubmit={(e) => {
          e.preventDefault(); setFieldErr(null);
          add.mutate(undefined, { onSuccess: () => { setValue(''); setNote(''); }, onError: (x) => { const m = errorMessage(x); if (x instanceof ApiError && (x.code === 'invalid_value' || x.code === 'invalid_kind')) setFieldErr(m); else toast.error(m); } });
        }}>
          <div className="grid gap-1.5"><Label htmlFor="b-kind">Type</Label><Select value={kind} onValueChange={(v) => setKind(v as BlockKind)}><SelectTrigger id="b-kind" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(KIND_LABEL) as BlockKind[]).map((k) => <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid gap-1.5"><Label htmlFor="b-value">{kind === 'email' ? 'Email address' : 'Domain'}</Label><Input id="b-value" value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind === 'email' ? 'name@example.com' : 'example.com'} aria-invalid={!!fieldErr} aria-describedby={fieldErr ? 'b-err' : 'b-help'} />{fieldErr ? <p id="b-err" role="alert" className="text-xs text-bad">{fieldErr}</p> : <p id="b-help" className="text-xs text-muted-foreground">{KIND_HELP[kind]}</p>}</div>
          <div className="grid gap-1.5"><Label htmlFor="b-note">Note</Label><Input id="b-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Why is this here?" /></div>
          <Button type="submit" className="md:mt-[1.375rem]" disabled={!value.trim() || add.isPending}>{add.isPending ? <Spinner /> : <Plus />}Add</Button>
        </form>
      </Section>
      <Section title="Blocklist" id="block-list">
        {q.isPending ? <TableSkeleton rows={3} cols={4} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data.entries.length === 0 ? <EmptyState title="Nothing is blocked" body="Entries you add appear here, on top of the built-in lists." /> : (
          <Table><caption className="sr-only">Blocklist</caption>
            <TableHeader><TableRow><TableHead>Value</TableHead><TableHead>Type</TableHead><TableHead>Note</TableHead><TableHead>Added</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{q.data.entries.map((b) => (
              <TableRow key={`${b.kind}/${b.value}`}><TableCell className="font-mono text-xs">{b.value}</TableCell><TableCell>{KIND_LABEL[b.kind]}</TableCell><TableCell className="max-w-72 truncate text-ink-2">{b.note || '—'}</TableCell>
                <TableCell className="text-ink-2">{formatDate(b.createdAt)}<span className="block text-xs text-ink-4">{b.createdBy}</span></TableCell>
                <TableCell className="text-end"><Button variant="ghost" size="sm" onClick={() => setRemoving({ kind: b.kind, value: b.value })} aria-label={`Remove ${b.value} from the blocklist`}><Trash2 />Remove</Button></TableCell></TableRow>))}</TableBody>
          </Table>
        )}
        {q.data && q.data.freeMailDefaults.length > 0 && (
          <details className="border-t px-4 py-3 text-sm"><summary className="flex cursor-pointer items-center gap-1 text-ink-2"><ChevronDown className="size-3.5" aria-hidden />Built-in consumer mail providers ({q.data.freeMailDefaults.length})</summary>
            <p className="mt-2 text-xs text-muted-foreground">These are never accepted as a workspace domain. Use “Allowed provider” above to lift one.</p>
            <p className="mt-2 break-words font-mono text-xs">{q.data.freeMailDefaults.join(', ')}</p></details>
        )}
      </Section>
      {removing && <ConfirmDialog open onOpenChange={(o) => !o && setRemoving(null)} spec={{ title: `Remove ${removing.value}?`, description: removing.kind === 'email' || removing.kind === 'domain' ? 'Signups from this address or domain are accepted again.' : 'The consumer-mail rule for this provider returns to its default.', confirmLabel: 'Remove entry', onConfirm: () => remove.mutateAsync(removing) }} />}
    </div>
  );
}

// ---- Operators and platform
function OperatorsTab() {
  const q = useSettings();
  return (
    <div className="grid gap-5">
      <Section title="Operators" description={q.data ? `Read-only. Set in ${q.data.operatorsSource} on the gateway; changing it needs a deploy.` : 'Read-only.'} id="operators">
        {q.isPending ? <TableSkeleton rows={3} cols={2} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : (
          <Table><caption className="sr-only">Operators</caption>
            <TableHeader><TableRow><TableHead>Mailbox</TableHead><TableHead>Two-step sign-in</TableHead></TableRow></TableHeader>
            <TableBody>{q.data.operators.map((o) => (
              <TableRow key={o.email}><TableCell className="font-medium">{o.email}</TableCell><TableCell><Pill tone={o.twoFactor ? 'ok' : 'bad'}>{o.twoFactor ? 'On' : 'Off: cannot sign in'}</Pill></TableCell></TableRow>))}</TableBody>
          </Table>
        )}
      </Section>
      {q.data && (
        <Section title="Platform" description="How the gateway is configured. Read-only." id="platform"><div className="p-4"><DefList items={[
          { label: 'Mode', value: q.data.production ? 'Production' : 'Development' },
          { label: 'Operator API', value: <span className="font-mono text-xs">{q.data.operatorApi.bind}</span> },
          { label: 'Allowed origin', value: <span className="font-mono text-xs">{q.data.operatorApi.origin ?? 'None set'}</span> },
          { label: 'Idle timeout', value: formatDuration(q.data.operatorApi.idleTimeout * 1000) }, { label: 'Longest session', value: formatDuration(q.data.operatorApi.maxSession * 1000) },
          { label: 'Public URL', value: <span className="font-mono text-xs">{q.data.publicUrl ?? '—'}</span> }, { label: 'System email from', value: <span className="font-mono text-xs">{q.data.systemFrom ?? '—'}</span> },
          { label: 'Domain claim period', value: `${q.data.claimDays} days` }, { label: 'Daily sends, unverified domain', value: String(q.data.unverifiedDailySends) },
        ]} /></div></Section>
      )}
    </div>
  );
}

// ---- Audit log
const ACTION_GROUPS: [string, string][] = [['auth', 'Sign-ins and sign-outs'], ['signup', 'Signups'], ['workspace', 'Workspaces'], ['invite', 'Invite codes'], ['blocklist', 'Blocklist'], ['settings', 'Settings'], ['system', 'System'], ['audit', 'Audit exports'], ['request', 'Every request']];
function AuditTab() {
  const { get, set, params } = useUrlState(['q', 'operator', 'action', 'from', 'to', 'requests']); const toast = useToast();
  const settings = useSettings();
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const query = useMemo<AuditQuery>(() => ({ q: get('q') || undefined, operator: get('operator') || undefined, action: get('action') || undefined, from: get('from') || undefined, to: get('to') || undefined, includeRequests: get('requests') === '1' }), [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useAudit(query); const active = ['q', 'operator', 'action', 'from', 'to', 'requests'].some((k) => get(k));
  const [exporting, setExporting] = useState(false);
  const clear = () => { setSearch(''); set({ q: null, operator: null, action: null, from: null, to: null, requests: null }); };
  const events = q.data?.pages.flatMap((p) => p.events) ?? [];
  return (
    <Section title="Platform audit log" description="Every operator sign-in and action, newest first. Individual requests are hidden unless you ask for them."  id="audit"
      actions={<Button variant="outline" size="sm" disabled={exporting || events.length === 0} onClick={async () => { setExporting(true); try { await api.audit.exportCsv(query); toast.success('Audit log exported to CSV.'); } catch (e) { toast.error(`Export failed. ${errorMessage(e)}`); } finally { setExporting(false); } }}>{exporting ? <Spinner /> : <Download />}Export CSV</Button>}>
      <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter audit log">
        <div className="relative w-60"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search target or detail" aria-label="Search audit log" className="h-8 ps-8" /></div>
        <Select value={get('operator') || 'any'} onValueChange={(v) => set({ operator: v === 'any' ? null : v })}><SelectTrigger size="sm" className="w-52" aria-label="Operator"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="any">Any operator</SelectItem>{settings.data?.operators.map((o) => <SelectItem key={o.email} value={o.email}>{o.email}</SelectItem>)}<SelectItem value="system">system</SelectItem></SelectContent></Select>
        <Select value={get('action') || 'any'} onValueChange={(v) => set({ action: v === 'any' ? null : v })}><SelectTrigger size="sm" className="w-52" aria-label="Action"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="any">Any action</SelectItem>{ACTION_GROUPS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">From<Input type="date" value={get('from')} max={get('to') || undefined} onChange={(e) => set({ from: e.target.value })} className="h-8 w-36" /></label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">To<Input type="date" value={get('to')} min={get('from') || undefined} onChange={(e) => set({ to: e.target.value })} className="h-8 w-36" /></label>
        <label className="flex items-center gap-2 text-xs text-muted-foreground"><Checkbox checked={get('requests') === '1'} onCheckedChange={(c) => set({ requests: c === true ? '1' : null })} />Include requests</label>
        {active && <Button variant="ghost" size="sm" onClick={clear}><X />Clear</Button>}
      </div>
      {q.isPending ? <TableSkeleton cols={5} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : (events.length === 0 ? <EmptyState title="No matching entries" body={active ? 'Widen the date range or clear the filters.' : undefined} /> : (
        <div className={q.isFetching && !q.isFetchingNextPage ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
          <Table><caption className="sr-only">Audit log, {events.length} entries loaded</caption>
            <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Operator</TableHead><TableHead>Action</TableHead><TableHead>Target</TableHead><TableHead>Result</TableHead><TableHead>IP</TableHead></TableRow></TableHeader>
            <TableBody>{events.map((a) => (
              <TableRow key={a.id} data-audit={a.action}><TableCell className="whitespace-nowrap text-ink-2"><time dateTime={a.at}>{formatDateTime(a.at)}</time></TableCell><TableCell className="max-w-48 truncate">{a.operator}</TableCell><TableCell className="font-mono text-xs">{a.action}</TableCell>
                <TableCell className="max-w-80 whitespace-normal break-words">{a.target || '—'}{a.detail && <span className="block text-xs text-ink-4">{a.detail}</span>}</TableCell>
                <TableCell><Pill tone={a.result === 'ok' || /^2\d\d$/.test(a.result) ? 'ok' : 'bad'} dot={false}>{a.result}</Pill></TableCell><TableCell className="font-mono text-xs text-ink-2">{a.ip}</TableCell></TableRow>))}</TableBody>
          </Table>
          <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
            <p className="tnum" aria-live="polite">{events.length} entries loaded</p>
            {q.hasNextPage ? <Button variant="outline" size="sm" onClick={() => void q.fetchNextPage()} disabled={q.isFetchingNextPage}>{q.isFetchingNextPage && <Spinner />}Load older</Button> : <span>That is everything</span>}
          </div>
        </div>
      ))}
    </Section>
  );
}
