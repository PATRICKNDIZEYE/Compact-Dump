// Display formatters. Everything is UTC and en-GB-style so a timestamp reads the same for every operator and in every screenshot.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n: number) => String(n).padStart(2, '0');

export function parseDate(v: string | number | Date | null | undefined): Date | null {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(v: string | null | undefined): string {
  const d = parseDate(v); if (!d) return '—';
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function formatDateTime(v: string | null | undefined): string {
  const d = parseDate(v); if (!d) return '—';
  return `${formatDate(v)}, ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())} UTC`;
}

/** "3 min ago", "in 2 h", "just now". Falls back to a date past 30 days. */
export function formatRelative(v: string | null | undefined, now: number = Date.now()): string {
  const d = parseDate(v); if (!d) return '—';
  const diff = d.getTime() - now; const abs = Math.abs(diff);
  const s = Math.round(abs / 1000);
  if (s < 45) return diff > 0 && s > 5 ? 'in a moment' : 'just now';
  let out: string;
  if (s < 3600) out = `${Math.round(s / 60)} min`;
  else if (s < 86400) out = `${Math.round(s / 3600)} h`;
  else if (s < 86400 * 30) out = `${Math.round(s / 86400)} d`;
  else return formatDate(v);
  return diff > 0 ? `in ${out}` : `${out} ago`;
}

export const formatNumber = (n: number | null | undefined) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('en-GB').format(n));
export const formatPercent = (n: number | null | undefined, digits = 1) => (n === null || n === undefined ? '—' : `${n.toFixed(digits).replace(/\.0+$/, '')}%`);

export function formatBytes(b: number | null | undefined): string {
  if (b === null || b === undefined) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; let v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${i === 0 ? v : v.toFixed(v >= 100 ? 0 : 1)} ${u[i]}`;
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000; if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  const m = Math.floor(s / 60); if (m < 60) return `${m} min ${Math.round(s % 60)} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export const formatDelta = (n: number | null) => (n === null ? '' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`);

/** "pending_review" -> "Pending review" */
export function humanize(s: string): string {
  const t = s.replace(/[_-]+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0]! : '')).toUpperCase() || '?';
}

/** Short countdown for session expiry: "4 min", "45 s". */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`;
}
