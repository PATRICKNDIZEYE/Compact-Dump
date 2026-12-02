---
id: domain-overview
title: Connect your domain
summary: The DNS records {{brand}} needs, what each one does, and what the domain statuses mean.
keywords: domain, dns, records, mx, spf, dkim, dmarc, connect, setup, status, verified, live
category: Your domain
order: 1
updated: 2026-12-03
---
Mail for your domain reaches {{brand}} once a few DNS records are in place. **Admin › Domains** lists them with copy buttons and shows which are found.

## Required records

- **Ownership (TXT)**: proves the domain is yours (not needed when you confirmed an address on the domain at signup). See [Prove you own the domain](/help/domain-verify).
- **MX**: routes incoming mail to {{brand}}. Change it last, when you are ready to switch. See [Switch your MX](/help/mx-switch).
- **SPF (TXT)**: allows {{brand}} to send for your domain. A domain can have only one SPF record. See [One SPF record per domain](/help/dns-spf).
- **DKIM (TXT)**: the public key that signs your outgoing mail.
- **DMARC (TXT)**: tells other servers what to do with mail that fails checks. It starts at `p=none`.

## Recommended records

- **MTA-STS and TLS reporting**: encrypted delivery.
- **Autoconfig/autodiscover and SRV**: mail apps set themselves up.

For every record, its exact name and why it is there, see [Which records and why](/help/dns-records-reference).

## Statuses

**pending** (ownership not proven yet) → **verified** → **records ready** (everything except MX) → **live** (MX points to {{brand}}).

## Checks

{{brand}} checks your domain's authoritative nameservers every few minutes and emails the admin when everything is in place. **Check now** runs a check immediately.

Not sure where to add the records? {{brand}} recognises many DNS hosts; see the guides under **DNS by registrar**, or [Other DNS hosts](/help/domain-other-hosts).
