import { describe, expect, it } from 'vitest';
import { flagsFor, idleFor, isStuck, stageLabel, STUCK_HOURS } from './onboarding';

const now = Date.parse('2026-12-01T12:00:00Z');
const h = (n: number) => new Date(now - n * 3_600_000).toISOString();

describe('stuck', () => {
  it('is an in-progress signup idle past the threshold', () => {
    expect(isStuck({ status: 'in_progress', lastActivityAt: h(STUCK_HOURS + 1) }, now)).toBe(true);
    expect(isStuck({ status: 'in_progress', lastActivityAt: h(STUCK_HOURS - 1) }, now)).toBe(false);
  });
  it('never applies to other statuses', () => {
    for (const status of ['abandoned', 'expired', 'waitlist', 'approved', 'completed'] as const) expect(isStuck({ status, lastActivityAt: h(500) }, now)).toBe(false);
  });
});
describe('idleFor', () => {
  it('uses hours under two days, days after', () => { expect(idleFor(h(30), now)).toBe('30 h'); expect(idleFor(h(72), now)).toBe('3 d'); });
});
describe('flags and labels', () => {
  it('flags contested domains and consumer mail', () => {
    expect(flagsFor({ contested: true, contact: 'a@corp.example', domain: 'corp.example' }, new Set())).toEqual(['contested']);
    expect(flagsFor({ contested: false, contact: 'a@gmail.com', domain: null }, new Set(['gmail.com']))).toEqual(['consumer_mail']);
  });
  it('names the stages for operators', () => { expect(stageLabel('created')).toBe('Organization created'); expect(stageLabel('prove')).toBe('Prove domain'); });
});
