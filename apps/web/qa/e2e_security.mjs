// Account security e2e (kwame@ only): two-step sign-in enrol → sign in with a code → replay refused → recovery code →
// proxy refuses the bare password → turn off; change password and back. Always leaves kwame without 2FA and on fllare-dev-1.
import { chromium } from '@playwright/test';
import { totp } from './totp.mjs';
import { api, apiLogin } from './ops_lib.mjs';
import { seeded } from './consent_seed.mjs';

const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const USER = 'kwame@fllare.test';
const PW = 'fllare-dev-1';
const PW2 = `qa-Temp-${Date.now().toString(36)}-pass`;
const browser = await chromium.launch({ channel: 'chrome' });
let failed = false;
const fail = (m) => { failed = true; throw new Error(m); };
const state = { codes: null, secret: null, pw: PW };

async function open(user, pw) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', pw);
  await page.click('button[type=submit]');
  return page;
}
async function login(user, pw) { const p = await open(user, pw); await p.waitForSelector('.mail-list-head h1', { timeout: 20000 }); return p; }
async function settings(page, section) {
  if (!(await page.locator('[data-settings]').count())) { await page.click('.nav-account'); await page.click('[role=menuitem]:has-text("Settings")'); await page.waitForSelector('[data-settings]'); }
  await page.click(`[data-settings-nav] button:has-text("${section}")`);
}
/** Wait until the next 30 s step so a fresh code is never a replay of the last one. */
async function freshCode(secret, lastStep) {
  while (Math.floor(Date.now() / 30000) <= lastStep) await new Promise((r) => setTimeout(r, 1000));
  return { code: totp(secret), step: Math.floor(Date.now() / 30000) };
}
const basic = (u, p) => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');

try {
  const k = await login(USER, PW);
  await settings(k, 'Password and two-step');
  await k.waitForSelector('[data-two-step-card]');
  if (!(await k.locator('[data-enable-2fa]').count())) fail('kwame already has two-step sign-in on; clean up first');
  // Start a setup and cancel it: the pending secret must be thrown away on the server, not just hidden.
  await k.click('[data-enable-2fa]');
  await k.waitForSelector('[data-setup] [data-qr]');
  const abandoned = (await k.textContent('[data-setup] [data-secret]')).replace(/\s/g, '');
  await k.click('[data-cancel-2fa]');
  await k.waitForSelector('[data-setup]', { state: 'detached' });
  await k.waitForSelector('[data-enable-2fa]');
  const kc = await apiLogin(USER, PW);
  const stale = await api(kc, 'POST', '/api/v1/account/2fa/enable', { code: totp(abandoned) });
  if (stale.status !== 422 || stale.json?.error?.code !== 'no_pending_setup') fail('a cancelled setup can still be confirmed: ' + JSON.stringify(stale));
  const still = await api(kc, 'GET', '/api/v1/account/security');
  if (still.json?.twoFactor?.enabled) fail('cancelling turned two-step sign-in on');
  console.log('0. Cancel setup discards the pending secret on the server (confirming it afterwards is refused)');
  await k.click('[data-enable-2fa]');
  await k.waitForSelector('[data-setup] [data-qr]');
  state.secret = (await k.textContent('[data-setup] [data-secret]')).replace(/\s/g, '');
  if (state.secret.length < 32) fail('secret looks wrong: ' + state.secret.length);
  let last = Math.floor(Date.now() / 30000);
  await k.fill('#tfa-code', totp(state.secret));
  await k.click('[data-setup] button:has-text("Turn on")');
  await k.waitForSelector('[data-new-codes] [data-recovery-codes] li', { timeout: 10000 }).catch(() => fail('no recovery codes after turning on'));
  state.codes = await k.locator('[data-recovery-codes] li').allTextContents();
  if (state.codes.length !== 10) fail('expected 10 recovery codes, got ' + state.codes.length);
  await k.click('button:has-text("I’ve saved them")');
  await k.waitForSelector('[data-two-step-card] >> text=Recovery codes');
  console.log('1. Enrolled two-step sign-in with a QR/secret and a live code; 10 recovery codes shown once');

  // The bare password no longer opens a session or the proxy.
  const step = await open(USER, PW);
  await step.waitForSelector('[data-two-step=verify]', { timeout: 15000 }).catch(() => fail('password alone signed in'));
  await step.fill('#code', '000000'); await step.click('button[type=submit]');
  await step.waitForSelector('[role=alert]:has-text("tries left")', { timeout: 8000 }).catch(() => fail('wrong code not refused with attempts left'));
  const fresh = await freshCode(state.secret, last); last = fresh.step;
  await step.fill('#code', fresh.code); await step.click('button[type=submit]');
  await step.waitForSelector('.mail-list-head h1', { timeout: 15000 }).catch(() => fail('valid code did not sign in'));
  console.log('2. Sign-in asks for a code; a wrong one is refused, the right one signs in');
  const replay = await open(USER, PW);
  await replay.waitForSelector('[data-two-step=verify]');
  await replay.fill('#code', fresh.code); await replay.click('button[type=submit]');
  await replay.waitForSelector('[role=alert]:has-text("already used")', { timeout: 8000 }).catch(() => fail('replayed code was not refused'));
  console.log('3. Reusing the same code is refused (replay protection)');
  await replay.click('button:has-text("Use a recovery code")');
  await replay.fill('#code', state.codes[0]); await replay.click('button[type=submit]');
  await replay.waitForSelector('.mail-list-head h1', { timeout: 15000 }).catch(() => fail('recovery code did not sign in'));
  console.log('4. A recovery code signs in');
  const r = await fetch(`${BASE}/jmap/session`, { headers: { authorization: basic(USER, PW) } });
  const body = await r.json().catch(() => ({}));
  if (r.status !== 401 || body?.error?.code !== 'two_factor_required') fail(`proxy accepted the bare password: ${r.status}`);
  console.log('5. The JMAP proxy refuses the bare password while two-step is on');
  await step.context().close(); await replay.context().close();

  // Turn it off with password + recovery code.
  await settings(k, 'Sessions and activity'); await settings(k, 'Password and two-step');
  await k.click('[data-two-step-card] button:has-text("Turn off")');
  await k.fill('#re-pw', PW); await k.fill('#re-code', state.codes[1]);
  await k.click('[data-confirm-2fa]');
  await k.waitForSelector('[data-two-step-card] [data-enable-2fa]', { timeout: 10000 }).catch(() => fail('two-step did not turn off'));
  state.codes = null;
  const plain = await login(USER, PW).catch(() => fail('plain sign-in did not come back'));
  await plain.context().close();
  console.log('6. Turned off with password + recovery code; plain sign-in works again');

  // Change the password and back.
  await settings(k, 'Password and two-step');
  const change = async (from, to) => {
    await k.fill('#pw-current', from); await k.fill('#pw-new', to); await k.fill('#pw-again', to);
    await k.click('[data-password-form] button[type=submit]');
    await k.waitForFunction(() => !document.querySelector('#pw-current')?.value, null, { timeout: 10000 }).catch(() => fail('password change did not complete'));
    state.pw = to;
  };
  await k.fill('#pw-current', 'wrong-password'); await k.fill('#pw-new', PW2); await k.fill('#pw-again', PW2);
  await k.click('[data-password-form] button[type=submit]');
  await k.waitForSelector('[data-password-form] [role=alert]:has-text("isn’t correct")', { timeout: 8000 }).catch(() => fail('wrong current password not refused'));
  await change(PW, PW2);
  const old = await open(USER, PW);
  await old.waitForSelector('[role=alert]', { timeout: 10000 }).catch(() => fail('old password still works'));
  await old.context().close();
  await (await login(USER, PW2)).context().close();
  await change(PW2, PW);
  await (await login(USER, PW)).context().close();
  console.log('7. Password changed (old one refused, new one works) and changed back');
  await k.context().close();
} catch (e) {
  failed = true;
  console.error('FAIL:', e.message);
} finally {
  // Never leave kwame with two-step on or a changed password.
  const ctx = await seeded(browser);
  const page = await ctx.newPage();
  await page.goto(BASE + '/');
  const r = await page.evaluate(async ({ pw, codes, secret, base }) => {
    const out = [];
    const lr = await fetch(base + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'kwame@fllare.test', password: pw }) });
    const j = await lr.json().catch(() => ({}));
    out.push('login ' + lr.status + ' ' + (j.twoFactor ?? 'session'));
    if (j.twoFactor === 'verify' && codes) {
      const v = await fetch(base + '/api/v1/auth/login/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challenge: j.challenge, code: codes[2] }) });
      out.push('verify ' + v.status);
    }
    const sec = await (await fetch(base + '/api/v1/account/security')).json().catch(() => null);
    if (sec?.twoFactor?.enabled && codes) {
      const d = await fetch(base + '/api/v1/account/2fa/disable', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-fllare-request': '1' }, body: JSON.stringify({ password: pw, code: codes[3] }) });
      out.push('disable ' + d.status);
    }
    if (pw !== 'fllare-dev-1') {
      const c = await fetch(base + '/api/v1/account/password', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-fllare-request': '1' }, body: JSON.stringify({ current: pw, next: 'fllare-dev-1' }) });
      out.push('password ' + c.status);
    }
    return out.join(', ');
  }, { pw: state.pw, codes: state.codes, secret: state.secret, base: BASE });
  if (failed) console.error('cleanup:', r);
  await browser.close();
}
if (failed) process.exit(1);
console.log('PASS');
