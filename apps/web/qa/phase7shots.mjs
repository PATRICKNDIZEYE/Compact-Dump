// Phase 7 screenshots on the demo account: phones 390x844 @3x (light + dark) and a 1024x768 tablet.
// Usage: node qa/phase7shots.mjs [outDir]
import { chromium, devices } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { seeded } from './consent_seed.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const accounts = JSON.parse(readFileSync(path.join(here, '../../../dev/demo_accounts.json'), 'utf8'));
const user = 'elena@fllare.test';
const pw = typeof accounts[user] === 'string' ? accounts[user] : accounts[user].password;
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const out = process.argv[2] || path.join(here, '../../../../Fllare_Design/v2_phase7');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const login = async (page) => {
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password');
  await page.fill('#password', pw); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-item', { timeout: 20000 }); await page.waitForTimeout(1200);
};
for (const theme of ['t-light', 't-dark']) {
  const tag = theme === 't-light' ? 'light' : 'dark';
  const ctx = await seeded(browser, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })); }, theme);
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  await login(page);
  const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: path.join(out, `${name}_${tag}.png`) }); console.log('saved', `${name}_${tag}.png`); };
  await shot('01_mail_list');
  const multi = page.locator('.mail-item:has-text("(")').first();
  await ((await multi.count()) ? multi : page.locator('.mail-item').first()).locator('button').first().tap();
  await page.waitForSelector('.mail-subject'); await page.waitForTimeout(900);
  await shot('02_thread');
  await page.goBack(); await page.waitForSelector('[data-tabbar]');
  await page.locator('button[aria-label=Compose]').tap(); await page.waitForSelector('form[role=dialog]'); await page.waitForTimeout(600);
  await shot('03_compose');
  await page.locator('form[role=dialog] button[aria-label=Close]').first().tap(); await page.waitForTimeout(400);
  await page.goto(BASE + '/#/calendar'); await page.waitForSelector('[data-cal=toolbar]'); await page.waitForTimeout(1200);
  await shot('04_calendar_day');
  await page.goto(BASE + '/#/contacts'); await page.waitForSelector('[data-contact-row]'); await page.waitForTimeout(600);
  await page.locator('[data-contact-row]').first().tap(); await page.waitForSelector('[data-record-phone]'); await page.waitForTimeout(1500);
  await shot('05_contacts_record');
  await page.goto(BASE + '/#/files'); await page.waitForSelector('[data-files-phone], [data-empty]'); await page.waitForTimeout(1500);
  await shot('06_files');
  await ctx.close();
}
const ctx = await seeded(browser, { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, hasTouch: true });
for (const theme of ['t-light', 't-dark']) {
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); }, theme);
}
await ctx.close();
for (const theme of ['t-light', 't-dark']) {
  const tag = theme === 't-light' ? 'light' : 'dark';
  const c = await seeded(browser, { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, hasTouch: true });
  await c.addInitScript((t) => { localStorage.setItem('fllare.theme', t); localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })); }, theme);
  const page = await c.newPage();
  await login(page);
  const multi = page.locator('.mail-item:has-text("(")').first();
  await ((await multi.count()) ? multi : page.locator('.mail-item').first()).locator('button').first().click();
  await page.waitForSelector('.mail-subject'); await page.waitForTimeout(1000);
  await page.mouse.move(1, 1);
  await page.screenshot({ path: path.join(out, `07_tablet_mail_1024_${tag}.png`) }); console.log('saved', `07_tablet_mail_1024_${tag}.png`);
  await c.close();
}
await browser.close();
