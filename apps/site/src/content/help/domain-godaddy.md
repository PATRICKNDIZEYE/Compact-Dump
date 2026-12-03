---
id: domain-godaddy
title: GoDaddy DNS
summary: Where to add {{brand}}'s records in GoDaddy and the host-name rule that trips people up.
keywords: godaddy, domaincontrol, secureserver, dns, records, @
category: DNS by registrar
order: 2
updated: 2026-12-03
---
## Steps

1. Sign in to GoDaddy and open **My Products**, then **DNS** next to the domain.
2. Choose **Add New Record** and pick the type.
3. In **Name**, enter only the part before your domain. Use `@` for the domain itself. GoDaddy adds the domain for you, so do not type the full name.
4. Paste the value and save.

## SPF

GoDaddy often has an SPF record already. Edit that one to the value {{brand}} shows instead of adding a second SPF record. See [One SPF record per domain](/help/dns-spf).
