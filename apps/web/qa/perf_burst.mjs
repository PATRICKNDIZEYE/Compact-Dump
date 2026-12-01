// Peak concurrent JMAP/blob requests while the app loads and a thread is opened (Stalwart allows about 4 per account).
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
let now = 0, peak = 0, total = 0;
const watch = (r) => /\/jmap(\/|$)|\/jmap\/(download|upload)/.test(new URL(r.url()).pathname) && r.method() !== 'GET' || /\/jmap\/download\//.test(r.url());
page.on('request', (r) => { if (watch(r)) { now++; total++; peak = Math.max(peak, now); } });
const done = (r) => { if (watch(r)) now--; };
page.on('requestfinished', done); page.on('requestfailed', done);
await page.goto(BASE + '/#/mail');
await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password');
await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
await page.waitForSelector('.mail-item'); await page.waitForTimeout(1500);
await page.reload(); await page.waitForSelector('.mail-item'); await page.waitForTimeout(1500);
await page.locator('.mail-item button').first().click(); await page.waitForSelector('.mail-subject'); await page.waitForTimeout(1500);
for (const a of ['calendar', 'contacts', 'files']) { await page.goto(BASE + '/#/' + a); await page.waitForTimeout(2000); }
console.log(`peak concurrent API requests seen by the browser: ${peak} (of ${total} total)`);
await browser.close();
process.exit(peak > 5 ? 1 : 0); // +1 slack: the browser reports a request finished a moment after the queue frees its slot
