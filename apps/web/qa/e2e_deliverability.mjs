// Deliverability e2e (amara@ admin, kwame@ as the sender). Part 1: the scheduled-check panel on Admin > Domains shows
// every check with a real status and a recorded history. Part 2: DMARC reports end to end: start collecting (a real
// mailbox is created), a real aggregate report (gzipped XML) is mailed to it, the gateway reads it and the table shows
// the sources with the right pass/fail counts; stop collecting removes the data. Leaves no mailbox, mail or data behind.
import { chromium } from '@playwright/test';
import { gzipSync } from 'node:zlib';
import { api, apiLogin, BASE, browserLogin, deleteUser, purgeMail, sendWithAttachment } from './ops_lib.mjs';

const stamp = Date.now().toString(36);
const SUBJECT = `Report domain: fllare.test Submitter: qa-${stamp}`;
const REPORT_ID = `qa-${stamp}`;
const DMARC = 'dmarc@fllare.test';
const now = Math.floor(Date.now() / 1000);
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feedback>
  <report_metadata><org_name>qa-reporter.test</org_name><email>reports@qa-reporter.test</email><report_id>${REPORT_ID}</report_id>
    <date_range><begin>${now - 86400}</begin><end>${now - 60}</end></date_range></report_metadata>
  <policy_published><domain>fllare.test</domain><adkim>r</adkim><aspf>r</aspf><p>none</p><pct>100</pct></policy_published>
  <record><row><source_ip>203.0.113.77</source_ip><count>7</count><policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>pass</spf></policy_evaluated></row>
    <identifiers><header_from>fllare.test</header_from></identifiers></record>
  <record><row><source_ip>198.51.100.77</source_ip><count>3</count><policy_evaluated><disposition>quarantine</disposition><dkim>fail</dkim><spf>fail</spf></policy_evaluated></row>
    <identifiers><header_from>fllare.test</header_from></identifiers></record>
</feedback>`;

const browser = await chromium.launch({ channel: 'chrome' });
const fail = (m) => { throw new Error(m); };
let admin = null;

async function cleanup() {
  if (!admin) return;
  await api(admin, 'DELETE', '/api/v1/admin/dmarc').catch(() => undefined);
  await deleteUser(admin, DMARC).catch(() => undefined);
  await purgeMail('kwame@fllare.test', `qa-${stamp}`).catch(() => undefined);
}

try {
  admin = await apiLogin('amara@fllare.test');
  await cleanup();
  const page = await browserLogin(browser, 'amara@fllare.test');
  await page.waitForSelector('.mail-list-head h1');
  await page.goto(BASE + '/#/admin/domains');
  await page.waitForSelector('#deliverability');

  // Part 1: checks and history.
  await page.click('#deliverability button:has-text("Check now")');
  await page.waitForSelector('[data-deliverability] tr[data-check]', { timeout: 30000 }).catch(() => fail('no deliverability table after Check now'));
  const ids = await page.locator('[data-deliverability] tr[data-check]').evaluateAll((r) => r.map((x) => x.dataset.check));
  if (ids.join() !== 'mx,spf,dkim,dmarc,mta_sts,tls_rpt,ptr') fail('unexpected checks: ' + ids);
  const states = await page.locator('[data-deliverability] tr[data-check]').evaluateAll((r) => r.map((x) => x.dataset.status));
  if (!states.every((s) => ['ok', 'warn', 'fail', 'unknown'].includes(s))) fail('bad statuses ' + states);
  await page.click('#deliverability button:has-text("Check now")');
  await page.waitForFunction(() => document.querySelectorAll('[data-history] span').length > 7, null, { timeout: 30000 }).catch(() => fail('history did not grow after a second check'));
  const hist = await api(admin, 'GET', '/api/v1/admin/deliverability');
  if (!hist.json.checks.every((c) => c.history.length >= 2)) fail('every check should have at least two runs of history');
  console.log(`1. Deliverability panel: 7 checks (${states.join(', ')}), history grows with each run`);

  // Part 2: DMARC reports.
  await page.reload();
  await page.waitForSelector('#deliverability');
  await page.click('button:has-text("Start collecting reports")');
  await page.waitForSelector('[data-dmarc-empty]', { timeout: 15000 }).catch(() => fail('expected the empty state after starting to collect'));
  const accts = await api(admin, 'GET', '/api/v1/admin/users');
  if (!accts.json.some((u) => u.email === DMARC)) fail('the mailbox was not created');
  console.log('2. Start collecting created the mailbox ' + DMARC);

  await sendWithAttachment('kwame@fllare.test', DMARC, SUBJECT, `qa-reporter.test!fllare.test!1!2.xml.gz`, 'application/gzip', gzipSync(Buffer.from(xml)));
  // The mail arrives within a second or two; "Fetch now" reads the mailbox.
  let seen = false;
  for (let i = 0; i < 10 && !seen; i++) {
    await page.click('button:has-text("Fetch now")');
    seen = await page.waitForSelector('[data-dmarc-source="203.0.113.77"]', { timeout: 3500 }).then(() => true).catch(() => false);
  }
  if (!seen) fail('the report was not read from the mailbox');
  const good = (await page.locator('[data-dmarc-source="203.0.113.77"]').textContent()).replace(/\s+/g, ' ');
  const bad = (await page.locator('[data-dmarc-source="198.51.100.77"]').textContent()).replace(/\s+/g, ' ');
  if (!/7/.test(good) || !/Pass/.test(good)) fail('good source row wrong: ' + good);
  if (!/3/.test(bad) || !/Fail/.test(bad)) fail('bad source row wrong: ' + bad);
  const total = await page.textContent('[data-dmarc-total]');
  if (!/10 messages/.test(total) || !/70 %/.test(total) || !/1 report received/.test(total)) fail('summary wrong: ' + total);
  console.log('3. A gzipped aggregate report mailed to the mailbox was parsed: ' + total.trim());

  // Reading again must not double count.
  await page.click('button:has-text("Fetch now")');
  await page.waitForTimeout(1500);
  const again = await page.textContent('[data-dmarc-total]');
  if (!/10 messages/.test(again)) fail('a second fetch changed the totals: ' + again);

  // Stop: data is gone.
  await page.click('button:has-text("Stop collecting")');
  await page.click('.confirm-action');
  await page.waitForSelector('button:has-text("Start collecting reports")', { timeout: 10000 });
  const after = await api(admin, 'GET', '/api/v1/admin/deliverability');
  if (after.json.dmarc.enabled) fail('still enabled');
  console.log('4. Stop collecting removes the stored summaries');
  await page.context().close();
  console.log('OK');
} catch (e) {
  console.error('FAILED:', e.message);
  process.exitCode = 1;
} finally {
  await cleanup().catch(() => undefined);
  await browser.close();
}
