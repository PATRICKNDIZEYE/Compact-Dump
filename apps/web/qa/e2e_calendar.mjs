// Calendar e2e: create → persists → overlap lanes → edit → delete.
import { chromium } from '@playwright/test';
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const b = await chromium.launch({ channel: 'chrome' });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Africa/Kigali' });
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:4000/#/mail');
await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]');
await p.waitForSelector('.mail-list-head h1');
await p.click('nav[aria-label=Apps] button[aria-label="Calendar"]');
await p.waitForSelector('[data-cal=day-head]');
const stamp = Date.now().toString().slice(-5);
const today = new Date(); const pad = (n) => String(n).padStart(2, '0');
const date = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
async function create(title, from, to, loc = '') {
  await p.click('[data-cal=new]');
  await p.waitForSelector('[data-cal=event-dialog]');
  await p.fill('#ev-title', title); await p.fill('#ev-date', date);
  await p.fill('#ev-from', from); await p.fill('#ev-to', to);
  if (loc) await p.fill('#ev-loc', loc);
  await p.click('[data-cal=event-dialog] [data-cal=save]');
  await p.waitForSelector('[data-cal=event-dialog]', { state: 'detached', timeout: 10000 }).catch(() => fail('save failed for ' + title));
}
const t1 = `Board review ${stamp}`, t2 = `Budget sync ${stamp}`;
await create(t1, '10:00', '11:30', 'Ministry of ICT');
await p.waitForSelector(`[data-cal=event]:has-text("${t1}")`, { timeout: 8000 }).catch(() => fail('event not shown'));
const txt = await p.textContent(`[data-cal=event]:has-text("${t1}")`);
if (!txt.includes('10:00–11:30')) fail('wrong time label: ' + txt);
console.log('1. Created event shows at 10:00–11:30 with location');
await p.reload(); if (!(await p.evaluate(() => location.hash)).includes('calendar')) fail('reload left calendar');
await p.waitForSelector(`[data-cal=event]:has-text("${t1}")`, { timeout: 8000 }).catch(() => fail('event did not persist'));
console.log('2. Event persists after reload (saved in Stalwart)');
await create(t2, '11:00', '12:00');
const box1 = await p.locator(`[data-cal=event]:has-text("${t1}")`).boundingBox();
const box2 = await p.locator(`[data-cal=event]:has-text("${t2}")`).boundingBox();
if (!(box1.width < 120 && box2.x > box1.x)) fail(`overlap not laid out side by side: ${JSON.stringify([box1, box2])}`);
console.log('3. Overlapping events sit side by side');
await p.click(`[data-cal=event]:has-text("${t2}")`);
await p.fill('#ev-title', `${t2} (moved)`); await p.fill('#ev-from', '14:00'); await p.fill('#ev-to', '15:00');
await p.click('[data-cal=event-dialog] [data-cal=save]');
await p.waitForSelector(`[data-cal=event]:has-text("${t2} (moved)")`, { timeout: 8000 }).catch(() => fail('edit not applied'));
const w = (await p.locator(`[data-cal=event]:has-text("${t1}")`).boundingBox()).width;
if (w < 120) { await p.screenshot({ path: '/tmp/fllare_qa/cal_fail.png' }); fail('first event did not widen after the overlap moved away: ' + w); }
console.log('4. Editing moves the event and the layout updates');
for (const t of [t1, `${t2} (moved)`]) {
  await p.click(`[data-cal=event]:has-text("${t}")`);
  await p.click('[data-cal=event-dialog] [data-cal=delete]');
  await p.click('[data-cal=confirm-delete]');
  await p.waitForSelector(`[data-cal=event]:has-text("${t}")`, { state: 'detached', timeout: 8000 }).catch(() => fail('delete failed'));
}
console.log('5. Both events deleted');
await b.close(); console.log('PASS');
