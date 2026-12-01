import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Check, ChevronRight, Minus, MoreHorizontal, PauseCircle, PlayCircle, Trash2, Undo2, X, KeyRound, UserCog, CalendarPlus } from 'lucide-react';
import { Section, DefList } from '@/components/PageHeader';
import { Timeline } from '@/components/Timeline';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { CopyButton } from '@/components/CodeReveal';
import { ErrorState, Spinner, CardSkeleton } from '@/components/Feedback';
import { Pill, WorkspaceStatusPill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { api } from '@/lib/api/endpoints';
import { qk, useAction, useWorkspace } from '@/lib/api/hooks';
import type { DnsCheck, Domain, WorkspaceDetail as WS } from '@/lib/api/types';
import { formatBytes, formatDate, formatDateTime, formatNumber, formatPercent, formatRelative, humanize } from '@/lib/format';

type Dialog = null | 'suspend' | 'restore' | 'reset' | 'transfer' | 'delete' | 'undelete' | { extend: Domain };

const DNS_TONE: Record<DnsCheck, Tone> = { pass: 'ok', fail: 'bad', missing: 'warn' };
const DNS_ICON = { pass: Check, fail: X, missing: Minus } as const;

function DnsChips({ d }: { d: Domain }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={`DNS checks for ${d.name}`}>
      {(['mx', 'spf', 'dkim', 'dmarc'] as const).map((k) => {
        const v = d.dns[k]; const Icon = DNS_ICON[v];
        return <li key={k}><Pill tone={DNS_TONE[v]} dot={false}><Icon className="size-3" aria-hidden /><span className="uppercase">{k}</span><span className="font-normal">{v}</span></Pill></li>;
      })}
    </ul>
  );
}

function Notes({ ws }: { ws: WS }) {
  const [body, setBody] = useState('');
  const add = useAction((b: string) => api.workspaces.addNote(ws.id, b), { success: 'Note added.', invalidate: [qk.workspace(ws.id)] });
  return (
    <Section title="Internal notes" description="Visible to operators only" id="notes">
      <form className="grid gap-2 border-b p-4" onSubmit={(e) => { e.preventDefault(); if (body.trim()) add.mutate(body.trim(), { onSuccess: () => setBody('') }); }}>
        <Label htmlFor="note" className="sr-only">New note</Label>
        <Textarea id="note" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add context for the next operator…" rows={3} disabled={add.isPending} />
        <div className="flex justify-end"><Button type="submit" size="sm" disabled={!body.trim() || add.isPending}>{add.isPending && <Spinner />}Add note</Button></div>
      </form>
      {ws.notes.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground">No notes yet.</p> : (
        <ul className="divide-y">{ws.notes.map((n) => <li key={n.id} className="px-4 py-3"><p className="whitespace-pre-wrap text-sm">{n.body}</p><p className="mt-1 text-xs text-ink-4">{n.author} · {formatDateTime(n.at)}</p></li>)}</ul>
      )}
    </Section>
  );
}

export default function WorkspaceDetail() {
  const { id = '' } = useParams();
  const q = useWorkspace(id);
  const [dlg, setDlg] = useState<Dialog>(null);
  const [days, setDays] = useState('7'); const [newOwner, setNewOwner] = useState('');

  const ws = q.data;
  const inv = [qk.workspace(id), ['workspaces'], qk.overview];
  const o = { invalidate: inv, toastError: false };
  const suspend = useAction((reason: string) => api.workspaces.suspend(id, reason), { ...o, success: 'Workspace suspended. Sessions have ended.' });
  const restore = useAction(() => api.workspaces.restore(id), { ...o, success: 'Workspace restored.' });
  const reset = useAction(() => api.workspaces.resetOwnerAccess(id), { ...o, success: 'Recovery email sent to the owner.' });
  const transfer = useAction((uid: string) => api.workspaces.transferOwnership(id, uid), { ...o, success: 'Ownership transferred.' });
  const del = useAction((name: string) => api.workspaces.softDelete(id, name), { ...o, success: 'Workspace deleted. It can be restored for 30 days.' });
  const undel = useAction(() => api.workspaces.undelete(id), { ...o, success: 'Workspace restored from deletion.' });
  const extend = useAction((v: { domain: string; days: number }) => api.workspaces.extendDomainClaim(id, v.domain, v.days), { ...o, success: 'Domain claim extended.' });

  if (q.isPending) return <div className="grid gap-4"><CardSkeleton /><CardSkeleton /></div>;
  if (q.isError || !ws) return <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} title="Workspace could not be loaded" />;

  const candidates = ws.people.filter((p) => p.status === 'active' && p.role !== 'owner');
  let spec: ConfirmSpec | null = null;
  if (dlg === 'suspend') spec = { title: `Suspend ${ws.name}?`, description: <>Every session ends and sign-in is refused until you restore it. Mail keeps arriving. {ws.people_count} people will be locked out.</>, confirmLabel: 'Suspend workspace', destructive: true, typedConfirmation: ws.name, reason: { label: 'Reason (kept in the audit log)', required: true, placeholder: 'e.g. Outbound spam complaints above threshold' }, onConfirm: ({ reason }) => suspend.mutateAsync(reason) };
  else if (dlg === 'restore') spec = { title: `Restore ${ws.name}?`, description: 'People can sign in again straight away.', confirmLabel: 'Restore workspace', onConfirm: () => restore.mutateAsync() };
  else if (dlg === 'reset') spec = { title: 'Reset owner access?', description: <>Sends a recovery email to <strong>{ws.owner.email}</strong> and ends the owner&apos;s sessions. Use it only after verifying the request.</>, confirmLabel: 'Send recovery email', destructive: true, onConfirm: () => reset.mutateAsync() };
  else if (dlg === 'transfer') spec = { title: 'Transfer ownership', description: <>The current owner ({ws.owner.name}) becomes an admin. The new owner gets full control of billing and deletion.</>, confirmLabel: 'Transfer ownership', destructive: true, typedConfirmation: ws.name, canSubmit: !!newOwner, onConfirm: () => transfer.mutateAsync(newOwner),
    children: <div className="grid gap-1.5"><Label htmlFor="new-owner">New owner</Label>
      <Select value={newOwner} onValueChange={setNewOwner}><SelectTrigger id="new-owner" className="w-full"><SelectValue placeholder="Choose an active person" /></SelectTrigger><SelectContent>{candidates.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({p.email})</SelectItem>)}</SelectContent></Select></div> };
  else if (dlg === 'delete') spec = { title: `Delete ${ws.name}?`, description: <>The workspace is hidden and sign-in stops now. Data is kept for 30 days and can be restored; after that it is purged permanently.</>, confirmLabel: 'Delete workspace', destructive: true, typedConfirmation: ws.name, reason: { label: 'Reason (kept in the audit log)' }, onConfirm: () => del.mutateAsync(ws.name) };
  else if (dlg === 'undelete') spec = { title: `Restore ${ws.name} from deletion?`, description: 'The workspace returns as active with all data intact.', confirmLabel: 'Restore workspace', onConfirm: () => undel.mutateAsync() };
  else if (dlg && typeof dlg === 'object') { const d = dlg.extend; const n = Number(days); spec = { title: `Extend claim on ${d.name}`, description: 'Gives the owner more time to add the DNS records before the claim lapses.', confirmLabel: 'Extend claim', canSubmit: Number.isInteger(n) && n >= 1 && n <= 30, onConfirm: () => extend.mutateAsync({ domain: d.name, days: n }),
    children: <div className="grid gap-1.5"><Label htmlFor="days">Extend by (days, 1 to 30)</Label><Input id="days" type="number" min={1} max={30} value={days} onChange={(e) => setDays(e.target.value)} className="w-28" /></div> }; }

  const u = ws.usage; const storagePct = (u.storage_used_bytes / u.storage_quota_bytes) * 100;
  return (
    <>
      <Breadcrumb className="mb-3"><BreadcrumbList>
        <BreadcrumbItem><BreadcrumbLink asChild><Link to="/workspaces">Workspaces</Link></BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator><ChevronRight /></BreadcrumbSeparator>
        <BreadcrumbItem><BreadcrumbPage>{ws.name}</BreadcrumbPage></BreadcrumbItem></BreadcrumbList></Breadcrumb>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 text-xl font-semibold tracking-tight">{ws.name}<WorkspaceStatusPill status={ws.status} /></h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span className="font-mono">{ws.primary_domain}</span><span aria-hidden>·</span><span className="font-mono text-xs">{ws.id}</span><CopyButton value={ws.id} label="Copy ID" /></p>
        </div>
        <div className="flex items-center gap-2">
          {ws.status === 'active' && <Button variant="outline" size="sm" onClick={() => setDlg('suspend')}><PauseCircle />Suspend</Button>}
          {ws.status === 'suspended' && <Button size="sm" onClick={() => setDlg('restore')}><PlayCircle />Restore</Button>}
          {ws.status === 'deleted' && <Button size="sm" onClick={() => setDlg('undelete')}><Undo2 />Restore from deletion</Button>}
          {ws.status !== 'deleted' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm" aria-label="More actions"><MoreHorizontal />More</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={() => setDlg('reset')}><KeyRound />Reset owner access</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { setNewOwner(''); setDlg('transfer'); }}><UserCog />Transfer ownership</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => setDlg('delete')}><Trash2 />Delete workspace</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {ws.status === 'suspended' && <p role="status" className="mb-4 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">Suspended{ws.suspended_reason ? `: ${ws.suspended_reason}` : ''}. People cannot sign in.</p>}
      {ws.status === 'deleted' && <p role="status" className="mb-4 rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">Deleted {formatDate(ws.deleted_at)}. Data is purged on {formatDate(ws.purge_at)}; restore it before then.</p>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid content-start gap-5">
          <Section title="Domains" description="DNS and deliverability, as last checked" id="domains">
            <ul className="divide-y">
              {ws.domains.map((d) => (
                <li key={d.name} className="grid gap-2.5 px-4 py-3" data-domain={d.name}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium">{d.name}</span>
                    {d.primary && <Pill tone="neutral" dot={false}>Primary</Pill>}
                    <Pill tone={d.status === 'verified' ? 'ok' : d.status === 'pending' ? 'warn' : 'bad'}>{humanize(d.status)}</Pill>
                    <span className="ms-auto text-xs text-ink-4">Checked {formatRelative(d.last_checked_at)}</span>
                  </div>
                  <DnsChips d={d} />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>{d.deliverability ? <>Bounce <b className="tnum font-medium text-foreground">{formatPercent(d.deliverability.bounce_rate_pct)}</b> · Spam <b className="tnum font-medium text-foreground">{formatPercent(d.deliverability.spam_rate_pct, 2)}</b> · {formatNumber(d.deliverability.sent_7d)} sent in 7 days</> : 'No mail sent yet'}</span>
                    {d.status !== 'verified' && ws.status !== 'deleted' && <span className="flex items-center gap-3">{d.claim_expires_at && <span>Claim expires {formatDate(d.claim_expires_at)}</span>}<Button variant="outline" size="xs" onClick={() => { setDays('7'); setDlg({ extend: d }); }}><CalendarPlus />Extend claim</Button></span>}
                  </div>
                </li>
              ))}
            </ul>
          </Section>
          <Section title={`People (${ws.people_count})`} description={ws.people.length < ws.people_count ? `Showing the first ${ws.people.length}` : undefined} id="people">
            <Table>
              <caption className="sr-only">People in {ws.name}</caption>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead>2-step</TableHead><TableHead>Last seen</TableHead></TableRow></TableHeader>
              <TableBody>{ws.people.map((p) => (
                <TableRow key={p.id}><TableCell className="max-w-64"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-xs text-ink-4">{p.email}</span></TableCell>
                  <TableCell>{humanize(p.role)}</TableCell><TableCell><Pill tone={p.status === 'active' ? 'ok' : p.status === 'invited' ? 'neutral' : 'warn'}>{humanize(p.status)}</Pill></TableCell>
                  <TableCell>{p.mfa ? 'On' : <span className="text-warn">Off</span>}</TableCell><TableCell className="text-ink-2">{formatRelative(p.last_seen_at)}</TableCell></TableRow>))}</TableBody>
            </Table>
          </Section>
          <Section title="Timeline" id="timeline"><Timeline events={ws.timeline} /></Section>
        </div>
        <div className="grid content-start gap-5">
          <Section title="Profile" id="profile"><div className="p-4"><DefList className="grid-cols-[6.5rem_1fr]" items={[
            { label: 'Owner', value: <>{ws.owner.name}<br /><span className="text-xs text-ink-4">{ws.owner.email}</span></> }, { label: 'Plan', value: ws.plan },
            { label: 'Created', value: formatDate(ws.created_at) }, { label: 'Last active', value: formatRelative(ws.last_active_at) }, { label: 'Slug', value: <span className="font-mono text-xs">{ws.slug}</span> },
          ]} /></div></Section>
          <Section title="Usage" description="Last 30 days" id="usage"><div className="grid gap-3 p-4">
            <div><div className="mb-1 flex justify-between text-sm"><span className="text-muted-foreground">Storage</span><span className="tnum">{formatBytes(u.storage_used_bytes)} of {formatBytes(u.storage_quota_bytes)}</span></div>
              <div className="h-1.5 rounded-full bg-muted" role="progressbar" aria-label="Storage used" aria-valuenow={Math.round(storagePct)} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, storagePct)}%` }} /></div></div>
            <DefList className="grid-cols-[8rem_1fr]" items={[
              { label: 'Seats', value: <span className="tnum">{u.seats_used} of {u.seats_total}</span> }, { label: 'Messages sent', value: <span className="tnum">{formatNumber(u.messages_sent_30d)}</span> },
              { label: 'Messages received', value: <span className="tnum">{formatNumber(u.messages_received_30d)}</span> }, { label: 'Files', value: <span className="tnum">{formatNumber(u.files_count)}</span> }, { label: 'Calendar events', value: <span className="tnum">{formatNumber(u.calendar_events_30d)}</span> },
            ]} /></div></Section>
          <Notes ws={ws} />
        </div>
      </div>
      {spec && <ConfirmDialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)} spec={spec} />}
    </>
  );
}
