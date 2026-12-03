# Self-serve business signup with multi-tenant workspaces and simple domain setup

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #4 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/4)
- State: OPEN
- Base ← Head: `feat/sso-scim` ← `feat/signup`
- Created: 2026-11-30T23:33:49Z
- Merged: not merged

---

## Summary
Turns Fllare from a single workspace into a multi-company service. A business signs up through a proper onboarding flow, then connects its domain in a step kept as simple as possible.

> Stacked on #2 (SSO), which is stacked on #1 (domain onboarding). Merge in order: #1, then #2, then this one.

## What changed
**Workspaces (multi-tenant)**
- `workspaces` and `workspace_domains` tables, with owner/admin/member roles in SQLite. An admin's workspace always comes from their own identity, never from the request.
- Every admin endpoint is scoped to the caller's workspace: people, groups, domains, shared inboxes, SSO, SCIM, security policy, audit, quotas, deliverability and onboarding.
- The existing development data is migrated once into a "Fllare dev" workspace. `FLLARE_ORG_ADMINS` is now only a bootstrap fallback.

**Business signup (`/signup`, five resumable steps)**
1. **About you:** name, work email (free-mail domains are rejected), role, and an optional phone number.
2. **Your company:** name, website, size, industry, current email provider and planned number of mailboxes.
3. **Verify your email:** a 6-digit code sent to the person's existing address. It expires after 10 minutes, allows 5 attempts and has a resend cooldown.
4. **Secure your account:** password policy, two-step sign-in encouraged, and Terms and Privacy acceptance (version, time and IP are audited).
5. **Review and create:** creates the workspace, the pending domain and the owner's mailbox, then signs the owner in.

**First run for new owners:** account → **domain** → import → team → done.
- **Domain:** detects the DNS host. Cloudflare is one click; otherwise it shows the few records to add with plain-language explanations, a live status and "email these steps". Nothing switches MX automatically.
- **Import:** tailored to the provider chosen in step 2.
- **Team:** invitations, accepted at `/join`.

**Controls**
- `FLLARE_SIGNUP_MODE=open|invite|closed`: open in dev, invite in production by default. Invite codes come from `/operator` or `fllare-gateway invite-code`.
- Rate limits per IP and per domain, and a daily send cap for workspaces whose domain isn't verified yet (`FLLARE_UNVERIFIED_DAILY_SENDS`).
- Operator page (`FLLARE_OPERATORS`): lists all workspaces and can suspend or restore them.
- SSO discovery resolves the workspace from its verified domains.

**Fix included:** the background worker now ends the sessions of mailboxes that no longer exist. Before, it kept signing in as them, which got the gateway's address banned by the mail server.

## How it was tested
- `services/gateway/tests/workspaces.rs`: every admin endpoint is called as workspace B against workspace A's data, and is refused or filtered. Plus signup, modes, limits, invitations, operator, and the migration of the dev data.
- e2e `qa/e2e_signup.mjs` (fresh `signup-<ts>.test` domains):
  - full browser signup
  - domain pending, then green via the dev DNS script
  - invite a teammate and join
  - isolation checks
  - operator suspend and restore
  - open, invite and closed modes
  - cleanup runs even on failure
- `scripts/test_all.sh`: 35 passed, 0 failed.

## Known limitations
- Before a domain's MX points at Fllare, invitation emails land in the person's new Fllare mailbox rather than their current inbox. The team step offers "Copy invite link" in the meantime.
- Suspension and the unverified-domain send cap are enforced in the gateway. Mail apps using app passwords against the mail server directly are not counted.
- Pending signup codes and per-IP limits live in memory, so they reset on restart.
- `/legal/terms` and `/legal/privacy` are clearly marked drafts.

## Needs the founder
- Production signup mode (default: invite).
- Review the free-mail blocklist (`signup::FREE_MAIL`).
- Whether proving one address should be enough to claim a company domain, or whether a DNS TXT proof should be required first.
- Final Terms and Privacy text.
- Production environment: `FLLARE_SYSTEM_FROM`, `FLLARE_PUBLIC_URL` (https) and `FLLARE_OPERATORS`. See `deploy/PRODUCTION.md`.

