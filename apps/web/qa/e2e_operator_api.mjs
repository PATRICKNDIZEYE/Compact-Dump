// The Operator API against the real dev stack (gateway + Stalwart), on throwaway reserved names:
//   - a customer session and a workspace admin get nothing; amara@ (an operator) signs in with password + TOTP;
//     CORS answers the admin app's origin only;
//   - the overview counts a new signup; an abandoned signup is listed;
//   - suspend and restore a fresh workspace (its owner is refused, then let in);
//   - deletion: typed name, then a four-eyes request (self-approval refused), cancelled;
//   - system health (engine pin, jobs), the platform audit trail;
//   - a blocklist entry takes effect at signup at once, and is removed.
// Cleans up: the workspace, its mailboxes and domain, drafts, the blocklist entry, and amara's two-step sign-in.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { operatorSession, operatorUrl } from './operator_lib.mjs';
import { BASE } from './ops_lib.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const LOG = process.env.GATEWAY_LOG || '/tmp/fllare_qa/gateway.log';
const ts = Date.now().toString().slice(-8);
const DOMAIN = `opapi-${ts}.test`;
const PERSONAL = `opapi-personal-${ts}.test`;
const OWNER_PW = 'Blue-harbour-lantern-42';
const fail = (m) => { throw new Error(m); };
let op = null;

const signup = async (method, p, token, body) => {
  const r = await fetch(`${BASE}${p}`, { method, headers: { 'x-fllare-request': '1', ...(token ? { 'x-fllare-signup': token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null), cookie: r.headers.get('set-cookie')?.split(';')[0] };
};
function codeFor(to) {
  const m = readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes('DEV ONLY system mail') && l.includes(to)).at(-1)?.match(/secret="?([^"\s]+)"?/);
  return m?.[1];
}
const company = { companyName: 'Opapi Ltd', website: '', size: '1-9', industry: 'Technology', currentProvider: 'none', plannedMailboxes: 2 };

try {
  const opBase = operatorUrl();
  // A customer session is not an operator session.
  const c = await signup('POST', '/api/v1/auth/login', null, { email: 'kwame@fllare.test', password: 'fllare-dev-1' });
  const denied = await fetch(`${opBase}/op/v1/overview`, { headers: { cookie: c.cookie } });
  if (denied.status !== 401) fail(`a customer session reached the Operator API (${denied.status})`);
  const notOp = await fetch(`${opBase}/op/v1/auth/login`, { method: 'POST', headers: { 'x-fllare-op': '1', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'kwame@fllare.test', password: 'fllare-dev-1', code: '123456' }) });
  if (notOp.status !== 401) fail(`kwame signed in to the Operator API (${notOp.status})`);
  const pre = await fetch(`${opBase}/op/v1/overview`, { method: 'OPTIONS', headers: { origin: 'http://127.0.0.1:5180', 'access-control-request-method': 'GET' } });
  if (pre.headers.get('access-control-allow-origin') !== 'http://127.0.0.1:5180' || pre.headers.get('access-control-allow-credentials') !== 'true') fail('CORS for the admin app origin is missing');
  const evil = await fetch(`${opBase}/op/v1/auth/me`, { headers: { origin: 'https://evil.example' } });
  if (evil.status !== 403) fail(`another origin was not refused (${evil.status})`);
  console.log('1. Customer sessions and non-operators are refused; CORS answers the admin app only');

  op = await operatorSession();
  const before = (await op.call('GET', '/op/v1/overview')).json;

  // A throwaway workspace (domain without email: pending) and an abandoned draft.
  const contact = `owner@${PERSONAL}`;
  let r = await signup('POST', '/api/v1/signup/start', null, { name: 'Opal Api', email: contact, title: 'Founder' });
  if (r.status !== 201) fail(`signup start: ${r.status} ${JSON.stringify(r.json)}`);
  const tok = r.json.token;
  await signup('PUT', '/api/v1/signup/draft/company', tok, company);
  await signup('PUT', '/api/v1/signup/draft/domain', tok, { choice: 'no_email', domain: DOMAIN, localPart: 'opal' });
  await signup('POST', '/api/v1/signup/code', tok);
  await new Promise((res) => setTimeout(res, 300));
  r = await signup('POST', '/api/v1/signup/verify', tok, { code: codeFor(contact) });
  if (r.json?.step !== 'secure') fail(`verify: ${JSON.stringify(r.json)}`);
  r = await signup('POST', '/api/v1/signup/create', tok, { password: OWNER_PW, acceptTerms: true, termsVersion: r.json.termsVersion });
  if (r.status !== 201) fail(`create: ${r.status} ${JSON.stringify(r.json)}`);
  const left = await signup('POST', '/api/v1/signup/start', null, { name: 'Left Behind', email: `left@${PERSONAL}`, title: 'CEO' });
  await signup('PUT', '/api/v1/signup/draft/company', left.json.token, company);
  execFileSync('sqlite3', [process.env.FLLARE_DB || path.join(ROOT, 'dev/fllare.db'), `UPDATE signup_drafts SET updated_at = updated_at - 259200 WHERE email = 'left@${PERSONAL}'`]);

  const after = (await op.call('GET', '/op/v1/overview')).json;
  const created = (o) => o.funnel.find((f) => f.id === 'workspace_created').count;
  if (after.signups.today !== before.signups.today + 2) fail(`signups today ${before.signups.today} → ${after.signups.today}`);
  if (created(after) !== created(before) + 1) fail('the funnel did not count the new workspace');
  console.log(`2. Overview: signups today ${before.signups.today} → ${after.signups.today}, workspaces created (30 d) ${created(before)} → ${created(after)}, ${after.alerts.length} alerts`);
  const ab = (await op.call('GET', `/op/v1/signups?status=abandoned&q=${PERSONAL}`)).json;
  if (ab.total !== 1 || ab.signups[0].contact !== `left@${PERSONAL}` || ab.signups[0].step !== 'company') fail(`abandoned signup: ${JSON.stringify(ab)}`);
  console.log('3. The abandoned signup is listed with the step it reached');

  const ws = (await op.call('GET', `/op/v1/workspaces?q=${DOMAIN}`)).json.workspaces[0];
  if (ws.domain.proof !== 'pending' || ws.claim.daysLeft !== 14) fail(`workspace row: ${JSON.stringify(ws)}`);
  const login = () => fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: contact, password: OWNER_PW }) }).then((x) => x.status);
  if ((await op.call('POST', `/op/v1/workspaces/${ws.id}/suspend`, { reason: 'e2e' })).status !== 200) fail('suspend');
  if (await login() !== 403) fail('a suspended owner signed in');
  if ((await op.call('POST', `/op/v1/workspaces/${ws.id}/restore`)).status !== 200) fail('restore');
  if (await login() !== 200) fail('the restored owner cannot sign in (with the contact address)');
  console.log('4. Suspend and restore (the owner signs in with the contact address again)');
  const wrong = await op.call('DELETE', `/op/v1/workspaces/${ws.id}`, { reason: 'e2e' }, { 'x-fllare-confirm': 'wrong' });
  if (wrong.status !== 400) fail('delete without the typed name');
  // Deleting needs a second Owner (four eyes): the request waits, nothing changes, and the requester cancels it.
  const del = await op.call('DELETE', `/op/v1/workspaces/${ws.id}`, { reason: 'e2e' }, { 'x-fllare-confirm': 'Opapi Ltd' });
  if (del.status !== 202 || del.json.approval.status !== 'pending') fail(`delete request: ${JSON.stringify(del.json)}`);
  const self = await op.call('POST', `/op/v1/approvals/${del.json.approval.id}/approve`, {});
  if (self.status !== 403 || self.json.error.code !== 'self_approval') fail('the requester approved their own deletion');
  if (await login() !== 200) fail('the workspace changed before a second approval');
  if ((await op.call('POST', `/op/v1/approvals/${del.json.approval.id}/cancel`)).json.approval.status !== 'cancelled') fail('cancel the deletion request');
  const tl = (await op.call('GET', `/op/v1/workspaces/${ws.id}/timeline`)).json.events.map((e) => e.action);
  for (const a of ['signup.create', 'domain.claim', 'workspace.suspend', 'approval.request', 'approval.cancel']) if (!tl.includes(a)) fail(`${a} missing from the timeline: ${tl}`);
  console.log('5. Deletion needs the typed name and a second Owner: the request waits, self-approval is refused, it is cancelled; all on the timeline');

  const h = (await op.call('GET', '/op/v1/system')).json;
  if (!h.engine.reachable || h.engine.pinnedVersion !== 'v1.2.1') fail(`engine: ${JSON.stringify(h.engine)}`);
  if (!h.jobs.some((j) => j.status === 'ok')) fail('no background job reported');
  console.log(`6. System health: engine ${h.engine.pinnedVersion} reachable, jobs ${h.jobs.map((j) => `${j.id}:${j.status}`).join(' ')}`);

  if ((await op.call('POST', '/op/v1/blocklist', { kind: 'domain', value: `blocked-${ts}.test`, note: 'e2e' })).status !== 201) fail('blocklist add');
  const b = await signup('POST', '/api/v1/signup/start', null, { name: 'B', email: `x@blocked-${ts}.test`, title: 'B' });
  if (b.status !== 403 || b.json?.error?.code !== 'blocked') fail(`a blocked domain could start (${b.status})`);
  if ((await op.call('DELETE', `/op/v1/blocklist/domain/blocked-${ts}.test`)).status !== 204) fail('blocklist remove');
  console.log('7. A blocked domain is refused at signup at once; the entry is removed');
  const audit = (await op.call('GET', '/op/v1/audit?limit=50')).json.events.map((e) => e.action);
  for (const a of ['blocklist.remove', 'blocklist.add', 'approval.cancel', 'approval.request', 'workspace.restore', 'workspace.suspend', 'auth.login']) if (!audit.includes(a)) fail(`${a} missing from the platform audit: ${audit}`);
  console.log('8. Every action is in the platform audit trail');
  console.log('OK');
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  if (op) await op.done().catch((e) => { console.error('cleanup:', e.message); process.exitCode = 1; });
  for (const d of [DOMAIN, PERSONAL]) {
    try { execFileSync('python3', [path.join(ROOT, 'scripts/e2e_cleanup_workspace.py'), d], { stdio: 'inherit' }); } catch (e) { console.error('cleanup:', e.message); }
  }
}
