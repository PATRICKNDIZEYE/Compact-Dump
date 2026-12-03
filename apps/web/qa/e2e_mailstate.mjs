// Phase 1.5 e2e: server-side snooze wakes while signed out; a rule made in the Rules dialog files
// real mail into a label (and Mute keeps replies out of the Inbox); a shared inbox shows up for
// members with assignment, Open/Done status and internal notes.
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const browser = await chromium.launch({ channel: 'chrome' });
// Whatever this run created is removed even when it fails (a failing run used to leak shared inboxes and labels).
const cleanups = [];
const fail = async (m) => {
  console.error('FAIL:', m);
  for (const c of cleanups.reverse()) await c().catch((e) => console.error('cleanup:', e.message));
  await browser.close(); process.exit(1);
};
const stamp = Date.now();

async function login(user, setup) {
  const ctx = await seeded(browser, { viewport: { width: 1600, height: 960 } });
  if (setup) await setup(ctx);
  const page = await ctx.newPage();
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1');
  await page.click('button[type=submit]')
  // Stalwart answers 429 when other suites share the dev accounts; the login form then says
  // "Compact is having trouble". Try again a few times before failing.
  let ready = false
  for (let i = 0; i < 6 && !ready; i++) {
    ready = await page.waitForSelector('.mail-list-head h1', { timeout: 10000 }).then(() => true).catch(() => false)
    if (!ready && await page.locator('text=having trouble').count()) { await page.waitForTimeout(3000); await page.click('button[type=submit]') }
  }
  if (!ready) {
    await page.screenshot({ path: '/tmp/fllare_qa/e2e_login_fail.png' })
    await fail(`${user} sign-in did not reach the mail list: ${(await page.locator('body').innerText()).slice(0, 300)}`)
  }
  return page;
}
/** Gateway API from the page (cookie session + CSRF header). */
const api = (page, method, path, body) => page.evaluate(async ([method, path, body]) => {
  const r = await fetch(path, { method, headers: { 'x-fllare-request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: r.status === 204 ? null : await r.json().catch(() => null) };
}, [method, path, body]);
const USING = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission', 'urn:ietf:params:jmap:sieve'];
const jmap = async (page, calls) => {
  let r = await api(page, 'POST', '/jmap/', { using: USING, methodCalls: calls });
  // Stalwart allows 4 concurrent requests per account; the app's own requests can fill that.
  for (let i = 0; i < 5 && (r.status === 429 || (r.status === 400 && /concurren|limit/i.test(JSON.stringify(r.body)))); i++) {
    await page.waitForTimeout(500); r = await api(page, 'POST', '/jmap/', { using: USING, methodCalls: calls });
  }
  if (r.status !== 200) throw new Error(`JMAP ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body.methodResponses;
};
const accountOf = async (page) => {
  for (let i = 0; i < 10; i++) {
    const r = await api(page, 'GET', '/api/v1/auth/session');
    const a = r.body?.primaryAccounts?.['urn:ietf:params:jmap:mail'];
    if (a) return a;
    await page.waitForTimeout(500);
  }
  throw new Error('no session');
};
async function roles(page, acct) {
  const [mb] = await jmap(page, [['Mailbox/get', { accountId: acct, properties: ['name', 'role'] }, 'm']]);
  return Object.fromEntries(mb[1].list.filter((b) => b.role).map((b) => [b.role, b.id]));
}
/** Send a plain message from the page's user (optionally in reply to a Message-ID). */
async function send(page, to, subject, inReplyTo) {
  const acct = await accountOf(page);
  const mb = await roles(page, acct);
  const [ids] = await jmap(page, [['Identity/get', { accountId: acct }, 'i']]);
  const me = ids[1].list[0];
  const email = { mailboxIds: { [mb.drafts]: true }, keywords: { $draft: true }, from: [{ email: me.email }], to: [{ email: to }], subject,
    bodyValues: { b: { value: `e2e ${stamp}` } }, textBody: [{ partId: 'b', type: 'text/plain' }], ...(inReplyTo ? { inReplyTo: [inReplyTo], references: [inReplyTo] } : {}) };
  const r = await jmap(page, [['Email/set', { accountId: acct, create: { e: email } }, 'e'],
    ['EmailSubmission/set', { accountId: acct, create: { s: { identityId: me.id, emailId: '#e' } }, onSuccessUpdateEmail: { '#s': { [`mailboxIds/${mb.drafts}`]: null, [`mailboxIds/${mb.sent}`]: true, 'keywords/$draft': null } } }, 's']]);
  if (!r[1][1].created) throw new Error('send failed: ' + JSON.stringify(r).slice(0, 300));
}
/** Poll a query in the page user's account until it finds mail with this subject. */
async function find(page, subject, acct, props = ['mailboxIds', 'keywords', 'threadId', 'messageId'], tries = 30) {
  acct = acct || await accountOf(page);
  for (let i = 0; i < tries; i++) {
    const r = await jmap(page, [['Email/query', { accountId: acct, filter: { subject } }, 'q'],
      ['Email/get', { accountId: acct, '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: props }, 'g']]);
    if (r[1][1].list.length) return r[1][1].list;
    await page.waitForTimeout(1000);
  }
  return [];
}
const refreshUntil = async (page, sel, tries = 25) => {
  for (let i = 0; i < tries; i++) {
    if (await page.locator(sel).count()) return true;
    await page.click('button[aria-label=Refresh]').catch(() => {}); await page.waitForTimeout(1000);
  }
  return false;
};

const amara = await login('amara@fllare.test');
let kwame = await login('kwame@fllare.test');
const kAcct = await accountOf(kwame);
const kRoles = await roles(kwame, kAcct);

/* ---------------- 1. snooze wakes on the server while signed out ---------------- */
const snoozeSubj = `Snooze e2e ${stamp}`;
await send(amara, 'kwame@fllare.test', snoozeSubj);
if (!(await refreshUntil(kwame, `.mail-item:has-text("${snoozeSubj}")`))) await fail('snooze test mail did not arrive');
await kwame.click(`.mail-item:has-text("${snoozeSubj}")`);
await kwame.waitForTimeout(600);
await kwame.keyboard.press('h');
await kwame.click('button:has-text("Tomorrow")');
await kwame.waitForSelector('[data-sonner-toast]:has-text("Snoozed")', { timeout: 8000 }).catch(() => fail('no snooze toast'));
let [snz] = await find(kwame, snoozeSubj);
const sched = (await api(kwame, 'GET', '/api/v1/mail/snooze')).body;
if (!sched[snz.id]) await fail('snooze not registered on the server: ' + JSON.stringify(sched));
if (!snz.keywords.$snoozed || snz.mailboxIds[kRoles.inbox]) await fail('snoozed mail still in Inbox: ' + JSON.stringify(snz));
console.log('1. Snooze from the UI is registered on the server (return time ' + sched[snz.id] + ')');
// Bring the return time forward to a few seconds from now, then sign out completely.
const soon = new Date(Date.now() + 3000).toISOString();
if ((await api(kwame, 'POST', '/api/v1/mail/snooze', { emailIds: Object.keys(sched).filter((id) => id === snz.id), until: soon })).status !== 200) await fail('could not shorten snooze');
await api(kwame, 'POST', '/api/v1/auth/logout');
await kwame.context().close();
await new Promise((r) => setTimeout(r, 36000)); // worker runs every 30 s
kwame = await login('kwame@fllare.test');
[snz] = await find(kwame, snoozeSubj);
for (let i = 0; i < 30 && (snz.keywords.$snoozed || !snz.mailboxIds[kRoles.inbox]); i++) { await kwame.waitForTimeout(1000); [snz] = await find(kwame, snoozeSubj); }
if (snz.keywords.$snoozed || !snz.mailboxIds[kRoles.inbox] || snz.keywords.$seen) await fail('snooze did not wake on the server: ' + JSON.stringify(snz));
if (!(await refreshUntil(kwame, `.mail-item:has-text("${snoozeSubj}")`, 10))) await fail('woken mail not in the Inbox list');
console.log('2. While signed out, the gateway moved it back to the Inbox, unread, without $snoozed');

/* ---------------- 2. a rule files real mail into a label; Mute keeps replies out ---------------- */
const labelName = `Rules E2E ${stamp % 100000}`;
const [lc] = await jmap(kwame, [['Mailbox/set', { accountId: kAcct, create: { l: { name: labelName, parentId: null } } }, 'l']]);
const labelId = lc[1].created.l.id;
cleanups.push(async () => { await jmap(kwame, [['Mailbox/set', { accountId: kAcct, destroy: [labelId], onDestroyRemoveEmails: true }, 'd']]); });
cleanups.push(async () => { const r = ((await api(kwame, 'GET', '/api/v1/prefs')).body['mail.rules'] || []).filter((x) => !String(x.name).includes(String(stamp)) && x.kind !== 'mute'); await api(kwame, 'PUT', '/api/v1/prefs/mail.rules', r); });
await kwame.reload(); await kwame.waitForSelector('.mail-list-head h1');
// The Help sheet's "Create a rule" opens the same dialog.
await kwame.click('button[aria-label="Help"]');
await kwame.click('button:has-text("Create a rule")', { timeout: 10000 }).catch(() => fail('no "Create a rule" in the Help sheet'));
await kwame.waitForSelector('[role=dialog]:has-text("Mail rules")', { timeout: 10000 }).catch(() => fail('Help sheet did not open the Rules dialog'));
await kwame.keyboard.press('Escape');
await kwame.waitForSelector('[role=dialog]:has-text("Mail rules")', { state: 'detached' });
await kwame.click('[data-nav-rules]');
await kwame.waitForSelector('[role=dialog]:has-text("Mail rules")');
await kwame.click('[role=dialog] button:has-text("New rule")');
await kwame.selectOption('[aria-label="Condition 1 field"]', 'subject');
await kwame.fill('[aria-label="Condition 1 value"]', `RULE-${stamp}`);
await kwame.fill('[aria-label="Rule name"]', `E2E rule ${stamp}`);
await kwame.selectOption('[aria-label="Apply label"]', labelId);
await kwame.check('[role=dialog] label:has-text("Mark as read") input');
await kwame.click('[role=dialog] button:has-text("Save rule")');
await kwame.waitForSelector(`[role=dialog] li:has-text("E2E rule ${stamp}")`, { timeout: 10000 }).catch(async () => fail('rule not saved: ' + await kwame.innerText('[role=dialog]')));
const [sv] = await jmap(kwame, [['SieveScript/get', { accountId: kAcct }, 'g']]);
const active = sv[1].list.find((x) => x.name === 'fllare' && x.isActive);
if (!active) await fail('no active fllare Sieve script: ' + JSON.stringify(sv[1].list));
const savedRules = (await api(kwame, 'GET', '/api/v1/prefs')).body['mail.rules'] || [];
if (!savedRules.some((r) => r.name === `E2E rule ${stamp}`)) await fail('rule not in synced prefs');
await kwame.keyboard.press('Escape');
console.log('3. Rules dialog saved the rule: structured form in prefs, compiled Sieve script active on the server');
const ruleSubj = `RULE-${stamp} quarterly invoice`;
await send(amara, 'kwame@fllare.test', ruleSubj);
const [filed] = await find(kwame, ruleSubj);
if (!filed || !filed.mailboxIds[labelId] || !filed.mailboxIds[kRoles.inbox] || !filed.keywords.$seen) await fail('rule did not label + mark read: ' + JSON.stringify(filed));
console.log('4. New mail matching the rule landed in Inbox + label, marked read (applied by Stalwart at delivery)');

// Mute from the details panel: replies skip the Inbox.
await refreshUntil(kwame, `.mail-item:has-text("${ruleSubj}")`);
await kwame.click(`.mail-item:has-text("${ruleSubj}")`);
await kwame.waitForTimeout(800);
if (!(await kwame.locator('aside[aria-label=Details]').count())) await kwame.keyboard.press('i');
await kwame.click('aside[aria-label=Details] [role=tab]:has-text("thread")');
await kwame.click('aside[aria-label=Details] button:has-text("Mute conversation")');
await kwame.waitForSelector('[data-sonner-toast]:has-text("Muted")', { timeout: 10000 }).catch(() => fail('no mute toast'));
const root = filed.messageId[0];
await send(amara, 'kwame@fllare.test', `Re: ${ruleSubj} follow-up`, root);
const [reply] = await find(kwame, `${ruleSubj} follow-up`);
if (!reply || reply.mailboxIds[kRoles.inbox] || !reply.keywords.$seen) await fail('muted reply reached the Inbox: ' + JSON.stringify(reply));
console.log('5. Mute: the reply to the muted conversation skipped the Inbox and was marked read');

// Clean up: remove the rules through the dialog (deletes reinstall the script).
await kwame.click('[data-nav-rules]');
await kwame.waitForSelector('[role=dialog]:has-text("Mail rules")');
await kwame.click(`[role=dialog] button[aria-label="Delete E2E rule ${stamp}"]`);
await kwame.waitForSelector(`[role=dialog] li:has-text("E2E rule ${stamp}")`, { state: 'detached', timeout: 10000 });
await kwame.click('[role=dialog] [role=tab]:has-text("Muted")');
for (let i = 0; i < 10 && await kwame.locator('[role=dialog] button[aria-label^="Unmute"]').count(); i++) {
  const n = await kwame.locator('[role=dialog] button[aria-label^="Unmute"]').count();
  await kwame.locator('[role=dialog] button[aria-label^="Unmute"]').first().click();
  await kwame.waitForFunction((n) => document.querySelectorAll('[role=dialog] button[aria-label^="Unmute"]').length < n, n, { timeout: 10000 });
}
await kwame.keyboard.press('Escape');
await jmap(kwame, [['Mailbox/set', { accountId: kAcct, destroy: [labelId], onDestroyRemoveEmails: true }, 'd']]);
cleanups.length = 0;
const left = ((await api(kwame, 'GET', '/api/v1/prefs')).body['mail.rules'] || []).filter((r) => String(r.name).includes(String(stamp)) || r.kind === 'mute');
if (left.length) await fail('rules not removed: ' + JSON.stringify(left));
console.log('6. Rules removed from the dialog');

/* ---------------- 3. shared inbox ---------------- */
const local = `qa-shared-${stamp % 1000000}`;
const created = await api(amara, 'POST', '/api/v1/admin/shared-inboxes', { localPart: local, name: 'QA Shared', members: ['kwame@fllare.test', 'amara@fllare.test'] });
if (created.status !== 201) await fail('create shared inbox: ' + JSON.stringify(created));
const g = created.body;
const dropShared = async () => {
  const del = await amara.evaluate(async ([id, email]) => (await fetch(`/api/v1/admin/shared-inboxes/${id}`, { method: 'DELETE', headers: { 'x-fllare-request': '1', 'x-fllare-confirm': email } })).status, [g.id, g.email]);
  if (del !== 204) throw new Error('shared inbox delete returned ' + del);
};
cleanups.push(dropShared);
try {
  const sharedSubj = `Shared e2e ${stamp}`;
  await send(amara, g.email, sharedSubj);
  // A new sign-in picks up the new account in the JMAP session.
  await kwame.context().close();
  // Regression: the shared account's folders are missing on the first loads (a server that is busy or has not
  // created them yet). The Mail list used to stay empty for good; it must keep asking until the Inbox exists.
  let hidden = 0;
  kwame = await login('kwame@fllare.test', async (ctx) => {
    await ctx.route(/eventsource/i, (route) => route.abort()); // no push: only a retry in the app can recover
    await ctx.route(/\/jmap\/?$/, async (route) => {
    const req = route.request();
    let calls = []; try { calls = JSON.parse(req.postData() || '{}').methodCalls ?? []; } catch { /* not JSON */ }
    const c = calls.length === 1 && calls[0][0] === 'Mailbox/get' && calls[0][1].accountId === g.id ? calls[0] : null;
    if (!c || hidden >= 3) return route.continue();
    hidden++;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ methodResponses: [['Mailbox/get', { accountId: g.id, state: 'x', list: [], notFound: [] }, c[2]]] }) });
    });
  });
  if (hidden < 1) await fail('regression setup: the shared folders request was never intercepted');
  await kwame.waitForSelector('button[aria-label^="QA Shared"]', { timeout: 15000 }).catch(() => fail('shared inbox not in nav'));
  console.log('7. "QA Shared" appears under Shared inboxes for a member');
  await kwame.click('button[aria-label^="QA Shared"]');
  if (!(await refreshUntil(kwame, `.mail-item:has-text("${sharedSubj}")`))) await fail('shared mail not listed');
  await kwame.click(`.mail-item:has-text("${sharedSubj}")`);
  await kwame.waitForSelector('[aria-label="Assign conversation"]', { timeout: 10000 });
  await kwame.selectOption('[aria-label="Assign conversation"]', 'kwame@fllare.test');
  await kwame.waitForSelector('[data-sonner-toast]:has-text("Assigned to you")', { timeout: 8000 }).catch(() => fail('assign toast missing'));
  if (!(await kwame.locator('aside[aria-label=Details]').count())) await kwame.keyboard.press('i');
  await kwame.click('aside[aria-label=Details] [role=tab]:has-text("thread")');
  await kwame.fill('[aria-label="Internal note"]', `Handled in e2e ${stamp}`);
  await kwame.click('aside[aria-label=Details] button:has-text("Add note")');
  await kwame.waitForSelector(`aside[aria-label=Details] li:has-text("Handled in e2e ${stamp}")`, { timeout: 8000 }).catch(() => fail('note not shown'));
  // Done takes it out of the Open tab (the reader moves on), so note first.
  await kwame.click('button:has-text("Mark done")');
  await kwame.waitForSelector('[data-sonner-toast]:has-text("Marked as done")', { timeout: 8000 }).catch(() => fail('done toast missing'));
  const [m] = await find(amara, sharedSubj, g.id, ['threadId', 'keywords']);
  const st = (await api(amara, 'GET', `/api/v1/shared/${g.id}/threads/${m.threadId}`)).body;
  if (st.assignee !== 'kwame@fllare.test' || st.status !== 'done' || st.notes.length !== 1 || !m.keywords.$fllare_done) await fail('shared state not visible to another member: ' + JSON.stringify(st));
  console.log('8. Assignment, Done status ($fllare_done) and the internal note are visible to another member');
  await kwame.click('[role=tab]:has-text("Done")');
  if (!(await refreshUntil(kwame, `.mail-item:has-text("${sharedSubj}")`, 10))) await fail('done conversation not under Done');
  console.log('9. The conversation moved to the Done tab');
} finally {
  cleanups.length = 0;
  await dropShared().catch((e) => console.error('cleanup:', e.message));
}
console.log('10. Shared inbox deleted');
await browser.close();
console.log('PASS');
