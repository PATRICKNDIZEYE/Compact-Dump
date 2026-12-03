// "Bring your domain" e2e (amara@ is the admin; kwame@ receives the IT email). Uses the reserved name
// example-fllare-test.test, which cannot exist in real DNS:
//   1. Against real DNS the new domain is honestly pending: no nameservers, every record "not found yet".
//   2. "Send these steps to my IT person" sends a real email, which kwame@ receives.
//   3. The domain's authoritative DNS is then scripted through dev/dns.json (development only) so the whole path
//      runs: Cloudflare detected, one-click through a mock Cloudflare API (never the real one), existing Google MX and
//      SPF explained and merged, ownership proven, a person added on the new domain who receives mail by SMTP,
//      the "records ready" and "live" emails, and the cut-over checklist.
// Always cleans up (dev/dns.json, the person, the domain, the mail it created), also on failure.
// Screenshots: SHOTS=<dir> writes domain_*_{light,dark}.png (1440x900 @2x).
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seeded } from './consent_seed.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const DNS_FILE = path.join(here, '../../../dev/dns.json');
// A fresh worktree has no dev/ folder; the gateway reads the scripted DNS from the same path.
mkdirSync(path.dirname(DNS_FILE), { recursive: true });
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const DOMAIN = 'example-fllare-test.test';
const stamp = Date.now().toString().slice(-7);
const person = `ada-${stamp}`;
const personEmail = `${person}@${DOMAIN}`;
const CF_TOKEN = 'cf-e2e-token-0123456789abcdefghij';
const browser = await chromium.launch({ channel: 'chrome' });
let page; let personPw = null; let personId = null; const mailToClean = [];
const fail = (m) => { throw new Error(m); };

/* ---------- a mock Cloudflare API; its records are also what the scripted authoritative DNS serves ---------- */
const cf = { records: [], log: [] };
function seedCloudflare() {
  cf.records = [
    { id: 'old-mx1', type: 'MX', name: DOMAIN, content: 'aspmx.l.google.com', priority: 1, ttl: 3600 },
    { id: 'old-mx2', type: 'MX', name: DOMAIN, content: 'alt1.aspmx.l.google.com', priority: 5, ttl: 3600 },
    { id: 'old-spf', type: 'TXT', name: DOMAIN, content: '"v=spf1 include:_spf.google.com ~all"', ttl: 3600 },
  ];
}
const cfServer = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const send = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== `Bearer ${CF_TOKEN}`) return send(401, { success: false, errors: [{ message: 'Invalid API Token' }] });
    cf.log.push(`${req.method} ${url.pathname}`);
    if (url.pathname === '/user/tokens/verify') return send(200, { success: true, result: { status: 'active' } });
    if (url.pathname === '/zones') return send(200, { success: true, result: url.searchParams.get('name') === DOMAIN ? [{ id: 'zone-e2e', name: DOMAIN }] : [] });
    const m = url.pathname.match(/^\/zones\/zone-e2e\/dns_records(?:\/(.+))?$/);
    if (!m) return send(404, { success: false, errors: [{ message: 'no route' }] });
    if (req.method === 'GET') return send(200, { success: true, result: cf.records.filter((r) => r.name === url.searchParams.get('name') && r.type === url.searchParams.get('type')) });
    if (req.method === 'POST') { const b = JSON.parse(body); b.id = `r${cf.records.length + 1}-${Date.now() % 1000}`; if (b.proxied) fail('a mail record was proxied'); cf.records.push(b); return send(200, { success: true, result: b }); }
    if (req.method === 'PUT') { const b = JSON.parse(body); const i = cf.records.findIndex((r) => r.id === m[1]); b.id = m[1]; cf.records[i] = b; return send(200, { success: true, result: b }); }
    if (req.method === 'DELETE') { cf.records = cf.records.filter((r) => r.id !== m[1]); return send(200, { success: true, result: {} }); }
  });
});
await new Promise((r) => cfServer.listen(0, '127.0.0.1', r));
const CF_API = `http://127.0.0.1:${cfServer.address().port}`;

/* ---------- the scripted authoritative DNS (dev/dns.json) ---------- */
function writeDns({ ns, records = {}, ttl = 300 }) {
  writeFileSync(DNS_FILE, JSON.stringify({ cloudflareApi: CF_API, domains: { [DOMAIN]: { ns, ttl, records } } }, null, 1));
}
/** What Cloudflare would serve: the mock's records, as the authoritative nameservers answer them. */
function publishFromCloudflare() {
  const records = {};
  const add = (k, v) => { (records[k] ||= []).push(v); };
  for (const r of cf.records) {
    const name = r.name.toLowerCase();
    if (r.type === 'TXT') add(`${name}|TXT`, r.content.replace(/^"|"$/g, ''));
    else if (r.type === 'MX') add(`${name}|MX`, `${r.priority} ${r.content}`);
    else if (r.type === 'CNAME') add(`${name}|CNAME`, r.content);
    else if (r.type === 'SRV') add(`${name}|SRV`, `${r.data.priority} ${r.data.weight} ${r.data.port} ${r.data.target}`);
  }
  const ttl = Math.min(...cf.records.filter((r) => r.type === 'MX').map((r) => r.ttl === 1 ? 300 : r.ttl), 300);
  writeDns({ ns: ['dara.ns.cloudflare.com', 'tim.ns.cloudflare.com'], records, ttl: cf.records.some((r) => r.id.startsWith('old-mx')) ? 3600 : 300 });
  return ttl;
}

/* ---------- helpers ---------- */
const api = (method, p, body, extra = {}) => page.evaluate(async ([method, p, body, extra]) => {
  const r = await fetch(p, { method, headers: { 'x-fllare-request': '1', ...(body ? { 'content-type': 'application/json' } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
}, [method, p, body, extra]);
const jmapAs = async (user, pw, calls, using = ['urn:ietf:params:jmap:mail']) => {
  const ctx = await seeded(browser);
  try {
    const login = await ctx.request.post(BASE + '/api/v1/auth/login', { data: { email: user, password: pw } });
    if (!login.ok()) fail(`${user} could not sign in (${login.status()})`);
    const s = await (await ctx.request.get(BASE + '/jmap/session')).json();
    const acc = s.primaryAccounts['urn:ietf:params:jmap:mail'];
    const r = await ctx.request.post(BASE + '/jmap/', { headers: { 'x-fllare-request': '1' }, data: { using: ['urn:ietf:params:jmap:core', ...using], methodCalls: calls.map(([n, a, t]) => [n, { accountId: acc, ...a }, t]) } });
    return (await r.json()).methodResponses;
  } finally { await ctx.close(); }
};
async function findMail(user, pw, subjectPart, tries = 30) {
  for (let i = 0; i < tries; i++) {
    const r = await jmapAs(user, pw, [['Email/query', { filter: { text: subjectPart }, limit: 10 }, 'q'], ['Email/get', { '#ids': { resultOf: 'q', name: 'Email/query', path: '/ids' }, properties: ['subject', 'from', 'to', 'receivedAt'] }, 'g']]);
    const hit = (r[1][1].list || []).find((e) => e.subject.includes(subjectPart));
    if (hit) return hit;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}
async function destroyMail(user, pw, subjectPart) {
  const r = await jmapAs(user, pw, [['Email/query', { filter: { text: subjectPart }, limit: 20 }, 'q']]);
  const ids = r[0][1].ids || [];
  if (ids.length) await jmapAs(user, pw, [['Email/set', { destroy: ids }, 'd']]);
}
async function theme(t) { await page.evaluate((t) => { document.documentElement.classList.remove('t-light', 't-dark', 'dark'); document.documentElement.classList.add(t); if (t === 't-dark') document.documentElement.classList.add('dark'); }, t); }
async function shot(name, full = false) {
  if (!SHOTS) return;
  for (const t of ['t-light', 't-dark']) {
    await theme(t);
    await page.mouse.move(1, 1); await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/domain_${name}_${t === 't-light' ? 'light' : 'dark'}.png`, fullPage: full });
  }
  await theme('t-light');
}
const detail = () => page.locator(`[data-admin-page=domain][data-domain="${DOMAIN}"]`);
const state = () => detail().getAttribute('data-domain-state');
const rec = (id) => page.locator(`[data-record="${id}"]`);
async function checkNow() { await page.click('[data-check-now]'); await page.waitForFunction(() => !document.querySelector('[data-check-now] svg.animate-spin'), null, { timeout: 30000 }); await page.waitForTimeout(300); }
const recStatus = async (id) => rec(id).getAttribute('data-status');
const section = (s) => s;

try {
  const ctx = await seeded(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => localStorage.setItem('fllare.splits', JSON.stringify({ enabled: false, inactive: [], custom: [] })));
  page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(BASE + '/#/mail');
  await page.fill('#email', 'amara@fllare.test'); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.fill('#password', 'fllare-dev-1'); await page.click('button[type=submit]');
  await page.waitForSelector('.mail-list-head h1', { timeout: 20000 });
  if (existsSync(DNS_FILE)) unlinkSync(DNS_FILE);

  /* 0. The checklist offers the wizard. */
  const prefs = (await api('GET', '/api/v1/prefs')).json;
  const hadHidden = prefs && prefs['admin.firstrun.hidden'];
  if (hadHidden) await api('DELETE', '/api/v1/prefs/admin.firstrun.hidden');
  await page.goto(BASE + '/#/admin/overview');
  await page.waitForSelector('[data-admin-page=overview]', { timeout: 20000 });
  await page.waitForSelector('[data-first-run]', { timeout: 10000 }).catch(() => null);
if (await page.locator('[data-first-run]').count()) {
    if (!(await page.locator('[data-first-run] [data-step=domain]').count())) fail('the first-run checklist has no "Bring your own domain" step');
    await page.click('[data-first-run] [data-step=domain] button:has-text("Add a domain")');
    await page.waitForSelector('[data-add-domain]', { timeout: 10000 }).catch(() => fail('the checklist step did not open the Add domain dialog'));
    await page.keyboard.press('Escape');
    console.log('0. The Overview checklist step opens the Add domain dialog');
  } else console.log('0. (checklist already complete in this workspace; skipped)');
  if (hadHidden) await api('PUT', '/api/v1/prefs/admin.firstrun.hidden', true).catch(() => undefined);

  /* 1. Add the domain: pending against real DNS. */
  await page.goto(BASE + '/#/admin/domains');
  await page.waitForSelector('[data-domain-row="fllare.test"]', { timeout: 20000 });
  await shot('list');
  await page.click('[data-add-domain-open]');
  await page.waitForSelector('[data-add-domain]');
  await page.fill('#ad-domain', ` https://${DOMAIN.toUpperCase()}/ `);
  if (!(await page.textContent('[data-add-domain]')).includes(`We’ll use ${DOMAIN}`)) fail('the dialog did not clean the pasted domain');
  await shot('add_dialog');
  await page.click('[data-add-domain] button[type=submit]');
  await page.waitForSelector(`[data-domain="${DOMAIN}"]`, { timeout: 60000 }).catch(async () => fail('adding the domain did not open its page: ' + page.url() + ' ' + (await page.locator('[data-add-domain]').innerText().catch(() => '(no dialog)')).slice(0, 300)));
  if ((await state()) !== 'pending') fail('a domain with no DNS must be pending, got ' + (await state()));
  const verifyText = await page.textContent('[data-verification]');
  if (!verifyText.includes(`_fllare-verify.${DOMAIN}`) || !verifyText.includes('fllare-verification=')) fail('no verification TXT shown');
  for (const id of ['verify', 'mx', 'spf', 'dkim:v1-ed25519-20261130', 'dmarc', 'mta_sts_txt', 'mta_sts_host', 'tls_rpt', 'autoconfig', 'autodiscover']) {
    // DKIM selector dates differ per day: match the group instead of the date.
    const sel = id.startsWith('dkim:') ? '[data-record^="dkim:"]' : `[data-record="${id}"]`;
    if (!(await page.locator(sel).count())) fail('missing record row ' + id);
  }
  if ((await page.locator('[data-record^="dkim:"]').count()) !== 2) fail('expected two DKIM keys (Ed25519 and RSA)');
  const dmarc = await rec('dmarc').textContent();
  if (!dmarc.includes('p=none') || !dmarc.includes(`rua=mailto:dmarc@${DOMAIN}`)) fail('DMARC should start at p=none and report to the DMARC mailbox: ' + dmarc);
  const statuses = await page.locator('[data-record]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')));
  if (!statuses.every((s) => s === 'missing')) fail('against real DNS for a reserved name every record must read "not found yet": ' + statuses.join());
  if (!(await page.locator('[data-warning=no-nameservers]').count())) fail('no "no nameservers found" explanation');
  if (!(await page.locator('[data-registrar=unknown]').count())) fail('registrar must be unknown without nameservers');
  if (await page.locator('[data-cutover]').count()) fail('cut-over shows before the domain is verified');
  console.log(`1. ${DOMAIN} added: Stalwart keys made, ${statuses.length} records listed, all "not found yet", no nameservers, pending`);
  await shot('pending', true);

  /* 2. Send these steps to my IT person (a real email, delivered to kwame@). */
  await page.click('[data-send-steps-open]');
  await page.waitForSelector('[data-send-steps]');
  await page.fill('#ss-to', 'not-an-address');
  await page.click('[data-send-steps] button[type=submit]');
  await page.waitForSelector('[data-send-steps] [role=alert]', { timeout: 10000 }).catch(() => fail('a bad address was not refused'));
  await page.fill('#ss-to', 'kwame@fllare.test'); await page.fill('#ss-note', 'Please add these before Friday.');
  await shot('send_steps');
  await page.click('[data-send-steps] button[type=submit]');
  await page.waitForSelector('[data-send-steps]', { state: 'detached', timeout: 20000 }).catch(() => fail('the send dialog did not close'));
  const got = await findMail('kwame@fllare.test', 'fllare-dev-1', `DNS records to add for ${DOMAIN}`);
  if (!got) fail('kwame@ did not receive the steps email');
  mailToClean.push(['kwame@fllare.test', 'fllare-dev-1', `DNS records to add for ${DOMAIN}`], ['amara@fllare.test', 'fllare-dev-1', `DNS records to add for ${DOMAIN}`]);
  if (!got.from.some((f) => f.email === 'amara@fllare.test')) fail('the email was not sent from the admin’s address');
  console.log('2. "Send these steps to my IT person" delivered a real email from amara@ to kwame@');

  /* 2b. Another registrar: the same domain delegated to GoDaddy gets GoDaddy's instructions and no Cloudflare push. */
  writeDns({ ns: ['ns57.domaincontrol.com', 'ns58.domaincontrol.com'] });
  await checkNow();
  if (!(await page.locator('[data-registrar=godaddy]').count())) fail('GoDaddy was not detected from domaincontrol.com nameservers');
  if (!(await page.textContent('[data-registrar-steps]')).includes('GoDaddy adds the domain itself')) fail('GoDaddy instructions missing');
  if (await page.locator('[data-cloudflare] [data-cf-apply]').count()) fail('Cloudflare one-click is open for a GoDaddy domain');
  if ((await page.locator('[data-warning=no-nameservers]').count()) !== 0) fail('"no nameservers" shown although they were found');
  await shot('registrar_godaddy', true);
  console.log('2b. GoDaddy detected from its nameservers, with GoDaddy-specific steps');

  /* 3. Authoritative DNS says Cloudflare: detection, instructions, and one-click through a mock Cloudflare API. */
  seedCloudflare();
  writeDns({ ns: ['dara.ns.cloudflare.com', 'tim.ns.cloudflare.com'], records: { [`${DOMAIN}|MX`]: ['1 aspmx.l.google.com', '5 alt1.aspmx.l.google.com'], [`${DOMAIN}|TXT`]: ['v=spf1 include:_spf.google.com ~all'] }, ttl: 3600 });
  await checkNow();
  if (!(await page.locator('[data-registrar=cloudflare]').count())) fail('Cloudflare was not detected from the nameservers');
  if (!(await page.textContent('[data-registrar=cloudflare]')).includes('dara.ns.cloudflare.com')) fail('nameservers are not listed');
  if ((await recStatus('mx')) !== 'conflict') fail('existing Google MX should be a conflict, got ' + (await recStatus('mx')));
  if ((await recStatus('spf')) !== 'conflict') fail('existing SPF without Compact should be a conflict');
  if (!(await rec('spf').textContent()).includes('v=spf1 include:_spf.google.com mx ~all')) fail('SPF merge suggestion missing');
  for (const w of ['mx-existing', 'spf-existing']) if (!(await page.locator(`[data-warning=${w}]`).count())) fail('missing warning ' + w);
  if (!(await page.locator('[data-warning=no-nameservers]').count()) === false) fail('stale "no nameservers" warning');
  console.log('3a. Cloudflare detected from the nameservers; existing MX and SPF explained, merged SPF suggested');
  await shot('registrar_cloudflare', true);

  // Wrong token first, then the right one.
  await page.fill('#cf-token', 'cf-wrong-token-0123456789abcdefghij');
  await page.click('[data-cf-verify]');
  await page.waitForSelector('[data-cf-error]', { timeout: 15000 }).catch(() => fail('a bad token was not explained'));
  if ((await page.textContent('[data-cf-error]')).includes('wrong-token')) fail('the token was echoed back');
  await page.fill('#cf-token', CF_TOKEN);
  await page.click('[data-cf-verify]');
  await page.waitForSelector('[data-cf-zone]', { timeout: 15000 }).catch(() => fail('a good token was not accepted'));
  await shot('cloudflare_token');
  await page.click('[data-cf-apply]');
  await page.waitForSelector('[data-cf-result]', { timeout: 60000 }).catch(() => fail('no Cloudflare result'));
  const outcomes = await page.locator('[data-cf-result] [data-outcome]').evaluateAll((els) => els.map((e) => e.getAttribute('data-outcome')));
  if (outcomes.includes('failed')) fail('Cloudflare writes failed: ' + (await page.textContent('[data-cf-result]')));
  if (!outcomes.includes('created') || !outcomes.includes('updated') || !outcomes.includes('kept')) fail('expected created, updated (SPF merge) and kept (MX): ' + outcomes.join());
  await shot('cloudflare_result', true);
  // The mock Cloudflare now holds the truth: one SPF record, merged; old MX untouched; mail records DNS-only.
  const spf = cf.records.filter((r) => r.type === 'TXT' && r.name === DOMAIN && /v=spf1/.test(r.content));
  if (spf.length !== 1 || !spf[0].content.includes('include:_spf.google.com mx')) fail('SPF was not merged into the single record: ' + JSON.stringify(spf));
  if (cf.records.filter((r) => r.type === 'MX').length !== 2) fail('the old MX must be untouched before the cut-over');
  if (!cf.records.some((r) => r.name === `_fllare-verify.${DOMAIN}`)) fail('the ownership TXT was not written');
  if (cf.records.some((r) => r.proxied)) fail('a mail record was proxied');
  if (JSON.stringify(cf.log).includes(CF_TOKEN)) fail('token in log');
  console.log(`3b. Cloudflare one-click: ${outcomes.length} records written to the mock zone (SPF merged into the existing record, MX left alone, nothing proxied)`);

  // Propagation: the authoritative nameservers now serve what Cloudflare holds.
  publishFromCloudflare();
  await checkNow();
  if ((await state()) !== 'records_ready') fail('after the records propagate the domain should be "records ready", got ' + (await state()));
  if ((await recStatus('spf')) !== 'ok' || (await recStatus('verify')) !== 'ok') fail('SPF and ownership should read Found');
  if ((await recStatus('mx')) !== 'conflict') fail('MX must still be the old provider');
  if (!(await page.locator('[data-cutover]').count())) fail('cut-over panel is missing once the domain is verified');
  const ready = await findMail('amara@fllare.test', 'fllare-dev-1', `${DOMAIN}: records are ready`);
  if (!ready) fail('the "records are ready, mail still goes to your old provider" email did not arrive');
  mailToClean.push(['amara@fllare.test', 'fllare-dev-1', `${DOMAIN}: records are ready`]);
  console.log('3c. Authoritative check sees every required record except MX; the admin was emailed "records are ready"');
  await page.waitForSelector('[data-cutover-step=ttl][data-status=todo]');
  await shot('records_status', true);
  await page.locator('[data-cutover]').scrollIntoViewIfNeeded();
  await shot('cutover_start');

  /* 4. A person on the new domain: created, and mail is delivered to the address. */
  await page.goto(BASE + '/#/admin/people');
  await page.waitForSelector('[data-add-person]', { timeout: 15000 });
  await page.click('[data-add-person]');
  await page.fill('#a-first', 'Ada'); await page.fill('#a-last', `QA ${stamp}`); await page.fill('#a-local', person);
  await page.click('#a-domain'); await page.click(`[role=option]:has-text("${DOMAIN}")`);
  await shot('add_person_on_domain');
  await page.click('[role=dialog] button[type=submit]');
  await page.waitForSelector('.secret-box code', { timeout: 15000 }).catch(() => fail('could not add a person on the new domain'));
  personPw = (await page.textContent('.secret-box code')).trim();
  await page.click('[role=dialog] button:has-text("Done")');
  await page.waitForSelector(`.people-table tr[data-email="${personEmail}"]`, { timeout: 15000 }).catch(() => fail('the new person is not listed in People'));
  personId = (await api('GET', '/api/v1/admin/users')).json.find((u) => u.email === personEmail)?.id;
  execFileSync('python3', ['-c', `
import smtplib
from email.message import EmailMessage
m = EmailMessage(); m["From"] = "amara@fllare.test"; m["To"] = "${personEmail}"; m["Subject"] = "Hello on the new domain ${stamp}"
m.set_content("This was delivered over SMTP to a domain added in the wizard.")
with smtplib.SMTP("127.0.0.1", 2525, timeout=240) as s: s.send_message(m)
`]);
  const hello = await findMail(personEmail, personPw, `Hello on the new domain ${stamp}`);
  if (!hello) fail(`mail to ${personEmail} was not delivered`);
  console.log(`4. ${personEmail} created from People (domain picker) and received mail over SMTP`);

  /* 5. Cut-over: switch MX with Cloudflare, then the domain is live. */
  await page.goto(BASE + `/#/admin/domains/${DOMAIN}`);
  await page.waitForSelector(`[data-domain="${DOMAIN}"] [data-cutover]`, { timeout: 20000 });
  await page.click('[data-cutover] button:has-text("Switch with Cloudflare")');
  await page.fill('#cf-token', CF_TOKEN);
  await page.click('[data-cf-verify]'); await page.waitForSelector('[data-cf-zone]');
  if (!(await page.isChecked('[aria-label="Also switch the MX record now"]'))) fail('"also switch MX" should be ticked when coming from the cut-over');
  await page.click('[data-cf-apply]'); await page.waitForSelector('[data-cf-result]', { timeout: 60000 });
  const mx = cf.records.filter((r) => r.type === 'MX');
  if (mx.length !== 1 || !/^mail\./.test(mx[0].content)) fail('MX was not switched to Compact: ' + JSON.stringify(mx));
  mx[0].ttl = 300; publishFromCloudflare();
  await checkNow();
  if ((await state()) !== 'live') fail('with MX switched the domain should be live, got ' + (await state()));
  const live = await findMail('amara@fllare.test', 'fllare-dev-1', `${DOMAIN} is set up`);
  if (!live) fail('the "set up and receiving mail" email did not arrive');
  mailToClean.push(['amara@fllare.test', 'fllare-dev-1', `${DOMAIN} is set up`]);
  await page.waitForSelector('[data-cutover-step=mx][data-status=done]');
  await shot('live', true);
  console.log('5. MX switched through Cloudflare; the authoritative check turns the domain live and the admin is emailed');

  /* 6. The list shows both domains. */
  await page.goto(BASE + '/#/admin/domains');
  await page.waitForSelector(`[data-domain-row="${DOMAIN}"][data-status=live]`, { timeout: 20000 });
  if (!(await page.textContent(`[data-domain-row="${DOMAIN}"]`)).includes('Cloudflare')) fail('the list does not say where DNS is hosted');
  await shot('list_two');
  console.log('6. Domains list shows both domains with status, records and registrar');
  /* 7. Settings has the person-level import page. */
  await page.goto(BASE + '/#/mail');
  await page.waitForSelector('.mail-list-head h1');
  await page.click('.nav-account'); await page.click('[role=menuitem]:has-text("Settings")'); await page.waitForSelector('[data-settings]');
  await page.click('[data-settings-nav] button:has-text("Import mail and contacts")');
  await page.waitForSelector('[data-self-import]', { timeout: 10000 }).catch(() => fail('Settings > Import did not open'));
  await shot('settings_import');
  console.log('7. Settings > Import mail and contacts opens for any person');
  console.log('PASS');
} catch (e) {
  console.error('FAIL:', e.message);
  process.exitCode = 1;
} finally {
  // Clean up everything this run created.
  try { if (existsSync(DNS_FILE)) unlinkSync(DNS_FILE); } catch {}
  try {
    if (page) {
      if (personId) { await api('DELETE', `/api/v1/admin/users/${personId}`, undefined, { 'x-fllare-confirm': personEmail }); }
      else { const u = (await api('GET', '/api/v1/admin/users')).json?.find?.((x) => x.email === personEmail); if (u) await api('DELETE', `/api/v1/admin/users/${u.id}`, undefined, { 'x-fllare-confirm': personEmail }); }
      const del = await api('DELETE', `/api/v1/admin/domains/${DOMAIN}`, undefined, { 'x-fllare-confirm': DOMAIN });
      if (del.status !== 204 && del.status !== 404) console.error('could not remove the domain:', del.status, JSON.stringify(del.json));
    }
  } catch (e) { console.error('cleanup (domain):', e.message); }
  for (const [u, p, s] of mailToClean) { try { await destroyMail(u, p, s); } catch (e) { console.error('cleanup (mail):', e.message); } }
  cfServer.close();
  await browser.close();
}
