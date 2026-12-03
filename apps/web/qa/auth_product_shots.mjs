// Product imagery for the sign-in and signup brand panel: real screenshots of Compact Mail and Calendar on the
// demo workspace, light and dark, encoded as AVIF + WebP + PNG at several widths into public/auth/.
// Needs cwebp and avifenc (Homebrew: webp, libavif) and macOS sips.
// Usage: node qa/auth_product_shots.mjs   (FLLARE_URL defaults to the gateway on :4000)
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
// The demo accounts file is git-ignored; a worktree reads it from the main checkout.
const candidates = [process.env.FLLARE_DEMO_ACCOUNTS, path.join(here, '../../../dev/demo_accounts.json'), path.join(here, '../../../../fllare/dev/demo_accounts.json')].filter(Boolean);
const file = candidates.find((p) => existsSync(p));
if (!file) throw new Error('demo_accounts.json not found (set FLLARE_DEMO_ACCOUNTS)');
const accounts = JSON.parse(readFileSync(file, 'utf8'));
const user = 'elena@fllare.test';
const pw = typeof accounts[user] === 'string' ? accounts[user] : accounts[user].password;
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const out = path.join(here, '../public/auth');
const raw = path.join(tmpdir(), 'fllare-auth-shots');
mkdirSync(out, { recursive: true }); mkdirSync(raw, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
for (const theme of ['t-light', 't-dark']) {
  const tag = theme === 't-light' ? 'light' : 'dark';
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); localStorage.setItem('fllare.consent', JSON.stringify({ v: 1, necessary: true, preferences: true, analytics: false, at: new Date().toISOString(), policy: 'x' })); }, theme);
  // Demo data only: the seeded mail calls the demo company by its old working name and lives on fllare.test; show
  // the neutral demo company (Meridian, on a reserved .example domain) instead. The product UI is untouched.
  await ctx.addInitScript(() => {
    const rules = [[/Fllare dev/g, 'Meridian'], [/\bFllare\b/g, 'Meridian'], [/fllare\.test/g, 'meridian.example']];
    const fix = (s) => rules.reduce((a, [re, to]) => a.replace(re, to), s);
    const walk = () => { const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n = tw.nextNode(); n; n = tw.nextNode()) { const v = fix(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } };
    new MutationObserver(walk).observe(document, { childList: true, subtree: true, characterData: true });
    document.addEventListener('DOMContentLoaded', walk);
  });
  // The account's appearance pref would override the device theme: serve it with the theme being captured.
  await ctx.route('**/api/v1/prefs', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch(); const j = await res.json().catch(() => ({}));
    if (j.appearance) j.appearance.theme = theme;
    await route.fulfill({ response: res, json: j });
  });
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]');
  await page.waitForSelector('#password'); await page.fill('#password', pw); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-item', { timeout: 20000 });
  await page.waitForTimeout(900);
  const multi = page.locator('.mail-item:has(.font-mono:text-matches("\\\\(\\\\d+\\\\)"))').first();
  if (await multi.count()) await multi.locator('button').first().click(); else await page.locator('.mail-item button').first().click();
  await page.waitForSelector('.mail-subject'); await page.mouse.move(1, 1); await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(raw, `mail-${tag}.png`) });
  await page.goto(BASE + '/#/calendar');
  await page.waitForSelector('[data-cal=grid] [data-cal=event]', { timeout: 15000 });
  // Start the working day at the top of the grid, whatever time it is now.
  await page.evaluate(() => {
    const ev = document.querySelector('[data-cal=grid] [data-cal=event]');
    let el = ev?.parentElement; while (el && !(el.scrollHeight > el.clientHeight + 4 && getComputedStyle(el).overflowY !== 'visible')) el = el.parentElement;
    if (el && ev) el.scrollTop += ev.getBoundingClientRect().top - el.getBoundingClientRect().top - 80;
  });
  await page.mouse.move(1, 1); await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(raw, `calendar-${tag}.png`) });
  console.log('captured', tag);
  await ctx.close();
}
await browser.close();

// 2880×1800 sources → 960 / 1440 / 1920 wide.
for (const name of ['mail-light', 'mail-dark', 'calendar-light', 'calendar-dark']) {
  const src = path.join(raw, `${name}.png`);
  for (const w of [960, 1440, 1920]) {
    const png = path.join(out, `${name}-${w}.png`);
    execFileSync('sips', ['-Z', String(w), src, '--out', png], { stdio: 'ignore' });
    execFileSync('cwebp', ['-quiet', '-q', '82', png, '-o', path.join(out, `${name}-${w}.webp`)]);
    execFileSync('avifenc', ['-q', '60', '-s', '6', png, path.join(out, `${name}-${w}.avif`)], { stdio: 'ignore' });
    // Keep only the smallest PNG as the fallback for very old browsers.
    if (w !== 960) rmSync(png);
  }
  console.log('encoded', name);
}
