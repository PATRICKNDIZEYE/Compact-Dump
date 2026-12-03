# Fllare / Stalwart coupling audit and detachment plan

Date: 1 Dec 2026. Read-only audit of the working tree on branch `feat/signup` (nothing modified). Repo: `fllare/`. Paths below are relative to it. Gateway = `services/gateway/src`, web = `apps/web/src`.

## 0. Top findings

1. **Coupling is wide but shallow, and mostly concentrated.** All *management* calls already live in one file, `gateway/stalwart.rs` (806 lines, one `Stalwart` struct, ~30 methods). That is a good seam. But six other gateway modules build raw JMAP calls with the master login (`user_call`) and bypass that seam: `mailjobs.rs`, `import.rs`, `dmarc.rs`, `console.rs`, `domains_setup.rs`, `shared.rs`.
2. **The web app is not behind any abstraction.** `/jmap/*` is a dumb pass-through proxy to Stalwart (`gateway/proxy.rs:142`, routes `lib.rs:178-184`). The browser speaks Stalwart's JMAP dialect directly: Stalwart-served drafts (JMAP Calendars, FileNode), Stalwart quirks (4-concurrent limit, `recurrenceRules` dropped, default calendar name), and the `managed` Sieve script. Replacing the engine today means the new engine must reproduce that dialect, or the gateway must translate it.
3. **The riskiest single dependency is the master login `user%admin`** (`stalwart.rs:52`, `session.rs:93`, `proxy.rs:79`). It is Stalwart-specific, not in any RFC, and carries SSO sessions, the snooze/reminder worker, imports, reports, DMARC ingestion, app-password management and sending of setup mail. Every one of these would break on another engine unless a `ServiceAccess` abstraction replaces it.
4. **Three Stalwart behaviours are load-bearing security features, not just convenience:** `allowedIps` on passwords is how suspension, "SSO only" and the two-step lockdown reach IMAP/SMTP (`security.rs:215-240`, `stalwart.rs:442-454, 566-580`). Another engine needs an equivalent (per-credential source-IP restriction) or Fllare must enforce at the edge.
5. **Management API = `urn:stalwart:jmap` `x:*` objects, which is Stalwart-proprietary and new (1.x).** The legacy REST principal API was removed in 1.x (`stalwart.rs:3`). The docs page says nothing about stability between releases (https://stalw.art/docs/ref/object/account/). Each Stalwart upgrade can change object shapes (the code already special-cases `primaryKeyViolation`, `stalwart.rs:225,321`).
6. **Licence:** AGPL-3.0 + proprietary SELv2 (dual). Running **unmodified** Stalwart as a service is the safe path. Modifying it and offering it over the network triggers AGPL section 13 source-offer duties. Fllare **uses no Enterprise-only feature today** (confirmed in CONTRACT.md:135: metrics/traces are not used because Enterprise-only). Future risk: contributors sign an FLA that assigns copyright to a fiduciary, so the vendor can relicense future versions. Pinned versions already released stay AGPL.
7. **Backups are physical RocksDB copies** (`scripts/backup.sh`, `deploy/BACKUPS.md`). The only logical export is `stalwart --export`, thrown away after a check. There is **no engine-neutral data export** (mbox/Maildir, vCard, iCal, files). This is the biggest portability gap.
8. **No contract tests exist against a real backend contract.** Gateway tests use hand-written mocks of Stalwart's `x:*` API (`tests/admin.rs`, `console.rs`, `import.rs`, `sso.rs`...). They prove Fllare's logic but not that Stalwart (or any replacement) behaves as the mocks assume. Only the browser e2e (`apps/web/qa/*`) runs against real Stalwart.
9. **Biggest standards risk for replacement:** JMAP Calendars is still an IETF draft (RFC Ed Queue, "blocked: Reference Not Received", updated 2026-11-24, https://datatracker.ietf.org/doc/draft-ietf-jmap-calendars/) and FileNode is a draft (Stalwart README cites draft-ietf-jmap-filenode-17). JMAP Contacts is a real RFC (RFC 9610, Dec 2024, https://www.rfc-editor.org/info/rfc9610). Of the candidate engines only Stalwart serves all of them.

---

## 1. Inventory of coupling points

Difficulty scale for "another engine": **Low** = standard protocol or trivial; **Med** = needs adapter code or a few days of engine config; **High** = no equivalent, must be built or the feature dropped.

### 1.1 Stalwart management/admin HTTP API (JMAP `urn:stalwart:jmap`, `x:*`)

All are POST `{STALWART_URL}/jmap/` with Basic admin auth (`stalwart.rs:42-45, 74-114`). Capability `urn:stalwart:jmap` (`stalwart.rs:15`). No standard exists for any of these (closest: SCIM RFC 7643/7644 for users/groups; there is no standard for domains/DKIM/quotas admin).

| # | What it does | Where | Standard? | Replace difficulty |
|---|---|---|---|---|
| A1 | List/get principals (users+groups), roles, `memberGroupIds` (`x:Account/query,get`) | `stalwart.rs:194-206, 269-286, 329-351, 678-760` | None (SCIM near-equivalent) | Med: any directory (LDAP/SQL/own DB) |
| A2 | Create user (`@type:User`, `credentials.Password`, `domainId`), duplicate detection via `primaryKeyViolation` | `stalwart.rs:288-326`; `admin.rs:309-335` | None | Med |
| A3 | Create/patch/delete **Group** principals = shared inboxes, member add/remove by patching `memberGroupIds` of users | `stalwart.rs:211-245`; `shared.rs:119,127,163-243,288,330,441`; `scim.rs:632-797` | None. Shared mailbox access maps to JMAP Sharing RFC 9670 (Stalwart implements it) | High: depends on engine's shared-account model |
| A4 | Reset password (patch `credentials/<k>/secret`) and delete account | `stalwart.rs:353-410`; `admin.rs:351,389` | None | Low |
| A5 | Patch account: display name (`description`), `aliases`, quota `quotas/maxDiskQuota` | `stalwart.rs:424-437`; `console.rs:288-320,357,783-784`; `admin.rs:324`; `scim.rs:477,517,735,797` | None (quota *reading* is RFC 9425) | Low to Med |
| A6 | Read `usedDiskQuota`, `quotas`, `roles`, `createdAt` for admin lists, near-quota warnings, storage meters | `stalwart.rs:698-748`; `console.rs:205-229` | None | Low |
| A7 | Roles (`roles/@type != "User"` means privileged) to hide admin accounts from the console | `stalwart.rs:682,722`; `admin.rs:106-125`; `directory.rs` | None | Low (Fllare can own this) |
| A8 | Domains: `x:Domain/query,set` create/destroy, `ensure_domain` | `stalwart.rs:248-267, 619-623, 650-664`; `domains_setup.rs:860-863` | None | Med |
| A9 | **DKIM keys auto-generated on domain create** (Ed25519 immediately, RSA "a moment later"); count via `x:DkimSignature`; polling loop up to 8 s | `stalwart.rs:625-647`; `domains_setup.rs:876-881` | DKIM RFC 6376 (no admin standard) | Med: Fllare must generate/hold keys and pass to MTA signer |
| A10 | **`dnsZoneFile` server-set property** is the source of truth for every expected DNS record (MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT, SRV, autoconfig) | `stalwart.rs:597-617`; `dns.rs:3-4`; `domains_setup.rs:12,227,550,1092`; `deliverability.rs:153,443`; `console.rs:163`; `admin.rs:407` | None | Med: Fllare would generate records itself (recommended; see section 3) |
| A11 | Distribution lists (`x:MailingList/*`) | `stalwart.rs:472-525`; `console.rs:538,549,580,625,645` | None | Med (aliases + expansion in any MTA) |
| A12 | App passwords as the user via master login (`x:AppPassword/*`, `app_` prefix, `allowedIps`, `expiresAt`) | `stalwart.rs:529-580`; `security.rs:624,647,666`; `proxy.rs:71-85` (checks the `app_` prefix) | None. Closest: SASL per-credential secrets | High: engine must support multiple credentials per user and an identifiable prefix |
| A13 | Outbound queue depth (`x:QueuedMessage/query` with `calculateTotal`) | `stalwart.rs:583-592`; `ops.rs:327` | None | Low (any MTA exposes queue size) |
| A14 | Dev-only settings write: `x:MtaInboundThrottle` raised 25 to 2000/h then `x:Action ReloadSettings` (done by hand, recorded only in CONTRACT.md:115, **not in any script**) | `CONTRACT.md:114-115` | None | Low, but undocumented state = reproducibility risk |
| A15 | Stalwart built-in Cloudflare DNS provider (`x:DnsServer`): considered and **rejected**; gateway calls Cloudflare itself | `cloudflare.rs:4-5` | none | Already detached |
| A16 | Enterprise-only `x:Metric`, `x:Trace`: not used | `CONTRACT.md:135` | none | n/a |
| A17 | First-run wizard, admin account creation, ACME in Stalwart, 8080 admin HTTP | `deploy/README.md:24-33`; `deploy/PRODUCTION.md:8,27` | none | Med: bootstrap is manual and engine-specific |

### 1.2 Stalwart-specific auth behaviours

| # | Behaviour | Where | Notes | Difficulty |
|---|---|---|---|---|
| B1 | **Master login** `user%admin:adminSecret` = "impersonation": the session is the user's with the user's rights; wrong secret 401; non-admin master 403 | `stalwart.rs:47-55`; `session.rs:42-44,89-94`; `sso.rs:587,627`; `proxy.rs:79`; CONTRACT.md:90 | Dovecot has master users (`user*master` syntax) and Cyrus has proxy/admin auth, so it is conceptually portable but syntax and permissions differ. JMAP has no impersonation standard. | High (Med if the new engine has master users) |
| B2 | **IP-restricted passwords** (`allowedIps` on Password credential and each AppPassword) used for: suspension (block-hole IP `192.0.2.1`, `security.rs:45,228`), two-step lockdown to the gateway egress address (`security.rs:229-233`, `config.rs:24-27,79`), SSO-only | `stalwart.rs:442-468, 566-580`; `security.rs:215-240`; CONTRACT.md:122,131,164 | Stalwart 1.2.1 quirk: the restriction also applies to the master login, so "nowhere" is impossible (`security.rs:231-234`). Stalwart `expiresAt` was tried for suspension and does **not** block sign-in in 1.2.1 (CONTRACT.md:131). | High: no standard |
| B3 | Suspension of an SSO session must be re-checked by the gateway on every use, because the master login ignores lockdown | `auth.rs:61-69` | already gateway-side | Low |
| B4 | Credential check by calling `GET /jmap/session` with Basic auth (200 means valid, 401 means invalid) | `auth.rs:77-107`; `stalwart.rs:129` | Uses JMAP session as the password oracle. Any JMAP server works; IMAP-only would need an IMAP LOGIN check | Low if JMAP |
| B5 | Rate-limit quirks: gateway counts proxied 401s per socket IP (`proxy.rs:140-170`); Stalwart answers **429** on more than ~4 concurrent requests per account and has a 1000 requests/minute limit; gateway paces imports at ~12 req/s | `import.rs:673-694`; `web/src/jmap.ts:320-340`; `mail/MailApp.tsx:48-58` | See C1 | Low to Med |
| B6 | Bootstrap admin password printed in the container log on first start | `deploy/README.md:24-27` | | Low |

### 1.3 JMAP: standard vs Stalwart-specific

Standard RFC JMAP the web app and gateway rely on (portable to any conformant server): Core RFC 8620 (session, `/jmap/upload`, `/jmap/download`, back-references, `eventSourceUrl` push), Mail RFC 8621 (`Mailbox`, `Email`, `Thread`, `Identity`, `EmailSubmission`, `VacationResponse`), Sieve RFC 9661, Quota RFC 9425, Contacts RFC 9610 plus JSContact RFC 9553, JSCalendar RFC 8984. Used from `web/src/jmap.ts`, `mail/*`, `apps/contacts/api.ts`.

| # | Item | Where | Standard status | Difficulty |
|---|---|---|---|---|
| C1 | Client-side FIFO queue capped at **4 concurrent requests**, 429 retry loops (3 in mail, 5 in calendar) | `web/src/jmap.ts:320-340`; `mail/MailApp.tsx:48-58`; `calendar/api.ts:32-39`; `qa/perf_burst.mjs`; `qa/e2e_mailstate.mjs:44` | RFC 8620 defines `maxConcurrentRequests` in the session core capability; **the app hard-codes 4 instead of reading it** | Low: read the capability |
| C2 | **JMAP for Calendars** (`urn:ietf:params:jmap:calendars`): `Calendar/get`, `CalendarEvent/query,get,set`, `ParticipantIdentity/get`, `CalendarEvent/parse`, `Principal/getAvailability`, `sendSchedulingMessages` | `web/src/calendar/api.ts` (all), `jmap.ts:499`, `import.rs:1023,1114-1140` | **IETF draft**, not RFC (see section 0). Stalwart implements draft-32 (README). | High: only Stalwart serves it. Fallback = CalDAV (RFC 4791) + client-side iCal/JSCalendar translation |
| C3 | **iTIP/iMIP done by the server**: `sendSchedulingMessages: true` makes Stalwart email REQUEST/CANCEL/REPLY; the client deliberately never builds iCalendar mail | `calendar/api.ts:3-9,101,110,116,121`; `calendar/InviteCard.tsx:3-4,68`; `calendar/EventEditor.tsx:2`; `apps/contacts/MeetDialog.tsx:2`; `import.rs:1140` (`sendSchedulingMessages:false`) | iTIP RFC 5546, iMIP RFC 6047, and the draft above | High: a replacement must schedule server-side, or Fllare builds an iTIP service (~2 to 4 weeks) |
| C4 | Quirk: **`CalendarEvent/get` with a `properties` list drops `recurrenceRules`** in 1.2.1, so events are always fetched whole; open-ended recurrences are not indexed by range filters, so series are fetched separately and expanded on the client | `calendar/api.ts:69-80` | Deviation from the draft | Low: wrap |
| C5 | Quirk: default calendar named "Stalwart Calendar (user@...)" is rewritten to "My calendar" by the UI | `calendar/model.ts:92-94` | | Low |
| C6 | Quirk: attendee address format `mailto:` calendarAddress needed for iTIP; free/busy only for calendars shared into the session (`Principal/getAvailability`); "Stalwart doesn't let users look up other principals" | `calendar/model.ts:386`; `calendar/api.ts:186-200` | `urn:ietf:params:jmap:principals` is RFC 9670 | Med |
| C7 | **JMAP FileNode** (`urn:ietf:params:jmap:filenode`) is the entire Files app and "Save to Files" and global search of files; query quirks (`parentId: null` rejected, `hasParentId` unsupported, so list with `ids:null`), no trash, no web link template, sharing unusable (cannot look up principals) | `apps/files/api.ts:1-15,49-224`; `FilesApp.tsx:1-10`; `mail/viewer/saveToFiles.ts:4`; `frame/GlobalSearch.tsx:110`; `apps/home/HomeApp.tsx:38` | **IETF draft** (draft-ietf-jmap-filenode-17 per Stalwart README), no engine except Stalwart | High: alternative = WebDAV (RFC 4918) or S3 behind a Fllare Files service (~3 to 5 weeks) |
| C8 | JMAP Contacts: `AddressBook/get`, `ContactCard/*`, `ContactCard/parse` (`urn:ietf:params:jmap:contacts[:parse]`). "Shape verified against Stalwart 1.2.1"; server adds `kind:"title"`; no created/updated property | `apps/contacts/api.ts:1-21,128-203`; `import.rs:1022,1061-1088` | **RFC 9610** (Dec 2024) | Med: spec exists, implementation coverage varies (Cyrus page lists only the draft, https://www.cyrusimap.org/stable/imap/rfc-support.html) |
| C9 | **Sieve: one active script only; out-of-office lives in a Stalwart-created script named `managed`** and is activated by `VacationResponse/set`, which deactivates Fllare's `fllare` script. Fllare's script `include :personal :optional "managed"`, and both gateway (`repair_rules`, every ~2 min for signed-in users) and web re-activate it. Stalwart limits `redirect` to **1 per message** | `web/src/mail/rules.ts:1-20,50,147,275,313-356`; `mail/MailApp.tsx:207`; `gateway/mailjobs.rs:25-27,65,477-497`; CONTRACT.md:93-96 | Sieve RFC 5228, JMAP Sieve RFC 9661, Vacation RFC 5230 and JMAP VacationResponse RFC 8621 s.8 are standard; the **"managed" script name and the single-active interplay are Stalwart's implementation** | Med: wrap in `Rules` service that owns one composite script |
| C10 | `urn:ietf:params:jmap:quota` `Quota/get` for storage meters (needs `maxDiskQuota` set at account creation, `admin.rs:321-326`) | `web/src/jmap.ts:143,402`; `apps/files/api.ts:191` | RFC 9425 | Low |
| C11 | JMAP push via `session.eventSourceUrl` with fetch streaming; absolute URLs in the session (`apiUrl`, `downloadUrl`) pointing at Stalwart's hostname are rewritten to the browser origin | `web/src/jmap.ts:15,165-172,576-600`; `jmap.test.ts:6`; CONTRACT.md:140 | RFC 8620 s.7.3 | Low |
| C12 | Submission records cap: Stalwart limits how many `EmailSubmission` objects an account keeps, so the gateway deletes them before each system email | `domains_setup.rs:710-717` | none | Low |
| C13 | Blob download via `/jmap/download/{acct}/{blob}/report?accept=...`; upload `/jmap/upload/{acct}/` (ID in response `blobId`) | `stalwart.rs:150-191` | RFC 8620 s.6 | Low |
| C14 | JMAP back-reference + `Email/import`, `Mailbox/set`, `Email/query` with `hasKeyword`, `$remind`, `$snoozed`, `$reminder` custom keywords used for snooze and reminders | `mailjobs.rs:299-420,434-470`; `import.rs:701-780` | RFC 8621 (custom keywords allowed, **server must accept them**; verify per engine) | Low |
| C15 | Shared inboxes appear as extra accounts in the JMAP session with `isPersonal:false` | `web/src/mail/MailApp.tsx:131-133`; `shared.rs` | RFC 8620 s.2 | Low in session terms, but creation is A3 |
| C16 | Health = any HTTP answer from `/.well-known/jmap` | `lib.rs:143-152`; `ops.rs:321` | | Low |
| C17 | Whole `/jmap`, `/jmap/*`, `/.well-known/jmap`, `/jmap/upload/*` proxied unchanged, with only 6 request headers forwarded | `proxy.rs:16-26,142`; `lib.rs:178-184` | | n/a (this is the seam to build on) |

### 1.4 Config, files, ops

| # | Item | Where |
|---|---|---|
| D1 | Image `stalwartlabs/stalwart:v1.2.1` (tag only, **no digest**), `--config /etc/stalwart/config.json`, uid 2000, ports 25/465/993/8080, volumes `/etc/stalwart`, `/var/lib/stalwart`, `/var/log/stalwart`, read-only rootfs not yet verified against Stalwart (`PRODUCTION.md:23`) | `deploy/docker-compose.yml:23-40`; `PRODUCTION.md:21` |
| D2 | Dev container `fllare-stalwart` is started by name outside compose; config.json holds only the RocksDB store, the rest of the configuration lives **inside the database** (`x:` objects), so dev state is not reproducible from the repo | `scripts/dev.sh:13-24`; `dev/stalwart/etc/config.json` |
| D3 | Backups: `docker pause` + copy RocksDB directory, then `stalwart --export` into a throwaway container to verify; archive keeps the **physical** copy, export is discarded. Restore needs the same engine. `--entrypoint /usr/local/bin/stalwart` | `scripts/backup.sh:198-208`; `scripts/restore.sh`; `scripts/test_restore.sh:153`; `deploy/BACKUPS.md:3-30` |
| D4 | Production secret flow: `STALWART_ADMIN_USER/PASSWORD` (permanent admin from wizard) used for both management and master login, i.e. **one credential is both root-admin and impersonator** | `config.rs:6,44`; `deploy/PRODUCTION.md:8` |
| D5 | Gateway Egress IP list tied to docker subnet `172.30.0.0/24` so Stalwart sees the gateway's address (needed by B2) | `docker-compose.yml:72-76`; `config.rs:24-27,79`; `PRODUCTION.md:7` |
| D6 | Migration: Stalwart's own migration CLI deliberately **not** used; Fllare has its own IMAP importer, plus contacts/calendar import by uploading a blob and calling `ContactCard/parse`, `CalendarEvent/parse` (Stalwart-parsed vCard/iCal) | `import.rs:15-19,1058-1140`; `imapc.rs`; CONTRACT.md:179 |
| D7 | Dev note: inbound SMTP from outside takes about 40 s because of Stalwart's DNS checks | `STATUS.md:77` |
| D8 | `STALWART_URL`, `STALWART_ADMIN_*` env names and `/health` JSON key `"stalwart"`, `stalwart:{reachable,latencyMs}` leak the engine name to monitoring, web admin UI and Dockerfile comments | `lib.rs:152`; `ops.rs:349`; `web/src/adminApi.ts:54`; `web/src/admin/System.tsx:108`; `deploy/Dockerfile:55-56` |

### 1.5 Tests that assume Stalwart specifics

- **Gateway mocks of Stalwart's proprietary API** (these encode its dialect): `tests/admin.rs:2,95-161` (`x:Account/*`, `primaryKeyViolation`, `dnsZoneFile`), `tests/console.rs:149-257` (`x:MailingList`, `x:AppPassword`, `x:Domain`), `tests/import.rs:227`, `tests/sso.rs` (mock IdP + mock Stalwart, 30 refs), `tests/domains.rs` (35), `tests/mailstate.rs` (17), `tests/session.rs` (18), `tests/proxy.rs` (13), unit tests in `stalwart.rs:762-805` and `proxy.rs:206-208` (`k@x%admin`).
- **E2E against a live Stalwart on 127.0.0.1:8081 that bypass the gateway**: `apps/web/qa/e2e_files.mjs:9`, `e2e_contacts.mjs:8` (direct JMAP with admin auth for fixtures); `qa/sso_shots.mjs:5,125` manipulates the Stalwart password restriction; `qa/e2e_calendar.mjs:137` asserts a Stalwart-stored time; `qa/e2e_mailstate.mjs:44,161` assumes 4-concurrency and Stalwart's Sieve application at delivery; `qa/perf_burst.mjs:1`; `qa/e2e_ops.mjs:58` expects "Reachable".
- `scripts/test_restore.sh` and `scripts/backup.sh` spin throwaway Stalwart containers.
- `scripts/e2e_send.py`, `smtp_inject.py`, `seed_*.py` use SMTP/JMAP/IMAP to the dev server (mostly standard protocols; seeds create accounts through the gateway).

---

## 2. Licence facts

Verified 1 Dec 2026.

**Stalwart is dual-licensed.** README (https://github.com/stalwartlabs/stalwart): "This project is dual-licensed under the **GNU Affero General Public License v3.0** (AGPL-3.0; as published by the Free Software Foundation) and the **Stalwart Enterprise License v2 (SELv2)**", and "The Stalwart Enterprise License v2 (SELv2) is a proprietary license designed for commercial use." Files: `LICENSES/AGPL-3.0-only.txt`, `LICENSES/LicenseRef-SEL.txt`. Note: the older marketing page https://stalw.art/open-source still says "Stalwart Enterprise License v1"; an SELv2 PDF is on the site (https://stalw.art/legal/license-world.pdf, dated 3 May 2026 per search snippet; I could not open the PDF, **read it before signing anything**).

**Edition model.** The README: "About 85% of Stalwart's features are free and open source under the AGPL-3.0", enterprise = "multi-tenancy, SCIM provisioning, sharded storage and live telemetry", and the pledge "No existing open source feature will ever be moved to the Enterprise edition", "Most new features go to the Community edition." Both editions run **the same binary and share one data format**; only the Enterprise features are switched by a licence key (https://stalw.art/docs/server/enterprise/). Note the docs page itself does not repeat the "never move" pledge; the pledge is in the README only. It is a promise, not a contract.

**What AGPL means for us.** The AGPL section 13 (https://www.gnu.org/licenses/agpl-3.0.txt): "if you modify the Program, your modified version must prominently offer all users interacting with it remotely through a computer network (if your version supports such interaction) an opportunity to receive the Corresponding Source of your version". So:
- **Unmodified Stalwart, run as a SaaS, in a separate container, talked to over HTTP/IMAP/SMTP:** no source-offer duty. Stalwart's own page says the obligations apply to modified versions and that using unmodified Stalwart "does not trigger any source-disclosure requirement" (https://stalw.art/open-source, paraphrase of the fetched text). Fllare's gateway is a separate program and is not a derivative work merely because it calls Stalwart's network API (my reading; get counsel to confirm, I am not a lawyer).
- **Modified Stalwart (a fork, patches, custom build) offered to users over a network:** you must offer those users the corresponding source of your modified version. Config changes (the throttle edit, A14) are not source modifications. Patches or a vendored fork are.
- Our gateway is not linked with Stalwart code (no `stalwart` crate in `Cargo.toml`), which is the right posture. **Keep it that way** (do not add `stalwart-*` crates from crates.io; those are AGPL libraries and would pull Fllare's gateway into AGPL scope).

**Enterprise-only features vs ours.** Enterprise-only per https://stalw.art/docs/server/enterprise/ and https://stalw.art/compare: multi-tenancy, SCIM provisioning, per-domain directories/LDAP failover, AI spam classifier and LLM Sieve, restoration of deleted items/accounts, **stored metrics and traces, dashboard, live telemetry, alerts**, sharded blob/memory/lookup stores and read replicas, per-tenant branding, branded scheduling emails. Included in both: Sieve, JMAP File Storage, CalDAV, Automated DNS management and ACME DNS-01, OIDC.
- **Fllare uses none.** Multi-tenancy is done by Fllare itself (domain scoping in `admin.rs:114-118`), SCIM is Fllare's own server (`scim.rs`), and metrics/traces were avoided on purpose (CONTRACT.md:135). The queue depth call (`x:QueuedMessage`) is in the community set as far as I could verify at runtime on 1.2.1 (it works in dev with no licence key), but this is not documented by the vendor; re-test per release.
- **Two decisions already made that matter:** the gateway reimplemented tenants, SCIM and Cloudflare DNS, so there is no Enterprise dependency to pay for.
- Pricing if ever needed: EUR 2.00 per mailbox per year at 25 to 499 mailboxes, falling to EUR 0.89 at 50,000+; key is anchored to the server hostname's registered domain; expiry has no grace period and disables features, not data (https://stalw.art/pricing, https://stalw.art/docs/server/enterprise/). Whether a customer may resell Stalwart as a hosted service to third parties under SELv2 is **not stated on the pricing page**; ask Stalwart Labs.

**Risks if licensing changes.**
1. Contributors sign a Fiduciary Licence Agreement that "assigns the copyright of contributions to a designated fiduciary" (https://github.com/stalwartlabs/stalwart/blob/main/CONTRIBUTING.md). The vendor can therefore relicense **future** releases (e.g. to a source-available licence) without contributor consent. The FLA has a "reversion clause" if the fiduciary violates Free Software principles, which is weak protection.
2. Features could move to Enterprise despite the pledge (the pledge covers "existing" features only; "most" new ones go to Community, so some will not).
3. Past releases stay AGPL forever. The practical mitigation is **pin and mirror** v1.2.1 (and every version we run), keep source tarballs, and be able to run unmodified old versions. Security fixes after a relicense would be the real problem.
4. Calendar/Files/Contacts features are the ones Fllare depends on most, and they are comparatively new. Moving them to Enterprise would hurt more than SCIM would.
5. Trademark: not researched; the name "Stalwart" appears in UI strings and docs (D8). Remove from user-visible text.

---

## 3. Detachment design

### 3.1 Principle

Fllare owns **its own model** (users, groups, domains, credentials, rules, quotas, scheduling) and a **narrow, boring contract** to an engine. The web app talks only to the gateway. Everything Stalwart-shaped sits in one crate behind traits. Where Stalwart is non-standard, Fllare owns the state (SQLite) and pushes it to the engine, so the engine can be rebuilt from Fllare's data plus a mail export.

### 3.2 Proposed layout

New crate `services/mail-engine` (traits + types, no HTTP), `services/engine-stalwart` (adapter). Gateway depends on the trait crate only; `AppState` holds `Arc<dyn MailEngine>` (or a struct of `Arc<dyn ...>` per trait). `Cargo.toml` of the gateway must never name `stalwart` anywhere; add a CI check: `grep -ri stalwart services/gateway` fails except in `engine-stalwart`, config docs and tests names.

```rust
// all ids are opaque Strings; all errors map to EngineError (below)
#[async_trait] pub trait Accounts {          // from stalwart.rs A1,A2,A4,A5,A6
    async fn list(&self) -> Result<Vec<Account>>;           // Account{id,email,name,kind:User|Group,aliases,created_at,used_bytes,quota_bytes,is_system}
    async fn get(&self, id:&str) -> Result<Option<Account>>;
    async fn create(&self, n:NewAccount) -> Result<Account>;   // Err(EngineError::AlreadyExists)
    async fn update(&self, id:&str, p:AccountPatch) -> Result<()>; // name, aliases, quota
    async fn update_many(&self, p:Vec<(String,AccountPatch)>) -> Result<()>;
    async fn delete(&self, id:&str) -> Result<()>;
}
#[async_trait] pub trait Credentials {       // B2, A4, A12
    async fn set_password(&self, id:&str, pw:&SecretString) -> Result<()>;
    async fn verify(&self, email:&str, pw:&SecretString) -> Result<VerifyOutcome>; // Ok / Bad / Unavailable (replaces auth.rs password_ok)
    async fn create_app_password(&self, email:&str, label:&str) -> Result<(AppPasswordId, SecretString)>;
    async fn list_app_passwords(&self, email:&str) -> Result<Vec<AppPassword>>;
    async fn delete_app_password(&self, email:&str, id:&str) -> Result<bool>;
    async fn set_access(&self, email:&str, a:AccessPolicy) -> Result<()>; // enum AccessPolicy{Open, GatewayOnly(Vec<IpNet>), Blocked} for password AND app passwords. Capability flag below.
}
#[async_trait] pub trait Groups {            // A3 shared inboxes (user-visible shared accounts) and A11 lists
    async fn list_shared(&self)->..; async fn create_shared(&self,..)->..; async fn set_members(&self, id, members:&[AccountId])->..; async fn delete_shared(..);
    async fn list_lists(&self)->..; async fn create_list(..); async fn update_list(..); async fn delete_list(..);
}
#[async_trait] pub trait Domains {           // A8,A9,A10
    async fn ensure(&self, d:&str)->Result<DomainId>; async fn find(&self,d:&str)->..; async fn delete(&self,id)->..;
    async fn dns_plan(&self, d:&str) -> Result<DnsPlan>;   // structured records, NOT zone text; includes DKIM selectors+public keys; Fllare composes DMARC/SPF/MTA-STS itself
    async fn dkim_ready(&self, id)->Result<bool>;
}
#[async_trait] pub trait ServiceAccess {     // B1 master login, C13
    async fn mailbox(&self, email:&str) -> Result<MailboxSession>; // returns something that can do jmap(), upload(), blob(), account_id()
}
#[async_trait] pub trait Rules {             // C9
    async fn get(&self,email)->..; async fn put(&self,email,&RuleSet)->..; // owns one composite script; hides "managed"/single-active
    async fn ensure_active(&self,email)->Result<bool>;                      // replaces repair_rules
    async fn set_vacation(..); async fn get_vacation(..);
}
#[async_trait] pub trait Scheduling {        // C3 (capability-gated)
    async fn send_itip(&self, email, method:ItipMethod, ics:&str)->..;    // only used when engine lacks server-side scheduling
}
#[async_trait] pub trait Backup {            // D3
    async fn export(&self, scope:ExportScope, sink:&Path) -> Result<ExportManifest>; // mail->mbox/Maildir+eml, contacts->vcf, calendars->ics, files->tree, + a Fllare manifest.json
    async fn import(&self, src:&Path, target_account:&str) -> Result<Report>;
    async fn consistent_snapshot(&self) -> Result<SnapshotGuard>;           // engine-specific (pause/stop/rocksdb checkpoint)
}
#[async_trait] pub trait Health {            // A13, C16
    async fn status(&self) -> EngineStatus;   // reachable, latency, queue_depth:Option<u64>, version:String
}
pub trait Capabilities { fn caps(&self)->EngineCaps; } // bool flags: ip_restricted_credentials, server_side_itip, jmap_calendars, jmap_filenode, jmap_contacts, shared_accounts, app_passwords, impersonation
```

`EngineError` = `AlreadyExists | NotFound | Rejected(String) | Unavailable | RateLimited{retry_after} | Unsupported(Cap)`. This replaces string matching on `primaryKeyViolation`/`"exist"` in `stalwart.rs:225,321,496`.

### 3.3 What moves behind it

| Current code | Goes to |
|---|---|
| `stalwart.rs` (everything) | `engine-stalwart` adapter |
| `admin.rs` (`stalwart()`, `is_hidden`, `in_scope`, `scoped_account`, lines 102-125) | uses `Accounts` + `Account.is_system` (adapter maps role to flag) |
| `console.rs` (people, groups, quota, reports 122-151, storage 739-790) | `Accounts`, `Groups`, `ServiceAccess` |
| `shared.rs` (119,127,163-243,288,330,441) | `Groups`, `ServiceAccess` |
| `scim.rs` (268,477,517,632-797) | `Accounts`, `Groups` (Fllare keeps SCIM as is; it is already the standard) |
| `security.rs:215-240, 421, 624-666` (sync_credentials, app passwords) | `Credentials` |
| `auth.rs:77-107`, `security.rs:347` | `Credentials::verify` |
| `session.rs` Federated secret, `sso.rs:587,627` | `ServiceAccess::mailbox` (the master login becomes an implementation detail) |
| `mailjobs.rs` (299-420,434-470 mail ops; 477-497 Sieve) | `ServiceAccess` (mail ops use standard JMAP) + `Rules` |
| `domains_setup.rs` (549-551,693-740,860-881,945), `dns.rs`, `deliverability.rs:443`, `admin.rs:407`, `console.rs:163` | `Domains::dns_plan`, `ServiceAccess` for sending |
| `import.rs` (526,698-780,1058-1140) | `ServiceAccess` (blob upload, `Email/import` are RFC) and an `Importer` that calls `ContactCard/parse`/`CalendarEvent/parse` only if the engine has them; otherwise Fllare parses vCard/iCal itself (crates `ical`, `calcard`; ~1 to 2 weeks) |
| `dmarc.rs:172-220`, `ops.rs:321-349`, `lib.rs:143-152` | `ServiceAccess`, `Health` |
| `proxy.rs` | Becomes a **JMAP facade** (3.4) |
| `scripts/backup.sh`, `restore.sh` | call `Backup` via a gateway CLI subcommand (`fllare-gateway backup ...`) so scripts are engine-free |

Do it as **strangler**: first introduce the traits with the Stalwart impl and a 1:1 port of existing methods (no behaviour change; the existing mock tests keep passing against the adapter). Do not rewrite logic and abstraction in the same step.

### 3.4 The web app and "standard JMAP via the gateway"

Goal: the browser only sees RFC 8620/8621/9610/9661/9425 (+ the two drafts through a Fllare API where needed), via the gateway, with **a Fllare capability document** describing what exists. Steps:
1. **Session facade.** Today the gateway returns Stalwart's session verbatim (CONTRACT.md:37). Instead return a *normalised* session: strip `urn:stalwart:*` capabilities, rewrite URLs (already done client-side in `jmap.ts:165`; move server-side), and advertise `maxConcurrentRequests` from the engine. The web reads it instead of the constant 4 (C1).
2. **Wrap quirks server-side or in one client module** (`jmap.ts` `FllareJmap` layer): (a) calendar `recurrenceRules` workaround (C4); (b) default calendar naming (C5); (c) Sieve "managed" and single active script (C9) moves wholly into gateway `Rules`, and the web calls `/api/v1/mail/rules` and `/api/v1/mail/vacation` (JSON), no longer `SieveScript/*` directly; (d) concurrency and 429 retry (C1): one module.
3. **Calendars, Files:** put both behind Fllare-owned REST (`/api/v1/calendar/*`, `/api/v1/files/*`) whose payloads are **JSCalendar (RFC 8984)** and plain file metadata. Stalwart adapter translates to its JMAP draft dialect. This costs about 2 to 3 weeks each, but removes the draft dependency from the web app. Order by risk: Files first (FileNode is the least standardised, and web code has the most quirks: `api.ts:4-15`), then Calendar. Mail, Contacts (RFC 9610), Quota and Sieve stay as direct RFC JMAP through the proxy.
4. Remove engine names from UI/health strings (D8).
5. Keep `/jmap/*` proxy only for RFC-covered methods; add a **method allow-list** (reject `urn:stalwart:jmap`, which a user could otherwise try; the proxy currently forwards anything the user's own rights allow, so verify the master-login SSO sessions cannot reach `x:*` as admin: they are the user's rights per CONTRACT.md:90, but an allow-list makes this structural).

### 3.5 Backend contract test suite

A new crate/dir `tests/engine-contract/` run as `cargo test -p engine-contract --features live` against **any** `MailEngine` implementation, started by a `docker compose -f tests/engine-contract/<engine>.yml up`. Properties, grouped:
- **Accounts/Credentials:** create, duplicate returns `AlreadyExists`, list contains it, set password then `verify` Ok and old Bad, quota get/set visible via RFC 9425 `Quota/get`, delete removes mail, app password create/verify/delete, `app_` prefix, `AccessPolicy::Blocked` makes IMAP, SMTP submission and JMAP all fail while **gateway ServiceAccess still works** (the 1.2.1 quirk in `security.rs:231`), `GatewayOnly` works only from the allowed source (needs a second source IP in the test network).
- **ServiceAccess:** impersonate a user, read session, upload blob, `Email/import`, custom keywords `$snoozed/$remind/$reminder` round-trip and are queryable by `hasKeyword`.
- **Domains/DKIM:** create domain, `dns_plan` returns MX, SPF, DKIM (Ed25519 and RSA public keys parse), delete refuses while accounts exist.
- **Mail flow:** SMTP in to JMAP `Email/query`; JMAP `EmailSubmission` to SMTP out (to a capture MTA container); IMAP sees what JMAP wrote; Sieve rule applied at delivery; vacation autoreply; one-redirect limit documented.
- **Rules:** put rules, set vacation on and off, rules still active (the C9 invariant), no more than one active script.
- **Groups:** shared account appears in members' JMAP session with `isPersonal:false`, mail to it lands in the group's mailbox, remove member removes access; list expansion.
- **Collaboration (capability-gated):** contacts CRUD and `parse` (RFC 9610), calendar CRUD, recurrence round trip including `recurrenceRules` (C4), server-side iTIP REQUEST/REPLY/CANCEL to an internal and an external attendee, files CRUD, move, large blob, quota effect.
- **Limits:** concurrent request limit equals the advertised `maxConcurrentRequests`; 429 has Retry-After; request body size limits.
- **Backup:** export then import into a clean engine instance preserves message count, keywords, flags, dates, folder tree, contacts, events (UID, recurrence), files bytes.
Output a **conformance report** (pass/fail per capability) that feeds `EngineCaps`. The existing hand-written mocks in `tests/*.rs` then become *derived* from recorded real traffic of this suite (record/replay), so they cannot drift (item 8 of section 0).
Effort: 2 to 3 weeks for the harness plus about 80 to 120 tests, and it pays for itself at the first Stalwart upgrade.

### 3.6 Version pinning, mirroring, upgrades

- Pin by **digest**, not tag: `image: stalwartlabs/stalwart@sha256:...` (compose, `D1`) and record it in `deploy/ENGINE_VERSION`. Mirror to our own registry (GHCR under `DEVSPARK-GLOBAL`) so a deleted or retagged upstream image cannot break a deploy; also archive the **source tarball** for the pinned tag (AGPL good practice, and the relicensing insurance in section 2).
- Dependabot-style bot only *opens* a PR bumping the pin; the PR runs the contract suite (3.5) + browser e2e. No auto-merge. Upstream ships weekly (README: "a new release every week"), so run upgrades on a cadence (e.g. monthly, plus security fixes within days).
- Upgrade procedure: (1) snapshot via `Backup`; (2) run the contract suite against the new digest on staging with a restored copy of production data; (3) canary; (4) keep the previous digest and a tested rollback (data format changes between minor versions are the risk: RocksDB data written by a newer version may not open in an older one, so rollback = restore the pre-upgrade snapshot). Write that down in `deploy/BACKUPS.md`.
- Bring the dev stack into compose and **script all non-file settings** (A14, bootstrap): a `engine-stalwart bootstrap` subcommand applying the `x:` settings idempotently, so dev and prod config is code.
- Separate credentials: the management admin and the impersonator should be distinct principals with minimal permissions (D4).

### 3.7 Data portability (engine-neutral export)

Define a **Fllare Export Bundle** (also the answer to customers asking "how do I leave"): per account, `mail/` as Maildir or mbox per folder (RFC 4155 mbox, or `.eml` files with a `folders.json`; keywords as Maildir flags plus a sidecar for custom ones `$snoozed` etc.), `contacts/*.vcf` (vCard 4.0, RFC 6350; or JSContact RFC 9553 JSON), `calendars/*.ics` (RFC 5545; or JSCalendar), `files/` as a plain directory tree with mtime, `prefs.json` from SQLite (`prefs`, rules definitions, snoozes), `domains.json` (names, DKIM selector and **private keys if Fllare holds them**), `manifest.json` with sha256. Export via the standard protocols already available on any engine (IMAP FETCH, CardDAV/JMAP, CalDAV/JMAP, JMAP FileNode or WebDAV), so the exporter is engine-agnostic; reuse `imapc.rs`. The importer side already exists for mail (IMAP import, `import.rs`) and vCard/iCal. The only new work: exporter + tests (about 2 weeks). **Add a nightly engine-neutral export of a sample (or all) accounts to the restore test**, so portability is proven continuously, not assumed.
Domain keys: today Stalwart generates DKIM keys and holds the private key; **they cannot be exported through the code paths here** (only public keys via `dnsZoneFile`). Moving engines would force DKIM re-keying (new selector, 48 h overlap). Plan: Fllare generates and stores DKIM keys itself and pushes them to the engine, or at minimum export them via Stalwart's `--export`.

### 3.8 Candidate engines (honest estimates)

Assumes the traits and contract suite from 3.2/3.5 exist (otherwise add 4 to 6 weeks). "Effort" = engineer-weeks for one strong Rust/mail engineer to reach parity with *today's* feature set at beta quality; I have **not** built any of these, so treat as +-50%.

| Engine | JMAP / collab | Licence | Gaps vs today | Effort | Verdict |
|---|---|---|---|---|---|
| **Stalwart (current)** | Mail, Sieve (RFC 9661), Contacts (RFC 9610), Calendars (draft-32), FileNode (draft-17), Sharing (RFC 9670), Quota, Blob (per README https://github.com/stalwartlabs/stalwart) | AGPL-3.0 / SELv2 | none | 0 | Keep, pinned, behind traits |
| **Cyrus IMAP** | Core 8620, Mail 8621, Blob 9404, Quota 9425, Sieve 9661, WebSocket 8887; Contacts/Calendars/Sharing only as drafts; **no PushSubscription**; FileNode not mentioned (https://www.cyrusimap.org/stable/imap/rfc-support.html). Powers Fastmail. | BSD-style (CMU), https://raw.githubusercontent.com/cyrusimap/cyrus-imapd/master/COPYING | Management is through `cyradm`/IMAP admin and external tools, so Accounts/Domains/DKIM/app passwords/IP restriction need Fllare-built layers; MTA (Postfix) and DKIM (OpenDKIM/rspamd) separate; no Files; calendar support unverified | 14 to 22 | Strongest *standards* match for mail; large ops burden; Files app would need a new backend |
| **Dovecot (CE) + Postfix (+ rspamd, + SOGo/Radicale/Nextcloud for collab)** | IMAP/LMTP/Sieve mature. **No JMAP** from Dovecot itself (mailing-list statements that JMAP is not planned, a 2016 Dovecot mailing-list post (mirror only, unverified); unverified for 2026). Master users and per-user passdb are strong. MIT/LGPL-2.1 (https://raw.githubusercontent.com/dovecot/core/main/COPYING) | Permissive | Need **a JMAP server we write or adopt** (e.g. a Fllare JMAP-to-IMAP/Sieve/CalDAV bridge), plus CalDAV/CardDAV/Files stack | 24 to 40 (bridge is the cost) | Most robust transport, but we would build a JMAP server; only sensible if we also want to own the web protocol |
| **Apache James (distributed)** | RFC 8620, 8621, 8887 implemented, with "some methods / types not yet implemented" and no push (https://james.staged.apache.org/james-distributed-app/3.8.1/architecture/implemented-standards.html). No calendars/contacts/files | Apache-2.0 | Java and Cassandra/OpenSearch/RabbitMQ stack (heavy for an African SME SaaS), no collab apps | 20 to 30 | Not recommended: heavy, and still lacks the drafts |
| **Fllare-built engine** (Rust: SMTP via `mail-send`/`mail-parser` style crates or Postfix, own store on SQLite/Postgres + object storage, own JMAP) | whatever we build | ours | Everything: SMTP in/out, spam, DKIM/SPF/DMARC, IMAP (many clients need it), JMAP, Sieve, CalDAV | 80 to 150+ (a year plus, security-sensitive) | Only if Stalwart's licence turns hostile **and** forks fail |
| **Fork Stalwart v1.2.x (AGPL)** | all | AGPL; fork publishes source | We maintain security fixes | 4 to 8 per year ongoing | Realistic **insurance**: the AGPL gives us this right on any version we already have |

Practical conclusion: **the cheapest real "second engine" is not another product but the fork right** (pin + mirror + source archive). Engine replacement is a multi-quarter project whichever candidate is chosen, because Calendars, FileNode and Contacts-as-JMAP exist in the wild essentially only in Stalwart. The way to make replacement *cheaper* is to own the Calendar and Files APIs in the gateway (3.4 step 3), so a CalDAV or WebDAV backend can sit under them.

---

## 4. Phased plan (ranked by risk reduced per effort)

| Phase | Work | Risk reduced | Effort |
|---|---|---|---|
| **P0 (days)** | Pin Stalwart image by digest, mirror to our registry, archive the v1.2.1 source tarball and the SELv2/AGPL texts in the repo (`deploy/ENGINE_VERSION`, `deploy/LICENSES/`); script the dev throttle change and the bootstrap settings (A14, D2); remove engine names from UI text (D8); read the SELv2 PDF; ask Stalwart Labs in writing about hosted-service use if we ever consider Enterprise | Surprise upgrades, vanished image, licence uncertainty | 2 to 4 days |
| **P1 (1 to 2 weeks)** | Contract tests for the **Stalwart adapter** as-is (live, using existing `qa` fixtures: master login, `allowedIps` incl. 1.2.1 quirk, `x:*` shapes, DKIM timing, Sieve single-active, 4-concurrency, `recurrenceRules`, FileNode query quirks); gate upgrades on it; replace hand-written mocks with recorded traffic | Silent breakage on every upgrade (finding 5, 8) | 1.5 weeks |
| **P2 (2 to 3 weeks)** | Introduce `MailEngine` traits and move `stalwart.rs` + the 13 modules listed in 3.3 behind them (pure refactor); `EngineError`; `ServiceAccess` replaces scattered `user_call`; method allow-list on `/jmap` proxy; session normalisation and `maxConcurrentRequests` from the capability | Single seam for any future engine; fixes C1, B1 exposure | 3 weeks. Coordinate with the engineer on `feat/signup` (it touches `admin.rs`, `domains_setup.rs`); do this after signup merges |
| **P3 (2 weeks)** | Engine-neutral export bundle + nightly export test + restore-from-bundle test; Fllare-held DKIM key plan | Data lock-in (finding 7) | 2 to 3 weeks |
| **P4 (2 to 3 weeks)** | Own the Rules API (`/api/v1/mail/rules`, vacation) so Sieve quirks (C9) leave the web app and the 2-minute repair loop becomes an engine concern | Cuts web coupling; removes duplicated repair logic (web + gateway) | 2 weeks |
| **P5 (6 to 8 weeks, optional)** | Fllare-owned Files and Calendar APIs (JSCalendar/plain REST) with Stalwart adapters; Fllare-side iTIP fallback behind capability flag | Draft-spec dependency (finding 9); lets a CalDAV/WebDAV backend be used | 3 to 5 weeks each |
| **P6 (decision gate)** | Pick second engine for a **spike**, not a migration: run the contract suite against Cyrus (cheapest standards match) and record the gap list | Real data on replacement cost | 2 weeks spike |
| Ongoing | Monthly upgrade cadence with the P1 gate; quarterly licence/release-note review; keep a maintained AGPL fork branch ready (not active) | Licence change | 1 day/month |

### Founder decisions needed

1. **How "detached" is detached?** (a) *Contained*: P0 to P4 (about 8 weeks), swap still a multi-month project; (b) *Replaceable*: add P5 to P6 (about 16 to 20 weeks), where a second backend is realistic. I recommend (a) now and (b) triggered by a licence signal.
2. **Is a pinned, mirrored, unmodified Stalwart (AGPL) acceptable as the long-term stance,** with a dormant fork as insurance? This is the cheapest protection and I recommend yes.
3. **Own DKIM keys in Fllare** (re-keying existing domains once) or keep them in Stalwart.
4. **Calendar and Files:** invest in Fllare-owned APIs (P5) or accept the draft-spec dependency for now.
5. **Budget for an Enterprise licence** if a feature is ever needed (only to know the number; today none). Written confirmation from Stalwart Labs on hosted use of Community and on SELv2 terms.
6. **Counsel review** of the AGPL position (Fllare gateway as separate work; no modifications) before the first paying customer.
7. Whether to publish an **export-your-data** guarantee (3.7) as a product promise.

## Sources
- Stalwart README and licence section: https://github.com/stalwartlabs/stalwart (raw: https://raw.githubusercontent.com/stalwartlabs/stalwart/main/README.md)
- Open source / SELv1 page (older wording): https://stalw.art/open-source
- Enterprise edition, licence key, expiry: https://stalw.art/docs/server/enterprise/
- Feature comparison: https://stalw.art/compare
- Pricing: https://stalw.art/pricing
- SELv2 PDF (not opened): https://stalw.art/legal/license-world.pdf
- Contributor FLA: https://github.com/stalwartlabs/stalwart/blob/main/CONTRIBUTING.md
- Account object docs (`urn:stalwart:jmap`): https://stalw.art/docs/ref/object/account/
- AGPL-3.0 text, section 13: https://www.gnu.org/licenses/agpl-3.0.txt
- JMAP Contacts RFC 9610: https://www.rfc-editor.org/info/rfc9610
- JMAP Calendars draft status: https://datatracker.ietf.org/doc/draft-ietf-jmap-calendars/
- Cyrus supported RFCs: https://www.cyrusimap.org/stable/imap/rfc-support.html; Cyrus licence: https://raw.githubusercontent.com/cyrusimap/cyrus-imapd/master/COPYING
- Dovecot licensing: https://raw.githubusercontent.com/dovecot/core/main/COPYING; JMAP statement (2016, dated): a 2016 Dovecot mailing-list post "JMAP support in Dovecot" (seen only via a university mirror in search results, unverified)
- Apache James implemented standards: https://james.staged.apache.org/james-distributed-app/3.8.1/architecture/implemented-standards.html

Not verified: SELv2 text; whether `x:QueuedMessage` is Community-only (works in dev without a key); Cyrus calendars/contacts coverage beyond its RFC list; current Dovecot JMAP status; effort estimates are judgement, not measurements.
