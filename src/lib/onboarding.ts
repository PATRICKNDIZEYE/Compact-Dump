import type { Signup } from '@/lib/api/types';

/** A signup in progress with no activity for this long is "stuck" (study 4.3: default 24 h). */
export const STUCK_HOURS = 24;
export const isStuck = (s: Pick<Signup, 'status' | 'lastActivityAt'>, now = Date.now()) =>
  s.status === 'in_progress' && now - Date.parse(s.lastActivityAt) > STUCK_HOURS * 3_600_000;

/** Stages as the operator sees them, in pipeline order. `waitlist` is separate: those people have not started a signup yet. */
export const STAGES = [
  { id: 'company', label: 'Company details' }, { id: 'no_domain', label: 'No domain yet' }, { id: 'verify', label: 'Verify domain' },
  { id: 'prove', label: 'Prove domain' }, { id: 'secure', label: 'Secure account' }, { id: 'created', label: 'Organization created' }, { id: 'waitlist', label: 'Waitlist' },
] as const;
export type StageId = (typeof STAGES)[number]['id'];
export const stageLabel = (id: string) => STAGES.find((s) => s.id === id)?.label ?? id;

/** "31 h", "3 d": how long a signup has sat without activity. */
export function idleFor(lastActivityAt: string, now = Date.now()): string {
  const h = Math.max(0, (now - Date.parse(lastActivityAt)) / 3_600_000);
  return h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`;
}

export type Flag = 'contested' | 'consumer_mail';
export const FLAG_LABEL: Record<Flag, string> = { contested: 'Domain contested', consumer_mail: 'Consumer mail address' };
/** Flags for a signup row. `consumerMail` is the set of domains treated as consumer mail providers. */
export function flagsFor(s: Pick<Signup, 'contested' | 'contact' | 'domain'>, consumerMail: ReadonlySet<string>): Flag[] {
  const out: Flag[] = [];
  if (s.contested) out.push('contested');
  const d = (s.domain ?? s.contact.split('@')[1] ?? '').toLowerCase();
  if (d && consumerMail.has(d)) out.push('consumer_mail');
  return out;
}

/** The API's refusal codes in plain language. */
export const SIGNUP_ERROR: Record<string, string> = {
  signup_complete: 'This signup is already finished: the organization exists.',
  waitlisted: 'This person is on the waitlist and has not started a signup. Approve them instead.',
  free_mail_domain: 'That is a consumer mail provider, so it cannot be blocked as a domain. Block the address instead.',
};
