// Screenshots of the rebranded auth, legal, consent and "stuck" helper screens: 1440×900 @2x and 390×844 @3x, light
// and dark. Signup drafts, invitations and refusals are served from fixtures (page.route) so nothing is written
// to the shared gateway; sign-in uses the real dev account.
// Usage: FLLARE_URL=http://127.0.0.1:5190 node qa/auth_rebrand_shots.mjs [outDir] [only-prefix]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const out = process.argv[2] || path.join(here, '../../../../Fllare_Design/auth_rebrand');
const only = process.argv[3];
mkdirSync(out, { recursive: true });
const CHOSEN = JSON.stringify({ v: 1, necessary: true, preferences: true, analytics: false, at: '2026-12-01T00:00:00.000Z', policy: '2026-12-01-draft' });

const DRAFT = {
  email: 'grace@gmail.com', contact: 'grace@gmail.com', domain: 'acme-studio.com',
  about: { name: 'Grace Lin', title: 'Founder', phone: '' },
  company: { companyName: 'Acme Studio', website: 'acme-studio.com', size: '10-49', industry: 'Professional services', currentProvider: 'google', plannedMailboxes: 12, country: '' },
  domainChoice: 'email', workEmail: 'grace@acme-studio.com', localPart: 'grace', mailbox: 'grace@acme-studio.com', contested: false, proof: null,
  dnsRecord: null, claimDays: 14, step: 'verify', verified: false, codeSent: true, resendIn: 85, sendsLeft: 4,
  work: { needed: true, verified: false, codeSent: false, resendIn: 0 }, twoFactor: 'off', twoFactorAvailable: true,
  suggested: { workspaceName: 'Acme Studio', website: 'acme-studio.com', domain: 'acme-studio.com', localPart: 'grace' },
  termsVersion: '2026-12-01-draft', minPasswordLength: 10, delivery: 'sent',
};
const REPORT = {
  domain: 'acme-studio.com', primary: true, status: 'pending', verified: false, recordsReady: false,
  verification: { name: '_fllare-verify.acme-studio.com', value: 'fllare-verify=3f9c2a', status: 'missing', detail: '' },
  nameservers: ['ns41.domaincontrol.com', 'ns42.domaincontrol.com'], delegated: true,
  registrar: { id: 'godaddy', name: 'GoDaddy', url: 'https://dcc.godaddy.com/control/portfolio', oneClick: false, notes: ['Use @ for the domain itself.'],
    steps: ['Open My Products, then DNS next to the domain.', 'Choose Add New Record and pick the type.', 'Enter the host in Name (use @ for the bare domain) and the value.', 'Edit the existing SPF record instead of adding a second one.'] },
  genericSteps: [], warnings: [], mailHost: 'mail.fllare.test', spfLookups: null, checkedAt: null, nextCheckAt: null, addedAt: null,
  mx: { hosts: ['aspmx.l.google.com'], ttl: 3600, ours: false, elsewhere: true },
  records: [
    { id: 'verify', group: 'verify', type: 'TXT', name: '_fllare-verify.acme-studio.com', value: 'fllare-verify=3f9c2a71d0', purpose: 'Ownership', required: true, status: 'missing', detail: '', found: [] },
    { id: 'spf', group: 'spf', type: 'TXT', name: 'acme-studio.com', value: 'v=spf1 include:_spf.google.com include:spf.fllare.test ~all', purpose: 'SPF', required: true, status: 'conflict', detail: '', found: ['v=spf1 include:_spf.google.com ~all'] },
    { id: 'dkim', group: 'dkim', type: 'TXT', name: 'fllare._domainkey.acme-studio.com', value: 'v=DKIM1; k=ed25519; p=11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=', purpose: 'DKIM', required: true, status: 'missing', detail: '', found: [] },
    { id: 'dmarc', group: 'dmarc', type: 'TXT', name: '_dmarc.acme-studio.com', value: 'v=DMARC1; p=none; rua=mailto:dmarc@acme-studio.com', purpose: 'DMARC', required: true, status: 'missing', detail: '', found: [] },
  ],
};

const browser = await chromium.launch({ channel: 'chrome' });
const SIZES = [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }], ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }]];

async function scene(name, fn, { consent = true, signupToken = false } = {}) {
  if (only && !name.startsWith(only)) return;
  for (const theme of ['t-light', 't-dark']) {
    for (const [size, opts] of SIZES) {
      const ctx = await browser.newContext(opts);
      await ctx.addInitScript(([t, c, s]) => {
        localStorage.setItem('fllare.theme', t);
        if (c) localStorage.setItem('fllare.consent', c);
        if (s) localStorage.setItem('fllare.signup', 'fixture');
      }, [theme, consent ? CHOSEN : null, signupToken]);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => console.log('pageerror', name, e.message));
      try {
        await fn(page, { size, theme });
        await page.mouse.move(0, 0).catch(() => {});
        await page.waitForTimeout(500);
        const file = `${name}_${theme === 't-light' ? 'light' : 'dark'}_${size}.png`;
        await page.screenshot({ path: path.join(out, file) });
        console.log('saved', file);
      } catch (e) { console.log('FAILED', name, theme, size, e.message.split('\n')[0]); }
      await ctx.request.post(BASE + '/api/v1/auth/logout', { headers: { 'x-fllare-request': '1' } }).catch(() => {});
      await ctx.close();
    }
  }
}

const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const signupDraft = async (page, draft) => {
  await page.route('**/api/v1/signup/draft', (r) => r.fulfill(json(draft)));
  await page.route('**/api/v1/signup/code', (r) => r.fulfill(json(draft)));
};
const signInAs = async (page, email, password) => {
  await page.fill('#email', email); await page.click('button[type=submit]');
  await page.waitForSelector('#password'); await page.fill('#password', password); await page.click('button[type=submit]');
};

await scene('01_signin', async (p) => { await p.goto(BASE + '/'); await p.waitForSelector('#email'); });
await scene('02_consent_banner', async (p) => { await p.goto(BASE + '/'); await p.waitForSelector('[data-cookie-consent=banner]'); }, { consent: false });
await scene('03_consent_customise', async (p) => { await p.goto(BASE + '/'); await p.click('[data-consent=customise]'); await p.waitForSelector('[data-cookie-consent=customise]'); }, { consent: false });
await scene('04_signin_password', async (p) => {
  await p.goto(BASE + '/'); await p.fill('#email', 'kwame@fllare.test'); await p.click('button[type=submit]'); await p.waitForSelector('#password');
});
await scene('05_signin_two_step', async (p) => {
  await p.route('**/api/v1/auth/login', (r) => r.fulfill(json({ twoFactor: 'verify', challenge: 'fixture' })));
  await p.goto(BASE + '/'); await signInAs(p, 'kwame@fllare.test', 'fixture-password'); await p.waitForSelector('[data-two-step=verify]');
});
await scene('06_signin_sso_error', async (p) => { await p.goto(BASE + '/#sso_error=wrong_tenant'); await p.waitForSelector('[data-sso-error]'); });
await scene('07_session_expired', async (p) => {
  await p.goto(BASE + '/#/mail'); await signInAs(p, 'kwame@fllare.test', 'fllare-dev-1');
  await p.waitForSelector('.mail-list-head h1', { timeout: 20000 });
  await p.context().request.post(BASE + '/api/v1/auth/logout', { headers: { 'x-fllare-request': '1' } });
  await p.evaluate(() => { location.hash = '#/calendar'; });
  await p.waitForSelector('#email', { timeout: 30000 });
});
await scene('08_workspace_suspended', async (p) => {
  await p.route('**/api/v1/auth/login', (r) => r.fulfill(json({ error: { code: 'workspace_suspended', message: 'this workspace is suspended' } }, 403)));
  await p.goto(BASE + '/'); await signInAs(p, 'kwame@fllare.test', 'fixture-password'); await p.waitForSelector('[data-signin-blocked]');
});
await scene('09_account_suspended', async (p) => {
  await p.route('**/api/v1/auth/login', (r) => r.fulfill(json({ error: { code: 'account_suspended' } }, 403)));
  await p.goto(BASE + '/'); await signInAs(p, 'kwame@fllare.test', 'fixture-password'); await p.waitForSelector('[data-signin-blocked]');
});
await scene('10_signup_about', async (p) => { await p.goto(BASE + '/signup'); await p.waitForSelector('[data-step-form=about]'); });
await scene('11_signup_company', async (p) => {
  await signupDraft(p, { ...DRAFT, step: 'company' }); await p.goto(BASE + '/signup'); await p.waitForSelector('[data-step-form=company]');
}, { signupToken: true });
await scene('12_signup_verify', async (p) => {
  await signupDraft(p, DRAFT); await p.goto(BASE + '/signup'); await p.waitForSelector('[data-step-form=verify]');
}, { signupToken: true });
await scene('13_signup_no_domain', async (p) => {
  await signupDraft(p, { ...DRAFT, step: 'no_domain', domainChoice: 'none', workEmail: null, mailbox: null }); await p.goto(BASE + '/signup'); await p.waitForSelector('[data-step-form=no_domain]');
}, { signupToken: true });
await scene('14_signup_secure', async (p) => {
  await signupDraft(p, { ...DRAFT, step: 'secure', verified: true, proof: 'email' }); await p.goto(BASE + '/signup'); await p.waitForSelector('[data-step-form=secure]');
  await p.fill('#su-password', 'paper-ink-blue-desk');
}, { signupToken: true });
await scene('15_signup_review', async (p) => {
  await signupDraft(p, { ...DRAFT, step: 'secure', verified: true, proof: 'email' }); await p.goto(BASE + '/signup'); await p.waitForSelector('[data-step-form=secure]');
  await p.fill('#su-password', 'paper-ink-blue-desk'); await p.click('[data-accept-terms]'); await p.click('[data-step-form=secure] button[type=submit]');
  await p.waitForSelector('[data-step-form=review]');
}, { signupToken: true });
await scene('16_join', async (p) => {
  await p.route('**/api/v1/join/lookup', (r) => r.fulfill(json({ email: 'sam@acme-studio.com', workspace: 'Acme Studio', minPasswordLength: 10 })));
  await p.goto(BASE + '/join#t=fixture'); await p.waitForSelector('#join-password');
});
await scene('17_join_broken_link', async (p) => { await p.goto(BASE + '/join'); await p.waitForSelector('[data-join] h1'); });
await scene('18_legal_index', async (p) => { await p.goto(BASE + '/legal'); await p.waitForSelector('[data-legal=index]'); });
await scene('19_legal_privacy', async (p) => { await p.goto(BASE + '/legal/privacy'); await p.waitForSelector('[data-legal=privacy]'); });
await scene('20_legal_cookies', async (p) => { await p.goto(BASE + '/legal/cookies#necessary'); await p.waitForSelector('[data-legal=cookies]'); await p.waitForTimeout(400); });
await scene('21_legal_security', async (p) => { await p.goto(BASE + '/legal/security'); await p.waitForSelector('[data-legal=security]'); });
await scene('22_legal_subprocessors', async (p) => { await p.goto(BASE + '/legal/subprocessors#current'); await p.waitForSelector('[data-legal=subprocessors]'); await p.waitForTimeout(400); });

/* The stuck helper in three situations. */
await scene('23_stuck_verify_no_code', async (p) => {
  await p.clock.install();
  await signupDraft(p, DRAFT); await p.goto(BASE + '/signup'); await p.waitForSelector('[data-step-form=verify]');
  await p.clock.fastForward(61_000); await p.waitForSelector('[data-stuck-helper=verify-no-code]');
}, { signupToken: true });
await scene('24_stuck_signin_password', async (p) => {
  // Refusals come from a fixture so the shared gateway's lockout counter isn't touched.
  await p.route('**/api/v1/auth/login', (r) => r.fulfill(json({ error: { code: 'invalid_credentials' } }, 401)));
  await p.goto(BASE + '/'); await signInAs(p, 'kwame@fllare.test', 'Fllare-dev-1');
  await p.waitForSelector('#auth-error'); await p.waitForSelector('button[type=submit]:not([disabled])');
  await p.fill('#password', 'fllare-dev-l'); await p.click('button[type=submit]');
  await p.waitForSelector('[data-stuck-helper=signin-password-errors]');
});
await scene('25_stuck_dns_godaddy', async (p) => {
  await p.clock.install();
  const onboarding = { workspace: { id: 'ws_fixture', name: 'Acme Studio', primaryDomain: 'acme-studio.com', source: 'signup', status: 'active' }, role: 'owner', isAdmin: true, complete: false,
    steps: { domain: 'todo', import: 'todo', team: 'todo' }, bannerDismissed: false, currentProvider: 'google',
    domain: { domain: 'acme-studio.com', status: 'pending', verified: false, recordsReady: false, live: false, registrar: 'godaddy' } };
  await p.route('**/api/v1/onboarding', (r) => r.fulfill(json(onboarding)));
  await p.route('**/api/v1/admin/domains/acme-studio.com**', (r) => r.fulfill(json(REPORT)));
  await p.goto(BASE + '/#/mail'); await signInAs(p, 'kwame@fllare.test', 'fllare-dev-1');
  await p.waitForSelector('[data-domain-step=waiting]', { timeout: 30000 });
  await p.clock.fastForward(10 * 60_000 + 35_000);
  await p.waitForSelector('[data-stuck-helper=dns-waiting]');
});
await browser.close();
