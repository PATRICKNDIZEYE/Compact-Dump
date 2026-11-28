import { chromium } from '@playwright/test';
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const b = await chromium.launch({ channel: 'chrome' });
const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await p.goto('http://127.0.0.1:4000/');
await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]');
await p.waitForSelector('.row');
const first = await p.locator('.row').count();
for (let i = 0; i < 6; i++) { await p.locator('.rows').evaluate((el) => el.scrollTo(0, el.scrollHeight)); await p.waitForTimeout(700); }
const after = await p.locator('.row').count();
if (first !== 50) fail('first page had ' + first);
if (after <= 50) fail('scrolling did not load more: ' + after);
const end = await p.locator('.more.end').count();
console.log(`First page ${first} rows; after scrolling ${after} rows; end marker ${end ? 'shown' : 'not shown'}`);
await b.close(); console.log('PASS');
