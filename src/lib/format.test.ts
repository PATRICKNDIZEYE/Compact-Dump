import { describe, expect, it } from 'vitest';
import { formatBytes, formatCountdown, formatDate, formatDateTime, formatDelta, formatDuration, formatNumber, formatPercent, formatRelative, humanize, initials } from './format';

const NOW = Date.parse('2026-12-01T12:00:00Z');

describe('dates', () => {
  it('formats in UTC regardless of the machine zone', () => {
    expect(formatDate('2026-12-01T23:59:00Z')).toBe('1 Dec 2026');
    expect(formatDateTime('2026-03-05T07:04:00Z')).toBe('5 Mar 2026, 07:04 UTC');
  });
  it('shows a dash for missing or invalid values', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDateTime('not a date')).toBe('—');
    expect(formatRelative(undefined)).toBe('—');
  });
  it('formats relative times in both directions', () => {
    expect(formatRelative('2026-12-01T11:59:50Z', NOW)).toBe('just now');
    expect(formatRelative('2026-12-01T11:55:00Z', NOW)).toBe('5 min ago');
    expect(formatRelative('2026-12-01T09:00:00Z', NOW)).toBe('3 h ago');
    expect(formatRelative('2026-11-28T12:00:00Z', NOW)).toBe('3 d ago');
    expect(formatRelative('2026-12-01T14:00:00Z', NOW)).toBe('in 2 h');
    expect(formatRelative('2026-09-01T12:00:00Z', NOW)).toBe('1 Sep 2026');
  });
});

describe('numbers', () => {
  it('groups digits and handles null', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(null)).toBe('—');
  });
  it('formats percentages without trailing zeros', () => {
    expect(formatPercent(12)).toBe('12%');
    expect(formatPercent(12.34)).toBe('12.3%');
    expect(formatPercent(0.025, 2)).toBe('0.03%');
    expect(formatPercent(null)).toBe('—');
  });
  it('formats deltas with a real minus sign', () => {
    expect(formatDelta(8)).toBe('+8%');
    expect(formatDelta(-4)).toBe('−4%');
    expect(formatDelta(0)).toBe('0%');
    expect(formatDelta(null)).toBe('');
  });
  it('formats bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(50 * 1024 ** 3)).toBe('50.0 GB');
    expect(formatBytes(null)).toBe('—');
  });
  it('formats durations', () => {
    expect(formatDuration(310)).toBe('310 ms');
    expect(formatDuration(8420)).toBe('8.4 s');
    expect(formatDuration(612_000)).toBe('10 min 12 s');
    expect(formatDuration(3_900_000)).toBe('1 h 5 min');
    expect(formatDuration(null)).toBe('—');
  });
});

describe('text', () => {
  it('humanizes status codes', () => { expect(humanize('pending_review')).toBe('Pending review'); expect(humanize('read_only')).toBe('Read only'); });
  it('builds initials', () => { expect(initials('Rita Mukamana')).toBe('RM'); expect(initials('Cher')).toBe('C'); expect(initials('')).toBe('?'); });
  it('formats the session countdown', () => { expect(formatCountdown(4 * 60_000 - 10)).toBe('4 min'); expect(formatCountdown(30_000)).toBe('30 s'); expect(formatCountdown(-5)).toBe('0 s'); });
});
