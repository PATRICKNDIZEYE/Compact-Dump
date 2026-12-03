---
id: admin-suspend
title: Suspend a person
summary: Stop someone signing in everywhere without losing their mail, and how to reactivate or remove them.
keywords: suspend, deactivate, disable, offboarding, leaver, lock account, sign out everywhere, reactivate, delete user
category: Admin
order: 2
updated: 2026-12-03
---
Suspending is the safe first step when someone leaves or an account may be compromised. Nothing is deleted.

## Suspend

1. Open **Admin › People** and choose the person.
2. Choose **Suspend** and confirm.

What happens at once:
- They are **signed out everywhere**.
- They **can't sign in** on the web or in mail apps: their password and every app password stop working, including single sign-on.
- **Mail keeps arriving** in their mailbox.

You can't suspend yourself.

## Reactivate

Open the person and choose **Reactivate**. Their sign-in works again, and if your workspace requires two-step sign-in, that rule applies again too.

## Other actions on the person's page

- **Sign out everywhere**: ends every session without blocking sign-in.
- **Reset password**: gives a new temporary password, shown once.
- **Reset two-step sign-in**: for someone who lost their phone and recovery codes.
- **Delete permanently** (under Danger zone): deletes their mailbox and everything in it. Prefer suspending first, so their mail is still there if you need it.

## With SCIM

If your identity provider provisions people, deactivating someone there suspends them here in the same way. See [Automatic provisioning with SCIM](/help/scim-provisioning).

Every suspension and reactivation is recorded in the [audit log](/help/audit-log).
