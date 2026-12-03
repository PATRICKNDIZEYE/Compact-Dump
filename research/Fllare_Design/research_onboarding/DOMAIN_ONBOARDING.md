# Fllare: bringing your own domain, the most efficient path

Research date: 30 Nov 2026. Claims are cited inline. Items marked **[unverified]** come from my own knowledge or from search snippets I could not confirm on the source page.

## 1. Top findings

1. **Nobody has true one-click for every registrar.** Microsoft 365 and Zoho use Domain Connect for registrars that support it (GoDaddy, IONOS, Cloudflare) and fall back to manual records. Google Workspace and Proton are manual (copy a TXT, paste at the registrar). The realistic target is "one click where possible, a guided and auto-checked wizard everywhere else".
2. **Domain Connect is free and open, but onboarding is per DNS provider.** You write a template, merge it in the public repo, then email each DNS provider. The spec notes providers may require a contract or fee. Live implementations are only 11 providers, including GoDaddy, IONOS, Cloudflare, NameSilo, Vercel and WordPress.com. **Namecheap and Squarespace are not on the live list.**
3. **Entri is the fast commercial shortcut.** It lists 70+ DNS providers, a fallback to manual instructions, and webhooks when records go live. Pricing is public only for the entry plan, **$249/month for 600 domains/year**. Higher tiers are "talk to sales".
4. **Stalwart can write the records itself.** Its automatic DNS management publishes MX, SPF, DKIM, DMARC, TLS-RPT, MTA-STS, SRV, autoconfig and autodiscover through a DNS provider API, and publishes new DKIM keys before it signs with them. This directly supports a Cloudflare one-click path (if the customer gives us a scoped token) and handles DKIM rotation.
5. **Migration is the other half.** Stalwart's new migration tool, Vandelay, handles IMAP, Google Takeout, CalDAV/CardDAV and Exchange. **Google Workspace and Microsoft 365 sources are "one-shot only" (MX cut-over, then a final catch-up pass).** Direct Gmail OAuth import by Fllare would trigger Google's restricted-scope security assessment, so use IMAP with app passwords first.

## 2. How competitors do it

| Product | Verification | Mail records | Automation | Stated time |
|---|---|---|---|---|
| Google Workspace | TXT code from the setup tool, pasted at the registrar. Alternative: file or tag on the website | MX set up in a separate guide | None found on the pages I read. The GoDaddy guide has the user sign in and paste the code | Record takes about 10 min to add. Google may take up to 1 hour to confirm. Must verify within 9 days of trial or contract start |
| Microsoft 365 | TXT `MS=...`, or Domain Connect | MX, SPF, `autodiscover` CNAME, DKIM CNAMEs | Domain Connect at GoDaddy: Start setup, Add DNS records, sign in, Authorize | DNS changes "typically about 15 minutes" |
| Zoho Mail | One-click (Domain Connect) for IONOS, GoDaddy, Cloudflare, or TXT, CNAME, HTML file. Can email the record details to a DNS admin | MX then SPF, DKIM, DMARC (separate pages) | Domain Connect for verification | "About one to two hours" for TXT or CNAME to propagate |
| Fastmail | Domain wizard | Either point nameservers at Fastmail (easiest), or MX only if the site is hosted elsewhere | Buy a domain in the wizard and it works immediately. "Recheck DNS" button | TTL-dependent, 10 min to several days |
| Proton Mail | TXT `protonmail-verification=` | MX, SPF, 3 DKIM CNAMEs, DMARC | None. Auto-checks the records. Per-registrar guides | Minutes to hours, suggests TTL 300 |

Sources:
- Google: [verify your domain](https://knowledge.workspace.google.com/admin/domains/verify-your-domain-for-google-workspace), [GoDaddy steps](https://support.google.com/a/answer/9122284)
- Microsoft: [GoDaddy and Domain Connect steps](https://learn.microsoft.com/en-us/microsoft-365/admin/dns/create-dns-records-at-godaddy)
- Zoho: [domain verification](https://www.zoho.com/mail/help/adminconsole/domain-verification.html)
- Fastmail: [setup options](https://www.fastmail.help/hc/en-us/articles/1500000278002) (search-result summary only, I did not open the page)
- Proton: [custom domain](https://proton.me/support/custom-domain)

Caveat: Google may have a registrar sign-in flow I did not find. The pages I read do not show one. Do not treat "Google has no automation" as certain.

## 3. Automation options

### 3.1 Domain Connect (open standard)

- **How it works:** the service provider (Fllare) publishes a template of required records. The DNS provider shows the user the changes and applies them after approval. The user enters a domain, approves in one click, and records are configured ([domainconnect.org](https://www.domainconnect.org/)).
- **Discovery:** TXT at `_domainconnect` on the root domain returns a URL. `/v2/{domain}/settings` returns the provider details. Discovery works only at the root domain ([spec](https://github.com/Domain-Connect/spec/blob/master/Domain%20Connect%20Spec%20Draft.adoc)).
- **Two flows:** synchronous (redirect the user to the `/apply` URL) and asynchronous (OAuth, so you can apply and update records later). The async flow needs a manual OAuth client registration with each DNS provider ([spec](https://github.com/Domain-Connect/spec/blob/master/Domain%20Connect%20Spec%20Draft.adoc)).
- **Signing:** optional in the spec, but required when a template sets `syncPubKeyDomain`. Cloudflare always requires a signed request. RS256 is the default algorithm. Public key is published as a DNS TXT record ([spec](https://github.com/Domain-Connect/spec/blob/master/Domain%20Connect%20Spec%20Draft.adoc)).
- **Record types:** A, AAAA, CNAME, MX, TXT, SRV are mandatory for DNS providers. **SPFM** merges SPF rules into an existing SPF record, which avoids duplicate-SPF errors (same spec). Cloudflare supports SPFM and discourages plain-TXT SPF ([Cloudflare docs](https://developers.cloudflare.com/dns/reference/domain-connect)).
- **Live DNS providers (11):** IONOS, Cloudflare, Domain Chief, FENO AS, Glauca Digital, GoDaddy, NameSilo, Plesk, Simply.com, Vercel, WordPress.com ([list with onboarding contacts](https://www.domainconnect.org/dns-providers)). Neither Namecheap nor Squarespace appears on it. The site claims 300+ DNS providers overall, but names none, so treat the 11 as the confirmed set. Microsoft and Zoho both use it with GoDaddy, IONOS and Cloudflare.
- **What Fllare must do to be listed:**
  1. Write a template named `<providerId>.<serviceId>.json`. Run the linter. Open a pull request on the public Templates repo.
  2. Email each DNS provider after merge. Cloudflare asks for the template links, FQDNs for the `syncPubKeyDomain` TXT records, an SVG logo, the default proxy status per record, and optionally a test account ID ([Cloudflare](https://developers.cloudflare.com/dns/reference/domain-connect)).
  3. For OAuth, register a client with each provider. The spec says providers may require a contract or charge a fee.
  4. Cloudflare picks up template updates within about 8 hours. **No provider publishes an onboarding SLA** that I could find, so plan on weeks and treat it as unknown.
- **Cloudflare limits:** synchronous flow only. No APEXCNAME (use a normal CNAME, Cloudflare flattens it). Bulk redirect rules are replaced by REDIR templates.
- **Mail-specific gotcha:** DKIM CNAMEs and the MTA-STS CNAME must not be proxied. Set proxy status to off in the template.

### 3.2 Entri

- Your backend issues a short-lived JWT and the frontend opens the Entri modal. Entri detects the DNS provider, logs in and applies records where it has access, shows manual step-by-step instructions otherwise, then monitors propagation and calls your webhook ([Entri overview](https://developers.entri.com/connect/overview)).
- Coverage: "70+ DNS providers" ([pricing page](https://www.entri.com/pricing)). A search result also said 60+, so check the live list.
- Pricing: Startup **$249/mo** (600 domains/year, 1,200 monitored). Growth, Premium and Enterprise are sales-led ([pricing](https://www.entri.com/pricing)). Cost per connected domain at the Startup cap is about $0.42 per domain per month at full use, or $5 per domain per year (my arithmetic).
- Entri positions itself as an alternative to Domain Connect and some providers have constraints (for example GoDaddy needs predefined TTLs) ([Entri help](https://help.entri.com/articles/4591175499-dns-provider-limitations-behaviors-for-entri-connect)).
- Open question for the sales call: whether Entri supports the full mail set (SRV, DKIM CNAMEs, SPF merge) on each provider. The pricing page lists "advanced security and email domain setup" under Premium, which suggests email-specific features may be gated to a higher tier.

### 3.3 Direct provider APIs

| Provider | Fit | Note |
|---|---|---|
| Cloudflare | Best. Largest share of technical and startup users, free tier, scoped API tokens | Customer creates a token with Zone:DNS:Edit for one zone and pastes it. Stalwart can then manage DNS directly. A true OAuth app is not offered **[unverified]**, and Domain Connect is the OAuth-like alternative |
| Route 53, Google Cloud DNS | IAM role or service account on the customer side | Too technical for the target audience. Low priority |
| GoDaddy, Namecheap | Per-user API keys are gated or limited | **[unverified]** Use Domain Connect for GoDaddy, manual for Namecheap |

Stalwart's supported DNS-provider list is on its [DNS providers page](https://stalw.art/docs/server/dns/provider), which I could not open. Check it before committing to Cloudflare token entry.

### 3.4 Registering a domain inside signup

- **Cloudflare Registrar API (beta, announced April 2026):** search, check, register. Premium domains are not supported, some extensions are rejected, and post-purchase management is not yet covered ([docs](https://developers.cloudflare.com/registrar/registrar-api/)). Registration is on the account holder's Cloudflare account, not a white-label resale. It does not fit selling domains to customers **[my inference]**.
- **OpenSRS (Tucows):** reseller account, deposit funded in advance, API key plus IP allow-list for production, tiered wholesale pricing ([reseller quickstart](https://support.opensrs.com/support/solutions/articles/201000063205-reseller-quickstart-guide), [payment terms](https://opensrs.com/payment-terms/)). No fixed .com wholesale price found. A third-party comparison cited about $10.26, not reliable.
- **Fastmail precedent:** a "buy domain" button in the wizard, and the domain works immediately because they host the DNS ([Fastmail](https://www.fastmail.help/hc/en-us/articles/1500000278002)).
- Margins are thin (a few dollars per domain per year). The value is conversion, because Fllare controls DNS and setup becomes zero-touch. That is a business decision, see section 8.

## 4. Records a mail service needs

| Record | Host | Purpose | Verify by |
|---|---|---|---|
| TXT `fllare-verify=<token>` | `@` | Ownership | DNS lookup, via multiple resolvers |
| MX | `@` | Inbound | Lookup. All MX must be Fllare. **Warn if old MX exist** |
| TXT SPF | `@` | Authorised senders | Parse. Exactly one `v=spf1`. Count lookups (max 10, [RFC 7208 section 4.6.4](https://developers.cloudflare.com/dmarc-management/dns-lookup-limits/)) |
| CNAME x2 or 3 | `fllare1._domainkey`, `fllare2._domainkey` | DKIM by delegation | CNAME resolves and the TXT behind it has a key |
| TXT DMARC | `_dmarc` | Policy and reports | `v=DMARC1; p=none; rua=mailto:...` first, tighten later |
| CNAME + TXT | `mta-sts`, `_mta-sts` | MTA-STS, with policy at `https://mta-sts.<domain>/.well-known/mta-sts.txt` | HTTPS fetch plus TXT id |
| TXT | `_smtp._tls` | TLS-RPT | Lookup |
| CNAME | `autoconfig`, `autodiscover` | Client setup | Lookup. Stalwart can manage these |
| SRV | `_submission._tcp`, `_imaps._tcp`, calendar and contacts | Client discovery | Lookup |

Notes:
- **DKIM by CNAME delegation** lets Fllare rotate keys with no customer action. This is the Microsoft design: two selector CNAMEs, one active at a time ([Microsoft](https://learn.microsoft.com/en-us/defender-office-365/email-authentication-dkim-configure)). Stalwart publishes a rotated DKIM key and waits for propagation before signing with it ([Stalwart](https://stalw.art/docs/server/dns/automatic)). Choose between a TXT-with-key design and CNAME delegation. CNAME needs Fllare to host the key zone, which fits a gateway-controlled DNS **[my design inference]**.
- **MTA-STS caveat:** the policy ID and TLSA digests change over time. Stalwart's docs say these need a manual update each time ([search summary of Stalwart docs](https://stalw.art/docs/domains/dns-records/)). Ship MTA-STS in "testing" mode, and make the second wave of records a later onboarding step, not a launch blocker.
- **CNAME conflict:** a name with a CNAME cannot hold other records, so autoconfig or mta-sts existing as another type, or a CNAME apex, will fail. The wizard must detect this.
- **Required for launch:** verification, MX, SPF, DKIM, DMARC. Everything else is "recommended" and can finish in the background.

### Waiting for DNS: UX

- Poll from the server every 5 to 10 seconds for 2 minutes, then back off to 1 minute. Query authoritative nameservers directly (not only 1.1.1.1 or 8.8.8.8) so success shows up without resolver cache lag, then confirm with public resolvers.
- Show each record as its own row: Not found, Found but wrong value, Verified. Wrong value shows what we found and what we expect.
- Let the user leave. Send an email and in-app notice when it completes. Zoho quotes 1 to 2 hours and Fastmail says days are possible, so "close this tab, we will email you" matters.
- Lower TTL guidance for the old MX before cut-over (see section 5). Proton suggests 300 seconds ([Proton](https://proton.me/support/custom-domain)).

## 5. Migrating existing mail

**Competitor tools**
- Google Data Migration Service: from Exchange Online, IMAP (CSV of source user and password) or Gmail. Up to 1000 users per run, and the CSV must be under 10 MB ([Exchange](https://support.google.com/a/answer/15809688), [IMAP](https://knowledge.workspace.google.com/admin/migrate/migrate-email-from-an-imap-account), [overview](https://support.google.com/a/answer/9476255)).
- Microsoft: not researched in this pass.

**Stalwart: Vandelay** ([migration docs](https://stalw.art/docs/migration/), [announcement, 29 May 2026](https://stalw.art/blog/jmap-account-migration/))
- Described as the JMAP analogue of imapsync. It covers mail, contacts, calendars, identities, Sieve scripts and files.
- Sources: any IMAP server, CalDAV, CardDAV, WebDAV, ManageSieve, Maildir, Google Takeout (mbox, ics, vcf), Exchange via EWS and Graph. **The Exchange connector is experimental and has only been tested against a mock server.** The migration docs list Exchange, Microsoft 365 and Google Workspace as one-shot sources.
- Runs are convergent, so an interrupted import resumes and a scheduled import only fetches changes. This is what makes a staged cut-over possible.
- Strategies: zero-downtime (proxy based, needs a self-hosted source) or one-shot (copy, switch MX, final pass). **For Fllare customers coming from Gmail or Microsoft 365, one-shot is the path.**
- Caveat: a 0.16 forum post reported bodies missing after an imapsync run, single user anecdote ([search summary](https://support.stalw.art/t/blobs-saved-but-not-showing-after-import/247)). Test on a throwaway mailbox before offering it.

**OAuth versus password**
- Google restricted Gmail scopes trigger a security assessment by a Google-empanelled assessor, paid by the developer, repeated every 12 months, taking several weeks ([Google](https://support.google.com/cloud/answer/13465431)). Phase 1 should use IMAP with an app password (needs 2-step verification) or the customer's own Takeout export.
- Microsoft OAuth import **[unverified]**: tenant admin consent for a multi-tenant app is a real friction point. Not researched.

**Staged cut-over plan**
1. 24 to 48 hours before: lower the existing MX TTL to 300 seconds. Create mailboxes and aliases in Fllare.
2. Initial sync via Vandelay while the old provider still receives mail.
3. Switch MX (and SPF, DKIM) to Fllare. Run an incremental sync every few minutes during the transition.
4. Final pass after 24 to 72 hours, then mark the migration done. Keep a forward from the old mailbox if the old provider allows it.
5. Contacts and calendars via CardDAV, CalDAV or Takeout files.

## 6. Recommendation

Ranked by effort versus impact.

**Phase 1 (weeks 1 to 2): wizard with live checks.**
- Records list with copy buttons, per-record status, server-side polling, and email on completion.
- Registrar detection from NS lookup (and the `_domainconnect` TXT) to show registrar-specific instructions with deep links. Cover GoDaddy, Namecheap, Cloudflare, IONOS, Squarespace and Google Cloud DNS, Route 53, Hostinger first **[priority is my guess, validate with signup data]**.
- Cloudflare path: paste a scoped token, Stalwart publishes the records (see section 3.3).
- "Send these instructions to my IT person" email, copied from Zoho's pattern.
- Safe defaults: DMARC `p=none`, MTA-STS in testing, only one SPF record.

**Phase 2 (weeks 3 to 8): one-click.**
- Option A: Domain Connect templates for GoDaddy, IONOS and Cloudflare (the same three Microsoft and Zoho use). Costs engineering time plus unknown provider onboarding time. Free.
- Option B: Entri Startup at $249/month. Faster to market, covers 70+ providers, manual fallback included. Validate mail-record coverage first.
- Suggested: start Option B or Option A for Cloudflare in parallel, since both are cheap to try. Decide after a 4-week pilot, using the share of signups on each registrar.

**Phase 3: domain purchase in signup.** Reseller account (OpenSRS or similar), only after Phase 2 data shows DNS setup is the main drop-off.

**Migration:** ship IMAP-based import (app password) with Vandelay behind it in Phase 1 to 2, a Takeout upload option, and OAuth import for Google and Microsoft only after a cost decision.

### UX flow (screens)
1. **Enter domain.** Check format, check if it is already registered elsewhere.
2. **We detected GoDaddy.** Buttons: "Connect automatically" (Domain Connect or token), "Show me the records", "Email this to my IT person".
3. **Records.** Table with type, host, value, copy, status.
4. **Waiting.** Live status, "we will email you", no blocking.
5. **Existing mail?** Options: new mailboxes only, import from Gmail/Outlook/IMAP, or keep old provider for now.
6. **Cut-over.** Checklist, show when MX is switched.
7. **Done.** Send a test message, set up clients (autoconfig), tighten DMARC reminder after 2 to 4 weeks.

## 7. Risks

- **Propagation:** a "not found" is not a failure. Query authoritative servers, show waiting states, avoid telling users it failed.
- **Existing mail disruption:** the highest risk. Warn clearly before MX changes. Never replace MX without the user confirming and mailboxes existing first ([Proton lists this order](https://proton.me/support/custom-domain)).
- **SPF:** more than one SPF record, or more than 10 lookups, causes a permerror. Merge, never duplicate (SPFM in Domain Connect does the merge). Warn when `include` chains are too long.
- **Domain Connect conflicts:** the async API returns 409 with conflicting records, and `force=1` bypasses it ([spec](https://github.com/Domain-Connect/spec/blob/master/Domain%20Connect%20Spec%20Draft.adoc)). Never use force for MX or SPF without user confirmation.
- **Proxying (Cloudflare):** orange-clouded mail hostnames break mail. Make sure proxy is off.
- **Expiry:** Zoho notes verification becomes invalid on domain expiry. Monitor records continuously and alert on drift (Entri monitored domains is a related feature).
- **Takeover or abuse:** verify ownership before activating mail for a domain, and keep the verification token tied to the account. Google blocks others from signing up with your domain this way ([Google](https://support.google.com/a/answer/182475)).
- **Vandelay maturity:** new (May 2026), Exchange untested on real servers.
- **Version drift:** Stalwart docs differ between 0.15 and the newer docs, so pin versions.

## 8. Decisions needed from the founder

1. Entri: approve a $249/month pilot, or invest engineering time in Domain Connect only. Ask Entri whether mail records (SRV, SPF merge, DKIM CNAME) work on Startup.
2. Domain Connect: who signs the agreements with GoDaddy, IONOS and Cloudflare, and who holds the signing key.
3. Domain reseller (OpenSRS or alternative): account, deposit, and whether to sell domains at cost, with margin, or not at all.
4. Google and Microsoft OAuth import: accept the security assessment cost and timeline, or stay with IMAP and Takeout.
5. DKIM design: CNAME delegation (Fllare hosts the zone) or TXT keys published to customer DNS.
6. Default DMARC and MTA-STS posture at launch.

## Sources not opened or limited

- Fastmail, Stalwart's migration and DNS provider list pages: search summaries only.
- Microsoft's Data Migration docs, Namecheap and Squarespace Domain Connect status, Route 53 and Google Cloud DNS APIs, Fastmail and Proton migration, and exact OpenSRS prices were not researched.
