// Notifications + title: enable in Settings, background the tab, deliver mail, expect a notification via push.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { seeded } from './consent_seed.mjs';
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const b = await chromium.launch({ channel: 'chrome' });
const ctx = await seeded(b, { viewport: { width: 1440, height: 900 } });
await ctx.grantPermissions(['notifications'], { origin: new URL(process.env.FLLARE_URL || 'http://127.0.0.1:4000').origin });
await ctx.addInitScript(() => {
  window.__notes = [];
  const Real = window.Notification;
  class Spy { constructor(t, o) { window.__notes.push({ t, body: o?.body }); } close() {} static get permission() { return Real.permission; } static requestPermission() { return Real.requestPermission(); } }
  window.Notification = Spy;
  Object.defineProperty(document, 'hidden', { get: () => window.__hidden === true });
});
const p = await ctx.newPage();
await p.goto((process.env.FLLARE_URL || 'http://127.0.0.1:4000').replace(/\/$/, '') + '/#/mail');
await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]');
await p.waitForSelector('.mail-list-head h1');
await p.click('.nav-account'); await p.click('text=Settings'); await p.click('[data-settings-nav] button:has-text("Notifications")');
await p.click('[data-toggle]');
await p.waitForSelector('text=Desktop notifications are on', { timeout: 5000 }).catch(() => fail('could not enable notifications'));
await p.keyboard.press('Escape');
console.log('1. Notifications enabled in Settings');
const title0 = await p.title();
await p.evaluate(() => { window.__hidden = true; });
await p.waitForTimeout(1500);
execFileSync('python3', ['../../scripts/e2e_send.py'], { stdio: 'ignore' });
let notes = [];
for (let i = 0; i < 20 && !notes.length; i++) { await p.waitForTimeout(500); notes = await p.evaluate(() => window.__notes); }
if (!notes.length) fail('no notification for new mail');
console.log(`2. Notification shown: "${notes[0].t}: ${notes[0].body}"`);
const title1 = await p.title();
if (!/^Inbox \(\d+\) · Compact$/.test(title1)) fail('title not showing unread count: ' + title1);
console.log(`3. Tab title updates: "${title0}" → "${title1}"`);
await b.close(); console.log('PASS');
