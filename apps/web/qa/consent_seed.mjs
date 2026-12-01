// Test browsers arrive as a returning visitor who already answered the cookie question, so the first-visit
// consent banner doesn't cover the controls a suite clicks. e2e_auth_rebrand.mjs tests the banner itself.
export const CONSENT = JSON.stringify({ v: 1, necessary: true, preferences: true, analytics: false, at: '2026-12-01T00:00:00.000Z', policy: '2026-12-01-draft' });

/** `browser.newContext(opts)` with the consent choice already stored. */
export async function seeded(browser, opts) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript((c) => { try { if (!localStorage.getItem('fllare.consent')) localStorage.setItem('fllare.consent', c); } catch {} }, CONSENT);
  return ctx;
}
