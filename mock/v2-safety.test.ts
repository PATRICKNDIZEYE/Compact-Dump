// Mock v2 trust and safety + incidents: shapes, validation and role enforcement on writes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMock } from './app';
import { totp } from './totp';

type Json = any;
let base = ''; let mock: ReturnType<typeof createMock>;
const cookies: Record<string, string> = {};
const H = { 'x-fllare-op': '1', 'content-type': 'application/json' };
const PW: Record<string, string> = { 'ops@fllare.test': 'fllare-ops-1', 'support@fllare.test': 'fllare-ops-2', 'operations@fllare.test': 'fllare-ops-4', 'auditor@fllare.test': 'fllare-ops-5' };

async function login(email: string) {
  const r = await fetch(`${base}/op/v1/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password: PW[email], code: totp() }) });
  expect(r.status).toBe(200); cookies[email] = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
}
async function call(as: string, method: string, path: string, body?: unknown) {
  const r = await fetch(`${base}/op/v1${path}`, { method, headers: { ...H, cookie: cookies[as]! }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); return { status: r.status, json: (t ? JSON.parse(t) : null) as Json };
}
beforeAll(async () => { mock = createMock({ latency: 0 }); base = `http://127.0.0.1:${await mock.listen()}`; for (const e of Object.keys(PW)) await login(e); });
afterAll(() => { mock.server.close(); });

const OPS = 'ops@fllare.test', SUP = 'support@fllare.test', OPERATIONS = 'operations@fllare.test', RO = 'auditor@fllare.test';

describe('abuse reports', () => {
  it('lists with counts, honours status and limit (sidebar badge)', async () => {
    const all = await call(OPS, 'GET', '/abuse-reports'); expect(all.status).toBe(200);
    expect(all.json.counts).toEqual({ open: 3, investigating: 2, resolved: 4 });
    expect(all.json.reports[0]).toHaveProperty('workspaceName');
    const open = await call(OPS, 'GET', '/abuse-reports?status=open&limit=1'); expect(open.json.total).toBe(3); expect(open.json.reports).toHaveLength(1);
  });
  it('only Owner and Operations may change a status; resolving needs an outcome', async () => {
    const id = (await call(OPS, 'GET', '/abuse-reports?status=open')).json.reports[0].id;
    for (const who of [SUP, RO]) expect((await call(who, 'POST', `/abuse-reports/${id}/status`, { status: 'investigating' })).status).toBe(403);
    expect((await call(OPERATIONS, 'POST', `/abuse-reports/${id}/status`, { status: 'resolved' })).json.error.code).toBe('outcome_required');
    const ok = await call(OPERATIONS, 'POST', `/abuse-reports/${id}/status`, { status: 'resolved', outcome: 'warned', note: 'x' });
    expect(ok.status).toBe(200); expect(ok.json).toMatchObject({ status: 'resolved', outcome: 'warned', assignee: OPERATIONS });
    expect((await call(OPS, 'GET', '/abuse-reports?status=open&limit=1')).json.total).toBe(2);
  });
});

describe('sending limits', () => {
  it('lists defaults and rows sorted by usage', async () => {
    const r = await call(SUP, 'GET', '/sending-limits'); expect(r.status).toBe(200);
    expect(r.json.defaults).toEqual({ unverifiedDaily: 20, verifiedDaily: 2000 });
    const pct = r.json.organizations.map((o: Json) => o.usedPercent); expect(pct).toEqual([...pct].sort((a: number, b: number) => b - a));
  });
  it('validates, enforces role and restores the default with null', async () => {
    const id = (await call(OPS, 'GET', '/sending-limits')).json.organizations.find((o: Json) => o.dailyLimit === null).workspaceId;
    expect((await call(SUP, 'PUT', `/sending-limits/${id}`, { dailyLimit: 10, reason: 'x' })).status).toBe(403);
    expect((await call(OPS, 'PUT', `/sending-limits/${id}`, { dailyLimit: -5, reason: 'x' })).json.error.code).toBe('invalid_limit');
    expect((await call(OPS, 'PUT', `/sending-limits/${id}`, { dailyLimit: 10, reason: '' })).json.error.code).toBe('reason_required');
    const set = await call(OPERATIONS, 'PUT', `/sending-limits/${id}`, { dailyLimit: 10, reason: 'Spike' }); expect(set.json).toMatchObject({ dailyLimit: 10, effectiveLimit: 10, setBy: OPERATIONS });
    expect((await call(OPS, 'PUT', `/sending-limits/${id}`, { dailyLimit: null, reason: 'Cleared' })).json.dailyLimit).toBeNull();
  });
});

describe('incidents', () => {
  it('starts with no active incident, one resolved and one scheduled maintenance', async () => {
    const r = await call(RO, 'GET', '/incidents'); expect(r.status).toBe(200);
    expect(r.json.incidents.filter((i: Json) => i.status !== 'resolved')).toHaveLength(0);
    expect(r.json.incidents.some((i: Json) => i.status === 'resolved')).toBe(true);
    expect(r.json.maintenance[0].status).toBe('scheduled');
  });
  it('creates, updates, resolves; rejects bad input and wrong roles', async () => {
    const body = { title: 'Sign-in is slow', severity: 'advisory', components: ['Sign-in'], message: 'Looking into it' };
    expect((await call(SUP, 'POST', '/incidents', body)).status).toBe(403);
    expect((await call(OPS, 'POST', '/incidents', { ...body, components: [] })).json.error.code).toBe('components_required');
    const made = await call(OPERATIONS, 'POST', '/incidents', body); expect(made.status).toBe(201); expect(made.json.status).toBe('investigating');
    const upd = await call(OPS, 'POST', `/incidents/${made.json.id}/updates`, { status: 'resolved', message: 'Fixed' }); expect(upd.json).toMatchObject({ status: 'resolved' }); expect(upd.json.resolvedAt).not.toBeNull();
    expect((await call(OPS, 'POST', `/incidents/${made.json.id}/updates`, { status: 'monitoring', message: 'again' })).status).toBe(409);
  });
  it('schedules maintenance and the incident scenario adds an active one', async () => {
    const t = Date.now();
    const bad = await call(OPS, 'POST', '/maintenance', { title: 'x', components: ['Gateway'], startsAt: new Date(t + 2e6).toISOString(), endsAt: new Date(t + 1e6).toISOString() }); expect(bad.status).toBe(422);
    const ok = await call(OPS, 'POST', '/maintenance', { title: 'Gateway restart', components: ['Gateway'], startsAt: new Date(t + 1e8).toISOString(), endsAt: new Date(t + 1.1e8).toISOString(), note: '' }); expect(ok.status).toBe(201);
    await fetch(`${base}/__mock/scenario`, { method: 'POST', headers: H, body: JSON.stringify({ name: 'incident' }) });
    const r = await call(OPS, 'GET', '/incidents'); expect(r.json.incidents.some((i: Json) => i.status !== 'resolved' && i.components.includes('Mail engine'))).toBe(true);
    await fetch(`${base}/__mock/scenario`, { method: 'POST', headers: H, body: JSON.stringify({ name: 'normal' }) });
  });
});
