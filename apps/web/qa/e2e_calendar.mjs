// Calendar e2e (v2): seeded events render; drag-select create; overlap lanes; drag-move with undo; resize;
// popover delete with undo; calendar create/recolour/rename; month and agenda views; and a real invitation
// round trip: kwame invites amara → amara's inbox gets a METHOD:REQUEST text/calendar email and the event
// lands in her calendar → amara answers Yes in the popover → kwame's copy shows accepted and he gets the
// METHOD:REPLY → kwame deletes with notification → amara gets METHOD:CANCEL.
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
// Test accounts only (never the demo account): kwame organises, amara is invited.
const KWAME = 'kwame@fllare.test', AMARA = 'amara@fllare.test';
const PW = { [KWAME]: 'fllare-dev-1', [AMARA]: 'fllare-dev-1' };
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const stamp = Date.now().toString(36).slice(-5);
const WEEKS_AHEAD = 11; // an empty week well past the seeded months
let browser;
const fail = async (m, page) => { console.error('FAIL:', m); if (page) await page.screenshot({ path: '/tmp/cal_e2e_fail.png' }).catch(() => {}); await cleanup().catch(() => {}); await browser?.close(); process.exit(1); };

/* ---------- JMAP helpers (verification and cleanup) ---------- */
const USING = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:calendars'];
const auth = (u) => 'Basic ' + Buffer.from(`${u}:${PW[u]}`).toString('base64');
const sessions = {};
async function session(u) {
  if (!sessions[u]) sessions[u] = await (await fetch(`${BASE}/jmap/session`, { headers: { Authorization: auth(u) } })).json();
  return sessions[u];
}
async function jmap(u, calls) {
  for (let i = 0; ; i++) {
    const r = await fetch(`${BASE}/jmap/`, { method: 'POST', headers: { Authorization: auth(u), 'Content-Type': 'application/json' }, body: JSON.stringify({ using: USING, methodCalls: calls }) });
    if (r.status === 429 && i < 10) { await new Promise((res) => setTimeout(res, 1500)); continue; } // the server rate-limits bursts
    return (await r.json()).methodResponses;
  }
}
const acct = async (u) => (await session(u)).primaryAccounts['urn:ietf:params:jmap:mail'];
async function eventsTitled(u, text) {
  const a = await acct(u);
  const r = await jmap(u, [['CalendarEvent/query', { accountId: a }, 'q'], ['CalendarEvent/get', { accountId: a, '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' }, properties: ['title', 'start', 'duration', 'participants', 'status', 'uid', 'sequence'] }, 'g']]);
  return r[1][1].list.filter((e) => (e.title || '').includes(text));
}
async function mails(u, text) {
  const a = await acct(u);
  const r = await jmap(u, [['Email/query', { accountId: a, filter: { subject: text }, sort: [{ property: 'receivedAt', isAscending: false }] }, 'q'], ['Email/get', { accountId: a, '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['subject', 'attachments', 'from'] }, 'g']]);
  return r[1][1].list;
}
async function icsOf(u, email) {
  const part = email.attachments.find((x) => /calendar/.test(x.type || ''));
  if (!part) return '';
  const s = await session(u);
  const url = s.downloadUrl.replace('{accountId}', await acct(u)).replace('{blobId}', part.blobId).replace('{name}', 'invite.ics').replace('{type}', 'text/plain').replace(/^https?:\/\/[^/]+/, BASE);
  return (await fetch(url, { headers: { Authorization: auth(u) } })).text();
}
async function waitFor(fn, what, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting for ' + what); await new Promise((r) => setTimeout(r, 700)); }
}
let createdCal = null;
async function cleanup() {
  for (const u of [KWAME, AMARA]) {
    const a = await acct(u);
    const evs = await eventsTitled(u, stamp);
    if (evs.length) await jmap(u, [['CalendarEvent/set', { accountId: a, destroy: evs.map((e) => e.id) }, 'd']]);
    const ms = await mails(u, stamp);
    if (ms.length) await jmap(u, [['Email/set', { accountId: a, destroy: ms.map((m) => m.id) }, 'd']]);
  }
  if (createdCal) await jmap(KWAME, [['Calendar/set', { accountId: await acct(KWAME), destroy: [createdCal], onDestroyRemoveEvents: true }, 'd']]);
}

/* ---------- UI helpers ---------- */
/** YYYY-MM-DD of a weekday (0 = Monday) in the target week. */
function dateOf(day) {
  const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + WEEKS_AHEAD * 7 + day);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
async function login(ctx, u) {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto(BASE + '/#/mail');
  await p.fill('#email', u); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', PW[u]); await p.click('button[type=submit]');
  await p.waitForSelector('.mail-list-head h1');
  await p.click('nav[aria-label=Apps] button[aria-label="Calendar"]');
  await p.waitForSelector('[data-cal=grid-body]');
  return p;
}
async function toTargetWeek(p) {
  await p.click('[data-cal=title]');
  for (let i = 0; i < WEEKS_AHEAD; i++) await p.keyboard.press('j');
  await p.waitForSelector('[data-cal=empty], [data-cal=grid] [data-cal=event]', { timeout: 15000 }); // the week has loaded
  await p.waitForTimeout(400);
}
/** Page coordinates of a time on a weekday column (0 = Monday) in the week grid. */
async function at(p, day, minutes) {
  const box = await p.locator('[data-cal=grid-body]').boundingBox();
  const colW = (box.width - 56) / 7;
  return { x: box.x + 56 + colW * day + colW / 2, y: box.y + (minutes / 60) * 48 };
}
const block = (p, title) => p.locator(`[data-cal=event]:has-text("${title}")`).first();
const label = async (p, title) => (await block(p, title).getAttribute('aria-label')) || '';
async function quickCreate(p, day, from, to, title) {
  const a = await at(p, day, from + 2), b = await at(p, day, to - 2);
  await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(b.x, (a.y + b.y) / 2, { steps: 4 }); await p.mouse.move(b.x, b.y, { steps: 4 }); await p.mouse.up();
  await p.waitForSelector('[data-cal=quick-create]', { timeout: 8000 });
  await p.fill('[data-cal=quick-title]', title);
  await p.click('[data-cal=quick-save]');
  await p.waitForSelector('[data-cal=quick-create]', { state: 'detached', timeout: 10000 });
  await block(p, title).waitFor({ timeout: 10000 });
}

browser = await chromium.launch({ channel: 'chrome' });
let p, pa;
try {
const ctxE = await seeded(browser, { viewport: { width: 1440, height: 900 }, timezoneId: 'Africa/Kigali' });
await ctxE.addInitScript(() => { localStorage.setItem('fllare.cal.view', '"week"'); localStorage.setItem('fllare.cal.density', '"default"'); localStorage.setItem('fllare.cal.tz2', 'null'); });
p = await login(ctxE, KWAME);

// 1. Events that already exist on the server render (one written straight through JMAP, plus a weekly series).
const seededTitle = `Existing ${stamp}`, seriesTitle = `Weekly ${stamp}`;
const calId = (await jmap(KWAME, [['Calendar/get', { accountId: await acct(KWAME) }, 'c']]))[0][1].list.find((c) => c.isDefault).id;
await jmap(KWAME, [['CalendarEvent/set', { accountId: await acct(KWAME), create: {
  a: { '@type': 'Event', calendarIds: { [calId]: true }, title: seededTitle, start: `${dateOf(0)}T09:00:00`, timeZone: 'Africa/Kigali', duration: 'PT30M' },
  r: { '@type': 'Event', calendarIds: { [calId]: true }, title: seriesTitle, start: `${dateOf(-21)}T08:00:00`, timeZone: 'Africa/Kigali', duration: 'PT15M', recurrenceRules: [{ '@type': 'RecurrenceRule', frequency: 'weekly', byDay: [{ '@type': 'NDay', day: 'fr' }] }] },
} }, 's']]);
await toTargetWeek(p);
await block(p, seededTitle).waitFor({ timeout: 10000 }).catch(() => fail('an event stored on the server is not shown', p));
await block(p, seriesTitle).waitFor({ timeout: 10000 }).catch(() => fail('an open-ended weekly series started 3 weeks earlier is not expanded into this week', p));
console.log('1. Server events render, including an occurrence of a weekly series that started weeks earlier');

// 2. Drag-select creates an event; a second overlapping one sits in its own lane.
const t1 = `Board review ${stamp}`, t2 = `Budget sync ${stamp}`;
await quickCreate(p, 1, 10 * 60, 11 * 60 + 30, t1);
if (!(await label(p, t1)).includes('10:00 – 11:30')) await fail('drag-select created the wrong time: ' + (await label(p, t1)), p);
// The second one goes through the full editor (dragging on top of an event would move it instead).
await p.click('[data-cal=title]'); await p.keyboard.press('c'); await p.waitForSelector('[data-cal=editor]', { timeout: 5000 });
await p.fill('#ev-title', t2); await p.fill('#ev-date', dateOf(1)); await p.fill('#ev-end-date', dateOf(1)); await p.fill('#ev-from', '11:00'); await p.fill('#ev-to', '12:00');
await p.click('[data-cal=editor] [data-cal=save]');
await p.waitForSelector('[data-cal=editor]', { state: 'detached', timeout: 10000 });
await block(p, t2).waitFor({ timeout: 10000 });
const b1 = await block(p, t1).boundingBox(), b2 = await block(p, t2).boundingBox();
if (!(b2.x > b1.x + 10 && b1.width < 100)) await fail(`overlap not laid out in lanes: ${JSON.stringify([b1, b2])}`, p);
const saved = await eventsTitled(KWAME, t1);
if (!saved.length || !saved[0].start.endsWith('T10:00:00')) await fail('created event not stored in Stalwart: ' + JSON.stringify(saved), p);
console.log('2. Drag-select created 10:00–11:30 (stored in Stalwart); overlapping event sits in a second lane');

// 3. Drag to move (+1h) with undo.
{
  const bb = await block(p, t1).boundingBox();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + 20); await p.mouse.down();
  await p.mouse.move(bb.x + bb.width / 2, bb.y + 40, { steps: 5 }); await p.mouse.move(bb.x + bb.width / 2, bb.y + 20 + 48, { steps: 5 });
  await p.waitForSelector('[data-cal=drag-time]');
  await p.mouse.up();
  await waitFor(async () => (await label(p, t1)).includes('11:00 – 12:30'), 'moved label');
  await waitFor(async () => (await eventsTitled(KWAME, t1))[0]?.start.endsWith('T11:00:00'), 'move stored');
  console.log('3. Drag-move to 11:00–12:30 is saved on the server');
  await p.click('[data-cal=toast] [data-cal=undo]');
  await waitFor(async () => (await eventsTitled(KWAME, t1))[0]?.start.endsWith('T10:00:00'), 'undo stored');
  await waitFor(async () => (await label(p, t1)).includes('10:00 – 11:30'), 'undo label');
  console.log('   Undo puts it back at 10:00 (server and grid)');
}

// 4. Drag the bottom edge to resize (+30 min).
{
  await p.waitForTimeout(400);
  const bb = await block(p, t1).boundingBox();
  const h = block(p, t1).locator('[data-cal=resize]');
  const hb = await h.boundingBox();
  await p.mouse.move(hb.x + hb.width / 2, hb.y + 2); await p.mouse.down();
  await p.mouse.move(hb.x + hb.width / 2, hb.y + 14, { steps: 4 }); await p.mouse.move(hb.x + hb.width / 2, bb.y + bb.height + 24, { steps: 4 }); await p.mouse.up();
  await waitFor(async () => (await label(p, t1)).includes('10:00 – 12:00'), 'resized label');
  await waitFor(async () => (await eventsTitled(KWAME, t1))[0]?.duration === 'PT2H', 'resize stored');
  console.log('4. Resizing the bottom edge saves 10:00–12:00');
}

// 5. Popover, delete with undo, then delete for real.
await block(p, t2).click();
await p.waitForSelector('[data-cal=popover]');
if (!(await p.textContent('[data-cal=popover-title]')).includes(t2)) await fail('popover shows the wrong event', p);
await p.click('[data-cal=popover] [data-cal=delete]');
await block(p, t2).waitFor({ state: 'detached', timeout: 5000 });
await p.click('[data-cal=toast] [data-cal=undo]');
await block(p, t2).waitFor({ timeout: 5000 });
await p.waitForTimeout(6000);
if (!(await eventsTitled(KWAME, t2)).length) await fail('undo of delete still deleted the event', p);
await block(p, t2).click(); await p.waitForSelector('[data-cal=popover]');
await p.keyboard.press('Backspace');
await block(p, t2).waitFor({ state: 'detached', timeout: 5000 });
await waitFor(async () => !(await eventsTitled(KWAME, t2)).length, 'delete committed', 15000);
console.log('5. Popover delete hides at once, Undo restores, Backspace deletes on the server after the undo window');

// 6. Calendars: create, recolour, rename, toggle visibility.
{
  const name = `Projects ${stamp}`;
  await p.click('[data-cal=add-calendar]');
  await p.fill('[data-cal=calendar-name]', name); await p.keyboard.press('Enter');
  const row = p.locator(`[data-cal=calendar-row]:has-text("${name}")`);
  await row.waitFor({ timeout: 8000 });
  const cal = await waitFor(async () => (await jmap(KWAME, [['Calendar/get', { accountId: await acct(KWAME) }, 'c']]))[0][1].list.find((c) => c.name === name), 'calendar stored');
  createdCal = cal.id;
  await row.hover(); await row.locator('button[aria-label^="Options"]').click();
  await p.click('[role=menuitem][data-color="#6B4FA3"]');
  await waitFor(async () => (await jmap(KWAME, [['Calendar/get', { accountId: await acct(KWAME), ids: [createdCal] }, 'c']]))[0][1].list[0]?.color?.toUpperCase() === '#6B4FA3', 'colour stored');
  await p.waitForSelector('[role=menu]', { state: 'detached' });
  await row.hover(); await row.locator('button[aria-label^="Options"]').click();
  await p.waitForSelector('[role=menuitem]:has-text("Rename")').catch(async () => { await row.locator('button[aria-label^="Options"]').click(); });
  await p.click('[role=menuitem]:has-text("Rename")');
  await p.fill('[data-cal=calendar-name]', `${name} renamed`); await p.keyboard.press('Enter');
  await waitFor(async () => (await jmap(KWAME, [['Calendar/get', { accountId: await acct(KWAME), ids: [createdCal] }, 'c']]))[0][1].list[0]?.name === `${name} renamed`, 'rename stored');
  const r2 = p.locator(`[data-cal=calendar-row]:has-text("${name} renamed")`);
  await r2.locator('[role=checkbox]').click();
  await waitFor(async () => (await jmap(KWAME, [['Calendar/get', { accountId: await acct(KWAME), ids: [createdCal] }, 'c']]))[0][1].list[0]?.isVisible === false, 'visibility stored');
  console.log('6. Calendar created, recoloured, renamed and hidden (all via Calendar/set)');
}

// 7. Month and agenda views and the keyboard.
await p.click('[data-cal=title]');
await p.keyboard.press('m'); await p.waitForSelector('[data-cal=month]');
if (!(await p.locator(`[data-cal=month-chip]:has-text("${t1}")`).count())) await fail('month view does not show the event', p);
await p.keyboard.press('a'); await p.waitForSelector('[data-cal=agenda]');
await p.keyboard.press('w'); await p.waitForSelector('[data-cal=grid-body]');
console.log('7. M / A / W switch views; month shows the event');

// 8. Invitation round trip.
const title = `Partner sync ${stamp}`;
await p.click('[data-cal=title]');
await p.keyboard.press('c'); await p.waitForSelector('[data-cal=editor]');
await p.fill('#ev-title', title);
const iso = dateOf(2);
await p.fill('#ev-date', iso); await p.fill('#ev-end-date', iso);
await p.fill('#ev-from', '14:00'); await p.fill('#ev-to', '15:00');
await p.fill('[data-cal=editor] [data-cal=guest-input]', 'amara');
await p.waitForSelector('[data-cal=guest-option]:has-text("amara@fllare.test")');
await p.keyboard.press('Enter');
await p.waitForSelector('[data-cal=editor-guest]:has-text("Amara")');
await p.waitForSelector('[data-cal=freebusy]:has-text("unavailable")');
await p.click('[data-cal=editor] [data-cal=save]');
await p.waitForSelector('[data-cal=editor]', { state: 'detached', timeout: 10000 });
await block(p, title).waitFor({ timeout: 10000 });
const invite = await waitFor(async () => (await mails(AMARA, title)).find((m) => m.attachments.some((x) => /calendar/.test(x.type || ''))), 'invitation email in amara inbox');
const ics = await icsOf(AMARA, invite);
if (!/METHOD:REQUEST/.test(ics) || !/ATTENDEE[^\n]*amara@fllar/.test(ics.replace(/\r?\n /g, ''))) await fail('invitation is not a METHOD:REQUEST for amara:\n' + ics.slice(0, 400));
const amaraCopy = await waitFor(async () => (await eventsTitled(AMARA, title))[0], 'event in amara calendar');
console.log(`8. Invitation from kwame delivered: "${invite.subject}" with a METHOD:REQUEST text/calendar part, and the event is in amara's calendar`);

// 9. Amara answers Yes in her calendar → REPLY to elena.
const ctxA = await seeded(browser, { viewport: { width: 1440, height: 900 }, timezoneId: 'Africa/Kigali' });
await ctxA.addInitScript(() => { localStorage.setItem('fllare.cal.view', '"week"'); localStorage.setItem('fllare.cal.density', '"default"'); });
pa = await login(ctxA, AMARA);
await toTargetWeek(pa);
await block(pa, title).waitFor({ timeout: 10000 });
if ((await block(pa, title).getAttribute('data-status')) !== 'needs-action') await fail('amara\'s copy should await her reply', pa);
await block(pa, title).click(); await pa.waitForSelector('[data-cal=rsvp]');
if (await pa.locator('[data-cal=popover] [data-cal=edit]').count()) await fail('an invitee must not be able to edit the organiser\'s event', pa);
await pa.click('[data-cal=rsvp] [data-rsvp=accepted]');
await pa.waitForSelector('[data-cal=rsvp] [data-rsvp=accepted][aria-checked=true]', { timeout: 10000 });
await waitFor(async () => Object.values((await eventsTitled(KWAME, title))[0]?.participants || {}).some((x) => /amara/.test(x.calendarAddress || '') && x.participationStatus === 'accepted'), "elena's copy shows amara accepted");
const reply = await waitFor(async () => (await mails(KWAME, title)).find((m) => /^Accepted/i.test(m.subject)), 'reply email to elena');
if (!/METHOD:REPLY/.test(await icsOf(KWAME, reply))) await fail('the reply is not METHOD:REPLY');
console.log('9. Amara answered Yes in the popover: kwame got a METHOD:REPLY and his event shows amara as accepted');
await ctxA.close();

// 10. Elena deletes and notifies → CANCEL to amara.
await p.reload(); await p.waitForSelector('[data-cal=grid-body]'); await toTargetWeek(p);
await block(p, title).click(); await p.waitForSelector('[data-cal=popover]');
await p.waitForSelector('[data-cal=guest][data-status=accepted]:has-text("Amara")');
await p.click('[data-cal=popover] [data-cal=delete]');
await p.click('[data-cal=ask] [data-cal=ask-yes]');
const cancel = await waitFor(async () => (await mails(AMARA, title)).find((m) => /^Cancel/i.test(m.subject)), 'cancellation email', 25000);
if (!/METHOD:CANCEL/.test(await icsOf(AMARA, cancel))) await fail('the cancellation is not METHOD:CANCEL');
await waitFor(async () => (await eventsTitled(AMARA, title))[0]?.status === 'cancelled', "amara's copy marked cancelled");
console.log('10. Delete with notification: amara got METHOD:CANCEL and her copy is marked cancelled');
void amaraCopy;

} catch (e) { await fail(e.message.split('\n')[0], pa ?? p) }
await cleanup();
await browser.close();
console.log('PASS');
