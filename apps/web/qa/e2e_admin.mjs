// Admin console e2e (amara@ is the admin; kwame@ receives): add person → they sign in → suspend blocks sign-in → reactivate →
// reset password → group create + mail to the group is delivered → delete group and person → audit log shows it all;
// DNS page; non-admins can't see the console. Only fllare.test addresses are mailed.
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
async function open(user, pw = 'fllare-dev-1') {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })));
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', pw);
  await page.click('button[type=submit]');
  return page;
}
async function login(user, pw) { const p = await open(user, pw); await p.waitForSelector('.mail-list-head h1', { timeout: 20000 }); return p; }
const basic = (u, p) => 'Basic ' + Buffer.from(`${u}:${p}`).toString('base64');
const stamp = Date.now().toString().slice(-7);
const local = `qa-ui-${stamp}`;
const email = `${local}@fllare.test`;
const group = `qa-group-${stamp}`;
const go = async (page, section) => { await page.click(`[data-admin-nav] button:has-text("${section}")`); };

const a = await login('amara@fllare.test');
await a.click('nav[aria-label=Apps] button[aria-label="Workspace admin"]').catch(() => fail('admin does not see the console'));
await a.waitForSelector('[data-admin-page=overview] [data-attention], [data-admin-page=overview] :text("Nothing needs your attention")', { timeout: 30000 }).catch(() => fail('overview did not load'));
console.log('1. Admin console opens on Overview with live numbers');

await go(a, 'People');
await a.waitForSelector('.people-table tbody tr[data-email]', { timeout: 15000 }).catch(() => fail('people table did not load'));
if (!(await a.locator('.people-table tr[data-email="amara@fllare.test"] .you').count())) fail('admin row not marked You');
await a.click('[data-add-person]');
await a.fill('#a-first', 'QA'); await a.fill('#a-last', `Temp ${stamp}`);
await a.fill('#a-local', local);
await a.click('[role=dialog] button[type=submit]');
await a.waitForSelector('.secret-box code', { timeout: 15000 }).catch(() => fail('no temp password shown'));
const pw1 = (await a.textContent('.secret-box code')).trim();
if (pw1.length !== 20) fail('temp password length ' + pw1.length);
await a.click('[role=dialog] button:has-text("Done")');
await a.waitForSelector(`.people-table tr[data-email="${email}"]`, { timeout: 10000 }).catch(() => fail('new person not listed'));
const n = await login(email, pw1).catch(() => fail('new person could not sign in'));
await n.context().close();
console.log(`2. Added ${email} from the side sheet; they sign in with the one-time password`);

// Suspend blocks every sign-in; reactivate restores it.
await a.click(`button[aria-label="Actions for ${email}"]`);
await a.click('[role=menuitem]:has-text("Suspend")');
await a.waitForSelector(`.people-table tr[data-email="${email}"] :text("Suspended")`, { timeout: 10000 }).catch(() => fail('status did not change to Suspended'));
const blocked = await open(email, pw1);
await blocked.waitForSelector('[data-signin-blocked=account_suspended]', { timeout: 10000 }).catch(() => fail('suspended person could still sign in'));
await blocked.context().close();
const direct = await fetch(`${BASE}/jmap/session`, { headers: { authorization: basic(email, pw1) } });
if (direct.status !== 403) fail('suspended Basic auth through the proxy returned ' + direct.status);
await a.click(`button[aria-label="Actions for ${email}"]`);
await a.click('[role=menuitem]:has-text("Reactivate")');
await a.waitForSelector(`.people-table tr[data-email="${email}"] :text("Active")`, { timeout: 10000 }).catch(() => fail('did not reactivate'));
await (await login(email, pw1)).context().close();
console.log('3. Suspend blocks web sign-in and the mail server; reactivating restores it');

// Reset password from the person page.
await a.click(`.people-table tr[data-email="${email}"] button:has-text("QA Temp")`);
await a.waitForSelector('[data-admin-page=user] h1');
await a.click('[data-admin-page=user] button:has-text("Reset password")');
await a.waitForSelector('.secret-box code');
const pw2 = (await a.textContent('.secret-box code')).trim();
if (pw2 === pw1) fail('reset returned the same password');
await a.click('[role=dialog] button:has-text("Done")');
await (await login(email, pw2)).context().close();
console.log('4. Reset password from the person page; the new password signs in');

// Group: create with kwame, mail it, kwame receives.
await go(a, 'Groups');
await a.click('[data-create-group]');
await a.fill('#g-name', `QA group ${stamp}`);
await a.fill('#g-local', group);
await a.fill('#g-add', 'kwame@fllare.test'); await a.keyboard.press('Enter');
await a.fill('#g-add', email); await a.keyboard.press('Enter');
await a.click('[role=dialog] button[type=submit]');
await a.waitForSelector(`[data-group="${group}@fllare.test"]`, { timeout: 10000 }).catch(() => fail('group not listed'));
const subject = `QA group delivery ${stamp}`;
await a.click('[data-admin-nav] button:has-text("Back to mail")');
await a.waitForSelector('.mail-list-head h1');
await a.keyboard.press('c'); await a.waitForSelector('.sheet');
await a.fill('.sheet-row input >> nth=0', `${group}@fllare.test`);
await a.fill('.sheet-row input >> nth=1', subject);
await a.click('.send-btn');
await a.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 30000 }).catch(() => fail('send to group failed'));
let got = false;
const kses = await (await fetch(`${BASE}/jmap/session`, { headers: { authorization: basic('kwame@fllare.test', 'fllare-dev-1') } })).json();
const kacct = kses.primaryAccounts['urn:ietf:params:jmap:mail'];
for (let i = 0; i < 30 && !got; i++) {
  const r = await fetch(`${BASE}/jmap/`, { method: 'POST', headers: { authorization: basic('kwame@fllare.test', 'fllare-dev-1'), 'content-type': 'application/json' },
    body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: [['Email/query', { accountId: kacct, filter: { subject } }, 'q']] }) });
  got = ((await r.json()).methodResponses?.[0]?.[1]?.ids?.length ?? 0) > 0;
  if (!got) await new Promise((res) => setTimeout(res, 1000));
}
if (!got) fail('mail to the group did not reach kwame');
console.log('5. Created a group; mail to it was delivered to a member’s inbox');

// Clean up through the UI: delete the group and the person (typed confirmation).
await a.click('nav[aria-label=Apps] button[aria-label="Workspace admin"]');
await go(a, 'Groups');
await a.click(`button[aria-label="Actions for ${group}@fllare.test"]`);
await a.click('[role=menuitem]:has-text("Delete")');
if (!(await a.isDisabled('.confirm-typed'))) fail('delete enabled before typing the address');
await a.fill('#confirm-typed', `${group}@fllare.test`); await a.click('.confirm-typed');
await a.waitForSelector(`[data-group="${group}@fllare.test"]`, { state: 'detached', timeout: 10000 }).catch(() => fail('group still listed'));
await go(a, 'People');
await a.click(`button[aria-label="Actions for ${email}"]`);
await a.click('[role=menuitem]:has-text("Delete")');
await a.fill('#confirm-typed', email); await a.click('.confirm-typed');
await a.waitForSelector(`.people-table tr[data-email="${email}"]`, { state: 'detached', timeout: 15000 }).catch(() => fail('person still listed'));
console.log('6. Group and person deleted with typed confirmation');

await go(a, 'Audit log');
await a.waitForSelector('.audit tbody tr[data-action]', { timeout: 10000 });
await a.fill('input[aria-label="Filter by target"]', stamp);
for (const act of ['user.create', 'user.suspend', 'user.unsuspend', 'user.reset_password', 'group.create', 'group.delete', 'user.delete']) {
  await a.waitForSelector(`.audit tr[data-action="${act}"]`, { timeout: 10000 }).catch(() => fail('audit log is missing ' + act));
}
console.log('7. Audit log shows create, suspend, reactivate, reset, group create/delete and delete');

await go(a, 'Domains');
await a.click('[data-domain-row="fllare.test"] button');
await a.waitForSelector('.dns-table tbody tr[data-record]', { timeout: 20000 }).catch(() => fail('no DNS records'));
const types = await a.locator('.dns-rtype').allTextContents();
for (const t of ['MX', 'TXT']) if (!types.includes(t)) fail('missing DNS record type ' + t);
await go(a, 'Billing');
await a.waitForSelector('[data-billing-status]:has-text("Billing isn’t connected yet")');
console.log(`8. Domains lists ${types.length} records; Billing says it isn’t connected (no fake invoices)`);

const k = await login('kwame@fllare.test');
await k.waitForTimeout(1500);
if (await k.locator('nav[aria-label=Apps] button[aria-label="Workspace admin"]').count()) fail('non-admin sees the console');
const status = await k.evaluate(async () => (await fetch('/api/v1/admin/users', { headers: { 'x-fllare-request': '1' } })).status);
if (status !== 403) fail('non-admin API status ' + status);
console.log('9. Non-admins see no console and the API refuses (403)');
await browser.close();
console.log('PASS');
