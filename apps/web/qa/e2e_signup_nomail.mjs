// Signup without a business email, on throwaway reserved names (never real DNS, never mailed):
//   b) "I have a domain but no email yet": a personal-style contact address (personal-<ts>.test), the domain
//      nomail-<ts>.test and a chosen mailbox name. The workspace is created pending: the setup flow explains the
//      locks and the deadline, inviting is refused by the server and the team step is locked, the owner signs in
//      with the contact address as well as the mailbox address. Publishing the ownership TXT (dev/dns.json) and
//      "Check now" proves it, and inviting works.
//   c) "I don't have a domain yet": the guidance screen (registrars, no purchase button), "Email me a link to
//      continue" (read from the gateway log: development only), the link opened in another browser continues the
//      same signup, and the old browser's draft stops working.
// Always cleans up (dev/dns.json, workspaces, mailboxes, domains, drafts, contact rows), also on failure.
// Screenshots: SHOTS=<dir> writes nomail_*.png (1440x900 @2x, light + dark).
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seeded } from './consent_seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(here, '../../..');
const DNS_FILE = path.join(ROOT, 'dev/dns.json');
// A fresh worktree has no dev/ folder; the gateway reads the scripted DNS from the same path.
mkdirSync(path.dirname(DNS_FILE), { recursive: true });
const LOG = process.env.GATEWAY_LOG || '/tmp/fllare_qa/gateway.log';
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const ts = Date.now().toString().slice(-8);
const PERSONAL = `personal-${ts}.test`;
const DOMAIN = `nomail-${ts}.test`;
const CONTACT = `grace.u@${PERSONAL}`;
const MAILBOX = `boss@${DOMAIN}`;
const CONTACT_C = `kofi@${PERSONAL}`;
const PW = 'Blue-harbour-lantern-42';
const fail = (m) => { throw new Error(m); };
const browser = await chromium.launch({ channel: 'chrome' });
const contexts = [];

async function theme(p, t) { await p.evaluate((t) => { document.documentElement.classList.remove('t-light', 't-dark', 'dark'); document.body.className = t; document.documentElement.classList.add(t); if (t === 't-dark') document.documentElement.classList.add('dark'); for (const r of document.querySelectorAll('.root')) { r.classList.remove('t-light', 't-dark'); r.classList.add(t); } }, t); }
async function shot(p, name) {
  if (!SHOTS) return;
  for (const t of ['t-light', 't-dark']) {
    await theme(p, t);
    await p.mouse.move(1, 1); await p.waitForTimeout(250);
    await p.screenshot({ path: `${SHOTS}/nomail_${name}_${t === 't-light' ? 'light' : 'dark'}.png` });
  }
  await theme(p, 't-light');
}
const api = (p, method, url, body) => p.evaluate(async ([method, url, body]) => {
  const r = await fetch(url, { method, headers: { 'x-fllare-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}, [method, url, body]);
/** The newest development-only secret (code or link) mailed to `to`, from the gateway log. */
function secretFor(to) {
  const lines = readFileSync(LOG, 'utf8').split('\n').filter((l) => l.includes('DEV ONLY system mail') && l.includes(to));
  const m = lines.at(-1)?.match(/secret="?([^"\s]+)"?/);
  return m ? m[1] : null;
}
async function waitFor(f, what, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 300)); }
  fail(`timed out waiting for ${what}`);
}
async function newPage() {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  contexts.push(ctx);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  return p;
}
async function about(p, email, name) {
  await p.goto(BASE + '/signup');
  await p.waitForSelector('[data-step-form=about]');
  await p.fill('#su-name', name);
  await p.fill('#su-email', email);
  await p.fill('#su-title', 'Founder');
  await p.click('button[type=submit]');
  await p.waitForSelector('[data-step-form=company]');
}
async function company(p) {
  await p.fill('#co-name', 'Nomail Trading');
  await p.click('label:has-text("1–9")');
  await p.click('#co-industry'); await p.click('[role=option]:has-text("Retail and e-commerce")');
  await p.fill('#co-boxes', '3');
  await p.click('label:has-text("No email yet")');
}

try {
  if (existsSync(DNS_FILE)) unlinkSync(DNS_FILE);

  /* b) A domain without email. */
  const page = await newPage();
  await about(page, CONTACT, 'Grace Uwase');
  await company(page);
  await page.click('[data-domain-choice=no_email]');
  await page.fill('#co-domain', 'gmail.com');
  await page.click('button[type=submit]');
  const refused = await (await page.waitForSelector('[data-domain-error]')).textContent();
  if (!refused.includes('personal email provider')) fail(`free mail as a domain: ${refused}`);
  await page.fill('#co-domain', `https://www.${DOMAIN}/`);
  if ((await page.inputValue('#co-local')) !== 'grace') fail('the mailbox name should default from the name');
  await page.fill('#co-local', 'boss');
  await page.waitForSelector('[data-pending-note]');
  await shot(page, 'company_b');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-step-form=verify][data-verify-target=contact]');
  const code = await waitFor(() => secretFor(CONTACT), 'the code to the contact address');
  await page.fill('#su-code', code);
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-step-form=secure]');
  await page.fill('#su-password', PW);
  await page.click('[data-accept-terms]');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-review-pending]');
  if ((await page.getAttribute('[data-review-proof]', 'data-review-proof')) !== 'pending') fail('review should say the domain is not proven');
  await shot(page, 'review_b');
  await page.click('button[type=submit]');
  await page.waitForSelector('[data-setup] [data-claim-note]', { timeout: 60000 });
  await shot(page, 'domain_pending');
  const ob = (await api(page, 'GET', '/api/v1/onboarding')).json;
  if (!ob.claim?.pending || ob.claim.daysLeft !== 14) fail(`claim: ${JSON.stringify(ob.claim)}`);
  const inv = await api(page, 'POST', '/api/v1/admin/invites', { people: [{ email: `ben@${DOMAIN}` }] });
  if (inv.status !== 403 || inv.json?.error?.code !== 'domain_unproven') fail(`inviting before proof: ${inv.status} ${JSON.stringify(inv.json)}`);
  await page.click('[data-domain-later]');
  await page.waitForSelector('[data-setup-step=import]');
  await page.click('[data-setup-step=import] [data-skip]');
  await page.waitForSelector('[data-team-locked]');
  await shot(page, 'team_locked');

  // The contact address signs in too.
  const other = await newPage();
  const r = await other.request.post(BASE + '/api/v1/auth/login', { data: { email: CONTACT, password: PW } });
  if (r.status() !== 200 || (await r.json()).username !== MAILBOX) fail(`sign-in with the contact address: ${r.status()}`);

  // Prove it with the ownership record (scripted DNS, development only).
  const report = (await api(page, 'GET', `/api/v1/admin/domains/${DOMAIN}`)).json;
  const records = {};
  for (const rec of report.records.filter((x) => x.required && x.group !== 'mx')) (records[`${rec.name}|${rec.type}`] ||= []).push(rec.value);
  writeFileSync(DNS_FILE, JSON.stringify({ domains: { [DOMAIN]: { ns: ['ns1.example-dns.test', 'ns2.example-dns.test'], ttl: 300, records } } }));
  const checked = await api(page, 'POST', `/api/v1/admin/domains/${DOMAIN}/check`, {});
  if (!checked.json?.verified) fail(`domain not proven after publishing: ${JSON.stringify(checked.json?.verification)}`);
  const ob2 = (await api(page, 'GET', '/api/v1/onboarding')).json;
  if (ob2.claim.pending || ob2.claim.proof !== 'dns') fail(`claim after proof: ${JSON.stringify(ob2.claim)}`);
  const inv2 = await api(page, 'POST', '/api/v1/admin/invites', { people: [{ email: `ben@${DOMAIN}` }] });
  if (inv2.status !== 200 || inv2.json.results[0].status !== 'invited') fail(`inviting after proof: ${JSON.stringify(inv2.json)}`);

  /* c) No domain yet. */
  const pc = await newPage();
  await about(pc, CONTACT_C, 'Kofi Mensah');
  await company(pc);
  await pc.click('[data-domain-choice=none]');
  await pc.click('button[type=submit]');
  await pc.waitForSelector('[data-step-form=no_domain] [data-registrars]');
  if (await pc.$('text=/buy|purchase/i')) fail('no purchase button may be shown');
  await shot(pc, 'no_domain');
  await pc.click('[data-resume-link]');
  await pc.waitForSelector('[data-resume-sent]');
  await shot(pc, 'no_domain_sent');
  const link = await waitFor(() => secretFor(CONTACT_C), 'the resume link');
  if (!link.includes('/signup#resume=')) fail(`resume link: ${link}`);
  const later = await newPage();
  await later.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
  await later.waitForSelector('[data-step-form=no_domain]');
  await later.click('text=I have a domain now');
  await later.waitForSelector('[data-step-form=company]');
  if ((await later.inputValue('#co-name')) !== 'Nomail Trading') fail('the resumed draft lost the company answers');
  const stale = await pc.evaluate(async () => (await fetch('/api/v1/signup/draft', { headers: { 'x-fllare-signup': localStorage.getItem('fllare.signup') ?? '' } })).status);
  if (stale !== 404) fail(`the first browser's draft should stop working after resuming elsewhere (${stale})`);

  console.log(`e2e signup without business email ok: ${MAILBOX} pending then proven by DNS, contact sign-in, locks; no-domain guidance and resume link`);
} finally {
  try { if (existsSync(DNS_FILE)) unlinkSync(DNS_FILE); } catch {}
  for (const c of contexts) { try { await c.request.post(BASE + '/api/v1/auth/logout', { headers: { 'x-fllare-request': '1' } }); } catch {} }
  for (const d of [DOMAIN, PERSONAL]) {
    try { execFileSync('python3', [path.join(ROOT, 'scripts/e2e_cleanup_workspace.py'), d], { stdio: 'inherit' }); } catch (e) { console.error('cleanup:', e.message); }
  }
  await browser.close();
}
