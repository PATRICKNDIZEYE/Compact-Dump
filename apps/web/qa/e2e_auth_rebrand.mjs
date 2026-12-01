// Auth rebrand: first-visit cookie consent, public legal pages, sign-in still works, signup still validates, and
// the "stuck" helper (inactivity, repeated errors, dismiss), plus axe (WCAG 2.2 AA) on every auth and legal page
// in both themes at desktop and phone size.
// Usage: FLLARE_URL=http://127.0.0.1:5190 node qa/e2e_auth_rebrand.mjs
import { chromium } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

const BASE = process.env.FLLARE_URL || 'http://127.0.0.1:4000';
const USER = 'kwame@fllare.test', PW = 'fllare-dev-1';
const LEGAL = ['terms', 'privacy', 'cookies', 'acceptable-use', 'dpa', 'subprocessors', 'security', 'contact'];
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const CHOSEN = JSON.stringify({ v: 1, necessary: true, preferences: true, analytics: false, at: '2026-12-01T00:00:00.000Z', policy: '2026-12-01-draft' });

const browser = await chromium.launch({ channel: 'chrome' });
let failures = 0;
const fail = (m) => { failures++; console.log('FAIL', m); };
const ok = (m) => console.log('ok  ', m);
const check = (cond, m) => (cond ? ok(m) : fail(m));

async function context(opts, { theme = 't-light', consent = false } = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(([t, c]) => { localStorage.setItem('fllare.theme', t); if (c) localStorage.setItem('fllare.consent', c); }, [theme, consent ? CHOSEN : null]);
  return ctx;
}

let axeBad = 0;
async function audit(page, label) {
  await page.waitForTimeout(450); // let entrance animations finish (axe reads mid-fade colours otherwise)
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).exclude('[aria-hidden="true"]').analyze();
  const v = r.violations.filter((x) => ['serious', 'critical'].includes(x.impact));
  if (v.length) { axeBad += v.length; console.log(`FAIL axe ${label}: ${v.length} serious/critical`); for (const x of v) console.log(`     - [${x.impact}] ${x.id}: ${x.help} e.g. ${x.nodes[0]?.target?.join(' ')} ${(x.nodes[0]?.any?.[0]?.message || '').slice(0, 140)}`); }
  else console.log(`ok   axe ${label} (${r.violations.length} minor)`);
}

try {
  /* 1. First visit: the consent banner, "Necessary only" persists, and the footer reopens it. */
  {
    const ctx = await context(DESKTOP);
    const page = await ctx.newPage();
    await page.goto(BASE + '/');
    await page.waitForSelector('[data-cookie-consent=banner]');
    const focused = await page.evaluate(() => document.activeElement?.id);
    check(focused === 'email', 'consent banner does not steal focus from the email field');
    const weights = await page.$$eval('[data-cookie-consent] [data-consent]', (els) => els.map((e) => e.getAttribute('data-variant')));
    check(weights.length === 3 && new Set(weights).size === 1, `banner buttons have equal weight (${weights.join(', ')})`);
    await page.evaluate(() => localStorage.setItem('fllare.theme', 't-light'));
    await page.click('[data-consent=necessary]');
    await page.waitForSelector('[data-cookie-consent]', { state: 'detached' });
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('fllare.consent') || 'null'));
    check(stored?.v === 1 && stored.preferences === false && stored.analytics === false, 'necessary-only choice stored with its version');
    check(await page.evaluate(() => localStorage.getItem('fllare.theme')) === null, 'preference keys forgotten after "Necessary only"');
    await page.reload(); await page.waitForSelector('#email'); await page.waitForTimeout(600);
    check(!(await page.$('[data-cookie-consent]')), 'no banner after reload once a choice is made');
    await page.click('[data-auth-footer] [data-cookie-settings-link]');
    await page.waitForSelector('[data-cookie-consent=customise]');
    check(await page.evaluate(() => document.activeElement?.matches('[data-cookie-consent]')), 'cookie settings opened from the footer take focus');
    check(await page.isDisabled('#consent-analytics') && await page.isDisabled('#consent-necessary'), 'analytics shown off and disabled; necessary always on');
    check((await page.textContent('[data-consent-category=analytics]')).includes('don’t use analytics'), 'analytics category says plainly that none is used');
    await page.click('[data-consent-details-toggle]');
    check((await page.textContent('[data-consent-inventory]')).includes('fllare_session'), 'inventory lists the session cookie');
    await page.click('#consent-preferences');
    await page.click('[data-consent=save]');
    check(await page.evaluate(() => JSON.parse(localStorage.getItem('fllare.consent')).preferences) === true, 'customised choice saved (preferences on)');
    await page.goto(BASE + '/legal/cookies'); await page.waitForSelector('[data-legal=cookies]');
    check(!(await page.$('[data-cookie-consent]')), 'choice respected on legal pages too');
    await ctx.close();
  }

  /* 2. Legal pages: public, versioned, draft banner. */
  {
    const ctx = await context(DESKTOP, { consent: true });
    const page = await ctx.newPage();
    await page.goto(BASE + '/legal');
    await page.waitForSelector('[data-legal=index]');
    check((await page.$$('[data-legal-link]')).length === LEGAL.length, 'legal index lists every policy');
    for (const id of LEGAL) {
      await page.goto(BASE + `/legal/${id}`);
      await page.waitForSelector(`[data-legal=${id}] h1`);
      const draft = await page.$('[data-legal-draft]');
      const version = await page.getAttribute('[data-legal-version]', 'data-legal-version');
      check(Boolean(draft) && version === '2026-12-01-draft', `/legal/${id} public, with draft banner and version`);
    }
    await page.goto(BASE + '/legal/privacy#retention');
    await page.waitForTimeout(500);
    const top = await page.evaluate(() => document.getElementById('retention').getBoundingClientRect().top);
    check(top < 200, 'anchor links land on their section');
    await ctx.close();
  }

  /* 3. Signup still validates (local checks only, no draft is created). */
  {
    const ctx = await context(DESKTOP, { consent: true });
    const page = await ctx.newPage();
    await page.goto(BASE + '/signup');
    await page.waitForSelector('[data-step-form=about]');
    await page.click('[data-step-form=about] button[type=submit]');
    const errs = await page.$$eval('[data-step-form=about] [data-slot=field-error]', (e) => e.map((x) => x.textContent));
    check(errs.length >= 3, `empty about step shows field errors (${errs.length})`);
    check((await page.getAttribute('[data-signup]', 'data-step')) === 'about', 'stays on the about step');
    await ctx.close();
  }

  /* 4. Stuck helper: inactivity, repeated errors, dismiss, focus kept. */
  {
    const ctx = await context(DESKTOP, { consent: true });
    const page = await ctx.newPage();
    await page.clock.install();
    await page.goto(BASE + '/signup');
    await page.waitForSelector('[data-step-form=about]');
    await page.click('#su-name');
    await page.clock.fastForward(30_000);
    check(!(await page.$('[data-stuck-helper]')), 'no helper before the idle time');
    await page.clock.fastForward(35_000);
    await page.waitForSelector('[data-stuck-helper=about-idle]', { timeout: 5000 });
    ok('helper appears after inactivity on a signup step');
    check(await page.evaluate(() => document.activeElement?.id) === 'su-name', 'helper does not steal focus');
    check(await page.evaluate(() => [...document.querySelectorAll('[aria-live=polite]')].some((n) => n.textContent.includes('Help available'))), 'helper announced politely');
    await audit(page, 'stuck helper (signup idle)');
    await page.click('[data-stuck-mute]');
    await page.waitForSelector('[data-stuck-helper]', { state: 'detached' });
    await page.clock.fastForward(120_000);
    check(!(await page.$('[data-stuck-helper]')), '"Don’t show again for this step" keeps it hidden');
    await ctx.close();

    const c2 = await context(DESKTOP, { consent: true });
    const p2 = await c2.newPage();
    await p2.goto(BASE + '/#/mail');
    await p2.waitForSelector('#email');
    for (let i = 0; i < 2; i++) { await p2.fill('#email', 'not-an-email'); await p2.click('button[type=submit]'); }
    await p2.waitForSelector('[data-stuck-helper=signin-email-format]');
    ok('helper appears after repeated email errors on sign-in');
    await p2.click('[data-stuck-close]');
    await p2.waitForSelector('[data-stuck-helper]', { state: 'detached' });
    ok('helper can be closed');
    // Two wrong passwords (well under the 10-attempt lockout), then the right one.
    await p2.fill('#email', USER); await p2.click('button[type=submit]'); await p2.waitForSelector('#password');
    for (let i = 0; i < 2; i++) { await p2.fill('#password', `wrong-password-${i}`); await p2.click('button[type=submit]'); await p2.waitForSelector('#auth-error'); await p2.waitForSelector('button[type=submit]:not([disabled])'); }
    await p2.waitForSelector('[data-stuck-helper=signin-password-errors]');
    ok('helper appears after repeated wrong passwords');
    check((await p2.textContent('[data-stuck-helper]')).includes('Admin › People'), 'password help is honest (admin reset, no fake self-serve link)');
    await audit(p2, 'stuck helper (sign-in password)');

    /* 5. Sign-in still works. */
    await p2.fill('#password', PW); await p2.click('button[type=submit]');
    await p2.waitForSelector('.mail-list-head h1', { timeout: 20000 });
    ok('kwame signs in');
    await c2.request.post(BASE + '/api/v1/auth/logout', { headers: { 'x-fllare-request': '1' } });
    await c2.close();
  }

  /* 6. Accessibility: every auth and legal page, both themes, desktop and phone. */
  for (const theme of ['t-light', 't-dark']) {
    for (const [size, opts] of [['desktop', DESKTOP], ['phone', PHONE]]) {
      const tag = `${theme === 't-light' ? 'light' : 'dark'} ${size}`;
      const ctx = await context(opts, { theme });
      const page = await ctx.newPage();
      await page.goto(BASE + '/'); await page.waitForSelector('[data-cookie-consent=banner]'); await page.waitForTimeout(400);
      await audit(page, `${tag} sign-in + consent banner`);
      await page.click('[data-consent=customise]'); await page.waitForSelector('[data-cookie-consent=customise]');
      await audit(page, `${tag} consent customise`);
      await page.click('[data-consent=necessary], [data-consent=save]');
      await page.fill('#email', USER); await page.click('button[type=submit]'); await page.waitForSelector('#password'); await page.waitForTimeout(300);
      await audit(page, `${tag} sign-in password step`);
      await page.goto(BASE + '/signup'); await page.waitForSelector('[data-step-form=about]'); await page.waitForTimeout(300);
      await audit(page, `${tag} signup about`);
      await page.goto(BASE + '/join'); await page.waitForSelector('[data-join] h1'); await page.waitForTimeout(300);
      await audit(page, `${tag} join (broken link)`);
      for (const id of ['', ...LEGAL]) {
        await page.goto(BASE + `/legal${id ? '/' + id : ''}`); await page.waitForSelector('[data-legal] h1'); await page.waitForTimeout(200);
        await audit(page, `${tag} legal ${id || 'index'}`);
      }
      await ctx.close();
    }
  }
} catch (e) {
  fail(`crashed: ${e.message}`);
} finally {
  await browser.close();
}
if (failures || axeBad) { console.log(`\n${failures} check(s) and ${axeBad} axe violation(s) failed`); process.exit(1); }
console.log('\ne2e auth rebrand ok: consent, legal, signup validation, stuck helper, sign-in, axe on all auth + legal pages');
