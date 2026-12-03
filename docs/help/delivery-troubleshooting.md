---
id: delivery-troubleshooting
title: Mail is not arriving, or lands in spam
summary: A checklist for missing incoming mail and outgoing mail that goes to spam.
keywords: not arriving, missing mail, spam, junk, deliverability, not received, delivery, blocked, rejected
---
**Incoming mail is missing**
- Is the MX record pointing to Compact? Until it is, mail still goes to your old provider.
- Check Spam and any rules you created (Settings › Forwarding and rules).
- Ask the sender for the bounce message they got, if any (see "Bounce messages").

**Outgoing mail lands in spam**
- SPF, DKIM and DMARC must all be in place (Admin › Domains shows each one). Missing DKIM is the most common cause.
- Only one SPF record (see "SPF: one record per domain").
- New domains build reputation over days. Avoid sending large batches in the first week.
- Admin › Deliverability shows authentication results and DMARC reports from receiving servers.

**Sending is refused**
- A workspace whose domain is not verified has a small daily sending limit and, while its claim is unproven, can only send inside the workspace.
