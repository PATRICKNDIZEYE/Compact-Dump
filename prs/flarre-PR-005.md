# Engine independence step 1: pin and mirror the mail engine, live contract tests as the upgrade gate

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #5 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/5)
- State: OPEN
- Base ← Head: `feat/signup` ← `chore/engine-pin-contract`
- Created: 2026-12-01T01:52:41Z
- Merged: not merged

---

## Summary
First step of making Fllare independent from its mail engine (Stalwart). The engine is now **frozen at an exact, immutable version that we own**. A **live contract test suite** guards every engine behaviour we depend on, so no engine change, upgrade or replacement can break Fllare silently.

> Stacked on #4 (signup). Background and plan: `Fllare_Design/engine_independence/STALWART_COUPLING.md` (audit of about 50 coupling points).

## What changed
- **Pinned by digest:** Stalwart v1.2.1, `sha256:ed3153af…64ea`, in one place: `deploy/ENGINE_VERSION`. Compose, the dev script and the contract script all read or verify the same pin.
- **Mirrored to our registry:** `ghcr.io/devspark-global/fllare-mail-engine` is a private, byte-for-byte, multi-arch copy, so the exact engine stays available even if upstream removes it.
- **Source archived:** commit, tarball checksum and licences are recorded in `vendor/stalwart/v1.2.1/SOURCE.md`, with a draft release holding the tarball.
- **`deploy/ENGINE.md`:** what we run, why it is pinned, the licence position (AGPL-3.0, unmodified upstream binary, no Enterprise features, legal review pending) and the **upgrade procedure**: contract suite → full suite → bump the digest in one commit.
- **Contract suite:** `scripts/engine_contract.sh [image]` runs `services/gateway/tests/engine_contract.rs` against a throwaway real engine in about one minute. It covers management API, master login, `allowedIps`, JMAP core and mail, submission holds, concurrency limits, push, quota, Sieve and the managed script, calendars and iTIP, contacts, files and export. Each test names the coupling it guards and fails with `ENGINE CONTRACT BROKEN [id]`. Known quirks are asserted too, so a fix is noticed as well.
- Added to `scripts/test_all.sh`.

## How it was tested
- Contract suite green against the pinned image.
- Dry run against the newest upstream release, recorded in `deploy/ENGINE.md` (no upgrade made).
- Full suite green.

## Needs the founder
- How far to take independence: **contained** (about 8 weeks) or **replaceable** (about 16–20 weeks). See the audit.
- Counsel review of the AGPL position before the first paying customer.

