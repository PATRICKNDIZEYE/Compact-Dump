// Operator API v2 against a real gateway and the real mail engine, on throwaway reserved names only.
//
//   FLLARE_URL=http://127.0.0.1:4300 FLLARE_OPERATOR_URL=http://127.0.0.1:4301 GATEWAY_LOG=/tmp/fllare_opv2/gateway.log \
//   FLLARE_DB=/tmp/fllare_opv2/fllare.db ENGINE_EVENTS_URL=http://host.docker.internal:4300/internal/engine/events \
//   STALWART_URL=… STALWART_ADMIN_USER=… STALWART_ADMIN_PASSWORD=… node apps/web/qa/e2e_operator_v2.mjs
//
// The gateway must run with FLLARE_ENGINE_EVENTS_SECRET set, FLLARE_ABUSE_MAILBOX=abuse@opv2e2e.test, and its own
// database (this suite turns on two-step sign-in for amara@ in that database). It covers:
//   staff and roles (Owner from FLLARE_OPERATORS, then Operations, Support and a second Owner, each with TOTP);
//   a role refused server-side; the engine's delivery events connected to the gateway; a real permanent bounce
//   (a .invalid domain) arriving as a signed event, auto-suppressing the address, and the next send refused;
//   a real waiting message in the engine's queue (to an unroutable test address) (by destination, error, cancel); the abuse mailbox turned into a
//   case linked to the organization; a feedback-loop complaint (ARF) parsed by the engine and read by the gateway;
//   DNS blocklist checks against the real lists; incidents; jobs; four-eyes deletion (self-approval refused, the
//   second Owner approves, sign-in refused); the audit trail's before/after values.
// Cleanup: the webhook, the complaint report, queued messages, every throwaway mailbox and domain.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { totp } from './totp.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BASE = (process.env.FLLARE_URL || 'http://127.0.0.1:4300').replace(/\/$/, '');
const OP = (process.env.FLLARE_OPERATOR_URL || 'http://127.0.0.1:4301').replace(/\/$/, '');
const LOG = process.env.GATEWAY_LOG || '/tmp/fllare_opv2/gateway.log';
const HOOK_URL = process.env.ENGINE_EVENTS_URL || 'http://host.docker.internal:4300/internal/engine/events';
const SW = process.env.STALWART_URL || 'http://127.0.0.1:8081';
const SW_AUTH = 'Basic ' + Buffer.from(`${process.env.STALWART_ADMIN_USER || 'admin'}:${process.env.STALWART_ADMIN_PASSWORD}`).toString('base64');
const ts = Date.now().toString().slice(-8);
const STAFF_DOMAIN = 'opv2e2e.test';
const ORG = `opv2org-${ts}.test`;
const PW = 'fllare-dev-1';
const STAFF_PW = 'Zq-opv2-staff-pelican-71!';
const OWNER_PW = 'Blue-harbour-lantern-42';
const NX = `nobody@opv2-nx-${ts}.invalid`;
const fail = (m) => { throw new Error(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanup = { queue: [], arf: false };

async function engine(calls) {
  const r = await fetch(`${SW}/jmap/`, { method: 'POST', headers: { authorization: SW_AUTH, 'content-type': 'application/json' }, body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'], methodCalls: calls }) });
  if (!r.ok) fail(`engine ${r.status}`);
  return (await r.json()).methodResponses;
}

async function call(base, cookie, method, p, body, headers = {}) {
  const r = await fetch(`${base}${p}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), 'x-fllare-op': '1', 'x-fllare-request': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: r.status, json, headers: r.headers, cookie: r.headers.get('set-cookie')?.split(';')[0] };
}

async function freshCode(secret) {
  await sleep(30000 - (Date.now() % 30000) + 300);
  return totp(secret);
}

/** Turn on two-step sign-in through the customer API, then sign in to the Operator API: the operator cookie. */
async function staffSession(email, password) {
  const c = await call(BASE, null, 'POST', '/api/v1/auth/login', { email, password });
  if (c.status !== 200 || !c.cookie) fail(`customer sign-in ${email}: ${c.status} ${JSON.stringify(c.json)}`);
  const setup = await call(BASE, c.cookie, 'POST', '/api/v1/account/2fa/setup');
  if (setup.status !== 200) fail(`2FA setup ${email}: ${setup.status} ${JSON.stringify(setup.json)}`);
  const en = await call(BASE, c.cookie, 'POST', '/api/v1/account/2fa/enable', { code: totp(setup.json.secret) });
  if (en.status !== 200) fail(`2FA enable ${email}: ${en.status}`);
  const login = await call(OP, null, 'POST', '/op/v1/auth/login', { email, password, code: await freshCode(setup.json.secret) });
  if (login.status !== 200) fail(`operator sign-in ${email}: ${login.status} ${JSON.stringify(login.json)}`);
  return { cookie: login.cookie, me: login.json };
}

function codeFor(to) {
  const m = readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes('DEV ONLY system mail') && l.includes(to)).at(-1)?.match(/secret="?([^"\s]+)"?/);
  return m?.[1];
}

/** JMAP through the gateway with a customer session: send one message. */
async function send(cookie, from, to, subject) {
  const sess = await fetch(`${BASE}/jmap/session`, { headers: { cookie, 'x-fllare-request': '1' } }).then((r) => r.json());
  const acc = sess.primaryAccounts['urn:ietf:params:jmap:mail'];
  const j = async (calls) => call(BASE, cookie, 'POST', '/jmap/', { using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'], methodCalls: calls });
  const meta = await j([['Identity/get', { accountId: acc }, 'i'], ['Mailbox/get', { accountId: acc, properties: ['role'] }, 'm']]);
  const identity = meta.json.methodResponses[0][1].list[0].id;
  const drafts = meta.json.methodResponses[1][1].list.find((m) => m.role === 'drafts').id;
  return j([
    ['Email/set', { accountId: acc, create: { m: { mailboxIds: { [drafts]: true }, from: [{ email: from }], to: [{ email: to }], subject, textBody: [{ partId: '1', type: 'text/plain' }], bodyValues: { 1: { value: 'Operator API v2 e2e.' } } } } }, 'e'],
    ['EmailSubmission/set', { accountId: acc, create: { s: { identityId: identity, emailId: '#m' } } }, 's'],
  ]);
}

async function until(what, f, seconds = 90) {
  for (let i = 0; i < seconds; i++) {
    const v = await f();
    if (v) return v;
    await sleep(1000);
  }
  fail(`timed out waiting for ${what}`);
}

let orgId = null;
let owner = null;
const DB = process.env.FLLARE_DB || '';
if (!DB.startsWith('/tmp/')) fail('FLLARE_DB must be the test gateway\'s own database under /tmp (this suite turns on two-step sign-in for amara@ there)');
try {
  // A previous run's two-step enrolments in the test gateway's own database.
  execFileSync('sqlite3', [DB, `DELETE FROM mfa WHERE email = 'amara@fllare.test' OR email LIKE '%@${STAFF_DOMAIN}'; DELETE FROM recovery_codes WHERE email = 'amara@fllare.test' OR email LIKE '%@${STAFF_DOMAIN}';`]);
  // 0. Throwaway staff mailboxes (and the abuse mailbox) in the engine.
  let r = await engine([['x:Domain/query', { filter: { name: STAFF_DOMAIN } }, 'q']]);
  let did = r[0][1].ids[0];
  if (!did) did = (await engine([['x:Domain/set', { create: { d: { name: STAFF_DOMAIN } } }, 'c']]))[0][1].created.d.id;
  const accounts = {};
  for (const local of ['owner2', 'ops', 'support', 'abuse', 'postmaster']) {
    const c = await engine([['x:Account/set', { create: { u: { '@type': 'User', name: local, domainId: did, credentials: { 0: { '@type': 'Password', secret: STAFF_PW } } } } }, 'c']]);
    accounts[local] = c[0][1].created?.u?.id ?? 'exists';
  }
  console.log(`0. Throwaway mailboxes on ${STAFF_DOMAIN}: owner2, ops, support, abuse, postmaster`);

  // 1. Staff and roles.
  owner = await staffSession('amara@fllare.test', PW);
  if (owner.me.role !== 'owner' || !owner.me.permissions.includes('staff.manage')) fail(`amara should be the bootstrap Owner: ${JSON.stringify(owner.me)}`);
  const o = (m, p, b, h) => call(OP, owner.cookie, m, p, b, h);
  for (const [local, role] of [['owner2', 'owner'], ['ops', 'operations'], ['support', 'support']]) {
    const a = await o('POST', '/op/v1/staff', { email: `${local}@${STAFF_DOMAIN}`, role });
    if (a.status !== 201) fail(`add ${local}: ${a.status} ${JSON.stringify(a.json)}`);
  }
  const [owner2, ops, support] = [await staffSession(`owner2@${STAFF_DOMAIN}`, STAFF_PW), await staffSession(`ops@${STAFF_DOMAIN}`, STAFF_PW), await staffSession(`support@${STAFF_DOMAIN}`, STAFF_PW)];
  const as = (s) => (m, p, b, h) => call(OP, s.cookie, m, p, b, h);
  const [o2, op, sup] = [as(owner2), as(ops), as(support)];
  console.log(`1. Staff: amara (${owner.me.role}), owner2 (${owner2.me.role}), ops (${ops.me.role}, ${ops.me.permissions.length} permissions), support (${support.me.role}, ${support.me.permissions.length} permissions); all with TOTP`);

  // 2. A throwaway customer organization (signup with a code to the work address).
  const contact = `owner@${ORG}`;
  r = await call(BASE, null, 'POST', '/api/v1/signup/start', { name: 'Opv2 Owner', email: contact, title: 'Founder' });
  const tok = r.json.token;
  const sh = { 'x-fllare-signup': tok };
  await call(BASE, null, 'PUT', '/api/v1/signup/draft/company', { companyName: 'Opv2 Ltd', website: ORG, size: '1-9', industry: 'Technology', currentProvider: 'none', plannedMailboxes: 2 }, sh);
  await call(BASE, null, 'PUT', '/api/v1/signup/draft/domain', { choice: 'email' }, sh);
  await call(BASE, null, 'POST', '/api/v1/signup/code', undefined, sh);
  await sleep(300);
  r = await call(BASE, null, 'POST', '/api/v1/signup/verify', { code: codeFor(contact) }, sh);
  r = await call(BASE, null, 'POST', '/api/v1/signup/create', { password: OWNER_PW, acceptTerms: true, termsVersion: r.json.termsVersion }, sh);
  if (r.status !== 201) fail(`signup create: ${r.status} ${JSON.stringify(r.json)}`);
  const customer = r.cookie;
  orgId = (await o('GET', `/op/v1/workspaces?q=${ORG}`)).json.workspaces[0].id;
  const denied = await sup('POST', `/op/v1/workspaces/${orgId}/suspend`, { reason: 'x' });
  if (denied.status !== 403 || denied.json.error.code !== 'insufficient_role') fail(`Support suspended an organization: ${denied.status}`);
  const people = (await sup('GET', `/op/v1/people?q=${ORG}`)).json;
  if (people.people[0]?.email !== contact || people.people[0].organization.id !== orgId) fail(`people: ${JSON.stringify(people)}`);
  console.log(`2. Organization ${ORG} (${orgId}); Support is refused a suspension (403 insufficient_role) but sees People`);

  // 3. The engine's delivery events → the gateway; a real permanent bounce auto-suppresses the address.
  r = await o('PUT', '/op/v1/engine/delivery-events', { url: HOOK_URL });
  if (r.status !== 200 || !r.json.deliveryEvents.enabledInEngine) fail(`connect events: ${r.status} ${JSON.stringify(r.json)}`);
  console.log(`3. Engine delivery events connected (webhook ${r.json.deliveryEvents.webhookId} → ${HOOK_URL})`);
  r = await send(customer, contact, NX, 'Bounce test');
  if (r.status !== 200) fail(`send to ${NX}: ${r.status} ${JSON.stringify(r.json)}`);
  const sup1 = await until('the bounce to arrive and suppress the address', async () => {
    const l = (await op('GET', `/op/v1/suppressions?workspace=${orgId}`)).json;
    return l.suppressions.find((s) => s.address === NX);
  });
  const ev = (await op('GET', `/op/v1/deliverability/events?workspace=${orgId}&kind=bounced`)).json.events[0];
  r = await send(customer, contact, NX, 'Bounce test again');
  if (r.status !== 422 || r.json.error.code !== 'recipient_suppressed') fail(`the suppressed address was sent to again: ${r.status}`);
  const dl = (await op('GET', '/op/v1/deliverability')).json;
  const orgRow = dl.organizations.find((x) => x.organization.id === orgId);
  console.log(`4. Real bounce: class ${ev.class}, reply "${ev.remoteReply}"; suppressed (${sup1.reason}: ${sup1.detail}); next send 422 recipient_suppressed; org bounced=${orgRow.bounced}`);

  // 4. A real deferred message in the queue: by destination, its error, cancelled with a reason.
  // 172.17.0.1 (the engine container's own Docker bridge, no mail server) through a wildcard DNS name: the
  // connection is refused, so the message waits in the queue with a temporary failure.
  const dest = `fllare-opv2-${ts}@172-17-0-1.sslip.io`;
  r = await send(customer, contact, dest, 'Queue test');
  const queued = await until('the message to wait in the queue with a temporary failure', async () => (await op('GET', `/op/v1/queue/messages?sender=${contact}`)).json.messages.find((m) => m.recipients.some((x) => x.address === dest && x.status === 'temporary_failure')), 120);
  cleanup.queue.push(queued.id);
  const detail = (await sup('GET', `/op/v1/queue/messages/${queued.id}`)).json.message;
  const summary = (await sup('GET', '/op/v1/queue')).json;
  if (JSON.stringify(detail).includes('Queue test')) fail('the subject leaked into the queue view');
  const rc = detail.recipients[0];
  console.log(`5. Queue: ${summary.live.messages} message(s); ours to ${rc.domain}: ${rc.status}${rc.lastError ? ` (${rc.lastError.type}: ${rc.lastError.message})` : ''}, sender org ${detail.senderOrganization?.id === orgId}`);
  if ((await sup('DELETE', `/op/v1/queue/messages/${queued.id}`, { reason: 'e2e' })).status !== 403) fail('Support cancelled a queued message');
  let busy = 0;
  for (;;) {
    r = await op('DELETE', `/op/v1/queue/messages/${queued.id}`, { reason: 'e2e cleanup' });
    if (r.status !== 409 || busy > 60) break;
    busy += 1;
    await sleep(2000);
  }
  if (r.status !== 204) fail(`cancel: ${r.status} ${JSON.stringify(r.json)}`);
  cleanup.queue.pop();
  console.log(`   cancelled by Operations (204${busy ? `, after ${busy} × 409 message_busy while the engine was retrying` : ''}); gone: ${(await op('GET', `/op/v1/queue/messages/${queued.id}`)).status === 404}`);
  r = await op('POST', '/op/v1/jobs/queue_monitor/run');
  if (r.status !== 200) fail(`queue_monitor: ${r.status}`);
  console.log(`   queue history points: ${(await op('GET', '/op/v1/queue?hours=1')).json.history.length}`);

  // 5. The abuse mailbox becomes a case linked to the organization.
  r = await send(customer, contact, `abuse@${STAFF_DOMAIN}`, `Spam complaint about ${ORG}`);
  if (r.status !== 200) fail(`mail to the abuse mailbox: ${r.status}`);
  const caseRow = await until('the abuse case', async () => {
    await op('POST', '/op/v1/jobs/abuse_mailbox/run');
    return (await sup('GET', `/op/v1/abuse?workspace=${orgId}`)).json.cases[0];
  }, 30);
  r = await sup('POST', `/op/v1/abuse/${caseRow.id}/notes`, { text: 'Looked at it.' });
  r = await op('PATCH', `/op/v1/abuse/${caseRow.id}`, { status: 'dismissed', outcome: 'e2e test message', assignee: `ops@${STAFF_DOMAIN}` });
  if (r.status !== 200) fail(`close case: ${r.status} ${JSON.stringify(r.json)}`);
  console.log(`6. Abuse mailbox: case ${caseRow.id} (${caseRow.category}) from ${caseRow.reporter} linked to ${caseRow.organization?.name}; noted by Support, dismissed by Operations`);

  // 6. A feedback-loop complaint (ARF) delivered to postmaster@, parsed by the engine, read by the gateway.
  execFileSync('python3', ['-I', '-c', `
import smtplib, sys
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.base import MIMEBase
m = MIMEMultipart('report', report_type='feedback-report')
m['From'] = 'fbl@feedback.example'; m['To'] = 'postmaster@${STAFF_DOMAIN}'; m['Subject'] = 'FW: complaint'
m.attach(MIMEText('This is an email abuse report.'))
fb = MIMEBase('message', 'feedback-report')
fb.set_payload('Feedback-Type: abuse\\r\\nUser-Agent: fllare-e2e/1.0\\r\\nVersion: 1\\r\\nOriginal-Mail-From: <${contact}>\\r\\nOriginal-Rcpt-To: <complainer-${ts}@feedback.example>\\r\\nSource-IP: 102.22.169.169\\r\\nReported-Domain: ${ORG}\\r\\n')
m.attach(fb)
h = MIMEBase('text', 'rfc822-headers'); h.set_payload('From: ${contact}\\r\\nTo: complainer-${ts}@feedback.example\\r\\nSubject: hello\\r\\n'); m.attach(h)
with smtplib.SMTP('127.0.0.1', 2525, timeout=240) as s: s.sendmail('fbl@feedback.example', ['postmaster@${STAFF_DOMAIN}'], m.as_string())
`]);
  cleanup.arf = true;
  const complaint = await until('the engine to file the complaint and the gateway to read it', async () => {
    await op('POST', '/op/v1/jobs/complaints/run');
    return (await sup('GET', `/op/v1/deliverability/complaints?workspace=${orgId}`)).json.complaints[0];
  }, 180);
  const supC = (await op('GET', `/op/v1/suppressions?workspace=${orgId}&reason=complaint`)).json.suppressions[0];
  console.log(`7. Complaint (ARF ${complaint.feedbackType}) from ${complaint.reporter} about ${complaint.sender} → ${complaint.recipient} suppressed: ${supC?.address === `complainer-${ts}@feedback.example`}`);

  // 7. DNS blocklists against the real lists.
  r = await op('POST', '/op/v1/deliverability/blocklists/check');
  if (r.status !== 200 && r.status !== 429) fail(`blocklist check: ${r.status} ${JSON.stringify(r.json)}`);
  const bl = (await sup('GET', '/op/v1/deliverability/blocklists')).json;
  for (const t of bl.targets.filter((x) => x.kind === 'ip' || x.target === 'fllare.test')) {
    console.log(`8. Blocklists ${t.target}: ${t.status}: ${t.results.map((x) => `${x.list}=${x.status}${x.detail ? ` (${x.detail})` : ''}`).join(', ')}`);
  }

  // 8. Incidents and the public view.
  r = await op('POST', '/op/v1/incidents', { title: 'e2e: internal detail', publicTitle: 'e2e: delays', message: 'Investigating.', impact: 'minor', components: ['mail_delivery'], public: true });
  const inc = r.json.incident.id;
  const pub = (await sup('GET', '/op/v1/incidents/public')).json;
  await op('POST', `/op/v1/incidents/${inc}/updates`, { status: 'resolved', message: 'e2e over.', public: true });
  console.log(`9. Incident ${inc}: public view ${pub.overall}, mail_delivery ${pub.components.find((c) => c.id === 'mail_delivery').status}, internal title hidden: ${!JSON.stringify(pub).includes('internal detail')}; resolved`);

  // 9. Four eyes: delete the organization.
  const del = (who, reason) => call(OP, who.cookie, 'DELETE', `/op/v1/workspaces/${orgId}`, reason ? { reason } : undefined, { 'x-fllare-confirm': 'Opv2 Ltd' });
  r = await del(owner, 'e2e: customer asked to close');
  if (r.status !== 202) fail(`delete request: ${r.status} ${JSON.stringify(r.json)}`);
  const aid = r.json.approval.id;
  if ((await o('POST', `/op/v1/approvals/${aid}/approve`, {})).json.error?.code !== 'self_approval') fail('self-approval was not refused');
  if ((await op('POST', `/op/v1/approvals/${aid}/approve`, {})).json.error?.code !== 'insufficient_role') fail('Operations approved a deletion');
  if ((await call(BASE, null, 'POST', '/api/v1/auth/login', { email: contact, password: OWNER_PW })).status !== 200) fail('the organization changed before approval');
  r = await o2('POST', `/op/v1/approvals/${aid}/approve`, { note: 'e2e' });
  if (r.json.approval?.status !== 'approved') fail(`approve: ${JSON.stringify(r.json)}`);
  const refused = await call(BASE, null, 'POST', '/api/v1/auth/login', { email: contact, password: OWNER_PW });
  console.log(`10. Four eyes: request ${aid}, self-approval refused, Operations refused, owner2 approved → status ${r.json.approval.status}; owner sign-in ${refused.status} ${refused.json.error.code}`);

  // 10. The audit trail.
  const a = (await o('GET', `/op/v1/audit?target=${orgId}&limit=50`)).json.events;
  const d = a.find((e) => e.action === 'workspace.delete');
  if (!d || d.operator !== `owner2@${STAFF_DOMAIN}` || d.before?.status !== 'active' || d.after?.status !== 'deleted' || !d.requestId) fail(`audit of the deletion: ${JSON.stringify(d)}`);
  console.log(`11. Audit: ${a.length} entries on the organization; deletion by ${d.operator} (${d.role}), ${d.before.status} → ${d.after.status}, reason "${d.reason}", request ${d.requestId}`);
  const jobs = (await sup('GET', '/op/v1/jobs')).json.jobs.map((j) => `${j.id}:${j.status}`);
  const eng = (await sup('GET', '/op/v1/engine')).json;
  console.log(`12. Jobs ${jobs.join(' ')}; engine ${eng.engine.pinnedVersion} matchesPin=${eng.engine.matchesPin} contract suite ok=${eng.contractSuite.ok}; delivery events last ${eng.deliveryEvents.lastEventAt}`);
  console.log('OK');
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  // Cleanup: the webhook, the throwaway staff, the complaint report, our queued messages, every throwaway mailbox and domain.
  try { if (owner) await call(OP, owner.cookie, 'DELETE', '/op/v1/engine/delivery-events'); } catch (e) { console.error('cleanup webhook:', e.message); }
  try {
    if (owner) {
      const gone = [];
      for (const local of ['owner2', 'ops', 'support']) gone.push((await call(OP, owner.cookie, 'DELETE', `/op/v1/staff/${local}@${STAFF_DOMAIN}`, { reason: 'e2e over' })).status);
      console.log(`cleanup: throwaway staff removed (${gone.join(', ')})`);
    }
  } catch (e) { console.error('cleanup staff:', e.message); }
  try {
    const hooks = await engine([['x:WebHook/query', {}, 'q'], ['x:WebHook/get', { '#ids': { resultOf: 'q', name: 'x:WebHook/query', path: '/ids' }, properties: ['url'] }, 'g']]);
    const ours = hooks[1][1].list.filter((h) => h.url === HOOK_URL).map((h) => h.id);
    if (ours.length) await engine([['x:WebHook/set', { destroy: ours }, 'd'], ['x:Action/set', { create: { a: { '@type': 'ReloadSettings' } } }, 'r']]);
    const arf = await engine([['x:ArfExternalReport/query', {}, 'q'], ['x:ArfExternalReport/get', { '#ids': { resultOf: 'q', name: 'x:ArfExternalReport/query', path: '/ids' }, properties: ['report'] }, 'g']]);
    const mine = arf[1][1].list.filter((x) => (x.report?.originalMailFrom || '').replace(/[<>]/g, '').endsWith(ORG)).map((x) => x.id);
    if (mine.length) await engine([['x:ArfExternalReport/set', { destroy: mine }, 'd']]);
    const q2 = await engine([['x:QueuedMessage/query', {}, 'q'], ['x:QueuedMessage/get', { '#ids': { resultOf: 'q', name: 'x:QueuedMessage/query', path: '/ids' }, properties: ['returnPath', 'recipients'] }, 'g']]);
    // Ours: sent by the throwaway domains, or a bounce to the feedback sender this suite invented.
    const left = q2[1][1].list.filter((m) => m.returnPath.endsWith(ORG) || m.returnPath.endsWith(STAFF_DOMAIN) || Object.keys(m.recipients || {}).every((a) => a.endsWith('@feedback.example'))).map((m) => m.id);
    // The engine refuses while it is delivering one: try again for a while.
    let pending = left;
    for (let i = 0; i < 60 && pending.length; i++) {
      const d = await engine([['x:QueuedMessage/set', { destroy: pending }, 'd']]);
      pending = Object.keys(d[0][1].notDestroyed || {}).filter((id) => d[0][1].notDestroyed[id].type === 'forbidden');
      if (pending.length) await sleep(2000);
    }
    if (pending.length) console.error(`cleanup: queued messages still busy: ${pending}`);
    console.log(`cleanup: webhooks ${ours.length}, complaint reports ${mine.length}, queued messages ${left.length}`);
  } catch (e) { console.error('cleanup engine:', e.message); }
  for (const d of [ORG, STAFF_DOMAIN]) {
    try { execFileSync('python3', [path.join(ROOT, 'scripts/e2e_cleanup_workspace.py'), d], { stdio: 'inherit' }); } catch (e) { console.error('cleanup:', e.message); }
  }
}
