// Helpers for the launch-readiness e2e suites: API calls with a cookie session, JMAP as a test user, browser sign-in.
import { seeded } from './consent_seed.mjs';
export const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
export const PW = 'fllare-dev-1';

/** Sign in over the API; returns the session cookie ("name=value"). */
export async function apiLogin(email, password = PW) {
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
  if (!r.ok) throw new Error(`API sign-in for ${email} failed: ${r.status}`);
  const c = r.headers.get('set-cookie');
  if (!c) throw new Error(`no session cookie for ${email} (two-step sign-in on?)`);
  return c.split(';')[0];
}

export async function api(cookie, method, path, body, headers = {}) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: { cookie, 'x-fllare-request': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: r.status, json };
}

/** Delete a person by address, ignoring "not found". */
export async function deleteUser(adminCookie, email) {
  const list = await api(adminCookie, 'GET', '/api/v1/admin/users');
  const u = (list.json || []).find((x) => x.email === email);
  if (!u) return false;
  const r = await api(adminCookie, 'DELETE', `/api/v1/admin/users/${encodeURIComponent(u.id)}`, undefined, { 'x-fllare-confirm': email });
  return r.status === 204;
}

const USING = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'];
const basic = (u, p) => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');

/** JMAP as a plain test user (Basic auth through the gateway; never a two-step account). */
export function jmapAs(user, password = PW) {
  const auth = basic(user, password);
  const post = async (path, body, type = 'application/json') => {
    const r = await fetch(`${BASE}${path}`, { method: 'POST', headers: { authorization: auth, 'content-type': type }, body });
    if (!r.ok) throw new Error(`${path} -> ${r.status}`);
    return r.json();
  };
  return {
    async account() { const r = await fetch(`${BASE}/jmap/session`, { headers: { authorization: auth } }); return (await r.json()).primaryAccounts['urn:ietf:params:jmap:mail']; },
    call: async (calls) => (await post('/jmap/', JSON.stringify({ using: USING, methodCalls: calls }))).methodResponses,
    async upload(account, bytes, type) { return (await post(`/jmap/upload/${account}/`, bytes, type)).blobId; },
  };
}

/** Send `subject` with one attachment from `from` to `to` (both local test accounts). Returns the sent email id. */
export async function sendWithAttachment(from, to, subject, name, type, bytes) {
  const j = jmapAs(from);
  const a = await j.account();
  const [boxes, idents] = await j.call([['Mailbox/get', { accountId: a }, '0'], ['Identity/get', { accountId: a }, '1']]);
  const mb = Object.fromEntries(boxes[1].list.map((m) => [m.role, m.id]));
  const blobId = await j.upload(a, bytes, type);
  const r = await j.call([
    ['Email/set', { accountId: a, create: { d1: {
      mailboxIds: { [mb.drafts]: true }, keywords: { $draft: true }, from: [{ email: from }], to: [{ email: to }], subject,
      bodyValues: { b: { value: 'Aggregate report attached.' } }, textBody: [{ partId: 'b', type: 'text/plain' }],
      attachments: [{ blobId, type, name, disposition: 'attachment' }] } } }, '0'],
    ['EmailSubmission/set', { accountId: a, create: { s1: { identityId: idents[1].list[0].id, emailId: '#d1' } },
      onSuccessUpdateEmail: { '#s1': { [`mailboxIds/${mb.drafts}`]: null, [`mailboxIds/${mb.sent}`]: true, 'keywords/$draft': null } } }, '1'],
  ]);
  const bad = r.find((m) => m[0] === 'error' || m[1].notCreated);
  if (bad) throw new Error('send failed: ' + JSON.stringify(bad).slice(0, 300));
  return r[0][1].created.d1.id;
}

/** Remove every email of `user` whose subject contains `marker` (the sent copy of a test message). */
export async function purgeMail(user, marker) {
  const j = jmapAs(user);
  const a = await j.account();
  const [q] = await j.call([['Email/query', { accountId: a, filter: { text: marker } }, 'q']]);
  const ids = q[1].ids || [];
  if (ids.length) await j.call([['Email/set', { accountId: a, destroy: ids }, 'd']]);
  return ids.length;
}

/** Sign in in the browser. Resolves when the mail list is up, or with `{ welcome: true }` if the welcome flow opened. */
export async function browserLogin(browser, email, password = PW, opts = {}) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: opts.scale ?? 1, colorScheme: opts.colorScheme ?? 'light' });
  const page = await ctx.newPage();
  await page.goto(BASE + (opts.hash ?? '/#/mail'));
  await page.fill('#email', email); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', password);
  await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1, [data-welcome]', { timeout: 20000 });
  return page;
}
