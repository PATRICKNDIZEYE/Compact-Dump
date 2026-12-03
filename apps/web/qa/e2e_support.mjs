// "Need a hand?" end to end, against a gateway started with FLLARE_ASSISTANT_PROVIDER=mock (the deterministic test
// provider; no AI answers are faked in normal runs: without a key the panel offers the team).
//
//   FLLARE_URL=http://127.0.0.1:4400 FLLARE_OPERATOR_URL=http://127.0.0.1:4401 FLLARE_DB=/tmp/.../fllare.db \
//   SHOTS=<dir> node qa/e2e_support.mjs
//
// kwame@ asks about DNS (streamed answer, tool status, cited article), rates it, hands off, sees the team's reply in
// the panel and by email (threaded, then purged), shares one message, emails himself the transcript; an admin cancels
// a proposed action; a visitor in signup gets a new code only by pressing the button; keyboard and phone layout;
// screenshots in both themes when SHOTS is set. amara@'s two-step sign-in (needed for the Operator API) is turned
// off again at the end, and every email the run caused is removed.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { api, apiLogin, BASE, browserLogin, jmapAs, purgeMail } from './ops_lib.mjs';
import { operatorSession } from './operator_lib.mjs';

const SHOTS = process.env.SHOTS;
const DB = process.env.FLLARE_DB;
const stamp = Date.now().toString(36);
const MARK = `qa-assist-${stamp}`;
const fail = (m) => { throw new Error(m); };
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const browser = await chromium.launch({ channel: 'chrome' });
let op = null;
const cleanups = [];

async function setTheme(page, dark) {
  const isDark = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  if (isDark !== dark) {
    await page.evaluate((d) => { localStorage.setItem('fllare.theme', d ? 't-dark' : 't-light'); }, dark);
    await page.reload();
    await page.waitForSelector('.mail-list-head h1, [data-signup]', { timeout: 20000 });
  }
}
const panel = (p) => p.locator('[data-assistant]');
/** WCAG 2.2 AA inside the panel. */
async function axe(page, label) {
  const r = await new AxeBuilder({ page }).include('[data-assistant]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  if (r.violations.length) fail(`${label}: ` + r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`).join('; '));
}
const lastAnswer = (p) => p.locator('[data-assistant] [data-message=assistant]').last();

try {
  const st = await (await fetch(`${BASE}/api/v1/support/status`)).json();
  if (st.assistant.kind !== 'test') fail(`this suite needs FLLARE_ASSISTANT_PROVIDER=mock on ${BASE}: ${JSON.stringify(st.assistant)}`);

  /* ---------- 1. kwame asks; streamed answer with a tool line and a source ---------- */
  const p = await browserLogin(browser, 'kwame@fllare.test');
  await p.waitForSelector('.mail-list-head h1', { timeout: 20000 });
  await setTheme(p, false);
  const launcher = p.locator('header [data-assistant-launcher]');
  if (!(await launcher.isVisible())) fail('no "Need a hand?" launcher in the top bar');
  if (await panel(p).count()) fail('the panel opened by itself');
  await launcher.click();
  await panel(p).waitFor();
  await p.waitForFunction(() => document.activeElement?.id === 'assistant-input', null, { timeout: 3000 }).catch(() => fail('the composer did not get focus when the person opened the panel'));
  if ((await p.locator('[data-assistant] [data-suggestion]').count()) !== 3) fail('expected three suggested questions');
  if (!/business hour/.test(await p.textContent('[data-availability]'))) fail('no reply-time line');
  if (/UTC|GMT|Africa|Europe|America/.test(await p.textContent('[data-assistant]'))) fail('a time zone or place is shown');
  await shot(p, 'desktop-light-01-home');
  await p.fill('#assistant-input', `Can you check my DNS records? ${MARK}`);
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-assistant] [data-tool-status], [data-assistant] [data-message=assistant]', { timeout: 10000 });
  await lastAnswer(p).waitFor({ timeout: 15000 });
  const answer = await lastAnswer(p).textContent();
  if (!/I checked fllare\.test/.test(answer)) fail('unexpected answer: ' + answer);
  if (/\[\[/.test(answer)) fail('markers leaked into the answer');
  if (!(await p.locator('[data-assistant] [data-sources] button:has-text("Connect your domain")').count())) fail('no cited article');
  if (await p.locator('[data-assistant] [data-go]').count()) fail('kwame (not an admin) was offered an admin page');
  if (!(await p.locator('[data-assistant] [data-ai-label]').count())) fail('the answer is not labelled as AI');
  await shot(p, 'desktop-light-02-answer');
  await axe(p, 'answer (light)');
  console.log('1. Launcher, focus, suggestions, streamed answer with tool status, AI label and a cited article');

  await p.click('[data-assistant] [data-sources] button:has-text("Connect your domain")');
  await p.waitForSelector('[data-assistant] [data-article=domain-overview]');
  await shot(p, 'desktop-light-03-article');
  await p.click('[data-assistant] button[aria-label=Back]');
  await p.click('[data-assistant] [data-rate=up]');
  await p.waitForSelector('[data-assistant] [data-rated=up]');
  console.log('2. A source opens the article in the panel; rating works');

  // An answer that would leak (here a link the test model was told to write) is replaced, live.
  await p.fill('#assistant-input', '@@say:Your mailbox is full, fix it at https://evil.example/login@@');
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-assistant] [data-message=assistant]:has-text("I can\'t show that answer")', { timeout: 15000 });
  if (/evil\.example/.test((await p.locator('[data-assistant] [data-message=assistant]').allTextContents()).join(' '))) fail('the blocked link is still in an answer');
  await shot(p, 'desktop-light-02b-blocked-answer');
  console.log('2b. An answer with a non-Compact link is dropped on screen and the team is offered');

  // Escape closes and returns focus to the launcher.
  await p.locator('#assistant-input').focus();
  await p.keyboard.press('Escape');
  await panel(p).waitFor({ state: 'detached' });
  await p.waitForFunction(() => document.activeElement?.hasAttribute('data-assistant-launcher'), null, { timeout: 3000 }).catch(() => fail('focus did not return to the launcher'));
  console.log('3. Escape closes the panel and focus goes back to the launcher');

  /* ---------- 4. not sure → the team; handoff banner and what was shared ---------- */
  await launcher.click();
  await p.click('[data-assistant] button[aria-label=More]');
  await p.getByRole('menuitem', { name: 'New conversation' }).click();
  await p.fill('#assistant-input', `zzzz qqqq ${MARK}`);
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-assistant] [data-ask-team]', { timeout: 15000 });
  await p.click('[data-assistant] [data-ask-team]');
  await p.waitForSelector('[data-assistant] [data-handoff]');
  if (!/k\*\*\*@fllare\.test/.test(await p.textContent('[data-handoff]'))) fail('the banner does not say where replies go');
  await p.click('[data-what-shared]');
  const shared = await p.textContent('[data-handoff]');
  if (!/Workspace/.test(shared) || !/Not shared/.test(shared)) fail('"What did we share?" is incomplete: ' + shared);
  if (await p.locator('[data-assistant] [data-talk-to-person]').count()) fail('"Talk to a person" still shown after the handoff');
  await shot(p, 'desktop-light-04-handoff');
  await axe(p, 'handoff (light)');
  const convId = await p.getAttribute('[data-conversation]', 'data-conversation');
  console.log('4. Not sure → "Ask the team" → handed off, with the reply address and what was shared');

  /* ---------- 5. the team replies: in the panel and by email ---------- */
  op = await operatorSession({ opBase: process.env.FLLARE_OPERATOR_URL });
  const q = await op.call('GET', '/op/v1/support/conversations?status=open');
  if (!q.json.conversations.some((c) => c.id === convId)) fail('the conversation is not in the Support queue');
  const det = await op.call('GET', `/op/v1/support/conversations/${convId}`);
  if (det.json.context.workspace?.primaryDomain !== 'fllare.test') fail('no context panel');
  const rep = await op.call('POST', `/op/v1/support/conversations/${convId}/reply`, { body: `Hello Kwame, we are on it (${MARK}).` });
  if (rep.status !== 200) fail('reply: ' + rep.status + JSON.stringify(rep.json));
  const emailStatus = rep.json.messages.find((m) => m.author === 'staff')?.email?.status;
  cleanups.push(() => purgeMail('kwame@fllare.test', MARK));
  await p.waitForSelector(`[data-assistant] [data-message=staff]:has-text("${MARK}")`, { timeout: 20000 });
  await shot(p, 'desktop-light-05-staff-reply');
  if (emailStatus === 'sent') {
    const j = jmapAs('kwame@fllare.test');
    const a = await j.account();
    let found = null;
    for (let i = 0; i < 20 && !found; i++) {
      const [qq, gg] = await j.call([['Email/query', { accountId: a, filter: { text: MARK } }, 'q'], ['Email/get', { accountId: a, '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['subject', 'messageId', 'from'] }, 'g']]);
      found = gg[1].list.find((m) => (m.messageId?.[0] ?? '').startsWith(`support.${convId}.`));
      if (!found) await new Promise((r) => setTimeout(r, 500));
    }
    if (!found) fail('the reply email did not arrive in kwame\'s inbox');
    console.log(`5. The team's reply shows in the panel and arrives by email (Message-ID ${found.messageId[0].replace(/\.[0-9a-f]{16}@/, '.<token>@')})`);
  } else {
    console.log(`5. The team's reply shows in the panel; email status: ${emailStatus} (no support address configured)`);
  }

  // The unread badge after closing and reloading.
  await p.keyboard.press('Escape');
  const rep2 = await op.call('POST', `/op/v1/support/conversations/${convId}/reply`, { body: `A second note (${MARK}).` });
  if (rep2.status !== 200) fail('second reply');
  // Done with the Operator API: amara's two-step sign-in goes off again (the browser signs her in below).
  await op.done(); op = null;
  await p.reload();
  await p.waitForSelector('.mail-list-head h1', { timeout: 20000 });
  await p.waitForFunction(() => /new repl/.test(document.querySelector('header [data-assistant-launcher]')?.getAttribute('aria-label') ?? ''), null, { timeout: 10000 }).catch(() => fail('no unread badge for the team\'s reply'));
  await shot(p, 'desktop-light-06-unread-badge');
  console.log('6. An unseen reply shows as a badge on the launcher');

  /* ---------- 7. transcript and sharing a message ---------- */
  await launcher.click();
  await p.click('[data-assistant] [data-conversation-list] button >> nth=0');
  await p.waitForSelector(`[data-assistant] [data-message=staff]:has-text("A second note")`);
  await p.click('[data-assistant] button[aria-label=More]');
  await p.click('[data-transcript]');
  await p.waitForSelector('[data-assistant-notice]');
  if (!/emailed this conversation|could not be emailed|three transcripts an hour/.test(await p.textContent('[data-assistant-notice]'))) fail('no transcript notice');
  await p.click('[data-assistant-close]');
  await panel(p).waitFor({ state: 'detached' });
  console.log('7. "Email me this conversation" answers with where it went');

  // Share one message: open the newest message in the inbox, More › Share with support.
  let opened = false;
  for (let i = 0; i < 10 && !opened; i++) {
    await p.click('button[aria-label=Refresh]').catch(() => undefined);
    await p.waitForTimeout(800);
    if (await p.locator(`.mail-item:has-text("Compact support")`).count()) { await p.click(`.mail-item:has-text("Compact support") >> nth=0`); opened = true; }
  }
  if (!opened) await p.click('.mail-item >> nth=0');
  await p.waitForSelector('[data-reading] article', { timeout: 10000 });
  await p.click('[data-reading] article button[aria-label=More] >> nth=0');
  await p.click('[data-share-with-support]');
  await p.waitForSelector('[data-assistant] [data-share-consent]');
  await shot(p, 'desktop-light-07-share-consent');
  await p.click('[data-share-confirm]');
  await p.waitForSelector('[data-assistant] [data-share]');
  console.log('8. "Share with support" shows exactly what is sent, then records it');

  /* ---------- 9. dark theme screenshots ---------- */
  await p.click('[data-assistant-close]');
  if (SHOTS) {
    await setTheme(p, true);
    await p.locator('header [data-assistant-launcher]').click();
    await panel(p).waitFor();
    await shot(p, 'desktop-dark-01-home');
    await p.fill('#assistant-input', `How do app passwords work? ${MARK}`);
    await p.keyboard.press('Enter');
    await lastAnswer(p).waitFor({ timeout: 15000 });
    await p.waitForTimeout(300);
    await shot(p, 'desktop-dark-02-answer');
    await axe(p, 'answer (dark)');
    await setTheme(p, false);
  }
  await p.context().close();

  /* ---------- 10. the hook point (stuck hint, setup flow) and an admin's page link ---------- */
  const amara = await browserLogin(browser, 'amara@fllare.test');
  await amara.waitForSelector('.mail-list-head h1', { timeout: 20000 });
  await setTheme(amara, false);
  await amara.evaluate(() => window.dispatchEvent(new CustomEvent('fllare:ask', { detail: { surface: 'domain', step: 'records', errorCode: 'dns_missing' } })));
  await panel(amara).waitFor();
  if (!/Check my DNS records/.test(await amara.textContent('[data-assistant]'))) fail('opening with a domain context did not give domain suggestions');
  await shot(amara, 'desktop-light-08-stuck-to-assistant');
  await amara.click('[data-assistant] [data-suggestion] >> nth=0');
  await amara.waitForSelector('[data-assistant] [data-go=domains]', { timeout: 15000 });
  await shot(amara, 'desktop-light-09-admin-dns-answer');
  await axe(amara, 'admin answer');
  await amara.click('[data-assistant] [data-go=domains]');
  await amara.waitForFunction(() => location.hash.startsWith('#/admin/domains'));
  console.log('9-10. Opening with context (the hook point) gives domain suggestions; an admin gets a button to Admin › Domains');
  await amara.context().close();

  /* ---------- 10b. an anonymous visitor on the signup page: help articles only, no person ---------- */
  const anonCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const an = await anonCtx.newPage();
  await an.goto(`${BASE}/signup`);
  await an.evaluate(() => localStorage.setItem('fllare.theme', 't-light'));
  await an.reload();
  await an.waitForSelector('[data-signup]');
  await an.click('[data-assistant-launcher]');
  await panel(an).waitFor();
  if (await an.locator('[data-assistant] [data-talk-to-person]').count()) fail('an anonymous visitor was offered a person (no address to reply to)');
  await an.fill('#assistant-input', 'I do not have a domain yet, can I still sign up?');
  await an.keyboard.press('Enter');
  await lastAnswer(an).waitFor({ timeout: 15000 });
  if (!(await an.locator('[data-assistant] [data-anon-note]').count())) fail('no note on how to reach a person');
  await shot(an, 'desktop-light-10a-signup-anonymous');
  console.log('10b. Anonymous signup visitors get answers from the help articles, and are told how to reach a person');
  await anonCtx.close();

  /* ---------- 11. a visitor in signup: a new code only on the button ---------- */
  const visitorEmail = `${MARK}@example.test`;
  const start = await fetch(`${BASE}/api/v1/signup/start`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-fllare-request': '1' }, body: JSON.stringify({ name: 'Ada QA', email: visitorEmail, title: 'Founder', phone: '' }) });
  if (start.status !== 201) fail('signup start: ' + start.status + (await start.text()));
  const tok = (await start.json()).token;
  const sh = { 'content-type': 'application/json', 'x-fllare-request': '1', 'x-fllare-signup': tok };
  const put = async (path, body, method = 'PUT') => { const r = await fetch(`${BASE}${path}`, { method, headers: sh, body: JSON.stringify(body) }); if (!r.ok) fail(`${path}: ${r.status} ${await r.text()}`); };
  await put('/api/v1/signup/draft/company', { companyName: 'QA Assist', website: 'example.test', size: '1-9', industry: 'Technology', currentProvider: 'none', plannedMailboxes: 1 });
  await put('/api/v1/signup/draft/domain', { choice: 'email' });
  await put('/api/v1/signup/code', {}, 'POST');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const v = await ctx.newPage();
  await v.goto(`${BASE}/signup`);
  await v.evaluate((t) => { localStorage.setItem('fllare.signup', t); localStorage.setItem('fllare.theme', 't-light') }, tok);
  await v.reload();
  await v.waitForSelector('[data-signup][data-step=verify]');
  await v.click('[data-assistant-launcher]');
  await panel(v).waitFor();
  if (!/code didn/.test(await v.textContent('[data-assistant]'))) fail('no code suggestion on the verify step');
  await shot(v, 'desktop-light-10-signup-visitor');
  if (!DB) fail('set FLLARE_DB to the gateway database so the resend wait can be skipped');
  execFileSync('sqlite3', [DB, `UPDATE signup_drafts SET code_sent_at = code_sent_at - 120 WHERE email = '${visitorEmail}'`]);
  await v.click('[data-assistant] [data-suggestion] >> nth=0');
  await v.waitForSelector('[data-assistant] [data-action=resend_verification][data-action-status=proposed] [data-action-confirm]', { timeout: 15000 });
  const sendsBefore = Number(execFileSync('sqlite3', [DB, `SELECT sends FROM signup_drafts WHERE email = '${visitorEmail}'`]).toString().trim());
  await shot(v, 'desktop-light-11-signup-confirm-card');
  await v.click('[data-assistant] [data-action-confirm]');
  await v.waitForSelector('[data-assistant] [data-action=resend_verification][data-action-status=done]', { timeout: 10000 });
  const sendsAfter = Number(execFileSync('sqlite3', [DB, `SELECT sends FROM signup_drafts WHERE email = '${visitorEmail}'`]).toString().trim());
  if (sendsAfter !== sendsBefore + 1) fail(`expected exactly one new code: ${sendsBefore} → ${sendsAfter}`);
  await shot(v, 'desktop-light-12-signup-code-sent');
  if (SHOTS) {
    await v.evaluate(() => localStorage.setItem('fllare.theme', 't-dark'));
    await v.reload();
    await v.waitForSelector('[data-signup]');
    await v.click('[data-assistant-launcher]');
    await panel(v).waitFor();
    await v.click('[data-assistant] [data-conversation-list] button >> nth=0');
    await v.waitForSelector('[data-assistant] [data-action=resend_verification]');
    await shot(v, 'desktop-dark-03-signup-code-sent');
  }
  console.log('11. A visitor on the confirm step: "My code didn\'t arrive" → a card → one new code, only after the button');
  await ctx.close();

  /* ---------- 12. phone layout ---------- */
  const ph = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const m = await ph.newPage();
  await m.goto(`${BASE}/#/mail`);
  await m.evaluate(() => localStorage.setItem('fllare.theme', 't-light'));
  await m.reload();
  await m.fill('#email', 'kwame@fllare.test'); await m.click('button[type=submit]'); await m.waitForSelector('#password'); await m.fill('#password', 'fllare-dev-1'); await m.click('button[type=submit]');
  await m.waitForSelector('header [data-assistant-launcher]', { timeout: 20000 });
  await m.click('header [data-assistant-launcher]');
  await panel(m).waitFor();
  const box = await panel(m).boundingBox();
  if (!box || box.width < 380 || box.height < 800) fail('the phone panel is not a full-height sheet: ' + JSON.stringify(box));
  await shot(m, 'phone-light-01-home');
  await m.fill('#assistant-input', `How do I import my mail? ${MARK}`);
  await m.click('[data-assistant-send]');
  await lastAnswer(m).waitFor({ timeout: 15000 });
  await shot(m, 'phone-light-02-answer');
  if (SHOTS) {
    await m.evaluate(() => localStorage.setItem('fllare.theme', 't-dark'));
    await m.reload();
    await m.waitForSelector('header [data-assistant-launcher]', { timeout: 20000 });
    await m.click('header [data-assistant-launcher]');
    await panel(m).waitFor();
    await shot(m, 'phone-dark-01-home');
    await m.click('[data-assistant] [data-conversation-list] button >> nth=0');
    await lastAnswer(m).waitFor({ timeout: 10000 });
    await shot(m, 'phone-dark-02-conversation');
    await m.evaluate(() => localStorage.setItem('fllare.theme', 't-light'));
  }
  console.log('12. Phone: the panel is a full-height sheet');
  await ph.close();

  console.log('\nAll support e2e checks passed.');
} finally {
  for (const c of cleanups) { try { const n = await c(); if (n) console.log(`cleanup: removed ${n} test email(s)`); } catch (e) { console.log('cleanup failed: ' + e.message); } }
  if (op) { try { await op.done(); console.log('cleanup: amara\'s two-step sign-in is off again'); } catch (e) { console.log('cleanup (two-step) failed: ' + e.message); } }
  await browser.close();
}
