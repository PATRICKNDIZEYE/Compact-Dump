---
id: app-passwords
title: App passwords
summary: What app passwords are, how to create and revoke one, and when you need them.
keywords: app password, application password, mail app, imap password, two-step, revoke, thunderbird, outlook
category: Mail apps
order: 2
updated: 2026-12-03
---
An app password lets one mail app sign in without your main password. You need one when two-step sign-in is on, because a mail app cannot ask for your code. If your workspace uses single sign-on, mail apps always need one.

## Create one

1. Go to **Settings › App passwords** and choose **Create**.
2. Give it a name, for example "Phone".
3. Copy the password and paste it into the app instead of your normal password.

It is shown only once.

If you signed in with single sign-on, {{brand}} may ask you to confirm with your company account first ("Confirm with …"), because there is no password to re-enter.

## Revoke one

Revoke an app password when you stop using the app or lose the device; that app stops syncing at once. Other apps keep working.

## When app passwords are locked

In a workspace whose domain is not proven yet, app passwords stay locked until the domain is proven. See [Prove you own the domain](/help/domain-verify).
