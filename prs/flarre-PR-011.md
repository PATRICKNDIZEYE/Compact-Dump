# Compact release: everything consolidated and renamed to Compact (assistant, admin API v2, marketing site)

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #11 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/11)
- State: OPEN
- Base ← Head: `main` ← `release/compact`
- Created: 2026-12-03T10:39:50Z
- Merged: not merged

---

## Summary
**Compact release branch.** It consolidates the whole open PR stack (#1–#10 and the support assistant) plus the marketing site, and renames the product to **Compact** (compact.so) on every surface users see. Merging this one PR into `main` gives you everything at once; the individual PRs stay open for line-by-line review.

## What's in it
- **Product:** domain onboarding, SSO and SCIM, business signup and multi-tenant workspaces, engine pinning and contract tests, signup without a business email, the auth rebrand with legal pages, cookie consent and the stuck helper, the domain-typo fix, Operator API v1 and v2 (roles, four-eyes approvals, mail ops, trust & safety).
- **"Need a hand?" assistant**, now merged:
  - The launcher sits in the header and on signup.
  - The stuck card offers **"Ask Compact"**, which opens the assistant with the step and the reason the person is stuck.
  - Anthropic is listed on the Subprocessors page. It sees only what people type, the page they are on, and the subject and first line of a message if someone chooses to share it. It never sees mail, calendars, contacts or files.
- **Marketing site** (`apps/site`): 109 pages, mega-menu navigation, help center, changelog. Branded Compact / compact.so; Sign in goes to `https://app.compact.so`.
- **Rebrand:**
  - App name, titles, manifest and theme colours.
  - System emails ("123456 is your Compact code"; "Compact (no reply)").
  - The two-step app label, the assistant's persona and its help articles, legal drafts and docs.
  - The demo workspace is renamed "Meridian".
  - The calendar density "Compact" is now "Dense", so the brand name is never used as an adjective.
- **One brand source:** `apps/web/src/brand/brand.ts`, the files in `apps/web/public/brand/`, and `apps/site/src/brand.ts`.
- **Temporary mark:** the logo is currently a **temporary wordmark-only "compact"** with a plain "c" app icon. The founder rejected the key concept, and the final mark drops in at these single sources. `BRAND.motion` is the hook for its animation.
- **Corrections:**
  - CalDAV/CardDAV sync claims were removed from the Terms, Privacy and help, because sync is not enabled in this deployment.
  - Two broken e2e tests that were already failing on the base were fixed.
  - `test_all.sh` now accepts `FLLARE_URL`.

## Kept for now (see `docs/REBRAND.md`)
Internal identifiers are unchanged to avoid breaking deployments: `FLLARE_*` env names, crate and package names, cookie and storage keys, and the `_fllare-verify` DNS record. The plan starts by accepting both `COMPACT_*` and `FLLARE_*`.

## How it was tested
- `scripts/test_all.sh`: **39/39 passed** against a separate gateway (cargo test, clippy, web unit tests, typecheck, build, every e2e suite, axe, backup and restore).
- Assistant e2e passed against the test provider, and a real Claude answer was verified live.
- Site: build plus its test across 109 pages, light and dark, desktop and phone. Lighthouse 99–100 in every category.
- A name check found no "Fllare", "fllare.com" or "Dernby" in the built output or the gateway text.
- `e2e_operator_v2` was not run, because it registers a webhook in the shared dev engine.

## Needs the founder
- The final brandmark, to replace the temporary wordmark.
- Whether the site should now show the assistant as available instead of "Coming".
- Register **compact.so**.

