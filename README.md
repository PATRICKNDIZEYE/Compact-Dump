# Fllare

Fllare is business email and a workspace in one product: mail, calendar, contacts and files, with an admin console for the organisation. It is built for teams that would otherwise pay for Outlook or Google Workspace, and it runs on infrastructure you control.

- **Mail:**
  - Split inbox, labels and saved views, and search across mail, people and files.
  - Snooze and "remind me if no reply", handled by the server.
  - Server-side rules (Sieve), mute and block.
  - Shared inboxes with assignment, Open/Done and internal notes.
  - Rich-text compose with templates and signatures, and an in-app viewer for PDF, Word and Excel files.
- **Calendar:** day, 3-day, week, month and agenda views; drag to create, move and resize; repeating events. Real iTIP invitations and RSVPs that work with Outlook and Gmail users.
- **Contacts:** a dense table, profiles with an email, meeting and file timeline, companies, CSV and vCard import and export, and duplicate merging.
- **Files:** list and grid views with thumbnails, previews, upload with progress, and send by email.
- **Admin console:**
  - Overview, people, groups, shared inboxes and domains.
  - Deliverability monitoring and DMARC reports.
  - Security policy and two-step enforcement.
  - Audit log, reports and System health.
- **Security:**
  - Cookie sessions, and the browser never stores a password.
  - Two-step sign-in (TOTP with recovery codes), app passwords for mail apps, and session management.
  - Account suspension that also blocks IMAP and SMTP.
- **Everywhere:** light and dark themes, phone layouts, keyboard shortcuts (`?` lists them), and WCAG 2.2 AA audited.

## Architecture

```
browser ──▶ fllare-gateway (Rust, axum, :4000) ──▶ Stalwart mail server (Rust, :8081)
            · serves the web app (br/gzip,            · JMAP, IMAP, SMTP, CalDAV/CardDAV
              immutable asset caching)                · mail storage, delivery, spam filtering
            · cookie sessions, CSRF, rate limits      · Sieve rules, iTIP scheduling
            · two-step sign-in, sessions, audit log
            · admin console API, SCIM, SSO (OIDC)
            · background jobs: snooze, reminders,
              DNS and deliverability checks
            · SQLite store for preferences, schedules,
              audit log, client errors
```

| Path | What it is |
|---|---|
| `services/gateway` | The Rust gateway. The HTTP API is specified in [`CONTRACT.md`](CONTRACT.md). |
| `apps/web` | The web app: Vite, React 19, TypeScript, Tailwind v4 and shadcn/ui. It talks JMAP to Stalwart through the gateway. App conventions are in [`apps/web/WORKSPACE.md`](apps/web/WORKSPACE.md). |
| `apps/web/qa` | Browser end-to-end, accessibility, performance and screenshot scripts (Playwright and axe-core). |
| `deploy` | Production Dockerfile and compose file, with [`PRODUCTION.md`](deploy/PRODUCTION.md) (go-live checklist) and [`BACKUPS.md`](deploy/BACKUPS.md) (backup and restore). |
| `scripts` | Dev stack, full test runner, backup and restore, and demo-data seeders. |
| `design` | Approved brand tokens and logo files. |

## Run it locally

You need Docker Desktop, Rust (stable), Node 20+ and pnpm.

```sh
./scripts/dev.sh
```

This starts the `fllare-stalwart` container, builds the web app, and runs the gateway on <http://127.0.0.1:4000>. Local secrets live in `dev/.env`, which is git-ignored. Generate the values described in [`deploy/PRODUCTION.md`](deploy/PRODUCTION.md).

**Development accounts:**
- `amara@fllare.test` is the workspace admin and `kwame@fllare.test` is a regular user. Both use the password `fllare-dev-1`. They are reserved for automated tests.
- To get a realistic demo workspace, run `python3 scripts/seed_demo.py`, then `python3 scripts/seed_volume.py`. This creates `elena@fllare.test` with about 300 emails, a 3-month calendar, contacts and files. Generated passwords go to the git-ignored `dev/demo_accounts.json`.

## Test it

With the dev stack running, one command runs everything:
- the gateway tests and clippy
- web unit tests, typecheck and build
- every browser end-to-end suite (desktop and phone)
- the accessibility audits
- the backup and restore round trip

```sh
./scripts/test_all.sh
```

To run parts on their own:

```sh
cargo test -p fllare-gateway && cargo clippy --all-targets -- -D warnings
cd apps/web && pnpm test && pnpm build
node apps/web/qa/e2e.mjs        # one suite; see scripts/test_all.sh for the full list
```

Rules for tests:
- End-to-end tests use only the `kwame@` and `amara@` accounts.
- They never send mail to real outside addresses.
- They clean up everything they create, even when a test fails.

## Deploying

Read [`deploy/PRODUCTION.md`](deploy/PRODUCTION.md) before going live. It covers:
- TLS and DNS
- `FLLARE_ENV=production`, `FLLARE_SECRET_KEY` and `FLLARE_GATEWAY_EGRESS` (the gateway refuses to start without the required settings)
- backups
- monitoring
- registering the Microsoft and Google sign-in apps

## Design principles

- **Flat and serious:** a warm paper palette, with structure from hairlines and type. No shadows, glows or gradients.
- **One accent:** deep ink blue, used only for selection, focus, links, unread markers and primary actions.
- **Global product:** no region-specific wording in the interface.
- **Nothing half-working:** if the server can't support a feature, it isn't shown. There are no placeholder buttons.

## Contributing

- Branch from `main` as `feat/…`, `fix/…` or `docs/…`, and open a pull request.
- Each commit is one logical change with a clear message.
- A PR description says what changed, why, how it was tested, and its risks.
- `./scripts/test_all.sh` must be green before merging.
- Never commit secrets. `dev/.env`, `dev/demo_accounts.json` and `dev/*.db` are git-ignored.
