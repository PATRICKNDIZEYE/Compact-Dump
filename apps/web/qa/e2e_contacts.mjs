// Contacts e2e (kwame; the only outside party is amara, a real account on the same server):
// create with validation and a duplicate warning, inline edit, record (note, group, phone), saved views,
// duplicate merge, CSV import with column mapping, vCard export, Meet (real invite to amara), delete with undo.
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { seeded } from './consent_seed.mjs';

const BASE = process.env.BASE ?? (process.env.FLLARE_URL ? process.env.FLLARE_URL.replace(/\/?$/, '/') : 'http://127.0.0.1:4000/');
const STALWART = 'http://127.0.0.1:8081/jmap';
const AUTH = 'Basic ' + Buffer.from('kwame@fllare.test:fllare-dev-1').toString('base64');
const jmap = async (calls, using, auth = AUTH) => (await (await fetch(STALWART, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', ...using], methodCalls: calls }) })).json()).methodResponses;
const CT = 'urn:ietf:params:jmap:contacts', CAL = 'urn:ietf:params:jmap:calendars';
const stamp = Date.now().toString(36);
let meetSent = false;

const b = await chromium.launch({ channel: 'chrome' });
const ctx = await seeded(b, { viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
p.on('dialog', (d) => d.accept()); // window.confirm when discarding a drafted message
process.on('unhandledRejection', (e) => { console.error('FAIL (script):', e.message.split('\n')[0]); cleanup().finally(() => process.exit(1)); });
const fail = async (m) => { console.error('FAIL:', m); await p.screenshot({ path: '/tmp/e2e_contacts_fail.png' }).catch(() => {}); await cleanup(); await b.close(); process.exit(1); };
async function cleanup() {
  try {
    const [q] = await jmap([['ContactCard/query', { accountId: 'd' }, 'q'], ['ContactCard/get', { accountId: 'd', '#ids': { resultOf: 'q', name: 'ContactCard/query', path: '/ids' }, properties: ['name'] }, 'g']], [CT]).then((r) => [r[1][1].list]);
    const ids = q.filter((c) => (c.name?.full ?? '').includes(stamp)).map((c) => c.id);
    if (ids.length) await jmap([['ContactCard/set', { accountId: 'd', destroy: ids }, 's']], [CT]);
    const ev = await jmap([['CalendarEvent/query', { accountId: 'd' }, 'q'], ['CalendarEvent/get', { accountId: 'd', '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' }, properties: ['title'] }, 'g']], [CAL]);
    const eids = ev[1][1].list.filter((e) => (e.title ?? '').includes(stamp)).map((e) => e.id);
    if (eids.length) await jmap([['CalendarEvent/set', { accountId: 'd', destroy: eids }, 's']], [CAL]);
    // The invitation also created the event in amara's calendar (account 'c').
    const AMARA = 'Basic ' + Buffer.from('amara@fllare.test:fllare-dev-1').toString('base64');
    let aids = [];
    for (let i = 0; i < 10 && !aids.length; i++) { // the invitation is delivered a moment after it is sent
      const av = await jmap([['CalendarEvent/query', { accountId: 'c' }, 'q'], ['CalendarEvent/get', { accountId: 'c', '#ids': { resultOf: 'q', name: 'CalendarEvent/query', path: '/ids' }, properties: ['title'] }, 'g']], [CAL], AMARA);
      aids = av[1][1].list.filter((e) => (e.title ?? '').includes(stamp)).map((e) => e.id);
      if (!aids.length && meetSent) await new Promise((r) => setTimeout(r, 1000)); else break;
    }
    if (aids.length) await jmap([['CalendarEvent/set', { accountId: 'c', destroy: aids }, 's']], [CAL], AMARA);
    await jmap([['Core/echo', {}, 'e']], []);
  } catch (e) { console.error('cleanup failed', e.message); }
}
const row = (t) => p.locator('[data-contact-row]', { hasText: t });
const search = async (t) => { await p.fill('[aria-label="Search contacts"]', t); await p.waitForTimeout(150); };
const openContacts = async () => {
  await p.locator('button[aria-label="Contacts"]').first().waitFor({ timeout: 30000 }).catch(() => fail('no Contacts rail button'));
  await p.locator('button[aria-label="Contacts"]').first().click();
  await p.waitForSelector('[aria-label="Search contacts"]', { timeout: 10000 }).catch(() => fail('contacts app did not open'));
  await p.waitForSelector('[data-contact-row], [data-empty]', { timeout: 15000 }).catch(() => fail('contacts did not load'));
};
const drawerCreate = async (o, another = false) => {
  await p.locator('#cf-email').fill(o.email ?? '');
  if (o.dup) await p.locator('text=already belongs to').waitFor({ timeout: 3000 }).catch(() => fail('duplicate email gave no warning'));
  await p.locator('#cf-first').fill(o.first ?? ''); await p.locator('#cf-last').fill(o.last ?? '');
  if (o.company) await p.locator('#cf-company').fill(o.company);
  if (o.title) await p.locator('#cf-title').fill(o.title);
  if (o.phone) await p.locator('#cf-phone').fill(o.phone);
  await p.getByRole('button', { name: another ? 'Create and add another' : 'Create', exact: true }).click();
};

await p.goto(BASE);
await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]');
await openContacts();
console.log('1. Contacts opens from the rail');

// 2. validation
const email = `ines.${stamp}@example.com`, name = `Ines ${stamp}`;
await p.getByRole('button', { name: /^New contact/ }).first().click();
await p.waitForSelector('[data-contact-drawer]');
await p.getByRole('button', { name: 'Create', exact: true }).click();
await p.waitForSelector('#cf-name-error', { timeout: 3000 }).catch(() => fail('empty form showed no error'));
await p.locator('#cf-email').fill('not-an-email'); await p.getByRole('button', { name: 'Create', exact: true }).click();
await p.waitForSelector('#cf-email-error', { timeout: 3000 }).catch(() => fail('bad email showed no error'));
console.log('2. Validation shows inline');

await drawerCreate({ email, first: 'Ines', last: stamp, company: `Acme ${stamp}`, title: 'Head of Finance', phone: '+250 788 000 111' });
await p.waitForSelector('[data-contact-drawer]', { state: 'detached', timeout: 10000 }).catch(() => fail('create did not close the drawer'));
await search(stamp);
await row(name).waitFor({ timeout: 8000 }).catch(() => fail('new contact not listed'));
console.log('3. Contact created and searchable');

// 4. inline edit (double-click a cell)
await row(name).locator('text=Head of Finance').dblclick();
await p.locator('input[aria-label="Edit value"]').fill('CFO'); await p.keyboard.press('Enter');
await row(name).locator('text=CFO').waitFor({ timeout: 6000 }).catch(() => fail('inline edit did not show'));
console.log('4. Inline edit saved');

// 5. record: note, group, phone edit; persists after reload
await row(name).getByRole('button', { name: `Open ${name}` }).click();
await p.waitForSelector('[data-record]');
if ((await p.textContent('.contact-name'))?.trim() !== name) await fail('record shows wrong name');
await p.getByRole('button', { name: 'Note', exact: true }).click();
await p.fill('textarea[aria-label="Note"]', `Met at the offsite ${stamp}`);
await p.getByRole('button', { name: 'Save note' }).click();
await p.locator('li', { hasText: `Met at the offsite ${stamp}` }).waitFor({ timeout: 8000 }).catch(() => fail('note not shown'));
await p.getByRole('button', { name: '+ Add group' }).click();
await p.fill('input[aria-label="Group name"]', `Board ${stamp}`); await p.keyboard.press('Enter');
await p.locator(`text=Board ${stamp}`).first().waitFor({ timeout: 8000 }).catch(() => fail('group not added'));
await p.getByRole('button', { name: /^Phone: .*Edit/ }).first().click();
await p.locator('input[aria-label="Phone"]').fill('+250 788 999 222'); await p.keyboard.press('Enter');
await p.getByRole('button', { name: /\+250 788 999 222/ }).first().waitFor({ timeout: 8000 }).catch(() => fail('phone edit not shown'));
await p.reload(); await openContacts(); await search(stamp);
await row(name).getByRole('button', { name: `Open ${name}` }).click();
await p.locator('li', { hasText: `Met at the offsite ${stamp}` }).waitFor({ timeout: 10000 }).catch(() => fail('note lost after reload'));
await p.locator(`text=Board ${stamp}`).first().waitFor({ timeout: 5000 }).catch(() => fail('group lost after reload'));
console.log('5. Note, group and phone persist after reload (saved in Stalwart)');

// 6. email action opens the composer addressed to them
await p.getByRole('button', { name: 'Email', exact: true }).first().click();
await p.waitForSelector('[aria-label="Subject"], #subject', { timeout: 8000 }).catch(() => fail('Email action did not open the composer'));
await p.getByRole('button', { name: 'Discard' }).click();
await p.waitForSelector('#subject', { state: 'detached', timeout: 5000 }).catch(() => fail('composer did not close'));

// 7. Meet: calendar editor with them as a guest; save sends a real invite (amara is the only real guest)
// A second contact is amara, so the invitation goes to a real account on this server.
await p.locator('[data-record] header button:has-text("Contacts"), header:has-text("Contacts") button:has-text("Contacts")').first().click();
await search('amara');
await row('Amara').getByRole('button', { name: /^Open Amara/ }).click();
await p.waitForSelector('[data-record]');
await p.getByRole('button', { name: 'Meet', exact: true }).click();
const title = p.getByRole('dialog').locator('input').first();
await title.waitFor({ timeout: 15000 }).catch(() => fail('Meet did not open the event editor'));
await title.fill(`Sync with Amara ${stamp}`);
if (!(await p.getByRole('dialog').textContent()).includes('amara@fllare.test')) await fail('Meet editor does not have amara as a guest');
await p.getByRole('dialog').getByRole('button', { name: /^(Save|Send|Create)/ }).last().click();
meetSent = true;
await p.getByRole('dialog').waitFor({ state: 'detached', timeout: 15000 }).catch(() => fail('Meet did not save'));
console.log('6. Email opens the composer; Meet saves a real invitation to amara');
await p.locator('[data-record] header button:has-text("Contacts"), header:has-text("Contacts") button:has-text("Contacts")').first().click();

// 8. duplicates -> Needs review -> merge
await search('');
await p.getByRole('button', { name: /^New contact/ }).first().click();
await drawerCreate({ email, first: 'Ines', last: stamp, phone: '+250 700 111 000', dup: true });
await p.waitForSelector('[data-contact-drawer]', { state: 'detached', timeout: 10000 });
await search(stamp);
await p.waitForFunction((n) => document.querySelectorAll('[data-contact-row]').length === n, 2, { timeout: 8000 }).catch(() => fail('expected two rows for the duplicate'));
await p.getByRole('button', { name: /^Needs review/ }).click();
await p.locator('[data-review-group]', { hasText: stamp }).waitFor({ timeout: 8000 }).catch(() => fail('duplicate not listed in Needs review'));
await p.locator('[data-review-group]', { hasText: stamp }).getByRole('button', { name: 'Review and merge' }).click();
await p.waitForSelector('[data-merge]');
await p.getByRole('button', { name: /^Merge 2 contacts/ }).click();
await p.waitForSelector('[data-merge]', { state: 'detached', timeout: 10000 }).catch(() => fail('merge did not finish'));
await p.getByRole('button', { name: /^All contacts/ }).click(); await search(stamp);
await p.waitForFunction((n) => document.querySelectorAll('[data-contact-row]').length === n, 1, { timeout: 8000 }).catch(() => fail('merge left more than one contact'));
await row(name).getByRole('button', { name: `Open ${name}` }).click();
await p.waitForSelector('[data-record]');
for (const ph of ['+250 788 999 222', '+250 700 111 000']) await p.getByRole('button', { name: new RegExp(ph.replace(/\+/g, '\\+')) }).first().waitFor({ timeout: 4000 }).catch(() => fail('merged contact lost the phone ' + ph));
await p.locator('[data-record] header button:has-text("Contacts")').first().click();
console.log('7. Duplicate found in Needs review and merged (phones combined)');

// 9. CSV import with mapping, a duplicate and an invalid row
const csv = `Given,Family,Mail address,Org\nZoe,${stamp},zoe.${stamp}@example.com,Zed ${stamp}\nIna,${stamp},${email},Dup\nBad,${stamp},nope,X\n`;
await p.getByRole('button', { name: 'Import contacts' }).click();
await p.waitForSelector('[data-import]');
await p.setInputFiles('input[aria-label="Contacts file"]', { name: 'people.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
await p.waitForSelector('table[aria-label="Column mapping"]');
const sel = (h) => p.getByRole('combobox', { name: `Import ${h} as` });
for (const [h, to] of [['Given', 'First name'], ['Family', 'Last name'], ['Mail address', 'Email'], ['Org', 'Company']]) {
  await sel(h).click(); await p.getByRole('option', { name: to, exact: true }).click();
}
await p.getByRole('button', { name: 'Review' }).click();
await p.locator('[data-import-ready]').waitFor();
if ((await p.textContent('[data-import-ready]')) !== '1') await fail('expected 1 contact ready (1 duplicate, 1 invalid): ' + await p.textContent('[data-import-ready]'));
await p.getByRole('button', { name: /^Import 1 contact/ }).click();
await p.locator('[data-import-done]').waitFor({ timeout: 15000 }).catch(() => fail('import did not finish'));
await p.getByRole('button', { name: 'Done' }).click();
await search(`Zoe ${stamp}`); await row(`Zoe ${stamp}`).waitFor({ timeout: 8000 }).catch(() => fail('imported contact not listed'));
console.log('8. CSV import: column mapping, duplicate and invalid rows skipped, one imported');

// 10. vCard export
await search(stamp);
const [dl] = await Promise.all([p.waitForEvent('download'), (async () => { await p.getByRole('button', { name: 'Export contacts' }).click(); await p.getByRole('menuitem', { name: /vCard/ }).click(); })()]);
const vcf = readFileSync(await dl.path(), 'utf8');
if (!vcf.includes('BEGIN:VCARD') || !vcf.includes(`FN:${name}`)) await fail('vCard export is missing the contact');
console.log('9. vCard export downloads real cards');

// 11. filters and saved views
await p.getByRole('button', { name: /^Filter/ }).click();
await p.getByRole('button', { name: 'Add filter' }).click();
await p.getByRole('combobox', { name: 'Filter field' }).click(); await p.getByRole('option', { name: 'Name', exact: true }).click();
await p.locator('input[aria-label="Filter value"]').fill(`Zoe ${stamp}`);
await p.keyboard.press('Escape');
await search('');
await p.waitForFunction(() => document.querySelectorAll('[data-contact-row]').length === 1, null, { timeout: 5000 }).catch(() => fail('filter did not narrow the list'));
await p.getByRole('button', { name: 'Save view' }).click();
await p.fill('#view-name', `Zoe view ${stamp}`); await p.getByRole('button', { name: 'Save', exact: true }).click();
await p.locator('nav[aria-label="Contacts"]').getByText(`Zoe view ${stamp}`).waitFor({ timeout: 5000 }).catch(() => fail('saved view not in the sidebar'));
await p.waitForTimeout(1500); // preferences sync is debounced
await p.reload(); await openContacts();
await p.locator('nav[aria-label="Contacts"]').getByText(`Zoe view ${stamp}`).waitFor({ timeout: 8000 }).catch(() => fail('saved view lost after reload'));
await p.locator('nav[aria-label="Contacts"]').getByText(`Zoe view ${stamp}`).click();
await p.waitForFunction(() => document.querySelectorAll('[data-contact-row]').length === 1, null, { timeout: 5000 }).catch(() => fail('saved view did not apply its filter'));
// remove the view again so the account stays clean
await p.getByRole('button', { name: `Delete view Zoe view ${stamp}` }).click({ force: true });
console.log('10. Filter, saved view in the sidebar, survives reload');

// 12. delete with undo
await p.getByRole('button', { name: /^All contacts/ }).click(); await search(`Zoe ${stamp}`);
await row(`Zoe ${stamp}`).locator('[role=checkbox]').click();
await p.getByRole('toolbar', { name: 'Bulk actions' }).getByRole('button', { name: 'Delete' }).click();
await p.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
await row(`Zoe ${stamp}`).waitFor({ state: 'detached', timeout: 8000 }).catch(() => fail('delete did not remove the row'));
await p.getByRole('button', { name: /Undo/ }).click();
await row(`Zoe ${stamp}`).waitFor({ timeout: 10000 }).catch(() => fail('undo did not bring the contact back'));
console.log('11. Delete removes the contact and Undo restores it');

await cleanup();
await b.close(); console.log('PASS');
