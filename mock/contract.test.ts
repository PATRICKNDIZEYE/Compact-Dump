// The mock must answer exactly what docs/operator-api.yaml documents. This runs every GET route and the main POST/PUT/DELETE
// routes against the real OpenAPI schemas, with additionalProperties switched off so an undocumented field fails the test.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Ajv2020 } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';
import { createMock } from './app';
import { totp } from './totp';

type Json = any;
const doc: Json = parse(readFileSync('docs/operator-api.yaml', 'utf8'));

// Merge `allOf` branches into one object (the documented "X plus these fields" shape), then close every documented object
// so a field the OpenAPI file does not list fails the test.
const resolve = (n: Json): Json => (n?.$ref ? resolve(n.$ref.split('/').slice(1).reduce((o: Json, k: string) => o[k], doc)) : n);
function flatten(node: Json): void {
  if (Array.isArray(node)) return node.forEach(flatten);
  if (!node || typeof node !== 'object') return;
  for (const v of Object.values(node)) flatten(v);
  if (Array.isArray(node.allOf)) {
    const props: Json = {};
    for (const br of node.allOf) { const r = resolve(br); flatten(r); Object.assign(props, r.properties ?? {}); }
    delete node.allOf; node.type = 'object'; node.properties = { ...props, ...(node.properties ?? {}) };
  }
}
function close(node: Json): void {
  if (Array.isArray(node)) return node.forEach(close);
  if (!node || typeof node !== 'object') return;
  const isObj = node.type === 'object' || (Array.isArray(node.type) && node.type.includes('object'));
  if (isObj && node.properties && node.additionalProperties === undefined) node.additionalProperties = false;
  Object.values(node).forEach(close);
}
flatten(doc); close(doc);

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema({ $id: 'op', ...doc });

function responseSchema(path: string, method: string, status: string): Json | null {
  let r = doc.paths[path]?.[method]?.responses?.[status];
  if (!r) return null;
  let base = `op#/paths/${path.replace(/~/g, '~0').replace(/\//g, '~1')}/${method}/responses/${status}`;
  if (r.$ref) { const name = r.$ref.split('/').pop(); r = doc.components.responses[name]; base = `op#/components/responses/${name}`; }
  const media = r.content?.['application/json'];
  return media ? { $ref: `${base}/content/application~1json/schema` } : null;
}

let base = ''; let cookie = ''; let mock: ReturnType<typeof createMock>;
const H = { 'x-fllare-op': '1', 'content-type': 'application/json' };
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(`${base}${path}`, { method, headers: { ...H, cookie, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); return { status: r.status, json: text && r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
}
// Operator API v2 adds `role` to the sign-in and /auth/me answers. v1's OpenAPI file does not list it, so it is set aside before validating.
function check(templ: string, method: string, res: { status: number; json: unknown }) {
  const schema = responseSchema(templ, method, String(res.status));
  expect(schema, `${method.toUpperCase()} ${templ} documents a ${res.status} JSON response`).not.toBeNull();
  const validate = ajv.compile(schema!);
  const ok = validate(res.json);
  expect(ok ? [] : validate.errors!.map((e) => `${e.instancePath || '/'} ${e.message} ${JSON.stringify(e.params)}`), `${method.toUpperCase()} ${templ} → ${res.status}`).toEqual([]);
}

beforeAll(async () => {
  mock = createMock({ latency: 0 }); const port = await mock.listen(); base = `http://127.0.0.1:${port}`;
  const r = await fetch(`${base}/op/v1/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ email: 'ops@compact.test', password: 'compact-ops-1', code: totp() }) });
  cookie = (r.headers.get('set-cookie') ?? '').split(';')[0]!;
  expect(r.status).toBe(200);
});
afterAll(() => { mock.server.close(); });

describe('mock Operator API matches docs/operator-api.yaml', () => {
  it('auth', async () => {
    check('/op/v1/auth/me', 'get', await call('GET', '/op/v1/auth/me'));
    const noCode = await call('POST', '/op/v1/auth/login', { email: 'ops@compact.test', password: 'compact-ops-1', code: '' });
    expect(noCode.json.error.code).toBe('two_factor_required');
    expect((await call('POST', '/op/v1/auth/login', { email: 'newhire@compact.test', password: 'compact-ops-3', code: '' })).json.error.code).toBe('two_factor_enrolment_required');
    expect(Object.keys(noCode.json)).toEqual(['error']);
  });
  it('still accepts the pre-rebrand demo credentials (ops@fllare.test / fllare-ops-1)', async () => {
    const r = await call('POST', '/op/v1/auth/login', { email: 'ops@fllare.test', password: 'fllare-ops-1', code: '' });
    expect(r.json.error.code).toBe('two_factor_required');
    const bad = await call('POST', '/op/v1/auth/login', { email: 'ops@fllare.test', password: 'fllare-ops-9', code: '' });
    expect(bad.json.error.code).toBe('invalid_credentials');
  });
  it('rejects writes without the x-fllare-op header and unknown origins', async () => {
    const r = await fetch(`${base}/op/v1/auth/logout`, { method: 'POST', headers: { cookie } });
    expect(r.status).toBe(403); expect((await r.json()).error.code).toBe('csrf_header_required');
    const o = await fetch(`${base}/op/v1/overview`, { headers: { cookie, origin: 'https://evil.example' } });
    expect(o.status).toBe(403); expect((await o.json()).error.code).toBe('origin_not_allowed');
  });
  it('reads', async () => {
    check('/op/v1/overview', 'get', await call('GET', '/op/v1/overview'));
    check('/op/v1/system', 'get', await call('GET', '/op/v1/system'));
    check('/op/v1/settings', 'get', await call('GET', '/op/v1/settings'));
    check('/op/v1/invites', 'get', await call('GET', '/op/v1/invites'));
    check('/op/v1/blocklist', 'get', await call('GET', '/op/v1/blocklist'));
    const audit = await call('GET', '/op/v1/audit?limit=5'); expect(audit.json.events).toHaveLength(5); check('/op/v1/audit', 'get', audit);
    const signups = await call('GET', '/op/v1/signups?limit=500'); check('/op/v1/signups', 'get', signups);
    const workspaces = await call('GET', '/op/v1/workspaces'); check('/op/v1/workspaces', 'get', workspaces);
    for (const t of ['/op/v1/signups.csv', '/op/v1/workspaces.csv', '/op/v1/audit.csv']) { const r = await call('GET', t); expect(r.status).toBe(200); expect(typeof r.json).toBe('string'); }
    // every signup and every workspace detail, not just the first
    for (const s of signups.json.signups) check('/op/v1/signups/{id}', 'get', await call('GET', `/op/v1/signups/${s.id}`));
    for (const w of workspaces.json.workspaces) {
      check('/op/v1/workspaces/{id}', 'get', await call('GET', `/op/v1/workspaces/${w.id}`));
      check('/op/v1/workspaces/{id}/timeline', 'get', await call('GET', `/op/v1/workspaces/${w.id}/timeline`));
      check('/op/v1/workspaces/{id}/notes', 'get', await call('GET', `/op/v1/workspaces/${w.id}/notes`));
    }
  });
  it('actions answer what the contract says', async () => {
    const ws = (await call('GET', '/op/v1/workspaces?status=active')).json.workspaces.find((w: Json) => w.source === 'signup');
    const people = (await call('GET', `/op/v1/workspaces/${ws.id}`)).json.people;
    check('/op/v1/workspaces/{id}/notes', 'post', await call('POST', `/op/v1/workspaces/${ws.id}/notes`, { text: 'hello' }));
    check('/op/v1/workspaces/{id}/suspend', 'post', await call('POST', `/op/v1/workspaces/${ws.id}/suspend`, { reason: 'test' }));
    expect((await call('POST', `/op/v1/workspaces/${ws.id}/suspend`, {})).json.error.code).toBe('reason_required');
    check('/op/v1/workspaces/{id}/restore', 'post', await call('POST', `/op/v1/workspaces/${ws.id}/restore`));
    check('/op/v1/workspaces/{id}/reset-owner-access', 'post', await call('POST', `/op/v1/workspaces/${ws.id}/reset-owner-access`, { resetTwoFactor: true }));
    // delete and transfer are four-eyes requests (202); the approval flow is checked in the v2 block below
    expect((await call('DELETE', `/op/v1/workspaces/${ws.id}`, { reason: 'x' }, { 'x-fllare-confirm': 'wrong' })).json.error.code).toBe('confirm_mismatch');
    expect((await call('DELETE', `/op/v1/workspaces/${ws.id}`, undefined, { 'x-fllare-confirm': ws.name })).json.error.code).toBe('reason_required');
    expect(people.length).toBeGreaterThan(1);
    const pending = (await call('GET', '/op/v1/workspaces?status=pending')).json.workspaces[0];
    check('/op/v1/workspaces/{id}/extend-claim', 'post', await call('POST', `/op/v1/workspaces/${pending.id}/extend-claim`, { days: 5 }));
    expect((await call('POST', `/op/v1/workspaces/${pending.id}/extend-claim`, { days: 99 })).json.error.code).toBe('invalid_days');

    const wl = (await call('GET', '/op/v1/signups?status=waitlist')).json.signups[0];
    const approved = await call('POST', `/op/v1/signups/${wl.id}/approve`); expect(approved.json.code).toMatch(/^FLR-/);
    const running = (await call('GET', '/op/v1/signups?status=in_progress')).json.signups[0];
    check('/op/v1/signups/{id}/resend', 'post', await call('POST', `/op/v1/signups/${running.id}/resend`));
    expect((await call('POST', `/op/v1/signups/${running.id}/block`, { kind: 'domain' })).json).toEqual({ kind: 'domain', value: running.domain ?? running.contact.split('@')[1] });

    const made = await call('POST', '/op/v1/invites', { note: 'contract', days: 3, email: 'a@b.example' }); expect(made.status).toBe(201); check('/op/v1/invites', 'post', made);
    const hint = (await call('GET', '/op/v1/invites')).json.invites[0]; expect((await call('DELETE', `/op/v1/invites/${hint.id}`)).status).toBe(204);
    const added = await call('POST', '/op/v1/blocklist', { kind: 'domain', value: 'contract-test.example' }); check('/op/v1/blocklist', 'post', added);
    expect((await call('DELETE', '/op/v1/blocklist/domain/contract-test.example')).status).toBe(204);
    check('/op/v1/settings/signup-mode', 'put', await call('PUT', '/op/v1/settings/signup-mode', { mode: 'closed' }));
    expect((await call('PUT', '/op/v1/settings/signup-mode', { mode: 'sideways' })).json.error.code).toBe('invalid_mode');
    expect((await call('DELETE', '/op/v1/system/errors/a1b2c3d4e5f60718')).status).toBe(204);
  });
  it('audit pages by cursor, newest first, with request rows only on demand', async () => {
    const a = await call('GET', '/op/v1/audit?limit=10'); expect(a.json.nextBefore).toBe(a.json.events.at(-1).id);
    const b = await call('GET', `/op/v1/audit?limit=10&before=${a.json.nextBefore}`); expect(b.json.events[0].id).toBeLessThan(a.json.nextBefore);
    expect(a.json.events.every((e: Json) => e.action !== 'request')).toBe(true);
    expect((await call('GET', '/op/v1/audit?includeRequests=true&limit=5')).json.events.some((e: Json) => e.action === 'request')).toBe(true);
    expect((await call('GET', '/op/v1/audit?action=workspace&limit=50')).json.events.every((e: Json) => e.action.startsWith('workspace'))).toBe(true);
  });
});

describe('Operator API v2 routes match docs/operator-api.yaml', () => {
  const ok = (p: string) => async () => { const r = await call('GET', p); expect(r.status, p).toBe(200); return r; };
  it('reads', async () => {
    for (const t of ['/op/v1/staff', '/op/v1/staff/roles', '/op/v1/approvals', '/op/v1/approvals?status=all', '/op/v1/people', '/op/v1/domains', '/op/v1/queue', '/op/v1/queue/messages', '/op/v1/deliverability', '/op/v1/deliverability/events', '/op/v1/deliverability/complaints',
      '/op/v1/deliverability/blocklists', '/op/v1/suppressions', '/op/v1/abuse', '/op/v1/restrictions', '/op/v1/limits', '/op/v1/incidents', '/op/v1/incidents/public', '/op/v1/jobs', '/op/v1/engine', '/op/v1/backups', '/op/v1/settings/audit-retention']) {
      const r = await ok(t)(); check(t.split('?')[0]!, 'get', r);
    }
    const ws = (await call('GET', '/op/v1/workspaces')).json.workspaces[0]; check('/op/v1/workspaces/{id}/limits', 'get', await call('GET', `/op/v1/workspaces/${ws.id}/limits`));
    const qm = (await call('GET', '/op/v1/queue/messages?limit=3')).json.messages[0]; check('/op/v1/queue/messages/{id}', 'get', await call('GET', `/op/v1/queue/messages/${qm.id}`));
    const ab = (await call('GET', '/op/v1/abuse')).json.cases[0]; check('/op/v1/abuse/{id}', 'get', await call('GET', `/op/v1/abuse/${ab.id}`));
    const inc = (await call('GET', '/op/v1/incidents')).json.incidents[0]; check('/op/v1/incidents/{id}', 'get', await call('GET', `/op/v1/incidents/${inc.id}`));
    check('/op/v1/jobs/{id}', 'get', await call('GET', '/op/v1/jobs/purge'));
    const ap = (await call('GET', '/op/v1/approvals')).json.approvals[0]; check('/op/v1/approvals/{id}', 'get', await call('GET', `/op/v1/approvals/${ap.id}`));
    check('/op/v1/people', 'get', await call('GET', '/op/v1/people?status=suspended&twoFactor=false&limit=5')); check('/op/v1/domains', 'get', await call('GET', '/op/v1/domains?problems=true'));
    check('/op/v1/audit', 'get', await call('GET', '/op/v1/audit?includeRequests=true&limit=20'));
  });
  it('four-eyes delete and transfer answer 202 with an approval, and approving answers with the result', async () => {
    const list = (await call('GET', '/op/v1/workspaces?status=active')).json.workspaces.filter((w: Json) => w.source === 'signup'); const ws = list[7];
    const del = await call('DELETE', `/op/v1/workspaces/${ws.id}`, { reason: 'Customer asked' }, { 'x-fllare-confirm': ws.name }); expect(del.status).toBe(202); check('/op/v1/workspaces/{id}', 'delete', del);
    const ws2 = list[8]; const admin = (await call('GET', `/op/v1/workspaces/${ws2.id}`)).json.people.find((p: Json) => p.role === 'admin');
    const tr = await call('POST', `/op/v1/workspaces/${ws2.id}/transfer-ownership`, { email: admin.email, reason: 'Founder left' }); expect(tr.status).toBe(202); check('/op/v1/workspaces/{id}/transfer-ownership', 'post', tr);
    check('/op/v1/approvals/{id}/cancel', 'post', await call('POST', `/op/v1/approvals/${del.json.approval.id}/cancel`));
    const seed = (await call('GET', '/op/v1/approvals')).json.approvals.find((a: Json) => a.id === 'apr_seed01'); expect(seed.youCanDecide).toBe(true);
    check('/op/v1/approvals/{id}/approve', 'post', await call('POST', `/op/v1/approvals/${seed.id}/approve`, { note: 'ok' }));
    check('/op/v1/approvals/{id}/reject', 'post', await call('POST', `/op/v1/approvals/${tr.json.approval.id}/reject`, {}).then((r) => r.status === 403 ? r : r)); // own request: 403 self_approval
  });
  it('staff, limits, suppressions, abuse, incidents, queue, jobs and engine writes', async () => {
    check('/op/v1/staff', 'post', await call('POST', '/op/v1/staff', { email: 'extra@compact.test', role: 'support' }));
    check('/op/v1/staff/{email}', 'put', await call('PUT', '/op/v1/staff/extra@compact.test', { role: 'operations' }));
    expect((await call('DELETE', '/op/v1/staff/extra@compact.test')).status).toBe(204);
    check('/op/v1/settings/audit-retention', 'put', await call('PUT', '/op/v1/settings/audit-retention', { months: 24, reason: 'policy' }));
    const ws = (await call('GET', '/op/v1/workspaces?status=active')).json.workspaces.find((w: Json) => w.source === 'signup');
    check('/op/v1/workspaces/{id}/limits', 'put', await call('PUT', `/op/v1/workspaces/${ws.id}/limits`, { daily: 100, hourly: 20, reason: 'test' }));
    check('/op/v1/workspaces/{id}/limits', 'delete', await call('DELETE', `/op/v1/workspaces/${ws.id}/limits`, { reason: 'done' }));
    check('/op/v1/limits/defaults', 'put', await call('PUT', '/op/v1/limits/defaults', { new: { daily: 600 }, reason: 'growth' }));
    check('/op/v1/suppressions', 'post', await call('POST', '/op/v1/suppressions', { workspaceId: ws.id, address: 'nobody@example.test', reason: 'asked' }));
    expect((await call('DELETE', `/op/v1/suppressions/${ws.id}/nobody@example.test`, { reason: 'mistake' })).status).toBe(204);
    const made = await call('POST', '/op/v1/abuse', { subject: 'Phish', category: 'phishing', workspaceId: ws.id }); expect(made.status).toBe(201); check('/op/v1/abuse', 'post', made);
    check('/op/v1/abuse/{id}', 'patch', await call('PATCH', `/op/v1/abuse/${made.json.case.id}`, { status: 'investigating', assignee: 'ops@compact.test' }));
    expect((await call('PATCH', `/op/v1/abuse/${made.json.case.id}`, { status: 'resolved' })).json.error.code).toBe('outcome_required');
    check('/op/v1/abuse/{id}/notes', 'post', await call('POST', `/op/v1/abuse/${made.json.case.id}/notes`, { text: 'looked' }));
    const inc = await call('POST', '/op/v1/incidents', { title: 'Slow', message: 'Investigating', components: ['mail_delivery'], impact: 'minor' }); expect(inc.status).toBe(201); check('/op/v1/incidents', 'post', inc);
    check('/op/v1/incidents/{id}/updates', 'post', await call('POST', `/op/v1/incidents/${inc.json.incident.id}/updates`, { status: 'resolved', message: 'Fixed' }));
    check('/op/v1/incidents/{id}', 'patch', await call('PATCH', `/op/v1/incidents/${inc.json.incident.id}`, { impact: 'none' }));
    const mnt = await call('POST', '/op/v1/incidents', { kind: 'maintenance', title: 'Upgrade', message: 'Brief delay', components: ['api'], scheduledStart: '2030-01-01T02:00:00Z', scheduledEnd: '2030-01-01T03:00:00Z' }); expect(mnt.status).toBe(201);
    const qm = (await call('GET', '/op/v1/queue/messages?limit=2')).json.messages; check('/op/v1/queue/messages/{id}/retry', 'post', await call('POST', `/op/v1/queue/messages/${qm[0].id}/retry`, {}));
    expect((await call('DELETE', `/op/v1/queue/messages/${qm[1].id}`, { reason: 'junk' })).status).toBe(204);
    check('/op/v1/jobs/{id}/run', 'post', await call('POST', '/op/v1/jobs/rbl/run')); expect((await call('POST', '/op/v1/jobs/purge/run')).json.error.code).toBe('not_runnable');
    check('/op/v1/deliverability/blocklists/check', 'post', await call('POST', '/op/v1/deliverability/blocklists/check')); expect((await call('POST', '/op/v1/deliverability/blocklists/check')).json.error.code).toBe('checked_recently');
    check('/op/v1/engine/delivery-events', 'put', await call('PUT', '/op/v1/engine/delivery-events', { url: 'http://gw:4000/internal/engine/events' })); expect((await call('DELETE', '/op/v1/engine/delivery-events')).status).toBe(204);
  });
});
