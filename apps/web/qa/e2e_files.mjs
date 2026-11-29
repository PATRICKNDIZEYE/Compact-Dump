// Files e2e: open app → new folder → open it → upload → listed with size → rename → download → breadcrumb back → delete folder.
import { chromium } from '@playwright/test';
const BASE = process.env.BASE ?? 'http://127.0.0.1:4000/';
const SKIP_LOGIN = process.env.SKIP_LOGIN === '1'; // for a dev harness that is already signed in
const b = await chromium.launch({ channel: 'chrome' });
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
const fail = async (m) => { console.error('FAIL:', m); await p.screenshot({ path: '/tmp/e2e_files_fail.png' }).catch(() => {}); await b.close(); process.exit(1); };

const stamp = Date.now().toString(36);
const folder = `QA folder ${stamp}`;
const fileName = `notes-${stamp}.txt`;
const renamed = `renamed-${stamp}.txt`;
const content = 'Fllare files e2e.\n'; // 18 bytes
const row = (name) => p.locator('tr.files-row', { has: p.locator('.files-name', { hasText: name }) });
const nameDialog = () => p.getByRole('dialog');

await p.goto(BASE);
if (!SKIP_LOGIN) {
  await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]');
  // Ready when the shell is up: the mail list, or (with the workspace rail) the Files rail button.
  await p.waitForSelector('.mail-list-head h1, button[aria-label="Files"]', { timeout: 20000 }).catch(() => fail('sign-in did not reach the workspace'));
}

// 1. Open Files from the rail
const rail = p.locator('button[aria-label="Files"]').first();
await rail.waitFor({ timeout: 10000 }).catch(() => fail('no Files rail button (button[aria-label="Files"]); the shell is not wired yet'));
await rail.click();
await p.waitForSelector('.files-head h1:has-text("Files")', { timeout: 10000 }).catch(() => fail('files app did not open'));
await p.waitForSelector('.files-foot >> text=/items? ·/', { timeout: 10000 }).catch(() => fail('folder did not load'));
console.log('1. Files app opens from the rail and lists My files');

// 2. New folder (validation first)
await p.getByRole('button', { name: 'New folder' }).first().click();
await nameDialog().waitFor();
await p.fill('#files-name-input', 'bad/name');
await p.waitForSelector('#files-name-error:has-text("/")').catch(() => fail('no validation for "/"'));
await p.fill('#files-name-input', folder);
await nameDialog().getByRole('button', { name: 'Create' }).click();
await nameDialog().waitFor({ state: 'detached', timeout: 10000 }).catch(() => fail('folder dialog did not close'));
await row(folder).waitFor({ timeout: 10000 }).catch(() => fail('new folder not listed'));
if ((await row(folder).locator('.files-size').textContent())?.trim() !== '—') fail('folder size should be "—"');
console.log('2. Folder created (name validation works, size shows —)');

// 3. Open it
await row(folder).locator('.files-name').click();
await p.locator('[data-slot=breadcrumb-page]:visible', { hasText: folder }).waitFor({ timeout: 10000 }).catch(() => fail('breadcrumb did not show the folder'));
await p.waitForSelector('text=This folder is empty', { timeout: 10000 }).catch(() => fail('empty folder state missing'));
console.log('3. Folder opens; breadcrumb and empty state shown');

// 4. Upload a small text file through the hidden input
await p.setInputFiles('#files-upload-input', { name: fileName, mimeType: 'text/plain', buffer: Buffer.from(content) });
await row(fileName).waitFor({ timeout: 15000 }).catch(() => fail('uploaded file not listed'));
const size = (await row(fileName).locator('.files-size').textContent())?.trim();
if (size !== `${Buffer.byteLength(content)} B`) fail(`unexpected size "${size}"`);
await p.waitForSelector('.files-foot:has-text("1 item")').catch(() => fail('footer did not update'));
console.log(`4. Uploaded ${fileName}, listed with size ${size}`);

// 5. Rename
await row(fileName).getByRole('button', { name: `Actions for ${fileName}` }).click();
await p.getByRole('menuitem', { name: 'Rename' }).click();
await nameDialog().waitFor();
await p.fill('#files-name-input', renamed);
await nameDialog().getByRole('button', { name: 'Rename' }).click();
await nameDialog().waitFor({ state: 'detached', timeout: 10000 }).catch(() => fail('rename dialog did not close'));
await row(renamed).waitFor({ timeout: 10000 }).catch(() => fail('renamed file not listed'));
console.log(`5. Renamed to ${renamed}`);

// 6. Download (row click) and assert the download event
const [dl] = await Promise.all([
  p.waitForEvent('download', { timeout: 15000 }).catch(() => null),
  row(renamed).locator('.files-name').click(),
]);
if (!dl) await fail('no download event');
if (dl.suggestedFilename() !== renamed) await fail(`download name was ${dl.suggestedFilename()}`);
const path = await dl.path();
const { readFileSync } = await import('node:fs');
if (readFileSync(path, 'utf8') !== content) await fail('downloaded content differs');
console.log('6. Download event fired with the right name and content');

// 7. Back to My files via the breadcrumb
await p.locator('[data-slot=breadcrumb-link]:visible', { hasText: 'My files' }).click();
await row(folder).waitFor({ timeout: 10000 }).catch(() => fail('breadcrumb did not return to My files'));
console.log('7. Breadcrumb returns to My files');

// 8. Delete the folder (and its contents)
await row(folder).getByRole('button', { name: `Actions for ${folder}` }).click();
await p.getByRole('menuitem', { name: 'Delete' }).click();
const alert = p.getByRole('alertdialog');
await alert.waitFor();
const copy = await alert.textContent();
if (!copy.includes(`Delete “${folder}”?`) || !copy.includes('everything in it')) await fail('delete copy is wrong: ' + copy);
await alert.getByRole('button', { name: 'Delete' }).click();
await row(folder).waitFor({ state: 'detached', timeout: 10000 }).catch(() => fail('folder not deleted'));
console.log('8. Folder and its contents deleted');

await b.close(); console.log('PASS');
