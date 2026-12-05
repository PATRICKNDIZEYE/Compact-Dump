# Production checklist

Nothing here deploys anything. It is what to have in place before real people use Compact. The gateway enforces the starred items itself: with `FLLARE_ENV=production` (the image and compose file set it) it refuses to start, and names the missing setting in its log.

## Gateway settings (`deploy/.env`, never committed)
- [ ] `FLLARE_SECRET_KEY` * at least 16 characters, from `openssl rand -hex 32`. Seals two-step sign-in secrets. Keep a copy in your secret store, **separate from the backups**: without it every enrolled person is locked out.
- [ ] `FLLARE_GATEWAY_EGRESS` * the address Stalwart sees the gateway connect from. The compose file pins the network to `172.30.0.0/24`, so that is the value. Without it, two-step sign-in does not protect IMAP and SMTP clients.
- [ ] `STALWART_ADMIN_PASSWORD` * strong and unique. `STALWART_ADMIN_USER` is the permanent admin from the first-run wizard.
- [ ] `FLLARE_ORG_ADMINS` the admins of the server's own workspace (created at start-up). Required (*) only when signup is closed.
- [ ] `FLLARE_SIGNUP_MODE` `invite` unless set (`open` lets any company with its own domain sign up; `closed` stops signup). Invite codes: the Operator API (`POST /op/v1/invites`, from the admin application) or `fllare-gateway invite-code`. Operators can override the mode in the Operator API.
- [ ] `FLLARE_SYSTEM_FROM` * (unless signup is closed) the `noreply@` address signup codes and invitations come from (Compact's is `noreply@runcompact.com`; mail shows it as "Compact (no reply)"), on a domain this Stalwart sends for with SPF/DKIM in place. The gateway creates the mailbox if missing.
- [ ] `FLLARE_PUBLIC_URL` * (unless signup is closed) the public `https://` origin of Compact, used in invitation and signup resume links (`https://mail.runcompact.com`; with `FLLARE_APP_PATH=/app`, the landing site lives at `/` and the workspace lives at `/app`, `/signup`, `/join`).
- [ ] Signup without a business email: owners may sign up with any address they read (Gmail, Outlook…). Companies with a domain but no email get a **pending** workspace: usable inside, but adding people, app passwords and mail outside the workspace stay locked until the `_fllare-verify` TXT record is found, and the claim lapses after 14 days (the hourly maintenance job closes the workspace; publishing the record reopens it). The lock on direct IMAP/SMTP relies on `FLLARE_GATEWAY_EGRESS` (the mailbox password works only through the gateway while pending). The system mailbox must be able to deliver to consumer providers (SPF/DKIM/DMARC aligned for `FLLARE_SYSTEM_FROM`), since codes now go to Gmail and Outlook addresses.
- [ ] `FLLARE_OPERATORS` the mailboxes of the first **Owners** of the **Operator API** (platform administration, used by the separate Compact admin application). They are seeded into the staff table only while no active Owner exists (a fresh install); after that, staff and roles (Owner, Operations, Support, Read-only) are managed in the Operator API and this variable is ignored. **Have at least two Owners**: deleting an organization and transferring its ownership need a second Owner's approval. **Each staff member must turn on two-step sign-in first** (Compact › Settings › Security): the Operator API refuses a password alone (403 `two_factor_enrolment_required`) and accepts only TOTP codes. Removing someone from the staff, or turning their two-step sign-in off, ends their sessions at once.
- [ ] `FLLARE_ENGINE_EVENTS_SECRET` (32 characters or more, `openssl rand -hex 32`) signs the delivery events the engine posts to `/internal/engine/events`; then connect the engine once from the admin application (`PUT /op/v1/engine/delivery-events` with `http://gateway:4000/internal/engine/events`). Without it, bounce rates are shown as unavailable and hard bounces are not suppressed. **The public reverse proxy must not forward `/internal/`** (the route checks the signature, but it has no business on the internet).
- [ ] `FLLARE_SENDING_IPS` the public addresses the engine sends mail from, and `FLLARE_SENDING_DOMAINS` (default the domain of `FLLARE_SYSTEM_FROM`): checked against DNS blocklists every 6 hours. `FLLARE_SPAMHAUS_DQS_KEY` (free Spamhaus Data Query Service account): Spamhaus refuses queries through public resolvers and above free-use volumes, which shows as `error`, not as clean. Register the resolver's address at barracudacentral.org for Barracuda answers.
- [ ] `FLLARE_ABUSE_MAILBOX` a Compact mailbox (e.g. `abuse@runcompact.com`) whose mail becomes abuse cases every 5 minutes. Feedback loops: enrol the sending IPs and domains with Yahoo (CFL) and Microsoft (JMRP/SNDS) with `postmaster@` as the report address; the engine files their reports and the gateway reads them as complaints.
- [ ] `FLLARE_OPERATOR_BIND` the Operator API's own listener (default `127.0.0.1:4100`; the compose file binds `0.0.0.0:4100` inside the container and publishes it on **loopback only**). Never expose it publicly: reach it over a VPN or SSH tunnel, or through the admin application's own access-controlled proxy. It must differ from `FLLARE_GATEWAY_BIND`; production refuses to start if it cannot listen.
- [ ] `FLLARE_OPERATOR_ORIGIN` * (when `FLLARE_OPERATORS` is set) the admin application's `https://` origin: the only origin CORS allows, and any other browser `Origin` is refused.
- [ ] `FLLARE_ENGINE_RUNNING_DIGEST` set by the deploy step to the running engine's image digest (`docker inspect --format '{{index .RepoDigests 0}}' <stalwart container>` → the part after `@`), so System health can compare it with the pin (`FLLARE_ENGINE_PIN_FILE`, mounted from `deploy/ENGINE_VERSION`). Unset, the comparison shows as unknown, never as a match.
- [ ] `FLLARE_STATUS_DIR` where `scripts/test_restore.sh` and `scripts/engine_contract.sh` record their last result (`restore_test.json`, `contract_suite.json`) for System health; the compose file uses `/backups/status` (write it on the host as `backups/status`, by running the scripts with `FLLARE_STATUS_DIR=backups/status`).
- [ ] `FLLARE_UNVERIFIED_DAILY_SENDS` (default 50) messages a day a workspace may send before its domain is proven (the `unverified` tier's default; all tiers and per-organization overrides are managed in the Operator API's sending limits). Limits and suppressions apply to mail sent through the gateway; mail apps sending by SMTP straight to the engine are not counted.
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

## Support assistant ("Need a hand?")
- [ ] **Claude API key** in a file the gateway reads once at start: `FLLARE_ANTHROPIC_KEY_FILE` (default `dev/secrets/anthropic.key`; in production e.g. `/run/secrets/anthropic.key` from the secret manager, or a file on the host). Owner-only: `chmod 600`; a group- or world-readable file is refused (the log names the path, never the key). Lines starting with `#` are comments; `REPLACE_WITH_YOUR_ANTHROPIC_API_KEY` means "not set". `FLLARE_ANTHROPIC_API_KEY` is accepted when a secret manager injects environment variables. Never in `deploy/.env` in git, never in backups unless encrypted. The gateway refuses a production start without a key unless `FLLARE_ASSISTANT_ENABLED=false`.
- [ ] Ask Anthropic for zero data retention for this workload if wanted; list Anthropic as a subprocessor (purpose: support assistant; no mail content) and notify customers per the DPA before launch.
- [ ] The model: `FLLARE_ASSISTANT_MODEL` (default `claude-sonnet-5-5`). Requests go only to `https://api.anthropic.com` (fixed in code). Egress firewall: allow that host from the gateway.
- [ ] Limits sized for the budget: `FLLARE_ASSISTANT_DAILY_TOKENS` (all workspaces, per UTC day), `FLLARE_ASSISTANT_WORKSPACE_DAILY_TOKENS`, `FLLARE_ASSISTANT_CONVERSATION_TOKENS`, `FLLARE_ASSISTANT_PER_MINUTE`/`_PER_HOUR`/`_PER_WORKSPACE_DAY`, `FLLARE_ASSISTANT_MAX_MESSAGES`, `FLLARE_ASSISTANT_MAX_TOKENS`. Kill switch: `FLLARE_ASSISTANT_ENABLED=false` (the widget then offers a person only). Also set a spend limit in the Anthropic console.
- [ ] Support mail: `FLLARE_SUPPORT_FROM` (e.g. `support@runcompact.com`; created at start and hidden from workspaces), `FLLARE_SUPPORT_HOURS` (e.g. `mon-fri 09:00-17:00 +00:00`), `FLLARE_SUPPORT_REPLY_HOURS`. Replies by email are not read back yet (phase 2).
- [ ] `FLLARE_SUPPORT_RETENTION_DAYS` (default 730) agreed with counsel.
- [ ] Staff who answer the queue have the `support` (or `operations`/`owner`) role; transcripts are visible only through the Operator API and every view is audited.
- [ ] Threat model reviewed: `docs/security/assistant-threat-model.md`.

## Monitoring
- [ ] An external check on `https://<host>/health` (alert on a non-200 or `"stalwart":false`).
- [ ] Someone looks at Admin > System health weekly: errors people ran into, the outgoing queue, the last backup.
- [ ] Deliverability: Needs attention on the Overview lists any DNS check that used to pass. Add `rua=mailto:dmarc@<domain>` after turning on DMARC collection.
- [ ] Disk space on the volumes (Stalwart data grows with mail).

## Sign in with Microsoft and Google (founder tasks)
Buttons appear only after the settings below are in place and a workspace admin turns the provider on in Admin › Security › Single sign-on. Until then there are no dead buttons.

**Settings (`deploy/.env`):**
- [ ] `FLLARE_OIDC_REDIRECT_BASE=https://mail.runcompact.com` * (the public origin people open Compact at; required in production once either provider is configured). The redirect URI to register everywhere is `https://mail.runcompact.com/api/v1/auth/sso/callback`.
- [ ] `FLLARE_OIDC_MICROSOFT_CLIENT_ID`, `FLLARE_OIDC_MICROSOFT_CLIENT_SECRET`.
- [ ] `FLLARE_OIDC_GOOGLE_CLIENT_ID`, `FLLARE_OIDC_GOOGLE_CLIENT_SECRET`.
- Leave `FLLARE_OIDC_GOOGLE_ISSUER` and `FLLARE_OIDC_MICROSOFT_AUTHORITY` unset (they exist for tests).
- `FLLARE_SECRET_KEY` and `FLLARE_GATEWAY_EGRESS` (already required) also seal company-connector secrets and make "SSO only" stop mailbox passwords in mail apps.

**Microsoft (Entra multi-tenant app):**
1. Sign in to https://entra.microsoft.com with an account in Compact's own Entra tenant (create a free tenant if you have none).
2. Identity › Applications › App registrations › New registration. Name "Compact". Supported account types: **Accounts in any organizational directory (Any Microsoft Entra ID tenant – Multitenant)** — not personal accounts. Redirect URI: platform **Web**, `https://mail.runcompact.com/api/v1/auth/sso/callback`.
3. Copy the Application (client) ID → `FLLARE_OIDC_MICROSOFT_CLIENT_ID`.
4. Certificates & secrets › New client secret → copy the value once → `FLLARE_OIDC_MICROSOFT_CLIENT_SECRET`. Note its expiry date and rotate before it (the maximum is 24 months).
5. API permissions: Microsoft Graph delegated `openid`, `email`, `profile` (default `User.Read` can stay). No admin-only permissions are needed.
6. Token configuration › Add optional claim › ID token › `email` (Compact falls back to `preferred_username`).
7. Branding & properties: set the publisher domain to `runcompact.com` (verify it with the DNS TXT record Entra shows), add the logo, home page, terms and privacy URLs.
8. **Publisher verification** (removes "unverified" in consent prompts): join the Microsoft AI Cloud Partner Program (free) with Compact's company details, get the Partner One ID, then App registration › Branding & properties › Publisher verification › add the Partner ID. The partner account email domain must match the publisher domain.
9. Each customer's admin enters their **tenant ID** in Admin › Security › Single sign-on. Tenants that block user consent need their admin to grant consent once (they open the sign-in and choose "Consent on behalf of your organization").

**Google (OAuth client):**
1. https://console.cloud.google.com › create project "Compact".
2. Google Auth Platform (OAuth consent screen): user type **External**; app name "Compact", support email, logo; authorised domain `runcompact.com`; links to the public home page, privacy policy and terms on `mail.runcompact.com` (must exist first). Scopes: `openid`, `email`, `profile` only (non-sensitive: no security assessment).
3. Clients › Create client › **Web application**; authorised redirect URI `https://mail.runcompact.com/api/v1/auth/sso/callback`. Copy the client ID and secret into the env.
4. Verify `runcompact.com` in Google Search Console with the same Google account, then **Publish app** and submit **brand verification** (a few days) so the Compact name and logo show on the consent screen.
5. Compact accepts only Google Workspace accounts whose `hd` matches the workspace's Google Workspace domain; consumer Gmail never signs in.

**Company SSO and SCIM** need no founder setup: each workspace admin creates an app in Okta / Entra / Google Workspace / JumpCloud / Ping with the redirect URI above, pastes issuer, client ID and secret (Test connection does a real discovery fetch), and generates a SCIM token for provisioning (tenant URL `https://mail.runcompact.com/scim/v2`).

**Known limits:** no SAML (use WorkOS when a deal needs it); no OAuth for IMAP/SMTP (mail apps use app passwords); a domain stays verified once proven; pending SSO sign-ins live in memory (a restart asks people to start again).

## Domains and mail import
- [ ] Outbound IMAP (993, or 143 with STARTTLS) is allowed from the gateway so Admin > Import can reach Gmail, Outlook and others. The gateway refuses private and loopback addresses, and certificate-skipping options, when `FLLARE_ENV=production`.
- [ ] Outbound DNS (UDP/TCP 53) is allowed from the gateway: domain checks ask each domain's own nameservers directly.
- [ ] `FLLARE_SECRET_KEY` is set (imports keep the source password sealed with it so they can resume; Cloudflare tokens are never kept).
- [ ] `FLLARE_DEV_VERIFIED_DOMAINS`, `FLLARE_DEV_DNS_FILE` and `dev/dns.json` are development tools and are ignored in production; do not set them.
- [ ] `FLLARE_DOMAIN_CHECK_MINUTES` (default 5) sets how often domains that are not ready are re-checked.
