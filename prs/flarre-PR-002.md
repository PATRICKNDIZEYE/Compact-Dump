# Sign in with Microsoft, Google and company SSO, plus SCIM provisioning

- Repo: DEVSPARK-GLOBAL/flarre
- PR: #2 (https://github.com/DEVSPARK-GLOBAL/flarre/pull/2)
- State: OPEN
- Base ← Head: `feat/domain-onboarding` ← `feat/sso-scim`
- Created: 2026-11-30T22:03:16Z
- Merged: not merged

---

## Summary
People can sign in with Microsoft, Google or their company's identity provider. Companies can provision and remove users automatically with SCIM.

> Stacked on #1 (domain onboarding): SSO is only allowed for domains the workspace has verified. Merge that PR first.

## What changed
**Gateway**
- OIDC sign-in for **Google**, **Microsoft** (multi-tenant `organizations` authority) and a **generic company connector** (Okta, Entra ID, Google Workspace, JumpCloud, Ping…), using the `openidconnect` crate with PKCE, state and nonce.
- Identities are keyed on immutable IDs (Google `sub`, Microsoft `tid`+`oid`, issuer+`sub`), never on the email address. Linking only works for verified workspace domains. Microsoft personal accounts and unverified Google emails are rejected. Microsoft requires the workspace's tenant ID.
- Identifier-first discovery (`/api/v1/auth/discover`): the answer depends only on the domain, so it never reveals whether a user exists.
- "SSO only" per workspace with **break-glass owners**. A just-in-time provisioning switch. An optional "trust the IdP's MFA" setting (otherwise our TOTP second step still applies).
- **SCIM 2.0** (`/scim/v2/Users`, `/Groups`): create, list, filter and patch. Deactivate and delete suspend the mailbox. One bearer token per workspace, stored hashed.
- Every link, unlink, configuration change, SCIM operation and SSO sign-in is written to the audit log.

**Web**
- The sign-in page shows "Continue with Microsoft / Google / <Company>" only for providers that are configured. The password field is hidden when SSO only is on.
- Admin → Security → Single sign-on: providers, a company connector with a live test-connection check, policy, the SCIM token, and linked identities.
- Settings guide SSO users to app passwords for mail apps. Sensitive changes ask for a fresh confirmation with the provider.

## How it was tested
- `services/gateway/tests/sso.rs`: 9 end-to-end tests against a mock IdP that signs real RSA tokens. They cover the happy paths for all three providers, wrong issuer or tenant, personal Microsoft accounts, unverified email, wrong Workspace domain, a foreign signing key, nonce and state replay, a suspended user, SSO only with break-glass, JIT on and off, and unlink.
- e2e: `qa/e2e_sso.mjs`: browser sign-in through the mock company IdP, SSO only, and SCIM create/deactivate ending the session. Cleanup always runs.

## Security notes
- With SSO only on, mailbox passwords are restricted to the gateway's egress address. Production must set `FLLARE_GATEWAY_EGRESS`.
- Pending SSO sign-ins live in memory, so a gateway restart asks people to start again.
- Company connector URLs must be HTTPS on public addresses in production. A DNS-rebinding hardening pass is still to do.

## Needs the founder
Register the Microsoft Entra multi-tenant app (with publisher verification) and the Google Cloud OAuth app (consent screen and brand verification). Then set `FLLARE_OIDC_REDIRECT_BASE` and the client ID and secret variables. Step by step: `deploy/PRODUCTION.md`.

