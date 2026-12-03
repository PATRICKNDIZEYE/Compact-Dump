# Fllare: where the work stands (latest at top)

## Checkpoint, 1 Dec 2026, 14:15 (paused: weekly usage exhausted)
- **fllare-admin restructure:** all on GitHub, not merged, no PR yet.
  - **Foundation:** `feat/ia-restructure` holds the new sidebar, routes, roles, the v2 mock and tests. Its last commit copies the v2 contract and regenerates the types; the alignment itself is NOT done.
  - **Six page branches, all built on that foundation and each tested in isolation:** `feat/ia-home-platform`, `feat/ia-organizations`, `feat/ia-onboarding-staff`, `feat/ia-v2-customers-support`, `feat/ia-v2-mail`, `feat/ia-v2-safety-incidents`.
- **Remaining steps:**
  1. Merge the six branches into `feat/ia-restructure`. Expect small conflicts in `App.tsx`/nav, and set `main` to `tabIndex={0}`.
  2. Align every page to the real v2 contract. The forks guessed endpoint shapes; reconcile them with `docs/operator-api.yaml`.
  3. Run the full unit, e2e and axe suites, take screenshots into `Fllare_Design/admin_v2/`, then open admin PR #2 against base `feat/real-operator-api`.
- **Then:** the "Need a hand?" assistant MVP.
- **Gotchas recorded by the forks:**
  - Port 4190 is a fetch "bad port", so avoid E2E slot 1.
  - `useApprovals(undefined)` defaults to `pending`.
  - The active-chip count at opacity-70 fails contrast.
  - Checkboxes need `size-6` for axe target size.

## Checkpoint, 1 Dec 2026, afternoon
- **flarre PRs:**
  - #9: domain typo fix, and mail-engine errors never shown to customers.
  - #10: Operator API v2 (roles, four-eyes approvals, audit before/after, mail operations, trust & safety, incidents). It's in the worktree `../fllare-opv2`.
- **fllare-admin, in progress:** the IA restructure on branch `feat/ia-restructure`. Six page forks are merged, and it is now being aligned to the v2 contract. Then push it and open admin PR #2 (base `feat/real-operator-api`, which is admin PR #1).
- **Next:** the "Need a hand?" assistant MVP (`Fllare_Design/assistant_study/ASSISTANT_STUDY.md`). It's a Claude-backed widget in the customer app, with handoff into the admin Support area. It builds on v2 roles.
- **Founder's running app:** the main checkout is on branch `integration/all` (the PR stack, the rebrand, and the domain fix). The gateway runs on :4000 and :4100.
  - **Never** use `pkill -f target/debug/fllare-gateway` in other worktrees; it kills the founder's gateway too.
  - Restart with `FLLARE_AUTH_MAX_FAILURES=200 nohup target/debug/fllare-gateway`.
- **Released the claim on `kyndro.app`:** it was an unproven test claim in the dev workspace. A DB backup is in `/tmp/fllare_qa/fllare.db.bak-*`.

## Checkpoint, 1 Dec 2026
- **Main product repo:** DEVSPARK-GLOBAL/flarre. History was rewritten before the first push to remove the Claude co-author lines. Open PRs, in merge order:
  - #1 domain → `main`
  - #2 SSO → #1
  - #3 README → `main`
  - #4 signup → #2
  - #5 engine pin and contract tests → #4
  - #6 signup without a business email → #5
  - #7 auth rebrand, legal, cookies and the stuck helper → #6
  - #8 Operator API → #6
- **Admin app:** DEVSPARK-GLOBAL/fllare-admin-Mails (local `fllare-admin/`). `main` is pushed; PR #1 connects it to the real Operator API and was verified live.
- **Not yet done:**
  - Merge #7 and #8 together locally and run `scripts/test_all.sh` on the combination. Both were green separately. Note that the e2e scripts in #7 pre-set the cookie choice.
  - Remove the worktree `../fllare-rebrand` (`git worktree remove`).
  - Rename the demo workspace "Fllare dev" to a neutral name, then re-run `qa/auth_product_shots.mjs`.
- **Dev gateway:** may run with `FLLARE_OPERATOR_BIND=127.0.0.1:4101`. The admin mock now uses :4180, so the default :4100 is free again.
- **Founder decisions open:**
  - production signup mode
  - domain purchase or a temporary address
  - whether an email code proves domain ownership
  - claim length and reminders
  - plans and billing
  - legal entity details, governing law, retention and subprocessors
  - support, privacy, legal, security and abuse mailboxes
  - Microsoft and Google app registrations
  - engine independence: contained or replaceable
  - AGPL legal review

## Earlier (checkpoint, 30 Nov 2026, about 16:30)

## Done and committed
- **Phase 1:** the v2 workspace frame and Mail hero (`7a66ab0`, `85af943`). Founder saw it running.
- **Demo data at real volume:** `scripts/seed_volume.py` (`2270fe6`), run for elena@fllare.test.
- **Phase 1.5 backend** (`c15444f`, `ad3c525`, `4452b4a`):
  - SQLite store and prefs API, with synced VIPs, notes, splits, views, label colours and rules.
  - Server-side snooze and "remind me if no reply", working while the user is signed out (via Stalwart's master login).
  - JMAP Sieve rules, including mute and block, merged with the auto-reply script.
  - Real shared inboxes (Stalwart groups) with assign, Open/Done and notes.
  - Test suite: 19/19.
- **Phase 1.5 frontend** (`b5c4111`):
  - Tiptap rich-text compose with inline images, signatures per identity, and templates with variables.
  - Attachment thumbnails and an in-app viewer for PDF, DOCX, XLSX, CSV, images and text.
  - Notification centre, Help sheet and What's new.

## Update, 30 Nov 2026, evening
- **Phase 2, Calendar:** done (`79fa2f1`). Invitations go through Stalwart's own scheduling. The invite card is in Mail (`8e1b9c9`), and the default colour is now teal.
- **Phases 3 and 4, Contacts and Files:** done (`f91d8ec`, `c331da4`).
  - No file sharing: Stalwart blocks directory lookups for users.
  - No Trash: Stalwart has none, so delete is undoable for 6 seconds and then permanent.
  - No storage bar until quotas are set.
- **Lead follow-ups 2–4** are done (`6209c56`), and Elena's inbox is cleaned.
- **Running:**
  - Phases 5 and 6, Admin and Settings: 2FA, sessions, audit log, groups and aliases, and quotas.
  - Phase 7: phones, performance and accessibility.

## Update, 30 Nov 2026, night
- **Phases 5 and 6, Admin and Settings:** done (`f089da2` … `00a93b2`).
  - Two-step sign-in (TOTP, recovery codes, required by the workspace), sessions, password change and app passwords.
  - Suspend also blocks IMAP and SMTP. Groups are Stalwart mailing lists.
  - Audit log in SQLite, which refuses edits.
  - 15 GB default quota, plus reports, domains and the security rule.
  - Billing shows a placeholder: "Billing isn't connected yet".
- **Phase 7, phones, performance and accessibility:** done (`0e2fa17`, `54b62e2`, `f34fe09`).
  - Bottom tab bar on phones, swipe actions, full-screen sheets.
  - Request queue (4 concurrent).
  - Route splitting, plus axe and keyboard audits.
- **Gateway:** now serves the app with br/gzip compression (about 68% smaller) and a 1-year cache on hashed assets (`00c4485`).
- **Running:** a stabilization pass covering intermittent tests, the shared-inbox listing bug and small polish. The target is 3 green full runs in a row.
- **Production must set `FLLARE_GATEWAY_EGRESS`** to the gateway's private address, or two-step sign-in won't apply to IMAP and SMTP clients. Also `FLLARE_SECRET_KEY`; see CONTRACT.md.

## Phase 8 (next, after stabilization)
- Can be built without the founder: backups (Stalwart data and SQLite), client error reporting to the gateway, deliverability checks (SPF/DKIM/DMARC monitoring in Admin), and first-run onboarding.
- Needs the founder: pricing and a payment provider; signup for new workspaces (multiple domains is a product decision); the production domain and hosting.

## In progress (earlier)
- **Phase 2, Calendar.** The agent has uncommitted work in `apps/web/src/calendar/` and `src/Calendar.tsx`, plus `qa/e2e_calendar.mjs` and `qa/a11y.mjs`. It was told to fix the `a11y.mjs` calendar failure and to commit only its own paths. When resuming, check `git status`. If the agent is gone, finish the work, verify it, and commit.

## Small follow-ups found in review (not done yet)
1. **Tests pollute the demo account.** `qa/e2e_calendar.mjs` uses elena@fllare.test, and "Q4 board pack <timestamp>" mails plus "Failed to deliver" bounces have landed in Elena's inbox.
   - Move the tests to kwame and amara.
   - Stop sending to fake outside `.example` addresses in tests.
   - Clean Elena's inbox of test mail: messages whose subjects match `/\d{13}/`, bounces from "Mail Delivery Subsystem", and "Card test" invites.
2. **Notification centre:** exclude mailer bounces (MAILER-DAEMON / "Mail Delivery Subsystem") from the "people" items (`src/frame/notifications.ts`).
3. **Viewer header:** label the attachment counter "Attachment 1 of 2" so it isn't confused with the PDF page counter (`src/mail/viewer/`).
4. **Thread ⋯ menu** in `src/mail/MailDisplay.tsx`: add "Create filter…", "Mute" and "Block sender". They exist only in the context panel's Thread tab, so wire them to the same functions.
5. **Admin screen for shared inboxes.** It's API only today; this belongs to the Phase 5 Admin work.
6. **Stale bundles:** a past agent copied snapshot builds into `apps/web/dist`. Always build in place with `pnpm build`.

## Next phases (approved plan: `Fllare_Design/UI_v2_plan.md`; specs in `Fllare_Design/research_v2/<area>/SPEC.md`)
3. **Contacts:** profile timeline, companies, CSV/vCard import, merge.
4. **Files:** grid, previews (reuse `src/mail/viewer`), sharing, storage meter, attach from Files.
5. **Admin console:**
   - overview, users with bulk actions, groups and aliases, shared inboxes UI
   - domain wizard
   - 2FA enforcement and sessions
   - audit log, reports, billing screens
6. **Settings:** security (password, 2FA, passkeys, sessions), mail (rules, forwarding, signatures, auto-reply), notifications, appearance.
7. **Phones and polish:** phone layouts, performance (10k mails), and an accessibility and keyboard audit.
8. **Launch readiness:** deliverability monitoring, backups, error tracking, signup and onboarding. Pricing and payments need the founder's decisions.

## Environment
- **Gateway:** `target/debug/fllare-gateway` on :4000, started from the repo root with `FLLARE_AUTH_MAX_FAILURES=200`.
- **Stalwart:** Docker container `fllare-stalwart` on :8081. Dev inbound rate limit raised; see CONTRACT.md.
- **Full suite:** `bash scripts/test_all.sh` (19 groups).
- **Accounts:**
  - Demo: elena@fllare.test (password in git-ignored `dev/demo_accounts.json`).
  - Tests: kwame@ / amara@ with password `fllare-dev-1`. amara is the admin.
