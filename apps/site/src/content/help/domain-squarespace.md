---
id: domain-squarespace
title: Google Domains and Squarespace DNS
summary: Adding {{brand}}'s records for a domain that was at Google Domains and is now managed by Squarespace.
keywords: google domains, squarespace, dns settings, googledomains
category: DNS by registrar
order: 4
updated: 2026-12-03
---
Squarespace took over Google Domains, so you sign in with a Squarespace account.

## Steps

1. Open **Domains**, pick the domain, then **DNS Settings**.
2. Choose **Add Record**. Use `@` in **Host** for the domain itself.
3. Paste the value and save.

## SPF and old records

If there is already an SPF record (a TXT value starting `v=spf1`), edit it to the value {{brand}} shows rather than adding a second one.

Google Workspace records left over from an old setup can stay until you switch MX.
