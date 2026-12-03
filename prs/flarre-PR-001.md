# Bring your own domain: guided DNS setup, Cloudflare one-click and mail import

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #1 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/1)
- State: OPEN
- Base ← Head: `main` ← `feat/domain-onboarding`
- Created: 2026-11-30T22:03:12Z
- Merged: not merged

---

## Summary
Lets a workspace admin bring their own domain and move existing mail in, with as little DNS knowledge as possible.

## What changed
**Gateway**
- Add-domain flow: creates the domain in Stalwart with DKIM keys and generates the full record set (ownership TXT, MX, SPF, DKIM, DMARC `p=none` with reports, MTA-STS in testing mode, TLS-RPT, autoconfig/autodiscover/SRV).
- Checks every record against the domain's **authoritative nameservers** (not a cached resolver). A worker re-checks pending domains every 5 minutes and emails the admin when the records are ready and when mail is live.
- Registrar detection from NS records, with per-registrar instructions (GoDaddy, Cloudflare, Namecheap, Google/Squarespace, IONOS, Route 53, OVH, Hostinger…).
- Warns about an existing SPF record (merges it rather than adding a second one, and respects the 10-lookup limit), existing MX, and Cloudflare proxying on mail hostnames.
- **Cloudflare one-click:** a scoped API token (Zone:DNS:Edit) writes the records directly. The token is used once and discarded: not stored, not logged, not audited. MX is only switched when the admin explicitly asks for it.
- **Mail import:** IMAP import (Gmail, Outlook or any IMAP server, using app passwords) that preserves folders, flags and dates. It is resumable and has a "sync again" catch-up pass. vCard and ICS import for contacts and calendars.
- Multi-domain within one workspace: people can be created on an added domain and receive mail. Groups, aliases, shared inboxes and the directory stay on the primary domain for now.

**Web**
- Admin → Domains → Add domain wizard: copy buttons, live per-record status, registrar instructions, and a "send these steps to my IT person" email.
- Cut-over guide: lower MX TTL → copy mail → switch MX → catch-up sync → verify, tied to the live checks.
- Admin → Import, and Settings → Import (mail, contacts, calendar).

## How it was tested
- Gateway: `tests/domains.rs` (11) and `tests/import.rs` (8), plus unit tests for record generation, registrar detection and the Cloudflare client against a mock server (real Cloudflare is never called in tests).
- Live import of 620 of 620 messages across 6 folders, with identical folder counts, unread state, flags and dates.
- e2e: `qa/e2e_domains.mjs` (full wizard, including pending states against real DNS) and `qa/e2e_import.mjs`, both in `scripts/test_all.sh`.

## Known issues / follow-ups
- The development-only `dev/dns.json` scripts authoritative answers for `.test` domains in e2e. It is ignored when `FLLARE_ENV=production`.
- DKIM rotation does not re-publish through Cloudflare, because the token is discarded. The admin re-runs one-click instead.
- Not yet tested against a real Gmail or Outlook source mailbox.
- `qa/e2e_mobile.mjs` can fail late at night: a new event defaults to the next day. This is a test-timing issue, not a product bug, and will be fixed separately.

