// Workspace admin e2e: add person → they sign in → reset password → remove; DNS tab; non-admins can't see it.
import { chromium } from '@playwright/test';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
async function login(user, pw = 'fllare-dev-1') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', pw);
  await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1', { timeout: 15000 });
  return page;
}
const stamp = Date.now().toString().slice(-7);
const local = `qa-ui-${stamp}`;
const email = `${local}@fllare.test`;

const a = await login('amara@fllare.test');
await a.waitForSelector('nav[aria-label=Apps] button[aria-label="Workspace admin"]', { timeout: 5000 }).catch(() => fail('admin does not see Workspace'));
await a.click('nav[aria-label=Apps] button[aria-label="Workspace admin"]');
await a.waitForSelector('.people tbody tr', { timeout: 10000 }).catch(() => fail('people table did not load'));
if (!(await a.locator('.people tr:has-text("amara@fllare.test") .you').count())) fail('admin row not marked You');
console.log('1. Admin sees Workspace › People, own row marked You');

await a.click('button:has-text("Add person")');
await a.fill('#a-name', `QA Temp ${stamp}`);
await a.fill('#a-local', local);
await a.click('[role=dialog] button[type=submit]');
await a.waitForSelector('.secret code', { timeout: 10000 }).catch(() => fail('no temp password shown'));
const pw1 = (await a.textContent('.secret code')).trim();
if (pw1.length !== 20) fail('temp password length ' + pw1.length);
await a.click('[role=dialog] button:has-text("Done")');
await a.waitForSelector(`.people tr:has-text("${email}")`, { timeout: 10000 }).catch(() => fail('new person not listed'));
console.log(`2. Added ${email}; 20-char temporary password shown once`);

const n = await login(email, pw1).catch(() => fail('new person could not sign in with temp password'));
console.log('3. New person signed in with the temporary password');
await n.context().close();

await a.click(`button[aria-label="Actions for ${email}"]`);
await a.click('[role=menuitem]:has-text("Reset password")');
await a.waitForSelector('.secret code', { timeout: 10000 }).catch(() => fail('reset did not show a password'));
const pw2 = (await a.textContent('.secret code')).trim();
if (pw2 === pw1) fail('reset returned the same password');
await a.click('[role=dialog] button:has-text("Done")');
await login(email, pw2).catch(() => fail('could not sign in with reset password')).then((p) => p.context().close());
console.log('4. Password reset works; the new password signs in');

await a.click(`button[aria-label="Actions for ${email}"]`);
await a.click('[role=menuitem]:has-text("Remove")');
await a.waitForSelector('[role=alertdialog]');
if (!(await a.isDisabled('.remove-confirm'))) fail('remove enabled before typing the email');
await a.fill('#r-confirm', email);
await a.click('.remove-confirm');
await a.waitForSelector(`.people tr:has-text("${email}")`, { state: 'detached', timeout: 10000 }).catch(() => fail('person still listed after removal'));
console.log('5. Removal requires typing the email; person removed');

await a.click('button[role=tab]:has-text("Domain & DNS")');
await a.waitForSelector('.dns-list tbody tr', { timeout: 15000 }).catch(() => fail('no DNS records'));
const types = await a.locator('.dns-type').allTextContents();
for (const t of ['MX', 'TXT']) if (!types.includes(t)) fail('missing DNS record type ' + t);
console.log(`6. Domain setup lists ${types.length} records (${[...new Set(types)].join(', ')})`);

const k = await login('kwame@fllare.test');
await k.waitForTimeout(1500);
if (await k.locator('nav[aria-label=Apps] button[aria-label="Workspace admin"]').count()) fail('non-admin sees Workspace');
const status = await k.evaluate(async () => (await fetch('/api/v1/admin/users', { headers: { 'x-fllare-request': '1' } })).status);
if (status !== 403) fail('non-admin API status ' + status);
console.log('7. Non-admin sees no Workspace and the API refuses (403)');
await browser.close();
console.log('PASS');
