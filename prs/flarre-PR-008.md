# Operator API: private, 2FA-only backend for the separate Fllare admin app; system health moved out of customer admin

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #8 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/8)
- State: OPEN
- Base ← Head: `feat/signup-no-business-email` ← `feat/operator-api`
- Created: 2026-12-01T02:13:37Z
- Merged: not merged

---

## Summary
A private **Operator API** for the Fllare team, served by the gateway on its own internal listener. It is the backend for the separate admin application ([DEVSPARK-GLOBAL/fllare-admin-Mails](https://github.com/DEVSPARK-GLOBAL/fllare-admin-Mails)). Platform administration is no longer part of the customer app.

> Stacked on #6 (signup without a business email).

## What changed
- **Separate listener:** `FLLARE_OPERATOR_BIND`, default `127.0.0.1:4100`. Published on loopback only. The gateway refuses to start if it equals the public address.
- **Operator auth, separate from customers:**
  - Operators are the accounts in `FLLARE_OPERATORS`. They sign in with a password plus a **mandatory TOTP** code. Operators without two-step sign-in get `two_factor_enrolment_required`.
  - Session cookie `__Host-fllare_op`: SameSite=Strict, 30-minute idle timeout, 12-hour maximum. It ends at once if the person leaves `FLLARE_OPERATORS` or turns off two-step sign-in.
  - Writes require the `x-fllare-op: 1` header. CORS and an Origin check allow only `FLLARE_OPERATOR_ORIGIN`.
- **Platform audit trail:** a separate table records every operator request and action. Actions on a workspace are also written to that workspace's audit log.
- **Endpoints (32 routes):**
  - Overview: metrics, activation funnel, alerts.
  - Signups, including abandoned and waitlisted ones: filters, search, CSV, resend, block, approve.
  - Workspaces: list, CSV, detail, timeline, notes, suspend, restore, extend claim, reset owner access, transfer ownership, soft-delete with a 30-day purge job, undelete.
  - System health.
  - Settings: signup-mode override, invite codes, blocklist and consumer-mail overrides, operators (read-only), platform audit with CSV.
- **Moved out of the customer app:** System health is removed from workspace Admin. `/api/v1/operator/*` returns 404, and the old `/operator` page is gone.
- **Docs:** `CONTRACT.md` › "Operator API", and `docs/operator-api.yaml` (OpenAPI 3.1, validated, matches the 32 routes).

## How it was tested
- Gateway tests cover every endpoint, mandatory TOTP, cookies rejected in both directions (customer↔operator), CORS, the idle timeout and audit entries.
- `qa/e2e_operator_api.mjs` runs against the real stack. `e2e_ops` and `e2e_signup` were moved to the Operator API.
- `scripts/test_all.sh`: 38 passed, 0 failed.

## Known limitations
- Mail volume counts web and API sends only. Direct SMTP clients are not counted.
- The running engine digest shows only when the deploy sets `FLLARE_ENGINE_RUNNING_DIGEST`; otherwise it shows "unknown", never a false match.
- Restore-test and contract-suite results appear once those scripts have written their result files.
- In invite mode, signup requests without a code are now recorded as a waitlist for operators to approve.

