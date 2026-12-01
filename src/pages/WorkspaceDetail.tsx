import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Check, ChevronRight, ExternalLink, KeyRound, Minus, MoreHorizontal, PauseCircle, PlayCircle, Trash2, Undo2, UserCog, X, CalendarPlus } from 'lucide-react';
import { Section, DefList } from '@/components/PageHeader';
import { Timeline } from '@/components/Timeline';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { CopyButton } from '@/components/CodeReveal';
import { ErrorState, Spinner, CardSkeleton } from '@/components/Feedback';
import { Pill, WorkspaceStatusPill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';
import { api } from '@/lib/api/endpoints';
import { qk, useAction, useNotes, useTimeline, useWorkspace } from '@/lib/api/hooks';
import type { WorkspaceDetail as WS, WorkspaceDomain } from '@/lib/api/types';
import { PROOF_LABEL } from '@/lib/labels';
import { formatBytes, formatDate, formatDateTime, formatNumber, formatRelative, humanize } from '@/lib/format';

type Dialog = null | 'suspend' | 'restore' | 'reset' | 'transfer' | 'delete' | 'undelete' | 'extend';

const REC_TONE: Record<string, Tone> = { ok: 'ok', missing: 'warn', conflict: 'bad', unknown: 'neutral' };
const REC_ICON: Record<string, typeof Check> = { ok: Check, missing: Minus, conflict: X, unknown: Minus };

function RecordChips({ list, label }: { list: NonNullable<WorkspaceDomain['records']>['list']; label: string }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={label}>
      {list.map((r) => {
        const Icon = REC_ICON[r.status] ?? Minus;
        return <li key={r.id}><Pill tone={REC_TONE[r.status] ?? 'neutral'} dot={false}><Icon className="size-3" aria-hidden /><span className="uppercase">{r.type}</span><span className="font-normal">{r.name || '@'} {r.status}</span></Pill></li>;
      })}
    </ul>
  );
}

function Records({ d }: { d: WorkspaceDomain }) {
  const list = d.records?.list ?? [];
  if (!list.length) return <p className="text-sm text-muted-foreground">{d.provisioned ? 'Provisioned by an operator: DNS is not tracked for this domain.' : 'No DNS records tracked for this domain yet.'}</p>;
  const required = list.filter((r) => r.required), optional = list.filter((r) => !r.required);
  return (
    <div className="grid gap-2">
      {required.length > 0 && <RecordChips list={required} label={`DNS records for ${d.domain}`} />}
      {optional.length > 0 && <details className="text-xs"><summary className="cursor-pointer text-ink-2">{optional.length} optional record{optional.length === 1 ? '' : 's'} (mail client discovery, MTA-STS, TLS reports)</summary><div className="mt-2"><RecordChips list={optional} label={`Optional DNS records for ${d.domain}`} /></div></details>}
    </div>
  );
}

function Notes({ ws }: { ws: WS }) {
  const [text, setText] = useState('');
  const notes = useNotes(ws.id);
  const add = useAction((t: string) => api.workspaces.addNote(ws.id, t), { success: 'Note added.', invalidate: [qk.notes(ws.id), qk.workspace(ws.id)] });
  return (
    <Section title="Internal notes" description="Visible to operators only" id="notes">
      <form className="grid gap-2 border-b p-4" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(text.trim(), { onSuccess: () => setText('') }); }}>
        <Label htmlFor="note" className="sr-only">New note</Label>
        <Textarea id="note" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add context for the next operator…" rows={3} maxLength={4000} disabled={add.isPending} />
        <div className="flex justify-end"><Button type="submit" size="sm" disabled={!text.trim() || add.isPending}>{add.isPending && <Spinner />}Add note</Button></div>
      </form>
      {notes.isPending ? <p className="px-4 py-5 text-sm text-muted-foreground" role="status">Loading notes…</p> : notes.isError ? <p role="alert" className="px-4 py-5 text-sm text-bad">Notes could not be loaded. <button type="button" className="underline" onClick={() => void notes.refetch()}>Try again</button></p>
        : notes.data.notes.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground">No notes yet.</p> : (
          <ul className="divide-y">{notes.data.notes.map((n) => <li key={n.id} className="px-4 py-3"><p className="whitespace-pre-wrap text-sm">{n.text}</p><p className="mt-1 text-xs text-ink-4">{n.author} · {formatDateTime(n.createdAt)}</p></li>)}</ul>
        )}
    </Section>
  );
}

function WorkspaceTimeline({ id }: { id: string }) {
  const q = useTimeline(id);
  return (
    <Section title="Timeline" description="Signup, domain, workspace and operator events" id="timeline">
      {q.isPending ? <p className="px-4 py-5 text-sm text-muted-foreground" role="status">Loading timeline…</p> : q.isError ? <p role="alert" className="px-4 py-5 text-sm text-bad">The timeline could not be loaded. <button type="button" className="underline" onClick={() => void q.refetch()}>Try again</button></p>
        : <Timeline empty="No events recorded." events={q.data.events.map((e, i) => ({ id: `${i}`, at: e.at, title: e.action, detail: [e.target, e.detail, e.result && e.result !== 'ok' ? e.result : ''].filter(Boolean).join(' · ') || null, actor: e.actor || null, kind: e.kind === 'operator' ? 'operator' : e.kind === 'signup' ? 'step' : 'system' }))} />}
    </Section>
  );
}

export default function WorkspaceDetail() {
  const { id = '' } = useParams();
  const q = useWorkspace(id);
  const [dlg, setDlg] = useState<Dialog>(null);
  const [days, setDays] = useState('7'); const [newOwner, setNewOwner] = useState(''); const [resetTwoFactor, setResetTwoFactor] = useState(false);

  const ws = q.data;
  const inv = [qk.workspace(id), qk.timeline(id), ['workspaces'], qk.overview, ['audit']];
  const o = { invalidate: inv, toastError: false };
  const suspend = useAction((reason: string) => api.workspaces.suspend(id, reason), { ...o, success: (r) => `Workspace suspended. ${r.sessionsEnded} session${r.sessionsEnded === 1 ? '' : 's'} ended.` });
  const restore = useAction(() => api.workspaces.restore(id), { ...o, success: 'Workspace restored.' });
  const reset = useAction(() => api.workspaces.resetOwnerAccess(id, resetTwoFactor), { ...o, success: (r) => r.delivery === 'sent' ? `Recovery link emailed to ${r.sentTo}.` : `Recovery link created for ${r.sentTo}, but only logged: this environment does not send mail.` });
  const transfer = useAction((email: string) => api.workspaces.transferOwnership(id, email), { ...o, success: (r) => `Ownership transferred to ${r.owner}.` });
  const del = useAction((name: string) => api.workspaces.softDelete(id, name), { ...o, success: 'Workspace deleted. It can be restored until it is purged.' });
  const undel = useAction(() => api.workspaces.undelete(id), { ...o, success: 'Workspace restored from deletion.' });
  const extend = useAction((n: number) => api.workspaces.extendClaim(id, n), { ...o, success: (r) => `Domain claim extended to ${formatDate(r.claimExpiresAt)}.` });

  if (q.isPending) return <div className="grid gap-4"><CardSkeleton /><CardSkeleton /></div>;
  if (q.isError || !ws) return <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} title="Workspace could not be loaded" />;

  const candidates = ws.people.filter((p) => !p.suspended && p.role !== 'owner');
  const canExtend = ws.status !== 'deleted' && (ws.claim.pending || ws.claim.expired);
  const bootstrap = ws.source === 'bootstrap';
  let spec: ConfirmSpec | null = null;
  if (dlg === 'suspend') spec = { title: `Suspend ${ws.name}?`, description: <>Every session ends and sign-in is refused until you restore it. Mail keeps arriving. {ws.users} {ws.users === 1 ? 'person' : 'people'} will be locked out.</>, confirmLabel: 'Suspend workspace', destructive: true, typedConfirmation: ws.name, reason: { label: 'Reason (kept in the audit log)', placeholder: 'e.g. Outbound spam complaints above threshold' }, onConfirm: ({ reason }) => suspend.mutateAsync(reason) };
  else if (dlg === 'restore') spec = { title: `Restore ${ws.name}?`, description: 'People can sign in again straight away.', confirmLabel: 'Restore workspace', onConfirm: () => restore.mutateAsync() };
  else if (dlg === 'reset') spec = { title: 'Reset owner access?', description: <>Ends the owner&apos;s sessions and emails a 7-day link to choose a new password to <strong>{ws.contact ?? ws.owner}</strong>. Use it only after verifying the request.</>, confirmLabel: 'Send recovery link', destructive: true, typedConfirmation: ws.name,
    children: <div className="flex items-start gap-2"><Checkbox id="reset-2fa" checked={resetTwoFactor} onCheckedChange={(c) => setResetTwoFactor(c === true)} className="mt-0.5" /><Label htmlFor="reset-2fa" className="font-normal">Also turn off the owner&apos;s two-step sign-in (use when they lost their authenticator)</Label></div>, onConfirm: () => reset.mutateAsync() };
  else if (dlg === 'transfer') spec = { title: 'Transfer ownership', description: <>The current owner ({ws.owner}) becomes an admin. The new owner gets full control of the workspace.</>, confirmLabel: 'Transfer ownership', destructive: true, typedConfirmation: ws.name, canSubmit: !!newOwner, onConfirm: () => transfer.mutateAsync(newOwner),
    children: <div className="grid gap-1.5"><Label htmlFor="new-owner">New owner</Label>
      <Select value={newOwner} onValueChange={setNewOwner}><SelectTrigger id="new-owner" className="w-full"><SelectValue placeholder="Choose a person in this workspace" /></SelectTrigger><SelectContent>{candidates.map((p) => <SelectItem key={p.email} value={p.email}>{p.name ? `${p.name} (${p.email})` : p.email}</SelectItem>)}</SelectContent></Select></div> };
  else if (dlg === 'delete') spec = { title: `Delete ${ws.name}?`, description: <>Sign-in stops now and the workspace is hidden. Mailboxes and mail are kept for 30 days and can be restored; after that the hourly purge removes everything permanently.</>, confirmLabel: 'Delete workspace', destructive: true, typedConfirmation: ws.name, onConfirm: () => del.mutateAsync(ws.name) };
  else if (dlg === 'undelete') spec = { title: `Restore ${ws.name} from deletion?`, description: 'The workspace returns as active with all data intact.', confirmLabel: 'Restore workspace', onConfirm: () => undel.mutateAsync() };
  else if (dlg === 'extend') { const n = Number(days); spec = { title: 'Extend the domain claim', description: <>Gives the owner more time to prove <strong>{ws.primaryDomain}</strong>. If the expiry job already closed the workspace, this reopens it.</>, confirmLabel: 'Extend claim', canSubmit: Number.isInteger(n) && n >= 1 && n <= 60, onConfirm: () => extend.mutateAsync(n),
    children: <div className="grid gap-1.5"><Label htmlFor="days">Extend by (days, 1 to 60)</Label><Input id="days" type="number" min={1} max={60} value={days} onChange={(e) => setDays(e.target.value)} className="w-28" /></div> }; }

  const u = ws.usage; const storagePct = u.quotaBytes ? (u.storageBytes / u.quotaBytes) * 100 : 0;
  const profile = Object.entries(ws.profile ?? {}).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object');
  return (
    <>
      <Breadcrumb className="mb-3"><BreadcrumbList>
        <BreadcrumbItem><BreadcrumbLink asChild><Link to="/workspaces">Workspaces</Link></BreadcrumbLink></BreadcrumbItem><BreadcrumbSeparator><ChevronRight /></BreadcrumbSeparator>
        <BreadcrumbItem><BreadcrumbPage>{ws.name}</BreadcrumbPage></BreadcrumbItem></BreadcrumbList></Breadcrumb>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-3 text-xl font-semibold tracking-tight">{ws.name}<WorkspaceStatusPill status={ws.status} />{bootstrap && <Pill tone="neutral" dot={false}>Server workspace</Pill>}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span className="font-mono">{ws.primaryDomain}</span><span aria-hidden>·</span><span className="font-mono text-xs">{ws.id}</span><CopyButton value={ws.id} label="Copy ID" /></p>
        </div>
        <div className="flex items-center gap-2">
          {canExtend && <Button variant="outline" size="sm" onClick={() => { setDays('7'); setDlg('extend'); }}><CalendarPlus />Extend claim</Button>}
          {ws.status === 'active' && <Button variant="outline" size="sm" onClick={() => setDlg('suspend')}><PauseCircle />Suspend</Button>}
          {ws.status === 'suspended' && <Button size="sm" onClick={() => setDlg('restore')}><PlayCircle />Restore</Button>}
          {ws.status === 'deleted' && <Button size="sm" onClick={() => setDlg('undelete')}><Undo2 />Restore from deletion</Button>}
          {ws.status !== 'deleted' && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm" aria-label="More actions"><MoreHorizontal />More</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={() => { setResetTwoFactor(false); setDlg('reset'); }}><KeyRound />Reset owner access</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { setNewOwner(''); setDlg('transfer'); }}><UserCog />Transfer ownership</DropdownMenuItem>
                {!bootstrap && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" onSelect={() => setDlg('delete')}><Trash2 />Delete workspace</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {ws.status === 'suspended' && <p role="status" className="mb-4 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">Suspended. People cannot sign in; mail keeps arriving.</p>}
      {ws.status === 'claim_expired' && <p role="status" className="mb-4 rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">The domain claim expired before the domain was proven, so the workspace was closed. Extend the claim to reopen it.</p>}
      {ws.status === 'deleted' && <p role="status" className="mb-4 rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">Deleted {formatDate(ws.deletedAt)}. Everything is purged after {formatDate(ws.purgeAfter)}; restore it before then.</p>}
      {bootstrap && <p className="mb-4 text-sm text-muted-foreground">This is the server&apos;s own workspace. It cannot be deleted from here.</p>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid content-start gap-5">
          <Section title="Domains" description="DNS records and deliverability, as last checked" id="domains">
            <ul className="divide-y">
              {ws.domains.map((d) => { const live = d.primary ? ws.domain.live : !!d.mxLiveAt; return (
                <li key={d.domain} className="grid gap-2.5 px-4 py-3" data-domain={d.domain}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-medium">{d.domain}</span>
                    {d.primary && <Pill tone="neutral" dot={false}>Primary</Pill>}
                    {d.provisioned && <Pill tone="neutral" dot={false}>Operator-provisioned</Pill>}
                    <Pill tone={d.verified ? 'ok' : 'warn'}>{d.verified ? 'Proven' : 'Not proven'}</Pill>
                    <Pill tone={live ? 'ok' : 'neutral'} dot={false}>{live ? 'Mail live' : 'Mail not live'}</Pill>
                    <span className="ms-auto text-xs text-ink-4">{d.checkedAt ? `Checked ${formatRelative(d.checkedAt)}` : 'Not checked yet'}</span>
                  </div>
                  <Records d={d} />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>{d.records?.total ? <><b className="tnum font-medium text-foreground">{d.records.ok}</b> of {d.records.total} records in place</> : null}{d.registrar ? <> · Registrar {d.registrar}</> : null}{d.mxLiveAt ? <> · MX live since {formatDate(d.mxLiveAt)}</> : null}</span>
                  </div>
                  {(d.deliverability?.regressions.length ?? 0) > 0 && (
                    <ul className="grid gap-1 rounded-md bg-bad-tint px-3 py-2 text-sm text-bad" aria-label={`Deliverability regressions for ${d.domain}`}>
                      {d.deliverability!.regressions.map((r) => <li key={r.id}><b className="font-medium">{r.label}</b> {r.status}: {r.detail} <span className="opacity-80">(since {formatDate(r.since)})</span></li>)}
                    </ul>
                  )}
                </li>
              ); })}
            </ul>
          </Section>
          <Section title={`People (${ws.people.length})`} description="Read-only. People manage themselves in the customer app." id="people">
            <Table>
              <caption className="sr-only">People in {ws.name}</caption>
              <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead>2-step</TableHead><TableHead className="text-end">Storage</TableHead><TableHead>Joined</TableHead></TableRow></TableHeader>
              <TableBody>{ws.people.map((p) => (
                <TableRow key={p.email}><TableCell className="max-w-64"><span className="block truncate font-medium">{p.name ?? p.email}</span>{p.name && <span className="block truncate text-xs text-ink-4">{p.email}</span>}</TableCell>
                  <TableCell>{humanize(p.role)}</TableCell><TableCell><Pill tone={p.suspended ? 'warn' : 'ok'}>{p.suspended ? 'Suspended' : 'Active'}</Pill></TableCell>
                  <TableCell>{p.twoFactor ? 'On' : <span className="text-warn">Off</span>}</TableCell>
                  <TableCell className="tnum text-end text-ink-2">{p.usedBytes === null ? '—' : formatBytes(p.usedBytes)}</TableCell><TableCell className="text-ink-2">{p.createdAt ? formatDate(p.createdAt) : '—'}</TableCell></TableRow>))}</TableBody>
            </Table>
          </Section>
          <WorkspaceTimeline id={ws.id} />
        </div>
        <div className="grid content-start gap-5">
          <Section title="Profile" id="profile"><div className="p-4"><DefList className="grid-cols-[6.5rem_1fr]" items={[
            { label: 'Owner', value: ws.owner }, { label: 'Contact', value: ws.contact ?? '—' }, { label: 'Domain proof', value: PROOF_LABEL[ws.domain.proof] ?? ws.domain.proof },
            { label: 'Created', value: formatDate(ws.createdAt) }, { label: 'Last active', value: formatRelative(ws.lastActivityAt) }, { label: 'Team size', value: ws.companySize ?? '—' },
            ...(ws.claim.pending ? [{ label: 'Claim', value: ws.claim.expired ? 'Expired' : `Expires ${formatDate(ws.claim.expiresAt)} (${ws.claim.daysLeft ?? 0} d left)` }] : []),
            ...profile.map(([k, v]) => ({ label: humanize(k.replace(/([A-Z])/g, ' $1').toLowerCase()), value: String(v) })),
            ...(ws.signup ? [{ label: 'Signup', value: <Link className="inline-flex items-center gap-1 text-brand hover:underline" to={`/signups?id=${ws.signup.id}`}>Open signup<ExternalLink className="size-3" aria-hidden /></Link> }] : []),
          ]} /></div></Section>
          <Section title="Usage" id="usage"><div className="grid gap-3 p-4">
            <div><div className="mb-1 flex justify-between text-sm"><span className="text-muted-foreground">Storage</span><span className="tnum">{formatBytes(u.storageBytes)}{u.quotaBytes ? ` of ${formatBytes(u.quotaBytes)}` : ''}</span></div>
              {u.quotaBytes > 0 && <div className="h-1.5 rounded-full bg-muted" role="progressbar" aria-label="Storage used" aria-valuenow={Math.round(storagePct)} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, storagePct)}%` }} /></div>}</div>
            <DefList className="grid-cols-[8rem_1fr]" items={[
              { label: 'People', value: <span className="tnum">{formatNumber(u.users)}</span> }, { label: 'Sent, 24 hours', value: <span className="tnum">{formatNumber(u.sent24h)}</span> }, { label: 'Sent, 30 days', value: <span className="tnum">{formatNumber(u.sent30d)}</span> },
            ]} /></div></Section>
          <Notes ws={ws} />
        </div>
      </div>
      {spec && <ConfirmDialog open={dlg !== null} onOpenChange={(o) => !o && setDlg(null)} spec={spec} />}
    </>
  );
}
