// Rich-text send (bold arrives as <strong>/<b>, plain-text alternative, inline cid image) and the in-app PDF viewer.
import { chromium } from '@playwright/test';
import { makePdf, makeXlsx, PNG } from './files_fixture.mjs';
import { seeded } from './consent_seed.mjs';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const subject = `Rich e2e ${Date.now()}`;
const fail = (m) => { console.error('FAIL:', m); process.exit(1); };
const browser = await chromium.launch({ channel: 'chrome' });
async function login(user) {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', user); await page.click('button[type=submit]'); await page.waitForSelector('#password');
  await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1');
  return page;
}
const auth = 'Basic ' + Buffer.from('kwame@fllare.test:fllare-dev-1').toString('base64');
const jmap = async (calls) => (await (await fetch(BASE + '/jmap/', { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail'], methodCalls: calls }) })).json()).methodResponses;
const acct = (await (await fetch(BASE + '/jmap/session', { headers: { Authorization: auth } })).json()).primaryAccounts['urn:ietf:params:jmap:mail'];

// 1. Amara writes a rich message with bold text, a list, an inline image and a PDF + XLSX attachment.
const a = await login('amara@fllare.test');
await a.keyboard.press('c');
await a.waitForSelector('.sheet-body');
await a.fill('.sheet-row input >> nth=0', 'kwame@fllare.test');
await a.fill('.sheet-row input >> nth=1', subject);
await a.locator('.sheet-body p').first().click();
await a.keyboard.press(`${MOD}+b`);
await a.keyboard.type('Bold headline');
await a.keyboard.press(`${MOD}+b`);
await a.keyboard.type(' and then plain words.');
await a.keyboard.press('Enter');
await a.click('button[aria-label="Bulleted list"]');
await a.waitForSelector('button[aria-label="Bulleted list"][aria-pressed=true]');
await a.keyboard.type('first point');
await a.keyboard.press('Enter');
await a.keyboard.type('second point');
await a.setInputFiles('[role=toolbar] input[type=file]', { name: 'dot.png', mimeType: 'image/png', buffer: PNG });
await a.waitForSelector('.sheet-body img', { timeout: 15000 }).catch(() => fail('inline image not inserted'));
await a.setInputFiles('.sheet input[type=file] >> nth=-1', [
  { name: 'Compact-brief.pdf', mimeType: 'application/pdf', buffer: makePdf() },
  { name: 'revenue.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: makeXlsx() },
]);
await a.waitForFunction(() => document.querySelectorAll('.sheet-files li.done').length === 2, null, { timeout: 15000 }).catch(() => fail('attachments did not upload'));
console.log('1. Composed: bold, list, inline image, PDF and XLSX attached');
await a.click('.sheet .send-btn');
await a.waitForSelector('[data-sonner-toast]:has-text("Message sent")', { timeout: 25000 }).catch(async () => fail('no "Message sent" toast; toasts: ' + JSON.stringify(await a.locator('[data-sonner-toast]').allInnerTexts()) + ' error: ' + JSON.stringify(await a.locator('.sheet-error').allInnerTexts())));

// 2. The wire format: multipart/alternative with HTML + plain text, and an inline cid part.
let email;
for (let i = 0; i < 20 && !email; i++) {
  const [q] = await jmap([['Email/query', { accountId: acct, filter: { subject } }, '0']]);
  const id = q[1].ids?.[0];
  if (id) {
    const [g] = await jmap([['Email/get', { accountId: acct, ids: [id], properties: ['bodyStructure', 'bodyValues', 'textBody', 'htmlBody', 'attachments'], fetchAllBodyValues: true }, '1']]);
    email = g[1].list[0];
  } else await new Promise((r) => setTimeout(r, 1000));
}
if (!email) fail('Kwame did not receive the rich message');
const html = email.htmlBody.map((p) => email.bodyValues[p.partId]?.value ?? '').join('');
const text = email.textBody.map((p) => email.bodyValues[p.partId]?.value ?? '').join('');
if (!/<(strong|b)>\s*Bold headline\s*<\/(strong|b)>/.test(html)) fail('bold text is not <b>/<strong> in the received HTML: ' + html.slice(0, 300));
if (!/<li>/.test(html)) fail('list missing from HTML: ' + html);
if (/<|>/.test(text.replace(/^>.*$/gm, ''))) fail('plain-text alternative contains markup: ' + text);
if (!text.includes('Bold headline and then plain words.') || !text.includes('- first point')) fail('plain-text alternative is wrong: ' + JSON.stringify(text));
const all = JSON.stringify(email.bodyStructure);
if (!all.includes('multipart/alternative')) fail('not multipart/alternative: ' + all.slice(0, 400));
const inline = email.attachments.find((x) => x.cid);
if (!inline || inline.disposition !== 'inline') fail('no inline cid part: ' + JSON.stringify(email.attachments));
if (!html.includes(`cid:${inline.cid}`)) fail('HTML does not reference the cid');
console.log('2. Received multipart/alternative: <strong> in HTML, clean plain text, inline cid image');

// 3. Kwame reads it: inline image renders, PDF chip has a thumbnail, the viewer opens the PDF and the XLSX.
const k = await login('kwame@fllare.test');
let row;
for (let i = 0; i < 10; i++) { row = k.locator('.mail-item', { hasText: subject }); if (await row.count()) break; await k.click('button[aria-label=Refresh]'); await k.waitForTimeout(1000); }
await row.first().click();
await k.waitForSelector(`.mail-subject:has-text("${subject}")`);
const frame = k.frameLocator('iframe[title="Message content"]').first();
await frame.locator('strong, b').first().waitFor({ timeout: 8000 }).catch(() => fail('bold not rendered in the reader'));
await k.waitForFunction(() => { const d = document.querySelector('iframe[title="Message content"]')?.contentDocument; const i = d?.querySelector('img'); return i && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(async () => fail('inline image did not render in the reader: ' + await k.evaluate(() => document.querySelector('iframe[title="Message content"]')?.contentDocument?.body.innerHTML.slice(0, 600))));
console.log('3. Reader shows bold text and the inline image');
await k.waitForSelector('.mail-files li:has-text("Compact-brief.pdf") img[src^="data:"]', { timeout: 15000 }).catch(() => fail('no PDF thumbnail on the attachment chip'));
console.log('3a. PDF attachment chip has a first-page thumbnail');
await k.click('button[aria-label="Preview Compact-brief.pdf"]');
await k.waitForSelector('[data-viewer] canvas[aria-label^="Page 1 of 1"][data-painted="1"]', { timeout: 15000 }).catch(() => fail('PDF viewer did not open'));
const painted = await k.evaluate(() => { const c = document.querySelector('[data-viewer] canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 100) dark++; return dark; });
if (painted < 50) fail('PDF page rendered blank');
console.log('4. PDF viewer opened and rendered page 1');
await k.keyboard.press('Shift+ArrowRight');
await k.waitForSelector('[data-viewer] table.sheet-view', { timeout: 15000 }).catch(() => fail('XLSX not shown after Shift+→'));
if (!(await k.locator('[data-viewer] td:has-text("South")').count())) fail('XLSX cells missing');
await k.click('[data-viewer] [role=tab]:has-text("Targets")');
await k.waitForSelector('[data-viewer] td:has-text("Renewals")');
console.log('5. XLSX viewer shows cells and switches sheets');
await k.keyboard.press('Escape');
await k.waitForSelector('[data-viewer]', { state: 'detached' });
await browser.close();
console.log('PASS');
