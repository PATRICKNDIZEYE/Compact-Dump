# Restructure the console to the approved IA and align to Operator API v2 (roles, four-eyes approvals, mail ops, trust & safety, platform)

- Repo: DEVSPARK-GLOBAL/fllare-admin-Mails
- PR: #2 (https://github.com/DEVSPARK-GLOBAL/fllare-admin-Mails/pull/2)
- State: OPEN
- Base ← Head: `feat/real-operator-api` ← `feat/ia-restructure`
- Created: 2026-12-01T20:08:17Z
- Merged: not merged

---

## Summary
Restructures Fllare Admin to the approved information architecture (`Fllare_Design/admin_ia_study/ADMIN_IA_STUDY.md`) and aligns it to the real **Operator API v2** (DEVSPARK-GLOBAL/flarre#10). The founder's feedback was that the first version "looks like a school project": an event list ("Signups") in the sidebar, and important pages hidden in Settings tabs. This replaces it with the structure serious operations consoles use.

> Stacked on #1 (real Operator API).

## What changed
**Navigation**
- Grouped and collapsible: **Home · Customers** (Organizations, People, Domains, Onboarding) **· Support** (Requests, Conversations) **· Mail operations** (Delivery & queue, Deliverability, Suppressions) **· Trust & safety** (Abuse reports, Blocks & suspensions, Sending limits) **· Platform** (Service health, Incidents & maintenance, Background jobs, Engine & versions, Backups) **· Revenue** (hidden until billing exists) **· Staff & access** (Staff, Roles & permissions, Audit log) **· Settings** (Signup policy, Invite codes).
- Badges appear only where they matter. Old URLs redirect.

**Pages**
- **Home** leads with Needs attention (each alert links to its page), then the KPIs. The funnel is now five monotonic stages, with adoption shown as a separate line.
- **Organization 360** has tabs: Overview, People, Domains, Activity, Notes, Danger zone. There is no raw profile dump.
- **Onboarding** is a pipeline with stages, stuck cases and the waitlist.
- **Mail operations, Trust & safety and Platform** pages are built on the real v2 data: queue with retry/cancel, deliverability, blocklist checks, suppressions, abuse cases, sending limits, incidents and maintenance, jobs, engine versions, backups.
- **Audit log** is a first-class page with human labels and before/after detail.
- **Support** Requests and Conversations are calm "not available yet" shells until the assistant's support API lands.
- Environment-variable names, raw enums and engine image names are gone from the copy. Technical detail sits behind "Details".

**Roles and safety**
- Role and permissions come from `/auth/me`. Controls the role can't use stay visible but inert, with a tooltip explaining who can.
- **Four-eyes:** organization delete and ownership transfer are requests that a different Owner must approve.
- Suspension requires a reason.
- Rates the API cannot compute yet (for example bounce rates before delivery events are connected) show the API's reason instead of zeros.

**Types and mock**
- Types are generated from the v2 OpenAPI file.
- The mock follows it, and a contract test checks the mock against every v1 and v2 route.

## How it was tested
- Typecheck and build are clean. 86 unit tests pass, including the contract test.
- The full Playwright suite passed: **170 tests**, covering every page, role gating per role, approval flows, and unavailable/error states.
- axe is clean in both themes on all 23 pages, the collapsed sidebar, the command palette, and every dialog and drawer.
- 68 screenshots are in `Fllare_Design/admin_v2/`.

## Not verified live
Not yet run against a live v2 gateway. That needs a staff account with an authenticator on a real engine. Until then, the contract test against the OpenAPI file is the guard.

## Notes
- The real role table is stricter than the study's. Support can add notes, resend resume links and add abuse notes, but cannot approve signups, extend claims or reset owner access.
- Against a v1-only server (no role field), the UI treats the session as Owner. The server remains the authority.

