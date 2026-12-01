// Keyboard and screen-reader basics: skip link, landmarks, visible focus on tab stops, toast live region,
// reduced motion, and that Help lists the shortcuts of every app.
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })));
const page = await ctx.newPage();
await page.goto(BASE + '/#/mail');
await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password');
await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
await page.waitForSelector('.mail-item');
await page.waitForTimeout(600);

// 1. Skip link is the first tab stop and moves focus into <main>.
await page.evaluate(() => (document.activeElement)?.blur());
await page.keyboard.press('Tab');
const first = await page.evaluate(() => ({ text: document.activeElement?.textContent?.trim(), vis: (() => { const r = document.activeElement.getBoundingClientRect(); return r.width > 1 && r.height > 1; })() }));
if (first.text !== 'Skip to content' || !first.vis) fail(`first tab stop is "${first.text}" (visible ${first.vis})`);
await page.keyboard.press('Enter');
const inMain = await page.evaluate(() => document.activeElement?.id === 'main-content');
if (!inMain) fail('skip link did not move focus to main');
if (!(await page.evaluate(() => location.hash.startsWith('#/mail')))) fail('skip link changed the route');
console.log('1. skip link: first tab stop, visible, focuses <main>, keeps the route');

// 2. Landmarks.
const lm = await page.evaluate(() => ({ main: document.querySelectorAll('main, [role=main]').length, banner: document.querySelectorAll('header').length, navs: [...document.querySelectorAll('nav')].map((n) => n.getAttribute('aria-label')) }));
if (lm.main !== 1 || lm.banner < 1 || lm.navs.some((n) => !n)) fail('landmarks: ' + JSON.stringify(lm));
console.log('2. landmarks: one main, a banner, every nav labelled', JSON.stringify(lm.navs));

// 3. Every tab stop on the first screen shows a visible focus indicator.
await page.evaluate(() => document.querySelector('#main-content')?.blur?.());
await page.keyboard.press('Shift+Tab'); // back to the skip link
let checked = 0; const bad = [];
for (let i = 0; i < 30; i++) {
  await page.keyboard.press('Tab');
  const r = await page.evaluate(() => {
    const el = document.activeElement; if (!el || el === document.body) return null;
    const cs = getComputedStyle(el); const ring = cs.boxShadow !== 'none' || (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0);
    // a child can draw the ring (rail and tab bar buttons), or the focused element sits inside a ringed wrapper
    const inner = [...el.querySelectorAll('*')].some((c) => { const s = getComputedStyle(c); return s.boxShadow !== 'none'; });
    return { ring: ring || inner, name: el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.tagName };
  });
  if (!r) continue; checked++; if (!r.ring) bad.push(r.name);
}
if (bad.length) fail('no visible focus ring on: ' + bad.join(', '));
console.log(`3. visible focus on ${checked} tab stops`);

// 4. Toasts are announced (role=status inside a polite live region).
await page.keyboard.press('Escape');
await page.locator('.mail-item').first().hover();
await page.locator('.mail-item').first().locator('button[aria-label=Archive]').click();
await page.waitForSelector('[data-sonner-toast] [role=status]');
const live = await page.evaluate(() => { const t = document.querySelector('[data-sonner-toast]'); return t?.closest('[aria-live]')?.getAttribute('aria-live'); });
if (live !== 'polite') fail('toast live region is ' + live);
await page.locator('[data-sonner-toast] button:has-text("Undo")').click();
console.log('4. toast: role=status in a polite live region');

// 5. Reduced motion: no running animations or long transitions.
const motion = await page.evaluate(() => { let n = 0; for (const el of document.querySelectorAll('*')) { const cs = getComputedStyle(el); if (parseFloat(cs.animationDuration) > 0.05 || parseFloat(cs.transitionDuration) > 0.05) n++; } return n; });
if (motion) fail(`${motion} elements still animate with prefers-reduced-motion`);
console.log('5. reduced motion: nothing animates');

// 6. Help lists every app's shortcuts.
await page.keyboard.press('?');
await page.waitForSelector('[role=dialog]');
const txt = await page.locator('[role=dialog]').innerText();
for (const g of ['Navigate', 'Act on mail', 'Calendar', 'Contacts', 'Files', 'Find and go', 'On a phone']) if (!txt.toLowerCase().includes(g.toLowerCase())) fail('Help is missing the "' + g + '" shortcuts');
console.log('6. Help lists mail, calendar, contacts and files shortcuts');
await browser.close(); console.log('PASS');
