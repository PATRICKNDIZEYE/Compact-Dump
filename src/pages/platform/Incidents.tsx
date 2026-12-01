import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { V2State } from '@/components/V2State';
import { DatePicker } from '@/components/DatePicker';
import { EmptyState, Spinner } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Pill, type Tone } from '@/components/Pill';
import { Timeline } from '@/components/Timeline';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { errorMessage, useAction } from '@/lib/api/hooks';
import { IMPACT_LABEL, STATUS_LABEL, createIncident, postIncidentUpdate, statusesFor, useIncidents, type ComponentId, type Impact, type Incident, type IncidentKind, type IncidentsResponse } from '@/lib/api/v2/incidents';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useUrlState } from '@/lib/use-url-state';

const TONE: Record<string, Tone> = { investigating: 'bad', identified: 'warn', monitoring: 'brand', resolved: 'ok', scheduled: 'brand', in_progress: 'warn', completed: 'ok', cancelled: 'neutral' };
const StatusPill = ({ s }: { s: string }) => <Pill tone={TONE[s] ?? 'neutral'}>{STATUS_LABEL[s] ?? s}</Pill>;
const TABS = ['active', 'history', 'maintenance'] as const; type Tab = (typeof TABS)[number];
const names = (i: Incident) => i.components.map((c) => c.label).join(', ');
const recent = (i: Incident) => !i.active && Date.now() - Date.parse(i.resolvedAt ?? i.updatedAt) < 30 * 86_400_000;

export default function Incidents() {
  const { get, set } = useUrlState();
  const q = useIncidents('all');
  const tab: Tab = (TABS as readonly string[]).includes(get('tab')) ? (get('tab') as Tab) : 'active';
  const [creating, setCreating] = useState(false); const openId = Number(get('id')) || null;
  const meta = q.data?.available ? q.data.data : null;
  return (
    <>
      <PageHeader title="Incidents & maintenance" description="What is wrong right now, what was wrong recently, and planned work. Public wording is kept per update; a public status page is planned."
        actions={<GatedButton perm="incidents.manage" size="sm" onClick={() => setCreating(true)}><Plus />Create incident or maintenance</GatedButton>} />
      <V2State q={q} what="Incidents and maintenance">
        {(d) => {
          const active = d.incidents.filter((i) => i.active && i.kind === 'incident'); const history = d.incidents.filter((i) => i.kind === 'incident' && recent(i));
          const maint = d.incidents.filter((i) => i.kind === 'maintenance' && (i.active || recent(i)));
          return (
            <Tabs value={tab} onValueChange={(v) => set({ tab: v === 'active' ? null : v, id: null })} className="gap-4">
              <TabsList variant="line" aria-label="Incident views">
                <TabsTrigger value="active">Active<span className="tnum ms-1.5 text-xs opacity-70">{active.length}</span></TabsTrigger>
                <TabsTrigger value="history">History (30 days)<span className="tnum ms-1.5 text-xs opacity-70">{history.length}</span></TabsTrigger>
                <TabsTrigger value="maintenance">Maintenance<span className="tnum ms-1.5 text-xs opacity-70">{maint.filter((m) => m.active).length}</span></TabsTrigger>
              </TabsList>
              <TabsContent value={tab} className="rounded-lg border bg-card">
                <IncidentTable rows={tab === 'active' ? active : tab === 'history' ? history : maint} maintenance={tab === 'maintenance'} openId={openId} onOpen={(id) => set({ id: String(id) }, { replace: false })}
                  empty={tab === 'active' ? <EmptyState title="No active incidents" body="Everything is working. Incidents you create or that are raised automatically appear here." /> : tab === 'history' ? <EmptyState title="No incidents in the last 30 days" /> : <EmptyState title="No planned maintenance" body="Scheduled work shows here before it starts." />} />
              </TabsContent>
              <IncidentDrawer incident={d.incidents.find((i) => i.id === openId) ?? null} onClose={() => set({ id: null }, { replace: false })} />
            </Tabs>
          );
        }}
      </V2State>
      {meta && <CreateDialog open={creating} onOpenChange={setCreating} meta={meta} />}
    </>
  );
}

function IncidentTable({ rows, empty, onOpen, openId, maintenance }: { rows: Incident[]; empty: React.ReactNode; onOpen: (id: number) => void; openId: number | null; maintenance: boolean }) {
  if (!rows.length) return <>{empty}</>;
  return (
    <Table>
      <caption className="sr-only">{maintenance ? 'Planned maintenance' : 'Incidents'}</caption>
      <TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Title</TableHead><TableHead>{maintenance ? 'Window (UTC)' : 'Impact'}</TableHead><TableHead>Affected</TableHead><TableHead>Status</TableHead><TableHead>{maintenance ? 'Posted' : 'Started'}</TableHead><TableHead>Last update</TableHead></TableRow></TableHeader>
      <TableBody>
        {rows.map((i) => (
          <TableRow key={i.id} data-row={i.id} className="cursor-pointer" data-state={openId === i.id ? 'selected' : undefined} onClick={() => onOpen(i.id)}>
            <TableCell className="tnum text-xs text-ink-2">#{i.id}</TableCell>
            <TableCell className="max-w-96 whitespace-normal"><button type="button" className="text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(i.id); }} aria-label={`Open ${i.title}`}>{i.title}</button></TableCell>
            <TableCell className="whitespace-nowrap text-ink-2">{maintenance ? (i.scheduledStart ? `${formatDateTime(i.scheduledStart)} to ${formatDateTime(i.scheduledEnd)}` : '—') : IMPACT_LABEL[i.impact]}</TableCell>
            <TableCell className="max-w-56 whitespace-normal text-ink-2">{names(i)}</TableCell>
            <TableCell><StatusPill s={i.status} /></TableCell>
            <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(i.startedAt ?? i.createdAt)}>{formatRelative(i.startedAt ?? i.createdAt)}</TableCell>
            <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(i.updatedAt)}>{formatRelative(i.updatedAt)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function IncidentDrawer({ incident, onClose }: { incident: Incident | null; onClose: () => void }) {
  const [status, setStatus] = useState('investigating'); const [message, setMessage] = useState(''); const [pub, setPub] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (incident) { setStatus(incident.status); setMessage(''); setPub(incident.public); setErr(null); } }, [incident?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const post = useAction((v: { status: string; message: string; public: boolean }) => postIncidentUpdate(incident!.id, v), { success: 'Update posted.', invalidate: [['v2'], ['audit']], toastError: false });
  return (
    <Sheet open={!!incident} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" aria-describedby={undefined}>
        {incident && (
          <>
            <SheetHeader className="border-b pe-12">
              <SheetTitle className="text-base">{incident.title}</SheetTitle>
              <SheetDescription asChild><div className="flex flex-wrap items-center gap-2"><StatusPill s={incident.status} /><span className="text-xs">#{incident.id} · {incident.kind === 'maintenance' ? 'Maintenance' : `${IMPACT_LABEL[incident.impact]} impact`} · {names(incident)}</span></div></SheetDescription>
              <p className="text-xs text-ink-4">{incident.kind === 'maintenance' ? `Window ${formatDateTime(incident.scheduledStart)} to ${formatDateTime(incident.scheduledEnd)}` : `Started ${formatDateTime(incident.startedAt)}`}{incident.resolvedAt && <> · closed {formatDateTime(incident.resolvedAt)}</>} · {incident.public ? 'Shown in public status text' : 'Internal only'}</p>
            </SheetHeader>
            <div className="grid gap-4 p-4">
              {incident.active && (
                <form className="grid gap-3 rounded-lg border p-3" aria-label="Post an update" onSubmit={(e) => { e.preventDefault(); setErr(null); post.mutate({ status, message: message.trim(), public: pub }, { onSuccess: () => setMessage(''), onError: (x) => setErr(errorMessage(x)) }); }}>
                  <h3 className="text-sm font-semibold">Post an update</h3>
                  <div className="grid gap-1.5"><Label htmlFor="upd-status">Status</Label>
                    <Select value={status} onValueChange={setStatus}><SelectTrigger id="upd-status" size="sm" className="w-48"><SelectValue /></SelectTrigger><SelectContent>{statusesFor(incident.kind).map((s) => <SelectItem key={s} value={s}>{STATUS_LABEL[s]}</SelectItem>)}</SelectContent></Select></div>
                  <div className="grid gap-1.5"><Label htmlFor="upd-msg">Message</Label><Textarea id="upd-msg" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What changed, and what happens next" /></div>
                  <div className="flex items-center gap-2"><Checkbox className="size-6" id="upd-pub" checked={pub} onCheckedChange={(c) => setPub(c === true)} /><Label htmlFor="upd-pub" className="font-normal">Visible in the public status text</Label></div>
                  {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
                  <div className="flex justify-end"><GatedButton perm="incidents.manage" type="submit" size="sm" disabled={!message.trim() || post.isPending}>{post.isPending && <Spinner />}Post update</GatedButton></div>
                </form>
              )}
              <section className="rounded-lg border" aria-labelledby="feed-h"><h3 id="feed-h" className="border-b px-4 py-3 text-sm font-semibold">Updates</h3>
                <Timeline events={incident.updates.map((u) => ({ id: String(u.id), at: u.at, title: STATUS_LABEL[u.status] ?? u.status, detail: u.message, actor: u.author, kind: 'operator' as const }))} empty="No updates yet." />
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function CreateDialog({ open, onOpenChange, meta }: { open: boolean; onOpenChange: (o: boolean) => void; meta: IncidentsResponse }) {
  const [kind, setKind] = useState<IncidentKind>('incident'); const [title, setTitle] = useState(''); const [impact, setImpact] = useState<Impact>('minor'); const [comps, setComps] = useState<ComponentId[]>([]); const [message, setMessage] = useState(''); const [pub, setPub] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [sd, setSd] = useState(''); const [st, setSt] = useState('02:00'); const [ed, setEd] = useState(''); const [et, setEt] = useState('04:00');
  useEffect(() => { if (open) { setKind('incident'); setTitle(''); setImpact('minor'); setComps([]); setMessage(''); setPub(false); setErr(null); setSd(''); setEd(''); } }, [open]);
  const starts = sd ? `${sd}T${st}:00Z` : ''; const ends = ed ? `${ed}T${et}:00Z` : ''; const ordered = !!starts && !!ends && Date.parse(ends) > Date.parse(starts);
  const create = useAction(() => createIncident({ kind, title: title.trim(), message: message.trim(), impact: kind === 'incident' ? impact : 'none', components: comps, public: pub, ...(kind === 'maintenance' ? { scheduledStart: starts, scheduledEnd: ends } : {}) }), { success: (r) => `${kind === 'incident' ? 'Incident' : 'Maintenance'} #${r.incident.id} created.`, invalidate: [['v2'], ['audit']], toastError: false });
  const ok = title.trim() && message.trim() && comps.length > 0 && (kind === 'incident' || ordered);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form className="contents" onSubmit={(e) => { e.preventDefault(); setErr(null); create.mutate(undefined, { onSuccess: () => onOpenChange(false), onError: (x) => setErr(errorMessage(x)) }); }}>
          <DialogHeader><DialogTitle>Create incident or maintenance</DialogTitle><DialogDescription>An incident starts as Investigating; maintenance starts as Scheduled. Times are UTC.</DialogDescription></DialogHeader>
          <fieldset className="grid gap-1.5"><legend className="text-sm font-medium">Type</legend>
            <RadioGroup value={kind} onValueChange={(v) => setKind(v as IncidentKind)} className="flex gap-4">
              <div className="flex items-center gap-2"><RadioGroupItem id="k-inc" value="incident" /><Label htmlFor="k-inc" className="font-normal">Incident</Label></div>
              <div className="flex items-center gap-2"><RadioGroupItem id="k-mnt" value="maintenance" /><Label htmlFor="k-mnt" className="font-normal">Planned maintenance</Label></div>
            </RadioGroup></fieldset>
          <div className="grid gap-1.5"><Label htmlFor="inc-title">Title</Label><Input id="inc-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'incident' ? 'e.g. Delayed delivery to one provider' : 'e.g. Mail engine upgrade'} /></div>
          {kind === 'incident' && <div className="grid gap-1.5"><Label htmlFor="inc-impact">Impact</Label><Select value={impact} onValueChange={(v) => setImpact(v as Impact)}><SelectTrigger id="inc-impact" size="sm" className="w-48"><SelectValue /></SelectTrigger><SelectContent>{meta.impacts.map((i) => <SelectItem key={i} value={i}>{IMPACT_LABEL[i as Impact]}</SelectItem>)}</SelectContent></Select></div>}
          <fieldset className="grid gap-1.5"><legend className="text-sm font-medium">Affected components</legend>
            <div className="grid grid-cols-2 gap-1.5">{meta.components.map((c) => (
              <div key={c.id} className="flex items-center gap-2"><Checkbox className="size-6" id={`c-${c.id}`} checked={comps.includes(c.id)} onCheckedChange={(on) => setComps(on === true ? [...comps, c.id] : comps.filter((x) => x !== c.id))} /><Label htmlFor={`c-${c.id}`} className="font-normal">{c.label}</Label></div>))}</div></fieldset>
          {kind === 'maintenance' && <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><span className="text-sm font-medium">Starts</span><DatePicker value={sd} onChange={setSd} label="Start date" placeholder="Pick a date" /><Input type="time" value={st} onChange={(e) => setSt(e.target.value)} aria-label="Start time (UTC)" className="h-8" /></div>
            <div className="grid gap-1.5"><span className="text-sm font-medium">Ends</span><DatePicker value={ed} onChange={setEd} label="End date" min={sd || undefined} placeholder="Pick a date" /><Input type="time" value={et} onChange={(e) => setEt(e.target.value)} aria-label="End time (UTC)" className="h-8" /></div>
          </div>}
          {kind === 'maintenance' && starts && ends && !ordered && <p role="alert" className="text-xs text-bad">The end must be after the start.</p>}
          <div className="grid gap-1.5"><Label htmlFor="inc-msg">{kind === 'incident' ? 'First update' : 'What customers should expect'}</Label><Textarea id="inc-msg" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} /></div>
          <div className="flex items-center gap-2"><Checkbox className="size-6" id="inc-pub" checked={pub} onCheckedChange={(c) => setPub(c === true)} /><Label htmlFor="inc-pub" className="font-normal">Include in the public status text</Label></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={!ok || create.isPending}>{create.isPending && <Spinner />}Create</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
