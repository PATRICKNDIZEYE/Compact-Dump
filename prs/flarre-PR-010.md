# Operator API v2: staff roles and four-eyes approvals, audit before/after, mail operations, trust & safety, incidents

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #10 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/10)
- State: OPEN
- Base ← Head: `fix/domain-typos` ← `feat/operator-api-v2`
- Created: 2026-12-01T10:49:20Z
- Merged: not merged

---

## Summary
**Operator API v2**: the backend for the restructured Fllare Admin console (approved IA: `Fllare_Design/admin_ia_study/ADMIN_IA_STUDY.md`). It adds staff roles with server-side permissions, four-eyes approval for destructive actions, a stronger audit log, cross-organization customer views, mail operations, trust and safety, and platform pages.

> Stacked on #9. Contract: `docs/operator-api.yaml` (OpenAPI 3.1, v2.0.0, 71 paths, 87 operations, validated; each operation declares `x-permission`, and a test fails if the file and the routes disagree) and `CONTRACT.md` › "Operator API".

## What changed
- **Staff and roles:**
  - Owner, Operations, Support and Read-only, enforced on every route. A route without a rule is refused.
  - `FLLARE_OPERATORS` only bootstraps Owners while there is no Owner; after that the staff table rules.
  - `/auth/me` returns the role and its permissions. Refused attempts are audited.
- **Four-eyes approval:** deleting or transferring an organization returns 202 and needs a different staff member with the same permission within 24 hours. Self-approval, the wrong role and expiry are refused, and the action is re-checked when it runs.
- **Audit log:** actor role, request id (`x-request-id`), reason, and before/after values. Triggers refuse edits and deletes inside the retention period. Retention is 18 months by default (Owner can set 6–120), with an hourly purge.
- **Customers:** People and Domains across organizations. Suspensions require a reason, stored with who and when.
- **Mail operations:**
  - Live queue by destination, sender and reason, plus minute-by-minute history. Envelope-only message detail. Retry and cancel for Operations.
  - Bounces from signed engine delivery events, with automatic suppression.
  - Spam complaints from ARF feedback-loop reports.
  - DNS blocklist checks: a refusal code is reported as "error", never as "clean".
  - Suppression lists and per-organization sending limits, both enforced on gateway sends.
- **Trust & safety:** abuse cases, entered manually or read automatically from the abuse mailbox; one view of all blocks and suspensions.
- **Platform:** incidents and maintenance with a public-safe view, background jobs with "run now", engine and versions, backup history.

## How it was tested
- `cargo test` all green: a role × route matrix over all 84 permissioned routes, the four-eyes flows, audit before/after, suppression and limit enforcement, and the blocklist check with a mock resolver. `clippy -D warnings` is clean.
- Live e2e (`apps/web/qa/e2e_operator_v2.mjs`) against a separate gateway and the dev engine:
  - Approval: a second Owner approves a delete, and the customer's sign-in is then refused.
  - Bounces: a real bounce is classified and auto-suppressed, and the next send to that address is refused with 422.
  - Complaints: a real ARF report suppresses the complainer.
  - Abuse: a message to the abuse mailbox becomes a case.
  - All test data is cleaned up.

## Known limitations
- Limits and suppressions apply to gateway sends only. Mail apps sending by SMTP directly to the engine are not checked.
- Bounce rates need the engine's delivery events connected (`FLLARE_ENGINE_EVENTS_SECRET` plus one `PUT /op/v1/engine/delivery-events`). Until then the API returns `available: false` with a reason, never zeros.
- Delivered-message history and engine metrics need the engine's Enterprise licence and are reported as unavailable.
- Complaints only arrive from providers whose feedback loop we join (Yahoo, Microsoft); Gmail sends none.
- Spamhaus needs a free key in production (`FLLARE_SPAMHAUS_DQS_KEY`). SORBS closed in 2024 and is not checked.
- `/internal/` must not be forwarded by the public reverse proxy; see `PRODUCTION.md`.
- `e2e_operator_v2.mjs` is not in `scripts/test_all.sh` yet, because it needs its own gateway setup.

