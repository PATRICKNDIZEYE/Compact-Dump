# Rebrand: Fllare → Compact

The product is **Compact** (`mail.runcompact.com` for landing site, web app at `/app`, API/JMAP/SCIM, and SMTP/IMAP; system mail from
`noreply@runcompact.com`, support from `support@runcompact.com`; apex `runcompact.com` reserved). This pass (branch `release/compact`) changed every
**user-facing** surface. Internal identifiers were deliberately left as they are, so running deployments, saved
browser state, existing cookies, DNS records customers already published and operators' env files keep working.
This document lists what was kept and how to move it later.

## What changed in this pass
- **Web app**: name in every screen, message, help hint, legal draft, cookie copy and the assistant panel; document
  titles; manifest and theme colours; favicon and app icons; the sign-in brand panel; the recovery-codes file name
  (`compact-recovery-codes.txt`); contact addresses `support@ / privacy@ / legal@ / security@ / abuse@runcompact.com`.
  The calendar density once labelled "Compact" is now "Dense" (the name is never used as an adjective).
- **Gateway**: system mail subjects ("123456 is your Compact code"), From display names ("Compact (no reply)",
  "Compact support"), support mail footers and transcripts, the two-step issuer (`otpauth://totp/Compact:…`), API
  messages, DNS record descriptions, the assistant's persona, system prompt, tool descriptions, link allowlist
  (`runcompact.com` and subdomains) and its help corpus (`docs/help`). The dev workspace on `fllare.test` is named
  "Meridian" (a neutral demo company).
- **Marketing site**: `apps/site/src/brand.ts` holds the one `compact` entry; favicons, OG cards, manifest and brand
  downloads are generated from it.
- **Docs**: README, CONTRACT.md, deploy/ (README, PRODUCTION, ENGINE, Dockerfile, compose comments), the OpenAPI
  file, the assistant threat model.

## The brand mark is a single swappable source
The locked identity is **Compact — Dispatch** (Round 2, Shortlist A): a 20×20 continuous-corner C block on the
24-module grid whose negative-space counter and 23.8° converging jaws form a forward dispatch arrow, paired with a
custom outlined Hanken Grotesk 800 wordmark. Single brand sources:

| Surface | One place |
|---|---|
| Web app | Files in `apps/web/public/brand/` (same names), listed in `apps/web/src/brand/brand.ts`. `Wordmark`, `BrandMark` and `BootScreen` in `src/brand/BrandMark.tsx` are the only components that draw the brand. Re-render `public/icon-*.png` and `apple-touch-icon.png` from `public/brand/icon_any.svg` and `icon_maskable.svg`. |
| Motion | `BRAND.motion` in `apps/web/src/brand/brand.ts`: a component drawing the mark animated (loading and sign-in success). `null` today, so the loading screen stays plain. It must honour reduced motion. |
| Marketing site | The outlined paths in the `compact` entry of `apps/site/src/brand.ts`, then `pnpm build` (and `node scripts/capture.mjs` for product screenshots). |
| Gateway | No mark: system mail is plain text. |

## Internal identifiers kept (follow-up)

| Kind | Kept as | Where | Why it was kept |
|---|---|---|---|
| Environment variables | `FLLARE_*` (66 names, e.g. `FLLARE_DB`, `FLLARE_SECRET_KEY`, `FLLARE_SYSTEM_FROM`, `FLLARE_ANTHROPIC_KEY_FILE`) | gateway config, deploy files, scripts | Every deployment's env file and secret manager uses them |
| Rust crate and binary | `fllare-gateway` / `fllare_gateway` | `services/gateway/Cargo.toml`, Dockerfile, scripts | Binary path in images, scripts and process supervision |
| Node packages | `fllare-web`, `fllare-site` | `apps/*/package.json` | Not visible; lockfiles |
| Database | `fllare.db`, `/app/data/fllare.db` | deploy, scripts, backups | Volume paths in running deployments and backups |
| Cookies | `fllare_session`, `fllare_sso` | gateway session and SSO | Renaming signs everyone out |
| Browser storage | `fllare.*` keys (theme, layout, consent, signed-in, calendar and mail preferences), `fllare-shell-v2` service worker cache | web app | Renaming drops saved preferences and consent choices |
| HTTP headers | `x-fllare-request`, `x-fllare-confirm`, `x-fllare-signup`, `x-fllare-support-anon`, `x-fllare-op`, `x-fllare-admin-token`, `x-fllare-peer`, … | web app ↔ gateway, admin app | CSRF and protocol headers shared with the separate admin app |
| Events and MIME types | `fllare:ask`, `fllare:open-settings`, `fllare:open-setup`, `fllare:cookie-settings`, …; `application/x-fllare-files`, `-ids`, `-occ` | web app | Internal only |
| DNS ownership record | `_fllare-verify.<domain>` = `fllare-verification=<token>` | gateway, onboarding, help | **Customer-visible.** Customers may already have published it |
| Engine objects | Sieve script `fllare`, container `fllare-stalwart`, backup archives `fllare-backup-*.tar.gz`, `data-fllare-src`, assistant prompt tags `<fllare_context>` / `<fllare_event>` | gateway, scripts | Existing engine state, backups and audits |
| Dev fixtures | `fllare.test`, password `fllare-dev-1` | dev stack, tests | Seeded dev data |

## Compatibility strategy for the follow-up

1. **Environment: accept both, prefer `COMPACT_*`.** Change the gateway's single lookup (`config.rs`'s `get`, and
   the few direct `std::env::var` calls in `support`, `operator_api`, `oidc`, `domains_setup`, `engine_events`,
   `authdns`, `deliverability`, `cloudflare`, `workspaces`, `lib.rs`, `main.rs`) to a helper `env("DB")` that reads
   `COMPACT_DB` first and falls back to `FLLARE_DB`. If both are set and differ, refuse to start in production and
   name both. Log once at start when a `FLLARE_*` name is in use. Update `deploy/` to the new names; keep the
   fallback for at least two releases, then turn it into a start-up warning, then remove it.
2. **Cookies.** Issue `compact_session` / `compact_sso`; for one session lifetime (7 days) also accept the old
   names on read and re-issue under the new name. Clear the old cookie when re-issuing.
3. **Browser storage.** On boot, copy each `fllare.*` key to `compact.*` if the new key is absent, then delete
   the old one (one-time migration in `main.tsx`). Bump the service worker cache to `compact-shell-v1`.
4. **Headers and events.** Accept both `x-compact-*` and `x-fllare-*` in the gateway for one release, ship the
   web and admin apps sending the new ones, then drop the old ones. Events and MIME types are internal: rename in one
   commit.
5. **DNS ownership record.** Check both `_compact-verify` / `compact-verification=` and the old pair; show only
   the new one to customers who have not published either; never ask a customer to change a record that already
   works.
6. **Database, crate, binary, container, packages.** Rename with the next image: the image symlinks
   `/app/data/fllare.db` → `compact.db` on first start (or `COMPACT_DB` points at the old file); scripts accept both
   container names for one release; backup archives keep a readable prefix both ways in `restore.sh`.
7. **Two-step issuer.** New enrolments show "Compact". Existing authenticator entries keep their old label; codes
   keep working (the issuer is only a label).

Exceptions to the "no Fllare in user-visible text" check: this file, the changelog history, and the identifiers above
(cookie and storage names on the Cookie Policy page, `_fllare-verify` in DNS instructions) until the follow-up lands.
