---
id: mx-switch
title: Switch your MX to {{brand}}
summary: When to change the MX record, what happens to mail in transit, and how to roll back.
keywords: mx, switch, cutover, migrate, move mail, incoming mail, go live
category: Your domain
order: 6
updated: 2026-12-03
---
The MX record decides where new mail for your domain is delivered. Change it **last**.

## Steps

1. Add the other records first (ownership, SPF, DKIM, DMARC) and wait until the domain shows **records ready**.
2. Start the import of existing mail (see [Import your mail](/help/import-mail)) so history is copied first.
3. Replace your old MX records with the single MX value {{brand}} shows. Remove the old provider's MX entries.

## Mail in transit

Other servers cache MX for the record's TTL, so for a few hours some mail may still go to the old provider. Keep the old mailboxes until the import has caught up (run a final sync after the switch).

## Rolling back

To roll back, put the old MX values back; nothing in {{brand}} is deleted.
