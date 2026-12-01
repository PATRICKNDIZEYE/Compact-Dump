// Cold-load measurements: JS bytes loaded and timings for the sign-in screen and for the first inbox paint.
// Usage: node qa/perf.mjs   (FLLARE_URL to point elsewhere). Throttled 4x CPU, like a mid-range phone.
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
let state;
async function login() {
  const ctx = await seeded(browser, { viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password');
  await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-item', { timeout: 20000 });
  state = await ctx.storageState(); await ctx.close();
}
async function run(authed) {
  if (authed && !state) await login();
  const ctx = await seeded(browser, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block', ...(authed ? { storageState: state } : {}) });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  let js = 0, jsGz = 0, n = 0;
  page.on('response', async (r) => { const u = r.url(); if (/\.js(\?|$)/.test(u)) { n++; const b = await r.body().catch(() => null); if (b) js += b.length; const l = Number((await r.allHeaders())['content-length'] || 0); jsGz += l || 0; } });
  const t0 = Date.now();
  await page.goto(BASE + '/#/mail', { waitUntil: 'commit' });
  if (authed) await page.waitForSelector('.mail-item');
  else await page.waitForSelector('#email');
  const ready = Date.now() - t0;
  await page.waitForTimeout(600);
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
    return { dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, fcp };
  });
  await ctx.close();
  return { ready, js, n, ...m };
}
for (const authed of [false, true]) {
  const runs = []; for (let i = 0; i < 3; i++) runs.push(await run(authed));
  const k = (f) => Math.round(median(runs.map((r) => r[f])));
  console.log(`${authed ? 'inbox (signed in)' : 'sign-in screen'}: FCP ${k('fcp')} ms, interactive content ${k('ready')} ms, JS ${Math.round(k('js') / 1024)} kB raw in ${k('n')} files (median of 3, 4x CPU throttle)`);
}
await browser.close();
