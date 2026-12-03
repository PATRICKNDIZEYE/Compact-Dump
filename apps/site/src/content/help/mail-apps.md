---
id: mail-apps
title: Use {{brand}} in Apple Mail, Outlook, Thunderbird or on your phone
summary: Connecting a mail app with IMAP and SMTP, and where the settings come from.
keywords: imap, smtp, apple mail, outlook, thunderbird, iphone, android, mail app, client, sync, autoconfig
category: Mail apps
order: 1
updated: 2026-12-03
---
{{brand}} works in any mail app that speaks **IMAP** (incoming) and **SMTP** (outgoing).

## What to enter

- **Username**: your full email address.
- **Password**: an app password if two-step sign-in is on (see [App passwords](/help/app-passwords)); otherwise your {{brand}} password.
- **Servers**: when your domain's recommended autoconfig records are in place, Thunderbird, Outlook and Apple Mail fill in the servers themselves. Otherwise your admin can give you the incoming and outgoing server addresses.

| | Incoming (IMAP) | Outgoing (SMTP) |
|---|---|---|
| Port | 993 | 465 |
| Security | SSL/TLS | SSL/TLS |
| Sign-in | Full email address + password | Same as incoming |

Admins: the server name is the target of the `_imaps._tcp` and `_submissions._tcp` SRV records listed in **Admin › Domains**.

## If the app says the password is wrong

- With two-step sign-in on, your normal password does not work in mail apps. Create an app password in **Settings › App passwords**.
- If your workspace uses single sign-on, you have no mailbox password: mail apps always need an app password.
- Check that the username is the full address.

## Step-by-step guides

- [Apple Mail on a Mac](/help/mail-apple-mail)
- [iPhone and iPad](/help/mail-iphone-ipad)
- [Outlook for Windows and Mac](/help/mail-outlook)
- [Thunderbird](/help/mail-thunderbird)
- [Android](/help/mail-android)

The {{brand}} web app always has every feature; mail apps see the same folders and messages.
