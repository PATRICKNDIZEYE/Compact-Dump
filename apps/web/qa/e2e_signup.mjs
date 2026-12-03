// Self-serve signup e2e, on a fresh throwaway domain signup-<ts>.test (reserved, never real DNS, never mailed):
//   1. Sign-in page → "Create a workspace"; about you, company with "I have a domain and email on it" (a personal
//      address refused as the work address), the 6-digit code (read from the
//      gateway log: the development-only path), password with strength meter, two-step sign-in, terms, review, create.
//   2. The owner lands in the setup flow: the domain is honestly pending, the DNS host is detected (scripted
//      through dev/dns.json as GoDaddy), the records are published by the script, "Check now" turns it green.
//   3. Import (tailored to the stated provider) skipped; a teammate invited; the teammate opens the join link,
//      chooses a password, signs in and gets the short personal welcome.
//   4. Isolation: the new owner sees nothing of the dev workspace (fllare.test), and cannot open the operator page.
//   5. The operator (amara@, through the Operator API) sees the workspace, suspends it (nobody can sign in) and
//      restores it. The old /operator page of the customer app shows nothing.
//   6. Modes: a second gateway with FLLARE_SIGNUP_MODE=closed hides "Create a workspace" and refuses signup; one
//      with FLLARE_SIGNUP_MODE=invite asks for a code and accepts one an operator created in the Operator API.
// Always cleans up (dev/dns.json, the workspaces, their mailboxes and domains, the extra gateways), also on failure.
// Screenshots: SHOTS=<dir> writes signup_*.png (1440x900 @2x, light + dark; signup and domain step also 390x844).
import { chromium } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { totp } from './totp.mjs';
import { operatorSession } from './operator_lib.mjs';
import { seeded } from './consent_seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '../../..');
const DNS_FILE = path.join(ROOT, 'dev/dns.json');
// A fresh worktree has no dev/ folder; the gateway reads the scripted DNS from the same path.
mkdirSync(path.dirname(DNS_FILE), { recursive: true });
const LOG = process.env.GATEWAY_LOG || '/tmp/fllare_qa/gateway.log';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ts = Date.now().toString().slice(-8);
const DOMAIN = `signup-${ts}.test`;
const INVITE_DOMAIN = `signup-inv-${ts}.test`;
const OWNER = `grace@${DOMAIN}`;
const OWNER_PW = 'Blue-harbour-lantern-42';
const MATE = `ada-${ts}@${DOMAIN}`;
const MATE_PW = 'Quiet-river-stone-71';
const fail = (m) => { throw new Error(m); };
const browser = await chromium.launch({ channel: 'chrome' });
const extra = [];
/** Contexts that signed in to :4000; signed out before cleanup so no session outlives its mailbox. */
const signedIn = [];
/** Operator sessions (two-step sign-in turned on for the run); turned off again in cleanup. */
const operators = [];
let page;

async function theme(p, t) { await p.evaluate((t) => { document.documentElement.classList.remove('t-light', 't-dark', 'dark'); document.body.className = t; document.documentElement.classList.add(t); if (t === 't-dark') document.documentElement.classList.add('dark'); for (const r of document.querySelectorAll('.root')) { r.classList.remove('t-light', 't-dark'); r.classList.add(t); } }, t); }
async function shot(p, name) {
  if (!SHOTS) return;
  for (const t of ['t-light', 't-dark']) {
    await theme(p, t);
    await p.mouse.move(1, 1); await p.waitForTimeout(250);
    await p.screenshot({ path: `${SHOTS}/signup_${name}_${t === 't-light' ? 'light' : 'dark'}.png` });
  }
  await theme(p, 't-light');
}
const api = (p, method, url, body) => p.evaluate(async ([method, url, body]) => {
  const r = await fetch(url, { method, headers: { 'x-fllare-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}, [method, url, body]);

/** The newest development-only code mailed to `to`, from the gateway log. */
function codeFor(to, log = LOG) {
  const lines = readFileSync(log, 'utf8').split('\n').filter((l) => l.includes('DEV ONLY system mail') && l.includes(to));
  const m = lines.at(-1)?.match(/secret="?([^"\s]+)"?/);
  return m ? m[1] : null;
}
async function waitFor(f, what, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 300)); }
  fail(`timed out waiting for ${what}`);
}

async function fillAbout(p, email) {
  await p.fill('#su-name', 'Grace Uwase');
  await p.fill('#su-email', email);
  await p.fill('#su-title', 'Founder');
  await p.fill('#su-phone', '20 7946 0958');
}

/** A gateway on another port with a different signup mode (its own database; same Stalwart). */
async function gateway(mode, port) {
  const env = { ...process.env, FLLARE_SIGNUP_MODE: mode, FLLARE_GATEWAY_BIND: `127.0.0.1:${port}`, FLLARE_OPERATOR_BIND: `127.0.0.1:${port + 100}`, FLLARE_DB: `/tmp/fllare_qa/signup-${mode}-${ts}.db`, FLLARE_AUDIT_LOG: `/tmp/fllare_qa/signup-${mode}-${ts}.log`, FLLARE_AUTH_MAX_FAILURES: '200' };
  const log = `/tmp/fllare_qa/gateway-${mode}-${ts}.log`;
  const out = await import('node:fs').then((fs) => fs.openSync(log, 'w'));
  const child = spawn(path.join(ROOT, 'target/debug/fllare-gateway'), [], { cwd: ROOT, env, stdio: ['ignore', out, out] });
  extra.push(child);
  await waitFor(async () => { try { return (await fetch(`http://127.0.0.1:${port}/health`)).ok; } catch { return false; } }, `the ${mode} gateway`);
  return { url: `http://127.0.0.1:${port}`, log };
}

try {
  if (existsSync(DNS_FILE)) unlinkSync(DNS_FILE);
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  signedIn.push(ctx);
  page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));

  /* 1. Signup. */
  await page.goto(BASE + '/');
  await page.waitForSelector('[data-create-workspace] a');
  await page.click('[data-create-workspace] a');
  await page.waitForSelector('[data-step-form=about]');
  await shot(page, 'about');
  await fillAbout(page, OWNER);
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-step-form=company]');
  if ((await page.inputValue('#co-name')) !== `Signup ${ts}`) fail(`company name not prefilled: ${await page.inputValue('#co-name')}`);
  if ((await page.inputValue('#co-web')) !== DOMAIN) fail('website not prefilled');
  await page.fill('#co-name', 'Acme Rwanda Ltd');
  await page.click('label:has-text("10–49")');
  await page.click('#co-industry'); await page.click('[role=option]:has-text("Professional services")');
  await page.fill('#co-boxes', '12');
  await page.click('label:has-text("Google Workspace")');
  await page.click('[data-domain-choice=email]');
  if ((await page.inputValue('#co-work')) !== OWNER) fail('work email not prefilled from the contact address');
  await page.fill('#co-work', 'grace@gmail.com');
  await page.click('button[type=submit]');
  const freeMail = await (await page.waitForSelector('[data-domain-error]')).textContent();
  if (!freeMail.includes('personal address')) fail(`free mail message: ${freeMail}`);
  await page.fill('#co-work', OWNER);
  await shot(page, 'company');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-step-form=verify]');
  // Resumable: a reload comes back to the same step with the same draft.
  await page.waitForSelector('[data-dev-code-note]');
  await page.reload();
  await page.waitForSelector('[data-step-form=verify]');
  const code = await waitFor(() => codeFor(OWNER), 'the signup code in the gateway log');
  await page.fill('#su-code', code === '000000' ? '111111' : '000000');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-step-form=verify] [role=alert]');
  await shot(page, 'verify');
  await page.fill('#su-code', code);
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-step-form=secure]');
  await page.fill('#su-password', 'short');
  if ((await page.getAttribute('#su-strength', 'data-strength')) !== '1') fail('short password not rated weak');
  await page.fill('#su-password', OWNER_PW);
  await page.click('[data-twofa-start]');
  const secret = (await (await page.waitForSelector('[data-twofa-secret]')).getAttribute('data-twofa-secret'));
  await page.fill('#su-totp', totp(secret));
  await page.click('[data-twofa-confirm]');
  await page.waitForSelector('[data-recovery-codes]');
  await shot(page, 'secure');
  await page.click('[data-codes-saved]');
  await page.click('[data-accept-terms]');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-step-form=review]');
  await shot(page, 'review');
  await page.click('button[type=submit]');

  /* 2. The domain step. */
  await page.waitForSelector('[data-setup][data-setup-step=domain]', { timeout: 60000 });
  await page.waitForSelector('[data-domain-step=waiting]', { timeout: 30000 });
  if ((await page.getAttribute('[data-domain-status]', 'data-domain-status')) !== 'pending') fail('a new domain should be pending');
  const report = (await api(page, 'GET', `/api/v1/admin/domains/${DOMAIN}`)).json;
  // The DNS host is detected from the nameservers (scripted, development only).
  const records = {};
  const add = (k, v) => { (records[k] ||= []).push(v); };
  add(`${DOMAIN}|MX`, '1 aspmx.l.google.com');
  writeFileSync(DNS_FILE, JSON.stringify({ domains: { [DOMAIN]: { ns: ['ns51.domaincontrol.com', 'ns52.domaincontrol.com'], ttl: 300, records } } }));
  await page.click('[data-check-now]');
  await page.waitForSelector('[data-manual-records] h3:has-text("GoDaddy")', { timeout: 30000 });
  await page.click('[data-record=spf] button[aria-expanded]');
  await page.waitForSelector('[data-record-help]');
  await shot(page, 'domain_waiting');
  if (SHOTS) {
    // The same step as the owner sees it on a phone (the setup flow reopens where they left it).
    const ownerPhone = await seeded(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, storageState: await ctx.storageState() });
    const op2 = await ownerPhone.newPage();
    await op2.goto(BASE + '/#/mail');
    await op2.waitForSelector('[data-setup] [data-domain-step=waiting]', { timeout: 30000 });
    await shot(op2, 'phone_domain');
    await ownerPhone.close();
  }
  for (const r of report.records.filter((r) => r.required && r.group !== 'mx')) add(`${r.name}|${r.type}`, r.value);
  writeFileSync(DNS_FILE, JSON.stringify({ domains: { [DOMAIN]: { ns: ['ns51.domaincontrol.com', 'ns52.domaincontrol.com'], ttl: 300, records } } }));
  await page.click('[data-check-now]');
  await page.waitForSelector('[data-domain-step=connected]', { timeout: 30000 });
  await shot(page, 'domain_connected');
  await page.click('[data-domain-continue]');

  /* 3. Import (tailored), team, done. */
  await page.waitForSelector('[data-import-tips=google]');
  await shot(page, 'import');
  await page.click('[data-setup-step=import] [data-skip]');
  await page.waitForSelector('[data-team-input]');
  await page.fill('[data-team-input]', `ada-${ts}`);
  await page.click('[data-team-invite]');
  const link = await (await page.waitForSelector('[data-invite-link]')).getAttribute('data-invite-link');
  await shot(page, 'team');
  await page.click('[data-team-continue]');
  await page.waitForSelector('[data-setup-finish]');
  await shot(page, 'done');
  await page.click('[data-setup-finish]');
  await page.waitForSelector('[data-setup]', { state: 'detached' });
  const ob = (await api(page, 'GET', '/api/v1/onboarding')).json;
  if (!ob.complete || ob.steps.team !== 'done' || ob.steps.domain !== 'done') fail(`setup state not saved: ${JSON.stringify(ob)}`);
  await page.goto(BASE + '/#/admin/workspace');
  await page.waitForSelector('[data-save-workspace]');
  await shot(page, 'admin_workspace');

  /* 4. Isolation. */
  const users = (await api(page, 'GET', '/api/v1/admin/users')).json;
  if (users.some((u) => u.email.endsWith('@fllare.test'))) fail('the new owner sees dev workspace people');
  if ((await api(page, 'GET', '/api/v1/admin/domains/fllare.test')).status !== 404) fail('the new owner can open the dev domain');
  if ((await api(page, 'GET', '/api/v1/admin/system')).status !== 404) fail('system health is still in the customer API');
  if ((await api(page, 'GET', '/api/v1/operator/workspaces')).status !== 404) fail('the old operator API still answers');
  const audit = (await api(page, 'GET', '/api/v1/admin/audit?limit=200')).json;
  if (JSON.stringify(audit.events).includes('@fllare.test')) fail('the dev workspace audit leaks');
  if (!audit.events.some((e) => e.action === 'legal.accept')) fail('terms acceptance not audited');

  /* Teammate joins. */
  const mate = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  signedIn.push(mate);
  const mp = await mate.newPage();
  await mp.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
  await mp.waitForSelector('#join-password');
  await mp.fill('#join-password', MATE_PW);
  await shot(mp, 'join');
  await mp.click('button[type=submit]');
  await mp.waitForSelector('[role=dialog]', { timeout: 30000 }); // the personal welcome
  const me = (await api(mp, 'GET', '/api/v1/admin/me')).json;
  if (me.role !== 'member' || me.isAdmin) fail(`teammate role: ${JSON.stringify(me)}`);
  if (await mp.$('[data-setup]')) fail('a member saw the owner setup flow');

  /* 5. The operator, through the Operator API. */
  const op = await operatorSession();
  operators.push(op);
  const found = await op.call('GET', `/op/v1/workspaces?q=${DOMAIN}`);
  const wsId = found.json?.workspaces?.[0]?.id;
  if (!wsId) fail(`the operator does not see ${DOMAIN}: ${JSON.stringify(found.json)}`);
  const sus = await op.call('POST', `/op/v1/workspaces/${wsId}/suspend`, { reason: 'e2e' });
  if (sus.status !== 200 || sus.json.workspace.status !== 'suspended') fail(`suspend: ${sus.status} ${JSON.stringify(sus.json)}`);
  const refused = await fetch(BASE + '/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: MATE, password: MATE_PW }) });
  if (refused.status !== 403) fail(`a suspended workspace could sign in (${refused.status})`);
  const res = await op.call('POST', `/op/v1/workspaces/${wsId}/restore`);
  if (res.status !== 200) fail(`restore: ${res.status}`);
  const chk = await seeded(browser);
  signedIn.push(chk);
  const back = await chk.request.post(BASE + '/api/v1/auth/login', { data: { email: MATE, password: MATE_PW } });
  if (back.status() !== 200) fail(`restored workspace sign-in failed (${back.status()})`);
  // The customer app has no operator page any more.
  await page.goto(BASE + '/operator');
  await page.waitForTimeout(800);
  if (await page.$('[data-workspace], [data-new-invite]')) fail('the old /operator page still renders');
  await op.done(); operators.splice(operators.indexOf(op), 1);

  /* 6. Modes. */
  const closed = await gateway('closed', 4091);
  const cp = await (await seeded(browser)).newPage();
  await cp.goto(closed.url + '/');
  await cp.waitForSelector('#email');
  await cp.waitForTimeout(500);
  if (await cp.$('[data-create-workspace]')) fail('closed mode still offers "Create a workspace"');
  await cp.goto(closed.url + '/signup');
  await cp.waitForSelector('[data-signup-closed]');
  const r = await fetch(closed.url + '/api/v1/signup/start', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fllare-request': '1' }, body: JSON.stringify({ name: 'X', email: `x@${INVITE_DOMAIN}`, title: 'Y' }) });
  if (r.status !== 403) fail(`closed mode accepted a signup (${r.status})`);

  const inv = await gateway('invite', 4092);
  // Its own Operator API (its own database: two-step sign-in is turned on there and off again).
  const iop = await operatorSession({ base: inv.url, opBase: 'http://127.0.0.1:4192' });
  operators.push(iop);
  const created = await iop.call('POST', '/op/v1/invites', { note: 'e2e invite mode', days: 1 });
  if (created.status !== 201) fail(`invite code: ${created.status} ${JSON.stringify(created.json)}`);
  const inviteCode = created.json.code;
  const sp = await (await seeded(browser)).newPage();
  await sp.goto(inv.url + '/signup');
  await sp.waitForSelector('#su-invite');
  await fillAbout(sp, `grace@${INVITE_DOMAIN}`);
  await sp.click('button[type=submit]');
  await sp.waitForSelector('#su-invite[aria-invalid], [data-step-form=about] [data-slot=field-error]');
  await sp.fill('#su-invite', 'WRNG-CODE-0000');
  await sp.click('button[type=submit]');
  await sp.waitForSelector('text=not valid');
  await sp.fill('#su-invite', inviteCode);
  await sp.click('button[type=submit]');
  await sp.waitForSelector('[data-step-form=company]');

  /* Phone screenshots (390x844): a fresh signup draft and the domain step. */
  if (SHOTS) {
    const phone = await seeded(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const pp = await phone.newPage();
    await pp.goto(BASE + '/signup');
    await pp.waitForSelector('[data-step-form=about]');
    await shot(pp, 'phone_about');
    await phone.close();
  }
  console.log(`e2e signup ok: ${OWNER} created ${DOMAIN}, connected it, invited ${MATE}, isolation, operator suspend, closed and invite modes`);
} finally {
  try { if (existsSync(DNS_FILE)) unlinkSync(DNS_FILE); } catch {}
  for (const o of operators) { try { await o.done(); } catch (e) { console.error('cleanup:', e.message); } }
  for (const c of signedIn) { try { await c.request.post(BASE + '/api/v1/auth/logout', { headers: { 'x-fllare-request': '1' } }); } catch {} }
  for (const c of extra) { try { c.kill('SIGTERM'); } catch {} }
  for (const d of [DOMAIN, INVITE_DOMAIN]) {
    try { execFileSync('python3', [path.join(ROOT, 'scripts/e2e_cleanup_workspace.py'), d], { stdio: 'inherit' }); } catch (e) { console.error('cleanup:', e.message); }
  }
  await browser.close();
}
