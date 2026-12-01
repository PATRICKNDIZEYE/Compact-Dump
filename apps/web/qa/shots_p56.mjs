// Phase 5/6 screenshots, 1440×900 @2x, light and dark, into Fllare_Design/v2_phase5_6/.
// Admin screens as amara@; Settings screens as the demo account (password read from the git-ignored dev/demo_accounts.json,
// never printed). Nothing is sent and nothing is changed except a pending (not enabled) two-step secret for the QR view.
import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { seeded } from './consent_seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../../../Fllare_Design/v2_phase5_6');
mkdirSync(OUT, { recursive: true });
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const demo = JSON.parse(readFileSync(path.resolve(here, '../../../dev/demo_accounts.json'), 'utf8'));
const elena = (Array.isArray(demo) ? demo : demo.accounts ?? Object.values(demo)).find((a) => (a.email ?? '').startsWith('elena@')) ?? demo['elena@fllare.test'];
const elenaPw = typeof elena === 'string' ? elena : elena.password;
const browser = await chromium.launch({ channel: 'chrome' });

async function session(user, pw, theme) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((t) => localStorage.setItem('fllare.theme', t), theme);
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', pw); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1', { timeout: 30000 });
  return page;
}
async function ensureTheme(page, theme) {
  const dark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  if (dark !== (theme === 't-dark')) { await page.click('.nav-account'); await page.click('[role=menuitem]:has-text("theme")'); await page.waitForTimeout(300); }
}
const shot = async (page, name, theme) => { await page.waitForTimeout(700); await page.screenshot({ path: path.join(OUT, `${name}_${theme === 't-dark' ? 'dark' : 'light'}.png`) }); };

for (const theme of ['t-light', 't-dark']) {
  const a = await session('amara@fllare.test', 'fllare-dev-1', theme);
  await ensureTheme(a, theme);
  const admin = async (hash, wait, name) => { await a.evaluate((h) => { location.hash = h }, hash); await a.waitForSelector(wait, { timeout: 30000 }); await shot(a, name, theme); };
  await admin('/admin/overview', '[data-attention], :text("Nothing needs your attention")', 'admin_overview');
  await admin('/admin/people', '.people-table tbody tr[data-email]', 'admin_people');
  await admin('/admin/people/d', '[data-admin-page=user] h1', 'admin_user_detail');
  await admin('/admin/groups', '[data-group]', 'admin_groups');
  await admin('/admin/domains', '.dns-table tbody tr', 'admin_domains');
  await admin('/admin/security', '[data-policy]', 'admin_security');
  await admin('/admin/audit', '.audit tbody tr[data-action]', 'admin_audit_log');
  await admin('/admin/reports', '[data-storage] li', 'admin_reports');
  await a.context().close();

  const e = await session('elena@fllare.test', elenaPw, theme);
  await ensureTheme(e, theme);
  await e.click('.nav-account'); await e.click('[role=menuitem]:has-text("Settings")'); await e.waitForSelector('[data-settings]');
  const set = async (section, wait, name, extra) => { await e.click(`[data-settings-nav] button:has-text("${section}")`); if (wait) await e.waitForSelector(wait, { timeout: 20000 }); if (extra) await extra(); await shot(e, name, theme); };
  await set('Profile', '#s-name', 'settings_account');
  await set('Password and two-step', '[data-two-step-card]', 'settings_security_2fa', async () => {
    if (await e.locator('[data-enable-2fa]').count()) { await e.click('[data-enable-2fa]'); await e.waitForSelector('[data-setup] [data-qr]'); }
  });
  await set('Sessions and activity', '[data-other-sessions]', 'settings_sessions');
  await set('Forwarding and rules', '[data-rules-list]', 'settings_mail');
  await set('Appearance', '[data-choice=time]', 'settings_appearance');
  await e.context().close();
}
await browser.close();
console.log('saved to', OUT);
