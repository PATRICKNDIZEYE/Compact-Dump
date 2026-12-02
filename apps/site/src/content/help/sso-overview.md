---
id: sso-overview
title: Single sign-on (SSO) overview
summary: How single sign-on works in {{brand}}, the sign-in policy options, break-glass owners, and what changes for mail apps.
keywords: sso, single sign-on, oidc, identity provider, idp, sso only, break-glass, jit, just-in-time, trust idp mfa
category: Security and sign-in
order: 3
updated: 2026-12-03
---
Single sign-on lets people sign in to {{brand}} with the account they already use for work. Admins set it up in **Admin › Security › Single sign-on**.

## Choose a provider

- **Microsoft**: work and school accounts from your Microsoft Entra tenant. See [Single sign-on with Microsoft Entra ID](/help/sso-entra).
- **Google**: Google Workspace accounts on your Workspace domain. See [Single sign-on with Google](/help/sso-google).
- **Company sign-in (OIDC)**: any OpenID Connect provider, such as Okta, Microsoft Entra, Google Workspace, JumpCloud, Ping or Keycloak. See [Company sign-in with OIDC](/help/sso-oidc).

Single sign-on applies to your workspace's **verified domains** only. People on a domain that isn't proven yet keep password sign-in. If a provider shows "Not set up on this server", [talk to a person](/help/contact-support) at {{brand}}.

## Who can sign in

A person signs in with SSO when the email their provider reports is on a verified workspace domain and they already have a mailbox (added by an admin or by [SCIM provisioning](/help/scim-provisioning)). Once linked, the same identity always opens the same mailbox.

## Sign-in policy

- **Require single sign-on (SSO only)**: password sign-in stops for everyone except the break-glass owners, and mailbox passwords stop working in mail apps; people use app passwords.
- **Break-glass owners**: one to five workspace admins who can still sign in with their password **and** a two-step code if your identity provider is down. You must choose at least one before turning on SSO only. Every such sign-in is written to the audit log.
- **Create accounts on first sign-in**: off by default. When on, a mailbox is created the first time someone from your identity provider signs in.
- **Trust the identity provider's MFA**: skips {{brand}}'s two-step code after single sign-on when the provider reports multi-factor sign-in (or reports no method at all). Turn it on only if your provider enforces MFA.

## What changes for people

- **Mail apps** (Outlook, Apple Mail, Thunderbird, phones) can't use single sign-on. People create an app password in **Settings › Security › App passwords**. See [App passwords](/help/app-passwords).
- There is no password to re-enter for sensitive changes, so creating an app password or turning off two-step sign-in asks them to confirm with the provider again.
- Suspending someone in {{brand}} also ends their SSO sessions. See [Suspend a person](/help/admin-suspend).

## Linked identities

The **Linked identities** list shows which provider identity opens which mailbox. Unlinking one signs that person's SSO sessions out; the next SSO sign-in links again under the usual rules (same work email, mailbox exists).
