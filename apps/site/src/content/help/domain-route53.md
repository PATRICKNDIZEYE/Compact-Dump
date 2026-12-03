---
id: domain-route53
title: Amazon Route 53
summary: Add {{brand}}'s records in Amazon Route 53, including the quotes TXT values need and splitting long DKIM keys.
keywords: route 53, route53, aws, amazon, awsdns, hosted zone, txt quotes, dkim 255
category: DNS by registrar
order: 6
updated: 2026-12-03
---
When your domain's nameservers are at Amazon Route 53, {{brand}} recognises it and shows these steps in **Admin › Domains**, next to the records to add. Remember that the records go where the nameservers point: if your domain is registered elsewhere but uses Amazon Route 53 for DNS, edit it at Amazon Route 53.

## Steps at Amazon Route 53

1. Open **Hosted zones** and pick the domain.
2. Choose **Create record**. **Record name** is the part before the domain (leave it empty for the domain itself).
3. For TXT values, wrap the value in double quotes. Long keys must be split into quoted strings of up to 255 characters each.

## Watch out for

- Route 53 needs quotes around TXT values. This is the one host where you add quotes; everywhere else, paste values as they are.
- DKIM keys, especially the RSA one, can be longer than 255 characters. Split such a value into several quoted strings in the same record, for example `"first part" "second part"`.

## Rules for every record

- **Host names are short.** Enter only the part before your domain (`_dmarc`, `autoconfig`), and use the host's form for the domain itself (`@` or empty). If the host adds your domain and you type it too, you get `_dmarc.example.com.example.com`.
- **One SPF record.** If a TXT record starting `v=spf1` already exists, edit it to the merged value {{brand}} shows. See [One SPF record per domain](/help/dns-spf).
- **Copy values with the buttons** in Admin › Domains, so nothing is mistyped.
- **TTL**: automatic or 300 seconds.
- **MX last.** Add everything else first and change MX when you are ready to move. See [Switch your MX](/help/mx-switch).

When you are done, press **Check now** in Admin › Domains. {{brand}} reads your nameservers directly, so changes usually show within minutes. Still missing? See [I added the records but they still show as missing](/help/dns-propagation).
