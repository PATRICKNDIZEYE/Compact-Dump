---
id: domain-ionos
title: IONOS DNS
summary: Add {{brand}}'s records at IONOS, and why SPF must be merged into the existing TXT record.
keywords: ionos, 1and1, 1&1, ui-dns, dns, records
category: DNS by registrar
order: 5
updated: 2026-12-03
---
When your domain's nameservers are at IONOS, {{brand}} recognises it and shows these steps in **Admin › Domains**, next to the records to add. Remember that the records go where the nameservers point: if your domain is registered elsewhere but uses IONOS for DNS, edit it at IONOS.

## Steps at IONOS

1. Open **Domains and SSL**, then the domain's **DNS**.
2. Choose **Add record** and pick the type.
3. Fill **Host name** (leave it empty or use `@` for the domain itself) and the value, then save.

## Watch out for

- IONOS may refuse a second TXT record on the same name. That matters most for SPF: merge {{brand}}'s entry into the existing SPF record instead of adding a new one.

## Rules for every record

- **Host names are short.** Enter only the part before your domain (`_dmarc`, `autoconfig`), and use the host's form for the domain itself (`@` or empty). If the host adds your domain and you type it too, you get `_dmarc.example.com.example.com`.
- **One SPF record.** If a TXT record starting `v=spf1` already exists, edit it to the merged value {{brand}} shows. See [One SPF record per domain](/help/dns-spf).
- **Copy values with the buttons** in Admin › Domains, so nothing is mistyped.
- **TTL**: automatic or 300 seconds.
- **MX last.** Add everything else first and change MX when you are ready to move. See [Switch your MX](/help/mx-switch).

When you are done, press **Check now** in Admin › Domains. {{brand}} reads your nameservers directly, so changes usually show within minutes. Still missing? See [I added the records but they still show as missing](/help/dns-propagation).
