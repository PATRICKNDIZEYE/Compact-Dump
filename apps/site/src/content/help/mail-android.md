---
id: mail-android
title: Android
summary: Add your {{brand}} mailbox to an Android mail app that supports IMAP, such as Gmail's "Other" account type.
keywords: android, phone, gmail app, imap, smtp, mail app, samsung email, add account
category: Mail apps
order: 7
updated: 2026-12-03
---
On Android, use any mail app that supports **IMAP** accounts. The Gmail app does, through its "Other" account type, and so do most manufacturers' email apps. You can also open the {{brand}} web app in your browser at any time; it has every feature.

## Before you start

- **Your address**: the full email address, for example `you@yourcompany.com`.
- **An app password** if two-step sign-in is on or your workspace uses single sign-on. Create one in **Settings › App passwords** (see [App passwords](/help/app-passwords)). Otherwise use your {{brand}} password.
- **Server names**, only if the app cannot find them itself: your admin can give you the incoming and outgoing server addresses. When your domain has the recommended autoconfig records, many apps fill them in for you.

## Add the account (Gmail app)

1. Open the Gmail app, tap your profile picture, then **Add another account**.
2. Choose **Other**.
3. Enter your full email address and choose **Manual setup** if offered.
4. Choose **Personal (IMAP)** as the account type.
5. Enter the password (an app password if you need one).
6. Fill in the incoming and outgoing server settings below when asked.

Other apps follow the same pattern: add an account, choose **IMAP** or "Other", then enter the settings.

## Server settings

| Setting | Incoming (IMAP) | Outgoing (SMTP) |
|---|---|---|
| Server | the address your admin gives you | the address your admin gives you |
| Port | 993 | 465 |
| Security | SSL/TLS | SSL/TLS |
| User name | full email address | full email address |
| Password | app password (or your {{brand}} password) | same as incoming |

## Troubleshooting

- **Authentication failed**: with two-step sign-in or single sign-on, use an app password.
- **Do not choose POP3**: IMAP keeps your folders and read state in sync with the web app and your other devices.
- **Lost the phone**: revoke its app password in **Settings › App passwords** from the web.

More: [Use {{brand}} in mail apps](/help/mail-apps).
