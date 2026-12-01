// v2 screenshots of the workspace frame + mail on the demo account, light and dark, 1440×900 @2x.
// Usage: node qa/v2shots.mjs [outDir] [only-name]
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
const out = process.argv[2] || path.join(here, '../../../../Fllare_Design/v2_phase1');
const only = process.argv[3];
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
for (const theme of ['t-light', 't-dark']) {
  const tag = theme === 't-light' ? 'light' : 'dark';
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); }, theme);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]');
  await page.waitForSelector('#password'); await page.fill('#password', pw); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1');
  await page.waitForSelector('.mail-item', { timeout: 15000 });
  await page.waitForTimeout(900);
  const shot = async (name) => { if (only && !name.startsWith(only)) return; await page.mouse.move(1, 1); await page.waitForTimeout(250); await page.screenshot({ path: path.join(out, `${name}_${tag}.png`) }); console.log('saved', `${name}_${tag}.png`); };

  await shot('01_inbox_empty_reader');
  // Open a thread with several messages if we can find one.
  const multi = page.locator('.mail-item:has(.font-mono:text-matches("\\\\(\\\\d+\\\\)"))').first();
  if (await multi.count()) await multi.locator('button').first().click(); else await page.locator('.mail-item button').first().click();
  await page.waitForSelector('.mail-subject'); await page.waitForTimeout(700);
  await shot('02_inbox_thread');
  // Hover state + row actions
  await page.locator('.mail-item').nth(2).hover(); await page.waitForTimeout(250);
  if (!only || '03'.startsWith(only.slice(0, 2))) { await page.screenshot({ path: path.join(out, `03_row_hover_${tag}.png`) }); }
  // Context panel
  await page.keyboard.press('i'); await page.waitForTimeout(1500);
  await shot('04_context_person');
  await page.click('aside[aria-label=Details] [role=tab]:has-text("thread")'); await page.waitForTimeout(300);
  await shot('05_context_thread');
  await page.keyboard.press('i'); await page.keyboard.press('[');
  // Multi-select + bulk bar
  await page.locator('.mail-item').nth(1).hover(); await page.locator('.mail-item').nth(1).locator('[role=checkbox]').click();
  await page.locator('.mail-item').nth(3).hover(); await page.locator('.mail-item').nth(3).locator('[role=checkbox]').click();
  await page.locator('.mail-item').nth(4).hover(); await page.locator('.mail-item').nth(4).locator('[role=checkbox]').click();
  await shot('06_bulk_select');
  await page.keyboard.press('Escape');
  // Reply composer
  await page.keyboard.press('r'); await page.waitForSelector('.reply-box'); await page.keyboard.type('Thanks, I will review this today.');
  await shot('07_reply_inline');
  await page.click('.reply-box button[aria-label=Close]'); await page.waitForTimeout(200);
  // Full list mode
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await page.click('button[aria-label="Full list"]'); await page.waitForTimeout(600);
  await page.keyboard.press('j'); await page.keyboard.press('j'); await page.locator('.mail-item').nth(4).hover(); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, `08_full_list_${tag}.png`) });
  await page.locator('.mail-item button').first().click(); await page.waitForSelector('.mail-subject'); await page.waitForTimeout(600);
  await shot('08b_full_list_thread');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await page.click('button[aria-label="Split view"]'); await page.waitForTimeout(300);
  // Search dropdown + results
  await page.keyboard.press('/'); await page.keyboard.type('budget'); await page.waitForTimeout(1200);
  await shot('09_search_dropdown');
  await page.keyboard.press('Enter'); await page.waitForTimeout(1500);
  await shot('10_search_results');
  // ⌘K
  await page.keyboard.press('Escape');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k'); await page.waitForTimeout(500);
  await shot('11_command_k');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  // Compose with external warning
  await page.keyboard.press('c'); await page.waitForSelector('.sheet');
  await page.locator('.sheet-row input').first().fill('partner@northwind.example, ');
  await page.locator('.sheet-row input').nth(1).fill('Proposal follow-up');
  await shot('12_compose');
  page.once('dialog', (d) => d.accept());
  await page.click('.sheet-head button[aria-label=Close]'); await page.waitForTimeout(300);
  // Five panes at 1600
  await page.setViewportSize({ width: 1680, height: 1000 }); await page.waitForTimeout(500);
  await page.locator('.mail-item button').first().click(); await page.waitForTimeout(1500);
  await shot('13_five_panes_1680');
  await ctx.close();
}
await browser.close();
