---
id: delivery-bounces
title: Bounce messages explained
summary: What common bounce codes mean and what to do about each.
keywords: bounce, undeliverable, mailer-daemon, 550, 554, 552, 421, 451, rejected, mailbox full, user unknown
category: Delivery
order: 2
updated: 2026-12-03
---
A bounce is a message telling you delivery failed. The three-digit code says why:

| Code | Meaning | What to do |
|---|---|---|
| **550 / 5.1.1** user unknown | The address does not exist. | Check the spelling. |
| **552 / 5.2.2** mailbox full | The recipient's mailbox is full. | They need to free space. |
| **550 / 5.7.x** policy or authentication | The receiving server rejected the message, often because SPF, DKIM or DMARC failed. | Check **Admin › Domains**. |
| **554** rejected as spam | Content or reputation. | Avoid link shorteners and large attachments to new contacts. |
| **421 / 451** temporary | The server asked us to try later. | Nothing: {{brand}} retries automatically for several days; you only get a bounce if it keeps failing. |

If many people bounce at once, tell support and include one bounce message. See [Talk to a person](/help/contact-support).
