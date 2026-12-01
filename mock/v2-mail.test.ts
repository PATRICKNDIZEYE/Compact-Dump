// The mock mail-operations endpoints (Operator API v2): shapes, consistency with the v1 numbers, and role enforcement on writes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMock } from './app';
import { totp } from './totp';

type Json = any;
let base = ''; let mock: ReturnType<typeof createMock>;
const H = { 'x-fllare-op': '1', 'content-type': 'application/json' };
const cookies: Record<string, string> = {};
async function login(email: string, password: string) {
  const r = await fetch(`${base}/op/v1/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password, code: totp() }) });
  expect(r.status).toBe(200); cookies[email] = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
}
async function call(as: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}${path}`, { method, headers: { ...H, cookie: cookies[as]! }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); return { status: r.status, json: (t && r.headers.get('content-type')?.includes('json') ? JSON.parse(t) : t) as Json };
}
const OWNER = 'ops@fllare.test', SUPPORT = 'support@fllare.test', AUDITOR = 'auditor@fllare.test', OPS = 'operations@fllare.test';

beforeAll(async () => {
  mock = createMock({ latency: 0 }); base = `http://127.0.0.1:${await mock.listen()}`;
  await login(OWNER, 'fllare-ops-1'); await login(SUPPORT, 'fllare-ops-2'); await login(AUDITOR, 'fllare-ops-5'); await login(OPS, 'fllare-ops-4');
});
afterAll(() => { mock.server.close(); });

describe('mock mail operations', () => {
  it('queue matches the v1 numbers: 231 queued, mostly one destination', async () => {
    const q = (await call(OWNER, 'GET', '/op/v1/mail/queue')).json;
    expect(q.messages).toBe(231); expect(q.alertAbove).toBe(100);
    expect(q.byDestination.reduce((a: number, d: Json) => a + d.messages, 0)).toBe(231);
    expect(q.byOrganization.reduce((a: number, d: Json) => a + d.messages, 0)).toBe(231);
    expect(q.byDestination[0].messages / 231).toBeGreaterThan(0.5);
    const sys = (await call(OWNER, 'GET', '/op/v1/system')).json; expect(sys.queue.messages).toBe(q.messages);
  });
  it('deliverability has the documented shape and includes the seeded SPF conflicts', async () => {
    const d = (await call(OWNER, 'GET', '/op/v1/deliverability?scope=platform')).json;
    expect(Object.keys(d).sort()).toEqual(['atRisk', 'authentication', 'blocklist', 'bounceClasses', 'checkedAt', 'complaintRate', 'hardBounceRate', 'rbl', 'thresholds', 'trend']);
    expect(d.trend).toHaveLength(30); expect(d.bounceClasses.map((c: Json) => c.label)).toContain('Invalid address');
    expect(d.atRisk.some((a: Json) => /SPF/.test(a.regression ?? ''))).toBe(true);
    expect(d.thresholds).toEqual({ complaintWarn: 0.1, complaintCritical: 0.3 });
  });
  it('lists, filters and counts suppressions', async () => {
    const all = (await call(OWNER, 'GET', '/op/v1/suppressions?limit=10')).json;
    expect(all.suppressions).toHaveLength(10); expect(all.total).toBe(Object.values(all.counts).reduce((a: number, b) => a + (b as number), 0));
    const c = (await call(OWNER, 'GET', '/op/v1/suppressions?reason=complaint&limit=100')).json;
    expect(c.suppressions.length).toBeGreaterThan(0); expect(c.suppressions.every((s: Json) => s.reason === 'complaint' && s.readOnly && s.expiresAt === null)).toBe(true);
  });
  it('adds and removes a manual suppression; complaints cannot be removed', async () => {
    const add = await call(OWNER, 'POST', '/op/v1/suppressions', { address: 'Stop.Me@example.com', note: 'asked' });
    expect(add.status).toBe(201); expect(add.json).toMatchObject({ address: 'stop.me@example.com', reason: 'manual', readOnly: false });
    expect((await call(OWNER, 'POST', '/op/v1/suppressions', { address: 'stop.me@example.com' })).json.error.code).toBe('already_suppressed');
    expect((await call(OWNER, 'POST', '/op/v1/suppressions', { address: 'nope' })).json.error.code).toBe('invalid_value');
    expect((await call(OWNER, 'DELETE', `/op/v1/suppressions/${add.json.id}`)).status).toBe(204);
    const complaint = (await call(OWNER, 'GET', '/op/v1/suppressions?reason=complaint&limit=1')).json.suppressions[0];
    const del = await call(OWNER, 'DELETE', `/op/v1/suppressions/${complaint.id}`); expect(del.status).toBe(409); expect(del.json.error.code).toBe('read_only');
  });
  it('only Owner and Operations may write; every role may read', async () => {
    for (const who of [SUPPORT, AUDITOR]) {
      expect((await call(who, 'GET', '/op/v1/suppressions')).status).toBe(200);
      expect((await call(who, 'POST', '/op/v1/suppressions', { address: 'x@example.com' })).status).toBe(403);
      expect((await call(who, 'DELETE', '/op/v1/suppressions/sup_000000')).status).toBe(403);
    }
    expect((await call(OPS, 'POST', '/op/v1/suppressions', { address: 'ops-added@example.com' })).status).toBe(201);
  });
});
