# Compact Admin

The platform administration console for the Compact team. Operators use it to watch signups (including the people who never finished), look after customer workspaces, and check that the platform is healthy.

It is a **separate application**, with its own repo, build and deployment. It is not part of the customer web app, and it shares no session with it.

![Overview](docs/overview.png)

## What it does

| Area | What you can do |
|---|---|
| Sign in | Mailbox, password, then a mandatory authenticator code (the same two-step sign-in as the customer app). Sessions end after 30 minutes idle or 12 hours; the app warns five minutes ahead and offers "Stay signed in". |
| Home | Needs attention first (alerts, stuck onboarding, approvals waiting for you, incidents, abuse), a platform strip, customer KPIs, the onboarding pipeline and recent activity. |
| Customers | Organizations (list with status tabs and sorting) and Organization 360 (overview, people, domains, activity, notes, danger zone), People and Domains across organizations, and the Onboarding pipeline with stuck cases and the waitlist. |
| Support | Requests and Conversations: placeholders for the in-house support assistant. |
| Mail operations | Delivery & queue (by destination, reasons, queued messages with retry and cancel), Deliverability (rates, bounce classes, organizations at risk, DMARC, blocklists) and Suppressions. |
| Trust & safety | Abuse reports, Blocks & suspensions, and Sending limits (tiers, overrides, defaults). |
| Platform | Service health, Incidents & maintenance, Background jobs (run now), Engine & versions (delivery events), Backups. |
| Staff & access | Staff (add, change role, remove, approvals), Roles & permissions, and the Audit log. |
| Settings | Signup policy and Invite codes. |
| Everywhere | Ctrl/Cmd K command palette, light and dark themes, keyboard friendly, axe clean, a page-level error boundary so one bad response never blanks the console. |

Design notes and references are in [docs/DESIGN.md](docs/DESIGN.md).

## Run it

Requirements: Node 20+ and pnpm.

```
pnpm install
pnpm dev          # the app on http://127.0.0.1:5180 and the mock Operator API on :4180
```

Sign in with `ops@compact.test` and `compact-ops-1`. (The earlier `ops@fllare.test` / `fllare-ops-1` still works: the mock maps any `@fllare.test` address and `fllare-ops-N` password to the Compact ones.) The second step needs a real TOTP code. The mock's secret is `JBSWY3DPEHPK3PXP` (add it to any authenticator app), or print the current code:

```
pnpm exec tsx -e "import('./mock/totp.ts').then(m => console.log(m.totp()))"
```

The mock also has `support@compact.test` / `compact-ops-2`, and `newhire@compact.test` / `compact-ops-3`, whose two-step sign-in is off (it shows the "turn on two-step sign-in first" screen).

| Script | |
|---|---|
| `pnpm dev` | App (Vite) and mock API together. `pnpm dev:app` runs only the app. |
| `pnpm mock` | Only the mock Operator API on **4180** (`MOCK_PORT`, `MOCK_LATENCY` ms). The real Operator API uses 4100, so the mock never takes that port. |
| `pnpm build` | Typecheck and production build into `dist/`. |
| `pnpm test` | Unit tests: formatters, API client, health rules, saved filters, config, TOTP, the CSP, and the **contract test** that checks every mock response against `docs/operator-api.yaml`. |
| `pnpm e2e` | Playwright against the production build under the production CSP and the mock API: sign-in with TOTP, lockout, idle timeout, every page and every action, the command palette, and axe on every page and dialog in both themes. Fails on any console error, which includes CSP violations. |
| `pnpm gen:api` | Regenerates `src/lib/api/schema.d.ts` from `docs/operator-api.yaml`. |
| `pnpm shots` | 1440 by 900 at 2x screenshots, light and dark. |

### Developing against the real gateway

The app only ever calls the same-origin path `/operator-api/...`; Vite (and Caddy in the container) strips the prefix and forwards to the Operator API listener. That keeps the `__Host-fllare_op` cookie host-only and means no CORS. Verified against a real dev gateway:

1. Start the gateway as usual. It logs `operator API listening bind=127.0.0.1:4100 origin=Some("http://127.0.0.1:5180")` (the port can differ, for example 4101; check the log).
2. Point the dev server at that bind: `OPERATOR_UPSTREAM=http://127.0.0.1:4100 pnpm dev:app`.
3. Open http://127.0.0.1:5180. **Use that exact origin**: the gateway refuses any other `Origin` (`FLLARE_OPERATOR_ORIGIN`, default `http://127.0.0.1:5180`).
4. The operator mailbox must be in `FLLARE_OPERATORS` and have two-step sign-in on (customer app, Settings, Security). Without it the app shows how to fix that.

Browsers accept the `Secure` `__Host-` cookie on `http://127.0.0.1` for development, so no TLS is needed locally. In the container the cookie needs HTTPS (see Deploy).

## The API contract

`docs/operator-api.yaml` is a copy of the OpenAPI 3.1 file from the product repo (branch `feat/operator-api`; `CONTRACT.md`, "Operator API"). When it changes there:

1. Copy it over `docs/operator-api.yaml`.
2. `pnpm gen:api` regenerates `src/lib/api/schema.d.ts`; `pnpm build` then flags every type that moved.
3. Update `src/lib/api/endpoints.ts` and the pages, and `mock/app.ts`.
4. `pnpm test` runs the contract test: it runs every mock route against the OpenAPI schemas with unlisted fields rejected, so the mock cannot drift from the file.

Where the app leans on behaviour the file describes only in prose: sign-in is one call with email, password and code, so the app sends the password with an empty code first (a correct password answers 401 `two_factor_required`, the cue to ask for the code); writes carry `x-fllare-op: 1`; soft-delete sends the workspace name in `x-fllare-confirm`; the idle clock restarts on every request, so background refreshes pause when nobody has touched the page for 10 minutes. Health colours are derived from the API's facts in `src/lib/health.ts` (backup older than 26 h, queue over 100 and so on, matching the gateway's own alert rules) and unit tested.

## Architecture

```
 operator's browser ──VPN / internal network──▶ admin.internal.runcompact.com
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
- All server access goes through one typed client layer (`src/lib/api/`): `client.ts` (fetch, cookie, `x-fllare-op` header, 401 and idle handling, CSV download), `endpoints.ts` (one function per API route), `schema.d.ts` (generated from the OpenAPI file), `types.ts` (the types the app uses), `hooks.ts` (queries and the shared action hook).
- The container proxies `/operator-api/*` to the operator listener, so the browser only ever talks to one origin. The session cookie is host-only and never crosses a site boundary.
- The container serves `/config.json` from its environment, so one image runs in production, staging and development. The only thing it changes in the UI is the environment band.

## Security model

1. **Network.** The admin app and the Operator API are never exposed on the public customer domain. The operator listener is bound to an internal interface; the admin container is published on the VPN or internal network only (or behind an IP allow-list at your edge). The app contains no secrets and is safe to serve, but it should not be reachable from the internet.
2. **Operator identity.** Password plus mandatory TOTP, enforced by the gateway, not by this app. The session lives in an `HttpOnly`, `Secure`, `SameSite=Strict`, `__Host-fllare_op` cookie, 30 minutes idle and 12 hours at most. Writes carry the `x-fllare-op: 1` header and the gateway checks `Origin` against `FLLARE_OPERATOR_ORIGIN`, which must be the admin app's own origin (for example `https://admin.internal.runcompact.com`). The app stores no credentials and no token anywhere.
3. **Browser hardening.** A strict CSP (`default-src 'none'`, `script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`; the one runtime `<style>` that Radix injects carries a per-request nonce), plus `nosniff`, `no-referrer`, `X-Frame-Options: DENY`, a locked-down Permissions-Policy, COOP/CORP and HSTS. `noindex` everywhere. Responses to the app shell are never cached.
4. **Container.** Non-root user, read-only root filesystem, no capabilities, `no-new-privileges`, tmpfs for the little that Caddy writes.
5. **Accountability.** Every action goes through the Operator API, which writes the platform audit log. The app has no way to act without it.
6. **Fail-safe labels.** An unknown environment value shows the PRODUCTION band.

## Deploy

Example at `admin.internal.runcompact.com`, behind the VPN.

1. Build and publish the image (from CI):
   ```
   docker build -t registry.example/compact-admin:0.1.0 .
   ```
2. On a host that is on the VPN and can reach the gateway's operator listener, adapt [docker-compose.yml](docker-compose.yml): set `OPERATOR_UPSTREAM` to the listener's internal address, set `FLLARE_ENVIRONMENT`, and bind the published port to the VPN interface address (not `0.0.0.0`).
3. Set `FLLARE_OPERATOR_ORIGIN` on the gateway to the admin app's public origin (for example `https://admin.internal.runcompact.com`) and `FLLARE_OPERATOR_BIND` to an internal address the container can reach. Put TLS in front. Either terminate it on the same host (your internal reverse proxy or Caddy with an internal CA) or use a certificate for `admin.internal.runcompact.com` from your internal PKI. The `__Host-` session cookie requires HTTPS.
4. Point internal DNS for `admin.internal.runcompact.com` at that host. Do not create a public DNS record.
5. Check `https://admin.internal.runcompact.com/healthz` returns 200, then sign in. The band should read the right environment.

The cookie name (`__Host-fllare_op`), the `x-fllare-op` and `x-fllare-confirm` headers and the `FLLARE_*` variables are the gateway's wire contract and keep their names through the rebrand; renaming them is a gateway change, not an admin change.

Runtime settings: `FLLARE_ENVIRONMENT` (`production`, `staging`, `development`) and `OPERATOR_UPSTREAM`. Build-time defaults for local work are in `.env.example`.

## Layout

```
src/lib/api/      typed client, endpoints, generated schema, hooks
src/pages/        one folder per sidebar section: home, customers, support, mail, safety, platform, staff, settings (+ Login)
src/components/   shell, command palette, confirm dialog, charts, shadcn/ui primitives
mock/             local Operator API on :4180 (real TOTP, __Host- cookie, write header, Origin check, idle expiry, audit trail) and its contract test
docs/operator-api.yaml   the OpenAPI file from the product repo
e2e/              Playwright specs, including axe
docker/Caddyfile  headers, CSP, runtime config, proxy
csp.ts            the one CSP definition (Caddy and e2e use the same policy)
```
