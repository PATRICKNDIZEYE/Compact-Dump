---
id: domain-cloudflare
title: Cloudflare DNS
summary: Add Compact's records on Cloudflare by hand or with an API token, and why mail records must be DNS only.
keywords: cloudflare, orange cloud, grey cloud, proxy, dns only, api token, one click
---
If your domain uses Cloudflare's nameservers, you have two options.

**Let Compact add the records.** In Admin › Domains, paste a Cloudflare API token limited to editing DNS for that zone. Compact checks the token, shows exactly what it will add, and writes the records. The token is used once and not stored.

**Add them by hand.** In the Cloudflare dashboard: open the domain, then DNS, then Records. Add each record with its type, Name and Content.

Important: set **Proxy status to DNS only (grey cloud)** on every mail record. Mail host names behind the orange cloud break mail apps and MTA-STS. Compact warns you when it sees a proxied mail record.
