---
id: domain-verify
title: Prove you own the domain
summary: The ownership TXT record, where to add it, and how long the check takes.
keywords: verify, ownership, txt, prove, proof, claim, verification record, pending
---
The ownership record is a TXT record on a special host name of your domain, with a value that starts with Compact's prefix and a unique token. Admin › Domains shows the exact host and value with copy buttons.

Add it at the company that hosts your domain's DNS (often the registrar). Then press "Check now" or wait a few minutes: Compact asks your domain's own nameservers directly, so most hosts show the record within minutes.

If it still says "missing":
- Make sure you added it as **TXT**, on the host shown (not on the bare domain).
- Some hosts add your domain to the name automatically. If you typed the full name, it may have become `name.yourdomain.com.yourdomain.com`.
- Paste the value exactly, without extra spaces or quotes (Route 53 is the exception: it needs quotes).
