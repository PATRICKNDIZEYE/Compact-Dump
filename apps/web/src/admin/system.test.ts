import { describe, expect, it } from 'vitest';

import { uptime } from './System';

describe('system health', () => {
  it('writes uptime in plain units', () => {
    expect(uptime(42)).toBe('42 s');
    expect(uptime(10 * 60)).toBe('10 min');
    expect(uptime(5 * 3600 + 7 * 60)).toBe('5 h 7 min');
    expect(uptime(3 * 86400 + 4 * 3600)).toBe('3 days 4 h');
  });
});
