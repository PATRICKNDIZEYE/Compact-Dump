// Accessibility audit (axe, WCAG 2.2 AA) for the rich composer, help, notifications, signature editor and the attachment viewer.
import { chromium } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { makePdf } from './files_fixture.mjs';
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
const login = async (ctx, user) => {
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1');
  await page.click('button[type=submit]'); await page.waitForSelector('.mail-list-head h1'); await page.waitForTimeout(600);
  return page;
};
// A message with a PDF for the viewer.
const sctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
const sender = await login(sctx, 'amara@fllare.test');
const subject = `a11y viewer ${Date.now()}`;
await sender.keyboard.press('c'); await sender.waitForSelector('.sheet-body');
await sender.locator('.sheet-row input').first().pressSequentially('kwame@fllare.test, ');
await sender.fill('.sheet-row input >> nth=1', subject);
await sender.setInputFiles('.sheet-foot input[type=file]', { name: 'brief.pdf', mimeType: 'application/pdf', buffer: makePdf() });
await sender.waitForSelector('.sheet-files li.done', { timeout: 15000 });
await sender.click('.sheet .send-btn');
await sender.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 25000 });
await sctx.close();
for (const theme of ['t-light', 't-dark']) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })); }, theme);
  const page = await login(ctx, 'kwame@fllare.test');
  await page.keyboard.press('c'); await page.waitForSelector('.sheet-body'); await page.waitForTimeout(500);
  await page.locator('.sheet-body p').first().click(); await page.keyboard.type('Hello'); 
  await audit(page, `${theme} rich compose`);
  await page.click('.sheet button[aria-label="Templates"]'); await page.waitForSelector('[cmdk-input]');
  await audit(page, `${theme} template picker`);
  await page.keyboard.press('Escape');
  await page.click('.sheet button[aria-label="More options"]'); await page.click('[role=menuitem]:has-text("Edit signature")');
  await page.waitForSelector('[data-slot=dialog-content] [aria-label=Signature]'); await page.waitForTimeout(400);
  await audit(page, `${theme} signature editor`);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  page.once('dialog', (d) => d.accept()); await page.click('.sheet-head button[aria-label=Close]'); await page.waitForSelector('.sheet', { state: 'detached' });
  await page.click('button[data-bell]'); await page.waitForSelector('[aria-label=Notifications]'); await page.waitForTimeout(400);
  await audit(page, `${theme} notification centre`);
  await page.keyboard.press('Escape');
  await page.click('button[aria-label=Help]'); await page.waitForSelector('[role=dialog] :text("Getting started")'); await page.waitForTimeout(400);
  await audit(page, `${theme} help`);
  await page.click('[role=dialog] button:has-text("What’s new")'); await page.waitForSelector('[role=dialog] :text("Write better")');
  await audit(page, `${theme} whats new`);
  await page.keyboard.press('Escape');
  const row = page.locator('.mail-item', { hasText: subject }).first();
  for (let i = 0; i < 10 && !(await row.count()); i++) { await page.click('button[aria-label=Refresh]'); await page.waitForTimeout(900); }
  await row.click(); await page.waitForSelector('.mail-files li');
  await page.click('button[aria-label="Preview brief.pdf"]'); await page.waitForSelector('[data-viewer] canvas'); await page.waitForTimeout(1200);
  await audit(page, `${theme} pdf viewer`);
  await ctx.close();
}
await browser.close();
console.log(bad ? `FAIL: ${bad} serious/critical issue types` : 'PASS');
process.exit(bad ? 1 : 0);
