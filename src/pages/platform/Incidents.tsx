import { useEffect, useState } from 'react';
import { CalendarClock, Plus } from 'lucide-react';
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
import { COMPONENTS, INCIDENT_STATUS_LABEL, MAINT_STATUS_LABEL, SEVERITY_LABEL, createIncident, isActive, isRecent, postIncidentUpdate, scheduleMaintenance, useIncidents, type Incident, type IncidentSeverity, type IncidentStatus, type Maintenance } from '@/lib/api/v2/incidents';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useUrlState } from '@/lib/use-url-state';

const TONE: Record<IncidentStatus, Tone> = { investigating: 'bad', identified: 'warn', monitoring: 'brand', resolved: 'ok' };
const StatusPill = ({ s }: { s: IncidentStatus }) => <Pill tone={TONE[s]}>{INCIDENT_STATUS_LABEL[s]}</Pill>;
const TABS = ['active', 'history', 'maintenance'] as const; type Tab = (typeof TABS)[number];

export default function Incidents() {
  const { get, set } = useUrlState();
  const q = useIncidents();
  const tab: Tab = (TABS as readonly string[]).includes(get('tab')) ? (get('tab') as Tab) : 'active';
  const [creating, setCreating] = useState(false); const [scheduling, setScheduling] = useState(false);
  const openId = get('id');
  return (
    <>
      <PageHeader title="Incidents & maintenance" description="What is wrong right now, what was wrong recently, and planned work. A public status page is planned."
        actions={<>
          <GatedButton perm="incident.manage" size="sm" variant="outline" onClick={() => setScheduling(true)}><CalendarClock />Schedule maintenance</GatedButton>
          <GatedButton perm="incident.manage" size="sm" onClick={() => setCreating(true)}><Plus />Create incident</GatedButton>
        </>} />
      <V2State q={q} what="Incidents and maintenance">
        {(d) => {
          const active = d.incidents.filter(isActive); const history = d.incidents.filter((i) => isRecent(i));
          const upcoming = d.maintenance.filter((m) => m.status !== 'completed');
          return (
            <Tabs value={tab} onValueChange={(v) => set({ tab: v === 'active' ? null : v, id: null })} className="gap-4">
              <TabsList variant="line" aria-label="Incident views">
                <TabsTrigger value="active">Active<span className="tnum ms-1.5 text-xs opacity-70">{active.length}</span></TabsTrigger>
                <TabsTrigger value="history">History (30 days)<span className="tnum ms-1.5 text-xs opacity-70">{history.length}</span></TabsTrigger>
                <TabsTrigger value="maintenance">Maintenance<span className="tnum ms-1.5 text-xs opacity-70">{upcoming.length}</span></TabsTrigger>
              </TabsList>
              <TabsContent value={tab} className="rounded-lg border bg-card">
                {tab === 'maintenance' ? <MaintenanceTable rows={d.maintenance} />
                  : <IncidentTable rows={tab === 'active' ? active : history} empty={tab === 'active' ? <EmptyState title="No active incidents" body="Everything is working. Incidents you create or that are raised automatically appear here." /> : <EmptyState title="No incidents in the last 30 days" />} onOpen={(id) => set({ id }, { replace: false })} openId={openId} />}
              </TabsContent>
              <IncidentDrawer incident={d.incidents.find((i) => i.id === openId) ?? null} onClose={() => set({ id: null }, { replace: false })} />
            </Tabs>
          );
        }}
      </V2State>
      <CreateIncident open={creating} onOpenChange={setCreating} />
      <ScheduleMaintenance open={scheduling} onOpenChange={setScheduling} />
    </>
  );
}

function IncidentTable({ rows, empty, onOpen, openId }: { rows: Incident[]; empty: React.ReactNode; onOpen: (id: string) => void; openId: string }) {
  if (!rows.length) return <>{empty}</>;
  return (
    <Table>
      <caption className="sr-only">Incidents</caption>
      <TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Title</TableHead><TableHead>Type</TableHead><TableHead>Affected</TableHead><TableHead>Status</TableHead><TableHead>Started</TableHead><TableHead>Last update</TableHead></TableRow></TableHeader>
      <TableBody>
        {rows.map((i) => (
          <TableRow key={i.id} data-row={i.id} className="cursor-pointer" data-state={openId === i.id ? 'selected' : undefined} onClick={() => onOpen(i.id)}>
            <TableCell className="font-mono text-xs">{i.id}</TableCell>
            <TableCell className="max-w-96 whitespace-normal"><button type="button" className="text-start font-medium hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(i.id); }} aria-label={`Open incident ${i.id}: ${i.title}`}>{i.title}</button></TableCell>
            <TableCell className="text-ink-2">{SEVERITY_LABEL[i.severity]}</TableCell>
            <TableCell className="max-w-56 whitespace-normal text-ink-2">{i.components.join(', ')}</TableCell>
            <TableCell><StatusPill s={i.status} /></TableCell>
            <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(i.startedAt)}>{formatRelative(i.startedAt)}</TableCell>
            <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(i.updatedAt)}>{formatRelative(i.updatedAt)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const MAINT_TONE = { scheduled: 'brand', in_progress: 'warn', completed: 'neutral' } as const;
function MaintenanceTable({ rows }: { rows: Maintenance[] }) {
  if (!rows.length) return <EmptyState title="No planned maintenance" body="Scheduled work shows here before it starts." />;
  return (
    <Table>
      <caption className="sr-only">Planned maintenance</caption>
      <TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Work</TableHead><TableHead>Affected</TableHead><TableHead>Status</TableHead><TableHead>Starts</TableHead><TableHead>Ends</TableHead></TableRow></TableHeader>
      <TableBody>
        {rows.map((m) => (
          <TableRow key={m.id} data-row={m.id}>
            <TableCell className="font-mono text-xs">{m.id}</TableCell>
            <TableCell className="max-w-96 whitespace-normal"><span className="font-medium">{m.title}</span>{m.note && <span className="block text-xs text-ink-4">{m.note}</span>}</TableCell>
            <TableCell className="text-ink-2">{m.components.join(', ')}</TableCell>
            <TableCell><Pill tone={MAINT_TONE[m.status]}>{MAINT_STATUS_LABEL[m.status]}</Pill></TableCell>
            <TableCell className="whitespace-nowrap text-ink-2">{formatDateTime(m.startsAt)}</TableCell>
            <TableCell className="whitespace-nowrap text-ink-2">{formatDateTime(m.endsAt)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function IncidentDrawer({ incident, onClose }: { incident: Incident | null; onClose: () => void }) {
  const [status, setStatus] = useState<IncidentStatus>('investigating'); const [message, setMessage] = useState(''); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (incident) { setStatus(incident.status === 'resolved' ? 'resolved' : incident.status); setMessage(''); setErr(null); } }, [incident?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const post = useAction((v: { status: IncidentStatus; message: string }) => postIncidentUpdate(incident!.id, v), { success: 'Update posted.', invalidate: [['v2'], ['audit']], toastError: false });
  return (
    <Sheet open={!!incident} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" aria-describedby={undefined}>
        {incident && (
          <>
            <SheetHeader className="border-b pe-12">
              <SheetTitle className="text-base">{incident.title}</SheetTitle>
              <SheetDescription asChild><div className="flex flex-wrap items-center gap-2"><StatusPill s={incident.status} /><span className="text-xs"><span className="font-mono">{incident.id}</span> · {SEVERITY_LABEL[incident.severity]} · {incident.components.join(', ')}</span></div></SheetDescription>
              <p className="text-xs text-ink-4">Started {formatDateTime(incident.startedAt)}{incident.resolvedAt && <> · resolved {formatDateTime(incident.resolvedAt)}</>}</p>
            </SheetHeader>
            <div className="grid gap-4 p-4">
              {incident.status !== 'resolved' && (
                <form className="grid gap-3 rounded-lg border p-3" aria-label="Post an update" onSubmit={(e) => { e.preventDefault(); setErr(null); post.mutate({ status, message: message.trim() }, { onSuccess: () => setMessage(''), onError: (x) => setErr(errorMessage(x)) }); }}>
                  <h3 className="text-sm font-semibold">Post an update</h3>
                  <div className="grid gap-1.5"><Label htmlFor="upd-status">Status</Label>
                    <Select value={status} onValueChange={(v) => setStatus(v as IncidentStatus)}><SelectTrigger id="upd-status" size="sm" className="w-48"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(INCIDENT_STATUS_LABEL) as IncidentStatus[]).map((s) => <SelectItem key={s} value={s}>{INCIDENT_STATUS_LABEL[s]}</SelectItem>)}</SelectContent></Select></div>
                  <div className="grid gap-1.5"><Label htmlFor="upd-msg">Message</Label><Textarea id="upd-msg" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What changed, and what happens next" /></div>
                  {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
                  <div className="flex justify-end"><GatedButton perm="incident.manage" type="submit" size="sm" disabled={!message.trim() || post.isPending}>{post.isPending && <Spinner />}Post update</GatedButton></div>
                </form>
              )}
              <section className="rounded-lg border" aria-labelledby="feed-h"><h3 id="feed-h" className="border-b px-4 py-3 text-sm font-semibold">Updates</h3>
                <Timeline events={incident.updates.map((u, i) => ({ id: String(i), at: u.at, title: INCIDENT_STATUS_LABEL[u.status], detail: u.message, actor: u.by, kind: 'operator' as const }))} empty="No updates yet." />
              </section>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function ComponentPicker({ value, onChange, idp }: { value: string[]; onChange: (v: string[]) => void; idp: string }) {
  return (
    <fieldset className="grid gap-1.5"><legend className="text-sm font-medium">Affected components</legend>
      <div className="grid grid-cols-2 gap-1.5">{COMPONENTS.map((c) => (
        <div key={c} className="flex items-center gap-2"><Checkbox className="size-6" id={`${idp}-${c}`} checked={value.includes(c)} onCheckedChange={(on) => onChange(on === true ? [...value, c] : value.filter((x) => x !== c))} /><Label htmlFor={`${idp}-${c}`} className="font-normal">{c}</Label></div>
      ))}</div>
    </fieldset>
  );
}

function CreateIncident({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [title, setTitle] = useState(''); const [severity, setSeverity] = useState<IncidentSeverity>('incident'); const [components, setComponents] = useState<string[]>([]); const [message, setMessage] = useState(''); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setTitle(''); setSeverity('incident'); setComponents([]); setMessage(''); setErr(null); } }, [open]);
  const create = useAction(() => createIncident({ title: title.trim(), severity, components, message: message.trim() }), { success: (i) => `Incident ${i.id} created.`, invalidate: [['v2'], ['audit']], toastError: false });
  const ok = title.trim() && message.trim() && components.length > 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form className="contents" onSubmit={(e) => { e.preventDefault(); setErr(null); create.mutate(undefined, { onSuccess: () => onOpenChange(false), onError: (x) => setErr(errorMessage(x)) }); }}>
          <DialogHeader><DialogTitle>Create incident</DialogTitle><DialogDescription>Starts as Investigating. Post updates as you learn more.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="inc-title">Title</Label><Input id="inc-title" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Delayed delivery of outbound mail" /></div>
          <fieldset className="grid gap-1.5"><legend className="text-sm font-medium">Type</legend>
            <RadioGroup value={severity} onValueChange={(v) => setSeverity(v as IncidentSeverity)} className="gap-2">
              <div className="flex items-start gap-2"><RadioGroupItem id="sev-incident" value="incident" className="mt-0.5" /><Label htmlFor="sev-incident" className="font-normal">Incident: a service or major function is unavailable</Label></div>
              <div className="flex items-start gap-2"><RadioGroupItem id="sev-advisory" value="advisory" className="mt-0.5" /><Label htmlFor="sev-advisory" className="font-normal">Advisory: some people are affected, the service is still available</Label></div>
            </RadioGroup></fieldset>
          <ComponentPicker value={components} onChange={setComponents} idp="inc" />
          <div className="grid gap-1.5"><Label htmlFor="inc-msg">First update</Label><Textarea id="inc-msg" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What we know so far" /></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={!ok || create.isPending}>{create.isPending && <Spinner />}Create incident</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ScheduleMaintenance({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [title, setTitle] = useState(''); const [components, setComponents] = useState<string[]>([]); const [note, setNote] = useState(''); const [err, setErr] = useState<string | null>(null);
  const [sd, setSd] = useState(''); const [st, setSt] = useState('02:00'); const [ed, setEd] = useState(''); const [et, setEt] = useState('04:00');
  useEffect(() => { if (open) { setTitle(''); setComponents([]); setNote(''); setErr(null); setSd(''); setEd(''); setSt('02:00'); setEt('04:00'); } }, [open]);
  const starts = sd && st ? `${sd}T${st}:00Z` : ''; const ends = ed && et ? `${ed}T${et}:00Z` : '';
  const ordered = !!starts && !!ends && Date.parse(ends) > Date.parse(starts);
  const create = useAction(() => scheduleMaintenance({ title: title.trim(), components, startsAt: starts, endsAt: ends, note: note.trim() }), { success: 'Maintenance scheduled.', invalidate: [['v2'], ['audit']], toastError: false });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form className="contents" onSubmit={(e) => { e.preventDefault(); setErr(null); create.mutate(undefined, { onSuccess: () => onOpenChange(false), onError: (x) => setErr(errorMessage(x)) }); }}>
          <DialogHeader><DialogTitle>Schedule maintenance</DialogTitle><DialogDescription>Times are UTC.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="mnt-title">What is being done</Label><Input id="mnt-title" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Mail engine upgrade" /></div>
          <ComponentPicker value={components} onChange={setComponents} idp="mnt" />
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5"><span className="text-sm font-medium">Starts</span><DatePicker value={sd} onChange={setSd} label="Start date" placeholder="Pick a date" /><Input type="time" value={st} onChange={(e) => setSt(e.target.value)} aria-label="Start time" className="h-8" /></div>
            <div className="grid gap-1.5"><span className="text-sm font-medium">Ends</span><DatePicker value={ed} onChange={setEd} label="End date" min={sd || undefined} placeholder="Pick a date" /><Input type="time" value={et} onChange={(e) => setEt(e.target.value)} aria-label="End time" className="h-8" /></div>
          </div>
          {starts && ends && !ordered && <p role="alert" className="text-xs text-bad">The end must be after the start.</p>}
          <div className="grid gap-1.5"><Label htmlFor="mnt-note">Note for customers (optional)</Label><Textarea id="mnt-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={!title.trim() || components.length === 0 || !ordered || create.isPending}>{create.isPending && <Spinner />}Schedule</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
