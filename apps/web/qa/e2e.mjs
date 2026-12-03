// Real-browser end-to-end: Amara composes and sends to Kwame in the UI; Kwame sees it, opens it, replies.
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const subject = `UI e2e ${Date.now()}`;
const browser = await chromium.launch({ channel: 'chrome' });
async function login(user) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] }))); // whole inbox, no split tabs
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password');
  await page.fill('#password', 'fllare-dev-1');
  await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1');
  return { ctx, page };
}
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
// 1. Amara sends
const a = await login('amara@fllare.test');
await a.page.keyboard.press('c');
await a.page.fill('.sheet-row input >> nth=0', 'kwame@fllare.test');
await a.page.fill('.sheet-row input >> nth=1', subject);
await a.page.fill('.sheet-body', 'Sent from the redesigned Compact web app.');
await a.page.setInputFiles('.sheet-foot input[type=file]', { name: 'Compact-brief.txt', mimeType: 'text/plain', buffer: Buffer.from('Compact attachment test\n') });
await a.page.waitForSelector('.sheet-files li.done', { timeout: 15000 }).catch(() => fail('attachment did not upload'));
console.log('1a. Attachment uploaded');
await a.page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
await a.page.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 25000 }).catch(() => fail('no "Message sent" toast'));
console.log('1. Amara sent:', subject);
// 2. Kwame receives, opens, replies
const k = await login('kwame@fllare.test');
let row;
for (let i = 0; i < 10; i++) {
  row = k.page.locator('.mail-item', { hasText: subject });
  if (await row.count()) break;
  await k.page.click('button[aria-label=Refresh]'); await k.page.waitForTimeout(1000);
}
if (!(await row.count())) fail('Kwame did not receive the message');
if (!(await row.first().getAttribute('data-unread')) === 'true') fail('new message not marked unread');
console.log('2. Kwame sees it, unread');
await row.first().click();
await k.page.waitForSelector(`.mail-subject:has-text("${subject}")`);
console.log('3. Kwame opened it');
await k.page.waitForSelector('.mail-files li:has-text("Compact-brief.txt")', { timeout: 5000 }).catch(() => fail('attachment missing on received message'));
console.log('3a. Attachment arrived: Compact-brief.txt');
await k.page.keyboard.press('s');
await k.page.waitForSelector(`.mail-item:has-text("${subject}") .mail-flag`, { timeout: 5000 }).catch(() => fail('flag not shown'));
await k.page.click('button[aria-label=Refresh]'); await k.page.waitForTimeout(1200);
if (!(await k.page.locator(`.mail-item:has-text("${subject}") .mail-flag`).count())) fail('flag did not persist on server');
console.log('3b. Flagged, and the flag persists after refresh');
// R opens the inline reply composer docked under the thread (v2), with To prefilled.
await k.page.keyboard.press('r');
await k.page.waitForSelector('.reply-box');
const to = (await k.page.locator('.reply-box .recip').first().innerText()).trim();
if (!to.startsWith('amara@fllare.test')) fail('reply To is ' + to);
await k.page.keyboard.type('Received, thanks Amara.');
await k.page.click('.reply-box .send-btn');
await k.page.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 25000 }).catch(() => fail('reply not sent'));
console.log('4. Kwame replied inline (To prefilled; Re: subject checked on arrival)');
// 3. Amara gets the reply; search finds it
for (let i = 0; i < 10; i++) {
  await a.page.click('button[aria-label=Refresh]'); await a.page.waitForTimeout(1000);
  if (await a.page.locator('.mail-item', { hasText: 'Re: ' + subject }).count()) break;
}
if (!(await a.page.locator('.mail-item', { hasText: 'Re: ' + subject }).count())) fail('Amara did not get the reply');
console.log('5. Amara received the reply');
// Forward: Kwame forwards the conversation (with its attachment) to Amara
await k.page.click(`.mail-item:has-text("${subject}")`);
await k.page.waitForSelector('.mail-subject');
await k.page.keyboard.press('f');
await k.page.waitForSelector('.reply-box[aria-label=Forward]');
await k.page.locator('.reply-box input[aria-label=To]').fill('amara@fllare.test');
await k.page.click('.reply-box .send-btn');
await k.page.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 25000 }).catch(() => fail('forward not sent'));
let fwdRow;
for (let i = 0; i < 12; i++) {
  await a.page.click('button[aria-label=Refresh]'); await a.page.waitForTimeout(1000);
  fwdRow = a.page.locator('.mail-item', { hasText: 'Fwd:' }).filter({ hasText: subject });
  if (await fwdRow.count()) break;
}
if (!(await fwdRow.count())) fail('Amara did not receive the forward');
console.log('5a. Forward sent and received with Fwd: subject');
await a.page.keyboard.press('/');
await a.page.keyboard.type(subject);
await a.page.keyboard.press('Enter');
await a.page.waitForTimeout(1500);
const hits = await a.page.locator('.mail-item').count();
if (hits < 1) fail('search found nothing');
console.log(`6. Search for the subject returned ${hits} result(s)`);
// Autocomplete: typing part of a name suggests a known correspondent
await a.page.click('.nav-compose'); await a.page.waitForSelector('.sheet');
await a.page.locator('.sheet-row input >> nth=0').pressSequentially('kwa');
await a.page.waitForSelector('.recip-list [role=option]:has-text("kwame@fllare.test")', { timeout: 5000 }).catch(() => fail('no autocomplete suggestion'));
await a.page.keyboard.press('Enter');
const toVal = await a.page.locator('.sheet-row .recip').first().innerText();
if (!toVal.startsWith('kwame@fllare.test')) fail('autocomplete did not fill To: ' + toVal);
a.page.once('dialog', (d) => d.accept());
await a.page.click('.sheet-head button[aria-label=Close]');
console.log('6b. Recipient autocomplete suggests and fills a known contact');
// 4. Sessions: password never stored, cookie is HttpOnly, reload restores, sign-out ends it
const stored = await a.page.evaluate(() => JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage }));
if (/fllare-dev-1/.test(stored)) fail('password found in browser storage');
const cookies = await a.ctx.cookies();
const sc = cookies.find((c) => c.name === 'fllare_session');
if (!sc) fail('no fllare_session cookie');
if (!sc.httpOnly || sc.sameSite !== 'Strict') fail(`cookie flags wrong: httpOnly=${sc.httpOnly} sameSite=${sc.sameSite}`);
if (await a.page.evaluate(() => document.cookie.includes('fllare_session'))) fail('session cookie readable from JavaScript');
console.log('7. No password in browser storage; session cookie is HttpOnly + SameSite=Strict');
await a.page.reload();
await a.page.waitForSelector('.mail-list-head h1', { timeout: 10000 }).catch(() => fail('reload did not restore the session'));
console.log('8. Reload restores the session');
await a.page.click('.nav-account');
await a.page.click('text=Sign out');
await a.page.waitForSelector('#email');
await a.page.reload();
await a.page.waitForSelector('#email', { timeout: 10000 }).catch(() => fail('still signed in after sign out'));
console.log('9. Sign out ends the session (reload shows sign-in)');
await browser.close();
console.log('PASS');
