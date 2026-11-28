// Accessibility audit with axe-core across key screens and both themes. Fails on serious/critical issues.
import { chromium } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
let bad = 0;
async function audit(page, label) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  const v = r.violations.filter((x) => ['serious', 'critical'].includes(x.impact));
  console.log(`${label}: ${v.length} serious/critical, ${r.violations.length - v.length} minor`);
  for (const x of v) { bad++; console.log(`   - [${x.impact}] ${x.id}: ${x.help} (${x.nodes.length}) e.g. ${x.nodes[0]?.target?.join(' ')}`); }
}
for (const theme of ['t-light', 't-dark']) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript((t) => localStorage.setItem('fllare.theme', t), theme);
  const page = await ctx.newPage();
  await page.goto(BASE + '/'); await page.waitForTimeout(400);
  await audit(page, `${theme} login`);
  await page.fill('#email', 'kwame@fllare.test'); await page.fill('#password', 'fllare-dev-1');
  await page.click('button[type=submit]'); await page.waitForSelector('.list-head h1'); await page.waitForTimeout(800);
  await audit(page, `${theme} inbox`);
  await page.locator('.row').first().click(); await page.waitForTimeout(800);
  await audit(page, `${theme} reader`);
  await page.keyboard.press('c'); await page.waitForSelector('.sheet');
  await audit(page, `${theme} compose`);
  await page.keyboard.press('Escape');
  await page.click('.account-btn'); await page.click('text=Settings'); await page.waitForSelector('.settings');
  await audit(page, `${theme} settings`);
  await ctx.close();
}
await browser.close();
console.log(bad ? `FAIL: ${bad} serious/critical issue types` : 'PASS');
process.exit(bad ? 1 : 0);
