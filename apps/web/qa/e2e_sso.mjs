// Single sign-on e2e against a local mock identity provider (qa/mock_idp.mjs), kwame@ and amara@ only
// plus one temporary SCIM-provisioned mailbox that is deleted at the end:
//  1. amara configures a "Mock company" OIDC connector (real discovery fetch; the admin page's Test connection works).
//  2. kwame types his email, sees "Continue with Mock company", signs in at the IdP and lands in his mailbox.
//  3. SSO only: kwame gets no password field, his password is refused (web and JMAP), break-glass link is offered.
//  4. SCIM: a bearer token creates a mailbox, that person signs in with the IdP, SCIM deactivates them,
//     their session dies and the next sign-in is refused.
// Cleanup always runs: SSO-only off (passwords restored), connector removed, links and token revoked, temp user deleted.
import { chromium } from '@playwright/test';
import { startMockIdp } from './mock_idp.mjs';
import { api, apiLogin, deleteUser } from './ops_lib.mjs';
import { seeded } from './consent_seed.mjs';

const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const PW = 'fllare-dev-1';
const KWAME = 'kwame@fllare.test';
const TEMP = `scim-e2e-${Date.now().toString(36)}@fllare.test`;
const CLIENT = 'fllare-e2e';
const step = (n, msg) => console.log(`${n}. ${msg} PASS`);
const fail = (m) => { throw new Error(m); };
const expect = (cond, m) => { if (!cond) fail(m); };

const idp = await startMockIdp();
const browser = await chromium.launch({ channel: 'chrome' });
const admin = await apiLogin('amara@fllare.test'); // before SSO-only (amara is the break-glass owner then)
const before = await api(admin, 'GET', '/api/v1/admin/sso');
if (before.status !== 200) fail(`GET /api/v1/admin/sso → ${before.status}`);
const priorIdentities = new Set(((await api(admin, 'GET', '/api/v1/admin/sso/identities')).json || []).map((i) => i.id));
let scimToken = null;
let changed = false;
let failed = false;

async function page(opts = {}) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, ...opts });
  return ctx.newPage();
}
async function toMethods(p, email) {
  await p.goto(BASE + '/#/mail');
  await p.fill('#email', email);
  await p.click('button[type=submit]');
  await p.waitForSelector('[data-signin-methods]');
}
/** Click "Continue with Mock company", approve at the IdP, and wait to land back in Compact. */
async function ssoSignIn(p, email) {
  await toMethods(p, email);
  const btn = p.locator('[data-sso-provider=oidc]');
  expect((await btn.textContent()).includes('Continue with Mock company'), 'provider button label');
  await btn.click();
  await p.waitForURL((u) => u.toString().startsWith(idp.base), { timeout: 15000 });
  expect((await p.inputValue('input[name=email]')) === email, 'login_hint reaches the IdP');
  await p.click('#mock-approve');
  await p.waitForURL((u) => u.toString().startsWith(BASE), { timeout: 15000 });
}
const whoami = (p) => p.evaluate(async () => { const r = await fetch('/api/v1/auth/session'); return { status: r.status, user: r.ok ? (await r.json()).username : null }; });

try {
  // 1. Connector (API), then the admin page's Test connection does a real discovery fetch.
  changed = true;
  const put = await api(admin, 'PUT', '/api/v1/admin/sso', { oidc: { enabled: true, name: 'Mock company', issuer: idp.base, clientId: CLIENT, clientSecret: `${CLIENT}-secret` } });
  expect(put.status === 200, `configure connector → ${put.status} ${JSON.stringify(put.json)}`);
  expect(put.json.active.includes('oidc') && put.json.config.oidc.hasSecret && !JSON.stringify(put.json).includes(`${CLIENT}-secret`), 'connector active, secret never returned');
  const disc = await (await fetch(`${BASE}/api/v1/auth/discover?email=${KWAME}`)).json();
  const discUnknown = await (await fetch(`${BASE}/api/v1/auth/discover?email=no-such-person@fllare.test`)).json();
  expect(JSON.stringify(disc) === JSON.stringify(discUnknown), 'discovery is the same for unknown people');
  expect(disc.providers.some((p) => p.id === 'oidc' && p.label === 'Continue with Mock company') && disc.password === true, 'discovery lists the connector');
  const ap = await page();
  await ap.goto(BASE + '/#/mail');
  await ap.fill('#email', 'amara@fllare.test'); await ap.click('button[type=submit]'); await ap.waitForSelector('#password');
  await ap.fill('#password', PW); await ap.click('button[type=submit]');
  await ap.waitForSelector('.mail-list-head h1, [data-welcome]', { timeout: 20000 });
  await ap.goto(BASE + '/#/admin/security');
  await ap.waitForSelector('[data-admin-page=security]');
  await ap.click('button:has-text("Single sign-on")');
  await ap.waitForSelector('[data-sso-page]');
  await ap.click('[data-test-connection]');
  await ap.waitForSelector('[data-test-result]', { timeout: 15000 });
  const result = await ap.textContent('[data-test-result]');
  expect(result.includes(idp.base), `test connection shows the issuer: ${result}`);
  await ap.context().close();
  step(1, 'Mock company connector configured; discovery is identical for unknown people; Test connection fetched the real discovery document');

  // 2. kwame signs in through the browser with the company IdP.
  const k = await page();
  await ssoSignIn(k, KWAME);
  await k.waitForSelector('.mail-list-head h1, [data-welcome]', { timeout: 20000 });
  expect((await whoami(k)).user === KWAME, 'signed in as kwame');
  const sec = await k.evaluate(async () => (await fetch('/api/v1/account/security')).json());
  expect(sec.signIn.signedInWith === 'oidc' && sec.signIn.signedInWithName === 'Mock company', 'session knows it came from the connector');
  expect(idp.seen.lastAuthorize.code_challenge_method === 'S256' && idp.seen.lastAuthorize.nonce && idp.seen.lastAuthorize.state, 'PKCE, nonce and state sent');
  const ids = (await api(admin, 'GET', `/api/v1/admin/sso/identities?email=${KWAME}`)).json;
  expect(ids.some((i) => i.provider === 'oidc' && i.issuer === idp.base), 'identity linked by issuer + subject');
  await k.context().close();
  step(2, 'Continue with Mock company → IdP → back in kwame’s mailbox (PKCE + nonce + state; identity linked)');

  // 3. SSO only: no password for kwame, break-glass link offered, password refused on web and JMAP.
  const only = await api(admin, 'PUT', '/api/v1/admin/sso', { ssoOnly: true, breakGlass: ['amara@fllare.test'] });
  expect(only.status === 200 && only.json.credentialSync.failed === 0, `SSO only → ${only.status} ${JSON.stringify(only.json?.credentialSync)}`);
  const s = await page();
  await toMethods(s, KWAME);
  expect(await s.locator('[data-sso-provider=oidc]').count() === 1, 'provider button shown');
  expect(await s.locator('#password').count() === 0, 'no password field when SSO only');
  expect(await s.locator('[data-break-glass]').count() === 1, 'break-glass link offered');
  await s.click('[data-break-glass]');
  await s.waitForSelector('#password');
  expect(await s.locator('[data-break-glass-note]').count() === 1, 'break-glass note');
  await s.fill('#password', PW); await s.click('button[type=submit]');
  await s.waitForSelector('#auth-error');
  expect((await s.textContent('#auth-error')).includes('single sign-on'), 'kwame is not break-glass: refused');
  await s.context().close();
  const pwLogin = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: KWAME, password: PW }) });
  expect(pwLogin.status === 403 && (await pwLogin.json()).error.code === 'sso_required', 'password sign-in refused');
  const jmap = await fetch(`${BASE}/jmap/session`, { headers: { authorization: 'Basic ' + Buffer.from(`${KWAME}:${PW}`).toString('base64') } });
  expect(jmap.status === 403, `mailbox password refused by the proxy (${jmap.status})`);
  const k2 = await page();
  await ssoSignIn(k2, KWAME);
  await k2.waitForSelector('.mail-list-head h1, [data-welcome]', { timeout: 20000 });
  expect((await whoami(k2)).user === KWAME, 'SSO still works when SSO only');
  await k2.context().close();
  const off = await api(admin, 'PUT', '/api/v1/admin/sso', { ssoOnly: false, breakGlass: [] });
  expect(off.status === 200 && off.json.credentialSync.failed === 0, 'SSO only off');
  const back = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: KWAME, password: PW }) });
  expect(back.status === 200, `kwame's password works again (${back.status})`);
  step(3, 'SSO only hides the password, refuses it on web and JMAP, offers break-glass; turning it off restores the password');

  // 4. SCIM create → SSO sign-in → SCIM deactivate → session dies, sign-in refused.
  if (before.json.scim.enabled) fail('a SCIM token already exists; refusing to replace it');
  const tok = await api(admin, 'POST', '/api/v1/admin/sso/scim-token', {});
  expect(tok.status === 201, 'token created');
  scimToken = tok.json.token;
  const scim = async (method, path, body) => {
    const r = await fetch(`${BASE}/scim/v2${path}`, { method, headers: { authorization: `Bearer ${scimToken}`, 'content-type': 'application/scim+json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, json: r.status === 204 ? null : await r.json() };
  };
  const bad = await fetch(`${BASE}/scim/v2/Users`, { headers: { authorization: 'Bearer fllare_scim_wrong' } });
  expect(bad.status === 401, 'wrong token refused');
  const created = await scim('POST', '/Users', { schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'], userName: TEMP, name: { givenName: 'Scim', familyName: 'Tester' }, active: true, externalId: 'e2e-1' });
  expect(created.status === 201, `SCIM create → ${created.status} ${JSON.stringify(created.json)}`);
  const found = await scim('GET', `/Users?filter=${encodeURIComponent(`userName eq "${TEMP}"`)}`);
  expect(found.json.totalResults === 1 && found.json.Resources[0].id === created.json.id, 'filter userName eq');
  const t = await page();
  await ssoSignIn(t, TEMP);
  await t.waitForSelector('.mail-list-head h1, [data-welcome]', { timeout: 20000 });
  expect((await whoami(t)).user === TEMP, 'the provisioned person signs in with the IdP');
  const deact = await scim('PATCH', `/Users/${created.json.id}`, { schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations: [{ op: 'Replace', path: 'active', value: 'False' }] });
  expect(deact.status === 200 && deact.json.active === false, 'SCIM deactivate');
  expect((await whoami(t)).status === 401, 'their session ended');
  await t.context().close();
  const t2 = await page();
  await ssoSignIn(t2, TEMP);
  await t2.waitForSelector('[data-sso-error]', { timeout: 15000 });
  expect((await t2.textContent('[data-sso-error]')).includes('suspended'), 'sign-in refused after deactivation');
  await t2.context().close();
  const audit = (await api(admin, 'GET', '/api/v1/admin/audit?limit=300')).json.events.map((e) => e.action);
  for (const a of ['sso.oidc', 'sso.link', 'auth.sso_login', 'sso.sso_only', 'sso.scim_token_create', 'scim.user_create', 'scim.user_suspend']) expect(audit.includes(a), `audit has ${a}`);
  step(4, 'SCIM token creates a mailbox, the person signs in with the IdP, SCIM deactivation ends the session and blocks sign-in; all audited');
} catch (e) {
  failed = true;
  console.error('FAIL:', e.message);
} finally {
  // Cleanup, whatever happened above.
  const problems = [];
  if (changed) {
    const r = await api(admin, 'PUT', '/api/v1/admin/sso', {
      ssoOnly: false, breakGlass: before.json.config.breakGlass, jit: before.json.config.jit, trustIdpMfa: before.json.config.trustIdpMfa,
      oidc: { enabled: false, name: before.json.config.oidc.name, issuer: before.json.config.oidc.issuer, clientId: before.json.config.oidc.clientId, clearSecret: !before.json.config.oidc.hasSecret },
    });
    if (r.status !== 200) problems.push(`restore SSO settings → ${r.status}`);
  }
  for (const i of (await api(admin, 'GET', '/api/v1/admin/sso/identities')).json || []) {
    if (!priorIdentities.has(i.id)) await api(admin, 'DELETE', `/api/v1/admin/sso/identities/${i.id}`);
  }
  if (scimToken) await api(admin, 'DELETE', '/api/v1/admin/sso/scim-token');
  try { await deleteUser(admin, TEMP); } catch (e) { problems.push(`delete ${TEMP}: ${e.message}`); }
  const still = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: KWAME, password: PW }) });
  if (still.status !== 200) problems.push(`kwame's password does not work after cleanup (${still.status})`);
  await browser.close();
  await idp.stop();
  if (problems.length) { console.error('CLEANUP:', problems.join('; ')); failed = true; }
}
process.exit(failed ? 1 : 0);
