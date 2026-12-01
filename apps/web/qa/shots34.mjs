// Phase 3 and 4 screenshots (Contacts, Files) on the demo account, light and dark, 1440x900 @2x.
// Usage: node qa/shots34.mjs [contacts|files] [outDir]
import { chromium } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { seeded } from './consent_seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const accounts = JSON.parse(readFileSync(path.join(here, '../../../dev/demo_accounts.json'), 'utf8'));
const user = 'elena@fllare.test';
const pw = typeof accounts[user] === 'string' ? accounts[user] : accounts[user].password;
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const which = process.argv[2] || 'contacts';
const out = process.argv[3] || path.join(here, '../../../../Fllare_Design/v2_phase3_4');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
for (const theme of ['t-light', 't-dark']) {
  const tag = theme === 't-light' ? 'light' : 'dark';
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); }, theme);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console.error', m.text().slice(0, 200)); });
  await page.goto(BASE + '/#/' + which);
  await page.fill('#email', user); await page.click('button[type=submit]');
  await page.waitForSelector('#password'); await page.fill('#password', pw); await page.click('button[type=submit]');
  const shot = async (name) => { await page.mouse.move(1, 1); await page.waitForTimeout(300); await page.screenshot({ path: path.join(out, `${name}_${tag}.png`) }); console.log('saved', `${name}_${tag}.png`); };

  if (which === 'contacts') {
    await page.waitForSelector('[data-contact-row]', { timeout: 20000 });
    await page.waitForTimeout(2500); // mail stats
    await shot('c01_list');
    await page.locator('[data-contact-row]').nth(2).hover(); await page.waitForTimeout(200);
    await shot('c02_list_hover');
    await page.locator('[data-contact-row] [role=checkbox]').nth(1).click(); await page.locator('[data-contact-row] [role=checkbox]').nth(3).click();
    await shot('c03_bulk');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Group by company' }).click(); await page.waitForTimeout(300);
    await shot('c04_grouped');
    await page.getByRole('button', { name: 'Group by company' }).click();
    await page.getByRole('button', { name: /^Filter/ }).click(); await page.getByRole('button', { name: 'Add filter' }).click(); await page.waitForTimeout(200);
    await shot('c05_filter');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    // record
    await page.locator('[data-contact-row] button[aria-label^="Open "]').first().click();
    await page.waitForSelector('[data-record]'); await page.waitForTimeout(2500);
    await shot('c06_record');
    await page.getByRole('button', { name: 'Back' }).first().click().catch(() => {});
  } else {
    await page.waitForSelector('[data-file-row]', { timeout: 20000 });
    await page.waitForTimeout(1200);
    await shot('f01_list');
    await page.getByRole('button', { name: 'Grid view' }).click();
    await page.locator('[data-file-row]').first().waitFor(); await page.waitForTimeout(600);
    await shot('f02_grid_top');
    await page.locator('[data-file-row]', { hasText: 'Brand' }).first().dblclick(); await page.waitForTimeout(2500);
    await shot('f03_grid_folder_thumbs');
    await page.getByRole('button', { name: 'List view' }).click();
    await page.locator('[data-file-row][data-kind=file]').first().click();
    await page.getByRole('button', { name: 'Details' }).click(); await page.waitForTimeout(1200);
    await shot('f04_list_details');
    await page.keyboard.press('Space'); await page.locator('[data-viewer]').waitFor({ timeout: 10000 }).catch(() => {}); await page.waitForTimeout(1500);
    await shot('f05_preview');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Type', exact: true }).click(); await page.waitForTimeout(300);
    await shot('f06_type_filter');
  }
  await ctx.close();
}
await browser.close();
