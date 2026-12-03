---
id: domain-other-hosts
title: Other DNS hosts
summary: Short notes for common DNS hosts, and generic steps that work anywhere.
keywords: route53, aws, ionos, ovh, hostinger, gandi, porkbun, digitalocean, vercel, azure, wix, hetzner, dns host
category: DNS by registrar
order: 99
updated: 2026-12-03
---
{{brand}} recognises your DNS host from your nameservers and shows its steps in **Admin › Domains**.

## Notes worth knowing

- **Amazon Route 53**: wrap TXT values in double quotes. Long DKIM keys must be split into quoted strings of up to 255 characters. See [Amazon Route 53](/help/domain-route53).
- **IONOS**: may refuse a second TXT record on the same name. Merge SPF into the existing record. See [IONOS](/help/domain-ionos).
- **OVHcloud**: changes apply after you confirm the zone; allow a few minutes. See [OVHcloud](/help/domain-ovh).
- **Hostinger**: if you also use Hostinger hosting, check it is not overriding your DNS. See [Hostinger](/help/domain-hostinger).
- **Wix**: add mail records under the advanced DNS section. See [Wix](/help/domain-wix).

## Generic steps that work at any host

1. Sign in where your domain's DNS is hosted (the nameservers are shown in **Admin › Domains**).
2. Open the DNS or zone editor.
3. Add each record exactly as shown: type, host (name) and value.
4. Leave the TTL on automatic or 300 seconds, save, and come back. {{brand}} re-checks every few minutes.

Not comfortable editing DNS yourself? **Send these steps to your IT person** in Admin › Domains emails the records to up to three addresses, with an optional note.
