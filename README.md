# Fllare Admin

The platform administration console for the Fllare team. Operators use it to watch signups (including the people who never finished), look after customer workspaces, and check that the platform is healthy.

It is a **separate application**, with its own repo, build and deployment. It is not part of the customer web app, and it shares no session with it.

![Overview](docs/overview.png)

## What it does

| Area | What you can do |
|---|---|
| Sign in | Email and password, then a mandatory authenticator code. Sessions expire and say so; sign out ends the session. |
| Overview | KPI tiles, signup funnel, 30-day trends, open alerts. |
| Signups | Dense table with search, status/step/date filters, saved views, sort. A row opens a drawer with every answer, flags and the step timeline. Resend verification, approve, block (with reason), issue an invite code, export CSV. |
| Workspaces | Search and filter. Detail page: profile, domains with DNS and deliverability status, people, usage, timeline, internal notes. Suspend, restore, extend a domain claim, reset owner access, transfer ownership, soft-delete and restore. Destructive actions need the workspace name typed. |
| System health | Green, amber, red status board: mail engine (reachability and pinned version), gateway, queue, backups and the last restore test, client errors, 5xx, background jobs, the engine contract suite. |
| Settings | Signup mode, invite codes, email and domain blocklist, operators (read-only), platform audit log with filters and CSV export. |
| Everywhere | Ctrl/Cmd K command palette (jump to any workspace, signup or page), light and dark themes, keyboard friendly, axe clean. |

Design notes and references are in [docs/DESIGN.md](docs/DESIGN.md).

## Run it

Requirements: Node 20+ and pnpm.

```
pnpm install
pnpm dev          # the app on http://127.0.0.1:5180 and the mock Operator API on :4100
```

Sign in with `ops@fllare.test` and `fllare-ops-1`. The second step needs a real TOTP code. In dev the mock uses the secret `JBSWY3DPEHPK3PXP` (add it to any authenticator app), or print the current code:

```
pnpm exec tsx -e "import('./mock/totp.ts').then(m => console.log(m.totp()))"
```

| Script | |
|---|---|
| `pnpm dev` | App (Vite) and mock API together. `pnpm dev:app` runs only the app. |
| `pnpm mock` | Only the mock Operator API (`MOCK_PORT`, `MOCK_LATENCY` ms). |
| `pnpm build` | Typecheck and production build into `dist/`. |
| `pnpm test` | Unit tests (formatters, API client, saved filters, config, TOTP, CSP). |
| `pnpm e2e` | Playwright against the **production build under the production CSP** and the mock API. Covers sign-in with TOTP, session expiry, every page and every action, the command palette, and axe on every page and dialog in both themes. Fails on any console error, which includes CSP violations. |
| `pnpm shots` | 1440 by 900 at 2x screenshots, light and dark. |

### Developing against the real gateway

Start the gateway with its operator listener (default `http://127.0.0.1:4100`) and point the dev server at it:

```
OPERATOR_UPSTREAM=http://127.0.0.1:4100 pnpm dev:app
```

The browser still calls the same-origin path `/operator-api`; Vite forwards it. Note that the real listener sets a `__Host-` cookie, which needs HTTPS: use the container (below) or a local TLS terminator when testing against it.

## Architecture

```
 operator's browser ──VPN / internal network──▶ admin.internal.fllare.com
                                                   │  Caddy: static app, strict CSP, security headers
                                                   │  /operator-api/*  (same origin, no CORS)
                                                   ▼
                                       gateway operator listener  (internal interface only)
                                                   │  password + mandatory TOTP
                                                   │  __Host-fllare_op session cookie + CSRF header
                                                   ▼
                                            gateway · mail engine · audit log
```

- The app is a static bundle: Vite, React, TypeScript, Tailwind v4, shadcn/ui, TanStack Query, React Router.
- All server access goes through one typed client layer (`src/lib/api/`): `client.ts` (fetch, cookies, CSRF, 401 handling, CSV download), `endpoints.ts` (one function per API route), `types.ts` (wire types), `hooks.ts` (queries and the shared action hook).
- The container proxies `/operator-api/*` to the operator listener, so the browser only ever talks to one origin. The session cookie is host-only and never crosses a site boundary.
- The container serves `/config.json` from its environment, so one image runs in production, staging and development. The only thing it changes in the UI is the environment band.

## Security model

1. **Network.** The admin app and the Operator API are never exposed on the public customer domain. The operator listener is bound to an internal interface; the admin container is published on the VPN or internal network only (or behind an IP allow-list at your edge). The app contains no secrets and is safe to serve, but it should not be reachable from the internet.
2. **Operator identity.** Password plus mandatory TOTP, enforced by the gateway, not by this app. The session lives in an `HttpOnly`, `Secure`, `SameSite=Strict`, `__Host-` cookie. Writes carry a CSRF header taken from the sign-in response and held in memory only (never in storage).
3. **Browser hardening.** A strict CSP (`default-src 'none'`, `script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`; the one runtime `<style>` that Radix injects carries a per-request nonce), plus `nosniff`, `no-referrer`, `X-Frame-Options: DENY`, a locked-down Permissions-Policy, COOP/CORP and HSTS. `noindex` everywhere. Responses to the app shell are never cached.
4. **Container.** Non-root user, read-only root filesystem, no capabilities, `no-new-privileges`, tmpfs for the little that Caddy writes.
5. **Accountability.** Every action goes through the Operator API, which writes the platform audit log. The app has no way to act without it.
6. **Fail-safe labels.** An unknown environment value shows the PRODUCTION band.

## Deploy

Example at `admin.internal.fllare.com`, behind the VPN.

1. Build and publish the image (from CI):
   ```
   docker build -t registry.example/fllare-admin:0.1.0 .
   ```
2. On a host that is on the VPN and can reach the gateway's operator listener, adapt [docker-compose.yml](docker-compose.yml): set `OPERATOR_UPSTREAM` to the listener's internal address, set `FLLARE_ENVIRONMENT`, and bind the published port to the VPN interface address (not `0.0.0.0`).
3. Put TLS in front. Either terminate it on the same host (your internal reverse proxy or Caddy with an internal CA) or use a certificate for `admin.internal.fllare.com` from your internal PKI. The `__Host-` session cookie requires HTTPS.
4. Point internal DNS for `admin.internal.fllare.com` at that host. Do not create a public DNS record.
5. Check `https://admin.internal.fllare.com/healthz` returns 200, then sign in. The band should read the right environment.

Runtime settings: `FLLARE_ENVIRONMENT` (`production`, `staging`, `development`) and `OPERATOR_UPSTREAM`. Build-time defaults for local work are in `.env.example`.

## Aligning with the real Operator API

The Operator API is being built in the product repo (`CONTRACT.md` under "Operator API" and `docs/operator-api.yaml`, OpenAPI 3.1). Until those land, this app builds against the typed client and the mock server, which are modelled on the agreed feature list. Everything the app assumes is isolated in four places:

| Assumption | Where to change it |
|---|---|
| Paths, methods and request bodies | `src/lib/api/endpoints.ts` |
| Response shapes | `src/lib/api/types.ts` (replace with types generated from the OpenAPI file, for example with `openapi-typescript`, and fix what the compiler flags) |
| CSRF header name and where the token comes from | `src/lib/api/client.ts` (`X-CSRF-Token`, taken from the TOTP response and `/auth/session`) |
| Error envelope `{ error: { code, message, fields } }` | `toError` in `src/lib/api/client.ts` |
| Saved signup filters | Browser-local today (`src/lib/saved-filters.ts`). If the API gains shared views, swap the store. |

After changing them, update `mock/server.ts` to match, or retire it and run e2e against a seeded gateway. The e2e suite is the safety net: it exercises every route the app uses.

## Layout

```
src/lib/api/      typed client, endpoints, hooks
src/pages/        Login, Overview, Signups (+ drawer), Workspaces (+ detail), Health, Settings
src/components/   shell, command palette, confirm dialog, charts, shadcn/ui primitives
mock/             local Operator API (real TOTP, cookie session, CSRF, audit trail)
e2e/              Playwright specs, including axe
docker/Caddyfile  headers, CSP, runtime config, proxy
csp.ts            the one CSP definition (Caddy and e2e use the same policy)
```
