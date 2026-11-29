import { ChevronLeft, ChevronRight, MapPin, Menu, Plus, RotateCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  addDays, dateKey, durationMinutes, layoutLanes, sameDay, startOfWeek, timeKey, toDuration, userTimeZone, utcToZoned, zonedToUtc,
} from './calendarTime';
import type { CalEvent, JmapClient } from './jmap';
import { cn } from '@/lib/utils';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

const HOUR = 48; // px per hour
const GUTTER = 56; // px, hour label column
const err = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

interface Placed { ev: CalEvent; start: Date; end: Date }
interface Draft { id?: string; title: string; date: string; from: string; to: string; location: string; description: string; calendarId: string }

function place(ev: CalEvent): Placed {
  const start = ev.timeZone ? zonedToUtc(ev.start, ev.timeZone) : new Date(ev.start);
  return { ev, start, end: new Date(start.getTime() + durationMinutes(ev.duration) * 60000) };
}
const fmtRange = (a: Date, b: Date) => {
  const sameMonth = a.getMonth() === b.getMonth();
  const left = a.toLocaleDateString([], { day: 'numeric', ...(sameMonth ? {} : { month: 'short' }) });
  return `${left} – ${b.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
};
const hm = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

function EventDialog({ draft, onSave, onDelete, onClose }: {
  draft: Draft; onSave: (d: Draft) => Promise<void>; onDelete?: () => Promise<void>; onClose: () => void;
}) {
  const [d, setD] = useState(draft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!d.title.trim()) { setError('Give the event a title.'); return; }
    if (d.to <= d.from) { setError('The end time must be after the start time.'); return; }
    setBusy(true); setError(null);
    try { await onSave(d); } catch (x) { setError(err(x)); setBusy(false); }
  };
  const del = async () => {
    if (!onDelete) return;
    setBusy(true); setError(null);
    try { await onDelete(); } catch (x) { setError(err(x)); setBusy(false); }
  };
  return (
    <>
      <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
        <DialogContent data-cal="event-dialog" className="sm:max-w-lg">
          <form onSubmit={submit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle className="text-base font-medium tracking-[-0.02em]">{d.id ? 'Edit event' : 'New event'}</DialogTitle>
              <DialogDescription className="sr-only">Title, date, times, location and notes for this event.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="ev-title">Title</Label>
              <Input id="ev-title" value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder="Board meeting" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.4fr_1fr_1fr]">
              <div className="grid gap-1.5">
                <Label htmlFor="ev-date">Date</Label>
                <Input id="ev-date" type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} required />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ev-from">Starts</Label>
                <Input id="ev-from" type="time" step={900} value={d.from} onChange={(e) => setD({ ...d, from: e.target.value })} required />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ev-to">Ends</Label>
                <Input id="ev-to" type="time" step={900} value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} required />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ev-loc">Location</Label>
              <Input id="ev-loc" value={d.location} onChange={(e) => setD({ ...d, location: e.target.value })} placeholder="Office, room or meeting link" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ev-desc">Notes</Label>
              <Textarea id="ev-desc" rows={3} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
            </div>
            <p className="text-xs text-muted-foreground">Times are in {userTimeZone().replace('_', ' ')}.</p>
            {error && <p role="alert" className="rounded-md border border-destructive/40 bg-muted px-3 py-2 text-sm text-destructive">{error}</p>}
            <DialogFooter className="sm:items-center">
              {onDelete && (
                <Button type="button" variant="ghost" data-cal="delete" className="text-destructive hover:text-destructive sm:mr-auto" onClick={() => setConfirm(true)} disabled={busy}>
                  <Trash2 aria-hidden="true" /> Delete
                </Button>
              )}
              <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
              <Button type="submit" data-cal="save" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this event?</AlertDialogTitle>
            <AlertDialogDescription>“{d.title || 'Untitled'}” will be removed from your calendar.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" data-cal="confirm-delete" onClick={() => void del()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

interface Props { client: JmapClient; onOpenNav: () => void }

export function Calendar({ client, onOpenNav }: Props) {
  const [anchor, setAnchor] = useState(() => new Date());
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 860px)').matches);
  const [events, setEvents] = useState<CalEvent[] | null>(null);
  const [calendarId, setCalendarId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [now, setNow] = useState(() => new Date());
  const scroller = useRef<HTMLDivElement>(null);
  const tz = userTimeZone();

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 860px)');
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);

  const days = useMemo(() => {
    if (phone) { const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()); return [d]; }
    const s = startOfWeek(anchor);
    return Array.from({ length: 7 }, (_, i) => addDays(s, i));
  }, [anchor, phone]);
  const first = days[0]!, last = days[days.length - 1]!;

  const load = useCallback(async () => {
    setError(null);
    try {
      if (!calendarId) {
        const cals = await client.calendars();
        setCalendarId((cals.find((c) => c.isDefault) ?? cals[0])?.id ?? null);
      }
      const after = new Date(first.getTime() - 86400000).toISOString().slice(0, 19) + 'Z';
      const before = addDays(last, 2).toISOString().slice(0, 19) + 'Z';
      setEvents(await client.events(after, before));
    } catch (e) { setError(err(e)); }
  }, [client, calendarId, first, last]);
  useEffect(() => { setEvents(null); void load(); }, [load]);

  // Start the day view around 07:30 rather than midnight.
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = HOUR * 7.5; }, [phone, error]);

  const placed = useMemo(() => (events ?? []).map(place), [events]);
  const perDay = useMemo(() => days.map((day) => {
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    const items = placed.filter((p) => !p.ev.showWithoutTime && p.end.getTime() > dayStart && p.start.getTime() < dayStart + 86400000)
      .map((p) => ({ ...p, start: Math.max(0, (p.start.getTime() - dayStart) / 60000), end: Math.min(1440, (p.end.getTime() - dayStart) / 60000), s: p.start, e: p.end }));
    return layoutLanes(items);
  }), [days, placed]);
  const allDay = useMemo(() => days.map((day) => placed.filter((p) => p.ev.showWithoutTime && sameDay(new Date(p.ev.start), day))), [days, placed]);

  const openNew = (day: Date, minutes = 9 * 60) => {
    const m = Math.round(minutes / 30) * 30;
    const s = new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(m / 60), m % 60);
    const e = new Date(s.getTime() + 3600000);
    setDraft({ title: '', date: dateKey(s), from: timeKey(s), to: timeKey(e), location: '', description: '', calendarId: calendarId ?? '' });
  };
  const openEdit = (p: Placed) => {
    const s = new Date(utcToZoned(p.start, tz)), e = new Date(utcToZoned(p.end, tz));
    setDraft({ id: p.ev.id, title: p.ev.title ?? '', date: dateKey(s), from: timeKey(s), to: timeKey(e), location: p.ev.location ?? '', description: p.ev.description ?? '', calendarId: Object.keys(p.ev.calendarIds)[0] ?? calendarId ?? '' });
  };
  const save = async (d: Draft) => {
    const [fh, fm] = d.from.split(':').map(Number), [th, tm] = d.to.split(':').map(Number);
    const mins = (th! * 60 + tm!) - (fh! * 60 + fm!);
    await client.saveEvent({
      id: d.id, calendarIds: { [d.calendarId]: true }, title: d.title.trim(), start: `${d.date}T${d.from}:00`, timeZone: tz,
      duration: toDuration(mins), location: d.location.trim() || null, description: d.description.trim() || null,
    });
    setDraft(null);
    await load();
  };
  const remove = async () => { if (!draft?.id) return; await client.deleteEvent(draft.id); setDraft(null); await load(); };

  const step = phone ? 1 : 7;
  const label = phone ? first.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) : fmtRange(first, last);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const cols = { gridTemplateColumns: `${GUTTER}px repeat(${days.length}, minmax(0,1fr))` };

  return (
    <section className="flex h-full min-h-0 min-w-0 flex-col bg-background" aria-label="Calendar" data-cal="root">
      <header className="flex h-[52px] shrink-0 items-center gap-2 px-4" data-cal="head">
        {phone && <Button variant="ghost" size="icon" onClick={onOpenNav} aria-label="Open navigation"><Menu aria-hidden="true" /></Button>}
        {!phone && <h1 className="mr-2 text-xl font-medium tracking-[-0.02em]">Calendar</h1>}
        <Button variant="outline" onClick={() => setAnchor(new Date())}>Today</Button>
        <Button variant="ghost" size="icon" onClick={() => setAnchor(addDays(anchor, -step))} aria-label={phone ? 'Previous day' : 'Previous week'}><ChevronLeft aria-hidden="true" /></Button>
        <Button variant="ghost" size="icon" onClick={() => setAnchor(addDays(anchor, step))} aria-label={phone ? 'Next day' : 'Next week'}><ChevronRight aria-hidden="true" /></Button>
        <span className="min-w-0 flex-1 truncate text-sm font-medium" aria-live="polite">{label}</span>
        <Button data-cal="new" aria-label="New event" onClick={() => openNew(sameDay(new Date(), first) || !phone ? new Date() : first, new Date().getHours() * 60 + 60)}>
          <Plus aria-hidden="true" /> <span className="hidden sm:inline">New event</span>
        </Button>
      </header>
      <Separator />

      {error ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center" role="alert">
          <b className="font-medium">Couldn’t load your calendar</b>
          <span className="text-sm text-muted-foreground">{error}</span>
          <Button variant="outline" onClick={() => void load()}><RotateCw aria-hidden="true" /> Try again</Button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="grid shrink-0 border-b border-border" style={cols}>
            <span />
            {days.map((d, i) => {
              const today = sameDay(d, now);
              return (
                <div key={i} data-cal="day-head" className="flex min-w-0 flex-col items-start gap-1 border-l border-border px-2.5 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs uppercase tracking-[0.08em] text-muted-foreground">{d.toLocaleDateString([], { weekday: 'short' })}</span>
                    <b aria-current={today ? 'date' : undefined} className={cn('flex size-7 items-center justify-center rounded-full text-sm font-medium', today && 'bg-foreground text-background')}>{d.getDate()}</b>
                  </div>
                  {allDay[i]!.map((p) => (
                    <button key={p.ev.id} onClick={() => openEdit(p)} className="w-full truncate rounded-sm border border-l-2 border-border border-l-foreground bg-card px-1.5 py-0.5 text-left text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {p.ev.title || '(no title)'}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-2 focus-visible:outline-ring" ref={scroller} tabIndex={0} role="region" aria-label="Week schedule">
            <div className="relative grid" style={{ ...cols, height: HOUR * 24 }}>
              <div className="relative">
                {Array.from({ length: 24 }, (_, h) => (
                  <span key={h} className="absolute right-2 -translate-y-1/2 font-mono text-xs text-muted-foreground" style={{ top: h * HOUR }}>{h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}</span>
                ))}
              </div>
              {days.map((d, i) => (
                <div key={i} className="relative cursor-pointer border-l border-border hover:bg-muted/40"
                  onClick={(e) => { if (e.target !== e.currentTarget) return; openNew(d, (e.nativeEvent.offsetY / HOUR) * 60); }}>
                  {Array.from({ length: 24 }, (_, h) => (
                    <span key={h} aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t border-border" style={{ top: h * HOUR }} />
                  ))}
                  {events === null && i === 0 && <div className="pointer-events-none absolute left-2 top-2 flex w-1/2 flex-col gap-2" role="status" aria-label="Loading events"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div>}
                  {perDay[i]!.map((p) => {
                    const compact = p.end - p.start < 60; // under an hour there's no room for two lines
                    return (
                      <button key={p.ev.id} data-cal="event" onClick={() => openEdit({ ev: p.ev, start: p.s, end: p.e })} title={`${p.ev.title ?? ''} · ${hm(p.s)}–${hm(p.e)}`}
                        className={cn('absolute flex overflow-hidden rounded-sm border border-l-2 border-border border-l-foreground bg-card text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                          compact ? 'flex-row items-center gap-1.5 px-1.5' : 'flex-col gap-px px-2 py-1')}
                        style={{ top: (p.start / 60) * HOUR, height: Math.max(22, ((p.end - p.start) / 60) * HOUR - 2), left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`, width: `calc(${100 / p.lanes}% - 4px)` }}>
                        <b className={cn('truncate font-medium text-foreground', compact ? 'min-w-0 flex-1 text-xs' : 'w-full text-[13px] leading-snug')}>{p.ev.title || '(no title)'}</b>
                        {compact && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{hm(p.s)}</span>}
                        {!compact && (
                          <span className="flex w-full items-center gap-1 truncate text-xs text-muted-foreground">
                            {hm(p.s)}–{hm(p.e)}{p.ev.location ? <> · <MapPin className="size-3 shrink-0" aria-hidden="true" /> <span className="truncate">{p.ev.location}</span></> : null}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {sameDay(d, now) && (
                    <span className="pointer-events-none absolute inset-x-0 z-10 h-px bg-foreground" style={{ top: (nowMin / 60) * HOUR }} aria-hidden="true">
                      <span className="absolute -left-1 -top-[3px] size-[7px] rounded-full bg-foreground" />
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {draft && <EventDialog draft={draft} onSave={save} onDelete={draft.id ? remove : undefined} onClose={() => setDraft(null)} />}
    </section>
  );
}
