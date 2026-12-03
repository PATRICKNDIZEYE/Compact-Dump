---
id: mail-thunderbird
title: Thunderbird
summary: Add your {{brand}} mailbox to Thunderbird, which can find the settings from your domain's autoconfig record.
keywords: thunderbird, mozilla, imap, smtp, autoconfig, existing email account, manual configuration
category: Mail apps
order: 6
updated: 2026-12-03
---
Thunderbird connects to {{brand}} with IMAP and SMTP. When your domain has the recommended **autoconfig** record, Thunderbird finds the servers by itself.

## Before you start

- **Your address**: the full email address, for example `you@yourcompany.com`.
- **An app password** if two-step sign-in is on or your workspace uses single sign-on. Create one in **Settings › App passwords** (see [App passwords](/help/app-passwords)). Otherwise use your {{brand}} password.
- **Server names**, only if the app cannot find them itself: your admin can give you the incoming and outgoing server addresses. When your domain has the recommended autoconfig records, many apps fill them in for you.

## Add the account

1. In Thunderbird, choose to add an **existing email account** (from the account setup screen, or the menu: **New › Existing Mail Account…**).
2. Enter your name, full email address and the password (an app password if you need one).
3. Choose **Continue**. Thunderbird looks up the settings.
4. Check that it chose **IMAP** (not POP3), then choose **Done**.

## If it cannot find the settings

Choose **Configure manually** and enter:

| Setting | Incoming (IMAP) | Outgoing (SMTP) |
|---|---|---|
| Server | the address your admin gives you | the address your admin gives you |
| Port | 993 | 465 |
| Security | SSL/TLS | SSL/TLS |
| User name | full email address | full email address |
| Password | app password (or your {{brand}} password) | same as incoming |

Use **Normal password** as the authentication method, then **Re-test** and **Done**.

## Troubleshooting

- **Login failed**: with two-step sign-in or single sign-on, use an app password.
- **Thunderbird found the wrong server**: your domain's autoconfig record may be missing or pointing elsewhere. Ask your admin to check **Admin › Domains** (recommended records), and use manual configuration meanwhile.

More: [Use {{brand}} in mail apps](/help/mail-apps).
