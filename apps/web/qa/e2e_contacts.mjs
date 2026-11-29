// Contacts e2e: open app → validation → create → search → open → edit company → persists after reload → delete.
import { chromium } from '@playwright/test';
const BASE = process.env.BASE ?? 'http://127.0.0.1:4000/';
const SKIP_LOGIN = process.env.SKIP_LOGIN === '1'; // for a dev harness that is already signed in
const fail = async (m) => { console.error('FAIL:', m); await p.screenshot({ path: '/tmp/e2e_contacts_fail.png' }).catch(() => {}); process.exit(1); };
const b = await chromium.launch({ channel: 'chrome' });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
const p = await ctx.newPage();

async function openContacts() {
  // The workspace may land on Home or Mail, so wait for the rail rather than the mail header.
  const rail = p.locator('button[aria-label="Contacts"]').first();
  await rail.waitFor({ timeout: 30000 }).catch(() => fail('no Contacts rail button (button[aria-label="Contacts"]); the shell is not wired yet'));
  await rail.click();
  await p.waitForSelector('[aria-label="Search contacts"]', { timeout: 10000 }).catch(() => fail('contacts app did not open'));
  await p.waitForSelector('[data-contact-row], :text("No contacts yet")', { timeout: 10000 }).catch(() => fail('contacts did not load'));
}
async function search(q) {
  await p.fill('[aria-label="Search contacts"]', q);
}
const row = (name) => p.locator('[data-contact-row]', { hasText: name });

await p.goto(BASE);
if (!SKIP_LOGIN) {
  await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]');
}
await openContacts();
console.log('1. Contacts app opens from the rail');

const stamp = Date.now().toString(36);
const name = `Ines Habimana ${stamp}`, email = `ines.${stamp}@example.com`;

await p.getByRole('button', { name: 'New contact' }).first().click();
await p.waitForSelector('.contact-form');
await p.click('.contact-form button[type=submit]');
await p.waitForSelector('#cf-name-error', { timeout: 3000 }).catch(() => fail('missing name did not show an inline error'));
await p.fill('#cf-email', 'not-an-email');
await p.fill('#cf-name', name);
await p.click('.contact-form button[type=submit]');
await p.waitForSelector('#cf-email-error', { timeout: 3000 }).catch(() => fail('bad email did not show an inline error'));
console.log('2. Validation errors show inline');

await p.fill('#cf-email', email);
await p.fill('#cf-phone', '+1 555 0100');
await p.fill('#cf-company', 'Acme');
await p.fill('#cf-title', 'Head of Finance');
await p.click('.contact-form button[type=submit]');
await p.waitForSelector('.contact-form', { state: 'detached', timeout: 10000 }).catch(() => fail('create did not close the dialog'));
console.log('3. Contact created');

await search(stamp);
await row(name).waitFor({ timeout: 8000 }).catch(() => fail('new contact not found by search'));
if ((await p.locator('[data-contact-row]').count()) !== 1) await fail('search did not narrow to one row');
await search(email);
await row(name).waitFor({ timeout: 3000 }).catch(() => fail('search by email failed'));
await row(name).click();
const shown = await p.textContent('.contact-name');
if (shown?.trim() !== name) await fail('detail shows wrong name: ' + shown);
const role = await p.textContent('.contact-role');
if (role?.trim() !== 'Head of Finance · Acme') await fail('wrong title · company line: ' + role);
console.log('4. Found by search (name and email) and opened');

await p.getByRole('button', { name: 'Edit', exact: true }).click();
await p.waitForSelector('.contact-form');
if ((await p.inputValue('#cf-company')) !== 'Acme') await fail('edit form not prefilled');
await p.fill('#cf-company', `Globex ${stamp}`);
await p.click('.contact-form button[type=submit]');
await p.waitForSelector('.contact-form', { state: 'detached', timeout: 10000 }).catch(() => fail('edit did not close the dialog'));
await p.waitForFunction((c) => document.querySelector('.contact-company')?.textContent === c, `Globex ${stamp}`, { timeout: 8000 }).catch(() => fail('edit not shown'));
console.log('5. Company edited');

await p.reload();
await openContacts();
await search(stamp);
await row(name).click({ timeout: 8000 }).catch(() => fail('contact missing after reload'));
const company = await p.textContent('.contact-company');
if (company !== `Globex ${stamp}`) await fail('edit did not persist: ' + company);
console.log('6. Edit persists after reload (saved in Stalwart)');

await p.getByRole('button', { name: 'Delete contact' }).click();
await p.waitForSelector('[role=alertdialog]');
await p.click('[role=alertdialog] button:has-text("Delete contact")');
await row(name).waitFor({ state: 'detached', timeout: 8000 }).catch(() => fail('delete failed'));
await p.reload();
await openContacts();
await search(stamp);
await p.waitForTimeout(500);
if (await row(name).count()) await fail('contact came back after reload');
console.log('7. Deleted after confirmation, gone after reload');

await b.close(); console.log('PASS');
