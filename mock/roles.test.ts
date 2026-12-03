// Role enforcement and the four-eyes approval flow in the mock server. The real v2 gateway must behave the same way.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createMock } from './app';
import { totp } from './totp';

type Json = any;
let base = ''; let mock: ReturnType<typeof createMock>;
const H = { 'x-fllare-op': '1', 'content-type': 'application/json' };
const PASS: Record<string, string> = { 'ops@compact.test': 'compact-ops-1', 'support@compact.test': 'compact-ops-2', 'operations@compact.test': 'compact-ops-4', 'auditor@compact.test': 'compact-ops-5', 'cofounder@compact.test': 'compact-ops-6' };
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
  owner = as(by['ops@compact.test']!.cookie); owner2 = as(by['cofounder@compact.test']!.cookie); ops = as(by['operations@compact.test']!.cookie); support = as(by['support@compact.test']!.cookie); readonly = as(by['auditor@compact.test']!.cookie);
});
afterAll(() => { mock.server.close(); });

const firstActive = async (c: Call) => (await c('GET', '/op/v1/workspaces?status=active')).json.workspaces.find((w: Json) => w.source === 'signup');

describe('roles', () => {
  it('reports role, label and permissions at sign-in and on /auth/me', async () => {
    expect(roles).toEqual({ 'ops@compact.test': 'owner', 'support@compact.test': 'support', 'operations@compact.test': 'operations', 'auditor@compact.test': 'read_only', 'cofounder@compact.test': 'owner' });
    const me = (await support('GET', '/op/v1/auth/me')).json; expect(me.role).toBe('support'); expect(me.roleLabel).toBe('Support'); expect(me.permissions).toEqual(['view', 'notes.write', 'signups.resend', 'abuse.comment']);
  });
  it('refuses actions the role may not perform with 403 insufficient_role, and records the denial', async () => {
    const ws = await firstActive(owner);
    expect((await support('POST', `/op/v1/workspaces/${ws.id}/suspend`, { reason: 'x' })).status).toBe(403);
    expect((await readonly('POST', `/op/v1/workspaces/${ws.id}/notes`, { text: 'x' })).json.error.code).toBe('insufficient_role');
    expect((await ops('PUT', '/op/v1/settings/signup-mode', { mode: 'closed' })).status).toBe(403);
    expect((await support('POST', '/op/v1/blocklist', { kind: 'domain', value: 'x.example' })).status).toBe(403);
    const denied = (await owner('GET', '/op/v1/audit?limit=50')).json.events.filter((e: Json) => e.action === 'access.denied');
    expect(denied.length).toBeGreaterThanOrEqual(4); expect(denied[0].result).toBe('denied'); expect(denied[0].role).toBeTruthy();
  });
  it('allows what the table allows, and suspension needs a reason that is stored on the organization', async () => {
    const ws = await firstActive(owner);
    expect((await support('POST', `/op/v1/workspaces/${ws.id}/notes`, { text: 'hello' })).status).toBe(201);
    expect((await ops('POST', `/op/v1/workspaces/${ws.id}/suspend`, {})).json.error.code).toBe('reason_required');
    expect((await ops('POST', `/op/v1/workspaces/${ws.id}/suspend`, { reason: 'test' })).status).toBe(200);
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.suspension).toMatchObject({ by: 'operations@compact.test', reason: 'test' });
    expect((await ops('POST', `/op/v1/workspaces/${ws.id}/restore`)).status).toBe(200);
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.suspension).toBeNull();
    expect((await owner('PUT', '/op/v1/settings/signup-mode', { mode: 'invite' })).status).toBe(200);
  });
  it('shows Support only its own audit entries', async () => {
    const r = (await support('GET', '/op/v1/audit?limit=100')).json; expect(r.scope).toBe('own'); expect(r.events.length).toBeGreaterThan(0);
    expect(r.events.every((e: Json) => e.operator === 'support@compact.test')).toBe(true);
    expect((await owner('GET', '/op/v1/audit?limit=100')).json.events.some((e: Json) => e.operator !== 'support@compact.test')).toBe(true);
  });
  it('lists staff and role definitions, and the Owner manages staff (never the last Owner, never yourself)', async () => {
    const s = (await readonly('GET', '/op/v1/staff')).json; expect(s.staff.find((x: Json) => x.email === 'support@compact.test')).toMatchObject({ role: 'support', status: 'active' }); expect(s.activeOwners).toBe(2);
    const r = (await readonly('GET', '/op/v1/staff/roles')).json; expect(r.roles.map((x: Json) => x.id)).toEqual(['owner', 'operations', 'support', 'read_only']); expect(r.permissions.length).toBe(23); expect(r.fourEyes).toHaveLength(2);
    expect((await ops('POST', '/op/v1/staff', { email: 'new@compact.test', role: 'support' })).status).toBe(403);
    expect((await owner('POST', '/op/v1/staff', { email: 'new@compact.test', role: 'support' })).status).toBe(201);
    expect((await owner('POST', '/op/v1/staff', { email: 'new@compact.test', role: 'support' })).json.error.code).toBe('already_staff');
    expect((await owner('POST', '/op/v1/staff', { email: 'x@elsewhere.example', role: 'support' })).json.error.code).toBe('no_mailbox');
    expect((await owner('PUT', '/op/v1/staff/new@compact.test', { role: 'operations' })).json.member.role).toBe('operations');
    expect((await owner('PUT', '/op/v1/staff/ops@compact.test', { role: 'support' })).json.error.code).toBe('own_role');
    expect((await owner('DELETE', '/op/v1/staff/ops@compact.test')).json.error.code).toBe('own_access');
    expect((await owner('DELETE', '/op/v1/staff/new@compact.test')).status).toBe(204);
  });
  it('audit retention is readable by all and changeable by the Owner with a reason', async () => {
    expect((await readonly('GET', '/op/v1/settings/audit-retention')).json).toMatchObject({ months: 18, min: 6, max: 120 });
    expect((await ops('PUT', '/op/v1/settings/audit-retention', { months: 24, reason: 'x' })).status).toBe(403);
    expect((await owner('PUT', '/op/v1/settings/audit-retention', { months: 24 })).json.error.code).toBe('reason_required');
    expect((await owner('PUT', '/op/v1/settings/audit-retention', { months: 3, reason: 'x' })).json.error.code).toBe('invalid_months');
    expect((await owner('PUT', '/op/v1/settings/audit-retention', { months: 24, reason: 'policy' })).json.months).toBe(24);
  });
});

describe('four-eyes approvals', () => {
  const del = (c: Call, ws: Json, reason: string | undefined, name = ws.name) => c('DELETE', `/op/v1/workspaces/${ws.id}`, reason === undefined ? undefined : { reason }, { 'x-fllare-confirm': name });
  it('deleting answers 202 and needs a different Owner to approve; nothing changes until then', async () => {
    const ws = await firstActive(owner);
    expect((await del(ops, ws, 'x')).status).toBe(403);
    expect((await del(owner, ws, '')).json.error.code).toBe('reason_required');
    expect((await del(owner, ws, 'x', 'wrong')).json.error.code).toBe('confirm_mismatch');
    const made = await del(owner, ws, 'Customer asked in writing');
    expect(made.status).toBe(202); const ap = made.json.approval; expect(ap).toMatchObject({ kind: 'workspace.delete', status: 'pending', youCanCancel: true, youCanDecide: false, approversAvailable: 1, permission: 'organizations.delete' });
    expect((await del(owner, ws, 'again')).json.error.code).toBe('approval_pending');
    expect((await owner('POST', `/op/v1/approvals/${ap.id}/approve`)).json.error.code).toBe('self_approval');
    expect((await ops('POST', `/op/v1/approvals/${ap.id}/approve`)).json.error.code).toBe('insufficient_role');
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.status).toBe('active');
    const done = (await owner2('POST', `/op/v1/approvals/${ap.id}/approve`)).json.approval; expect(done).toMatchObject({ status: 'approved', decidedBy: 'cofounder@compact.test' }); expect(done.result.purgeAfter).toBeTruthy();
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.status).toBe('deleted');
    expect((await owner2('POST', `/op/v1/approvals/${ap.id}/approve`)).json.error.code).toBe('not_pending');
  });
  it('transfers only after approval; the requester can cancel, a different Owner can reject', async () => {
    const list = (await owner('GET', '/op/v1/workspaces?status=active')).json.workspaces.filter((w: Json) => w.source === 'signup'); const ws = list[3];
    const admin = (await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.people.find((p: Json) => p.role === 'admin');
    const made = await owner('POST', `/op/v1/workspaces/${ws.id}/transfer-ownership`, { email: admin.email, reason: 'Founder left' });
    expect(made.status).toBe(202); expect(made.json.approval.params).toMatchObject({ newOwner: admin.email });
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.owner).not.toBe(admin.email);
    expect((await owner2('POST', `/op/v1/approvals/${made.json.approval.id}/approve`)).json.approval.result).toMatchObject({ owner: admin.email });
    expect((await owner('GET', `/op/v1/workspaces/${ws.id}`)).json.owner).toBe(admin.email);
    const other = list[5]; const m2 = (await del(owner, other, 'x')).json.approval;
    expect((await owner2('POST', `/op/v1/approvals/${m2.id}/cancel`)).json.error.code).toBe('not_requester');
    expect((await owner('POST', `/op/v1/approvals/${m2.id}/cancel`)).json.approval.status).toBe('cancelled');
    const m3 = (await del(owner, other, 'x')).json.approval;
    expect((await owner2('POST', `/op/v1/approvals/${m3.id}/reject`, { note: 'no' })).json.approval).toMatchObject({ status: 'rejected', decisionNote: 'no' });
    expect((await owner('GET', `/op/v1/workspaces/${other.id}`)).json.status).toBe('active');
  });
  it('lists requests by status, with what the viewer can do, including the seeded one from the second Owner', async () => {
    const mine = (await owner('GET', '/op/v1/approvals?status=pending')).json; expect(mine.ttlSeconds).toBe(86400);
    expect(mine.approvals.find((a: Json) => a.id === 'apr_seed01')).toMatchObject({ requestedBy: 'cofounder@compact.test', youCanDecide: true, youCanCancel: false });
    expect((await owner2('GET', '/op/v1/approvals')).json.approvals.find((a: Json) => a.id === 'apr_seed01')).toMatchObject({ youCanDecide: false, youCanCancel: true });
    expect((await owner('GET', '/op/v1/approvals?status=all')).json.approvals.length).toBeGreaterThan(1);
  });
});
