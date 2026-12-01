// RFC 6238 TOTP (SHA-1, 6 digits, 30 s). Used by the mock server and by the e2e helpers, so tests sign in with a real code.
import { createHmac } from 'node:crypto';

export const MOCK_TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

function base32Decode(s: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function totp(secret = MOCK_TOTP_SECRET, at = Date.now()): string {
  const counter = Math.floor(at / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1]! & 0xf;
  const n = ((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!;
  return String(n % 1_000_000).padStart(6, '0');
}

export function verifyTotp(code: string, secret = MOCK_TOTP_SECRET, at = Date.now()): boolean {
  return [-1, 0, 1].some((w) => totp(secret, at + w * 30_000) === code);
}
