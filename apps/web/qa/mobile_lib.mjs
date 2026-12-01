// Shared helpers for the phone tests: device contexts, sign-in, and a real touch swipe (CDP touch events).
import { chromium, devices } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
export const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
export const launch = () => chromium.launch({ channel: 'chrome' });
export const DEVICES = { iphone: devices['iPhone 13'], pixel: devices['Pixel 7'] };

export async function phone(browser, device = 'iphone', { theme = 't-light', scale } = {}) {
  const d = DEVICES[device] ?? device;
  const ctx = await seeded(browser, { ...d, ...(scale ? { deviceScaleFactor: scale } : {}) });
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })); }, theme);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  return { ctx, page };
}

export async function signIn(page, user, pw, hash = '#/mail') {
  await page.goto(BASE + '/' + hash);
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password');
  await page.fill('#password', pw); await page.click('button[type=submit]');
  await page.waitForSelector('[data-tabbar]', { timeout: 20000 });
}

/** Drag from the element's centre by dx pixels with real touch events (pointer events follow). */
export async function swipe(page, locator, dx, steps = 8) {
  const box = await locator.boundingBox();
  const y = box.y + box.height / 2, x0 = box.x + box.width / 2;
  const cdp = await page.context().newCDPSession(page);
  const send = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await send('touchStart', x0);
  for (let i = 1; i <= steps; i++) await send('touchMove', x0 + (dx * i) / steps);
  await send('touchEnd', x0 + dx);
  await cdp.detach();
}
