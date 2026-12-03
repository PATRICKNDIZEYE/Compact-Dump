# Connect to the real Operator API: generated types, auth to spec, pages aligned, live-verified

- Repo: DEVSPARK-GLOBAL/fllare-admin-Mails
- PR: #1 (https://github.com/DEVSPARK-GLOBAL/fllare-admin-Mails/pull/1)
- State: OPEN
- Base ← Head: `main` ← `feat/real-operator-api`
- Created: 2026-12-01T02:48:00Z
- Merged: not merged

---

## Summary
Connects Fllare Admin to the **real Operator API** (fllare PR DEVSPARK-GLOBAL/flarre#8) instead of the mock it was built against. The contract is now the single source of truth for types, and the app was verified live against the gateway.

## What changed
- **Types from the contract:** `docs/operator-api.yaml` (OpenAPI 3.1) is copied in, and `pnpm gen:api` generates `src/lib/api/schema.d.ts`.
- **Auth to spec:**
  - Password, then TOTP (`two_factor_required`), with an enrolment-required screen.
  - The `__Host-fllare_op` cookie and the `x-fllare-op: 1` header on writes. Typed-name confirmation via `x-fllare-confirm` for soft-delete.
  - Handling for lockouts and 401s. An idle warning 5 minutes before the 30-minute timeout, and background refreshes pause after 10 minutes without interaction.
- **Pages aligned to the real API:**
  - **Removed** (the API doesn't have them): plan, country, block-with-reason, per-signup invite issue, sorting, "approval" mode.
  - **Added:**
    - Signup status chips with counts, waitlist approval, and blocking by address or domain.
    - Workspace CSV export, required and optional DNS records, deliverability regressions, domain claims with extend, and reset owner access with a two-step reset option.
    - Error-group dismiss, the "follow the environment" signup mode, emailing invite codes, the four blocklist kinds, a read-only platform configuration view, and an audit log with cursor paging.
- **Health colours:** green, amber and red are derived in `src/lib/health.ts` with the same thresholds as the gateway's alerts, and unit tested.
- **Mock server moved to port 4180,** so it never collides with the real Operator API (4100). It was rewritten to the contract, and a contract test checks every route against the OpenAPI schemas.
- A page-level error boundary, and a README covering the real API, ports, `gen:api` and running against a gateway.

## How it was tested
- **Live against the dev gateway**, as an operator with two-step sign-in:
  - Sign-in with a wrong code first, then the right one. Cookie flags `HttpOnly`, `Secure` and `SameSite=Strict`, and the session survives a reload.
  - Every page.
  - Real actions: invite code create and revoke, blocklist add, remove and validation error, resend resume link, block an address, CSV downloads, palette search, sign-out. No browser errors.
  - Found and fixed a crash on workspaces whose domain has no record list.
- **Unit:** 49, including the OpenAPI contract test and the health rules.
- **E2E:** 59, including axe on every page, menu and dialog in both themes, plus lockout and idle-timeout tests.

## Not verified live
- Suspend, restore, extend claim, reset owner, transfer, soft-delete, undelete and waitlist approval were exercised on the mock only, with shapes checked by the contract test. The dev database had no real workspace data to use them on safely.

