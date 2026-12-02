---
id: mail-apple-mail
title: Apple Mail on a Mac
summary: Add your {{brand}} mailbox to Apple Mail on macOS with IMAP and SMTP, and what to do if it cannot find the servers.
keywords: apple mail, mac, macos, mail app, imap, smtp, add account, other mail account
category: Mail apps
order: 3
updated: 2026-12-03
---
Apple Mail connects to {{brand}} with IMAP for incoming mail and SMTP for sending. Your folders, read state and sent mail stay in sync with the web app.

## Before you start

- **Your address**: the full email address, for example `you@yourcompany.com`.
- **An app password** if two-step sign-in is on or your workspace uses single sign-on. Create one in **Settings › App passwords** (see [App passwords](/help/app-passwords)). Otherwise use your {{brand}} password.
- **Server names**, only if the app cannot find them itself: your admin can give you the incoming and outgoing server addresses. When your domain has the recommended autoconfig records, many apps fill them in for you.

## Add the account

1. Open **Mail**, then choose **Mail › Add Account…** in the menu bar.
2. Choose **Other Mail Account…** and continue.
3. Enter your name, your full email address and the password (an app password if you need one), then **Sign In**.
4. If Mail finds the settings, choose what to sync (Mail, and any other apps it offers) and you are done.

## If Mail asks for the servers

Mail shows extra fields when it cannot find the settings itself. Choose **IMAP** as the account type and enter:

| Setting | Incoming (IMAP) | Outgoing (SMTP) |
|---|---|---|
| Server | the address your admin gives you | the address your admin gives you |
| Port | 993 | 465 |
| Security | SSL/TLS | SSL/TLS |
| User name | full email address | full email address |
| Password | app password (or your {{brand}} password) | same as incoming |

## Troubleshooting

- **"Unable to verify account name or password"**: with two-step sign-in or single sign-on, your normal password does not work here. Create an app password and use it instead.
- **Mail stops syncing after you changed something in Settings**: a revoked app password stops that app at once. Create a new one and update the account in Mail's settings.
- **Calendar and contacts**: this guide covers mail. See [Calendar and contacts in other apps](/help/calendar-contacts-sync).

More: [Use {{brand}} in mail apps](/help/mail-apps).
