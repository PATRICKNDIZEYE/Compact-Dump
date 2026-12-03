---
id: mail-iphone-ipad
title: iPhone and iPad
summary: Add your {{brand}} mailbox to the Mail app on iPhone or iPad with IMAP and SMTP.
keywords: iphone, ipad, ios, ipados, apple, mail app, imap, smtp, add account, phone
category: Mail apps
order: 4
updated: 2026-12-03
---
The built-in Mail app on iPhone and iPad connects to {{brand}} with IMAP and SMTP. You can also open the {{brand}} web app in Safari at any time; it has every feature.

## Before you start

- **Your address**: the full email address, for example `you@yourcompany.com`.
- **An app password** if two-step sign-in is on or your workspace uses single sign-on. Create one in **Settings › App passwords** (see [App passwords](/help/app-passwords)). Otherwise use your {{brand}} password.
- **Server names**, only if the app cannot find them itself: your admin can give you the incoming and outgoing server addresses. When your domain has the recommended autoconfig records, many apps fill them in for you.

Tip: create a separate app password for each device, named for example "iPhone", so you can revoke just that one if the phone is lost.

## Add the account

1. Open **Settings**, then **Mail**, then **Accounts** (on recent versions: **Settings › Apps › Mail › Mail Accounts**).
2. Tap **Add Account**, then **Other**, then **Add Mail Account**.
3. Enter your name, full email address, the password (an app password if you need one) and a description, then tap **Next**.
4. If asked, choose **IMAP** and fill in the incoming and outgoing servers (below), then tap **Next** and **Save**.

## Server settings

| Setting | Incoming (IMAP) | Outgoing (SMTP) |
|---|---|---|
| Server | the address your admin gives you | the address your admin gives you |
| Port | 993 | 465 |
| Security | SSL/TLS | SSL/TLS |
| User name | full email address | full email address |
| Password | app password (or your {{brand}} password) | same as incoming |

If the device cannot connect on port 465, open the account's **Outgoing Mail Server** settings and check that **Use SSL** is on and the port is 465.

## Troubleshooting

- **Password rejected**: with two-step sign-in or single sign-on, use an app password, not your normal password.
- **Lost the device**: sign in on the web and revoke its app password in **Settings › App passwords**. The device stops syncing at once; other apps keep working.

More: [Use {{brand}} in mail apps](/help/mail-apps).
