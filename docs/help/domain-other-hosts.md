---
id: domain-other-hosts
title: Other DNS hosts (Route 53, IONOS, OVHcloud, Hostinger and more)
summary: Short notes for common DNS hosts, and generic steps that work anywhere.
keywords: route53, aws, ionos, ovh, hostinger, gandi, porkbun, digitalocean, vercel, azure, wix, hetzner, dns host
---
Compact recognises your DNS host from your nameservers and shows its steps in Admin › Domains. Notes worth knowing:
- **Amazon Route 53**: wrap TXT values in double quotes. Long DKIM keys must be split into quoted strings of up to 255 characters.
- **IONOS**: may refuse a second TXT record on the same name. Merge SPF into the existing record.
- **OVHcloud**: changes apply after you confirm the zone; allow a few minutes.
- **Hostinger**: if you also use Hostinger hosting, check it is not overriding your DNS.
- **Wix**: add mail records under the advanced DNS section.

Generic steps that work at any host:
1. Sign in where your domain's DNS is hosted (the nameservers are shown in Admin › Domains).
2. Open the DNS or zone editor.
3. Add each record exactly as shown: type, host (name) and value.
4. Leave the TTL on automatic or 300 seconds, save, and come back. Compact re-checks every few minutes.
