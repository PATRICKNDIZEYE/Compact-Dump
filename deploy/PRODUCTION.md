# Production checklist

Nothing here deploys anything. It is what to have in place before real people use Fllare. The gateway enforces the starred items itself: with `FLLARE_ENV=production` (the image and compose file set it) it refuses to start, and names the missing setting in its log.

## Gateway settings (`deploy/.env`, never committed)
- [ ] `FLLARE_SECRET_KEY` * at least 16 characters, from `openssl rand -hex 32`. Seals two-step sign-in secrets. Keep a copy in your secret store, **separate from the backups**: without it every enrolled person is locked out.
- [ ] `FLLARE_GATEWAY_EGRESS` * the address Stalwart sees the gateway connect from. The compose file pins the network to `172.30.0.0/24`, so that is the value. Without it, two-step sign-in does not protect IMAP and SMTP clients.
- [ ] `STALWART_ADMIN_PASSWORD` * strong and unique. `STALWART_ADMIN_USER` is the permanent admin from the first-run wizard.
- [ ] `FLLARE_ORG_ADMINS` * the real workspace admins. Empty means nobody can open Admin.
- [ ] `FLLARE_DB`, `FLLARE_AUDIT_LOG` * set by the compose file to `/app/data/...` on the `gateway-data` volume.
- [ ] `FLLARE_COOKIE_SECURE=1` * set by the compose file. It also turns on `Strict-Transport-Security` (one year). Only set it when TLS is really terminated in front, because browsers then refuse plain HTTP to that host.
- [ ] `FLLARE_BACKUP_MARKER` is set by the compose file; see Backups.
- [ ] `FLLARE_ADMIN_TOKEN` empty unless you need scripted account creation.

## Containers
Already in `docker-compose.yml`:
- Gateway runs as uid 10001, Stalwart as uid 2000 (its image). Neither is root.
- Read-only root filesystem, `/tmp` as tmpfs, writes only to named volumes. All capabilities dropped (Stalwart gets `NET_BIND_SERVICE` only), `no-new-privileges`, a process limit, rotated logs, `init: true`.
- Healthchecks on both. The gateway waits for Stalwart to be healthy. `docker compose ps` should show `healthy`.
- The gateway's port and Stalwart's HTTP port are published on loopback only.
- Pin the image tags (`stalwartlabs/stalwart:v1.2.1`) and update on purpose.

Not verified here: the compose file is validated with `docker compose config`; I have not built the production image or run the stack on a server, and read-only mode has not been exercised against Stalwart (if it needs another writable path, add a volume or tmpfs for it).

## TLS and DNS
- [ ] DNS A/AAAA for the web host (for example `mail.example.com`) points at the server. A reverse proxy (Caddy example in `README.md`) terminates TLS for the web app and forwards to `127.0.0.1:4000` with streaming unbuffered.
- [ ] Mail TLS (465, 993) is Stalwart's: ACME in Stalwart or mounted certificates.
- [ ] Records for the domain: MX, SPF, DKIM, DMARC (Admin > Domains shows them with live checks), then MTA-STS and TLS-RPT (recommended).
- [ ] Reverse DNS (PTR) of the server IP matches the mail host name, and the host name resolves back to the IP. Admin > Domains checks this.
- [ ] Outbound port 25 is open at your provider (many block it by default).
- [ ] Firewall: only 25, 465, 993, 80 and 443 are open.

## Egress and sign-in limits
- [ ] The gateway rate-limits sign-ins by the connecting socket IP and ignores `X-Forwarded-For`. Behind a proxy every client looks like the proxy, so one person's failed sign-ins can lock out others until the gateway gains trusted-proxy support. Known limit.
- [ ] Sessions are in memory: a restart signs everyone out. Deploy at quiet times.

## Backups
- [ ] `scripts/backup.sh` scheduled nightly on the host, encrypted, copied off the box (`BACKUPS.md`).
- [ ] A restore tested on this server, not only on a laptop: `scripts/restore.sh --dry-run`, then a real one into a spare host.
- [ ] System health shows a recent "Last backup".

## Secrets
- [ ] `deploy/.env` readable only by the operator (`chmod 600`), not in git, not in backups unless `--include-secrets` with encryption.
- [ ] `FLLARE_SECRET_KEY`, the Stalwart admin password and the backup passphrase are in a password manager that is not on this server.

## Monitoring
- [ ] An external check on `https://<host>/health` (alert on a non-200 or `"stalwart":false`).
- [ ] Someone looks at Admin > System health weekly: errors people ran into, the outgoing queue, the last backup.
- [ ] Deliverability: Needs attention on the Overview lists any DNS check that used to pass. Add `rua=mailto:dmarc@<domain>` after turning on DMARC collection.
- [ ] Disk space on the volumes (Stalwart data grows with mail).

## Domains and mail import
- [ ] Outbound IMAP (993, or 143 with STARTTLS) is allowed from the gateway so Admin > Import can reach Gmail, Outlook and others. The gateway refuses private and loopback addresses, and certificate-skipping options, when `FLLARE_ENV=production`.
- [ ] Outbound DNS (UDP/TCP 53) is allowed from the gateway: domain checks ask each domain's own nameservers directly.
- [ ] `FLLARE_SECRET_KEY` is set (imports keep the source password sealed with it so they can resume; Cloudflare tokens are never kept).
- [ ] `FLLARE_DEV_VERIFIED_DOMAINS`, `FLLARE_DEV_DNS_FILE` and `dev/dns.json` are development tools and are ignored in production; do not set them.
- [ ] `FLLARE_DOMAIN_CHECK_MINUTES` (default 5) sets how often domains that are not ready are re-checked.
