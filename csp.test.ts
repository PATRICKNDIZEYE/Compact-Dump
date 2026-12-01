import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCsp, CSP_TEMPLATE } from './csp';

describe('Content-Security-Policy', () => {
  it('the Caddyfile sends exactly the policy the e2e suite runs under', () => {
    const caddy = readFileSync('docker/Caddyfile', 'utf8');
    const m = caddy.match(/Content-Security-Policy "([^"]+)"/);
    expect(m, 'CSP header in docker/Caddyfile').not.toBeNull();
    expect(m![1]).toBe(CSP_TEMPLATE.replace('{NONCE}', '{http.request.uuid}'));
  });
  it('is strict: no unsafe script execution, nothing framed, nothing but self for connections', () => {
    const csp = buildCsp('abc');
    expect(csp).toContain("default-src 'none'");
    expect(csp).toMatch(/script-src 'self'(;|$)/);
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("'nonce-abc'");
  });
  it('the build placeholder exists in index.html for the server to fill', () => {
    expect(readFileSync('index.html', 'utf8')).toContain('__CSP_NONCE__');
  });
});
