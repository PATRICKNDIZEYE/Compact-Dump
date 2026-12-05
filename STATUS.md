# Compact build status

Updated 28 Nov 2026, night 1.

## Done
- **Repo:** `fllare/` with `CONTRACT.md`, which defines ports, accounts and routes, and `design/`, which holds the approved tokens and logo.
- **Web app v0:** `apps/web`, built with Vite, React and TypeScript.
  - Features: login, mailboxes, inbox, reader, compose and send in one JMAP batch, and dark and light themes.
  - Checks: `pnpm build` passes and 7 of 7 tests pass. It has not yet run against a live server.
- **Stalwart v1.2.1** (pinned by digest, mirrored to `ghcr.io/devspark-global/fllare-mail-engine`; see `deploy/ENGINE.md`; upgrade gate `scripts/engine_contract.sh`): runs in Docker as `fllare-stalwart` on http://127.0.0.1:8081, with data in `dev/stalwart`. It is in first-run (bootstrap) mode.
  - The temporary admin password is saved in `dev/.env`. That file is not committed.
- **Gateway:** `services/gateway` (Rust, axum) is being built by an agent. Check `git log`.

## Resolved: Stalwart first-run setup (done by founder, 28 Nov)
The web setup wizard at http://127.0.0.1:8081/admin resets its fields when driven by browser automation.

**Fix (2 minutes, by hand):** sign in as `admin` with the password from `dev/.env`, then fill in:
1. **Hostname:** `mail.runcompact.com`. **Domain:** `fllare.test`. Turn TLS off and keep DKIM on.
2. **Storage path:** `/opt/stalwart/data`. This path is inside the mounted volume, so data survives restarts.
3. **Directory:** internal.
4. **Log path:** `/opt/stalwart/logs/`.
5. **DNS:** manual. Then click Finish.

After setup, create the users `amara@fllare.test` and `kwame@fllare.test` with the password `fllare-dev-1`, either in the admin UI or through the gateway's `POST /api/v1/accounts`.

## Run
```
docker start fllare-stalwart
cargo run -p fllare-gateway          # port 4000
cd apps/web && pnpm install && pnpm dev   # port 5173
```

## Next
1. Finish the Stalwart setup and create the two users.
2. Run the end-to-end flow: Amara sends to Kwame, and Kwame receives it.
3. Fix the integration bugs this turns up, then add reply, search and push.

## v0 verified working (28 Nov 2026, 02:15)
- Accounts amara@ and kwame@fllare.test were created through the gateway's `POST /api/v1/accounts`, which uses Stalwart's v1.x management calls.
- `python3 scripts/e2e_send.py`: Amara sends to Kwame over JMAP through the gateway, and the message arrives in 1 s.
- Web app served by the gateway at http://127.0.0.1:4000. Kwame signs in, reads Amara's email, writes a reply in Compose and sends it, and Amara receives it.
- Bug fixed: the gateway did not route `POST /jmap/` (empty wildcard), which caused a 405. Added the `/jmap/` route.
- Note: Stalwart's config is in the container at `/etc/stalwart` and its data at `/var/lib/stalwart`, not in the mounted volume. The data survives restarts but not `docker rm`. Fix this before anything real.

## Next session: UI craft pass (founder feedback 28 Nov: "looks vibe coded, starting from login")
- The v0 UI was generated quickly and does not match `design/Fllare_Screens.html` or `design/Fllare_Brand_System.html`.
- Work screen by screen: Login, then Shell, List, Reader and Compose. Compare each against the approved design at 1440px and on a phone. Get the spacing, type scale, components, empty and error states, and focus states right, and use the logo SVGs exactly.
- Also move Stalwart's config and data onto the mounted volume.

## Night 2 progress (28 Nov, founder away)
- **UI redesign:** done and committed (759902e). Flat and serious, with no shadows or glows. Covers login, shell, reader and compose, plus the phone layout.
- **Features added:** reply, reply-all with threading headers, search, archive and delete, and keyboard shortcuts.
- **QA tools:** `apps/web/qa/shots.mjs` takes visual screenshots in both themes at desktop and phone sizes. `apps/web/qa/e2e.mjs` runs the full user flow in a real browser and passes.
- **Stalwart persistence:** fixed. Config, data and logs are now bind-mounted under `dev/stalwart/`. The old container is kept stopped as `fllare-stalwart-backup-20261128`. Both e2e tests pass after the move.

### Later the same night
- **Live updates:** JMAP push streamed over fetch, with a "Live" indicator. Polling is only a fallback.
- **Undo send:** a 5-second hold.
- **Safe HTML mail:** messages render in a sandboxed iframe with remote images blocked until you choose to show them. Attachments can be viewed and downloaded.
- **Compose:** attachments by picker or drag and drop. Flag and mark-unread, with shortcuts `s` and `u`.
- **Conversations:** threaded list with counts; the reader stacks messages, collapses older ones and folds quoted text.
- **Sessions:** the gateway issues an HttpOnly, SameSite=Strict cookie and the browser never stores the password. CSRF header, lockout, 8 h idle and 7 d absolute expiry.
- **Gateway hardening:** CSP and security headers, body limits, constant-time admin token, access log, `scripts/dev.sh`.
- **Settings:** profile, signature (added to new messages and replies), out-of-office with dates (verified: a real auto-reply arrives), appearance, shortcuts, storage meter.
- **Workspace admin:** People (add with a one-time 20-character password, reset, remove by typing the email, self-delete blocked) and Domain setup (real MX, SPF, DKIM and DMARC from Stalwart, with live DNS status). Restricted to `FLLARE_ORG_ADMINS` and the admin's own domain, with an audit log in `dev/audit.log`.
- **Installable PWA:** manifest, maskable icons, a service worker that caches the app shell only, offline banner.
- **Paging:** infinite scroll, 50 per page.
- **Accessibility:** the axe-core WCAG 2.2 AA audit passes on every screen in both themes. Light muted text changed to `#686868`. Focus is trapped in dialogs.
- **Test suite, all passing:**
  - `qa/e2e.mjs`: mail, attachments, flags, threads, search, sessions.
  - `qa/e2e_settings.mjs` and `qa/e2e_admin.mjs`.
  - `qa/a11y.mjs`, `qa/pwa.mjs`, `qa/paging.mjs`.
  - Gateway: 69 Rust tests. Web: 12 unit tests.
- **Known gaps:**
  - No calendar or contacts UI yet, though Stalwart supports both.
  - No recipient autocomplete.
  - Inbound SMTP from outside takes about 40 s in dev because of Stalwart's DNS checks.
  - Sessions live in memory, so a gateway restart signs everyone out.
  - The lockout keys on the socket IP, so production behind a proxy needs a trusted-proxy setting.
  - Org admins come from an env list; Stalwart roles will replace it later.
- **Commits:** a policy hook blocked long multi-line commit messages, so some commits have short one-line messages without the co-author trailer.

### End of night 2 (≈ 04:45 Kigali)
- **Also added:**
  - Recipient autocomplete: frequent correspondents first, then the company directory.
  - Forward (`f`), carrying the original attachments.
  - Unread count in the tab title, and opt-in desktop notifications.
  - Calendar v1: week and day views, create, edit and delete, side-by-side overlaps, correct time zones, a current-time line.
  - Lazy-loaded screens: initial JS 102 KB gzip.
- **Packaging:** `deploy/` has a Dockerfile (172 MB, non-root, health check), docker-compose and a production checklist.
- **One-command test:** `./scripts/test_all.sh`. **13 of 13 groups pass**: Rust tests and clippy, web unit tests and build, JMAP send and receive, browser e2e for mail, settings, admin, calendar, notifications, paging and the PWA, and the WCAG 2.2 AA audit.
- **Showcase:** real screenshots of every screen are in `../Fllare_Design/Product_v0.2/index.html`.
- **Demo data:** Kwame has 70 seeded conversations and a week of meetings. Re-seed with `scripts/seed_inbox.py` and `scripts/seed_calendar.py`.
- **Suggested next steps:**
  1. Calendar invitations: attendees and iTIP emails.
  2. Contacts and Files apps; Stalwart already supports both.
  3. Persist sessions in Redis or Valkey so restarts don't sign people out.
  4. Mobile money billing.
  5. Deploy a staging stack in Kigali.
