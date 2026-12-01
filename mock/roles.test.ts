// Role enforcement and the four-eyes approval flow in the mock server. The real v2 gateway must behave the same way.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMock } from './app';
import { totp } from './totp';

type Json = any;
let base = ''; let mock: ReturnType<typeof createMock>;
const H = { 'x-fllare-op': '1', 'content-type': 'application/json' };
const PASS: Record<string, string> = { 'ops@fllare.test': 'fllare-ops-1', 'support@fllare.test': 'fllare-ops-2', 'operations@fllare.test': 'fllare-ops-4', 'auditor@fllare.test': 'fllare-ops-5', 'cofounder@fllare.test': 'fllare-ops-6' };
async function login(email: string) {
  const r = await fetch(`${base}/op/v1/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email, password: PASS[email], code: totp() }) });
  expect(r.status).toBe(200); return { cookie: (r.headers.get('set-cookie') ?? '').split(';')[0]!, body: (await r.json()) as Json };
}
const as = (cookie: string) => async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(`${base}${path}`, { method, headers: { ...H, cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); return { status: r.status, json: t && r.headers.get('content-type')?.includes('json') ? (JSON.parse(t) as Json) : t };
};
type Call = ReturnType<typeof as>;
let owner: Call, owner2: Call, ops: Call, support: Call, readonly: Call; const roles: Record<string, string> = {};

beforeAll(async () => {
  mock = createMock({ latency: 0 }); base = `http://127.0.0.1:${await mock.listen()}`;
  const sessions = await Promise.all(Object.keys(PASS).map(async (e) => [e, await login(e)] as const));
  const by = Object.fromEntries(sessions); for (const [e, s] of sessions) roles[e] = s.body.role;
  owner = as(by['ops@fllare.test']!.cookie); owner2 = as(by['cofounder@fllare.test']!.cookie); ops = as(by['operations@fllare.test']!.cookie); support = as(by['support@fllare.test']!.cookie); readonly = as(by['auditor@fllare.test']!.cookie);
});
afterAll(() => { mock.server.close(); });

const firstActive = async (c: Call) => (await c('GET', '/op/v1/workspaces?status=active')).json.workspaces.find((w: Json) => w.source === 'signup');

describe('roles', () => {
  it('reports the role at sign-in and on /auth/me', async () => {
    expect(roles).toEqual({ 'ops@fllare.test': 'owner', 'support@fllare.test': 'support', 'operations@fllare.test': 'operations', 'auditor@fllare.test': 'readonly', 'cofounder@fllare.test': 'owner' });
    expect((await support('GET', '/op/v1/auth/me')).json.role).toBe('support');
  });
  it('refuses actions the role may not perform, and records the denial', async () => {
    const ws = await firstActive(owner);
    expect((await support('POST', `/op/v1/workspaces/${ws.id}/suspend`, { reason: 'x' })).status).toBe(403);
    expect((await readonly('POST', `/op/v1/workspaces/${ws.id}/notes`, { text: 'x' })).json.error.code).toBe('forbidden');
    expect((await ops('PUT', '/op/v1/settings/signup-mode', { mode: 'closed' })).status).toBe(403);
    expect((await support('POST', '/op/v1/blocklist', { kind: 'domain', value: 'x.example' })).status).toBe(403);
    const denied = (await owner('GET', '/op/v1/audit?limit=50')).json.events.filter((e: Json) => e.action === 'access.denied');
    expect(denied.length).toBeGreaterThanOrEqual(4); expect(denied[0].result).toBe('denied');
  });
  it('allows what the matrix allows', async () => {
    const ws = await firstActive(owner);
    expect((await support('POST', `/op/v1/workspaces/${ws.id}/notes`, { text: 'hello' })).status).toBe(201);
    expect((await ops('POST', `/op/v1/workspaces/${ws.id}/suspend`, { reason: 'test' })).status).toBe(200);
    expect((await ops('POST', `/op/v1/workspaces/${ws.id}/restore`)).status).toBe(200);
    expect((await owner('PUT', '/op/v1/settings/signup-mode', { mode: 'invite' })).status).toBe(200);
  });
  it('shows Support only its own audit entries', async () => {
    const mine = (await support('GET', '/op/v1/audit?limit=100')).json.events; expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((e: Json) => e.operator === 'support@fllare.test')).toBe(true);
    expect((await owner('GET', '/op/v1/audit?limit=100')).json.events.some((e: Json) => e.operator !== 'support@fllare.test')).toBe(true);
  });
  it('lists staff with roles and the role definitions', async () => {
    const s = (await readonly('GET', '/op/v1/staff')).json.staff; expect(s.find((x: Json) => x.email === 'support@fllare.test').role).toBe('support');
    const r = (await readonly('GET', '/op/v1/roles')).json; expect(r.roles.map((x: Json) => x.id)).toEqual(['owner', 'operations', 'support', 'readonly']); expect(r.permissions.length).toBeGreaterThan(10);
  });
});

describe('four-eyes approvals', () => {
  it('needs a second Owner: request, no self-approval, approve executes', async () => {
    const ws = await firstActive(owner);
    expect((await ops('POST', '/op/v1/approvals', { action: 'workspace.delete', workspaceId: ws.id, reason: 'x' })).status).toBe(403);
    expect((await owner('POST', '/op/v1/approvals', { action: 'workspace.delete', workspaceId: ws.id, reason: '' })).json.error.code).toBe('reason_required');
    const made = await owner('POST', '/op/v1/approvals', { action: 'workspace.delete', workspaceId: ws.id, reason: 'Customer asked in writing' });
    expect(made.status).toBe(201); expect(made.json.status).toBe('pending');
    expect((await owner('POST', '/op/v1/approvals', { action: 'workspace.delete', workspaceId: ws.id, reason: 'again' })).json.error.code).toBe('already_requested');
    expect((await owner('POST', `/op/v1/approvals/${made.json.id}/approve`)).json.error.code).toBe('own_request');
    expect((await ops('POST', `/op/v1/approvals/${made.json.id}/approve`)).status).toBe(403);
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.status).toBe('active');
    const done = await owner2('POST', `/op/v1/approvals/${made.json.id}/approve`); expect(done.json.status).toBe('executed'); expect(done.json.decidedBy).toBe('cofounder@fllare.test');
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.status).toBe('deleted');
    expect((await owner2('POST', `/op/v1/approvals/${made.json.id}/approve`)).json.error.code).toBe('not_pending');
  });
  it('transfers ownership only after approval, and the requester can cancel or an Owner reject', async () => {
    const ws = (await owner('GET', '/op/v1/workspaces?status=active')).json.workspaces.filter((w: Json) => w.source === 'signup')[3];
    const admin = (await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.people.find((p: Json) => p.role === 'admin');
    const made = await owner('POST', '/op/v1/approvals', { action: 'workspace.transfer_ownership', workspaceId: ws.id, reason: 'Founder left', params: { email: admin.email } });
    expect(made.status).toBe(201);
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.owner).not.toBe(admin.email);
    expect((await owner2('POST', `/op/v1/approvals/${made.json.id}/approve`)).json.status).toBe('executed');
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.owner).toBe(admin.email);
    const other = (await owner('GET', '/op/v1/workspaces?status=active')).json.workspaces.filter((w: Json) => w.source === 'signup')[5];
    const m2 = await owner('POST', '/op/v1/approvals', { action: 'workspace.delete', workspaceId: other.id, reason: 'x' });
    expect((await owner('POST', `/op/v1/approvals/${m2.json.id}/cancel`)).json.status).toBe('cancelled');
    const m3 = await owner('POST', '/op/v1/approvals', { action: 'workspace.delete', workspaceId: other.id, reason: 'x' });
    expect((await owner2('POST', `/op/v1/approvals/${m3.json.id}/reject`, { note: 'no' })).json.status).toBe('rejected');
    expect((await owner('GET', `/op/v1/workspaces/${other.id}`)).json.status).toBe('active');
  });
  it('lists pending requests, including the seeded one from the second Owner', async () => {
    const list = (await owner('GET', '/op/v1/approvals?status=pending')).json.approvals; expect(list.some((a: Json) => a.id === 'apr_seed01')).toBe(true);
  });
});
