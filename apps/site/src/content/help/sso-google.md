---
id: sso-google
title: Single sign-on with Google
summary: Let people sign in with their Google Workspace account; personal Gmail accounts are always refused.
keywords: google, google workspace, gsuite, sso, sign in with google, hosted domain, hd
category: Security and sign-in
order: 5
updated: 2026-12-03
---
With **Sign in with Google**, people use their Google Workspace account to sign in to {{brand}}. Only accounts with a verified email on your Google Workspace domain can sign in, and personal Gmail accounts are always refused.

## Before you start

- You are an owner or admin of the workspace.
- Your domain is **verified** in **Admin › Domains**. SSO works only for verified domains.
- Each person already has a {{brand}} mailbox with the same work email, or you turn on **Create accounts on first sign-in** (see [Single sign-on overview](/help/sso-overview)).

## Set it up

1. Open **Admin › Security › Single sign-on**.
2. Under **Sign in with Microsoft or Google**, check **Google Workspace domain**. Leave it empty if your Google Workspace primary domain is the same as your {{brand}} domain; otherwise enter it and choose **Save**.
3. Turn on **Sign in with Google**. The status shows **On** when it's usable.
4. Sign out and test with a non-admin account: on the sign-in page, choose the Google button.

If the Google row says "Not set up on this server", [talk to a person](/help/contact-support) at {{brand}}.

## When sign-in is refused

- **Personal Gmail**: not accepted.
- **Different Workspace domain**: the account's Google Workspace domain must match the one saved here.
- **Unverified email** at Google, or **no mailbox** in {{brand}} with that email.

Admins can see refusals in **Admin › Security › Sign-in activity** and in the [audit log](/help/audit-log).

## Moving from Google?

Signing in with Google is separate from moving your mail. See [Move from Google Workspace](/help/move-from-google).
