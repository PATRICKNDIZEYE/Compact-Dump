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

/** Human folder names by JMAP role; servers name these inconsistently ("Sent Items", "Junk Mail"). */
const ROLE_LABEL: Record<string, string> = {
  inbox: 'Inbox', drafts: 'Drafts', sent: 'Sent', archive: 'Archive', junk: 'Spam', trash: 'Trash',
};
export function folderLabel(b: { role: string | null; name: string }): string {
  return (b.role && ROLE_LABEL[b.role]) || b.name;
}

/** "Re: x" without stacking "Re: Re: Re:". */
export function replySubject(s?: string | null): string {
  const base = (s ?? '').trim();
  return /^re:/i.test(base) ? base : `Re: ${base}`.trim();
}

/** "Fwd: x" without stacking. */
export function forwardSubject(s?: string | null): string {
  const base = (s ?? '').trim();
  return /^fwd?:/i.test(base) ? base : `Fwd: ${base}`.trim();
}

/** Plain-text quote block for replies. */
export function quoteBody(fromName: string, iso: string, text: string): string {
  const when = new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  const quoted = text.trimEnd().split('\n').map((l) => `> ${l}`).join('\n');
  return `\n\nOn ${when}, ${fromName} wrote:\n${quoted}`;
}

export function fullTime(iso: string): string {
  return new Date(iso).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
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
