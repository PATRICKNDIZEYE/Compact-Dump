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
  await page.goto(BASE + '/#/mail'); await page.waitForTimeout(400);
  await audit(page, `${theme} login`);
  await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1');
  await page.click('button[type=submit]'); await page.waitForSelector('.mail-list-head h1'); await page.waitForTimeout(800);
  await audit(page, `${theme} inbox`);
  await page.locator('.mail-item').first().click(); await page.waitForTimeout(800);
  await audit(page, `${theme} reader`);
  await page.keyboard.press('c'); await page.waitForSelector('.sheet');
  await audit(page, `${theme} compose`);
  await page.keyboard.press('Escape');
  await page.click('.nav-account'); await page.click('text=Settings'); await page.waitForSelector('.settings');
  await audit(page, `${theme} settings`);
  await page.keyboard.press('Escape');
  await page.click('nav[aria-label=Apps] button[aria-label="Calendar"]'); await page.waitForSelector('.cal-day-head'); await page.waitForTimeout(600);
  await audit(page, `${theme} calendar`);
  await page.click('.cal-head .send-btn'); await page.waitForSelector('.event-dialog');
  await audit(page, `${theme} event dialog`);
  await ctx.close();
  // Admin console as the workspace admin
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await actx.addInitScript((t) => localStorage.setItem('fllare.theme', t), theme);
  const ap = await actx.newPage();
  await ap.goto(BASE + '/#/mail'); await ap.fill('#email', 'amara@fllare.test'); await ap.click('button[type=submit]'); await ap.waitForSelector('#password'); await ap.fill('#password', 'fllare-dev-1');
  await ap.click('button[type=submit]'); await ap.waitForSelector('.mail-list-head h1');
  await ap.click('nav[aria-label=Apps] button[aria-label="Workspace admin"]'); await ap.waitForSelector('.people tbody tr');
  await audit(ap, `${theme} admin people`);
  await ap.click('button[role=tab]:has-text("Domain setup")'); await ap.waitForSelector('.dns-list li');
  await audit(ap, `${theme} admin domain`);
  await ap.click('button[role=tab]:has-text("People")'); await ap.click('button:has-text("Add person")'); await ap.waitForSelector('.dialog');
  await audit(ap, `${theme} add person`);
  await actx.close();
}
await browser.close();
console.log(bad ? `FAIL: ${bad} serious/critical issue types` : 'PASS');
process.exit(bad ? 1 : 0);
