---
id: domain-digitalocean
title: DigitalOcean DNS
summary: Add {{brand}}'s records for a domain whose DNS is at DigitalOcean.
keywords: digitalocean, networking, domains, dns
category: DNS by registrar
order: 12
updated: 2026-12-03
---
When your domain's nameservers are at DigitalOcean, {{brand}} recognises it and shows these steps in **Admin › Domains**, next to the records to add. Remember that the records go where the nameservers point: if your domain is registered elsewhere but uses DigitalOcean for DNS, edit it at DigitalOcean.

## Steps at DigitalOcean

1. Open **Networking**, then **Domains**, then the domain.
2. Choose the record type, enter the hostname (`@` for the domain itself) and the value, then **Create Record**.

## Rules for every record

- **Host names are short.** Enter only the part before your domain (`_dmarc`, `autoconfig`), and use the host's form for the domain itself (`@` or empty). If the host adds your domain and you type it too, you get `_dmarc.example.com.example.com`.
- **One SPF record.** If a TXT record starting `v=spf1` already exists, edit it to the merged value {{brand}} shows. See [One SPF record per domain](/help/dns-spf).
- **Copy values with the buttons** in Admin › Domains, so nothing is mistyped.
- **TTL**: automatic or 300 seconds.
- **MX last.** Add everything else first and change MX when you are ready to move. See [Switch your MX](/help/mx-switch).

When you are done, press **Check now** in Admin › Domains. {{brand}} reads your nameservers directly, so changes usually show within minutes. Still missing? See [I added the records but they still show as missing](/help/dns-propagation).
