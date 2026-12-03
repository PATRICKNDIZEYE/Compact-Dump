---
id: deliverability-monitoring
title: Deliverability monitoring and DMARC reports
summary: The scheduled checks on MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT and PTR, and how to collect and read DMARC reports.
keywords: deliverability, monitoring, dmarc reports, rua, aggregate reports, spf, dkim, ptr, mta-sts, tls-rpt, spoofing, who sends as us
category: Delivery
order: 3
updated: 2026-12-03
---
Two panels in **Admin › Domains** help you keep mail out of spam: **Deliverability monitoring** and **DMARC reports**.

## Deliverability monitoring

{{brand}} checks your domain on a schedule (the panel shows when it last checked and how often) and keeps a history. **Check now** runs a check at once.

| Check | Required? |
|---|---|
| Mail routing (MX) | Required |
| SPF | Required |
| DKIM | Required |
| DMARC | Required |
| MTA-STS | Recommended |
| TLS reporting | Recommended |
| Reverse DNS (PTR) of the mail server | Recommended |

Each check shows **Passing**, **Needs a look**, **Failing** or **Not checked**, what was found, a bar for each recent check, and since when it has had that status.

- **Used to pass** marks a check that was passing and now isn't. These also show on **Admin › Overview**, so a broken record doesn't go unnoticed.
- **Recent changes** lists when a check changed status.

If something fails, compare the record with **Admin › Domains** and see [Which records and why](/help/dns-records-reference).

## DMARC reports

Mail providers send a daily summary of the mail they received in your domain's name, and whether it passed. Collecting them shows who really sends as you, and when someone is faking your address.

1. In the **DMARC reports** panel, choose **Start collecting reports**. {{brand}} uses a `dmarc@` mailbox on your domain and reads the reports sent to it.
2. Make sure your DMARC record has `rua=mailto:` that address. The DMARC record {{brand}} gives you already includes it; if you keep your own DMARC record, add the tag (use **Copy rua tag**).
3. Wait. Providers such as Google and Microsoft send their first report within a day or two. **Fetch now** reads the mailbox at once.

## Reading the reports

The summary shows how many messages were reported, from how many sending addresses, and what share passed DMARC. For each sending address you see messages, passed, failed, SPF pass, DKIM pass and a result: **Pass**, **Partly failing** or **Fail**.

- A sending address you recognise (a newsletter tool, your CRM) that **fails**: add it to SPF and set up DKIM for it.
- An address you don't recognise that fails: someone may be faking your address. Your DMARC record starts at `p=none` (report only); once only your own services send as you and they pass, you can tighten the policy.

**Stop collecting** stops reading the mailbox and deletes the summaries. The mailbox itself stays; remove it from People if you no longer need it.
