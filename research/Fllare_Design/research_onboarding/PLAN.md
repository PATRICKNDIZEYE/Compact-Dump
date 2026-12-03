# Fllare: domain onboarding and sign-in plan (for approval)

The full research with sources is in `DOMAIN_ONBOARDING.md` and `SSO_SIGN_IN.md` in this folder.

## A. Bring your domain

**What competitors do:** nobody has one-click for every registrar. Microsoft 365 and Zoho automate setup only for registrars that support the Domain Connect standard (GoDaddy, IONOS, Cloudflare). Google and Proton use pasted records.

**Our plan:**
1. **Weeks 1–2: guided wizard.**
   - Type your domain, and we detect the registrar.
   - Each record gets a copy button and a live status (verification, MX, SPF, DKIM, DMARC, MTA-STS, autoconfig).
   - We check the authoritative nameservers in the background and email you when everything is green.
   - A "send these steps to my IT person" email.
   - **Cloudflare one-click:** paste an API token and Stalwart writes the records itself.
   - Safe defaults: DMARC `p=none` with reports, one SPF record, MTA-STS in testing mode.
2. **Weeks 1–2: move existing mail in.** IMAP import from Gmail, Outlook and others (app password), using Stalwart's migration tool.
   - **Cut-over:** copy mail, switch MX, then run a final catch-up pass.
   - **Contacts and calendars:** import from files.
3. **Weeks 3–8: one-click for more registrars.** Either Domain Connect templates for GoDaddy, IONOS and Cloudflare (free, but each provider onboards separately), or Entri (70+ providers, from $249/month). Recommendation: pilot Entri for 4 weeks, then decide based on which registrars signups actually use.
4. **Later: buy a domain inside signup.** Use a reseller such as OpenSRS, and only if DNS setup proves to be the main reason people drop off.

## B. Sign in with Microsoft, Google and company SSO

**The key finding:** Stalwart can't broker "Sign in with Microsoft/Google" for us. That has to be built in our gateway, while Stalwart stays the source of mailboxes. Desktop and phone mail apps (Apple Mail, Outlook) will still use **app passwords**, which we already have. This is the same trade-off Stalwart documents.

**Our plan:**
1. **Weeks 1–2: Google and Microsoft sign-in**, built into our existing email-first sign-in page.
   - **Routing:** you type your email, we recognise the domain and send you to Microsoft or Google.
   - **Safety:** an external account can only attach to a mailbox in a workspace whose domain is verified. Accounts are keyed on the provider's permanent ID, never the email. Microsoft personal accounts and unverified Google emails are rejected.
   - **Admin controls:** a per-workspace "SSO only" switch, a break-glass owner login, and an app-passwords screen for mail apps.
2. **About week 3: company SSO through OIDC.** One generic connector covers Okta, Entra ID, Google Workspace, JumpCloud and Ping.
3. **Weeks 3–4: automatic user provisioning (SCIM).** When a company adds or removes someone in Okta or Entra, Fllare creates or suspends the mailbox. We build this in our gateway rather than buying Stalwart Enterprise.
4. **Only when a deal needs it: SAML** via WorkOS ($125 per connection per month), priced into an enterprise tier. The Rust SAML library isn't mature enough to build on.

## What only you can do
1. **Microsoft:** create the app registration (multi-tenant) and complete free publisher verification through the Microsoft Partner Program. Needs your company details.
2. **Google:** create the Google Cloud project and OAuth consent screen, and complete brand verification. Needs a public privacy policy and terms on fllare.com.
3. **Decisions:**
   - Entri pilot (yes or no, about $249/month)?
   - Domain reseller later?
   - Which plan tier gets SSO and SCIM (usually business or enterprise)?
   - WorkOS only when a SAML deal appears?
