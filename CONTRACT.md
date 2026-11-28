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
  - Body limits: 50 MB for `/jmap/upload/*`, 1 MB for other `/jmap` requests, 16 KB for `/api`. Larger bodies get `413`.
  - Sign-in lockout: proxied requests that carry `Authorization` and get `401` from Stalwart count as failures per connecting IP (`X-Forwarded-For` is ignored). 10 failures in 10 minutes lock the IP out of the proxy for 10 minutes: `429` with `Retry-After` and `{"error":{"code":"too_many_attempts",..}}`. A `2xx` with credentials resets the count. State is in memory.
  - Access log: one line per request (method, path without query, status, duration, upstream time). Headers are never logged.
  - Shutdown: SIGINT and SIGTERM drain in-flight requests for up to 10 seconds.
- Dev: `scripts/dev.sh` starts Stalwart, builds the web app and runs the gateway in the foreground.
- Environment: `STALWART_URL` (default `http://127.0.0.1:8081`), `STALWART_ADMIN_USER`, `STALWART_ADMIN_PASSWORD`, `FLLARE_ADMIN_TOKEN` and `FLLARE_WEB_DIST`. A `.env` file at the repo root or in `dev/.env` is loaded if present.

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

## Web app → backend
- Vite's dev server proxies `/jmap`, `/.well-known`, `/api` and `/health` to `http://127.0.0.1:4000`.
- Login posts to `/api/v1/auth/login`. On page load the app calls `GET /api/v1/auth/session` to restore the session. JMAP calls rely on the cookie and send `x-fllare-request: 1`. The app never stores the password.
- The session returns absolute URLs such as `apiUrl` and `downloadUrl` that may point at Stalwart's own hostname. The client must rewrite their origin to `window.location.origin`.
- The design system lives in `../Fllare_Design/fllare.css` and `../Fllare_Design/logo_svg/`. Copy these into `apps/web` and do not invent new colours.

## Done = usable v0
Amara logs in on the web, sees the inbox, opens a message, writes to Kwame and sends it. Kwame logs in and receives it. Dark and light mode both work.
