// Phase 8 screenshots (1440x900 @2x, light + dark) into Fllare_Design/v2_phase8. Uses amara@ as admin; creates throwaway
// error reports, a DMARC report and one welcome-flow person, and removes all of it afterwards.
import { chromium } from '@playwright/test';
import { gzipSync } from 'node:zlib';
import { api, apiLogin, BASE, browserLogin, deleteUser, purgeMail, sendWithAttachment } from './ops_lib.mjs';

const OUT = '/Users/ndizeye/Documents/Crew Chats/Make me a research on building/Fllare_Design/v2_phase8';
const stamp = Date.now().toString(36);
const W = `qa-shot-${stamp}@fllare.test`;
const now = Math.floor(Date.now() / 1000);
const xml = `<?xml version="1.0"?><feedback><report_metadata><org_name>qa-reporter.test</org_name><email>r@qa-reporter.test</email><report_id>shot-${stamp}</report_id><date_range><begin>${now - 86400}</begin><end>${now - 60}</end></date_range></report_metadata><policy_published><domain>fllare.test</domain><p>none</p></policy_published>
<record><row><source_ip>203.0.113.77</source_ip><count>412</count><policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>pass</spf></policy_evaluated></row><identifiers><header_from>fllare.test</header_from></identifiers></record>
<record><row><source_ip>198.51.100.23</source_ip><count>31</count><policy_evaluated><disposition>quarantine</disposition><dkim>fail</dkim><spf>fail</spf></policy_evaluated></row><identifiers><header_from>fllare.test</header_from></identifiers></record>
<record><row><source_ip>192.0.2.15</source_ip><count>58</count><policy_evaluated><disposition>none</disposition><dkim>pass</dkim><spf>fail</spf></policy_evaluated></row><identifiers><header_from>fllare.test</header_from></identifiers></record></feedback>`;
const browser = await chromium.launch({ channel: 'chrome' });
let admin; let savedAppearance = null;
const cleanup = async () => {
  if (!admin) return;
  const h = await api(admin, 'GET', '/api/v1/admin/system');
  for (const g of h.json?.errors?.groups ?? []) if (/qa-shot/.test(g.message)) await api(admin, 'DELETE', `/api/v1/admin/system/errors/${g.fingerprint}`);
  await api(admin, 'DELETE', '/api/v1/admin/dmarc').catch(() => 0);
  await deleteUser(admin, 'dmarc@fllare.test').catch(() => 0);
  if (savedAppearance) await api(admin, 'PUT', '/api/v1/prefs/appearance', savedAppearance).catch(() => 0);
  await deleteUser(admin, W).catch(() => 0);
  await purgeMail('kwame@fllare.test', `shot-${stamp}`).catch(() => 0);
};
try {
  admin = await apiLogin('amara@fllare.test');
  await cleanup();
  const rep = (message, stack, route, n) => Promise.all(Array.from({ length: n }, (_, i) => api(admin, 'POST', '/api/v1/client-errors', { message: `${message} (${i})`, stack, route, version: '0.0.1+7e09089a', kind: 'error' })));
  await rep('qa-shot TypeError: Cannot read properties of undefined (reading \'from\')', 'TypeError: x\n    at ThreadRow (assets/Shell.js:10:5)\n    at renderWithHooks (assets/react.js:3:1)', '/#/mail/inbox', 1);
  await rep('qa-shot [screen crashed] RangeError: Invalid time value', 'RangeError: Invalid time value\n    at formatRange (assets/Calendar.js:44:9)', '/#/calendar', 1);
  await rep('qa-shot [unhandled promise] Error: Upload interrupted', 'Error: Upload interrupted\n    at upload (assets/Files.js:2:2)', '/#/files', 1);
  await api(admin, 'POST', '/api/v1/admin/deliverability/check', {});
  await api(admin, 'PUT', '/api/v1/admin/dmarc', {});
  await sendWithAttachment('kwame@fllare.test', 'dmarc@fllare.test', `shot-${stamp}`, 'r.xml.gz', 'application/gzip', gzipSync(Buffer.from(xml)));
  for (let i = 0; i < 12; i++) { const r = await api(admin, 'POST', '/api/v1/admin/dmarc/fetch', {}); if (r.json?.stored) break; await new Promise((s) => setTimeout(s, 1000)); }
  const made = await api(admin, 'POST', '/api/v1/admin/users', { localPart: W.split('@')[0], name: 'Grace Uwase' });
  const tmp = made.json.tempPassword;
  await api(admin, 'DELETE', '/api/v1/prefs/admin.firstrun.hidden');

  for (const scheme of ['light', 'dark']) {
    const prev = (await api(admin, 'GET', '/api/v1/prefs')).json.appearance ?? {};
    await api(admin, 'PUT', '/api/v1/prefs/appearance', { ...prev, theme: scheme === 'dark' ? 't-dark' : 't-light' });
    savedAppearance = prev;
    const p = await browserLogin(browser, 'amara@fllare.test', 'fllare-dev-1', { scale: 2, colorScheme: scheme });
    if (scheme === 'dark') { /* theme toggles with the account setting; force it */ }
    const setTheme = async (pg) => { if (pg !== p) return;  const dark = await pg.evaluate(() => document.documentElement.classList.contains('dark')); if (dark !== (scheme === 'dark')) { await pg.evaluate(() => localStorage.setItem('fllare.theme', document.documentElement.classList.contains('dark') ? 't-light' : 't-dark')); await pg.reload(); } };
    await setTheme(p);
    for (const [hash, sel, name] of [['/#/admin/system', '[data-errors]', 'system-health'], ['/#/admin', '[data-first-run]', 'admin-first-run']]) {
      await p.goto(BASE + hash); await p.reload(); await p.waitForSelector(sel, { timeout: 15000 }); await p.waitForTimeout(600);
      await p.screenshot({ path: `${OUT}/${name}-${scheme}.png` });
    }
    await p.goto(BASE + '/#/admin/domains'); await p.reload(); await p.waitForSelector('[data-dmarc-table]', { timeout: 20000 }); await p.waitForSelector('.dns-table', { timeout: 20000 }); await p.waitForTimeout(600);
    await p.locator('#deliverability').scrollIntoViewIfNeeded();
    await p.screenshot({ path: `${OUT}/domains-monitoring-${scheme}.png`, fullPage: false });
    await p.evaluate(() => document.querySelector('[data-admin-main]')?.scrollTo({ top: 99999 }));
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${OUT}/domains-dmarc-${scheme}.png` });
    await p.context().close();

    // The welcome flow for a new person: re-arm it each round.
    await api(await apiLogin(W, tmp).catch(() => admin), 'PUT', '/api/v1/prefs/onboarding', { state: 'pending' }).catch(() => 0);
    const wc = await apiLogin(W, tmp);
    await api(wc, 'PUT', '/api/v1/prefs/appearance', { theme: scheme === 'dark' ? 't-dark' : 't-light', timeFormat: '24h', weekStart: '1', mailLayout: 'split', calView: 'week', calDensity: 'default' });
    await api(wc, 'PUT', '/api/v1/prefs/onboarding', { state: 'pending' });
    const w = await browserLogin(browser, W, tmp, { scale: 2, colorScheme: scheme });
    await w.waitForSelector('[data-welcome]');
    await setTheme(w).catch(() => 0);
    await w.waitForSelector('[data-welcome][data-step=name]', { timeout: 15000 }).catch(() => 0);
    await w.screenshot({ path: `${OUT}/onboarding-1-name-${scheme}.png` });
    await w.click('[data-welcome] button:has-text("Continue")'); await w.waitForSelector('[data-step=theme]'); await w.screenshot({ path: `${OUT}/onboarding-2-theme-${scheme}.png` });
    await w.click('[data-welcome] button:has-text("Continue")'); await w.waitForSelector('[data-step=signature]');
    await w.fill('#w-sig', 'Grace Uwase\nFinance lead'); await w.screenshot({ path: `${OUT}/onboarding-3-signature-${scheme}.png` });
    await w.click('[data-welcome] button:has-text("Not now")'); await w.waitForSelector('[data-step=two-step]'); await w.screenshot({ path: `${OUT}/onboarding-4-two-step-${scheme}.png` });
    await w.click('[data-welcome-2fa-start]'); await w.waitForSelector('[data-welcome] [data-qr]'); await w.screenshot({ path: `${OUT}/onboarding-4b-two-step-setup-${scheme}.png` });
    await w.click('[data-welcome-2fa-cancel]'); await w.waitForSelector('[data-welcome-2fa-start]'); await w.click('button:has-text("Not now")');
    await w.waitForSelector('[data-step=tour]'); await w.screenshot({ path: `${OUT}/onboarding-5-tour-${scheme}.png` });
    await w.context().close();
  }
  console.log('done');
} finally { await cleanup().catch(() => 0); await browser.close(); }
