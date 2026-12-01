// Visual QA: screenshots of key screens in both themes and two viewports.
// Usage: node qa/shots.mjs [outDir]   (gateway must be running on :4000)
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const out = process.argv[2] || '/tmp/fllare_qa';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
const views = [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 }]];
for (const theme of ['t-dark', 't-light']) {
  for (const [vname, vp] of views) {
    const ctx = await seeded(browser, { viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor || 1, isMobile: !!vp.isMobile });
    await ctx.addInitScript((t) => localStorage.setItem('fllare.theme', t), theme);
    const page = await ctx.newPage();
    await page.goto(BASE + '/#/mail');
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/login_${theme}_${vname}.png` });
    if (process.env.QA_LOGIN !== '0') {
      await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password');
      await page.fill('#password', 'fllare-dev-1');
      await page.click('button[type=submit]');
      await page.waitForTimeout(1500);
      if (process.env.QA_FOLDER) {
        if (vp.isMobile) { await page.click('button[aria-label="Open folders"]'); await page.waitForTimeout(300); }
        await page.click(`.nav-item:has-text("${process.env.QA_FOLDER}")`);
        await page.waitForTimeout(1000);
      }
      await page.screenshot({ path: `${out}/inbox_${theme}_${vname}.png` });
      const first = page.locator('.mail-item').first();
      if (await first.count()) {
        await first.click();
        await page.waitForTimeout(800);
        await page.screenshot({ path: `${out}/read_${theme}_${vname}.png` });
        await page.keyboard.press('r');
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${out}/reply_${theme}_${vname}.png` });
        await page.keyboard.press('Escape');
        page.once('dialog', (d) => d.accept());
      }
    }
    await ctx.close();
  }
}
await browser.close();
console.log('shots written to', out);
