# Fllare dev contract (v0, local)

Every agent builds against this file. Change it only by agreement.

## Services and ports (all on 127.0.0.1)
| Piece | Where | Port |
|---|---|---|
| Stalwart mail engine (Docker container `fllare-stalwart`, `--restart unless-stopped`) | config in `dev/stalwart/etc`, data in `dev/stalwart/data`, logs in `dev/stalwart/log` (all bind-mounted) | HTTP and JMAP and admin **8081** (8080 is taken by VS Code), SMTP 2525→25, SMTPS 1465→465, IMAPS 1993→993 |
| fllare-gateway (Rust, axum) | `services/gateway` | **4000** |
| Web app (Vite + React + TS) | `apps/web` | **5173** dev server |

## Dev domain and accounts
- Domain: `fllare.test`
- Users: `amara@fllare.test` and `kwame@fllare.test`. Both have the password `fllare-dev-1`.
- The Stalwart admin user is `admin`. Its password is in `dev/.env` as `STALWART_ADMIN_PASSWORD` and must never be committed.

## Gateway routes (port 4000)
- `GET /health` returns `{"status":"ok","stalwart":<bool>}`.
- `GET /.well-known/jmap`, `ANY /jmap/*` and `ANY /jmap` are a reverse proxy to `http://127.0.0.1:8081`.
  - It passes the `Authorization` header through unchanged.
  - It streams bodies. Uploads and downloads go through the same proxy.
- `GET /api/v1/accounts` and `POST /api/v1/accounts` (body: `{ "email", "password", "name" }`) list and create mail accounts through Stalwart's management API, using the admin credentials from the environment.
  - These routes are admin-only. Protect them with the header `x-fllare-admin-token` set to the value of env `FLLARE_ADMIN_TOKEN`.
- `GET /*` serves the built web app from `apps/web/dist`, with a single-page-app fallback to `index.html`.
- Hardening (all responses):
  - Security headers: `X-Content-Type-Options: nosniff` everywhere; `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and a `Permissions-Policy` that disables camera, microphone and geolocation. A `Content-Security-Policy` (see `services/gateway/src/middleware.rs`) is sent on everything except proxied JMAP responses. The web app must not use inline scripts or third-party origins other than Google Fonts.
  - Body limits: 50 MB for `/jmap/upload/*`, 1 MB for other `/jmap` requests, 64 KB for `PUT /api/v1/prefs/{key}`, 16 KB for the rest of `/api`. Larger bodies get `413`.
  - Sign-in lockout: proxied requests that carry `Authorization` and get `401` from Stalwart count as failures per connecting IP (`X-Forwarded-For` is ignored). 10 failures in 10 minutes lock the IP out of the proxy for 10 minutes: `429` with `Retry-After` and `{"error":{"code":"too_many_attempts",..}}`. A `2xx` with credentials resets the count. State is in memory.
  - Access log: one line per request (method, path without query, status, duration, upstream time). Headers are never logged.
  - Shutdown: SIGINT and SIGTERM drain in-flight requests for up to 10 seconds.
- Dev: `scripts/dev.sh` starts Stalwart, builds the web app and runs the gateway in the foreground.
- Environment: `STALWART_URL` (default `http://127.0.0.1:8081`), `STALWART_ADMIN_USER`, `STALWART_ADMIN_PASSWORD`, `FLLARE_ADMIN_TOKEN`, `FLLARE_WEB_DIST`, `FLLARE_DB`, `FLLARE_SECRET_KEY` and `FLLARE_GATEWAY_EGRESS` (see Account security). A `.env` file at the repo root or in `dev/.env` is loaded if present.

## Sessions (v1): the browser never holds the password
- `POST /api/v1/auth/login`, body `{ "email", "password" }`.
  - The gateway calls Stalwart `GET /jmap/session` with Basic auth.
  - **On 200:** it creates a server-side session (a random 256-bit id from a CSPRNG, stored in memory) and replies 200 with the JMAP session JSON exactly as Stalwart returned it. It also sets `Set-Cookie: fllare_session=<id>; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800`, plus `; Secure` when `FLLARE_COOKIE_SECURE=1`.
  - **On 401:** it replies 401 `{"error":{"code":"invalid_credentials"}}`. Each 401 counts toward the lockout; a successful login resets it.
- `GET /api/v1/auth/session` returns 200 with the JMAP session JSON (fetched fresh from Stalwart using the session's credentials) if the cookie is valid, or 401 otherwise. It also extends the idle timer.
- `POST /api/v1/auth/logout` deletes the session and clears the cookie with `Max-Age=0`. It always returns 204.
- **Session policy:** 8 hours idle timeout and 7 days absolute. Credentials live only in process memory, never on disk or in logs. A gateway restart signs everyone out, which is acceptable for now.
- **Proxy:** for `/jmap*` and `/.well-known/jmap`:
  - If the request has no `Authorization` header but has a valid `fllare_session` cookie, the gateway injects `Authorization: Basic …` from the session.
  - If the cookie is present but invalid or expired, it replies 401 `{"error":{"code":"session_expired"}}`.
  - Requests that still send `Authorization` keep working, for scripts and tests.
- **CSRF:** cookie-authenticated requests whose method is not GET or HEAD must carry the header `x-fllare-request: 1`, otherwise 403. `/api/v1/auth/login` is exempt. Together with `SameSite=Strict` this blocks cross-site forms.

## Workspace admin API (v1)
- **Who is an admin:** a cookie session whose email appears in env `FLLARE_ORG_ADMINS` (comma-separated, case-insensitive). In dev that is `amara@fllare.test`. Stalwart roles replace this later.
- **Admin scope:** an admin can manage only accounts on the domain of their own email address.
- **Every route** needs a valid cookie session, the CSRF header for non-GET requests, and admin status. It answers 401 without a session and 403 `{"error":{"code":"not_admin"}}` for non-admins.
- **Audit trail:** every mutation appends one JSON line to `dev/audit.log` (path from env `FLLARE_AUDIT_LOG`) with ts, actor, action, target and result. Passwords are never written to it.
- **Routes:**
  - `GET /api/v1/admin/me` returns `{ "isAdmin": bool, "domain": "fllare.test" }` for any signed-in user. Non-admins get `isAdmin: false`, not 403.
  - `GET /api/v1/admin/users` returns `[{ "id", "email", "name", "usedBytes"?: number, "quotaBytes"?: number }]`, sorted by email, for the admin's domain only.
  - `POST /api/v1/admin/users` takes `{ "localPart", "name" }`.
    - It creates `<localPart>@<admin domain>` with a generated temporary password (20 characters from a CSPRNG, unambiguous alphabet).
    - It returns 201 `{ "user": {...}, "tempPassword": "..." }`. The password is shown once and never stored by the gateway.
    - It returns 409 if the account exists and 422 for an invalid local part (allowed: `a-z 0-9 . _ -`, 1–64 characters, no leading or trailing dot).
  - `POST /api/v1/admin/users/{id}/reset-password` returns 200 `{ "tempPassword" }`.
  - `DELETE /api/v1/admin/users/{id}` requires the header `x-fllare-confirm: <that user's email>`. It returns 204, or 400 `confirm_mismatch`. An admin cannot delete their own account (400 `cannot_delete_self`).
  - `GET /api/v1/admin/dns` returns `{ "domain", "records": [{ "type", "name", "value", "purpose" }] }`. It includes MX, SPF (TXT), DMARC (TXT) and DKIM (TXT, using Stalwart's DKIM public key if the management API exposes it). Each record gets a `"status": "ok" | "missing" | "unknown"` from a live DNS lookup with a 3-second timeout, defaulting to `unknown` if resolution fails. This list drives the domain setup wizard.
- **Directory:** `GET /api/v1/directory` is open to any signed-in cookie session, not only admins. It answers 401 without a session.
  - It returns `[{ "name", "email" }]` for every individual account on the caller's own email domain, sorted by name (case-insensitive), then email. `name` falls back to the local part.
  - Like the admin API, it hides the Stalwart server admin account and other Admin-role accounts. It returns no ids, quota or roles.
  - Results are cached in memory per domain for 60 seconds. Creating or deleting a user through the admin API invalidates that domain's cache.

## Gateway store (v1.5)
- SQLite at env `FLLARE_DB` (default `dev/fllare.db`, git-ignored; `:memory:` in tests). Migrations run on start (`PRAGMA user_version`).
- It holds only what Stalwart has no place for: preferences, snooze/reminder schedules, shared-inbox assignments and notes. Mail state (folders, keywords, Sieve rules) stays in Stalwart.

## Preferences API (v1.5)
Cookie session; CSRF header on writes; 401 without a session.
- `GET /api/v1/prefs` returns `{ "<key>": <json> }` for the caller.
- `PUT /api/v1/prefs/{key}` stores any JSON body (≤ 64 KB, 413 above). Keys are `[a-z0-9._-]{1,64}` (400 `invalid_key`); at most 200 keys per user (422 `too_many_keys`). 204.
- `DELETE /api/v1/prefs/{key}` 204, idempotent.
- Keys used by the web app: `mail.vips`, `mail.notes`, `mail.splits`, `mail.views`, `mail.labelcolors`, `mail.rules`, `mail.muted`, `mail.blocked`, `mail.remind.hours`, `appearance` (`{theme, timeFormat, weekStart, mailLayout, calView, calDensity}`, mirrored into the device's `fllare.*` keys at start-up), `notifications.types` (`{mail, invite, meeting, snooze}` booleans, honoured by the bell and desktop notifications). Bare `null` values are refused.

## Snooze and reminders (v1.5)
Cookie session; CSRF on writes. `until` is RFC 3339 (any offset; at most a year ahead, a past time fires on the next pass; 422 `invalid_until`). Ids are JMAP ids (422 `invalid_ids`).
- `POST /api/v1/mail/snooze { "emailIds": [..≤500], "until" }` → 200 `{ "count", "until" }`. The client still archives and sets `$snoozed` itself; this records the return time.
- `GET /api/v1/mail/snooze` → `{ "<emailId>": "<until>" }`; `DELETE /api/v1/mail/snooze/{emailId}` → 204.
- Snoozes in a shared inbox: add `"accountId"` to the POST body and `?accountId=` to GET and DELETE. The account must be a shared account in the caller's JMAP session (404 otherwise); the worker wakes the emails in that account.
- `POST /api/v1/mail/remind { "emailId", "threadId", "until" }` → 201; `GET /api/v1/mail/remind` → `[{ "emailId", "threadId", "until" }]`; `DELETE /api/v1/mail/remind/{emailId}` → 204.
- **Worker:** every 30 s the gateway wakes due items whether or not the user is signed in.
  - Snooze: each listed email that still has `$snoozed` goes back to the Inbox (and leaves Archive; labels are kept), loses `$snoozed`, and the newest one loses `$seen`.
  - Reminder: if anyone other than the user (any of their identities) wrote in the thread after the sent message, the reminder is cancelled and `$remind` removed. Otherwise the sent message is also put in the Inbox, marked unread, `$remind` → `$reminder`. Pending reminders are also checked for replies every 5 minutes.
  - Discovery: the composer marks a sent message `$remind` ("Remind me if no reply"). Every 2 minutes, for every user with a live session, `$remind` messages without a schedule get one at `receivedAt` + the `mail.remind.hours` preference (1–720, default 72). `DELETE /api/v1/mail/remind/{id}` also removes `$remind` so it is not rediscovered.
  - Failures are retried with a 1-minute linear backoff, then dropped after 30 attempts.
- **How the worker reaches a mailbox without the user's password:** Stalwart's master-user login. HTTP Basic with username `<user>%<STALWART_ADMIN_USER>` and the Stalwart admin's secret opens `<user>`'s own JMAP session with `<user>`'s rights (verified on Stalwart 1.2.1: `username` and accounts are the user's; a wrong secret is 401; a non-admin master such as `elena%amara` is 403). The secret never leaves the gateway.

## Mail rules (v1.5)
- Stalwart 1.2.1 advertises JMAP for Sieve (`urn:ietf:params:jmap:sieve`, RFC 9661) with `fileinto`, `mailboxid`, `imap4flags`, `special-use`, `copy`, `redirect` (max 1 redirect) and more. The web app manages the user's script directly through `/jmap/`: upload the script blob, `SieveScript/validate`, `SieveScript/set` with `onSuccessActivateScript`. No gateway endpoint is needed.
- The web app stores the structured rules in `mail.rules` and compiles them to one script named `fllare` (`apps/web/src/mail/rules.ts`). Mute and Block sender are rules too.
- `addflag` must come before `fileinto`: imap4flags only affects actions that follow it.
- Out-of-office interplay: Stalwart stores the JMAP VacationResponse as its own Sieve script named `managed` (its body is `if false { … }` while auto-reply is off), and only one script can be active, so turning auto-reply on or off can deactivate `fllare`. The compiled `fllare` script therefore always starts with `include :personal :optional "managed";` so auto-replies keep working while rules run, and an inactive `fllare` is re-activated by the gateway worker (every 2 minutes, for signed-in users whose `mail.rules` has an enabled rule) and by the mail app when it loads. Verified live: a rule and an auto-reply both applied to the same message.
- Settings › Forwarding stores a rule of kind `forward` (no conditions, compiled as `if true { redirect :copy "…"; }`).
- The rules UI is reachable from the mail nav footer (Rules), the Help sheet ("Create a rule"), and the details panel's Thread tab (Create filter…, Mute conversation, Block sender). Mute = a rule on `In-Reply-To`/`References` containing the conversation's root Message-ID → mark read + archive; Block = `address :is "from"` → Spam.

## Shared inboxes (v1.5)
- A shared inbox is a Stalwart **Group** principal (`x:Account` `@type: "Group"`) with its own address. Mail to it is stored in the group's mailbox. Members are users with the group in `memberGroupIds`; Stalwart then lists the group as an extra non-personal account (`isPersonal: false`) in each member's JMAP session with full mail and submission rights and the group's identity, so members read and send from it through `/jmap/`. Removing a member removes the account from their session at once.
- Admin (same rules as the workspace admin API, audited):
  - `GET /api/v1/admin/shared-inboxes` → `[{ "id", "email", "name", "members": [email] }]`.
  - `POST /api/v1/admin/shared-inboxes { "localPart", "name", "members": [email] }` → 201. 409 `already_exists`, 422 `invalid_local_part` / `unknown_member` (members must be plain users on the admin's domain).
  - `PUT /api/v1/admin/shared-inboxes/{id}/members { "members": [email] }` replaces the member list.
  - `DELETE /api/v1/admin/shared-inboxes/{id}` with `x-fllare-confirm: <inbox address>` detaches the members, then deletes the group and its mail. 204.
- Members (404 unless the account is a shared account in the caller's own JMAP session):
  - `GET /api/v1/shared/{accountId}/members` → `[{ "email", "name" }]`.
  - `GET /api/v1/shared/{accountId}/assignments` → `{ "<threadId>": "<assignee email>" }`.
  - `GET /api/v1/shared/{accountId}/threads/{threadId}` → `{ "status": "open"|"done", "assignee", "updatedBy", "updatedAt", "notes": [{ "id", "author", "body", "createdAt" }] }`.
  - `PUT` the same path with `{ "assignee"?: email|null, "status"?: "open"|"done" }`. The assignee must be a member (422 `invalid_assignee`). Status is stored as JMAP keywords on every email of the thread (`$fllare_done` or `$fllare_open`), written with the member's own credentials. A thread is Done when its newest email has `$fllare_done`, so a new customer message reopens it.
  - `POST .../threads/{threadId}/notes { "body" }` (1–4000 characters) → 201; `DELETE .../notes/{id}` → 204, author only (403 `not_author`). Notes are internal and never sent.

## Dev Stalwart settings changed for the test suites
- `x:MtaInboundThrottle` "Sender address to recipient throttle" was raised from 25 to 2000 messages per hour (then `x:Action` `ReloadSettings`). Every e2e suite mails kwame@ from fllare.test, and repeated runs hit the default within an hour, deferring delivery and failing unrelated suites. Production keeps Stalwart's default.

## Account security (v2, Phase 6)
Cookie session; CSRF on writes; every security action is audited (actor = the user).
- **Secret key.** Two-step secrets are sealed with ChaCha20-Poly1305 under a key derived (HMAC-SHA256) from `FLLARE_SECRET_KEY` (≥ 16 characters; 32 random bytes in hex recommended), with the user's email as associated data. Recovery codes are stored as HMAC-SHA256 digests. Generate one per environment and keep it out of git: `printf 'FLLARE_SECRET_KEY=%s\n' "$(openssl rand -hex 32)" >> dev/.env`. Changing it makes existing two-step secrets unreadable (people then need an admin reset). Without it, enabling two-step sign-in answers 503 `secret_key_missing`.
- **Sign-in with a second step.** `POST /api/v1/auth/login` with a correct password for an enrolled account answers 200 `{"twoFactor":"verify","challenge"}` and no cookie. If the organisation requires two-step sign-in and the user has none, it answers `{"twoFactor":"setup","challenge","secret","otpauth"}`. `POST /api/v1/auth/login/verify {challenge, code}` (no CSRF header needed) accepts a TOTP code (SHA-1, 6 digits, 30 s, ±1 step; each step works once: replays are 401 `code_used`) or an unused recovery code, then sets the cookie and answers `{"session": <JMAP session>, "factor", "recoveryCodes"? (setup only), "recoveryCodesLeft"? (recovery only)}`. Challenges live 5 minutes in memory and die after 5 wrong codes (`attemptsLeft` in the error). Wrong codes count toward the per-IP sign-in lockout. A suspended account gets 403 `account_suspended`.
- **Proxy.** Basic credentials sent straight to `/jmap*` for an account with two-step sign-in are refused (401 `two_factor_required`) unless they are an app password (`app_…`); a suspended account's Basic credentials get 403.
- **Mail apps.** With `FLLARE_GATEWAY_EGRESS` (comma-separated IPs/CIDRs Stalwart sees the gateway connect from) set, enabling two-step sign-in restricts the account's Stalwart password credential to those addresses (`allowedIps`), so IMAP/SMTP/JMAP straight to Stalwart need an app password. In dev, Docker makes every host client appear as 172.16.0.0/12, so dev uses that range and the restriction is not observable from the host. Production must set it to the gateway's private address only.
- Routes: `GET /api/v1/account/security`; `POST /api/v1/account/password {current, next}` (re-checks the current password; minimum length from the org policy, default 10; signs out the user's other sessions, keeps this one); `POST /api/v1/account/2fa/setup` → `{secret, otpauth}` (pending until enabled); `POST /api/v1/account/2fa/enable {code}` → `{recoveryCodes}` (10, shown once); `POST /api/v1/account/2fa/disable {password, code}` (403 `required_by_policy` when required); `POST /api/v1/account/2fa/recovery-codes {code}` (TOTP only); `GET /api/v1/account/sessions` (`id` is a public handle, never the cookie), `DELETE /api/v1/account/sessions/{id}`, `POST /api/v1/account/sessions/revoke-others`; `GET /api/v1/account/signins` (30 days); `GET|POST /api/v1/account/app-passwords` (`POST {name, password}` → 201 `{id, name, secret}`, secret shown once; Stalwart `x:AppPassword` via the master login), `DELETE /api/v1/account/app-passwords/{id}`.
- Sessions now record the sign-in IP and user agent. Web sign-ins (every outcome) are stored in the `signins` table; mail-app sign-ins go straight to Stalwart and are not recorded.

## Admin console API (v2, Phase 5)
Same rules as the workspace admin API (cookie session, CSRF, org admin, own domain, audited).
- **Audit store.** Every audited action is written to both `dev/audit.log` (unchanged) and the SQLite table `audit_events`, which has triggers that refuse UPDATE and DELETE (append-only). On start, older lines from the log file are imported once. `GET /api/v1/admin/audit?actor=&action=&target=&from=&to=&before=&limit=` (`action` matches exactly or as a prefix such as `user`; `from`/`to` Unix seconds; cursor `before` = `nextBefore`) → `{events: [{id, at, actor, action, target, result, ip}], actions, nextBefore}`.
- `GET /api/v1/admin/users` items now also carry `status` (`active`|`suspended`), `role` (`admin`|`member`), `twoFactor`, `lastSignIn` (last successful web sign-in), `aliases` and `createdAt`.
- `GET|PATCH /api/v1/admin/users/{id}` (detail with groups, shared inboxes, sessions, sign-ins; patch `{name?, quotaBytes? (null = no limit, ≥ 1 MB)}`), `PUT /api/v1/admin/users/{id}/aliases {aliases}` (local parts or addresses on the domain; 409 if taken by any person, alias or group), `POST /api/v1/admin/users/{id}/suspend|unsuspend|sign-out|reset-2fa`, `POST /api/v1/admin/users/import {users: [{localPart, name}]}` (≤ 100, per-row results with temporary passwords).
- **Suspension** blocks gateway sign-in, ends the user's sessions, and sets `allowedIps` on the Stalwart password and every app password to 192.0.2.1 (TEST-NET-1, never routable), so IMAP/SMTP stop too; mail keeps arriving. Stalwart's `expiresAt` was tried first and does not block sign-in on 1.2.1. Unsuspend restores the two-step restriction or clears it.
- **Groups** are Stalwart `x:MailingList` objects (distribution lists: mail is delivered to every member's own inbox; members may be any address). `GET|POST /api/v1/admin/groups`, `PUT|DELETE /api/v1/admin/groups/{id}` (delete needs `x-fllare-confirm: <address>`). Shared inboxes stay Stalwart Group principals.
- `GET|PUT /api/v1/admin/security {twoFactor: off|admins|everyone, minPasswordLength: 8-128}` (enforced at each person's next sign-in), `GET /api/v1/admin/signins?email=&days=`, `GET /api/v1/admin/sessions`, `DELETE /api/v1/admin/sessions/{id}`.
- **Storage.** `GET|PUT /api/v1/admin/storage {defaultQuotaBytes?, applyToUnlimited?}`. New people get the default (15 GB unless changed) as Stalwart `quotas/maxDiskQuota`, so JMAP `Quota/get` reports a real limit; `applyToUnlimited` gives it to everyone without one (applied in dev on 30 Nov).
- **Overview and reports** (`GET /api/v1/admin/overview`, `GET /api/v1/admin/reports?days=7|14|30&refresh=1`): people and storage from Stalwart accounts; mail volume counted per UTC day from each mailbox with the master login (received = any folder except Sent/Drafts, sent = Sent; bounce notices = mail from mailer-daemon/postmaster), cached 5 minutes; DNS health from the live check. Stalwart 1.2.1's metrics and delivery traces (`x:Metric`, `x:Trace`) are Enterprise-only, so delivery traces and spam statistics are not reported.

## Web app → backend
- Vite's dev server proxies `/jmap`, `/.well-known`, `/api` and `/health` to `http://127.0.0.1:4000`.
- Login posts to `/api/v1/auth/login`. On page load the app calls `GET /api/v1/auth/session` to restore the session. JMAP calls rely on the cookie and send `x-fllare-request: 1`. The app never stores the password.
- The session returns absolute URLs such as `apiUrl` and `downloadUrl` that may point at Stalwart's own hostname. The client must rewrite their origin to `window.location.origin`.
- The design system lives in `../Fllare_Design/fllare.css` and `../Fllare_Design/logo_svg/`. Copy these into `apps/web` and do not invent new colours.

## Done = usable v0
Amara logs in on the web, sees the inbox, opens a message, writes to Kwame and sends it. Kwame logs in and receives it. Dark and light mode both work.

## Launch readiness (Phase 8)
- `POST /api/v1/client-errors {message, stack?, route?, version?, kind?}`: no session needed, CSRF header required, 30 reports per IP per minute (429), 204. Stored one row per fingerprint with a counter; emails and long ids are masked; kept 30 days (hourly job). Gateway 5xx answers go to the same table with `source: "server"`.
- `GET /api/v1/admin/system`: gateway version/build/uptime, Stalwart reachability, outbound queue (`available:false` if Stalwart will not say), last backup (from the `FLLARE_BACKUP_MARKER` file) and error groups. `DELETE /api/v1/admin/system/errors/{fingerprint}` dismisses a group.
- `GET /api/v1/admin/deliverability`, `POST .../check`: MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT and PTR checks with history; run every `FLLARE_DNS_CHECK_MINUTES` (default 360). The Overview lists checks that used to pass as `deliverability.regressions`.
- `PUT/DELETE /api/v1/admin/dmarc`, `POST .../dmarc/fetch`: collect DMARC aggregate reports (XML, gzip, zip) in `dmarc@<domain>`; summary per sending address.
- `POST /api/v1/account/2fa/cancel`: discard a setup that was not confirmed (204; 409 if already on).
- New people created by an admin get preference `onboarding = {"state":"pending"}`; the web app shows the welcome flow once and stores `done` or `skipped`.
- `FLLARE_ENV=production` makes startup fail when required settings are missing; `FLLARE_COOKIE_SECURE=1` also sends HSTS.

## Single sign-on and provisioning (SSO, SCIM)
Code: `services/gateway/src/{oidc,sso,sso_store,scim}.rs`; web `src/sso.ts`, `src/components/login-form.tsx`, `src/admin/sso/*`. Tests: `services/gateway/tests/sso.rs` (mock IdP + mock Stalwart), `apps/web/qa/e2e_sso.mjs` (browser, mock IdP `qa/mock_idp.mjs`).
- **Scope.** Settings are per workspace (keyed by its primary domain) and apply to the workspace's verified domains (`domains_setup::workspace_domains`: the operator-provisioned primary domain plus added domains proven by `_fllare-verify` TXT). Other domains get password sign-in only.
- **Discovery.** `GET /api/v1/auth/discover?email=` → `{domain, password, ssoOnly, providers:[{id, name, label}]}`. Depends only on the domain (unknown people get the identical answer). A provider is listed only when the server app is configured (env), the workspace enabled it, and (company connector) its sealed secret opens.
- **Flow.** `GET /api/v1/auth/sso/start?provider=google|microsoft|oidc&email=&return=` (top-level navigation) → 303 to the IdP with PKCE S256, `state` (256-bit, single use, bound to an HttpOnly `fllare_sso` SameSite=Lax cookie on `/api/v1/auth/sso`) and `nonce`. `GET /api/v1/auth/sso/callback` validates (signature against JWKS, `iss`, `aud`, `azp`, `exp`, `nonce`) and ends in a 303: into the app with the session cookie, to `/#sso=<id>` when a second step is needed (`POST /api/v1/auth/sso/handoff {id}` with the same cookie returns `{twoFactor, challenge, email, secret?, otpauth?}` once; finish with `/api/v1/auth/login/verify`), or to `/#sso_error=<code>`.
- **Provider rules.** Google: `email_verified` must be true and `hd` must equal the Workspace domain (default: the workspace domain); key `sub`. Microsoft (`organizations` authority, multi-tenant app): tenant `9188040d-…` (personal accounts) refused; `iss` must be exactly `https://login.microsoftonline.com/{tid}/v2.0` for the token's `tid`; `tid` must equal the tenant the workspace pinned (required to enable); key `tid`+`oid`. Company connector: issuer must equal the discovery document's; `email_verified=false` refused; key `iss`+`sub`; email/name claims configurable.
- **Linking** (`external_identities`): a known key signs into its linked mailbox. Otherwise the asserted email must be on a verified workspace domain and the mailbox must exist (admin-created or SCIM) — or, with just-in-time creation on, it is created with a random password. A mailbox that already has any linked identity is never linked to another by email (`already_linked`). Privileged Stalwart accounts never sign in this way. Deleting a mailbox forgets its links.
- **Session.** A normal gateway session that reaches Stalwart with the master login (`user%admin`); no mailbox password is involved. Suspension is checked on every use of an SSO session (the master login ignores Stalwart's lockdown). Second step: the usual rules (enrolled → code; policy requires → set up), unless the workspace turned on "trust IdP MFA" and the token's `amr` shows MFA (`mfa`, `mca`, or two methods) or carries no `amr`.
- **SSO sessions and sensitive changes.** No password to re-enter: app passwords and turning off two-step need an IdP confirmation in the last 10 minutes (`reauth_required` otherwise; Settings offers "Confirm with …"). Password change answers 403 `sso_session`. `GET /api/v1/account/security` adds `signIn {signedInWith, signedInWithName, confirmedAt, reauthLeft, ssoOnly, breakGlass, providers, identities}`.
- **SSO only.** Password sign-in → 403 `sso_required` before Stalwart sees the password; the JMAP proxy refuses the mailbox password (`sso_required`); with `FLLARE_GATEWAY_EGRESS` the mailbox password is restricted to the gateway's address (Stalwart applies `allowedIps` to the master login too, so "nowhere" would break SSO sessions). Break-glass owners (1–5 workspace admins, required) keep password sign-in with a mandatory second step (set up at sign-in if missing); their sign-ins are audited as `auth.break_glass_login`.
- **Admin API** (org admins, CSRF on writes, all audited): `GET|PUT /api/v1/admin/sso` (`{google:{enabled,hostedDomain}, microsoft:{enabled,tenantId}, oidc:{enabled,name,issuer,clientId,clientSecret?,clearSecret?,emailClaim,nameClaim}, ssoOnly, breakGlass, jit, trustIdpMfa}`; the secret is sealed with `FLLARE_SECRET_KEY` and never returned, only `hasSecret`; enabling the connector performs a real discovery fetch; SSO-only changes resync every mailbox and return `credentialSync {updated, failed}`), `POST /api/v1/admin/sso/test {issuer?}` (real discovery + JWKS fetch), `GET /api/v1/admin/sso/identities?email=`, `DELETE /api/v1/admin/sso/identities/{id}` (ends that person's SSO sessions), `POST|DELETE /api/v1/admin/sso/scim-token` (shown once, stored as SHA-256). In production, company issuers must be https on public addresses.
- **SCIM 2.0** at `/scim/v2` (Bearer token; wrong tokens count toward the lockout; `application/scim+json`): `ServiceProviderConfig`, `ResourceTypes`, `Schemas`; `Users` (POST, GET list with `filter=userName eq "…"`/`externalId eq`, paging `startIndex`/`count` ≤ 200, GET/PUT/PATCH/DELETE by id). `userName` = mailbox address on a verified workspace domain (immutable). `active:false` suspends (sessions end; password and app passwords stop; mail keeps arriving); DELETE suspends and hides (404 afterwards), POSTing the same userName brings it back. Break-glass owners cannot be deactivated (400 `mutability`). Entra quirks handled: `"op":"Replace"`, `"value":"False"`, path-less dotted keys. `Groups` (SCIM-created only) are Stalwart groups (shared mailboxes); members via `memberGroupIds`; PATCH add/replace/remove incl. Okta's `members[value eq "id"]`; PATCH answers 204; DELETE removes members and hides the group (its mail stays).
- **Audit actions:** `auth.sso_login` (ok / second_step / refusal code), `sso.link`, `sso.unlink`, `user.create_jit`, `sso.google|microsoft|oidc|oidc_secret|sso_only|break_glass|jit|trust_idp_mfa|config|credential_sync|test_connection|scim_token_create|scim_token_replace|scim_token_revoke`, `scim.user_create|user_update|user_suspend|user_reactivate|user_delete|group_create|group_update|group_delete|auth_failed`. Sign-in history records SSO refusals as `sso_<code>`.
- **Mail apps** keep using app passwords (no OAuth for IMAP/SMTP).

## Bring your domain, mail import (domains_setup.rs, import.rs)
Code: `services/gateway/src/{domains_setup,authdns,cloudflare,registrar,spf,import,imapc}.rs`; web `src/admin/Domains.tsx`, `src/admin/domain/*`, `src/admin/import/*`. Tests: `tests/{domains,import}.rs`, `qa/e2e_domains.mjs`, `qa/e2e_import.mjs`.
- **Workspace domains.** A workspace is its admin's primary domain plus the domains it added and verified (`domains_setup::workspace_domains`). Admin scoping (`in_scope`, People, Overview, import) covers all of them; people are created on one with `POST /api/v1/admin/users {localPart, name, domain?}` (422 `unknown_domain` until the domain is verified). Groups, aliases, shared inboxes, the colleague directory and security policies stay on the primary domain.
- `GET|POST /api/v1/admin/domains`, `GET|DELETE /api/v1/admin/domains/{domain}` (delete needs `x-fllare-confirm: <domain>`, refused with people on it), `POST .../check` (look now), `POST .../send-steps {to:[≤3], note}` (real email from the admin's identity), `POST .../cloudflare/verify|apply {token, includeMx}`, `GET .../cutover`. All admin-only, CSRF on writes, audited (`domain.add|check|remove|send_steps|cloudflare_verify|cloudflare_apply`).
- **Adding** creates the domain in Stalwart (which makes the Ed25519 and RSA DKIM keys), a `dmarc@<domain>` report mailbox, and a random ownership token. Ownership TXT: `_fllare-verify.<domain>` = `fllare-verification=<token>`.
- **Records** come from Stalwart's `dnsZoneFile` with: DMARC `p=none` and `rua` to the DMARC mailbox; SPF merged into an existing record (never a second one, 10-lookup count); MTA-STS (Stalwart serves it in `testing` mode) and TLS-RPT; autoconfig/autodiscover CNAMEs and SRV (recommended). Required: ownership, MX, SPF, DKIM, DMARC.
- **Checks read the domain's authoritative nameservers** (`authdns.rs`: find the delegation, ask each nameserver directly with recursion off; a value counts only when every answering server has it), not a cached resolver. Record status is `ok | missing | conflict | unknown`. Domain status: `pending` (no ownership proof) → `verified` → `records_ready` (everything but MX) → `live` (MX is Fllare's). A worker re-checks every `FLLARE_DOMAIN_CHECK_MINUTES` (default 5; hourly after a day) and emails the admin once when records are ready (with the existing MX explained) and once when mail arrives.
- **Registrar** is guessed from nameserver names (`registrar.rs`: Cloudflare, GoDaddy, Namecheap, Squarespace/Google, IONOS, Route 53, OVH, Hostinger and more), with short per-provider steps. Warnings: existing MX (cut-over), existing or multiple SPF, SPF over 10 lookups, Cloudflare proxy on mail hostnames.
- **Cloudflare one-click** (`cloudflare.rs`): the gateway calls the Cloudflare API itself (Stalwart's built-in provider exists in 1.2.1 but keeps the token in its own store and gives no per-record result). The token is held for the request only: not stored, not logged, not in the audit trail. SPF is merged in place, an existing DMARC policy is kept, mail records are written DNS-only, MX is touched only with `includeMx` (cut-over: old MX removed, Fllare's added).
- **Import** (`import.rs`, `imapc.rs`): IMAP in the gateway (Stalwart's migration tool is a separate CLI), `GET|POST /api/v1/admin/import/jobs` (`target`, `host`, `port`, `security` tls|starttls, `username`, `password`), `GET|DELETE .../{id}`, `POST .../{id}/sync`, `POST .../import/test` (folders, counts, mapping), `GET .../import/presets`; the same under `/api/v1/import/*` for the signed-in person's own mailbox, plus `POST /api/v1/import/contacts` (raw .vcf body) and `POST /api/v1/import/calendar` (raw .ics body; no invitations are sent). Read-only on the source; folders map to mailboxes (roles by IMAP special-use or name), flags to keywords, INTERNALDATE to `receivedAt`; Gmail labels share one copy per Message-ID and All Mail adds only unlabelled mail. Resumable per folder (UIDVALIDITY + last UID), self-paced to ~12 requests/s (Stalwart allows 1000 a minute per account) with 429 backoff. The source password is sealed with `FLLARE_SECRET_KEY` for resume and "Sync again" and deleted with the job (and after 30 idle days). Production refuses private addresses and `insecure`/`none` options.
- **Development only (never read when `FLLARE_ENV=production`):** `FLLARE_DEV_VERIFIED_DOMAINS` (comma list treated as owned), `dev/dns.json` or `FLLARE_DEV_DNS_FILE` (scripted authoritative DNS and a Cloudflare API base for reserved `.test` names), `FLLARE_CLOUDFLARE_API`.
