// Error reporting + System health e2e (amara@ as admin). A real uncaught error and a real unhandled rejection happen
// in the browser; they must reach the gateway, be grouped, and show up under Admin > System health, then be cleaned up.
import { chromium } from '@playwright/test';
import { api, apiLogin, BASE, browserLogin } from './ops_lib.mjs';

const stamp = Date.now().toString(36);
const THROWN = `qa-e2e-thrown ${stamp}`;
const REJECTED = `qa-e2e-rejected ${stamp}`;
const browser = await chromium.launch({ channel: 'chrome' });
const fail = (m) => { throw new Error(m); };
let admin = null;

async function cleanup() {
  if (!admin) return;
  const h = await api(admin, 'GET', '/api/v1/admin/system');
  for (const g of h.json?.errors?.groups ?? []) if (/qa-e2e-/.test(g.message)) await api(admin, 'DELETE', `/api/v1/admin/system/errors/${g.fingerprint}`);
}

try {
  admin = await apiLogin('amara@fllare.test');
  await cleanup();
  const page = await browserLogin(browser, 'amara@fllare.test');
  await page.waitForSelector('.mail-list-head h1');

  // A real uncaught error (twice: one group, count 2) and a real unhandled promise rejection.
  for (let i = 0; i < 2; i++) {
    await page.evaluate((m) => { setTimeout(() => { throw new Error(m); }, 0); }, `${THROWN} #${i + 7}`);
    await page.waitForTimeout(150);
  }
  await page.evaluate((m) => { void Promise.reject(new Error(m)); }, REJECTED);
  await page.waitForTimeout(500);

  await page.goto(BASE + '/#/admin/system');
  await page.waitForSelector('[data-admin-page=system]');
  await page.waitForSelector('[data-errors]', { timeout: 10000 }).catch(() => fail('no error table on System health'));
  const rows = page.locator('[data-error-row]');
  const thrown = rows.filter({ hasText: THROWN });
  const rejected = rows.filter({ hasText: REJECTED });
  if ((await thrown.count()) !== 1) fail(`expected one group for the thrown error, got ${await thrown.count()}`);
  if ((await rejected.count()) !== 1) fail('the unhandled rejection is missing');
  const count = (await thrown.locator('[data-error-count]').textContent()).trim();
  // Same fault, different number in the text: the gateway groups them (count 2); the page sends each distinct text once.
  if (count !== '2') fail('expected count 2 for the repeated error, got ' + count);
  if (!(await rejected.textContent()).includes('[unhandled promise]')) fail('rejection is not labelled');
  console.log(`1. A real uncaught error and an unhandled rejection reached System health (count ${count}), grouped by fingerprint`);

  // Details: stack and route, no mail content.
  await thrown.locator('button[aria-expanded]').click();
  const stack = await page.locator('[data-error-stack]').first().textContent();
  if (!/Error/.test(stack)) fail('stack not shown: ' + stack);
  const rowText = await thrown.textContent();
  if (!/build 0\.0\.1\+/.test(rowText)) fail('app build is missing from the row: ' + rowText);
  console.log('2. The report carries the stack, the screen and the app build');

  // Cards
  const cards = await page.locator('.grid > div').allTextContents();
  const text = cards.join(' | ');
  if (!/Reachable/.test(text)) fail('Stalwart is not shown as reachable: ' + text);
  if (!/Last backup/.test(text) || !/Gateway/.test(text) || !/Outgoing queue/.test(text)) fail('health cards missing: ' + text);
  const version = await page.locator('[data-version]').textContent();
  if (!/^\d+\.\d+\.\d+\+/.test(version.trim())) fail('gateway version looks wrong: ' + version);
  console.log('3. Health cards: ' + text.replace(/\s+/g, ' ').slice(0, 220));

  // Dismiss from the UI.
  await rejected.locator('button:has-text("Dismiss")').click();
  await page.waitForFunction((m) => ![...document.querySelectorAll('[data-error-row]')].some((r) => r.textContent.includes(m)), REJECTED, { timeout: 8000 }).catch(() => fail('dismiss did not remove the row'));
  console.log('4. Dismiss removes a group');

  // A non-admin cannot read it.
  const kwame = await apiLogin('kwame@fllare.test');
  const denied = await api(kwame, 'GET', '/api/v1/admin/system');
  if (denied.status !== 403) fail('kwame could read System health: ' + denied.status);
  console.log('5. People who are not admins get 403 on /admin/system');
  await page.context().close();
  console.log('OK');
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await cleanup().catch(() => undefined);
  await browser.close();
}
