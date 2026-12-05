# Compact

Compact (`mail.runcompact.com`) is the independent workspace: email, calendar, contacts and files on a company's own domain. The Rust gateway, the Stalwart mail engine, the Astro landing site and a React web app run together behind Caddy.

## Run it locally
Requirements: Docker Desktop, Rust (stable), Node 20+ and pnpm.

```
./scripts/dev.sh
```
1. Starts the `fllare-stalwart` container.
2. Builds the web app.
3. Runs the gateway on http://127.0.0.1:4000.

Dev accounts are `amara@fllare.test` (owner of the "Meridian" workspace, and operator) and `kwame@fllare.test`, both with the password `fllare-dev-1`. New companies sign up at `/signup` with any email they read, with or without a business email on their domain (in dev the confirmation code is printed in the gateway log; see CONTRACT.md › Workspaces). Secrets live in `dev/.env`, which is never committed.

## How it fits together
```
browser ──▶ fllare-gateway (Rust, axum, :4000) ──▶ Stalwart (Rust, JMAP/SMTP/IMAP, :8081)
             · serves the web app                  · mail storage, delivery, spam filtering
             · cookie sessions (no password in      · config/data/logs bind-mounted in dev/stalwart
               the browser), CSRF, lockout
             · security headers, body limits
             · workspace admin API + audit log
admin app ──▶ Operator API (same gateway, own listener :4100, operators only, password + TOTP)
```
- `services/gateway`: the Rust gateway. `CONTRACT.md` is the API spec.
- **Operator API** (platform administration: signups including abandoned ones, every workspace with its timeline, notes and actions, system health, signup mode, invite codes, blocklist, a platform audit trail): a separate JSON API on `FLLARE_OPERATOR_BIND` (default `127.0.0.1:4100`), for the separate Compact admin application. Operators are `FLLARE_OPERATORS` with two-step sign-in. Contract: `CONTRACT.md` › Operator API and `docs/operator-api.yaml` (OpenAPI 3.1).
- `apps/web`: Vite, React and TypeScript, speaking JMAP to Stalwart through the gateway.
- `design/`: approved brand tokens and logo files. Use these and never retype the wordmark.
- `scripts/`: `dev.sh` starts everything, `e2e_send.py` tests JMAP send and receive, and `smtp_inject.py` delivers a realistic HTML newsletter with an attachment.

## Test it
With the dev stack running, one command runs everything: the gateway tests and lints, web unit tests and the build, every browser end-to-end test, and the accessibility audit.
```
./scripts/test_all.sh
```
Or run parts on their own:
```
cargo test && cargo clippy --all-targets -- -D warnings      # gateway
cd apps/web && pnpm test && pnpm build                       # web unit tests + typecheck
node qa/e2e.mjs            # mail flow: send, receive, attachments, flags, reply, search, sessions
node qa/e2e_settings.mjs   # signature, out-of-office auto-reply
node qa/e2e_admin.mjs      # workspace admin: add, sign in, reset, remove, DNS
node qa/e2e_calendar.mjs   # calendar: create, persist, overlap, edit, delete
node qa/a11y.mjs           # axe-core WCAG 2.2 AA audit, every screen, both themes
node qa/shots.mjs /tmp/fllare_qa   # screenshots in both themes, desktop and phone
```

## Product rules
- **Flat, serious UI:** no shadows, glows or gradients. Structure comes from borders and type.
- **Flare `#FF5A1F`:** the only brand colour. Volt is used only for "new" and AI.
- **Credentials:** the browser never stores a password. HTML mail renders in a sandbox with remote images blocked by default.
