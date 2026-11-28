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
- Environment: `STALWART_URL` (default `http://127.0.0.1:8081`), `STALWART_ADMIN_USER`, `STALWART_ADMIN_PASSWORD`, `FLLARE_ADMIN_TOKEN` and `FLLARE_WEB_DIST`. A `.env` file at the repo root or in `dev/.env` is loaded if present.

## Web app → backend
- Vite's dev server proxies `/jmap`, `/.well-known`, `/api` and `/health` to `http://127.0.0.1:4000`.
- Login uses an email and password. Use HTTP Basic auth on `GET /.well-known/jmap` to get the JMAP session.
- The session returns absolute URLs such as `apiUrl` and `downloadUrl` that may point at Stalwart's own hostname. The client must rewrite their origin to `window.location.origin`.
- The design system lives in `../Fllare_Design/fllare.css` and `../Fllare_Design/logo_svg/`. Copy these into `apps/web` and do not invent new colours.

## Done = usable v0
Amara logs in on the web, sees the inbox, opens a message, writes to Kwame and sends it. Kwame logs in and receives it. Dark and light mode both work.
