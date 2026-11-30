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

import { describeRule, expandRule, isoWeek, monthMatrix } from './calendarTime';

describe('recurrence', () => {
  it('expands weekly rules on several days with a count, counted from the first occurrence', () => {
    const r = { frequency: 'weekly' as const, byDay: [{ day: 'mo' as const }, { day: 'we' as const }], count: 6 };
    expect(expandRule('2026-12-14T08:00:00', r, '2026-12-01T00:00:00', '2027-02-01T00:00:00')).toEqual([
      '2026-12-14T08:00:00', '2026-12-16T08:00:00', '2026-12-21T08:00:00', '2026-12-23T08:00:00', '2026-12-28T08:00:00', '2026-12-30T08:00:00',
    ]);
    // A window in the middle of the series still respects COUNT.
    expect(expandRule('2026-12-14T08:00:00', r, '2026-12-29T00:00:00', '2027-02-01T00:00:00')).toEqual(['2026-12-30T08:00:00']);
  });
  it('expands daily with an interval and an until date', () => {
    expect(expandRule('2026-11-01T09:30:00', { frequency: 'daily', interval: 2, until: '2026-11-07T23:59:59' }, '2026-11-01T00:00:00', '2026-12-01T00:00:00'))
      .toEqual(['2026-11-01T09:30:00', '2026-11-03T09:30:00', '2026-11-05T09:30:00', '2026-11-07T09:30:00']);
  });
  it('expands monthly by day of month, by nth weekday, and skips short months', () => {
    expect(expandRule('2026-01-31T10:00:00', { frequency: 'monthly' }, '2026-01-01T00:00:00', '2026-06-01T00:00:00'))
      .toEqual(['2026-01-31T10:00:00', '2026-03-31T10:00:00', '2026-05-31T10:00:00']);
    expect(expandRule('2026-12-08T10:00:00', { frequency: 'monthly', byDay: [{ day: 'tu', nthOfPeriod: 2 }] }, '2026-12-01T00:00:00', '2027-03-01T00:00:00'))
      .toEqual(['2026-12-08T10:00:00', '2027-01-12T10:00:00', '2027-02-09T10:00:00']);
  });
  it('expands yearly and open-ended weekly far into the future', () => {
    expect(expandRule('2024-02-29T00:00:00', { frequency: 'yearly' }, '2024-01-01T00:00:00', '2029-01-01T00:00:00')).toEqual(['2024-02-29T00:00:00', '2028-02-29T00:00:00']);
    expect(expandRule('2020-01-06T09:00:00', { frequency: 'weekly' }, '2026-11-30T00:00:00', '2026-12-07T00:00:00')).toEqual(['2026-11-30T09:00:00']);
  });
  it('describes rules in plain words', () => {
    expect(describeRule({ frequency: 'weekly', byDay: [{ day: 'we' }, { day: 'mo' }] }, '2026-12-14T08:00:00')).toBe('Weekly on Mon, Wed');
    expect(describeRule({ frequency: 'weekly', byDay: ['mo', 'tu', 'we', 'th', 'fr'].map((day) => ({ day: day as 'mo' })) }, '2026-12-14T08:00:00')).toBe('Weekly on weekdays');
    expect(describeRule({ frequency: 'daily', interval: 2, count: 5 }, '2026-12-14T08:00:00')).toBe('Every 2 days, 5 times');
    expect(describeRule({ frequency: 'monthly', byDay: [{ day: 'tu', nthOfPeriod: 2 }] }, '2026-12-08T08:00:00')).toBe('Monthly on the 2nd Tue');
  });
});

describe('grid helpers', () => {
  it('numbers ISO weeks and builds month matrices that start on Monday', () => {
    expect(isoWeek(new Date(2026, 10, 30))).toBe(49);
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53);
    const m = monthMatrix(new Date(2026, 10, 15));
    expect(m[0]!.getDay()).toBe(1);
    expect(m.length % 7).toBe(0);
    expect(m.some((d) => d.getMonth() === 10 && d.getDate() === 30)).toBe(true);
  });
});
