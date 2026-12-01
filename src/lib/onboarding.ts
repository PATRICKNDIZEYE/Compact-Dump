import type { Signup } from '@/lib/api/types';

/** A signup in progress with no activity for this long is "stuck" (study 4.3: default 24 h). */
export const STUCK_HOURS = 24;
export const isStuck = (s: Pick<Signup, 'status' | 'lastActivityAt'>, now = Date.now()) =>
  s.status === 'in_progress' && now - Date.parse(s.lastActivityAt) > STUCK_HOURS * 3_600_000;
