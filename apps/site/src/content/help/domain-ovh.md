---
id: domain-ovh
title: OVHcloud DNS
summary: Add {{brand}}'s records in the OVHcloud DNS zone, and how long changes take to apply.
keywords: ovh, ovhcloud, anycast, dns zone, records
category: DNS by registrar
order: 7
updated: 2026-12-03
---
When your domain's nameservers are at OVHcloud, {{brand}} recognises it and shows these steps in **Admin › Domains**, next to the records to add. Remember that the records go where the nameservers point: if your domain is registered elsewhere but uses OVHcloud for DNS, edit it at OVHcloud.

## Steps at OVHcloud

1. Open **Web Cloud**, then **Domain names**, then the **DNS zone** tab.
2. Choose **Add an entry** and pick the type.
3. Fill the sub-domain (leave it empty for the domain itself) and the target, then confirm.

## Watch out for

- OVHcloud applies zone changes after you confirm; allow a few minutes before pressing Check now.

## Rules for every record

- **Host names are short.** Enter only the part before your domain (`_dmarc`, `autoconfig`), and use the host's form for the domain itself (`@` or empty). If the host adds your domain and you type it too, you get `_dmarc.example.com.example.com`.
- **One SPF record.** If a TXT record starting `v=spf1` already exists, edit it to the merged value {{brand}} shows. See [One SPF record per domain](/help/dns-spf).
- **Copy values with the buttons** in Admin › Domains, so nothing is mistyped.
- **TTL**: automatic or 300 seconds.
- **MX last.** Add everything else first and change MX when you are ready to move. See [Switch your MX](/help/mx-switch).

When you are done, press **Check now** in Admin › Domains. {{brand}} reads your nameservers directly, so changes usually show within minutes. Still missing? See [I added the records but they still show as missing](/help/dns-propagation).
