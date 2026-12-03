# Deploying Compact

Two containers: `stalwart` (mail engine) and `gateway` (Rust gateway serving the web app). A reverse proxy on the host terminates TLS and forwards to the gateway.

```
internet ─443─▶ Caddy (host) ─▶ 127.0.0.1:4000 gateway ─▶ http://stalwart:8080 (internal)
internet ─25/465/993──────────────────────────────────▶ stalwart
```

## Build and run
From the repo root:

```
cp deploy/.env.example deploy/.env      # then fill in real values
docker compose -f deploy/docker-compose.yml up -d --build
docker compose -f deploy/docker-compose.yml ps
curl http://127.0.0.1:4000/health        # {"status":"ok","stalwart":true}
```

To build only the gateway image: `docker build -f deploy/Dockerfile -t fllare-gateway .`

The image runs as the non-root user `fllare` (uid 10001), serves the web app from `/app/web`, listens on `0.0.0.0:4000` (`FLLARE_GATEWAY_BIND`; local dev keeps the default `127.0.0.1:4000`) and writes the audit log to `/app/data/audit.log` (the `gateway-data` volume). It has a `HEALTHCHECK` on `/health`.

## First-run Stalwart setup
The engine image is pinned by digest (see `ENGINE.md`; upgrades go through `scripts/engine_contract.sh`).

On first start Stalwart is in bootstrap mode. It prints a temporary admin password to its log and serves a setup wizard on its HTTP port. That port is published only on the server's loopback.

1. Find the temporary password: `docker compose -f deploy/docker-compose.yml logs stalwart | grep -i password`.
2. Open a tunnel from your laptop: `ssh -L 8080:127.0.0.1:8080 you@server`, then browse to http://127.0.0.1:8080/admin.
3. In the wizard, set the hostname (e.g. `mail.example.com`) and your domain. Keep the storage path `/var/lib/stalwart` and the log path `/var/log/stalwart`, as both are volumes. Choose the internal directory. Keep DKIM on.
4. Create a permanent admin and put its credentials in `deploy/.env` as `STALWART_ADMIN_USER` / `STALWART_ADMIN_PASSWORD`. Then run `docker compose -f deploy/docker-compose.yml up -d gateway` to restart the gateway with them.
5. Create users with the admin UI or with `POST /api/v1/accounts` (see `CONTRACT.md`). Then publish the MX, SPF, DKIM and DMARC records shown in Compact's Domain setup.

Mail TLS (465/993) is Stalwart's job, not Caddy's. Enable ACME in Stalwart for `mail.example.com`, or mount certificates into it.

## TLS with a reverse proxy (Caddy)
Run Caddy on the host. With DNS for `mail.example.com` pointing at the server and ports 80/443 open, Caddy gets and renews certificates automatically.

`/etc/caddy/Caddyfile`:
```
mail.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:4000 {
        # Event streams (JMAP push) must not be buffered.
        flush_interval -1
    }
}
```
Then run `sudo systemctl reload caddy`. Do not proxy Stalwart's 8080. Only the gateway faces the web.

## Backups
See `BACKUPS.md` for the scripted, encrypted, verified backup and restore. For production settings and what the gateway refuses to start without, see `PRODUCTION.md`. The older manual method:

All state lives in named volumes. `stalwart-data` holds mail, accounts and DKIM keys. `stalwart-etc` holds config, `stalwart-log` holds logs and `gateway-data` holds the audit log. Stop Stalwart for a consistent RocksDB snapshot:

```
docker compose -f deploy/docker-compose.yml stop stalwart
for v in stalwart-etc stalwart-data gateway-data; do
  docker run --rm -v fllare_$v:/v:ro -v "$PWD":/backup debian:bookworm-slim \
    tar czf /backup/$v-$(date +%F).tgz -C /v .
done
docker compose -f deploy/docker-compose.yml start stalwart
```
To restore, extract each archive into an empty volume of the same name before starting the stack. Copy backups off the server, and test a restore.

## Production checklist
- [ ] **`FLLARE_COOKIE_SECURE=1`.** It is set in the compose file. Without it the session cookie can travel over plain HTTP.
- [ ] **Trusted-proxy caveat.** The gateway rate-limits and locks out sign-ins by the connecting socket IP and deliberately ignores `X-Forwarded-For`. Behind Caddy every client appears as the proxy's IP (the Docker bridge gateway), so one attacker's failed sign-ins can lock out everyone. Keep that in mind until the gateway gains trusted-proxy support.
- [ ] **In-memory sessions.** A gateway restart or redeploy signs everyone out. Deploy at quiet times.
- [ ] **Set `FLLARE_ORG_ADMINS`** to the real workspace admins. If it is empty, nobody can use People or Domain setup.
- [ ] **Keep Stalwart's HTTP private.** 8080 stays on loopback and the internal network only. Never proxy it publicly.
- [ ] Strong, unique `STALWART_ADMIN_PASSWORD` and `FLLARE_ADMIN_TOKEN` (`openssl rand -hex 32`). `deploy/.env` stays out of git.
- [ ] Ports 25, 465, 993, 80 and 443 are open. Many cloud providers block outbound port 25 by default.
- [ ] Reverse DNS (PTR) for the server IP matches `mail.example.com`.
- [ ] Backups scheduled and a restore tested.
