// Error reporting + System health e2e. A real uncaught error and a real unhandled rejection happen in the browser
// (amara@); they must reach the gateway and be grouped. System health is platform administration now: it is read
// from the Operator API (amara@ is an operator in dev; two-step sign-in is turned on for the run and off after),
// and the customer Admin no longer shows it (no nav item, /api/v1/admin/system is gone).
import { chromium } from '@playwright/test';
import { api, apiLogin, BASE, browserLogin } from './ops_lib.mjs';
import { operatorSession } from './operator_lib.mjs';

const stamp = Date.now().toString(36);
const THROWN = `qa-e2e-thrown ${stamp}`;
const REJECTED = `qa-e2e-rejected ${stamp}`;
const browser = await chromium.launch({ channel: 'chrome' });
const fail = (m) => { throw new Error(m); };
let op = null;

async function cleanup() {
  if (!op) return;
  const h = await op.call('GET', '/op/v1/system');
  for (const g of h.json?.errors?.groups ?? []) if (/qa-e2e-/.test(g.message)) await op.call('DELETE', `/op/v1/system/errors/${g.fingerprint}`);
}

try {
  const page = await browserLogin(browser, 'amara@fllare.test');
  await page.waitForSelector('.mail-list-head h1');

  // A real uncaught error (twice: one group, count 2) and a real unhandled promise rejection.
  for (let i = 0; i < 2; i++) {
    await page.evaluate((m) => { setTimeout(() => { throw new Error(m); }, 0); }, `${THROWN} #${i + 7}`);
    await page.waitForTimeout(150);
  }
  await page.evaluate((m) => { void Promise.reject(new Error(m)); }, REJECTED);
  await page.waitForTimeout(500);

  // The customer Admin has no System health any more.
  await page.goto(BASE + '/#/admin/system');
  await page.waitForSelector('[data-admin-page]');
  if (await page.$('[data-admin-page=system]')) fail('the customer Admin still shows System health');
  if (await page.$('nav >> text=System health')) fail('the customer Admin nav still lists System health');
  const admin = await apiLogin('amara@fllare.test');
  if ((await api(admin, 'GET', '/api/v1/admin/system')).status !== 404) fail('/api/v1/admin/system still answers');
  const kwame = await apiLogin('kwame@fllare.test');
  if ((await api(kwame, 'GET', '/api/v1/admin/system')).status !== 404) fail('/api/v1/admin/system answers kwame');
  console.log('1. Admin › System health is gone from the customer app and its API');

  op = await operatorSession();
  const h = await op.call('GET', '/op/v1/system');
  if (h.status !== 200) fail(`operator system health: ${h.status}`);
  const groups = h.json.errors.groups;
  const thrown = groups.filter((g) => g.message.includes(THROWN.split(' ')[0]) && g.message.includes(stamp));
  const rejected = groups.filter((g) => g.message.includes(REJECTED));
  if (thrown.length !== 1) fail(`expected one group for the thrown error, got ${thrown.length}`);
  if (thrown[0].count !== 2) fail(`expected count 2 for the repeated error, got ${thrown[0].count}`);
  if (rejected.length !== 1 || !rejected[0].message.includes('[unhandled promise]')) fail('the unhandled rejection is missing or not labelled');
  if (!/Error/.test(thrown[0].stack) || !/^0\.0\.1\+/.test(thrown[0].version)) fail('stack or build missing: ' + JSON.stringify(thrown[0]));
  console.log(`2. A real uncaught error (count ${thrown[0].count}) and an unhandled rejection reached System health in the Operator API`);
  if (h.json.engine.reachable !== true) fail('the engine is not shown as reachable');
  if (!h.json.engine.pinnedDigest?.startsWith('sha256:')) fail('the pinned engine digest is missing');
  if (!/^\d+\.\d+\.\d+$/.test(h.json.gateway.version)) fail('gateway version looks wrong: ' + h.json.gateway.version);
  if (!Array.isArray(h.json.jobs) || !h.json.jobs.some((j) => j.id === 'mail_scheduler' && j.status === 'ok')) fail('background jobs missing: ' + JSON.stringify(h.json.jobs));
  console.log(`3. Engine ${h.json.engine.pinnedVersion} reachable (running digest ${h.json.engine.runningDigest ?? 'not reported'}), gateway ${h.json.gateway.version}, ${h.json.jobs.length} jobs`);
  const d = await op.call('DELETE', `/op/v1/system/errors/${rejected[0].fingerprint}`);
  if (d.status !== 204) fail('dismiss failed: ' + d.status);
  const h2 = await op.call('GET', '/op/v1/system');
  if (h2.json.errors.groups.some((g) => g.message.includes(REJECTED))) fail('dismiss did not remove the group');
  console.log('4. Dismiss removes a group');
  await page.context().close();
  console.log('OK');
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await cleanup().catch(() => undefined);
  if (op) await op.done().catch((e) => { console.error('cleanup:', e.message); process.exitCode = 1; });
  await browser.close();
}
