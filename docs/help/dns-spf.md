---
id: dns-spf
title: SPF: one record per domain
summary: Why a domain may have only one SPF record, how to merge Compact into it, and the 10-lookup limit.
keywords: spf, v=spf1, include, merge, two spf records, lookup limit, permerror, softfail
---
SPF lists the servers allowed to send mail for your domain. A domain may have **only one** TXT record that starts with `v=spf1`. Two records make SPF fail for every message.

If you already have one (for example from your old provider or a newsletter tool), edit it: Compact shows a merged value that keeps your existing entries and adds Compact's. While you still use the old provider for some mail, keep its entry until you switch.

SPF allows at most 10 DNS lookups (each `include:`, `a`, `mx` counts). Compact shows the count; if it is over 10, remove entries for services you no longer use.

End the record with `~all` while moving, and tighten later if you wish.
