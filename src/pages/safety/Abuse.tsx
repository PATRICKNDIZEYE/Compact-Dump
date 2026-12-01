import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ExternalLink, Plus, Search, ShieldAlert, X } from 'lucide-react';
import { PageHeader, DefList, Section } from '@/components/PageHeader';
import { V2State } from '@/components/V2State';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState, Spinner } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { errorMessage, useAction } from '@/lib/api/hooks';
import { ABUSE_STATUS_LABEL, CATEGORY_LABEL, SOURCE_LABEL, STATUSES, abuseApi, useAbuseCase, useAbuseCases, type AbuseCategory, type AbuseStatus } from '@/lib/api/v2/safety';
import { useOperator } from '@/lib/auth';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useDebouncedParam, useUrlState } from '@/lib/use-url-state';

const TONE: Record<AbuseStatus, Tone> = { open: 'warn', investigating: 'brand', resolved: 'ok', dismissed: 'neutral' };
const StatusPill = ({ s }: { s: AbuseStatus }) => <Pill tone={TONE[s]}>{ABUSE_STATUS_LABEL[s]}</Pill>;
const CATS = Object.keys(CATEGORY_LABEL) as AbuseCategory[];

export default function Abuse() {
  const { get, set } = useUrlState(['q', 'status']);
  const [search, setSearch] = useDebouncedParam(get('q'), (v) => set({ q: v }));
  const status = (STATUSES as string[]).includes(get('status')) ? (get('status') as AbuseStatus) : undefined;
  const query = useMemo(() => ({ status, q: get('q') || undefined, limit: 200 }), [status, get('q')]); // eslint-disable-line react-hooks/exhaustive-deps
  const q = useAbuseCases(query); const openId = Number(get('id')) || null; const active = !!(get('q') || status);
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader title="Abuse reports" description="Reports of spam, phishing and other misuse, from the abuse mailbox or opened by staff, and what was done about them."
        actions={<GatedButton perm="abuse.manage" size="sm" onClick={() => setCreating(true)}><Plus />Open a case</GatedButton>} />
      <V2State q={q} what="Abuse reports">
        {(d) => (
          <div className="rounded-lg border bg-card">
            <div className="flex flex-wrap items-center gap-1.5 border-b p-3" role="group" aria-label="Filter by status">
              <Button size="sm" variant={status ? 'outline' : 'default'} aria-pressed={!status} onClick={() => set({ status: null })}>All<span className="tnum opacity-70">{formatNumber(Object.values(d.counts).reduce((a, n) => a + n, 0))}</span></Button>
              {STATUSES.map((s) => <Button key={s} size="sm" variant={status === s ? 'default' : 'outline'} aria-pressed={status === s} onClick={() => set({ status: status === s ? null : s })}>{ABUSE_STATUS_LABEL[s]}<span className="tnum opacity-70">{formatNumber(d.counts[s] ?? 0)}</span></Button>)}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter abuse reports">
              <div className="relative w-80"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search subject, summary or reporter" aria-label="Search abuse reports" className="h-8 ps-8" /></div>
              {active && <Button variant="ghost" size="sm" onClick={() => { setSearch(''); set({ q: null, status: null }); }}><X />Clear</Button>}
              <span className="ms-auto text-xs text-muted-foreground">{d.intake.mailbox ? <>Abuse mailbox <span className="font-mono">{d.intake.mailbox}</span>{d.intake.lastPolledAt && <>, checked {formatRelative(d.intake.lastPolledAt)}</>}</> : 'Abuse mailbox not connected'}</span>
            </div>
            {d.cases.length === 0 ? <EmptyState title={active ? 'No reports match these filters' : 'No abuse reports'} body={active ? undefined : 'Mail sent to the abuse mailbox, and cases staff open, appear here.'} /> : (
              <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''} aria-busy={q.isFetching}>
                <Table><caption className="sr-only">Abuse reports, {d.cases.length} shown</caption>
                  <TableHeader><TableRow><TableHead>Report</TableHead><TableHead>Organization</TableHead><TableHead>Category</TableHead><TableHead>Status</TableHead><TableHead>Assignee</TableHead><TableHead>Opened</TableHead></TableRow></TableHeader>
                  <TableBody>{d.cases.map((c) => (
                    <TableRow key={c.id} data-row={c.id} className="cursor-pointer" data-state={openId === c.id ? 'selected' : undefined} onClick={() => set({ id: String(c.id) }, { replace: false })}>
                      <TableCell className="max-w-md whitespace-normal"><button type="button" className="block text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); set({ id: String(c.id) }, { replace: false }); }}>{c.subject}</button><span className="block text-xs text-ink-4">#{c.id} · {SOURCE_LABEL[c.source]}{c.reporter ? ` · ${c.reporter}` : ''}</span></TableCell>
                      <TableCell>{c.organization?.name ?? <span className="text-ink-4">Not linked</span>}</TableCell>
                      <TableCell className="text-ink-2">{CATEGORY_LABEL[c.category]}</TableCell>
                      <TableCell><StatusPill s={c.status} /></TableCell>
                      <TableCell className="max-w-40 truncate text-ink-2">{c.assignee ?? <span className="text-ink-4">Unassigned</span>}</TableCell>
                      <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(c.createdAt)}>{formatRelative(c.createdAt)}</TableCell>
                    </TableRow>))}</TableBody></Table>
              </div>)}
            <CaseDrawer id={openId} onClose={() => set({ id: null }, { replace: false })} />
          </div>
        )}
      </V2State>
      <OpenDialog open={creating} onOpenChange={setCreating} />
    </>
  );
}

function CaseDrawer({ id, onClose }: { id: number | null; onClose: () => void }) {
  const q = useAbuseCase(id); const me = useOperator(); const [close, setClose] = useState<'resolved' | 'dismissed' | null>(null); const [note, setNote] = useState('');
  const inv = [['v2', 'abuse'], ['audit']];
  const patch = useAction((v: Parameters<typeof abuseApi.patch>[1]) => abuseApi.patch(id!, v), { success: 'Case updated.', invalidate: inv, toastError: false });
  const addNote = useAction((t: string) => abuseApi.note(id!, t), { success: 'Note added.', invalidate: inv });
  const d = q.data?.available ? q.data.data : null; const c = d?.case;
  return (
    <Sheet open={id !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg" aria-describedby={undefined}>
        {q.isPending ? <div className="p-4 pt-12" role="status"><SheetTitle className="sr-only">Loading</SheetTitle><Spinner /></div> : !c || !d ? <div className="p-4 pt-12"><SheetTitle>Case not found</SheetTitle></div> : (
          <>
            <SheetHeader className="border-b pe-12">
              <SheetTitle className="text-base">{c.subject}</SheetTitle>
              <SheetDescription asChild><div className="flex flex-wrap items-center gap-2"><StatusPill s={c.status} /><span className="text-xs">#{c.id} · {SOURCE_LABEL[c.source]} · {CATEGORY_LABEL[c.category]}</span></div></SheetDescription>
              <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Case actions">
                {c.status === 'open' && <GatedButton perm="abuse.manage" size="sm" variant="outline" disabled={patch.isPending} onClick={() => patch.mutate({ status: 'investigating', assignee: c.assignee ?? me.email })}><Search />Start investigating</GatedButton>}
                {(c.status === 'open' || c.status === 'investigating') && <><GatedButton perm="abuse.manage" size="sm" onClick={() => setClose('resolved')}><ShieldAlert />Resolve</GatedButton><GatedButton perm="abuse.manage" size="sm" variant="outline" onClick={() => setClose('dismissed')}>Dismiss</GatedButton></>}
                {(c.status === 'resolved' || c.status === 'dismissed') && <GatedButton perm="abuse.manage" size="sm" variant="outline" disabled={patch.isPending} onClick={() => patch.mutate({ status: 'open' })}>Reopen</GatedButton>}
                {c.assignee !== me.email && c.status !== 'resolved' && c.status !== 'dismissed' && <GatedButton perm="abuse.manage" size="sm" variant="ghost" disabled={patch.isPending} onClick={() => patch.mutate({ assignee: me.email })}>Assign to me</GatedButton>}
              </div>
            </SheetHeader>
            <div className="grid gap-4 p-4">
              {c.summary && <p className="whitespace-pre-wrap text-sm">{c.summary}</p>}
              <DefList items={[
                { label: 'Organization', value: c.organization ? <Link className="inline-flex items-center gap-1 text-brand hover:underline" to={`/organizations/${c.organization.id}`}>{c.organization.name}<ExternalLink className="size-3" aria-hidden /></Link> : 'Not linked' },
                { label: 'Reporter', value: c.reporter || '—' }, { label: 'Assignee', value: c.assignee ?? 'Unassigned' }, { label: 'Outcome', value: c.outcome ?? 'None yet' },
                { label: 'Opened', value: formatDateTime(c.createdAt) }, { label: 'Last updated', value: formatDateTime(c.updatedAt) },
              ]} />
              {c.organization && <div className="rounded-md border p-3 text-sm"><p className="font-medium">Take action on the organization</p><p className="mt-1 text-xs text-muted-foreground">Suspending is done on the organization page; sending limits are under Trust &amp; safety.</p>
                <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" asChild><Link to={`/organizations/${c.organization.id}/danger`}>Suspend or restrict</Link></Button><Button size="sm" variant="outline" asChild><Link to="/safety/limits">Sending limits</Link></Button></div></div>}
              <Section title="Notes" id="case-notes">
                <form className="grid gap-2 border-b p-4" onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(note.trim(), { onSuccess: () => setNote('') }); }}>
                  <Label htmlFor="case-note" className="sr-only">New note</Label><Textarea id="case-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you found or did" />
                  <div className="flex justify-end"><GatedButton perm="abuse.comment" type="submit" size="sm" disabled={!note.trim() || addNote.isPending}>{addNote.isPending && <Spinner />}Add note</GatedButton></div>
                </form>
                {d.notes.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">No notes yet.</p> : <ul className="divide-y">{d.notes.map((n) => <li key={n.id} className="px-4 py-3"><p className="whitespace-pre-wrap text-sm">{n.text}</p><p className="mt-1 text-xs text-ink-4">{n.author} · {formatDateTime(n.createdAt)}</p></li>)}</ul>}
              </Section>
            </div>
            {close && <ConfirmDialog open onOpenChange={(o) => !o && setClose(null)} spec={{ title: close === 'resolved' ? 'Resolve this case?' : 'Dismiss this case?', description: 'Say what was done. It is kept on the case and in the audit log.', confirmLabel: close === 'resolved' ? 'Resolve case' : 'Dismiss case', reason: { label: 'What was done', required: true, placeholder: 'e.g. Customer warned, sending limited to 200 a day' }, onConfirm: ({ reason }) => patch.mutateAsync({ status: close, outcome: reason }) }} />}
          </>)}
      </SheetContent>
    </Sheet>
  );
}

function OpenDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [subject, setSubject] = useState(''); const [summary, setSummary] = useState(''); const [category, setCategory] = useState<AbuseCategory>('spam'); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setSubject(''); setSummary(''); setCategory('spam'); setErr(null); } }, [open]);
  const create = useAction(() => abuseApi.open({ subject: subject.trim(), summary: summary.trim() || undefined, category }), { success: 'Case opened.', invalidate: [['v2', 'abuse'], ['audit']], toastError: false });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form className="contents" onSubmit={(e) => { e.preventDefault(); setErr(null); create.mutate(undefined, { onSuccess: () => onOpenChange(false), onError: (x) => setErr(errorMessage(x)) }); }}>
          <DialogHeader><DialogTitle>Open an abuse case</DialogTitle><DialogDescription>For something staff noticed or a customer reported outside the abuse mailbox.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="ab-subject">Subject</Label><Input id="ab-subject" value={subject} maxLength={300} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Phishing link in a newsletter" /></div>
          <div className="grid gap-1.5"><Label htmlFor="ab-cat">Category</Label><Select value={category} onValueChange={(v) => setCategory(v as AbuseCategory)}><SelectTrigger id="ab-cat" size="sm" className="w-56"><SelectValue /></SelectTrigger><SelectContent>{CATS.map((c) => <SelectItem key={c} value={c}>{CATEGORY_LABEL[c]}</SelectItem>)}</SelectContent></Select></div>
          <div className="grid gap-1.5"><Label htmlFor="ab-sum">What happened (optional)</Label><Textarea id="ab-sum" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} /></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={!subject.trim() || create.isPending}>{create.isPending && <Spinner />}Open case</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
