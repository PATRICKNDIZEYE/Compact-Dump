import { describe, expect, it } from 'vitest';
import { complaintTone, deferReason, formatAge, sharePct } from './mail';

describe('mail operations helpers', () => {
  it('formats queue ages', () => {
    expect(formatAge(30)).toBe('30 s'); expect(formatAge(180)).toBe('3 min'); expect(formatAge(2 * 3600 + 14 * 60)).toBe('2 h 14 min');
    expect(formatAge(3 * 3600)).toBe('3 h'); expect(formatAge(26 * 3600)).toBe('1 d 2 h');
  });
  it('turns deferral codes into words and never shows an unknown code raw', () => {
    expect(deferReason('rate_limited')).toMatch(/limiting/); expect(deferReason('tls_negotiation')).toBe('Tls negotiation');
  });
  it('computes shares', () => { expect(sharePct(164, 231)).toBe(71); expect(sharePct(1, 0)).toBe(0); });
  it('applies the 0.10% and 0.30% complaint thresholds', () => {
    const t = { complaintWarn: 0.1, complaintCritical: 0.3 };
    expect(complaintTone(0.04, t)).toBe('ok'); expect(complaintTone(0.1, t)).toBe('warn'); expect(complaintTone(0.29, t)).toBe('warn'); expect(complaintTone(0.3, t)).toBe('bad');
  });
});
