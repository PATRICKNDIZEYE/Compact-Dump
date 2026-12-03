# Fllare: "Sign in with Microsoft / Google / your company SSO" (research, 30 Nov 2026)

Scope: gateway (Rust axum, cookie sessions, TOTP) in front of Stalwart 1.2.1. Question: what is the most efficient way to let people sign in with the identity they already have?

Evidence labels: **[doc]** = read on the cited page; **[3rd]** = third-party or competitor article, verify before budgeting; **[unverified]** = not confirmed in this research.

---

## 1. Top findings

1. **Stalwart does not federate sign-in; it only validates tokens.** Its OIDC directory makes Stalwart a *resource server*: users sign in at the provider, clients present that provider's access token over OAUTHBEARER/XOAUTH2, and Stalwart "does not broker sign-ins" ([OIDC directory](https://stalw.art/docs/auth/directories/oidc)). So "Sign in with Microsoft/Google" for Fllare's web app must live in **our gateway**, not in Stalwart.
2. **Mail clients will not work with a federated login, so app passwords are the answer for years.** Stalwart's own docs: apps that support neither OAUTHBEARER nor XOAUTH2 sign in with a password, and once 2FA is on, a normal password fails on IMAP/POP3/SMTP, so "such apps must use an app password" ([OAuth for mail clients](https://stalw.art/docs/auth/oauth/mail-clients)). For external OIDC domains, OAuth is advertised only if the provider follows Stalwart's profile, and "profile-dependent apps such as Apple Mail don't work" (same page). Stalwart's own blog says Outlook, Thunderbird and Apple Mail mostly lack OAUTHBEARER ([search summary of blog](https://stalw.art/blog/openid-connect/)).
3. **Stalwart's SCIM and per-domain directories are Enterprise-only; the rest is in Community.** SCIM returns 403 without an Enterprise licence ([SCIM](https://stalw.art/docs/auth/scim/)). Per-domain OIDC directory binding is Enterprise; Community gets one server-wide directory ([OIDC directory](https://stalw.art/docs/auth/directories/oidc)). Enterprise is priced per mailbox per year: EUR 2.00 for the first 499 mailboxes down to EUR 0.89 at 50k-99,999, minimum 25 mailboxes, 100k+ by quote ([pricing](https://stalw.art/pricing)). Our gateway can do what SCIM does by calling Stalwart's management API (see 5.2), so Enterprise is optional.
4. **Identity matching is where the security risk is, not the protocol.** Microsoft says the `email` claim "isn't guaranteed to be correct and is mutable... Never use it for authorization", and to key users on `oid`/`sub` with `tid` ([ID token claims](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference)). Google says use `sub`, never `email`, and check `hd` for Workspace membership ([Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect)). Rule: link by (issuer, tenant, subject); authorise by a **verified Fllare workspace domain**.
5. **Enterprise SAML is the one thing to buy, not build; everything else is cheap to build.** Rust OIDC is mature (`openidconnect` 4.1.0, MIT, ~19M downloads, updated 31 Oct 2026, [crates.io](https://crates.io/api/v1/crates/openidconnect)). Rust SAML is not: `samael` is 0.0.22 and the project calls itself work in progress; signing/verification goes through an xmlsec C binding ([crates.io](https://crates.io/api/v1/crates/samael), [docs.rs](https://docs.rs/crate/samael/0.0.22)). SAML signature-wrapping bugs are a known class ([OWASP SAML cheat sheet](https://cheatsheetseries.owasp.org/cheatsheets/SAML_Security_Cheat_Sheet.html)). Okta, Entra, Google Workspace, JumpCloud and Ping all speak OIDC, so a generic per-workspace OIDC connector covers most buyers; use a vendor (WorkOS) only for deals that insist on SAML.

---

## 2. Protocols and who needs what

| Method | Protocol | What we must do | Who asks for it | Notes |
|---|---|---|---|---|
| Sign in with Microsoft | OIDC (Entra ID, `/common` or `/organizations` endpoint) | Multi-tenant app registration; set publisher domain; ideally publisher verification | Anyone on Microsoft 365 | Publisher verification is free, needs an Entra tenant with publisher domain plus a Partner Global Account; the verifying email domain must match the publisher domain ([MS Learn](https://learn.microsoft.com/en-au/entra/identity-platform/publisher-verification-overview)). It removes the "unverified publisher" label in consent prompts (same page). Admin consent flow for tenants that block user consent was **not** researched in detail **[unverified]**. |
| Sign in with Google | OIDC | Cloud project, consent screen, OAuth client | Anyone with Gmail/Workspace | Apps that request only `openid`, `email`, `profile` are exempt from full scope verification, but app name/logo only display after brand verification ([Google support summary](https://support.google.com/cloud/answer/13463073)). Confirm in the Cloud console before launch **[unverified]**. |
| Sign in with Apple | OIDC-like | Apple Developer account, Services ID, verified domains, signed-JWT client secret | Consumer/mobile; low priority for B2B | Web setup needs a Services ID tied to an App ID ([Apple](https://www.developer.apple.com/help/account/capabilities/configure-sign-in-with-apple-for-the-web)); forum thread conflicts on whether a published App Store app is needed ([Apple forum](https://developer.apple.com/forums/thread/836711)). Private-relay emails would not match a business mailbox. Skip for now. |
| GitHub | OAuth2 (not OIDC) | OAuth app | Developer-led teams only | Not researched in depth **[unverified]**. Skip. |
| Enterprise SSO | SAML 2.0 or OIDC per customer (Okta, Entra, Google, JumpCloud, Ping) | Per-workspace connection config | IT admins at 50+ seat companies | See sections 3 and 5. |
| SCIM 2.0 | REST provisioning from IdP | We expose a SCIM server | Same IT admins, for joiner/leaver automation | Stalwart has one (Enterprise) or we build a thin one on the gateway. |

### How competitors gate SSO (what buyers expect)

| Vendor | SSO position | Source |
|---|---|---|
| Slack | SAML on Business+/Enterprise; one list shows $7.25 to $12.50 per user/month with SSO (+72%) | [sso.tax](https://sso.tax/) [3rd], [Trailhead](https://trailhead.salesforce.com/content/learn/modules/identity-management-in-slack/implement-the-right-authentication-process) [3rd] |
| Notion | $8 to $15 per user/month with SSO (+88%); SAML on Business, SCIM on Enterprise | [sso.tax](https://sso.tax/), [DEV summary](https://dev.to/topickz/the-sso-tax-report-2026-dfk) [3rd] |
| GitHub / Zoom / Dropbox | +425% / +25% / +30% for SSO | [sso.tax](https://sso.tax/) [3rd] |
| Google Workspace, Microsoft 365 | One analysis says SSO is available on all paid plans | [DEV summary](https://dev.to/topickz/the-sso-tax-report-2026-dfk) [3rd]; check vendor pages **[unverified]** |
| Zoho Mail | SAML exists, configured in Admin Console after domain verification; the plan that includes it was not found | [Zoho community](https://help.zoho.com/portal/en-gb/community/topic/saml-authentication-in-zoho-mail-simplify-and-secure-your-organizations-login-management) |

Takeaway: social/Microsoft/Google sign-in is table stakes on every tier; SAML/SCIM is conventionally a paid-up tier. Fllare can differentiate by putting generic OIDC SSO on the middle tier and keeping SAML + SCIM for Business/Enterprise.

---

## 3. The mail-specific problem (Stalwart 1.2.1)

What Stalwart documents, precisely:

| Capability | Behaviour | Edition | Source |
|---|---|---|---|
| Built-in OAuth 2.0 server + OIDC provider | Issues tokens for WebUI, JMAP, DAV and (via OAUTHBEARER/XOAUTH2) IMAP/POP3/SMTP/ManageSieve. Implements the OAuth Profile for Open Public Clients (discovery, dynamic registration, PKCE S256). Tokens for IMAP etc. need the `mail` scope; bearer SASL only over TLS. | Community | [mail clients](https://stalw.art/docs/auth/oauth/mail-clients), [OIDC provider](https://stalw.art/docs/auth/oauth/openid-connect) |
| OIDC **directory** (external IdP) | Stalwart validates JWTs offline (or opaque tokens via introspection/userinfo). Accounts are created just-in-time at first sign-in; **mail to an address that never signed in is rejected**; users disabled at the IdP keep receiving mail until an admin or SCIM acts. | Community (one server-wide directory) | [OIDC directory](https://stalw.art/docs/auth/directories/oidc) |
| Per-domain directory binding | Different directory per domain | **Enterprise** | same |
| SCIM 2.0 server | Users/groups, suspend/delete, per-domain `allowScimProvisioning`; designed to pair with the OIDC directory | **Enterprise** | [SCIM](https://stalw.art/docs/auth/scim/) |
| App passwords, 2FA | Created by users in the Account Manager | Community | [auth overview](https://stalw.art/docs/auth/overview) |
| Tokens signed with HMAC | Refused | n/a | OIDC directory page |

Implications for Fllare:

- **Do not point Stalwart at Google/Microsoft as an OIDC directory.** It would make mailboxes appear only after first sign-in (breaking inbound mail for new users), is server-wide in Community (so it conflicts with every other tenant), and clients still cannot obtain Google/Microsoft tokens for Fllare's audience.
- **Keep Stalwart's internal directory as the source of truth for mailboxes.** The gateway authenticates the human (password+TOTP, or external IdP) and creates/links the Stalwart account itself. (A forum report describes the same split: internal directory for recipients, OIDC only for OAUTHBEARER logins, [thread](https://support.stalw.art/t/oidc-authentication-while-keeping-offline-recipient-resolution-supported-topology/975).)
- **Mail clients and phones use app passwords** (generated in Fllare settings, backed by Stalwart's). Federated users never need a mailbox password; give the mailbox a random one at creation and expose only app passwords.
- **Native OAuth for clients that support it** (Thunderbird-class with OAUTHBEARER, JMAP clients) works through Stalwart's own OAuth server, but its authorisation page authenticates against Stalwart. Making that page defer to Fllare's gateway/IdP login is **not documented**; treat as phase 3 research **[unverified]**.
- **Web mail via the gateway** needs no OAuth at all: the gateway holds the session and talks to Stalwart server-side (assumed from the current architecture).

---

## 4. Build vs buy

### 4.1 Libraries (build)

| Crate | Status | Verdict |
|---|---|---|
| [`openidconnect`](https://crates.io/api/v1/crates/openidconnect) | 4.1.0, MIT, updated 31 Oct 2026, ~19M downloads; builds on `oauth2` | Use. Enforce PKCE, `state`, `nonce`, signature, `iss`, `aud`, `exp` validation. |
| [`samael`](https://crates.io/api/v1/crates/samael) | 0.0.22, MIT, updated Jul 2026, ~1M downloads, "work in progress"; xmlsec C binding; docs.rs build failed for 0.0.22 | Avoid for production SAML unless audited. XML signature wrapping is the classic failure ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/SAML_Security_Cheat_Sheet.html)). |

### 4.2 Self-hosted brokers

| Option | SAML | SCIM | Licence / fit | Verdict |
|---|---|---|---|---|
| Keycloak 26.8 | Yes (brokering, mature) | Inbound SCIM API supported since 26.8.0 (1 Oct 2026); no bulk ops; per-realm | Java; heavy ([Keycloak 26.8](https://www.keycloak.org/2026/10/keycloak-2680-released), [SCIM post](https://www.keycloak.org/2026/04/scim-as-experimental-feature)); licence (Apache 2.0) not re-verified | Broad but heavy; it is a user directory we do not need. |
| Zitadel | SAML IdP and federation; SP-initiated | SCIM 2.0, User schema only [3rd] | Go, AGPL-3.0 with commercial option ([FAQ](https://help.zitadel.com/zitadel-licensing-faqs)) | Lighter, but AGPL and young SCIM. |
| authentik | SAML/OIDC; **external OAuth/SAML sources need Enterprise Plus** | SCIM provider in OSS | MIT core + source-available EE ([pricing](https://goauthentik.io/pricing), [enterprise](https://main.goauthentik.io/enterprise/enterprise-features/)) | Gating hits exactly what we need. |
| Dex, Authelia, Ory | Not researched here **[unverified]** | | | Dex/Authelia are OIDC-only brokers in my understanding; no per-tenant model. |

Key point: a broker does not solve the Stalwart side. Whatever it authenticates, the gateway still has to map the identity to a Fllare workspace and a Stalwart account, and run a second system (Postgres, upgrades, its own admin UI) for something we do ~70% in the gateway anyway.

### 4.3 Hosted

| Vendor | Pricing (as found) | Source |
|---|---|---|
| WorkOS | AuthKit free to 1M MAU. SSO per connection per month: 1-15 $125; 16-30 $100; 31-50 $80; 51-100 $65; 101+ custom. Directory Sync (SCIM) same schedule, billed separately, so SSO+SCIM = 2 connections. Custom domain $99/mo. Audit-log streaming $125/mo | [WorkOS pricing](https://workos.com/pricing.md); 100 SSO connections about $6,500/mo [3rd](https://ssojet.com/blog/workos-pricing-at-scale-50-100-200-connections) |
| Auth0 | B2B Essentials about $150/mo at 500 MAU, about $3,800/mo at 20k MAU, $100/mo per extra connection; Professional from $800/mo with 5 connections | [Clerk article](https://clerk.com/articles/the-real-cost-of-enterprise-sso-per-connection-vs-per-mau-pricing) [3rd, competitor] |
| Clerk | $25/mo Pro incl. 1 SSO connection; per-connection figures conflict across sources | [Clerk](https://clerk.com/articles/auth-platforms-with-sso-and-scim-in-the-base-tier) [3rd] |
| Stytch (Twilio) | Free to 10k MAU incl. 5 SSO/SCIM connections, then $125 per connection | [ssojet](https://ssojet.com/blog/enterprise-authentication-pricing-2026) [3rd] |
| Microsoft Entra External ID | 50,000 MAU free; above that, rate not seen | [Microsoft](https://azure.microsoft.com/pricing/details/microsoft-entra-external-id/) |

Entra External ID is a customer-identity product for *our own* app's users; it is not a per-customer SAML connector, so it is a poor fit for "let any company bring its IdP". Self-hosting/data residency: hosted vendors hold identity metadata (emails, IdP configs) outside our infrastructure; mail content is unaffected because it stays in Stalwart.

### 4.4 Cost sketch (illustrative; connection counts are my assumption)

SSO cost scales with *enterprise customers*, not users. Assume 1 SSO customer per about 50 seats at the top end.

| Users | Plausible SSO customers | WorkOS SSO only (volume price, [3rd] calc shows 100 x $65 = $6,500) | WorkOS SSO + SCIM | Stalwart Enterprise (only if using its SCIM; upper bound at Tier 1 rate EUR 2/mailbox/yr) | Build in gateway |
|---|---|---|---|---|---|
| 1k | 5 | about $625/mo | about $1,250/mo | up to about EUR 2k/yr | engineering time only |
| 10k | 50 | about $4,000/mo | about $8,000/mo | up to about EUR 20k/yr (lower tiers cheaper) | engineering time only |
| 100k | 200+ | custom | custom | quote | engineering time only |

At $125/connection/month, an SSO customer must pay at least about $1.5k/yr to break even, which is why SAML belongs on a priced Business/Enterprise tier. Whether WorkOS bills volume tiers cumulatively or by total count is unclear from sources; check the contract.

---

## 5. Account linking and security design

### 5.1 Rules

| Concern | Rule |
|---|---|
| Identity key | Store `(provider, issuer, tenant, subject)`. Microsoft: `oid` + `tid`. Google: `sub`. Never key on email/UPN/preferred_username. |
| Domain ownership | A workspace may enable SSO only after verifying its domain (DNS TXT). An external login may attach to a workspace only if the IdP asserts an email whose domain is a verified domain of that workspace *and* the email is verified. |
| Google | Require `email_verified=true`; for Workspace-managed domains also require `hd` to equal the domain (domain in email alone is not proof, [Google](https://developers.google.com/identity/openid-connect/openid-connect)). Gmail (no `hd`) users only link to an existing Fllare account via proof (see below). |
| Microsoft | Reject `tid` = `9188040d-6c67-4c5b-b112-36a304b66dad` (personal accounts) unless intentionally supported ([claims](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference)). Entra `email` is unverified, so pin the workspace to an expected `tid` after the first admin-approved link. Entra `email` optional claim is not guaranteed; do not rely on it for ownership. |
| First link to an existing mailbox | Never auto-link on matching email alone. Require a fresh Fllare login (password + TOTP) in the same session, or an emailed one-time link to the mailbox itself. |
| JIT provisioning | Allowed only for workspaces that enabled it; user created in Stalwart through the gateway with a random password; seat limits enforced. |
| Domain-wide SSO enforcement | Per-workspace flag "SSO only": disables password login for that workspace's users in the gateway and (optionally) forces app passwords for mail clients. |
| MFA | If the IdP is a workspace-configured enterprise connection and the workspace opts in "trust IdP MFA", skip Fllare TOTP when the ID token carries an MFA `amr`/`acr` claim; otherwise keep TOTP. For public Google/Microsoft login, keep the Fllare second step unless the account has a Fllare-side policy otherwise. (Policy judgement, no source.) |
| Session | Gateway session lifetime independent of the IdP's; shorter for SSO-only admin roles; re-auth for sensitive actions. |
| Sign-out | Local session kill is mandatory; RP-initiated/back-channel logout where the IdP supports it. Stalwart's own logout "does not revoke tokens or end server-side sessions" ([OIDC provider](https://stalw.art/docs/auth/oauth/openid-connect)), so revoke app passwords/tokens explicitly on offboarding. |
| Offboarding | Stalwart never deletes or suspends OIDC-directory accounts on its own ([OIDC directory](https://stalw.art/docs/auth/directories/oidc)); our SCIM/gateway must suspend the mailbox and revoke app passwords. |
| Break-glass | Each SSO-only workspace keeps 1-2 owner accounts with password+TOTP (or recovery codes) outside SSO; gateway-side "SSO bypass" for these, audit-logged. Stalwart's recovery administrator uses its own server and is separate. |

### 5.2 SCIM without Stalwart Enterprise

Stalwart's SCIM server is Enterprise-only ([doc](https://stalw.art/docs/auth/scim/)). Equivalent: the gateway exposes `/scim/v2/Users` (and `Groups` later), authenticated by a per-workspace bearer token, and translates calls into Stalwart management-API account create/suspend/delete. SCIM is plain JSON/REST, far simpler than SAML. The Stalwart management API calls were not verified in this research **[unverified]**; confirm against the 1.2.1 API before committing. Buy Stalwart Enterprise instead if we also want multi-tenancy/branding.

---

## 6. Recommendation (ranked by effort vs impact)

| Phase | What | Effort | Impact | Build/buy |
|---|---|---|---|---|
| 1 | **Sign in with Google + Microsoft (OIDC) in the gateway.** Identifier-first: user types email; gateway looks up domain. If domain belongs to a workspace with SSO enabled, route to that IdP; if an MX/`hd`/tenant hint says Google or Microsoft and the workspace allows it, show the matching button; otherwise password+TOTP. Link by subject; domain verified; SSO-only flag; break-glass owner. App passwords UI for IMAP/SMTP/CalDAV/phones. | 1-2 weeks | High: removes password friction, table stakes | Build with `openidconnect` |
| 2a | **Generic per-workspace OIDC connector** (admin pastes issuer, client id, secret; we discover metadata). Covers Okta, Entra, Google Workspace, JumpCloud, Ping, Keycloak etc. Same code path as phase 1. | 1 week on top of phase 1 | High for mid-market | Build |
| 2b | **SCIM 2.0 `Users` endpoint on the gateway** writing to Stalwart's management API; suspend on `active:false`. | 1-2 weeks | Medium-high for 100+ seat buyers | Build (or Stalwart Enterprise) |
| 2c | **SAML 2.0**: add only when a signed deal needs it, via **WorkOS** (about $125/conn/month, passed to Business/Enterprise price). Do not run Keycloak/Zitadel/authentik for this: they add a second identity system, and the useful features are gated or AGPL. | 1-2 weeks integration | Medium; unlocks regulated/large buyers | Buy |
| 3 | **Native OAuth (OAUTHBEARER) for mail clients** via Stalwart's OAuth server for clients that support it; investigate making Stalwart's authorisation step defer to the gateway login. Apple Mail and Outlook will still need app passwords. | Research first | Low-medium | Stalwart feature, needs validation |

Reasoning: phases 1 and 2a share one codebase and satisfy most buyers because the major IdPs expose OIDC. SAML is where Rust tooling is weakest and where a vendor's maintained XML-signature handling is worth the per-connection fee. A self-hosted broker is not recommended: it duplicates what the gateway does and still needs the gateway's linking and Stalwart provisioning logic.

### Login UX
1. Screen 1: email only (existing identifier-first).
2. Gateway resolves domain: workspace SSO connection (redirect to IdP), or known Google/Microsoft domain (offer "Continue with Google/Microsoft" alongside password), or password+TOTP.
3. Callback: validate, link, create gateway cookie session. Show TOTP only if policy requires.
4. Settings: "Connected sign-in", "App passwords" (create, label, revoke), admin "Single sign-on" (verify domain, add connection, SSO-only toggle, SCIM token).

### What only the founder can do
| Task | Why |
|---|---|
| Create an Entra tenant (if none), register a **multi-tenant** app, set publisher domain, join the Microsoft Partner Program (free) and complete publisher verification | Requires identity/legal info ([MS Learn](https://learn.microsoft.com/en-au/entra/identity-platform/publisher-verification-overview)) |
| Google Cloud project, OAuth consent screen with fllare.com domain verified, brand/app verification (scopes limited to openid/email/profile) | Account ownership, Google review |
| (Later) Apple Developer account for Sign in with Apple | Paid enrolment |
| Choose and sign WorkOS (or alternative) when a SAML deal appears | Contract and billing |
| Decide on Stalwart Enterprise licence (SCIM, multi-tenancy, per-domain directory) | Contract; EUR 2.00 to 0.89 per mailbox/year ([pricing](https://stalw.art/pricing)) |
| Approve policy: SSO tier placement, MFA-skip policy, break-glass | Product decision |

Redirect URIs and app registrations use `fllare.com` only; no location/residency wording in the sign-in UI, consistent with the Fllare-is-global decision.

---

## 7. Open items not verified
- Exact Google Workspace / Microsoft 365 / Zoho Mail SSO plan gating.
- Microsoft admin-consent behaviour for tenants that block user consent to unverified or verified multi-tenant apps.
- Whether Stalwart 1.2.1's authorisation step can be delegated to an external login.
- Stalwart 1.2.1 management API endpoints for account create/suspend (needed for gateway SCIM).
- Dex, Authelia, Ory capabilities; GitHub/Apple details; WorkOS tier arithmetic (volume vs cumulative).
