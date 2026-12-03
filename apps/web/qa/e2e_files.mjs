// Files e2e (kwame): New folder (validation, duplicates), upload with progress, real thumbnails, rename,
// drag to move, Move to, star, preview, download, Send by email, search and type filters, delete with undo,
// drag-and-drop upload, and the storage meter (the server has no quota set, so that one step stubs the Quota reply).
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { makePdf, PNG } from './files_fixture.mjs';
import { seeded } from './consent_seed.mjs';

const BASE = process.env.BASE ?? (process.env.FLLARE_URL ? process.env.FLLARE_URL.replace(/\/?$/, '/') : 'http://127.0.0.1:4000/');
const STALWART = 'http://127.0.0.1:8081/jmap';
const AUTH = 'Basic ' + Buffer.from('kwame@fllare.test:fllare-dev-1').toString('base64');
const jmap = async (calls, using) => (await (await fetch(STALWART, { method: 'POST', headers: { Authorization: AUTH, 'Content-Type': 'application/json' }, body: JSON.stringify({ using: ['urn:ietf:params:jmap:core', ...using], methodCalls: calls }) })).json()).methodResponses;
const FN = 'urn:ietf:params:jmap:filenode';
const stamp = Date.now().toString(36);
const outer = `QA files ${stamp}`, inner = `Inner ${stamp}`;
const txt = `notes-${stamp}.txt`, png = `pixel-${stamp}.png`, pdf = `brief-${stamp}.pdf`, renamed = `renamed-${stamp}.txt`, dropped = `dropped-${stamp}.txt`;

const b = await chromium.launch({ channel: 'chrome' });
const ctx = await seeded(b, { viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const p = await ctx.newPage();
p.on('dialog', (d) => d.accept());
async function cleanup() {
  try {
    const r = await jmap([['FileNode/get', { accountId: 'd', ids: null, properties: ['name', 'parentId'] }, 'g']], [FN]);
    const ids = r[0][1].list.filter((n) => n.name === outer).map((n) => n.id);
    if (ids.length) await jmap([['FileNode/set', { accountId: 'd', destroy: ids, onDestroyRemoveChildren: true }, 's']], [FN]);
  } catch (e) { console.error('cleanup failed', e.message); }
}
process.on('unhandledRejection', (e) => { console.error('FAIL (script):', e.message.split('\n')[0]); cleanup().finally(() => process.exit(1)); });
const fail = async (m) => { console.error('FAIL:', m); await p.screenshot({ path: '/tmp/e2e_files_fail.png' }).catch(() => {}); await cleanup(); await b.close(); process.exit(1); };
const row = (name) => p.locator('[data-file-row]', { has: p.locator('.files-name', { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }) });
const openFiles = async () => {
  await p.locator('button[aria-label="Files"]').first().waitFor({ timeout: 30000 }).catch(() => fail('no Files rail button'));
  await p.locator('button[aria-label="Files"]').first().click();
  await p.waitForSelector('[aria-label="Search files"]', { timeout: 10000 }).catch(() => fail('files app did not open'));
  await p.waitForSelector('[data-file-row], [data-empty]', { timeout: 15000 }).catch(() => fail('files did not load'));
};
const newFolder = async (name) => {
  await p.getByRole('button', { name: 'New', exact: true }).click();
  await p.getByRole('menuitem', { name: 'New folder' }).click();
  await p.fill('#files-name-input', name);
  await p.getByRole('button', { name: 'Create' }).click();
};
const crumb = (name) => p.locator(`[data-crumb]`, { hasText: name });

await p.goto(BASE);
await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password'); await p.fill('#password', 'fllare-dev-1'); await p.click('button[type=submit]');
await openFiles();
console.log('1. Files opens from the rail');

// 2. New folder: validation, then create
await p.getByRole('button', { name: 'New', exact: true }).click();
await p.getByRole('menuitem', { name: 'New folder' }).click();
await p.fill('#files-name-input', 'bad/name');
await p.waitForSelector('#files-name-error:has-text("/")', { timeout: 3000 }).catch(() => fail('no validation for "/"'));
await p.fill('#files-name-input', outer);
await p.getByRole('button', { name: 'Create' }).click();
await row(outer).waitFor({ timeout: 8000 }).catch(() => fail('folder not listed'));
await newFolder(outer);
await p.waitForSelector('#files-name-error:has-text("already exists")', { timeout: 3000 }).catch(() => fail('duplicate folder name not caught'));
await p.getByRole('button', { name: 'Cancel' }).click();
console.log('2. New folder with validation and duplicate check');

// 3. open it, empty state, upload three files
await row(outer).dblclick();
await crumb(outer).waitFor();
await p.locator('[data-empty]:has-text("This folder is empty")').waitFor({ timeout: 5000 }).catch(() => fail('no empty state'));
await p.setInputFiles('[data-upload-files]', [
  { name: txt, mimeType: 'text/plain', buffer: Buffer.from('Compact files e2e.\n') },
  { name: png, mimeType: 'image/png', buffer: PNG },
  { name: pdf, mimeType: 'application/pdf', buffer: makePdf(['Files e2e brief']) },
]);
await p.locator('[data-upload-tray]').waitFor({ timeout: 5000 }).catch(() => fail('no upload tray'));
for (const n of [txt, png, pdf]) await row(n).waitFor({ timeout: 15000 }).catch(() => fail(`${n} not listed after upload`));
await p.locator('[data-upload-tray] h2:has-text("uploaded")').waitFor({ timeout: 10000 }).catch(() => fail('tray never reported done'));
if (!(await row(txt).textContent()).includes('19 B')) await fail('size not shown for ' + txt);
console.log('3. Upload with progress tray; files listed with sizes');

// 4. grid view with real thumbnails (image + first page of the PDF)
await p.getByRole('button', { name: 'Grid view' }).click();
await p.locator('[data-files-grid] [data-thumb=ready]').nth(1).waitFor({ timeout: 15000 }).catch(() => fail('thumbnails did not render'));
if ((await p.locator('[data-files-grid] [data-thumb=ready]').count()) !== 2) await fail('expected thumbnails for the PNG and the PDF');
await p.getByRole('button', { name: 'List view' }).click();
console.log('4. Grid shows real thumbnails for the image and the PDF');

// 5. rename with F2
await row(txt).click();
await p.keyboard.press('F2');
await p.locator(`input[aria-label="Rename ${txt}"]`).fill(renamed); await p.keyboard.press('Enter');
await row(renamed).waitFor({ timeout: 6000 }).catch(() => fail('rename not shown'));
console.log('5. Rename (F2)');

// 6. drag the renamed file onto a new subfolder, then move another with Move to
await newFolder(inner);
await row(inner).waitFor({ timeout: 6000 });
await row(renamed).dragTo(row(inner));
await row(renamed).waitFor({ state: 'detached', timeout: 8000 }).catch(() => fail('drag did not move the file'));
await row(png).click({ button: 'right' });
await p.getByRole('menuitem', { name: /^Move to/ }).click();
await p.locator('[data-move-picker]').getByRole('radio', { name: inner }).click();
await p.getByRole('button', { name: 'Move here' }).click();
await row(png).waitFor({ state: 'detached', timeout: 8000 }).catch(() => fail('Move to did not move the file'));
await row(inner).dblclick(); await crumb(inner).waitFor();
for (const n of [renamed, png]) await row(n).waitFor({ timeout: 6000 }).catch(() => fail(`${n} not inside the subfolder`));
console.log('6. Move by drag and by Move to');

// 7. star, Starred persists after reload
await row(png).click({ button: 'right' });
await p.getByRole('menuitem', { name: 'Add star' }).click();
await p.waitForTimeout(1500); // preferences sync is debounced
await p.reload(); await openFiles();
await p.getByRole('button', { name: 'Starred' }).click();
await row(png).waitFor({ timeout: 8000 }).catch(() => fail('starred file missing after reload'));
console.log('7. Starred (saved with the account) survives reload');

// 8. preview (Space), then download
await p.getByRole('button', { name: 'My files' }).first().click();
await row(outer).dblclick(); await row(inner).dblclick(); await crumb(inner).waitFor();
await row(renamed).click(); await p.keyboard.press('Space');
await p.locator('[data-viewer]').waitFor({ timeout: 10000 }).catch(() => fail('Space did not open the viewer'));
await p.locator('[data-viewer]').getByText('Compact files e2e.').waitFor({ timeout: 10000 }).catch(() => fail('viewer did not show the text'));
if (await p.locator('[data-viewer]').getByRole('button', { name: 'Save to Files' }).count()) await fail('viewer offers Save to Files inside Files');
await p.keyboard.press('Escape');
await p.locator('[data-viewer]').waitFor({ state: 'detached', timeout: 5000 });
await row(renamed).click({ button: 'right' });
const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('menuitem', { name: 'Download' }).click()]);
if (readFileSync(await dl.path(), 'utf8') !== 'Compact files e2e.\n') await fail('downloaded content differs');
console.log('8. Preview in the shared viewer; download returns the exact bytes');

// 9. Send by email opens the composer with the file attached
await row(renamed).click({ button: 'right' });
await p.getByRole('menuitem', { name: 'Send by email' }).click();
await p.locator('.sheet-files', { hasText: renamed }).waitFor({ timeout: 8000 }).catch(() => fail('composer has no attachment'));
await p.getByRole('button', { name: 'Attach from Files' }).click();
const pick = p.locator('[data-file-picker]');
await pick.waitFor({ timeout: 8000 }).catch(() => fail('Attach from Files did not open the picker'));
await pick.getByRole('button', { name: outer }).click(); await pick.getByRole('button', { name: inner }).click();
await pick.getByRole('checkbox', { name: `Select ${png}` }).click();
await pick.getByRole('button', { name: /^Attach/ }).click();
await p.locator('.sheet-files', { hasText: png }).waitFor({ timeout: 8000 }).catch(() => fail('picked file not attached'));
await p.getByRole('button', { name: 'Discard' }).click();
console.log('9. Send by email attaches the real file; Attach from Files picks more from the tree');

// 10. search and chips
await p.getByRole('button', { name: 'My files' }).first().click();
await p.fill('[aria-label="Search files"]', stamp);
await row(renamed).waitFor({ timeout: 5000 }).catch(() => fail('search did not find a nested file'));
await p.getByRole('button', { name: 'Type', exact: true }).click();
await p.getByRole('menuitemcheckbox', { name: 'PDF' }).click(); await p.keyboard.press('Escape');
await row(pdf).waitFor({ timeout: 5000 }).catch(() => fail('PDF filter lost the PDF'));
if (await row(renamed).count()) await fail('PDF filter still shows the text file');
await p.getByRole('button', { name: 'Clear' }).click();
console.log('10. Search finds nested files; Type chip filters');

// 11. delete with undo, then delete for real
await row(outer).dblclick(); await row(pdf).waitFor();
await row(pdf).click(); await p.keyboard.press('Delete');
await row(pdf).waitFor({ state: 'detached', timeout: 5000 }).catch(() => fail('delete did not hide the row'));
await p.getByRole('button', { name: /Undo/ }).click();
await row(pdf).waitFor({ timeout: 5000 }).catch(() => fail('undo did not restore the file'));
await row(pdf).click(); await p.keyboard.press('Delete');
await p.waitForTimeout(7500);
await p.reload(); await openFiles();
await row(outer).dblclick(); await crumb(outer).waitFor();
if (await row(pdf).count()) await fail('file came back after the undo window');
console.log('11. Delete is undoable for 6 s, then permanent');

// 12. drop files from the desktop
await p.evaluate((name) => {
  const dt = new DataTransfer(); dt.items.add(new File(['dropped'], name, { type: 'text/plain' }));
  const t = document.querySelector('[data-files]');
  for (const type of ['dragenter', 'dragover']) t.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
  window.__dt = dt;
}, dropped);
await p.locator('[data-drop-overlay]').waitFor({ timeout: 3000 }).catch(() => fail('no drop overlay'));
await p.evaluate(() => document.querySelector('[data-files]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: window.__dt })));
await row(dropped).waitFor({ timeout: 10000 }).catch(() => fail('dropped file not uploaded'));
console.log('12. Drag-and-drop upload with the drop overlay');

// 13. storage meter from the JMAP Quota object (stubbed: this server sets no quota)
const p2 = await ctx.newPage();
await p2.route('**/jmap**', async (route) => {
  const body = route.request().postData() ?? '';
  if (!body.includes('Quota/get')) return route.continue();
  const call = JSON.parse(body).methodCalls.find((c) => c[0] === 'Quota/get');
  return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ methodResponses: [['Quota/get', { accountId: 'd', state: 'n', list: [{ id: 'q', resourceType: 'octets', used: 920000000, hardLimit: 1000000000, scope: 'account', name: 'Storage' }], notFound: [] }, call[2]]], sessionState: 's' }) });
});
await p2.goto(BASE + '#/files');
await p2.locator('[data-storage] [role=progressbar]').waitFor({ timeout: 20000 }).catch(() => fail('no storage meter'));
if ((await p2.locator('[data-storage] [role=progressbar]').getAttribute('aria-valuenow')) !== '92') await fail('meter shows the wrong percentage');
await p2.locator('[data-storage] [role=alert]').waitFor({ timeout: 3000 }).catch(() => fail('no warning at 92%'));
console.log('13. Storage meter reads the Quota object and warns near the limit');

await cleanup();
await b.close(); console.log('PASS');
