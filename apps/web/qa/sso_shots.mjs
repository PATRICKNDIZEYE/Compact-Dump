// Single sign-on screenshots (1440x900 @2x, light + dark) into Fllare_Design/onboarding_sso.
// Google and Microsoft buttons only exist when the server has those apps configured, so this runs a
// second gateway on :4190 whose Google and Microsoft apps point at the local mock identity provider
// (qa/mock_idp.mjs), with a scrubbed copy of the dev database. Nothing changes in the dev database;
// kwame's Stalwart password restriction (SSO only) is put back at the end.
import { chromium } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MOCK_TENANT, startMockIdp } from './mock_idp.mjs';
import { seeded } from './consent_seed.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const OUT = fileURLToPath(new URL('../../../../Fllare_Design/onboarding_sso/', import.meta.url));
const BASE = 'http://127.0.0.1:4190';
const PW = 'fllare-dev-1';
const DB = '/tmp/fllare_qa/sso_shots.db';
mkdirSync(OUT, { recursive: true });
mkdirSync('/tmp/fllare_qa', { recursive: true });

// Scrubbed database copy: no schedules, imports or domain jobs (the copy's workers must not act), no SSO state.
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) rmSync(f, { force: true });
execFileSync('sqlite3', [`${ROOT}dev/fllare.db`, `.backup ${DB}`]);
const scrub = ['snoozes', 'reminders', 'import_jobs', 'import_folders', 'import_seen', 'workspace_domains', 'sso_config', 'external_identities', 'scim_tokens', 'scim_objects'];
execFileSync('sqlite3', [DB, scrub.map((t) => `DELETE FROM ${t};`).join(' ')]);

const idp = await startMockIdp();
const gw = spawn(`${ROOT}target/debug/fllare-gateway`, [], {
  cwd: ROOT,
  env: {
    ...process.env,
    FLLARE_GATEWAY_BIND: '127.0.0.1:4190', FLLARE_OPERATOR_BIND: '127.0.0.1:4191', FLLARE_DB: DB, FLLARE_AUDIT_LOG: '/tmp/fllare_qa/sso_shots_audit.log', FLLARE_AUTH_MAX_FAILURES: '200',
    FLLARE_OIDC_REDIRECT_BASE: BASE,
    FLLARE_OIDC_GOOGLE_CLIENT_ID: 'shots-google', FLLARE_OIDC_GOOGLE_CLIENT_SECRET: 'shots-google-secret', FLLARE_OIDC_GOOGLE_ISSUER: `${idp.base}/google`,
    FLLARE_OIDC_MICROSOFT_CLIENT_ID: 'shots-ms', FLLARE_OIDC_MICROSOFT_CLIENT_SECRET: 'shots-ms-secret', FLLARE_OIDC_MICROSOFT_AUTHORITY: `${idp.base}/ms/organizations/v2.0`,
  },
  stdio: ['ignore', 'ignore', 'ignore'],
});
for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }

const api = async (cookie, method, path, body) => {
  const r = await fetch(`${BASE}${path}`, { method, headers: { cookie, 'x-fllare-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: r.status === 204 ? null : await r.json().catch(() => null) };
};
const login = async (email) => {
  const r = await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW }) });
  if (!r.ok) throw new Error(`login ${email}: ${r.status}`);
  return r.headers.get('set-cookie').split(';')[0];
};

const browser = await chromium.launch({ channel: 'chrome' });
const ctxFor = async (scheme) => {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, colorScheme: scheme });
  await ctx.addInitScript((t) => localStorage.setItem('fllare.theme', t), scheme === 'dark' ? 't-dark' : 't-light');
  return ctx;
};
let admin;
try {
  admin = await login('amara@fllare.test');
  const prev = (await api(admin, 'GET', '/api/v1/prefs')).json?.appearance ?? {};
  let r = await api(admin, 'PUT', '/api/v1/admin/sso', {
    microsoft: { enabled: true, tenantId: MOCK_TENANT }, google: { enabled: true, hostedDomain: '' },
    oidc: { enabled: true, name: 'Mock company', issuer: idp.base, clientId: 'shots-company', clientSecret: 'shots-company-secret' },
    breakGlass: ['amara@fllare.test'],
  });
  if (r.status !== 200) throw new Error(`configure: ${JSON.stringify(r.json)}`);

  // Real links for the identities table: kwame through Microsoft, amara through the company IdP.
  for (const [email, provider] of [['kwame@fllare.test', 'microsoft'], ['amara@fllare.test', 'oidc']]) {
    const ctx = await ctxFor('light'); const p = await ctx.newPage();
    await p.goto(`${BASE}/#/mail`); await p.fill('#email', email); await p.click('button[type=submit]');
    await p.click(`[data-sso-provider=${provider}]`); await p.waitForURL((u) => u.toString().startsWith(idp.base)); await p.click('#mock-approve');
    await p.waitForURL((u) => u.toString().startsWith(BASE)); await p.waitForTimeout(1500); await ctx.close();
  }

  for (const scheme of ['light', 'dark']) {
    await api(admin, 'PUT', '/api/v1/prefs/appearance', { ...prev, theme: scheme === 'dark' ? 't-dark' : 't-light' });
    // 1. Sign-in with provider buttons.
    let ctx = await ctxFor(scheme); let p = await ctx.newPage();
    await p.goto(`${BASE}/#/mail`); await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]');
    await p.waitForSelector('[data-sso-providers]'); await p.waitForTimeout(400);
    await p.screenshot({ path: `${OUT}/login-providers-${scheme}.png` });
    await ctx.close();

    // 2. Admin › Security › Single sign-on (providers, connector with a test result, SCIM token, identities).
    ctx = await ctxFor(scheme); p = await ctx.newPage();
    await ctx.addCookies([{ name: admin.split('=')[0], value: admin.split('=')[1], url: BASE }]);
    await p.goto(`${BASE}/#/admin/security`); await p.waitForSelector('[data-admin-page=security]', { timeout: 20000 });
    await p.click('button:has-text("Single sign-on")'); await p.waitForSelector('[data-sso-page]'); await p.waitForTimeout(500);
    await p.screenshot({ path: `${OUT}/admin-sso-settings-${scheme}.png` });
    await p.click('[data-test-connection]'); await p.waitForSelector('[data-test-result]');
    await p.locator('[data-sso-provider=oidc]').evaluate((el) => el.scrollIntoView({ block: 'start' })); await p.waitForTimeout(300);
    await p.screenshot({ path: `${OUT}/admin-company-connector-${scheme}.png` });
    if (scheme === 'light') { await p.click('button:has-text("Generate token")'); }
    else { await p.click('button:has-text("Replace")'); await p.click('[role=alertdialog] button:has-text("Replace token")'); }
    await p.waitForSelector('[data-scim-token]'); await p.locator('[data-scim-token]').evaluate((el) => el.scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
    await p.screenshot({ path: `${OUT}/admin-scim-token-${scheme}.png` });
    await p.waitForSelector('[data-sso-identities]'); await p.locator('[data-sso-identities]').evaluate((el) => el.scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
    await p.screenshot({ path: `${OUT}/admin-linked-identities-${scheme}.png` });
    await ctx.close();

    // 3. Settings for a person signed in with SSO: app passwords guidance.
    ctx = await ctxFor(scheme); p = await ctx.newPage();
    await p.goto(`${BASE}/#/mail`); await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]');
    await p.click('[data-sso-provider=microsoft]'); await p.waitForURL((u) => u.toString().startsWith(idp.base)); await p.click('#mock-approve');
    await p.waitForSelector('.mail-list-head h1, [data-welcome]', { timeout: 20000 });
    await p.click('.nav-account'); await p.click('[role=menuitem]:has-text("Settings")'); await p.waitForSelector('[data-settings]');
    await p.click('[data-settings-nav] button:has-text("App passwords")'); await p.waitForSelector('[data-sso-mail-apps]'); await p.waitForTimeout(400);
    await p.screenshot({ path: `${OUT}/settings-app-passwords-sso-${scheme}.png` });
    await ctx.close();
  }

  // 4. SSO only: the sign-in page without a password, plus the break-glass link.
  r = await api(admin, 'PUT', '/api/v1/admin/sso', { ssoOnly: true });
  if (r.status !== 200) throw new Error(`sso only: ${JSON.stringify(r.json)}`);
  for (const scheme of ['light', 'dark']) {
    const ctx = await ctxFor(scheme); const p = await ctx.newPage();
    await p.goto(`${BASE}/#/mail`); await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]');
    await p.waitForSelector('[data-break-glass]'); await p.waitForTimeout(400);
    await p.screenshot({ path: `${OUT}/login-sso-only-${scheme}.png` });
    await ctx.close();
  }
  await api(admin, 'PUT', '/api/v1/prefs/appearance', prev);
  console.log(`screenshots written to ${OUT}`);
} finally {
  // Put kwame's Stalwart password restriction back (shared Stalwart) before stopping.
  if (admin) await api(admin, 'PUT', '/api/v1/admin/sso', { ssoOnly: false }).catch(() => 0);
  await browser.close();
  gw.kill();
  await idp.stop();
}
