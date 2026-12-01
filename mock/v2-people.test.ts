// Shapes and behaviour of the mock v2 endpoints for people, domains, support and roles.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMock } from './app';
import { totp } from './totp';

type Json = any;
let base = ''; let mock: ReturnType<typeof createMock>; const cookies: Record<string, string> = {};
const H = { 'x-fllare-op': '1', 'content-type': 'application/json' };

async function login(email: string, password: string) {
  const r = await fetch(`${base}/op/v1/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password, code: totp() }) });
  expect(r.status).toBe(200); cookies[email] = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
}
const get = async (path: string, who = 'ops@fllare.test') => { const r = await fetch(`${base}${path}`, { headers: { ...H, cookie: cookies[who]! } }); const t = await r.text(); return { status: r.status, json: t ? JSON.parse(t) : null as Json }; };

beforeAll(async () => { mock = createMock({ latency: 0 }); base = `http://127.0.0.1:${await mock.listen()}`; await login('ops@fllare.test', 'fllare-ops-1'); await login('support@fllare.test', 'fllare-ops-2'); });
afterAll(() => { mock.server.close(); });

describe('people and domains', () => {
  it('lists people with filters and paging', async () => {
    const r = await get('/op/v1/people?limit=10'); expect(r.status).toBe(200);
    expect(r.json.people).toHaveLength(10); expect(r.json.total).toBeGreaterThan(10);
    expect(Object.keys(r.json.people[0]).sort()).toEqual(['createdAt', 'email', 'lastSignInAt', 'name', 'quotaBytes', 'role', 'suspended', 'twoFactor', 'usedBytes', 'workspaceId', 'workspaceName']);
    const off = await get('/op/v1/people?twoFactor=off&limit=500'); expect(off.json.people.every((p: Json) => !p.twoFactor)).toBe(true);
    const sus = await get('/op/v1/people?status=suspended&limit=500'); expect(sus.json.people.length).toBeGreaterThan(0); expect(sus.json.people.every((p: Json) => p.suspended)).toBe(true);
    const q = await get('/op/v1/people?q=northwind&limit=500'); expect(q.json.people.every((p: Json) => /northwind/i.test(p.email + p.workspaceName))).toBe(true);
  });
  it('lists domains with counts and problem filters', async () => {
    const r = await get('/op/v1/domains?limit=500'); expect(r.status).toBe(200);
    expect(r.json.counts.all).toBe(r.json.total); expect(r.json.counts.records).toBeGreaterThan(0); expect(r.json.counts.claim).toBeGreaterThan(0);
    const rec = await get('/op/v1/domains?problem=records&limit=500'); expect(rec.json.domains.every((d: Json) => d.regressions > 0)).toBe(true);
    const cl = await get('/op/v1/domains?problem=claim&limit=500'); expect(cl.json.domains.every((d: Json) => d.claimExpiresAt && d.claimDaysLeft !== null)).toBe(true);
  });
});

describe('support', () => {
  it('requests honour status=open&limit=1 for the sidebar badge', async () => {
    const r = await get('/op/v1/support/requests?status=open&limit=1'); expect(r.status).toBe(200);
    expect(r.json.requests).toHaveLength(1); expect(r.json.total).toBe(r.json.counts.open); expect(r.json.total).toBeGreaterThan(1);
  });
  it('conversations list and detail', async () => {
    const list = await get('/op/v1/support/conversations'); expect(list.json.conversations.length).toBeGreaterThan(3);
    const d = await get(`/op/v1/support/conversations/${list.json.conversations[0].id}`); expect(d.json.transcript.length).toBeGreaterThan(2);
    expect((await get('/op/v1/support/conversations/nope')).status).toBe(404);
    expect((await get('/op/v1/support/conversations?handledBy=assistant')).json.conversations.every((c: Json) => c.handledBy === 'assistant')).toBe(true);
  });
});

describe('roles and unknown routes', () => {
  it('serves the role matrix to every role', async () => {
    const r = await get('/op/v1/roles', 'support@fllare.test'); expect(r.json.roles.map((x: Json) => x.id)).toEqual(['owner', 'operations', 'support', 'readonly']);
    expect(r.json.permissions.find((p: Json) => p.id === 'settings.signup_policy').roles).toEqual(['owner']);
  });
  it('unknown v2 routes answer 404', async () => { expect((await get('/op/v1/people/extra')).status).toBe(404); expect((await get('/op/v1/support/nothing')).status).toBe(404); });
});
