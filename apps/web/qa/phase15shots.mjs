// Phase 1.5 screenshots on the demo account (elena), light and dark, 1440x900 @2x.
// Usage: node qa/phase15shots.mjs [outDir]
import { chromium } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { makePdf, makeXlsx } from './files_fixture.mjs';
import { seeded } from './consent_seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const accounts = JSON.parse(readFileSync(path.join(here, '../../../dev/demo_accounts.json'), 'utf8'));
const pwOf = (u) => (!accounts[u] ? 'fllare-dev-1' : typeof accounts[u] === 'string' ? accounts[u] : accounts[u].password);
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const out = process.argv[2] || path.join(here, '../../../../Fllare_Design/v2_phase1_5');
mkdirSync(out, { recursive: true });
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const browser = await chromium.launch({ channel: 'chrome' });

async function login(ctx, user) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]');
  await page.waitForSelector('#password'); await page.fill('#password', pwOf(user)); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1');
  return page;
}
const jmapAs = async (user, calls, using = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:calendars']) => {
  const auth = 'Basic ' + Buffer.from(`${user}:${pwOf(user)}`).toString('base64');
  const r = await fetch(BASE + '/jmap/', { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ using, methodCalls: calls }) });
  return (await r.json()).methodResponses;
};
const acctOf = async (user) => (await (await fetch(BASE + '/jmap/session', { headers: { Authorization: 'Basic ' + Buffer.from(`${user}:${pwOf(user)}`).toString('base64') } })).json()).primaryAccounts['urn:ietf:params:jmap:mail'];

// Seed: a message to Elena with a PDF and a workbook, and a meeting starting in ten minutes.
const subject = `Q4 board pack ${Date.now()}`;
{
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  const a = await login(ctx, 'amara@fllare.test');
  await a.keyboard.press('c'); await a.waitForSelector('.sheet-body');
  await a.locator('.sheet-row input').first().pressSequentially('elena@fllare.test, ');
  await a.fill('.sheet-row input >> nth=1', subject);
  await a.locator('.sheet-body p').first().click();
  await a.keyboard.type('Elena, the board pack is attached. The workbook has the regional numbers.');
  await a.setInputFiles('.sheet-foot input[type=file]', [
    { name: 'Q4-board-pack.pdf', mimeType: 'application/pdf', buffer: makePdf(['Q4 Board Pack', 'Revenue is up 12 percent on Q3.', 'Churn fell to 1.8 percent.', 'Headcount plan attached.']) },
    { name: 'regional-revenue.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: makeXlsx() },
  ]);
  await a.waitForFunction(() => document.querySelectorAll('.sheet-files li.done').length === 2, null, { timeout: 15000 });
  await a.click('.sheet .send-btn');
  await a.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 25000 });
  await ctx.close();
}
const elenaAcct = await acctOf('elena@fllare.test');
const start = new Date(Date.now() + 10 * 60000);
const local = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}T${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}:00`;
const [cals] = await jmapAs('elena@fllare.test', [['Calendar/get', { accountId: elenaAcct }, 'c']]);
const calId = (cals[1].list.find((c) => c.isDefault) ?? cals[1].list[0])?.id;
let eventId;
if (calId) {
  const [ev] = await jmapAs('elena@fllare.test', [['CalendarEvent/set', { accountId: elenaAcct, create: { e: { '@type': 'Event', calendarIds: { [calId]: true }, title: 'Pipeline review', start: local, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, duration: 'PT30M', location: 'Room 2' } } }, 's']]);
  eventId = ev[1].created?.e?.id;
}

for (const theme of ['t-light', 't-dark']) {
  const tag = theme === 't-light' ? 'light' : 'dark';
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript((t) => { localStorage.setItem('fllare.theme', t); localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })); }, theme);
  const page = await login(ctx, 'elena@fllare.test');
  await page.waitForSelector('.mail-item', { timeout: 15000 }); await page.waitForTimeout(800);
  const shot = async (name) => { await page.mouse.move(1, 1); await page.waitForTimeout(350); await page.screenshot({ path: path.join(out, `${name}_${tag}.png`) }); console.log('saved', `${name}_${tag}.png`); };

  // 1. Compose with the rich toolbar (centred window), a list, a link, a template picker open.
  await page.keyboard.press('Shift+C'); await page.waitForSelector('.sheet-body');
  await page.locator('.sheet-row input').first().pressSequentially('amara@fllare.test, ');
  await page.fill('.sheet-row input >> nth=1', 'Renewal terms for Northwind');
  await page.waitForSelector('.sheet-body p:has-text("--")', { timeout: 8000 }).catch(() => undefined);
  await page.locator('.sheet-body p').first().click();
  await page.keyboard.type('Hi Amara, here is where we landed:'); await page.keyboard.press('Enter');
  await page.keyboard.press(`${MOD}+b`); await page.keyboard.type('Three-year term'); await page.keyboard.press(`${MOD}+b`); await page.keyboard.type(' at the agreed rate.');
  await page.keyboard.press('Enter');
  await page.click('button[aria-label="Bulleted list"]'); await page.waitForTimeout(150);
  await page.keyboard.type('Seats: 120, billed annually'); await page.keyboard.press('Enter'); await page.keyboard.type('Support: priority, 4 hour response');
  await page.waitForTimeout(300);
  await shot('01_compose_rich');
  await page.click('button[aria-label="Templates"]'); await page.waitForSelector('[cmdk-input]'); await page.waitForTimeout(300);
  await shot('02_compose_templates');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  page.once('dialog', (d) => d.accept()); await page.click('.sheet-head button[aria-label=Close]');
  await page.waitForSelector('.sheet', { state: 'detached' });

  // 2. Reader: attachment chips with thumbnails, then the PDF and the workbook in the viewer.
  const row = page.locator('.mail-item', { hasText: subject }).first();
  for (let i = 0; i < 10 && !(await row.count()); i++) { await page.click('button[aria-label=Refresh]'); await page.waitForTimeout(900); }
  await row.click(); await page.waitForSelector('.mail-files li img[src^="data:"]', { timeout: 15000 }); await page.waitForTimeout(500);
  await shot('03_reader_attachments');
  await page.click('button[aria-label="Preview Q4-board-pack.pdf"]');
  await page.waitForSelector('[data-viewer] canvas'); await page.waitForTimeout(1500);
  await shot('04_viewer_pdf');
  await page.keyboard.press('Shift+ArrowRight'); await page.waitForSelector('[data-viewer] table.sheet-view'); await page.waitForTimeout(500);
  await shot('05_viewer_xlsx');
  await page.keyboard.press('Escape'); await page.waitForSelector('[data-viewer]', { state: 'detached' });

  // 3. Inline reply with the folded quote.
  await page.getByRole('button', { name: 'Reply', exact: true }).last().click(); await page.waitForSelector('.reply-box .reply-body'); await page.waitForTimeout(600);
  await page.keyboard.type('Thanks Amara, I will review both tonight.'); await page.waitForTimeout(200);
  await shot('06_reply_quote');
  page.once('dialog', (d) => d.accept()); await page.keyboard.press('Escape'); await page.waitForSelector('.reply-box', { state: 'detached' });

  // 4. Notification centre.
  await page.click('button[data-bell]'); await page.waitForSelector('[aria-label=Notifications] button[data-note]'); await page.waitForTimeout(400);
  await shot('07_notification_centre');
  await page.keyboard.press('Escape');

  // 5. Help and What's new.
  await page.click('button[aria-label=Help]'); await page.waitForSelector('[role=dialog] :text("Getting started")'); await page.waitForTimeout(500);
  await shot('08_help');
  await page.click('[role=dialog] button:has-text("What’s new")'); await page.waitForSelector('[role=dialog] :text("Write better")'); await page.waitForTimeout(300);
  await shot('09_whats_new');
  await page.keyboard.press('Escape'); await page.waitForSelector('[role=dialog]', { state: 'detached' });

  // 6. Signature editor from compose's menu.
  await page.click('.nav-compose'); await page.waitForSelector('.sheet-body');
  await page.click('.sheet button[aria-label="More options"]'); await page.click('[role=menuitem]:has-text("Edit signature")');
  await page.waitForSelector('[data-slot=dialog-content] [aria-label=Signature]'); await page.waitForTimeout(500);
  await shot('10_signature_editor');
  await ctx.close();
}
if (eventId) await jmapAs('elena@fllare.test', [['CalendarEvent/set', { accountId: elenaAcct, destroy: [eventId] }, 'd']]);
await browser.close();
console.log('done');
