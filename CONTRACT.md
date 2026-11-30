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
- Environment: `STALWART_URL` (default `http://127.0.0.1:8081`), `STALWART_ADMIN_USER`, `STALWART_ADMIN_PASSWORD`, `FLLARE_ADMIN_TOKEN`, `FLLARE_WEB_DIST` and `FLLARE_DB`. A `.env` file at the repo root or in `dev/.env` is loaded if present.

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
- Keys used by the web app: `mail.vips`, `mail.notes`, `mail.splits`, `mail.views`, `mail.labelcolors`, `mail.rules`, `mail.muted`, `mail.blocked`.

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

## Web app → backend
- Vite's dev server proxies `/jmap`, `/.well-known`, `/api` and `/health` to `http://127.0.0.1:4000`.
- Login posts to `/api/v1/auth/login`. On page load the app calls `GET /api/v1/auth/session` to restore the session. JMAP calls rely on the cookie and send `x-fllare-request: 1`. The app never stores the password.
- The session returns absolute URLs such as `apiUrl` and `downloadUrl` that may point at Stalwart's own hostname. The client must rewrite their origin to `window.location.origin`.
- The design system lives in `../Fllare_Design/fllare.css` and `../Fllare_Design/logo_svg/`. Copy these into `apps/web` and do not invent new colours.

## Done = usable v0
Amara logs in on the web, sees the inbox, opens a message, writes to Kwame and sends it. Kwame logs in and receives it. Dark and light mode both work.
