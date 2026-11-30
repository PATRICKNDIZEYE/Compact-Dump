// Settings e2e: profile + signature persist and apply; out-of-office auto-reply really arrives.
import { chromium } from '@playwright/test';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
async function login(user) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] }))); // whole inbox, no split tabs
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1');
  await page.click('button[type=submit]'); await page.waitForSelector('.mail-list-head h1');
  return page;
}
async function openSettings(page, section) {
  await page.click('.nav-account'); await page.click('text=Settings');
  await page.waitForSelector('[data-settings]');
  await page.click(`[data-settings-nav] button:has-text("${section}")`);
}
const stamp = Date.now();
const a = await login('amara@fllare.test');
await openSettings(a, 'Profile');
await a.fill('#s-name', 'Amara Okafor'); // ensure set
await a.click('[data-settings-pane] button[type=submit]').catch(() => {});
await a.click('[data-settings-nav] button:has-text("Signature")');
const sig = `Amara Okafor\nFinance Lead ${stamp}`;
await a.fill('#s-sig', sig);
await a.click('[data-settings-pane] button[type=submit]');
await a.waitForSelector('[data-saved]', { timeout: 5000 }).catch(() => fail('signature not saved'));
console.log('1. Signature saved');
await a.keyboard.press('Escape');
await a.reload(); await a.waitForSelector('.mail-list-head h1');
await a.keyboard.press('c'); await a.waitForSelector('.sheet');
await a.waitForSelector(`.sheet-body:has-text("Finance Lead ${stamp}")`, { timeout: 8000 }).catch(async () => fail('signature not in new message: ' + JSON.stringify(await a.innerText('.sheet-body'))));
console.log('2. Signature persists after reload and appears in a new message');
await a.keyboard.press('Escape');
// Kwame turns on out-of-office
const k = await login('kwame@fllare.test');
await openSettings(k, 'Out of office');
await k.waitForSelector('[data-toggle]');
const on = await k.isChecked('[data-toggle]');
if (!on) await k.click('[data-toggle]');
await k.fill('#s-vsub', 'Away this week');
await k.fill('#s-vbody', `I am away until Monday. (${stamp})`);
await k.click('[data-settings-pane] button[type=submit]');
await k.waitForSelector('[data-saved]', { timeout: 5000 }).catch(() => fail('vacation not saved'));
console.log('3. Kwame turned on out-of-office');
// Amara emails Kwame and should get the auto-reply
await a.keyboard.press('c'); await a.waitForSelector('.sheet');
await a.fill('.sheet-row input >> nth=0', 'kwame@fllare.test');
await a.fill('.sheet-row input >> nth=1', `Quick question ${stamp}`);
await a.click('.send-btn');
await a.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 25000 }).catch(() => fail('send failed'));
let got = false;
for (let i = 0; i < 30 && !got; i++) {
  await a.click('button[aria-label=Refresh]'); await a.waitForTimeout(1000);
  got = (await a.locator('.mail-item', { hasText: 'Away this week' }).count()) > 0;
}
if (!got) fail('no out-of-office auto-reply arrived');
console.log('4. Amara received Kwame’s automatic reply');
// turn it back off so other tests aren't affected
await k.click('[data-toggle]'); await k.click('[data-settings-pane] button[type=submit]'); await k.waitForSelector('[data-saved]');
console.log('5. Out-of-office turned off again');
await browser.close();
console.log('PASS');
