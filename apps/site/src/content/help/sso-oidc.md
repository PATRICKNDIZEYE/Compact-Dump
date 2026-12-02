---
id: sso-oidc
title: Company sign-in with OIDC (Okta, Entra, JumpCloud and others)
summary: Connect any OpenID Connect identity provider so people see "Continue with your company" on the sign-in page.
keywords: oidc, openid connect, okta, jumpcloud, ping, keycloak, entra, issuer, client id, client secret, redirect uri, sso
category: Security and sign-in
order: 6
updated: 2026-12-03
---
**Company sign-in (OIDC)** connects {{brand}} to your own identity provider. It works with Okta, Microsoft Entra, Google Workspace, JumpCloud, Ping and Keycloak, and other providers that support OpenID Connect.

## Before you start

- Your domain is **verified** in **Admin › Domains**.
- People already have mailboxes with their work email, or you plan to turn on **Create accounts on first sign-in**.

## 1. Create an app in your identity provider

1. In your provider, create a new **OpenID Connect web application** for {{brand}}.
2. In {{brand}}, open **Admin › Security › Single sign-on** and copy the **Redirect URI** (shown with a copy button).
3. Paste it as the app's sign-in redirect (callback) URL.
4. Note the app's **client ID** and **client secret**, and your provider's **issuer URL**.
5. Assign the people or groups who should be able to sign in.

## 2. Connect it in {{brand}}

Under **Company sign-in (OIDC)** fill in:

| Field | What to enter |
|---|---|
| **Button name** | Shown as "Continue with …" on the sign-in page, for example your company name |
| **Issuer URL** | From your provider, for example `https://acme.okta.com` or `https://login.microsoftonline.com/<tenant>/v2.0`. It must use `https://` |
| **Client ID** | The application (client) ID of the app you created |
| **Client secret** | The app's secret. It is stored sealed and never shown again |
| **Email claim** | Which claim holds the work email. Usually `email`; `preferred_username` or `upn` for some Entra setups |
| **Name claim** | Which claim holds the person's name |

Choose **Test connection** to check that {{brand}} can read your provider's discovery document and keys, then **Save and turn on**.

## Rules {{brand}} applies

- The issuer in each sign-in must match the one in your provider's discovery document.
- Sign-ins where the provider says the email is **not verified** are refused.
- The email must be on a verified workspace domain.

## Next steps

- [Automatic provisioning with SCIM](/help/scim-provisioning)
- Sign-in policy, break-glass owners and MFA: [Single sign-on overview](/help/sso-overview)
