---
id: domain-overview
title: Connect your domain
summary: The DNS records Compact needs, what each one does, and what the domain statuses mean.
keywords: domain, dns, records, mx, spf, dkim, dmarc, connect, setup, status, verified, live
---
Mail for your domain reaches Compact once a few DNS records are in place. Admin › Domains lists them with copy buttons and shows which are found.

Required records:
- **Ownership (TXT)**: proves the domain is yours (not needed when you confirmed an address on the domain at signup).
- **MX**: routes incoming mail to Compact. Change it last, when you are ready to switch (see "Switch your MX").
- **SPF (TXT)**: allows Compact to send for your domain. A domain can have only one SPF record.
- **DKIM (TXT)**: the public key that signs your outgoing mail.
- **DMARC (TXT)**: tells other servers what to do with mail that fails checks. It starts at `p=none`.

Recommended: MTA-STS and TLS reporting (encrypted delivery), autoconfig/autodiscover and SRV (mail apps set themselves up).

Statuses: **pending** (ownership not proven yet) → **verified** → **records ready** (everything except MX) → **live** (MX points to Compact).

Compact checks your domain's authoritative nameservers every few minutes and emails the admin when everything is in place. "Check now" runs a check immediately.
