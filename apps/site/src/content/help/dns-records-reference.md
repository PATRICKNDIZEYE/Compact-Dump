---
id: dns-records-reference
title: Which records and why
summary: Every DNS record {{brand}} asks for, its host name, what it does, and how the checks and statuses work.
keywords: dns, records, reference, txt, mx, spf, dkim, dmarc, mta-sts, tls-rpt, autoconfig, autodiscover, srv, status, conflict
category: Your domain
order: 3
updated: 2026-12-03
---
**Admin › Domains** shows the exact records for your domain, with copy buttons. This page explains what each one is for. Always copy the values from Admin › Domains; the examples below only show the shape.

## Required

| Record | Type | Host | What it does |
|---|---|---|---|
| Ownership | TXT | `_{{key}}-verify` | Proves you control the domain. The value is `{{key}}-verification=` followed by a unique token. Not needed when you confirmed an address on the domain at signup. |
| Receive mail | MX | `@` (the domain itself) | Routes incoming mail to {{brand}}. Add it last; see [Switch your MX](/help/mx-switch). |
| SPF | TXT | `@` | Authorises {{brand}} to send for the domain. If you already have an SPF record, {{brand}} shows a merged value: never add a second one. See [One SPF record per domain](/help/dns-spf). |
| DKIM | TXT | `<selector>._domainkey` | Public keys that sign your outgoing mail. Each domain gets two keys, one **Ed25519** and one **RSA**, so you add two DKIM records. |
| DMARC | TXT | `_dmarc` | Tells other servers what to do with mail that fails checks. It starts at `p=none` (report only) with `rua` pointing to a `dmarc@` report mailbox that {{brand}} creates on your domain. |

## Recommended

| Record | Type | Host | What it does |
|---|---|---|---|
| MTA-STS policy | TXT | `_mta-sts` | Asks other servers to use encrypted delivery. It starts in testing mode. |
| MTA-STS host | CNAME | `mta-sts` | Where the MTA-STS policy file is served. |
| TLS reporting | TXT | `_smtp._tls` | Lets you receive reports about failed encrypted deliveries. |
| Autoconfig / autodiscover | CNAME | `autoconfig`, `autodiscover` | Mail apps such as Thunderbird, Outlook and Apple Mail set themselves up. |
| SRV | SRV | for example `_imaps._tcp`, `_submissions._tcp` | Mail and calendar apps find the right server. |

On Cloudflare, every mail record must be **DNS only** (grey cloud). See [Cloudflare DNS](/help/domain-cloudflare).

## Record statuses

- **ok**: the record is published as expected.
- **missing**: nothing is published there yet.
- **conflict**: something else is already published where {{brand}}'s record belongs, for example an old MX or SPF. Replace or merge it.
- **unknown**: the nameservers did not answer; {{brand}} tries again soon.

## Domain statuses

**pending** (ownership not proven) → **verified** → **records ready** (everything except MX) → **live** (MX points to {{brand}}).

## How checks work

{{brand}} asks your domain's **authoritative nameservers** directly, not a cached resolver, and a value counts only when every answering nameserver has it. Checks run every few minutes at first and less often (hourly) after the first day; **Check now** runs one immediately. The admin gets one email when the records are ready, and one when mail arrives.

Something stays missing? See [I added the records but they still show as missing](/help/dns-propagation).
