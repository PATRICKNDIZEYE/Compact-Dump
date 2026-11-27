# Fllare build status

Updated 28 Nov 2026, night 1.

## Done
- **Repo:** `fllare/` with `CONTRACT.md`, which defines ports, accounts and routes, and `design/`, which holds the approved tokens and logo.
- **Web app v0:** `apps/web`, built with Vite, React and TypeScript.
  - Features: login, mailboxes, inbox, reader, compose and send in one JMAP batch, and dark and light themes.
  - Checks: `pnpm build` passes and 7 of 7 tests pass. It has not yet run against a live server.
- **Stalwart v1.2.1:** runs in Docker as `fllare-stalwart` on http://127.0.0.1:8081, with data in `dev/stalwart`. It is in first-run (bootstrap) mode.
  - The temporary admin password is saved in `dev/.env`. That file is not committed.
- **Gateway:** `services/gateway` (Rust, axum) is being built by an agent. Check `git log`.

## Blocked: Stalwart first-run setup
The web setup wizard at http://127.0.0.1:8081/admin resets its fields when driven by browser automation.

**Fix (2 minutes, by hand):** sign in as `admin` with the password from `dev/.env`, then fill in:
1. **Hostname:** `mail.fllare.com`. **Domain:** `fllare.test`. Turn TLS off and keep DKIM on.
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
