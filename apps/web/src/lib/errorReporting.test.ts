import { beforeEach, describe, expect, it } from 'vitest';

import { isNoise, resetReportingForTests, shouldSend } from './errorReporting';

describe('error reporting', () => {
  beforeEach(resetReportingForTests);

  it('ignores browser noise', () => {
    expect(isNoise('ResizeObserver loop completed with undelivered notifications.')).toBe(true);
    expect(isNoise('Script error.')).toBe(true);
    expect(isNoise('TypeError: x is undefined')).toBe(false);
  });

  it('sends the same fault once a minute', () => {
    expect(shouldSend('error', 'TypeError: x', 'at a\nat b', 1000)).toBe(true);
    expect(shouldSend('error', 'TypeError: x', 'at a\nat b', 2000)).toBe(false);
    expect(shouldSend('error', 'TypeError: x', 'at a\nat b', 62_000)).toBe(true);
    expect(shouldSend('boundary', 'TypeError: x', 'at a\nat b', 63_000)).toBe(true);
  });

  it('stops after twenty reports a page', () => {
    for (let i = 0; i < 20; i++) expect(shouldSend('error', `fault ${i}`, '', i)).toBe(true);
    expect(shouldSend('error', 'one more', '', 99)).toBe(false);
  });

  it('never sends an empty message', () => {
    expect(shouldSend('error', '   ', '')).toBe(false);
  });
});
