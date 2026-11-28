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

## Resolved: Stalwart first-run setup (done by founder, 28 Nov)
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
