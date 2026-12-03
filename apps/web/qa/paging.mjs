import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const b = await chromium.launch({ channel: 'chrome' });
const ctx = await seeded(b, { viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] }))); // whole inbox, no split tabs
const p = await ctx.newPage();
await p.goto((process.env.FLLARE_URL || 'http://127.0.0.1:4000').replace(/\/$/, '') + '/#/mail');
await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]');
await p.waitForSelector('.mail-item');
// The list is virtualised: count loaded conversations, not rendered rows.
const loaded = () => p.locator('.mail-scroll').getAttribute('data-loaded').then(Number);
await p.waitForTimeout(500);
const first = await loaded();
for (let i = 0; i < 6; i++) { await p.locator('.mail-scroll').evaluate((el) => el.scrollTo(0, el.scrollHeight)); await p.waitForTimeout(700); }
const after = await loaded();
if (first !== 50) fail('first page had ' + first);
if (after <= 50) fail('scrolling did not load more: ' + after);
const end = await p.getByText('That’s everything').count();
console.log(`First page ${first} rows; after scrolling ${after} rows; end marker ${end ? 'shown' : 'not shown'}`);
await b.close(); console.log('PASS');
