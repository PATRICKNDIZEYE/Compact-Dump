import type { EmailAddress } from './jmap';

const COLORS = ['#C93A06', '#16A34A', '#4B3BBF', '#55555A', '#0A0A0A', '#E0B100'];

export function displayName(a?: EmailAddress[] | null): string {
  const x = a?.[0];
  return x ? x.name || x.email : 'Unknown';
}

export function initials(name: string): string {
  const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase();
}

export function colorFor(s: string): string {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length] ?? COLORS[0]!;
}

export function shortTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = 86400000;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (d.getTime() >= start) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  if (d.getTime() >= start - day) return 'Yest';
  if (d.getTime() >= start - 6 * day) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
