import { describe, expect, it } from 'vitest';
import { durationMinutes, layoutLanes, startOfWeek, toDuration, utcToZoned, zonedToUtc } from './calendarTime';

describe('time zones', () => {
  it('converts Kigali wall-clock to UTC and back (UTC+2, no DST)', () => {
    const u = zonedToUtc('2026-11-30T09:00:00', 'Africa/Kigali');
    expect(u.toISOString()).toBe('2026-11-30T07:00:00.000Z');
    expect(utcToZoned(u, 'Africa/Kigali')).toBe('2026-11-30T09:00:00');
  });
  it('handles Lagos (UTC+1) and a DST zone', () => {
    expect(zonedToUtc('2026-07-01T12:00:00', 'Africa/Lagos').toISOString()).toBe('2026-07-01T11:00:00.000Z');
    expect(zonedToUtc('2026-07-01T12:00:00', 'Europe/London').toISOString()).toBe('2026-07-01T11:00:00.000Z');
    expect(zonedToUtc('2026-01-15T12:00:00', 'Europe/London').toISOString()).toBe('2026-01-15T12:00:00.000Z');
  });
});
describe('durations', () => {
  it('parses and formats ISO 8601 durations', () => {
    expect(durationMinutes('PT1H30M')).toBe(90);
    expect(durationMinutes('P1D')).toBe(1440);
    expect(durationMinutes('P1DT2H')).toBe(1560);
    expect(toDuration(90)).toBe('PT1H30M');
    expect(toDuration(60)).toBe('PT1H');
    expect(toDuration(1440)).toBe('P1D');
  });
});
describe('layout', () => {
  it('puts overlapping events side by side and keeps separate ones full width', () => {
    const r = layoutLanes([{ start: 540, end: 600 }, { start: 570, end: 630 }, { start: 700, end: 760 }]);
    expect(r.map((x) => [x.lane, x.lanes])).toEqual([[0, 2], [1, 2], [0, 1]]);
  });
  it('starts weeks on Monday', () => {
    expect(startOfWeek(new Date(2026, 10, 28)).getDay()).toBe(1); // Sat 28 Nov → Mon 23 Nov
    expect(startOfWeek(new Date(2026, 10, 28)).getDate()).toBe(23);
  });
});
