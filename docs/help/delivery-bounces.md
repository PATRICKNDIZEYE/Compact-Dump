---
id: delivery-bounces
title: Bounce messages explained
summary: What common bounce codes mean and what to do about each.
keywords: bounce, undeliverable, mailer-daemon, 550, 554, 552, 421, 451, rejected, mailbox full, user unknown
---
A bounce is a message telling you delivery failed. The three-digit code says why:

- **550 / 5.1.1 user unknown**: the address does not exist. Check the spelling.
- **552 / 5.2.2 mailbox full**: the recipient's mailbox is full; they need to free space.
- **550 / 5.7.x policy or authentication**: the receiving server rejected the message, often because SPF, DKIM or DMARC failed. Check Admin › Domains.
- **554 rejected as spam**: content or reputation. Avoid link shorteners and large attachments to new contacts.
- **421 / 451 temporary**: the server asked us to try later. Compact retries automatically for several days; you only get a bounce if it keeps failing.

If many people bounce at once, tell support and include one bounce message.
