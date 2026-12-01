# Production checklist

Nothing here deploys anything. It is what to have in place before real people use Fllare. The gateway enforces the starred items itself: with `FLLARE_ENV=production` (the image and compose file set it) it refuses to start, and names the missing setting in its log.

## Gateway settings (`deploy/.env`, never committed)
- [ ] `FLLARE_SECRET_KEY` * at least 16 characters, from `openssl rand -hex 32`. Seals two-step sign-in secrets. Keep a copy in your secret store, **separate from the backups**: without it every enrolled person is locked out.
- [ ] `FLLARE_GATEWAY_EGRESS` * the address Stalwart sees the gateway connect from. The compose file pins the network to `172.30.0.0/24`, so that is the value. Without it, two-step sign-in does not protect IMAP and SMTP clients.
- [ ] `STALWART_ADMIN_PASSWORD` * strong and unique. `STALWART_ADMIN_USER` is the permanent admin from the first-run wizard.
- [ ] `FLLARE_ORG_ADMINS` the admins of the server's own workspace (created at start-up). Required (*) only when signup is closed.
- [ ] `FLLARE_SIGNUP_MODE` `invite` unless set (`open` lets any company with its own domain sign up; `closed` stops signup). Invite codes: `/operator` or `fllare-gateway invite-code`.
- [ ] `FLLARE_SYSTEM_FROM` * (unless signup is closed) the `noreply@` address signup codes and invitations come from, on a domain this Stalwart sends for with SPF/DKIM in place. The gateway creates the mailbox if missing.
- [ ] `FLLARE_PUBLIC_URL` * (unless signup is closed) the public `https://` address, used in invitation and signup resume links.
- [ ] Signup without a business email: owners may sign up with any address they read (Gmail, Outlook…). Companies with a domain but no email get a **pending** workspace: usable inside, but adding people, app passwords and mail outside the workspace stay locked until the `_fllare-verify` TXT record is found, and the claim lapses after 14 days (the hourly maintenance job closes the workspace; publishing the record reopens it). The lock on direct IMAP/SMTP relies on `FLLARE_GATEWAY_EGRESS` (the mailbox password works only through the gateway while pending). The system mailbox must be able to deliver to consumer providers (SPF/DKIM/DMARC aligned for `FLLARE_SYSTEM_FROM`), since codes now go to Gmail and Outlook addresses.
- [ ] `FLLARE_OPERATORS` the people who may open `/operator` (all workspaces, suspend, invite codes).
- [ ] `FLLARE_UNVERIFIED_DAILY_SENDS` (default 50) messages a day a workspace may send before its domain is proven.
- [ ] Replace the draft `/legal/terms` and `/legal/privacy` texts (`apps/web/src/signup/LegalPage.tsx`) and bump `signup::TERMS_VERSION` before real signups.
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
- The mail engine is pinned by digest (`deploy/ENGINE_VERSION`, `deploy/ENGINE.md`). Upgrade only with the procedure there: contract suite first.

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

## Sign in with Microsoft and Google (founder tasks)
Buttons appear only after the settings below are in place and a workspace admin turns the provider on in Admin › Security › Single sign-on. Until then there are no dead buttons.

**Settings (`deploy/.env`):**
- [ ] `FLLARE_OIDC_REDIRECT_BASE=https://fllare.com` * (the public origin people open Fllare at; required in production once either provider is configured). The redirect URI to register everywhere is `https://fllare.com/api/v1/auth/sso/callback`.
- [ ] `FLLARE_OIDC_MICROSOFT_CLIENT_ID`, `FLLARE_OIDC_MICROSOFT_CLIENT_SECRET`.
- [ ] `FLLARE_OIDC_GOOGLE_CLIENT_ID`, `FLLARE_OIDC_GOOGLE_CLIENT_SECRET`.
- Leave `FLLARE_OIDC_GOOGLE_ISSUER` and `FLLARE_OIDC_MICROSOFT_AUTHORITY` unset (they exist for tests).
- `FLLARE_SECRET_KEY` and `FLLARE_GATEWAY_EGRESS` (already required) also seal company-connector secrets and make "SSO only" stop mailbox passwords in mail apps.

**Microsoft (Entra multi-tenant app):**
1. Sign in to https://entra.microsoft.com with an account in Fllare's own Entra tenant (create a free tenant if you have none).
2. Identity › Applications › App registrations › New registration. Name "Fllare". Supported account types: **Accounts in any organizational directory (Any Microsoft Entra ID tenant – Multitenant)** — not personal accounts. Redirect URI: platform **Web**, `https://fllare.com/api/v1/auth/sso/callback`.
3. Copy the Application (client) ID → `FLLARE_OIDC_MICROSOFT_CLIENT_ID`.
4. Certificates & secrets › New client secret → copy the value once → `FLLARE_OIDC_MICROSOFT_CLIENT_SECRET`. Note its expiry date and rotate before it (the maximum is 24 months).
5. API permissions: Microsoft Graph delegated `openid`, `email`, `profile` (default `User.Read` can stay). No admin-only permissions are needed.
6. Token configuration › Add optional claim › ID token › `email` (Fllare falls back to `preferred_username`).
7. Branding & properties: set the publisher domain to `fllare.com` (verify it with the DNS TXT record Entra shows), add the logo, home page, terms and privacy URLs.
8. **Publisher verification** (removes "unverified" in consent prompts): join the Microsoft AI Cloud Partner Program (free) with Fllare's company details, get the Partner One ID, then App registration › Branding & properties › Publisher verification › add the Partner ID. The partner account email domain must match the publisher domain.
9. Each customer's admin enters their **tenant ID** in Admin › Security › Single sign-on. Tenants that block user consent need their admin to grant consent once (they open the sign-in and choose "Consent on behalf of your organization").

**Google (OAuth client):**
1. https://console.cloud.google.com › create project "Fllare".
2. Google Auth Platform (OAuth consent screen): user type **External**; app name "Fllare", support email, logo; authorised domain `fllare.com`; links to the public home page, privacy policy and terms on fllare.com (must exist first). Scopes: `openid`, `email`, `profile` only (non-sensitive: no security assessment).
3. Clients › Create client › **Web application**; authorised redirect URI `https://fllare.com/api/v1/auth/sso/callback`. Copy the client ID and secret into the env.
4. Verify `fllare.com` in Google Search Console with the same Google account, then **Publish app** and submit **brand verification** (a few days) so the Fllare name and logo show on the consent screen.
5. Fllare accepts only Google Workspace accounts whose `hd` matches the workspace's Google Workspace domain; consumer Gmail never signs in.

**Company SSO and SCIM** need no founder setup: each workspace admin creates an app in Okta / Entra / Google Workspace / JumpCloud / Ping with the redirect URI above, pastes issuer, client ID and secret (Test connection does a real discovery fetch), and generates a SCIM token for provisioning (tenant URL `https://fllare.com/scim/v2`).

**Known limits:** no SAML (use WorkOS when a deal needs it); no OAuth for IMAP/SMTP (mail apps use app passwords); a domain stays verified once proven; pending SSO sign-ins live in memory (a restart asks people to start again).

## Domains and mail import
- [ ] Outbound IMAP (993, or 143 with STARTTLS) is allowed from the gateway so Admin > Import can reach Gmail, Outlook and others. The gateway refuses private and loopback addresses, and certificate-skipping options, when `FLLARE_ENV=production`.
- [ ] Outbound DNS (UDP/TCP 53) is allowed from the gateway: domain checks ask each domain's own nameservers directly.
- [ ] `FLLARE_SECRET_KEY` is set (imports keep the source password sealed with it so they can resume; Cloudflare tokens are never kept).
- [ ] `FLLARE_DEV_VERIFIED_DOMAINS`, `FLLARE_DEV_DNS_FILE` and `dev/dns.json` are development tools and are ignored in production; do not set them.
- [ ] `FLLARE_DOMAIN_CHECK_MINUTES` (default 5) sets how often domains that are not ready are re-checked.
