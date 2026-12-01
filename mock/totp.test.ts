import { describe, expect, it } from 'vitest';
import { totp, verifyTotp } from './totp';

describe('TOTP (RFC 6238)', () => {
  // RFC 6238 appendix B, SHA-1, secret "12345678901234567890" = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ, 8 digits there; we use the last 6.
  it('matches the RFC test vectors', () => {
    const s = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    expect(totp(s, 59_000)).toBe('287082');
    expect(totp(s, 1111111109_000)).toBe('081804');
    expect(totp(s, 2000000000_000)).toBe('279037');
  });
  it('accepts one step of clock drift and nothing more', () => {
    const at = 1_700_000_000_000; const s = 'JBSWY3DPEHPK3PXP';
    expect(verifyTotp(totp(s, at - 30_000), s, at)).toBe(true);
    expect(verifyTotp(totp(s, at - 90_000), s, at)).toBe(false);
  });
});
