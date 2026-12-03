---
id: dns-propagation
title: I added the records but they still show as missing
summary: How Compact checks DNS, why a record can look missing, and how long to wait.
keywords: propagation, missing, not found, dns not updating, ttl, wait, check now, conflict
---
Compact does not use a cached resolver. It asks your domain's **authoritative nameservers** directly, so it sees changes as soon as your DNS host publishes them, usually within minutes.

If a record stays "missing":
- **Wrong place**: the records must be added where the nameservers point. If your registrar and your DNS host differ, edit at the DNS host.
- **Wrong name**: the host may have added your domain twice (`_dmarc.example.com.example.com`). Use the short form your host expects (`_dmarc`, or `@` for the domain itself).
- **Typo or extra quotes** in the value. Copy with the buttons.
- **"Conflict"** means something else is already published there (for example an old MX or SPF). Replace or merge it.
- **"Unknown"** means the nameservers did not answer; Compact tries again soon.

Press "Check now" after a change. Checks also run every few minutes on their own.
