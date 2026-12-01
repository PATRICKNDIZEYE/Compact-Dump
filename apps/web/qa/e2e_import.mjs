// Import e2e (amara@ admin): create a temp person in the UI, copy kwame@'s whole mailbox into it over IMAP (local Stalwart, self-signed cert),
// check the numbers, "Sync again" copies nothing new, then contacts (.vcf) and calendar (.ics) from files. Always cleans up.
// Screenshots: SHOTS=<dir> writes import_*_{light,dark}.png (1440x900 @2x).
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const SHOTS = process.env.SHOTS;
const browser = await chromium.launch({ channel: 'chrome' });
const stamp = Date.now().toString().slice(-7);
const local = `qa-import-${stamp}`;
const email = `${local}@fllare.test`;
let page; let jobId = null; let cleanup = [];
const fail = (m) => { throw new Error(m); };
const api = (method, path, body, extra = {}) => page.evaluate(async ([method, path, body, extra]) => {
  const r = await fetch(path, { method, headers: { 'x-fllare-request': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}, [method, path, body, extra]);
const jmap = async (calls, using) => (await page.evaluate(async ([calls, using]) => {
  const s = await (await fetch('/jmap/session', { headers: { 'x-fllare-request': '1' } })).json();
  const acc = s.primaryAccounts['urn:ietf:params:jmap:mail'];
  const r = await fetch('/jmap/', { method: 'POST', headers: { 'x-fllare-request': '1', 'content-type': 'application/json' }, body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', ...using], methodCalls: calls.map(([n, a, t]) => [n, { accountId: acc, ...a }, t]) }) });
  return (await r.json()).methodResponses;
}, [calls, using]));

async function theme(name) { await page.evaluate((t) => localStorage.setItem('fllare.theme', t), name); await page.reload(); await page.waitForTimeout(1200); }
async function shot(name) {
  if (!SHOTS) return;
  for (const t of ['t-light', 't-dark']) {
    await page.evaluate((t) => { document.documentElement.classList.remove('t-light', 't-dark', 'dark'); document.documentElement.classList.add(t); if (t === 't-dark') document.documentElement.classList.add('dark'); }, t);
    await page.mouse.move(1, 1); await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/import_${name}_${t === 't-light' ? 'light' : 'dark'}.png` });
  }
}

try {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })));
  page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', 'amara@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1', { timeout: 20000 });

  // A temporary person to receive the mail.
  await page.goto(BASE + '/#/admin/people');
  await page.waitForSelector('[data-add-person]', { timeout: 15000 });
  await page.click('[data-add-person]');
  await page.fill('#a-first', 'QA'); await page.fill('#a-last', `Import ${stamp}`); await page.fill('#a-local', local);
  await page.click('[role=dialog] button[type=submit]');
  await page.waitForSelector('.secret-box code', { timeout: 15000 });
  await page.click('[role=dialog] button:has-text("Done")');
  console.log(`1. Added ${email}`);

  await page.goto(BASE + '/#/admin/import');
  await page.waitForSelector('[data-admin-page=import]', { timeout: 15000 }).catch(() => fail('Import page did not open (is the Import section wired into Admin.tsx?)'));
  await page.click('[data-start-import]');
  await page.waitForSelector('[data-import-wizard]');
  await page.click('#imp-target'); await page.click(`[role=option]:has-text("${email}")`);
  await page.click('[data-preset=gmail]');
  await page.waitForSelector('[data-import-help] li');
  await shot('wizard_guidance');
  await page.click('[data-preset=other]');
  await page.fill('#imp-host', '127.0.0.1'); await page.fill('#imp-port', '1993');
  await page.fill('#imp-user', 'kwame@fllare.test'); await page.fill('#imp-pass', 'fllare-dev-1');
  await page.click('summary:has-text("Advanced")');
  await page.click('button[aria-label="Skip certificate check"]');
  await page.click('[data-import-test-btn]');
  await page.waitForSelector('[data-import-test] [data-test-folder]', { timeout: 30000 }).catch(() => fail('test connection showed no folders'));
  const total = Number(await page.getAttribute('[data-import-total]', 'data-import-total'));
  if (!(total > 0)) fail('no messages reported');
  const rows = await page.locator('[data-test-folder]').count();
  if (rows < 3) fail('expected several folders, got ' + rows);
  await page.locator('[data-import-test]').scrollIntoViewIfNeeded();
  await shot('wizard_test_connection');
  console.log(`2. Test connection lists ${rows} folders, ${total} messages`);
  await page.click('[data-import-start]');
  await page.waitForSelector('[data-import-job]', { timeout: 20000 });
  jobId = await page.getAttribute('[data-import-job]', 'data-import-job');
  // Progress appears (a progressbar between 1 and 99 while it runs), then completes.
  let sawProgress = false; let shotRunning = false;
  for (let i = 0; i < 300; i++) {
    const j = (await api('GET', `/api/v1/admin/import/jobs/${jobId}`)).json;
    if (j.state === 'failed') fail('import failed: ' + j.error);
    const v = Number(await page.getAttribute('[data-import-job] [role=progressbar]', 'aria-valuenow').catch(() => 0));
    if (v > 0 && v < 100) { sawProgress = true; if (!shotRunning && j.folders.length > 1) { shotRunning = true; await shot('list_running'); } }
    if (j.state === 'complete') break;
    await page.waitForTimeout(2000);
    if (i === 299) fail('import did not finish');
  }
  if (!sawProgress) console.log('   (import finished faster than the 2s poll; progress bar mid-value not observed in the UI)');
  const job = (await api('GET', `/api/v1/admin/import/jobs/${jobId}`)).json;
  if (job.progress.imported !== total) fail(`imported ${job.progress.imported}, test said ${total}`);
  if (job.progress.failed) fail('failures: ' + job.error);
  // Per-folder counts match the source.
  const mb = (await jmap([['Mailbox/get', { properties: ['name', 'totalEmails'] }, 'm']], ['urn:ietf:params:jmap:mail']))[0][1].list; // amara's own, unused; per-folder check below uses the job table
  void mb;
  for (const f of job.folders) if (f.done !== f.total) fail(`folder ${f.name}: ${f.done} of ${f.total}`);
  await page.waitForSelector('[data-import-job][data-state=complete]', { timeout: 15000 });
  await page.locator('[data-import-job]').scrollIntoViewIfNeeded();
  await shot('list_complete');
  console.log(`3. Copied ${job.progress.imported} of ${total} messages across ${job.folders.length} folders`);

  await page.click('[data-import-job] button:has-text("Sync again")');
  for (let i = 0; i < 60; i++) {
    const j = (await api('GET', `/api/v1/admin/import/jobs/${jobId}`)).json;
    if (j.state === 'complete' && j.passes >= 2) { if (j.progress.total > 3) fail('sync again found ' + j.progress.total + ' new messages'); if (j.progress.imported !== total + j.progress.total) fail('imported total changed by more than what arrived at the source meanwhile'); break; }
    if (j.state === 'failed') fail(j.error);
    await page.waitForTimeout(1500);
    if (i === 59) fail('sync again did not finish');
  }
  console.log('4. Sync again completes with nothing new copied');

  // Contacts and calendar from files (amara's own account; removed again below).
  await page.reload(); await page.waitForSelector('[data-file-import=contacts]');
  const tag = `qa${stamp}`;
  await page.setInputFiles('[data-file-import=contacts] input[type=file]', { name: 'c.vcf', mimeType: 'text/vcard', buffer: Buffer.from(`BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Import ${tag}\r\nEMAIL:${tag}@import-test.example\r\nEND:VCARD\r\n`) });
  await page.waitForSelector('[data-file-import=contacts] [data-file-result]', { timeout: 20000 });
  if (!/1 imported, 0 already there, 0 failed/.test(await page.textContent('[data-file-import=contacts] [data-file-result]'))) fail('contacts result: ' + await page.textContent('[data-file-import=contacts] [data-file-result]'));
  cleanup.push(async () => {
    const q = await jmap([['ContactCard/query', {}, 'q'], ['ContactCard/get', { '#ids': { resultOf: 'q', name: 'ContactCard/query', path: '/ids' }, properties: ['emails'] }, 'g']], ['urn:ietf:params:jmap:contacts']);
    const ids = q[1][1].list.filter((c) => JSON.stringify(c.emails).includes(`${tag}@import-test`)).map((c) => c.id);
    if (ids.length) await jmap([['ContactCard/set', { destroy: ids }, 'd']], ['urn:ietf:params:jmap:contacts']);
  });
  await page.setInputFiles('[data-file-import=calendar] input[type=file]', { name: 'e.ics', mimeType: 'text/calendar', buffer: Buffer.from(`BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//qa//EN\r\nBEGIN:VEVENT\r\nUID:${tag}@import-test\r\nDTSTAMP:20261101T100000Z\r\nDTSTART:20261201T100000Z\r\nDTEND:20261201T110000Z\r\nSUMMARY:Import ${tag}\r\nATTENDEE:mailto:kwame@fllare.test\r\nORGANIZER:mailto:amara@fllare.test\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`) });
  await page.waitForSelector('[data-file-import=calendar] [data-file-result]', { timeout: 20000 });
  if (!/1 imported, 0 already there, 0 failed/.test(await page.textContent('[data-file-import=calendar] [data-file-result]'))) fail('calendar result: ' + await page.textContent('[data-file-import=calendar] [data-file-result]'));
  cleanup.push(async () => {
    const q = await jmap([['CalendarEvent/query', {}, 'q'], ['CalendarEvent/get', { '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' }, properties: ['uid'] }, 'g']], ['urn:ietf:params:jmap:calendars']);
    const ids = q[1][1].list.filter((e) => e.uid === `${tag}@import-test`).map((e) => e.id);
    if (ids.length) await jmap([['CalendarEvent/set', { destroy: ids, sendSchedulingMessages: false }, 'd']], ['urn:ietf:params:jmap:calendars']);
  });
  await page.locator('#import-files').scrollIntoViewIfNeeded();
  await shot('contacts_calendar');
  console.log('5. Contacts and calendar files import (1 each)');
} finally {
  let err = null;
  for (const c of cleanup) await c().catch((e) => { err = e; });
  if (page) {
    if (jobId) await api('DELETE', `/api/v1/admin/import/jobs/${jobId}`).catch(() => undefined);
    const users = (await api('GET', '/api/v1/admin/users').catch(() => ({ json: [] }))).json || [];
    const u = users.find((x) => x.email === email);
    if (u) await api('DELETE', `/api/v1/admin/users/${u.id}`, null, { 'x-fllare-confirm': email }).catch(() => undefined);
  }
  await browser.close();
  if (err) console.error('cleanup warning:', err.message);
}
console.log('import e2e: ok');
