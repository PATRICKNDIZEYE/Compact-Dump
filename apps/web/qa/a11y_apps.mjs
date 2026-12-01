// Accessibility audit (axe, WCAG 2.2 AA) of Contacts and Files screens in both themes, as kwame. Fails on serious/critical issues.
import { chromium } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
let bad = 0;
async function audit(page, label) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).exclude('[aria-hidden="true"]').analyze();
  const v = r.violations.filter((x) => ['serious', 'critical'].includes(x.impact));
  console.log(`${label}: ${v.length} serious/critical, ${r.violations.length - v.length} minor`);
  for (const x of v) { bad++; console.log(`   - [${x.impact}] ${x.id}: ${x.help} (${x.nodes.length}) e.g. ${x.nodes[0]?.target?.join(' ')} ${(x.nodes[0]?.any?.[0]?.message || '').slice(0, 160)}`); }
}
for (const theme of ['t-light', 't-dark']) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((t) => localStorage.setItem('fllare.theme', t), theme);
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/contacts');
  await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
  await page.waitForSelector('[data-contact-row]', { timeout: 20000 }); await page.waitForTimeout(1500);
  await audit(page, `${theme} contacts list`);
  await page.getByRole('button', { name: /^New contact/ }).first().click(); await page.waitForSelector('[data-contact-drawer]'); await page.waitForTimeout(300);
  await audit(page, `${theme} new contact drawer`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.getByRole('button', { name: /^Open Amara/ }).first().click(); await page.waitForSelector('[data-record]'); await page.waitForTimeout(2500);
  await audit(page, `${theme} contact record`);
  await page.click('nav[aria-label=Apps] button[aria-label="Files"]'); await page.waitForSelector('[data-file-row], [data-empty]', { timeout: 40000 }); await page.waitForTimeout(800);
  await audit(page, `${theme} files list`);
  await page.getByRole('button', { name: 'Grid view' }).click(); await page.waitForTimeout(800);
  await audit(page, `${theme} files grid`);
  await page.getByRole('button', { name: 'List view' }).click();
  await ctx.close();
}
await browser.close();
if (bad) { console.log(`${bad} serious/critical issues`); process.exit(1); }
console.log('PASS');
