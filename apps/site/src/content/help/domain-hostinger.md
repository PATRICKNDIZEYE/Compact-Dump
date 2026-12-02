---
id: domain-hostinger
title: Hostinger DNS
summary: Add {{brand}}'s records in Hostinger's hPanel, and the hosting setting to check.
keywords: hostinger, hpanel, dns-parking, dns records
category: DNS by registrar
order: 8
updated: 2026-12-03
---
When your domain's nameservers are at Hostinger, {{brand}} recognises it and shows these steps in **Admin › Domains**, next to the records to add. Remember that the records go where the nameservers point: if your domain is registered elsewhere but uses Hostinger for DNS, edit it at Hostinger.

## Steps at Hostinger

1. Open **Domains**, then **DNS / Nameservers**, then **DNS records**.
2. Fill **Type**, **Name** (`@` for the domain itself) and the value, then choose **Add record**.

## Watch out for

- Hostinger's default DNS is `dns-parking.com`. If you use Hostinger hosting, check it is not overriding your DNS.

## Rules for every record

- **Host names are short.** Enter only the part before your domain (`_dmarc`, `autoconfig`), and use the host's form for the domain itself (`@` or empty). If the host adds your domain and you type it too, you get `_dmarc.example.com.example.com`.
- **One SPF record.** If a TXT record starting `v=spf1` already exists, edit it to the merged value {{brand}} shows. See [One SPF record per domain](/help/dns-spf).
- **Copy values with the buttons** in Admin › Domains, so nothing is mistyped.
- **TTL**: automatic or 300 seconds.
- **MX last.** Add everything else first and change MX when you are ready to move. See [Switch your MX](/help/mx-switch).

When you are done, press **Check now** in Admin › Domains. {{brand}} reads your nameservers directly, so changes usually show within minutes. Still missing? See [I added the records but they still show as missing](/help/dns-propagation).
