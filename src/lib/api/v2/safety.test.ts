import { describe, expect, it } from 'vitest';
import { parseLimit } from './safety';
import { isActive, isRecent, type Incident } from './incidents';

describe('parseLimit', () => {
  it('empty means the default', () => expect(parseLimit('  ')).toEqual({ ok: true, value: null }));
  it('accepts whole numbers up to a million', () => { expect(parseLimit('250')).toEqual({ ok: true, value: 250 }); expect(parseLimit('0')).toEqual({ ok: true, value: 0 }); expect(parseLimit('1000000').ok).toBe(true); });
  it('rejects the rest', () => { for (const v of ['-1', '1.5', 'abc', '1000001', '1e3']) expect(parseLimit(v).ok).toBe(false); });
});

describe('incident views', () => {
  const now = Date.parse('2026-12-01T12:00:00Z');
  const inc = (status: Incident['status'], resolvedAt: string | null): Incident => ({ id: 'INC-1', title: 't', status, severity: 'incident', components: [], startedAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', resolvedAt, updates: [] });
  it('active means not resolved', () => { expect(isActive(inc('monitoring', null))).toBe(true); expect(isActive(inc('resolved', '2026-11-30T00:00:00Z'))).toBe(false); });
  it('history is resolved within 30 days', () => {
    expect(isRecent(inc('resolved', '2026-11-20T00:00:00Z'), now)).toBe(true);
    expect(isRecent(inc('resolved', '2026-10-01T00:00:00Z'), now)).toBe(false);
    expect(isRecent(inc('investigating', null), now)).toBe(false);
  });
});
