---
id: domain-godaddy
title: GoDaddy DNS
summary: Where to add Compact's records in GoDaddy and the host-name rule that trips people up.
keywords: godaddy, domaincontrol, secureserver, dns, records, @
---
1. Sign in to GoDaddy and open My Products, then DNS next to the domain.
2. Choose Add New Record and pick the type.
3. In Name, enter only the part before your domain. Use `@` for the domain itself. GoDaddy adds the domain for you, so do not type the full name.
4. Paste the value and save.

GoDaddy often has an SPF record already. Edit that one to the value Compact shows instead of adding a second SPF record.
