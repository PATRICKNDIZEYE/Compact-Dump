import { weekStart } from './lib/timeFormat';
// Time helpers for JSCalendar events (RFC 8984): local start + IANA time zone + ISO 8601 duration.

/** Minutes the zone is ahead of UTC at a given instant. */
export function tzOffsetMinutes(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** "2026-11-30T09:00:00" in `tz` → the UTC instant. */
export function zonedToUtc(local: string, tz: string): Date {
  const guess = Date.parse(`${local.length === 16 ? `${local}:00` : local}Z`);
  const first = tzOffsetMinutes(new Date(guess), tz);
  const second = tzOffsetMinutes(new Date(guess - first * 60000), tz); // settle across DST edges
  return new Date(guess - second * 60000);
}

/** UTC instant → "YYYY-MM-DDTHH:mm:ss" wall-clock in `tz`. */
export function utcToZoned(at: Date, tz: string): string {
  const d = new Date(at.getTime() + tzOffsetMinutes(at, tz) * 60000);
  return d.toISOString().slice(0, 19);
}

/** ISO 8601 duration (P1DT2H30M) → minutes. */
export function durationMinutes(iso?: string | null): number {
  if (!iso) return 60;
  const m = iso.match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 60;
  const [, w, d, h, min] = m;
  return (Number(w ?? 0) * 7 + Number(d ?? 0)) * 1440 + Number(h ?? 0) * 60 + Number(min ?? 0);
}

/** Minutes → ISO 8601 duration. */
export function toDuration(min: number): string {
  const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = min % 60;
  return `P${d ? `${d}D` : ''}${h || m ? 'T' : ''}${h ? `${h}H` : ''}${m ? `${m}M` : ''}` || 'PT0M';
}

export const userTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** 00:00 on the first day of the week containing `d` (local); Monday unless Settings › Appearance says otherwise. */
export function startOfWeek(d: Date, first: number = weekStart()): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() - first + 7) % 7;
  x.setDate(x.getDate() - dow);
  return x;
}
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeKey = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Assign side-by-side lanes to overlapping events in one day. */
export function layoutLanes<T extends { start: number; end: number }>(items: T[]): (T & { lane: number; lanes: number })[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: (T & { lane: number; lanes: number })[] = [];
  let group: (T & { lane: number; lanes: number })[] = [];
  let groupEnd = -Infinity;
  const flush = () => { const n = Math.max(1, ...group.map((g) => g.lane + 1)); group.forEach((g) => (g.lanes = n)); out.push(...group); group = []; };
  for (const it of sorted) {
    if (it.start >= groupEnd && group.length) flush();
    const used = new Set(group.filter((g) => g.end > it.start).map((g) => g.lane));
    let lane = 0; while (used.has(lane)) lane++;
    group.push({ ...it, lane, lanes: 1 });
    groupEnd = Math.max(groupEnd, it.end);
  }
  if (group.length) flush();
  return out;
}

/* ---------------- calendar grid helpers ---------------- */

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);
export const minutesOfDay = (d: Date) => d.getHours() * 60 + d.getMinutes();
export const daysBetween = (a: Date, b: Date) => Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000);

/** ISO 8601 week number (weeks start Monday; week 1 holds the first Thursday). */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7);
}

/** The 6×7 (or 5×7) block of days a month view shows, starting on the chosen first weekday. */
export function monthMatrix(anchor: Date, fixedSix = false): Date[] {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = startOfWeek(first);
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const weeks = fixedSix ? 6 : Math.ceil((daysBetween(start, last) + 1) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
}

/** Round minutes to a step (default 15). */
export const snap = (min: number, step = 15) => Math.round(min / step) * step;

/* ---------------- recurrence (JSCalendar RecurrenceRule, RFC 8984 §4.3.3) ---------------- */

export type DayCode = 'mo' | 'tu' | 'we' | 'th' | 'fr' | 'sa' | 'su';
/** Index = JS getUTCDay(). */
export const DAY_CODES: DayCode[] = ['su', 'mo', 'tu', 'we', 'th', 'fr', 'sa'];
export interface NDay { '@type'?: 'NDay'; day: DayCode; nthOfPeriod?: number }
export interface RRule {
  '@type'?: 'RecurrenceRule';
  frequency: 'yearly' | 'monthly' | 'weekly' | 'daily' | 'hourly' | 'minutely' | 'secondly';
  interval?: number;
  firstDayOfWeek?: DayCode;
  byDay?: NDay[];
  byMonthDay?: number[];
  count?: number;
  until?: string;
}

const DAY = 86400000;
/** Wall-clock "YYYY-MM-DDTHH:mm:ss" as a naive millisecond count (UTC arithmetic, no zone). */
export const naive = (s: string) => Date.parse(`${s.length === 10 ? `${s}T00:00:00` : s.length === 16 ? `${s}:00` : s.slice(0, 19)}Z`);
export const fromNaive = (ms: number) => new Date(ms).toISOString().slice(0, 19);

/**
 * Wall-clock starts of every occurrence of `rule` (anchored at `start`) that fall in [from, to).
 * All values are wall-clock strings in the event's own zone. COUNT is counted from the first
 * occurrence, not from the window, so windows in the middle of a series stay correct.
 */
export function expandRule(start: string, rule: RRule, from: string, to: string, max = 2000): string[] {
  const s = naive(start), lo = naive(from), hi = naive(to);
  if (Number.isNaN(s) || Number.isNaN(lo) || Number.isNaN(hi)) return [];
  const until = rule.until ? naive(rule.until) : Infinity;
  const count = rule.count ?? Infinity;
  const step = Math.max(1, rule.interval ?? 1);
  const sd = new Date(s);
  const tod = s - Date.UTC(sd.getUTCFullYear(), sd.getUTCMonth(), sd.getUTCDate());
  const out: string[] = [];
  let made = 0;
  let done = false;
  const emit = (t: number) => {
    if (t < s) return;
    if (t > until || made >= count || t >= hi) { done = true; return; }
    made++;
    if (t >= lo) out.push(fromNaive(t));
    if (out.length >= max) done = true;
  };
  const dim = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  for (let k = 0; !done && k < 100000; k++) {
    if (rule.frequency === 'daily') emit(s + k * step * DAY);
    else if (rule.frequency === 'weekly') {
      const wkst = DAY_CODES.indexOf(rule.firstDayOfWeek ?? 'mo');
      const back = (sd.getUTCDay() - wkst + 7) % 7;
      const ws = Date.UTC(sd.getUTCFullYear(), sd.getUTCMonth(), sd.getUTCDate()) - back * DAY + k * step * 7 * DAY;
      const days = (rule.byDay?.length ? rule.byDay.map((d) => DAY_CODES.indexOf(d.day)) : [sd.getUTCDay()])
        .map((d) => (d - wkst + 7) % 7).sort((a, b) => a - b);
      for (const off of [...new Set(days)]) { emit(ws + off * DAY + tod); if (done) break; }
    } else if (rule.frequency === 'monthly') {
      const m0 = sd.getUTCMonth() + k * step;
      const y = sd.getUTCFullYear() + Math.floor(m0 / 12), m = ((m0 % 12) + 12) % 12;
      const n = dim(y, m);
      let days: number[] = [];
      if (rule.byMonthDay?.length) days = rule.byMonthDay.map((d) => (d < 0 ? n + d + 1 : d));
      else if (rule.byDay?.length) {
        for (const nd of rule.byDay) {
          const wd = DAY_CODES.indexOf(nd.day);
          const all = Array.from({ length: n }, (_, i) => i + 1).filter((d) => new Date(Date.UTC(y, m, d)).getUTCDay() === wd);
          if (nd.nthOfPeriod) { const pick = nd.nthOfPeriod > 0 ? all[nd.nthOfPeriod - 1] : all[all.length + nd.nthOfPeriod]; if (pick) days.push(pick); }
          else days.push(...all);
        }
      } else days = [sd.getUTCDate()];
      for (const d of [...new Set(days)].filter((d) => d >= 1 && d <= n).sort((a, b) => a - b)) { emit(Date.UTC(y, m, d) + tod); if (done) break; }
    } else if (rule.frequency === 'yearly') {
      const y = sd.getUTCFullYear() + k * step;
      if (sd.getUTCDate() <= dim(y, sd.getUTCMonth())) emit(Date.UTC(y, sd.getUTCMonth(), sd.getUTCDate()) + tod);
    } else { emit(s); done = true; }
  }
  return out;
}

const DAY_SHORT: Record<DayCode, string> = { mo: 'Mon', tu: 'Tue', we: 'Wed', th: 'Thu', fr: 'Fri', sa: 'Sat', su: 'Sun' };
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th'];

/** "Weekly on Mon, Wed · 6 times", "Monthly on the 2nd Tue", "Every 2 days until 30 Dec 2026". */
export function describeRule(rule: RRule, start: string): string {
  const n = Math.max(1, rule.interval ?? 1);
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[rule.frequency as 'daily'] ?? rule.frequency;
  let base = n === 1 ? { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[rule.frequency as 'daily'] ?? 'Repeats' : `Every ${n} ${unit}s`;
  const sd = new Date(naive(start));
  if (rule.frequency === 'weekly') {
    const days = rule.byDay?.length ? rule.byDay.map((d) => d.day) : [DAY_CODES[sd.getUTCDay()]!];
    const order: DayCode[] = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su'];
    const sorted = order.filter((d) => days.includes(d));
    base += sorted.length === 5 && !sorted.includes('sa') && !sorted.includes('su') ? ' on weekdays' : ` on ${sorted.map((d) => DAY_SHORT[d]).join(', ')}`;
  } else if (rule.frequency === 'monthly') {
    const nd = rule.byDay?.[0];
    if (nd?.nthOfPeriod) base += ` on the ${nd.nthOfPeriod === -1 ? 'last' : ORD[nd.nthOfPeriod] ?? `${nd.nthOfPeriod}th`} ${DAY_SHORT[nd.day]}`;
    else base += ` on day ${rule.byMonthDay?.[0] ?? sd.getUTCDate()}`;
  } else if (rule.frequency === 'yearly') {
    base += ` on ${sd.getUTCDate()} ${sd.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}`;
  }
  if (rule.count) base += `, ${rule.count} times`;
  else if (rule.until) base += `, until ${new Date(naive(rule.until)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
  return base;
}
