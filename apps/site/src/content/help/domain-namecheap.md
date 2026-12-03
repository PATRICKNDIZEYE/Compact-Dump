---
id: domain-namecheap
title: Namecheap DNS
summary: Where to add {{brand}}'s records in Namecheap and the nameserver setting that must be right.
keywords: namecheap, advanced dns, basicdns, registrar-servers, records
category: DNS by registrar
order: 3
updated: 2026-12-03
---
## Steps

1. Open **Domain List**, then **Manage** next to the domain, then **Advanced DNS**.
2. Choose **Add New Record**. **Host** is the part before the domain; use `@` for the domain itself.
3. Paste the value and leave TTL on **Automatic**. Namecheap shows TXT values without quotes; paste them as they are.

## Check the nameservers

Check the **Nameservers** setting on the domain's main page: it must say **Namecheap BasicDNS** or **PremiumDNS**. If it points elsewhere, edits in Advanced DNS have no effect; add the records where the nameservers point instead.
