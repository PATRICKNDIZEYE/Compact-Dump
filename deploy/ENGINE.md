# The mail engine: what we run, why it is pinned, how to upgrade

## What we run

| | |
|---|---|
| Engine | Stalwart Mail Server **v1.2.1** (SMTP, IMAP, JMAP, Sieve, calendars, contacts, files) |
| Our image | `ghcr.io/devspark-global/fllare-mail-engine@sha256:ed3153af935f0125ed0424b2a6d7d5891915a9249189dda76860a27f906b64ea` |
| Upstream image | `stalwartlabs/stalwart@sha256:ed3153af935f0125ed0424b2a6d7d5891915a9249189dda76860a27f906b64ea` (identical digest: our copy is a byte-for-byte mirror, multi-arch) |
| Source | commit `0b1342eda2eb8a211f44e1d6308cbf9d7ed61aeb`; record and tarball checksum in `vendor/stalwart/v1.2.1/SOURCE.md` |
| Single pin | `deploy/ENGINE_VERSION` (compose uses the same digest; `scripts/engine_contract.sh` fails if they disagree) |
| Registry | GitHub Container Registry, package `fllare-mail-engine`, **private** (org DEVSPARK-GLOBAL). To pull: `gh auth token \| docker login ghcr.io -u <user> --password-stdin` with a token that has `read:packages` |

## Why it is pinned by digest

- A tag can be moved or deleted upstream; a digest cannot. A deploy or a rebuild always gets the same bytes.
- Compact depends on engine behaviour that is not in any standard: the `x:*` management objects, the master login, `allowedIps`, the `managed` Sieve script, JMAP Calendars and FileNode drafts, and several known quirks (see `Fllare_Design/engine_independence/STALWART_COUPLING.md`). Upstream ships weekly. An unpinned engine can break these silently.
- Our mirror keeps the exact version available if upstream removes it, and the source archive keeps the exact code (see Licence).

## Licence position

- Stalwart is dual-licensed: **AGPL-3.0** and the proprietary **Stalwart Enterprise License v2 (SELv2)**. We use the AGPL-3.0 grant.
- We run the **unmodified upstream binary** (our image is a copy of the upstream image, same digest) as a separate service and talk to it only over network protocols (HTTP/JMAP, IMAP, SMTP). The gateway links no Stalwart code (no `stalwart-*` crates; keep it that way).
- Under the AGPL, the source-offer duty of section 13 applies to **modified** versions offered over a network. We do not modify. If we ever patch it, we must offer that source to its users.
- We use **no Enterprise-only feature** and no licence key.
- The exact source for the version in use is archived (`vendor/stalwart/<version>/SOURCE.md`, draft release `engine-stalwart-<version>` in this repository) so the fork right under the AGPL is real.
- **Legal review is pending.** This is our reading, not legal advice. Counsel should confirm it before the first paying customer, and read the SELv2 text (in the source archive).

## Contract tests (the upgrade gate)

`scripts/engine_contract.sh [image]` starts a throwaway engine from the image (default: the pinned digest) on a random loopback port with a minimal config, runs `services/gateway/tests/engine_contract.rs` against it, and removes everything. It takes about one minute. It needs only Docker and cargo, and does not touch the dev stack.

Each test is named after the coupling it guards in the audit (`a2_…`, `b2_…`, `c9_…`) and fails with `ENGINE CONTRACT BROKEN [id]: <what the engine does now>`. Where the engine has a quirk that Compact works around, the test asserts the quirk, so a fix is noticed too.

| Area | Tests |
|---|---|
| Management API | account lifecycle (create, duplicate = `primaryKeyViolation`, weak password, reset, display name, aliases, quota, role, delete); groups as shared inboxes (members' sessions, delivery); domains, automatic DKIM keys (Ed25519 + RSA), `dnsZoneFile` records, removal rules; mailing lists; app passwords (`app_` prefix); queue depth; throttle setting and `ReloadSettings` |
| Auth | master login (`user%admin`): works, 401 wrong secret, 403 non-admin, no admin rights through it; password check via `/jmap/session`; `allowedIps` on passwords and app passwords (403 for password **and** master login: the 1.2.1 quirk); `expiresAt` does not block sign-in (quirk) |
| JMAP core and mail | session document (capabilities, URL templates, `maxConcurrentRequests` = 4); upload/download; `Email/import`, custom keywords `$snoozed/$remind/$reminder`, `hasKeyword`; submission, `HOLDFOR` hold, cancel, submission-record cleanup; concurrency limit behaviour (400 `urn:ietf:params:jmap:error:limit`); EventSource push; quota via RFC 9425 |
| Sieve | validate, create and activate, rule applied at delivery, vacation creates the `managed` script and deactivates ours, re-activation, `include :personal :optional "managed"` |
| Calendar, contacts, files | events CRUD, `CalendarEvent/parse`, the `recurrenceRules` dropped by a `properties` list (quirk), default calendar name (quirk); server-side iTIP REQUEST, REPLY, CANCEL, silent without the flag, external attendee; contact cards CRUD and `ContactCard/parse`; FileNode CRUD and its query quirks (`parentId: null` rejected, `mediaType`, blob copy, `alreadyExists`, `nodeHasChildren`) |
| Backup | a physical copy of the data directory is read by `stalwart --export`, and the export contains a message sent before the copy |

`cargo test -p fllare-gateway` also compiles the file; without `FLLARE_ENGINE_CONTRACT_URL` its tests print "skipped" and pass. `scripts/test_all.sh` runs the real thing as the step "engine: contract suite".

## Upgrade procedure

Never `docker pull` a new tag onto a running system. Move the pin only by this procedure, in one commit.

1. **Pick a candidate.** Read the upstream release notes between the pinned version and the candidate (breaking changes, licence or edition changes, security fixes). Resolve the candidate to a digest: `docker buildx imagetools inspect stalwartlabs/stalwart:<tag>`.
2. **Run the contract suite against the candidate**: `scripts/engine_contract.sh stalwartlabs/stalwart@sha256:<candidate>`. Every `ENGINE CONTRACT BROKEN` line is a behaviour Compact relies on that changed. Decide for each: fix Compact, or reject the candidate. A quirk test failing because upstream fixed the quirk is good news: update the test and the workaround in the same change.
3. **Run the full suite** against a dev stack running the candidate (change the dev container's image, restore a copy of real data if you have it): `bash scripts/test_all.sh`.
4. **Back up first** on any system that holds data (`scripts/backup.sh`). Data written by a newer engine may not open in an older one, so rollback means restoring the pre-upgrade backup, not just re-pinning.
5. **Mirror the candidate**: `docker buildx imagetools create -t ghcr.io/devspark-global/fllare-mail-engine:<version> stalwartlabs/stalwart@sha256:<candidate>` (keeps all architectures and the same digest).
6. **Archive the source**: new `vendor/stalwart/<version>/SOURCE.md` (release URL, commit, tarball sha256, licences), and a draft release `engine-stalwart-<version>` with the tarball attached. Re-read the licence files; stop and escalate if the licence terms changed.
7. **Bump the digest in one commit**: `deploy/ENGINE_VERSION`, `deploy/docker-compose.yml`, `deploy/ENGINE.md` (table above, dry-run log below), `deploy/PRODUCTION.md` if it names the version, `STATUS.md`. Run `scripts/engine_contract.sh` (pinned) and `bash scripts/test_all.sh` once more on the final tree.
8. **Deploy** with the backup from step 4 at hand; keep the previous digest in git history for rollback.

Cadence: monthly, plus security fixes within days.

## Dry runs of newer releases (not upgrades)

Recorded so the next upgrade starts from known gaps.

### 1 Dec 2026: v1.2.2 (dry run, not adopted)

- Candidate: `stalwartlabs/stalwart@sha256:7e81ee9912eb3b45eee2e5b75c3c85b316162fdb88257c22a891506d19e4ffa2` (v1.2.2, commit `9944df8083af24022c64d586dd6ac949781ad6e2`, released 30 Nov 2026).
- `scripts/engine_contract.sh stalwartlabs/stalwart@sha256:7e81ee99…`: **all 22 tests green** (21 + the export test). No behaviour that Compact relies on changed, and none of the recorded quirks changed.
- Not yet done for this candidate: the full `scripts/test_all.sh` on a dev stack running it, mirroring, source archive, and reading the release notes against our usage. Notes worth reading before adopting: online RocksDB backups are new (could replace our pause-and-copy later); relay routes with `authUsername`/`authSecret` must be re-entered (we configure none); the spam filter rules need `updateRules` after upgrading; the Identity signature limit goes from 2 KB to 100 KB.
- The pin stays at v1.2.1.
