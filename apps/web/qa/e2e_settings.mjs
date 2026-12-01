// Settings e2e (amara@ and kwame@ only): signature persists and is used; auto-reply really arrives; forwarding saves a
// server rule and turns off; appearance and notification toggles persist on the account; unsaved changes are guarded.
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
async function login(user) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] }))); // whole inbox, no split tabs
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1');
  await page.click('button[type=submit]'); await page.waitForSelector('.mail-list-head h1');
  return page;
}
async function openSettings(page, section) {
  if (!(await page.locator('[data-settings]').count())) { await page.click('.nav-account'); await page.click('[role=menuitem]:has-text("Settings")'); await page.waitForSelector('[data-settings]'); }
  await page.click(`[data-settings-nav] button:has-text("${section}")`);
}
// page.waitForFunction does not wait for an async predicate (a Promise is always truthy), so poll with evaluate.
const until = async (page, fn, timeout = 15000) => {
  for (const end = Date.now() + timeout; Date.now() < end; await page.waitForTimeout(250)) if (await page.evaluate(fn)) return true;
  throw new Error('condition not met within ' + timeout + ' ms');
};
const prefs = (page) => page.evaluate(async () => (await fetch('/api/v1/prefs')).json());
const stamp = Date.now();

const a = await login('amara@fllare.test');
await openSettings(a, 'Signatures');
const ed = a.locator('[data-signature-editor] [contenteditable=true]').first();
await ed.waitFor({ timeout: 10000 });
await ed.click(); await a.keyboard.press('ControlOrMeta+a'); await a.keyboard.type(`Amara Okafor, Finance Lead ${stamp}`);
await a.click('[data-form-card] button[type=submit]');
await a.waitForSelector('[data-saved]', { timeout: 8000 }).catch(() => fail('signature not saved'));
console.log('1. Signature saved from Settings');
// Unsaved changes are guarded when leaving the page.
await a.click('[data-settings-nav] button:has-text("Profile")');
await a.fill('#s-name', 'Amara Okafor (draft)');
await a.click('[data-settings-nav] button:has-text("Appearance")');
await a.waitForSelector('[role=alertdialog]:has-text("Discard unsaved changes")', { timeout: 5000 }).catch(() => fail('no leave guard for unsaved changes'));
await a.click('[role=alertdialog] button:has-text("Discard")');
await a.waitForSelector('[data-choice=time]');
console.log('2. Leaving a page with unsaved changes asks first');
// Appearance saves to the account instantly.
await a.click('[data-choice=week] button:has-text("Sunday")');
await until(a, async () => (await (await fetch('/api/v1/prefs')).json()).appearance?.weekStart === '0', 8000).catch(() => fail('week start not saved'));
await a.click('[data-choice=week] button:has-text("Monday")');
await until(a, async () => (await (await fetch('/api/v1/prefs')).json()).appearance?.weekStart === '1', 8000).catch(() => fail('week start not restored'));
console.log('3. Appearance choices save instantly to the account');
await openSettings(a, 'Notifications');
await a.click('#s-note-meeting');
await until(a, async () => (await (await fetch('/api/v1/prefs')).json())['notifications.types']?.meeting === false, 8000).catch(() => fail('notification type not saved'));
await a.click('#s-note-meeting');
await until(a, async () => (await (await fetch('/api/v1/prefs')).json())['notifications.types']?.meeting === true, 8000).catch(() => fail('notification type not restored'));
console.log('4. Per-type notification toggles save to the account');
await a.keyboard.press('Escape');
await a.reload(); await a.waitForSelector('.mail-list-head h1');
await a.keyboard.press('c'); await a.waitForSelector('.sheet');
await a.waitForSelector(`.sheet-body:has-text("Finance Lead ${stamp}")`, { timeout: 8000 }).catch(async () => fail('signature not in new message: ' + JSON.stringify(await a.innerText('.sheet-body'))));
await a.keyboard.press('Escape');
console.log('5. Signature persists after reload and appears in a new message');

// Kwame turns on auto-reply.
const k = await login('kwame@fllare.test');
await openSettings(k, 'Auto-reply');
await k.waitForSelector('#s-von');
if (!(await k.isChecked('#s-von'))) await k.click('#s-von');
await k.fill('#s-vsub', 'Away this week');
await k.fill('#s-vbody', `I am away until Monday. (${stamp})`);
await k.click('[data-form-card] button[type=submit]');
await k.waitForSelector('[data-saved]', { timeout: 8000 }).catch(() => fail('auto-reply not saved'));
console.log('6. Kwame turned on auto-reply');
await a.keyboard.press('c'); await a.waitForSelector('.sheet');
await a.fill('.sheet-row input >> nth=0', 'kwame@fllare.test');
await a.fill('.sheet-row input >> nth=1', `Quick question ${stamp}`);
await a.click('.send-btn');
await a.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 30000 }).catch(() => fail('send failed'));
let got = false;
for (let i = 0; i < 30 && !got; i++) {
  await a.click('button[aria-label=Refresh]'); await a.waitForTimeout(1000);
  got = (await a.locator('.mail-item', { hasText: 'Away this week' }).count()) > 0;
}
if (!got) fail('no auto-reply arrived');
console.log('7. Amara received Kwame’s automatic reply');
await k.click('#s-von'); await k.click('[data-form-card] button[type=submit]'); await k.waitForSelector('[data-saved]');
console.log('8. Auto-reply turned off again');

// Forwarding: a server-side rule (to a colleague), then off again.
await openSettings(k, 'Forwarding and rules');
await k.waitForSelector('[data-rules-list]');
await k.waitForFunction(() => !document.querySelector('#s-fwd')?.disabled, null, { timeout: 10000 });
if ((await k.inputValue('#s-fwd')).trim()) { // left over from an interrupted run: turn it off first
  await k.fill('#s-fwd', ''); await k.click('[data-form-card] button[type=submit]');
  await until(k, async () => !((await (await fetch('/api/v1/prefs')).json())['mail.rules'] ?? []).some((r) => r.kind === 'forward'), 15000);
}
await k.fill('#s-fwd', 'amara@fllare.test');
await k.click('[data-form-card] button[type=submit]');
await k.waitForSelector('[data-form-card] :text("Forwarding to")', { timeout: 15000 }).catch(() => fail('forwarding not saved'));
const rules = (await prefs(k))['mail.rules'] ?? [];
if (!rules.some((r) => r.kind === 'forward' && r.actions?.[0]?.to === 'amara@fllare.test')) fail('forward rule not stored');
await k.fill('#s-fwd', '');
await k.click('[data-form-card] button[type=submit]');
await until(k, async () => !((await (await fetch('/api/v1/prefs')).json())['mail.rules'] ?? []).some((r) => r.kind === 'forward'), 15000).catch(() => fail('forwarding not turned off'));
console.log('9. Forwarding saved as a server rule and turned off again');
await browser.close();
console.log('PASS');
