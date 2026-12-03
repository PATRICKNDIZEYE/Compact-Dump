---
id: mail-outlook
title: Outlook for Windows and Mac
summary: Add your {{brand}} mailbox to Outlook as an IMAP account, and the password rule that trips people up.
keywords: outlook, windows, mac, microsoft outlook, new outlook, imap, smtp, add account, autodiscover
category: Mail apps
order: 5
updated: 2026-12-03
---
Outlook connects to {{brand}} as an **IMAP** account (incoming) with **SMTP** for sending. It does not use single sign-on for mail, so it always signs in with a password or app password.

## Before you start

- **Your address**: the full email address, for example `you@yourcompany.com`.
- **An app password** if two-step sign-in is on or your workspace uses single sign-on. Create one in **Settings › App passwords** (see [App passwords](/help/app-passwords)). Otherwise use your {{brand}} password.
- **Server names**, only if the app cannot find them itself: your admin can give you the incoming and outgoing server addresses. When your domain has the recommended autoconfig records, many apps fill them in for you.

## Add the account

1. In Outlook, open the option to add an account (in most versions: **Settings** or **File**, then **Add account**).
2. Enter your full email address and continue.
3. If Outlook asks which kind of account it is, choose **IMAP**.
4. Enter the password (an app password if you need one).
5. If Outlook finds the settings through your domain's autodiscover record, it finishes on its own. Otherwise it shows the server fields: fill them in from the table below.

## Server settings

| Setting | Incoming (IMAP) | Outgoing (SMTP) |
|---|---|---|
| Server | the address your admin gives you | the address your admin gives you |
| Port | 993 | 465 |
| Security | SSL/TLS | SSL/TLS |
| User name | full email address | full email address |
| Password | app password (or your {{brand}} password) | same as incoming |

## Troubleshooting

- **Outlook keeps asking for the password**: with two-step sign-in or single sign-on, only an app password works here. Create one in **Settings › App passwords**.
- **Outlook tries to sign in with Microsoft**: your {{brand}} mailbox is not a Microsoft account. Choose IMAP when asked for the account type.
- **Calendar and contacts**: this guide covers mail. See [Calendar and contacts in other apps](/help/calendar-contacts-sync).

More: [Use {{brand}} in mail apps](/help/mail-apps).
