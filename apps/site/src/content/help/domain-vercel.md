---
id: domain-vercel
title: Vercel DNS
summary: Add {{brand}}'s records for a domain whose DNS is at Vercel.
keywords: vercel, vercel-dns, domains, dns records
category: DNS by registrar
order: 13
updated: 2026-12-03
---
When your domain's nameservers are at Vercel, {{brand}} recognises it and shows these steps in **Admin › Domains**, next to the records to add. Remember that the records go where the nameservers point: if your domain is registered elsewhere but uses Vercel for DNS, edit it at Vercel.

## Steps at Vercel

1. Open **Domains**, then the domain, then **DNS Records**.
2. Add each record. **Name** is empty or `@` for the domain itself.

## Rules for every record

- **Host names are short.** Enter only the part before your domain (`_dmarc`, `autoconfig`), and use the host's form for the domain itself (`@` or empty). If the host adds your domain and you type it too, you get `_dmarc.example.com.example.com`.
- **One SPF record.** If a TXT record starting `v=spf1` already exists, edit it to the merged value {{brand}} shows. See [One SPF record per domain](/help/dns-spf).
- **Copy values with the buttons** in Admin › Domains, so nothing is mistyped.
- **TTL**: automatic or 300 seconds.
- **MX last.** Add everything else first and change MX when you are ready to move. See [Switch your MX](/help/mx-switch).

When you are done, press **Check now** in Admin › Domains. {{brand}} reads your nameservers directly, so changes usually show within minutes. Still missing? See [I added the records but they still show as missing](/help/dns-propagation).
