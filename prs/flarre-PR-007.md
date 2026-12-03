# Rebrand sign-in and auth pages, legal pages, cookie consent and the stuck helper

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #7 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/7)
- State: OPEN
- Base ← Head: `feat/signup-no-business-email` ← `feat/auth-rebrand`
- Created: 2026-12-01T01:52:48Z
- Merged: not merged

---

## Summary
Rebrands sign-in and every authentication page so they look like a serious company's product. Adds full legal pages, first-visit cookie consent, and a contextual **"Stuck?" helper** for people who get stuck during sign-in, signup or domain setup.

> Stacked on #6. Direction and research: `Fllare_Design/auth_rebrand/DIRECTION.md`, based on screenshots of 10 trusted products' auth and legal pages.

## What changed
- **Visuals:**
  - Nine original flat SVG illustrations in Fllare's paper, ink and blue style, built on the lit-L logo's envelope-flap cut. They follow the theme, with one accent shape each.
  - Real product screenshots of Mail and Calendar, light and dark, served as AVIF/WebP/PNG with responsive sizes and lazy loading.
  - Only true product claims. No testimonials, customer logos or statistics.
- **Auth pages reworked:**
  - Sign-in, password and SSO step, two-step, break-glass, SSO errors.
  - Session ended, suspended account or workspace, closed domain claim.
  - All five signup steps and joining from an invitation, including broken links.
  - Logic is unchanged. Desktop uses a split layout and phones stack.
  - There is no self-serve password reset in the API, so "Forgot password?" honestly points to the workspace admin.
- **Legal (public, `/legal`):**
  - Terms, Privacy, Cookies, Acceptable Use, DPA overview, Subprocessors, Security and Contact, plus an index.
  - Each is marked "Draft · to be reviewed by counsel", with version and date, a table of contents, anchors and a print style.
  - Linked from every auth footer and from Settings. The policy version is defined once, and a test checks it matches the version the gateway records at signup.
- **Cookie consent:**
  - A flat card on desktop and a bottom sheet on phones, never a wall.
  - Equal-weight buttons: Necessary only, Accept all, Customise.
  - It lists only the cookies we actually set. Analytics is shown off with "We don't use analytics cookies today".
  - The choice is versioned, kept in the browser and synced to the account after sign-in. Footers have a "Cookie settings" link.
- **"Stuck?" helper (`useStuckDetector` + `<StuckHelper>`):**
  - Triggers: inactivity while the tab is visible, two errors on the same field, repeated failed codes or passwords, going back and forth between steps, and the DNS step waiting more than 10 minutes.
  - Help is specific to each step, with 1–3 actions (resend, switch method, the detected DNS provider's exact steps, email these steps, contact support).
  - Accessible: polite live region, never takes focus, respects reduced motion, can be muted per step.

## How it was tested
- `tsc`, 133 unit tests (detector timers, visibility, error counts, consent versioning, policy version) and build.
- `qa/e2e_auth_rebrand.mjs`: 91 checks, including axe on every auth and legal page in both themes at desktop and phone size.
- Existing e2e suites now start with the cookie choice made, so the banner doesn't cover their buttons.

## Needs the founder (for the legal pages)
- Legal entity name, address, company and tax numbers.
- Governing law, retention periods and the subprocessor list.
- Plans and pricing for the Terms.
- Confirm that support@, privacy@, legal@, security@ and abuse@ exist.
- Counsel review before launch.

