import { describe, expect, it } from 'vitest';
import { isStuck } from './onboarding';

describe('stuck signups', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  it('is a signup in progress with no activity for more than 24 hours', () => {
    expect(isStuck({ status: 'in_progress', lastActivityAt: '2026-11-30T11:00:00Z' }, now)).toBe(true);
    expect(isStuck({ status: 'in_progress', lastActivityAt: '2026-12-01T00:00:00Z' }, now)).toBe(false);
  });
  it('never applies to other statuses', () => { for (const status of ['abandoned', 'expired', 'waitlist', 'approved', 'completed'] as const) expect(isStuck({ status, lastActivityAt: '2026-01-01T00:00:00Z' }, now)).toBe(false); });
});
