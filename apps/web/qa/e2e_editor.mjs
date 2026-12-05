// Signature per identity, templates (`;` picker + manager + prefs), a rich reply with folded quote, and the notification centre.
import { chromium } from '@playwright/test';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
// A failing run still puts the signature and templates back (it used to leave "Kwame Mensah <stamp>" behind).
const fail = async (m) => {
  console.error('FAIL:', m);
  await restore().catch(() => undefined);
  await page.evaluate(() => fetch('/api/v1/prefs/mail.templates', { method: 'PUT', credentials: 'include', headers: { 'content-type': 'application/json', 'x-fllare-request': '1' }, body: '[]' })).catch(() => undefined);
  process.exit(1);
};
const auth = 'Basic ' + Buffer.from('kwame@fllare.test:fllare-dev-1').toString('base64');
const U = ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail', 'urn:ietf:params:jmap:submission'];
const jmap = async (calls) => (await (await fetch(BASE + '/jmap/', { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ using: U, methodCalls: calls }) })).json()).methodResponses;
const acct = (await (await fetch(BASE + '/jmap/session', { headers: { Authorization: auth } })).json()).primaryAccounts['urn:ietf:params:jmap:mail'];
const [ids] = await jmap([['Identity/get', { accountId: acct }, 'i']]);
const identity = ids[1].list[0];
const original = { htmlSignature: identity.htmlSignature ?? '', textSignature: identity.textSignature ?? '' };
const restore = () => jmap([['Identity/set', { accountId: acct, update: { [identity.id]: original } }, 'u']]);

const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })));
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept().catch(() => undefined)); // "Discard this message?"
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(BASE + '/#/mail');
await page.fill('#email', 'kwame@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password');
await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
await page.waitForSelector('.mail-list-head h1');
const stamp = Date.now();
try {
  // 1. Signature editor on the identity
  await page.keyboard.press('c'); await page.waitForSelector('.sheet-body');
  await page.click('.sheet button[aria-label="More options"]');
  await page.click('[role=menuitem]:has-text("Edit signature")');
  await page.waitForSelector('[data-slot=dialog-content] [aria-label=Signature]');
  await page.click('[data-slot=dialog-content] [aria-label=Signature]');
  await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.press('Backspace');
  await page.keyboard.press('ControlOrMeta+b'); await page.keyboard.type(`Kwame Mensah ${stamp}`); await page.keyboard.press('ControlOrMeta+b');
  await page.keyboard.press('Enter'); await page.keyboard.type('Head of Sales');
  await page.click('[data-slot=dialog-content] button:has-text("Save signature")');
  await page.waitForSelector('[data-slot=dialog-content]', { state: 'detached' });
  const [after] = await jmap([['Identity/get', { accountId: acct, ids: [identity.id] }, 'i']]);
  const got = after[1].list[0];
  if (!/<(b|strong)>Kwame Mensah/.test(got.htmlSignature)) fail('htmlSignature not stored: ' + got.htmlSignature);
  if (!got.textSignature.includes(`Kwame Mensah ${stamp}`) || got.textSignature.includes('<')) fail('textSignature wrong: ' + got.textSignature);
  console.log('1. Signature saved to the identity (htmlSignature + generated textSignature)');
  await page.keyboard.press('Escape'); await page.click('.sheet-head button[aria-label=Close]').catch(() => undefined);
  await page.waitForSelector('.sheet', { state: 'detached' }).catch(() => undefined);
  await page.keyboard.press('c'); await page.waitForSelector(`.sheet-body :text("Kwame Mensah ${stamp}")`, { timeout: 8000 }).catch(() => fail('signature not inserted into a new message'));
  console.log('2. New message gets the signature automatically');

  // 3. Templates: manager, persistence in prefs, `;` picker with variables
  await page.click('.sheet button[aria-label="More options"]');
  await page.click('[role=menuitem]:has-text("Manage templates")');
  await page.click('[data-slot=dialog-content] button:has-text("New template")');
  await page.fill('[data-slot=dialog-content] [aria-label="Template name"]', 'Follow-up');
  await page.fill('[data-slot=dialog-content] [aria-label="Template text"]', 'Hi {first_name} at {company},\n\nThanks for today.\n\n{my_name}');
  await page.click('[data-slot=dialog-content] button:has-text("Save")');
  await page.waitForSelector('[data-slot=dialog-content]', { state: 'detached' });
  const prefs = await page.evaluate(async () => (await fetch('/api/v1/prefs', { credentials: 'include' })).status === 200 ? await (await fetch('/api/v1/prefs', { credentials: 'include' })).json() : null);
  if (prefs && !JSON.stringify(prefs['mail.templates'] ?? '').includes('Follow-up')) fail('template not in prefs: ' + JSON.stringify(prefs));
  console.log(`3. Template saved (${prefs ? 'stored in /api/v1/prefs' : 'prefs API unavailable, kept in memory'})`);
  await page.fill('.sheet-row input >> nth=0', 'ana.diaz@acme.test');
  await page.keyboard.press('Enter');
  await page.locator('.sheet-body p').first().click();
  await page.keyboard.type(';');
  await page.waitForSelector('[cmdk-input]');
  await page.keyboard.type('follow');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.sheet-body :text("Hi Ana at Acme,")', { timeout: 5000 }).catch(async () => fail('template not inserted with variables: ' + await page.innerText('.sheet-body')));
  if (!(await page.innerText('.sheet-body')).includes('Kwame')) fail('{my_name} not filled');
  console.log('4. ";" opens the template picker; variables filled from recipient and identity');
  await page.click('.sheet-head button[aria-label=Close]');
  await page.waitForSelector('.sheet', { state: 'detached' });

  // 5. Rich reply: signature, folded quote, quote sent in both parts
  const row = page.locator('.mail-item', { hasText: 'Rich e2e' }).first();
  if (!(await row.count())) { console.log('   (no "Rich e2e" message in the inbox: run qa/e2e_rich.mjs first; skipping the reply step)'); }
  else {
    await row.click(); await page.waitForSelector('.mail-subject');
    await page.keyboard.press('r'); await page.waitForSelector('.reply-box .reply-body');
    await page.waitForSelector(`.reply-body :text("Kwame Mensah ${stamp}")`, { timeout: 8000 }).catch(() => fail('signature missing in the reply'));
    // Regression: a reply holding only the signature and quote is empty; closing it must not ask to discard.
    await page.waitForTimeout(500);
    let asked = 0; const onDialog = () => { asked++; }; page.on('dialog', onDialog);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.reply-box', { state: 'detached', timeout: 5000 }).catch(() => fail('an untouched reply did not close on Escape'));
    await page.waitForTimeout(300); page.off('dialog', onDialog);
    if (asked) fail('closing an untouched reply asked "Discard this reply?"');
    await page.keyboard.press('r'); await page.waitForSelector('.reply-box .reply-body');
    await page.waitForSelector(`.reply-body :text("Kwame Mensah ${stamp}")`, { timeout: 8000 }).catch(() => fail('signature missing in the reopened reply'));
    await page.locator('.reply-body p').first().click();
    await page.keyboard.type(`Reply text ${stamp}`);
    await page.click('.reply-box button[aria-label="Show quoted text"]');
    await page.waitForSelector('.reply-box .quoted-history :text("Bold headline")');
    await page.click('.reply-box .send-btn');
    await page.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 25000 });
    let sent;
    for (let i = 0; i < 15 && !sent; i++) {
      const [q] = await jmap([['Email/query', { accountId: acct, filter: { text: `Reply text ${stamp}` } }, 'q']]);
      if (q[1].ids?.length) { const [g] = await jmap([['Email/get', { accountId: acct, ids: [q[1].ids[0]], properties: ['bodyValues', 'textBody', 'htmlBody'], fetchAllBodyValues: true }, 'g']]); sent = g[1].list[0]; }
      else await new Promise((r) => setTimeout(r, 1000));
    }
    if (!sent) fail('reply not found');
    const t = sent.textBody.map((p) => sent.bodyValues[p.partId].value).join('');
    const h = sent.htmlBody.map((p) => sent.bodyValues[p.partId].value).join('');
    if (!/wrote:\n> /.test(t)) fail('plain-text quote missing: ' + t);
    if (!/<blockquote>/.test(h) || !h.includes('Bold headline')) fail('HTML quote missing: ' + h);
    if (!t.includes(`Kwame Mensah ${stamp}`)) fail('signature missing from sent reply');
    console.log('5. Reply: signature added, quote folded under ⋯, sent as HTML blockquote and "> " text');
  }

  // 6. Notification centre: a fresh message from a person arrives, the bell counts it, Mark all read clears it.
  const aAuth = 'Basic ' + Buffer.from('amara@fllare.test:fllare-dev-1').toString('base64');
  const aj = async (calls) => (await (await fetch(BASE + '/jmap/', { method: 'POST', headers: { Authorization: aAuth, 'Content-Type': 'application/json' }, body: JSON.stringify({ using: U, methodCalls: calls }) })).json()).methodResponses;
  const aAcct = (await (await fetch(BASE + '/jmap/session', { headers: { Authorization: aAuth } })).json()).primaryAccounts['urn:ietf:params:jmap:mail'];
  const [mb, idn] = await aj([['Mailbox/get', { accountId: aAcct }, '0'], ['Identity/get', { accountId: aAcct }, '1']]);
  const box = (r) => mb[1].list.find((m) => m.role === r).id;
  await aj([['Email/set', { accountId: aAcct, create: { d: { mailboxIds: { [box('drafts')]: true }, keywords: { $draft: true }, from: [{ email: 'amara@fllare.test', name: 'Amara Okafor' }], to: [{ email: 'kwame@fllare.test' }], subject: `Bell check ${stamp}`, bodyValues: { b: { value: 'Ping.' } }, textBody: [{ partId: 'b', type: 'text/plain' }] } } }, 'a'],
    ['EmailSubmission/set', { accountId: aAcct, create: { s: { identityId: idn[1].list[0].id, emailId: '#d' } }, onSuccessUpdateEmail: { '#s': { [`mailboxIds/${box('drafts')}`]: null, [`mailboxIds/${box('sent')}`]: true, 'keywords/$draft': null } } }, 'b']]);
  await page.waitForFunction(() => /new/.test(document.querySelector('button[data-bell]')?.getAttribute('aria-label') ?? ''), null, { timeout: 75000 }).catch(() => fail('bell did not show the new message'));
  const label = await page.getAttribute('button[data-bell]', 'aria-label');
  await page.click('button[data-bell]');
  await page.waitForSelector('[aria-label=Notifications] button[data-note]', { timeout: 10000 }).catch(() => fail('notification centre is empty (label: ' + label + ')'));
  const n = await page.locator('[aria-label=Notifications] button[data-note]').count();
  if (!(await page.locator('[aria-label=Notifications] section[aria-label=Today], [aria-label=Notifications] section[aria-label=Earlier]').count())) fail('no Today/Earlier groups');
  await page.click('button:has-text("Mark all read")');
  await page.waitForFunction(() => !document.querySelector('[aria-label=Notifications] button[data-unread]'), null, { timeout: 5000 }).catch(() => fail('items still unread after Mark all read'));
  await page.keyboard.press('Escape');
  const after2 = await page.getAttribute('button[data-bell]', 'aria-label');
  if (/new/.test(after2)) fail('badge still shows after mark all read: ' + after2);
  console.log(`6. Notification centre: ${n} item(s) grouped, mark all read clears the badge ("${label}" -> "${after2}")`);
  const seen = await page.evaluate(async () => { const r = await fetch('/api/v1/prefs', { credentials: 'include' }); return r.ok ? (await r.json())['notifications.seen'] : null; });
  console.log(`   read state ${seen ? 'stored in prefs notifications.seen' : 'kept in memory (prefs API unavailable)'}`);

  // 7. Help sheet and What's new
  await page.click('button[aria-label=Help]');
  await page.waitForSelector('[role=dialog] :text("Getting started")');
  if (!(await page.locator('[role=dialog] a[href="mailto:support@runcompact.com"]').count())) fail('no support link');
  if (!(await page.locator('[role=dialog] kbd').count())) fail('no shortcuts');
  await page.click('[role=dialog] button:has-text("What’s new")');
  await page.waitForSelector('[role=dialog] :text("Write better, read anything")');
  console.log('7. Help sheet (checklist, shortcuts, support link) and What’s new open');
} finally {
  await restore();
  await page.evaluate(() => fetch('/api/v1/prefs/mail.templates', { method: 'PUT', credentials: 'include', headers: { 'content-type': 'application/json', 'x-fllare-request': '1' }, body: '[]' })).catch(() => undefined);
}
await browser.close();
console.log('PASS');
