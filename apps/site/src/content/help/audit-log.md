---
id: audit-log
title: The audit log
summary: What the audit log records, how to filter it, and how to export it as CSV.
keywords: audit, audit log, audit trail, compliance, export, csv, who changed, security events, history
category: Admin
order: 3
updated: 2026-12-03
---
**Admin › Audit log** lists every admin and account-security action in your workspace, newest first. Entries can't be edited or deleted, not even by the owner.

## What is recorded

Each entry has the time, the **actor** (who did it), the **event**, the **target** (who or what it affected), the IP address and the **result** (Success, or the reason it failed). Examples:

- **People**: added, deleted, suspended or reactivated a person; reset a password or two-step sign-in; signed someone out everywhere; changed a profile, aliases or storage limit.
- **Groups and shared inboxes**: created, changed, deleted, members changed.
- **Security policy**: two-step rule, password policy, sessions signed out, default storage.
- **People's own security**: password changes, two-step on or off, new recovery codes, a recovery code used, app passwords created or deleted, sessions signed out.
- **Domains**: domains added, checked or removed, setup steps emailed, Cloudflare records written.
- **Single sign-on and SCIM**: SSO sign-ins and refusals, break-glass sign-ins, identities linked or unlinked, SSO settings changed, SCIM token created, replaced or revoked, and people or groups changed by your identity provider.

If {{brand}} staff ever act on your workspace, those actions appear here too, with the actor shown as `operator:` followed by their address.

Passwords are never written to the log.

## Filter

- **Date range**: last 24 hours, 7 days, 30 days, or all time.
- **Actor** and **Target**: type part of an address.
- **Event type**: all events, a group (for example all user events), or one exact event.
- **UTC**: show times in UTC instead of your local time.

Click an entry to see its full details. **Load older events** fetches more.

## Export CSV

**Export CSV** downloads `audit-log.csv` with the columns `time_utc, actor, action, target, result, ip`. It contains the entries currently listed, so set your filters and load older events first if you need a longer period.

## Not in the audit log

Mail apps connect to the mail server directly, so their sign-ins are not listed. Web sign-ins are in **Admin › Security › Sign-in activity**.
