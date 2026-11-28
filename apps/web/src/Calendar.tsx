import { ChevronLeft, ChevronRight, MapPin, Menu, Plus, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  addDays, dateKey, durationMinutes, layoutLanes, sameDay, startOfWeek, timeKey, toDuration, userTimeZone, utcToZoned, zonedToUtc,
} from './calendarTime';
import type { CalEvent, JmapClient } from './jmap';
import { useFocusTrap } from './useFocusTrap';

const HOUR = 48; // px per hour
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
  const trap = useFocusTrap<HTMLFormElement>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!d.title.trim()) { setError('Give the event a title.'); return; }
    if (d.to <= d.from) { setError('The end time must be after the start time.'); return; }
    setBusy(true); setError(null);
    try { await onSave(d); } catch (x) { setError(err(x)); setBusy(false); }
  };
  const del = async () => {
    if (!onDelete || !window.confirm('Delete this event?')) return;
    setBusy(true);
    try { await onDelete(); } catch (x) { setError(err(x)); setBusy(false); }
  };
  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form ref={trap} className="dialog event-dialog" onSubmit={submit} role="dialog" aria-modal="true" aria-label={d.id ? 'Edit event' : 'New event'} onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}>
        <div className="dialog-top">
          <h2>{d.id ? 'Edit event' : 'New event'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="sfield"><label htmlFor="ev-title">Title</label><input id="ev-title" autoFocus value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder="Board meeting" /></div>
        <div className="sfield-row">
          <div className="sfield"><label htmlFor="ev-date">Date</label><input id="ev-date" type="date" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} required /></div>
          <div className="sfield"><label htmlFor="ev-from">Starts</label><input id="ev-from" type="time" step={900} value={d.from} onChange={(e) => setD({ ...d, from: e.target.value })} required /></div>
          <div className="sfield"><label htmlFor="ev-to">Ends</label><input id="ev-to" type="time" step={900} value={d.to} onChange={(e) => setD({ ...d, to: e.target.value })} required /></div>
        </div>
        <div className="sfield"><label htmlFor="ev-loc">Location</label><input id="ev-loc" value={d.location} onChange={(e) => setD({ ...d, location: e.target.value })} placeholder="Ministry of ICT, Kigali · or a meeting link" /></div>
        <div className="sfield"><label htmlFor="ev-desc">Notes</label><textarea id="ev-desc" rows={3} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} /></div>
        <p className="muted small">Times are in {userTimeZone().replace('_', ' ')}.</p>
        {error && <div className="settings-error" role="alert">{error}</div>}
        <div className="dialog-actions">
          {onDelete && <button type="button" className="text-btn danger-text" onClick={() => void del()} disabled={busy}><Trash2 size={14} /> Delete</button>}
          <button type="button" className="text-btn end" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="send-btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </div>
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

  // Start the day view around 8:00 rather than midnight.
  useLayoutEffect(() => { if (scroller.current) scroller.current.scrollTop = HOUR * 7.5; }, [phone]);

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

  return (
    <section className="cal" aria-label="Calendar">
      <header className="list-head cal-head">
        <button className="icon-btn only-phone" onClick={onOpenNav} aria-label="Open navigation"><Menu size={18} /></button>
        <h1>Calendar</h1>
        <div className="cal-nav">
          <button className="text-btn strong" onClick={() => setAnchor(new Date())}>Today</button>
          <button className="icon-btn" onClick={() => setAnchor(addDays(anchor, -step))} aria-label={phone ? 'Previous day' : 'Previous week'}><ChevronLeft size={16} /></button>
          <button className="icon-btn" onClick={() => setAnchor(addDays(anchor, step))} aria-label={phone ? 'Next day' : 'Next week'}><ChevronRight size={16} /></button>
          <span className="cal-range" aria-live="polite">{label}</span>
        </div>
        <button className="send-btn with-icon" onClick={() => openNew(sameDay(new Date(), first) || !phone ? new Date() : first, new Date().getHours() * 60 + 60)}><Plus size={15} /> <span className="hide-phone">New event</span></button>
      </header>

      {error ? (
        <div className="state"><b>Couldn’t load your calendar</b><span>{error}</span><button className="text-btn" onClick={() => void load()}>Try again</button></div>
      ) : (
        <div className="cal-grid-wrap">
          <div className="cal-days" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))` }}>
            <span />
            {days.map((d, i) => (
              <div key={i} className={`cal-day-head${sameDay(d, now) ? ' today' : ''}`}>
                <span>{d.toLocaleDateString([], { weekday: 'short' })}</span><b>{d.getDate()}</b>
                {allDay[i]!.map((p) => <button key={p.ev.id} className="allday" onClick={() => openEdit(p)}>{p.ev.title || '(no title)'}</button>)}
              </div>
            ))}
          </div>
          <div className="cal-scroll" ref={scroller}>
            <div className="cal-body" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))`, height: HOUR * 24 }}>
              <div className="cal-gutter">{Array.from({ length: 24 }, (_, h) => <span key={h} style={{ top: h * HOUR }}>{h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}</span>)}</div>
              {days.map((d, i) => (
                <div key={i} className="cal-col" role="button" tabIndex={-1} aria-label={`Create event on ${d.toDateString()}`}
                  onClick={(e) => { if (e.target !== e.currentTarget) return; const y = e.nativeEvent.offsetY; openNew(d, (y / HOUR) * 60); }}>
                  {events === null && i === 0 && <span className="cal-loading">Loading…</span>}
                  {perDay[i]!.map((p) => (
                    <button key={p.ev.id} className={`ev${p.end - p.start < 45 ? ' compact' : ''}`} onClick={() => openEdit({ ev: p.ev, start: p.s, end: p.e })} title={`${p.ev.title ?? ''} · ${hm(p.s)}–${hm(p.e)}`}
                      style={{ top: (p.start / 60) * HOUR, height: Math.max(22, ((p.end - p.start) / 60) * HOUR - 2), left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`, width: `calc(${100 / p.lanes}% - 4px)` }}>
                      <b>{p.ev.title || '(no title)'}</b>
                      <span>{hm(p.s)}–{hm(p.e)}{p.ev.location ? <> · <MapPin size={10} /> {p.ev.location}</> : null}</span>
                    </button>
                  ))}
                  {sameDay(d, now) && <span className="now-line" style={{ top: (nowMin / 60) * HOUR }} aria-hidden="true" />}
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
