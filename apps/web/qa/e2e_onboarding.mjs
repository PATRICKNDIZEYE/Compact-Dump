// First-run onboarding e2e. amara@ (admin) adds two throwaway people; the first goes through the whole welcome flow
// (name, theme, signature, two-step sign-in: start, cancel, start again, turn on, recovery codes, tour), the second
// skips it. Both must see it exactly once. kwame@ (an existing person) must not see it. Throwaway people are deleted at the end.
import { chromium } from '@playwright/test';
import { api, apiLogin, BASE, browserLogin, deleteUser, PW } from './ops_lib.mjs';
import { totp } from './totp.mjs';

const stamp = Date.now().toString(36);
const A = `qa-welcome-${stamp}@fllare.test`;
const B = `qa-skip-${stamp}@fllare.test`;
const browser = await chromium.launch({ channel: 'chrome' });
const fail = (m) => { throw new Error(m); };
let admin = null;
let tempPw = {};

try {
  admin = await apiLogin('amara@fllare.test');
  for (const [email, name] of [[A, 'Welcome Tester'], [B, 'Skip Tester']]) {
    const r = await api(admin, 'POST', '/api/v1/admin/users', { localPart: email.split('@')[0], name });
    if (r.status !== 201) fail(`could not create ${email}: ${r.status}`);
    tempPw[email] = r.json.tempPassword;
  }

  // Existing people are not welcomed.
  const old = await browserLogin(browser, 'kwame@fllare.test');
  await old.waitForSelector('.mail-list-head h1', { timeout: 15000 });
  await old.waitForTimeout(1200);
  if (await old.locator('[data-welcome]').count()) fail('kwame (an existing person) saw the welcome flow');
  await old.context().close();
  console.log('1. An existing person is not shown the welcome flow');

  // The full flow.
  const p = await browserLogin(browser, A, tempPw[A]);
  await p.waitForSelector('[data-welcome][data-step=name]', { timeout: 15000 }).catch(() => fail('welcome flow did not open'));
  const steps = async () => (await p.textContent('[data-welcome-progress]')).trim();
  if (!/Step 1 of 5/.test(await steps())) fail('expected 5 steps with two-step available: ' + (await steps()));
  await p.fill('#w-name', 'Welcome T. Tester');
  await p.click('[data-welcome] button:has-text("Continue")');
  await p.waitForSelector('[data-welcome][data-step=theme]');
  const wasDark = await p.evaluate(() => document.documentElement.classList.contains('dark'));
  await p.click(`[data-welcome] [role=radio]:has-text("${wasDark ? 'Light' : 'Dark'}")`);
  await p.waitForFunction((d) => document.documentElement.classList.contains('dark') !== d, wasDark, { timeout: 5000 }).catch(() => fail('theme did not change'));
  await p.click('[data-welcome] button:has-text("Continue")');
  await p.waitForSelector('[data-welcome][data-step=signature]');
  await p.fill('#w-sig', 'Welcome T. Tester\nQA analyst <script>');
  await p.click('[data-welcome] button:has-text("Save signature")');
  await p.waitForSelector('[data-welcome][data-step=two-step]', { timeout: 10000 }).catch(() => fail('signature did not save'));
  console.log('2. Name, theme and signature steps work and move on');

  // Two-step: start, cancel, start again, turn on.
  await p.click('[data-welcome-2fa-start]');
  await p.waitForSelector('[data-welcome] [data-qr]');
  const firstSecret = (await p.textContent('[data-welcome] [data-secret]')).replace(/\s/g, '');
  await p.click('[data-welcome-2fa-cancel]');
  await p.waitForSelector('[data-welcome-2fa-start]');
  if (await p.locator('[data-welcome] [data-qr]').count()) fail('the QR code is still showing after Cancel setup');
  const cookieA = await apiLogin(A, tempPw[A]);
  const late = await api(cookieA, 'POST', '/api/v1/account/2fa/enable', { code: totp(firstSecret) });
  if (late.status !== 422 || late.json?.error?.code !== 'no_pending_setup') fail('the cancelled secret can still be confirmed: ' + JSON.stringify(late));
  console.log('3. Cancel setup throws the pending secret away (confirming it afterwards is refused)');
  await p.click('[data-welcome-2fa-start]');
  await p.waitForSelector('[data-welcome] [data-qr]');
  const secret = (await p.textContent('[data-welcome] [data-secret]')).replace(/\s/g, '');
  if (secret === firstSecret) fail('a second setup reused the cancelled secret');
  await p.fill('#w-code', totp(secret));
  await p.click('[data-welcome] button:has-text("Turn on")');
  await p.waitForSelector('[data-welcome-codes] [data-recovery-codes] li', { timeout: 10000 }).catch(() => fail('no recovery codes after turning on'));
  if ((await p.locator('[data-recovery-codes] li').count()) !== 10) fail('expected 10 recovery codes');
  if (await p.locator('[data-welcome-codes] button:has-text("Continue")').isEnabled()) fail('Continue should wait for "I\'ve saved these codes"');
  await p.check('[data-welcome-codes] input[type=checkbox]');
  await p.click('[data-welcome-codes] button:has-text("Continue")');
  await p.waitForSelector('[data-welcome][data-step=tour]');
  const tour = await p.textContent('[data-welcome]');
  if (!/Search and commands/.test(tour) || !/rail on the left/.test(tour)) fail('tour text missing');
  await p.click('[data-welcome-finish]');
  await p.waitForSelector('[data-welcome]', { state: 'detached' });
  console.log('4. Two-step sign-in turned on from the flow, recovery codes shown once, tour finished');

  // Results are real: pref, identity name, signature, 2FA state.
  const prefs = (await api(cookieA, 'GET', '/api/v1/prefs')).json;
  if (prefs.onboarding?.state !== 'done') fail('onboarding pref is ' + JSON.stringify(prefs.onboarding));
  const sec = (await api(cookieA, 'GET', '/api/v1/account/security')).json;
  const info = await p.evaluate(async () => {
    const s = await (await fetch('/jmap/session')).json();
    const acct = s.primaryAccounts['urn:ietf:params:jmap:mail'];
    const r = await (await fetch('/jmap/', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fllare-request': '1' }, body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'], methodCalls: [['Identity/get', { accountId: acct }, '0']] }) })).json();
    return r.methodResponses[0][1].list[0];
  });
  if (info.name !== 'Welcome T. Tester') fail('identity name not saved: ' + info.name);
  if (!/QA analyst/.test(info.textSignature) || /<script>/.test(info.htmlSignature)) fail('signature wrong: ' + JSON.stringify(info));
  if (!sec?.twoFactor?.enabled) fail('two-step sign-in is not on after the flow');
  console.log('5. Saved for real: onboarding=done, display name, escaped signature');

  // Shows once.
  await p.reload();
  await p.waitForSelector('.mail-list-head h1', { timeout: 20000 });
  await p.waitForTimeout(1500);
  if (await p.locator('[data-welcome]').count()) fail('the welcome flow came back after finishing');
  console.log('6. After finishing it does not come back');
  await p.context().close();

  // The skipper.
  const q = await browserLogin(browser, B, tempPw[B]);
  await q.waitForSelector('[data-welcome]');
  await q.click('[data-welcome-skip]');
  await q.waitForSelector('[data-welcome]', { state: 'detached' });
  await q.waitForTimeout(400);
  await q.reload();
  await q.waitForSelector('.mail-list-head h1', { timeout: 20000 });
  await q.waitForTimeout(1200);
  if (await q.locator('[data-welcome]').count()) fail('the welcome flow came back after skipping');
  const skipped = (await api(await apiLogin(B, tempPw[B]), 'GET', '/api/v1/prefs')).json.onboarding;
  if (skipped?.state !== 'skipped') fail('skip was not stored: ' + JSON.stringify(skipped));
  console.log('7. Skipping is remembered and the flow does not return');
  await q.context().close();
  console.log('OK');
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  if (admin) { await deleteUser(admin, A).catch(() => undefined); await deleteUser(admin, B).catch(() => undefined); }
  await browser.close();
}
