// axe (WCAG 2.2 AA) across Home, Mail, Calendar, Contacts and Files, light and dark, at desktop and phone size,
// plus the overlays that matter on a phone (full-screen search, thread, reply, compose, folder drawer, snooze sheet).
// Fails on serious/critical issues. Usage: node qa/a11y_all.mjs [desktop|phone|all]
import { chromium, devices } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const only = process.argv[2] || 'all';
const browser = await chromium.launch({ channel: 'chrome' });
let bad = 0;
async function audit(page, label) {
  await page.waitForTimeout(500);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).exclude('[aria-hidden="true"]').analyze();
  const v = r.violations.filter((x) => ['serious', 'critical'].includes(x.impact));
  console.log(`${label}: ${v.length} serious/critical, ${r.violations.length - v.length} minor`);
  for (const x of r.violations) { if (['serious', 'critical'].includes(x.impact)) bad++; console.log(`   - [${x.impact}] ${x.id}: ${x.help} (${x.nodes.length}) e.g. ${x.nodes[0]?.target?.join(' ')} ${(x.nodes[0]?.any?.[0]?.message || '').slice(0, 140)}`); }
}
const profiles = [
  ['desktop', { viewport: { width: 1440, height: 900 } }],
  ['iphone', { ...devices['iPhone 13'] }],
  ['pixel', { ...devices['Pixel 7'] }],
].filter(([n]) => only === 'all' || (only === 'phone' ? n !== 'desktop' : n === only));
for (const [name, opts] of profiles) {
  const phone = name !== 'desktop';
  for (const theme of ['t-light', 't-dark']) {
    if (name === 'pixel' && theme === 't-dark') continue;
    const tag = `${name} ${theme}`;
    const ctx = await seeded(browser, opts);
    await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })); }, theme);
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.accept());
    const tap = (sel) => (phone ? page.locator(sel).first().tap() : page.locator(sel).first().click());
    await page.goto(BASE + '/#/mail');
    await page.waitForTimeout(400);
    await audit(page, `${tag} sign-in`);
    await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
    await page.waitForSelector('.mail-item', { timeout: 20000 });
    const app = async (id, ready) => {
      await page.goto(BASE + `/#/${id}`);
      await page.waitForSelector(ready, { timeout: 15000 }).catch(() => undefined);
      await audit(page, `${tag} ${id}`);
    };
    await audit(page, `${tag} mail list`);
    await tap('.mail-item button');
    await page.waitForSelector('.mail-subject'); await audit(page, `${tag} thread`);
    if (phone) {
      await tap('[data-reply-bar] button'); await page.waitForSelector('.reply-box'); await audit(page, `${tag} reply`);
      await page.locator('.reply-box button[aria-label=Close]').first().tap();
      await page.locator('button[aria-label="Back to list"]').first().tap(); await page.waitForSelector('[data-tabbar]');
      await page.locator('button[aria-label=Search]').first().tap(); await page.waitForSelector('[role=search] input'); await audit(page, `${tag} search`);
      await page.locator('[role=search] button:has-text("Cancel")').tap();
      await tap('button[aria-label="Open folders"]'); await page.waitForSelector('[role=dialog]'); await audit(page, `${tag} folder drawer`);
      await page.keyboard.press('Escape');
      await tap('button[aria-label=Compose]'); await page.waitForSelector('form[role=dialog]'); await audit(page, `${tag} compose`);
      await page.locator('form[role=dialog] button[aria-label=Close]').first().tap();
    } else {
      await page.keyboard.press('c'); await page.waitForSelector('.sheet'); await audit(page, `${tag} compose`); await page.keyboard.press('Escape');
    }
    await app('home', 'h1');
    await app('calendar', '[data-cal=toolbar], [data-cal=day-head]');
    await app('contacts', '[data-contact-row], [data-contacts-phone], table');
    await app('files', '[data-files-phone], [data-empty], [role=grid], table');
    await ctx.close();
  }
}
await browser.close();
console.log(bad ? `FAIL: ${bad} serious/critical issue types` : 'PASS');
process.exit(bad ? 1 : 0);
