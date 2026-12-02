---
id: sso-entra
title: Single sign-on with Microsoft Entra ID
summary: Let people sign in with their Microsoft work or school account by pinning your Entra tenant.
keywords: microsoft, entra, entra id, azure ad, azure active directory, office 365, sso, tenant id, sign in with microsoft
category: Security and sign-in
order: 4
updated: 2026-12-03
---
With **Sign in with Microsoft**, people use their Microsoft work or school account to sign in to {{brand}}. Only accounts from the one Entra tenant you enter can sign in, and personal Microsoft accounts are always refused.

## Before you start

- You are an owner or admin of the workspace.
- Your domain is **verified** in **Admin › Domains**. SSO works only for verified domains.
- Each person already has a {{brand}} mailbox with the same work email, or you turn on **Create accounts on first sign-in** (see [Single sign-on overview](/help/sso-overview)).

## Set it up

1. In the Microsoft Entra admin center, open **Overview** and copy the **Tenant ID**.
2. In {{brand}}, open **Admin › Security › Single sign-on**.
3. Under **Sign in with Microsoft or Google**, paste the ID into **Entra tenant ID** and choose **Save**. A tenant is required before Microsoft sign-in can be turned on.
4. Turn on **Sign in with Microsoft**. The status shows **On** when it's usable.
5. Sign out and test with a non-admin account: on the sign-in page, choose the Microsoft button.

If the Microsoft row says "Not set up on this server", [talk to a person](/help/contact-support) at {{brand}}.

## When sign-in is refused

- **Personal account**: only work or school accounts from your tenant are accepted.
- **Different tenant**: the account belongs to another Entra tenant than the one you saved.
- **No mailbox**: the email Microsoft reports must match an existing mailbox on a verified domain, unless accounts are created on first sign-in.

Admins can see refusals in **Admin › Security › Sign-in activity** and in the [audit log](/help/audit-log).

## Next steps

- Provision and deactivate people automatically from Entra: [Automatic provisioning with SCIM](/help/scim-provisioning).
- Require SSO for everyone, with break-glass owners: [Single sign-on overview](/help/sso-overview).
- Tell people that mail apps need an app password: [App passwords](/help/app-passwords).
