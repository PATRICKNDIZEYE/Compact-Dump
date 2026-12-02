---
id: delivery-troubleshooting
title: Mail is not arriving, or lands in spam
summary: A checklist for missing incoming mail and outgoing mail that goes to spam.
keywords: not arriving, missing mail, spam, junk, deliverability, not received, delivery, blocked, rejected
category: Delivery
order: 1
updated: 2026-12-03
---
## Incoming mail is missing

- Is the MX record pointing to {{brand}}? Until it is, mail still goes to your old provider. See [Switch your MX](/help/mx-switch).
- Check Spam and any rules you created (**Settings › Forwarding and rules**).
- Ask the sender for the bounce message they got, if any. See [Bounce messages explained](/help/delivery-bounces).

## Outgoing mail lands in spam

- SPF, DKIM and DMARC must all be in place (**Admin › Domains** shows each one). Missing DKIM is the most common cause.
- Only one SPF record. See [One SPF record per domain](/help/dns-spf).
- New domains build reputation over days. Avoid sending large batches in the first week.
- **Admin › Domains** also shows deliverability monitoring (authentication results) and DMARC reports from receiving servers. See [Deliverability monitoring and DMARC reports](/help/deliverability-monitoring).

## Sending is refused

A workspace whose domain is not verified has a small daily sending limit and, while its claim is unproven, can only send inside the workspace. See [Prove you own the domain](/help/domain-verify).
