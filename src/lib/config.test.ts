import { describe, expect, it } from 'vitest';
import { normaliseEnvironment } from './config';

describe('environment label', () => {
  it('accepts the three environments and common short names', () => {
    expect(normaliseEnvironment('staging')).toBe('staging');
    expect(normaliseEnvironment('DEV')).toBe('development');
    expect(normaliseEnvironment('prod')).toBe('production');
  });
  it('fails safe: an unknown value is treated as production, the most careful label', () => {
    expect(normaliseEnvironment('qa-2')).toBe('production');
    expect(normaliseEnvironment(undefined)).toBe('production');
  });
});
