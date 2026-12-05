// Calendar v2 screenshots on the demo account, light and dark, 1440×900 @2x.
// Usage: node qa/calshots.mjs [outDir] [only-prefix]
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
const out = process.argv[2] || path.join(here, '../../../../Fllare_Design/v2_phase2');
const only = process.argv[3];
const themes = (process.env.THEMES || 't-light,t-dark').split(',');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
for (const theme of themes) {
  const tag = theme === 't-light' ? 'light' : 'dark';
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); localStorage.setItem('fllare.cal.view', '"week"'); localStorage.setItem('fllare.cal.sidebar', 'true'); localStorage.setItem('fllare.cal.panel', 'true'); }, theme);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]');
  await page.waitForSelector('#password'); await page.fill('#password', pw); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1');
  await page.goto(BASE + '/#/calendar');
  await page.waitForSelector('[data-cal=grid] [data-cal=event]', { timeout: 15000 });
  await page.waitForTimeout(800);
  const want = (name) => !only || name.startsWith(only);
  const shot = async (name) => { if (!want(name)) return; await page.waitForTimeout(300); await page.screenshot({ path: path.join(out, `${name}_${tag}.png`) }); console.log('saved', `${name}_${tag}.png`); };
  const key = async (k) => { await page.keyboard.press('Escape'); await page.click('[data-cal=title]'); await page.keyboard.press(k); await page.waitForTimeout(700); };

  await page.mouse.move(1, 1);
  await shot('01_week');
  // A busier week (last week) for density.
  await key('k'); await page.waitForSelector('[data-cal=event]'); await page.mouse.move(1, 1);
  await shot('02_week_busy');
  // Popover on an event with guests.
  if (want('03')) {
    const ev = page.locator('[data-cal=grid] [data-cal=event]').nth(6);
    await ev.click(); await page.waitForSelector('[data-cal=popover]'); await page.mouse.move(1, 1);
    await shot('03_popover');
    await page.keyboard.press('Escape');
  }
  await key('t');
  await key('m'); await page.waitForSelector('[data-cal=month-chip]'); await page.mouse.move(1, 1);
  await shot('04_month');
  await key('d'); await page.waitForSelector('[data-cal=grid]'); await page.mouse.move(1, 1);
  await shot('05_day');
  await key('a'); await page.waitForSelector('[data-cal=agenda]'); await page.mouse.move(1, 1);
  await shot('06_agenda');
  await key('w'); await page.waitForSelector('[data-cal=grid]');
  if (want('07')) {
    await key('c'); await page.waitForSelector('[data-cal=editor]');
    await page.fill('#ev-title', 'Q1 planning review');
    for (const q of ['sofia', 'priya', 'amara']) {
      await page.fill('[data-cal=editor] [data-cal=guest-input]', q); await page.waitForSelector('[data-cal=guest-option]'); await page.keyboard.press('Enter');
    }
    await page.fill('#ev-video', 'https://meet.runcompact.com/q1-planning');
    await page.fill('#ev-loc', 'Boardroom, 4th floor');
    await page.waitForTimeout(900);
    await shot('07_editor_guests');
    await page.keyboard.press('Escape');
  }
  if (want('08')) {
    await page.locator('[data-cal=calendar-row]').first().hover();
    await page.locator('[data-cal=calendar-row] button[aria-label^="Options"]').first().click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(out, `08_sidebar_calendar_menu_${tag}.png`), clip: { x: 0, y: 0, width: 640, height: 640 } });
    console.log('saved', `08_sidebar_calendar_menu_${tag}.png`);
    await page.keyboard.press('Escape');
  }
  await ctx.close();
}
await browser.close();
