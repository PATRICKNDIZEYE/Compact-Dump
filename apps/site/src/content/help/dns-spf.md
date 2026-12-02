---
id: dns-spf
title: One SPF record per domain
summary: Why a domain may have only one SPF record, how to merge {{brand}} into it, and the 10-lookup limit.
keywords: spf, v=spf1, include, merge, two spf records, lookup limit, permerror, softfail
category: Your domain
order: 4
updated: 2026-12-03
---
SPF lists the servers allowed to send mail for your domain. A domain may have **only one** TXT record that starts with `v=spf1`. Two records make SPF fail for every message.

## If you already have an SPF record

You may have one from your old provider or a newsletter tool. Edit it instead of adding another: {{brand}} shows a merged value that keeps your existing entries and adds {{brand}}'s.

While you still use the old provider for some mail, keep its entry until you switch.

## The 10-lookup limit

SPF allows at most 10 DNS lookups (each `include:`, `a`, `mx` counts). {{brand}} shows the count; if it is over 10, remove entries for services you no longer use.

## Ending the record

End the record with `~all` while moving, and tighten later if you wish.
