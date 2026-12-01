// Phone calendar flows on touch emulation: views, swipe, month picker, create/read/delete an event, tap-target audit.
// Usage: FLLARE_URL=http://127.0.0.1:5191 node qa/shots_cal_phone.mjs [outDir]
import { chromium, devices } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const browser = await chromium.launch({ channel: 'chrome' });
const small = [];
async function run(devName, theme) {
  const ctx = await seeded(browser, { ...devices[devName] });
  await ctx.addInitScript((t) => localStorage.setItem('fllare.theme', t), theme);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password');
  await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1');
  await page.goto(BASE + '/#/calendar');
  await page.waitForSelector('[data-cal=toolbar]'); await page.waitForTimeout(1200);
  const tag = `${devName}/${theme}`;
  const shot = async (n) => { if (out && devName === 'iPhone 13') await page.screenshot({ path: `${out}/cal_${n}_${theme}.png` }); };
  const audit = async (label) => {
    const bad = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input:not([type=hidden]), [role=radio], [role=combobox], [role=checkbox], [role=switch], textarea')]
      .filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed')
      .map((e) => { const r = (e.closest('label') || e).getBoundingClientRect(); return { n: (e.getAttribute('aria-label') || e.textContent || e.getAttribute('placeholder') || e.tagName).trim().slice(0, 30), w: Math.round(r.width), h: Math.round(r.height), sr: e.className?.toString?.().includes('sr-only') } })
      .filter((x) => !x.sr && x.w > 0 && (x.h < 44 || x.w < 44) && !(x.h >= 44 && x.w >= 30)));
    for (const b of bad) small.push(`${tag} ${label}: "${b.n}" ${b.w}x${b.h}`);
  };
  if (await page.locator('[data-cal=day-head]').count() !== 1) fail(`${tag} default view should be one day`);
  if (await page.locator('[data-cal=sidebar]').count()) fail('no sidebar on phone');
  await shot('day');
  await audit('day');
  // 3-day, swipe
  await page.click('[data-cal=views] [data-view="3day"]'); await page.waitForTimeout(400);
  if (await page.locator('[data-cal=day-head]').count() !== 3) fail('3-day shows 3 columns');
  const t0 = await page.textContent('[data-cal=title]');
  const cdp = await ctx.newCDPSession(page);
  const swipe = async (x0, x1, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 8, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const vw = page.viewportSize().width;
  await swipe(vw - 40, 40, 400); await page.waitForTimeout(500);
  const t1 = await page.textContent('[data-cal=title]');
  if (t1 === t0) fail(`${tag} swipe left should move forward (${t0})`);
  await swipe(40, vw - 40, 400); await page.waitForTimeout(500);
  if ((await page.textContent('[data-cal=title]')) !== t0) fail(`${tag} swipe right should come back`);
  console.log(`${tag}: 3-day view and swipe forward/back OK (${t0} > ${t1})`);
  // Day view + month picker
  await page.click('[data-cal=views] [data-view=day]'); await page.waitForTimeout(300);
  await page.click('[data-cal=date-picker]'); await page.waitForSelector('[data-cal=picker] [data-cal=mini-month]'); await page.waitForTimeout(400);
  await shot('picker'); await audit('picker');
  await page.click('[data-cal=picker] button[aria-label="Next month"]');
  await page.locator('[data-cal=picker] [role=gridcell] button').nth(15).click(); await page.waitForTimeout(500);
  if (await page.locator('[data-cal=picker]').count()) fail('picker should close after choosing a date');
  const picked = await page.textContent('[data-cal=title]');
  await page.click('[data-cal=today]'); await page.waitForTimeout(400);
  console.log(`${tag}: month picker jumped to "${picked}", Today returned "${await page.textContent('[data-cal=title]')}"`);
  // Create by tapping an empty slot
  const title = `Phone cal ${Date.now()}`;
  const body = await page.locator('[data-cal=grid-body]').boundingBox();
  const hourPx = 64;
  await page.evaluate(() => document.querySelector('[data-cal=grid]').scrollTop = 0);
  const g = await page.locator('[data-cal=grid]').boundingBox();
  // tap near 04:30 on the visible body
  const bodyBox = await page.locator('[data-cal=grid-body]').boundingBox();
  await page.touchscreen.tap(bodyBox.x + 150, bodyBox.y + hourPx * 4.6);
  await page.waitForSelector('[data-cal=editor]'); await page.waitForTimeout(400);
  const eb = await page.locator('[data-cal=editor]').boundingBox();
  if (eb.width < vw - 1 || eb.height < page.viewportSize().height - 2) fail(`${tag} editor should be full screen (${JSON.stringify(eb)})`);
  await page.fill('#ev-title', title);
  await shot('editor'); await audit('editor');
  await page.click('[data-cal=save]');
  await page.waitForSelector(`[data-cal=event][aria-label^="${title}"]`, { timeout: 10000 }).catch(() => fail(`${tag} created event not shown`));
  await page.waitForTimeout(4500); await shot('day_event');
  console.log(`${tag}: created "${title}" by tapping an empty slot, it shows in the Day view`);
  await page.locator(`[data-cal=event][aria-label^="${title}"]`).tap(); await page.waitForTimeout(300); await page.waitForSelector('[data-cal=popover]'); await page.waitForTimeout(400);
  await shot('event'); await audit('event sheet');
  const sb = await page.locator('[data-cal-popover]').boundingBox();
  if (sb.y < page.viewportSize().height / 4) fail('event sheet should be a bottom sheet');
  await page.locator('[data-cal=popover] [data-cal=delete]').tap();
  await page.waitForFunction((t) => !document.querySelector(`[data-cal=event][aria-label^="${t}"]`), title, { timeout: 5000 });
  await page.waitForTimeout(6500);
  await page.click('[data-cal=views] [data-view="3day"]'); await page.waitForTimeout(500); await shot('3day'); await page.click('[data-cal=views] [data-view=day]');
  console.log(`${tag}: event sheet opened, delete removed it (committed after the undo window)`);
  // Agenda
  await page.click('[data-cal=views] [data-view=agenda]'); await page.waitForSelector('[data-cal=agenda]'); await page.waitForTimeout(500);
  await shot('agenda'); await audit('agenda');
  const rows = await page.locator('[data-cal=agenda-row]').count();
  if (rows) { const h = await page.locator('[data-cal=agenda-row]').first().evaluate((e) => e.getBoundingClientRect().height); if (h < 56) fail(`agenda row ${h}px`); }
  console.log(`${tag}: agenda ok (${rows} rows)`);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (sw > 0) fail(`${tag} horizontal overflow ${sw}px`);
  await ctx.close();
}
await run('iPhone 13', 't-light');
await run('iPhone 13', 't-dark');
await run('Pixel 7', 't-light');
await browser.close();
console.log(small.length ? `Tap targets under 44px:\n  ${[...new Set(small)].join('\n  ')}` : 'All checked tap targets >= 44px');
