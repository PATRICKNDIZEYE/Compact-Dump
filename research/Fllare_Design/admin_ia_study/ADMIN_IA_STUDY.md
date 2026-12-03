# Fllare Admin: information architecture study

Date: 1 Dec 2026. Scope: research only, no code changed.
Inputs: the 12 admin screenshots in `../admin_app/`, the Operator API spec (`fllare/docs/operator-api.yaml`, branch `feat/operator-api`, read from the working tree), and public documentation of the consoles listed below. 27 reference screenshots are in `refs/` (index in section 8).

How to read the citations: every claim about another product has a URL next to it, and I opened every page I cite. Claims about Fllare cite a screenshot file or an API path. Anything I could not verify is listed in section 9 and is not used as evidence.

---

## 0. Summary for the founder

1. The founder's instinct is right and it is fixable. The problem is not the visual design (flat, paper/ink, dark sidebar, environment band are all fine). The problem is the information architecture: five flat items, one of them an event ("Signups") instead of a thing or a job, and the most serious tools (audit log, operators, blocklist, invite codes) are buried as tabs inside "Settings".
2. Every serious console I studied is organised around a small set of nouns and jobs, not around events. The nouns are customer/organization, user, domain, subscription. The jobs are health, security/abuse, billing, support, staff access and audit. Examples: Microsoft 365 admin center (Users, Teams & groups, Roles, Billing, Support, Settings, Reports, Health) and Google Workspace (Users, Domains, Billing, Reporting, Admin roles, Security, Support). Sources in section 1.
3. Proposed sidebar, 7 sections, built in phases so the sidebar never shows dead items:

```
Home
CUSTOMERS            Organizations · People · Domains · Onboarding
SUPPORT              Requests · Conversations
MAIL OPERATIONS      Delivery & queue · Deliverability · Suppressions
TRUST & SAFETY       Abuse reports · Blocks & suspensions · Sending limits
PLATFORM             Service health · Incidents & maintenance · Background jobs · Engine & versions · Backups
REVENUE              Plans · Subscriptions · Invoices          (hidden until billing exists)
STAFF & ACCESS       Staff · Roles & permissions · Audit log
SETTINGS             Signup policy · Invite codes
```
4. What can ship now with the existing Operator API: Home, Organizations (+ a proper 360 page), Onboarding, Service health (with jobs, engine, backups as sections), Audit log, Staff (read-only), Signup policy, Invite codes, Blocks. That is about 60% of the proposed page set. The rest (People, Domains lists, Delivery & queue detail, Deliverability, Suppressions, Abuse, Sending limits, Incidents, Support, Revenue, roles) needs new endpoints; section 3 is precise per endpoint.
5. Most urgent finding that is not about naming: the audit log in the screenshots shows `support@fllare.test` changing `settings.signup_mode` (29 and 30 Nov). A support account changing a platform-wide setting means there are no roles today. A serious console gates that. See section 5.
6. Second most urgent: the Overview funnel looks broken. It shows Workspace created 7, Domain proven 6, Mail live 6, Two or more people 7 (`03_overview_light.png`). A funnel that goes back up reads as a bug to anyone who looks. The fix is a definition change (section 2, item 6).

---

## 1. What serious consoles have in common

A caveat first. The consoles that Google, Microsoft and Fastmail staff use internally to run their own platforms are not public. What is public, and what I studied, is (a) the customer-admin consoles, (b) the reseller/partner consoles, which are the closest public thing to "a company managing many customer organizations", and (c) platform-style dashboards (Stripe with Connect, Cloudflare) and the deliverability tooling of email infrastructure vendors.

### 1.1 Navigation is built from nouns and jobs, grouped, and short

| Console | Primary navigation (as documented) | Source |
|---|---|---|
| Microsoft 365 admin center | Home, Copilot, Users, Teams and groups, Roles, Resources, Billing, Support, Settings, Setup, Reports, Health, plus links to specialist admin centers (Exchange, Teams, SharePoint, Entra). The page also describes a "simplified view" for small organizations and a "dashboard view" for complex ones. | https://learn.microsoft.com/en-us/microsoft-365/admin/admin-overview/admin-center-overview |
| Google Workspace Admin console | Home tiles: Users, Billing, Domains, Alerts, Groups, Devices, Organizational units, Reporting, Apps, Admin roles, Account settings, Support, Security, Rules, Storage. | https://knowledge.workspace.google.com/admin/getting-started/admin-console-map |
| Google Partner Sales Console (reseller) | Three main sections: Customers, Billing, Settings. Settings holds the reseller account ID, the purchase and support links shown in the customer's Admin console, and reseller admin roles. | https://knowledge.workspace.google.com/reseller/workspace/console/google-workspace-quickstart-for-resellers and https://support.google.com/channelservices/answer/9400042 |
| Microsoft Partner Center, Customers workspace | Customer list; per customer: subscriptions and licenses, user accounts, support requests, service health ("Service management"), agreements, delegated admin (GDAP). | https://learn.microsoft.com/en-us/partner-center/customers/customers-overview and https://learn.microsoft.com/en-us/partner-center/customers/check-service-health |
| Zoho Mail Admin Console | Admin dashboard, Domain setup, User management, Group management, Spam control, Security management, Organization email, Admin reports, Administrator privileges, Migration. | screenshot `refs/08b-zoho-admin-dashboard-ui.png` from https://www.zoho.com/mail/admin-console.html ; descriptions in https://www.zoho.com/blog/mail/getting-started-with-zoho-mail-admin-console.html |
| Stripe Dashboard | Home, Balances, Transactions, Customers, Product catalog; then product sections (Payments incl. Radar for fraud, Billing, Reporting, Connect); Shortcuts for pinned and recent pages; settings split into Personal, Account, Product; Team and security for roles. | https://docs.stripe.com/dashboard/basics |
| Zendesk Admin Center | Account (billing, security, audit log), People, Channels, AI, Workspaces, Objects and rules, Apps and integrations. | https://support.zendesk.com/hc/en-us/articles/4581766374554-Using-Admin-Center |
| SendGrid | Left menu "Suppressions" with Bounces, Blocks, Spam reports, Invalid emails, Global unsubscribes. | https://docs.sendgrid.com/ui/sending-email/index-suppressions (found via search; see also https://www.twilio.com/docs/sendgrid/ui/sending-email/index-suppressions) |

Patterns worth copying:

- **Short top level, 7 to 13 items.** Even Microsoft, the largest of these, has 12 left-nav entries, and offers a "simplified" view because even that is too much for small organizations (Microsoft link above).
- **Nouns first, then jobs.** Users, Domains, Groups, Customers, Billing are objects. Health, Reports, Security, Support are jobs. No console I reviewed puts an event log such as "Sign-ups" or "Registrations" at top level. In Stripe, the equivalent concern (abuse at signup) lives under Radar: "Detect multi-accounting and account sharing abuse at signup and login" (https://docs.stripe.com/radar), i.e. under risk, not as a list of events.
- **Audit sits with account/security, never inside general settings.** Zendesk: audit log is in Account. Google: Reporting ("reports and audit logs"). Proton: a dedicated "Organization monitor" (https://proton.me/support/organization-monitor). Cloudflare: a top-level "Audit Logs" page for the account (https://developers.cloudflare.com/fundamentals/account/account-security/review-audit-logs/).
- **Staff roles are a first-class area.** Microsoft has "Roles" in the left nav. Google has "Admin roles" as a home tile. Stripe has a "Team and security" settings area and a long list of named roles.
- **Settings is for configuration, not for operating.** Stripe settings are explicitly "Personal, Account, Product" (Stripe basics link above).

### 1.2 Object model: organization at the center, everything hangs off it

- Partner Center: Customer, then Subscriptions, User accounts, Service health, Support requests, Agreements (Partner Center overview link above).
- Google Partner Sales Console: Customer, then subscriptions with status (Active, Suspended, Complete), payment plan, licenses, renewal; customers can be created before any order (https://support.google.com/channelservices/answer/9400042).
- Stripe: Customer detail shows "subscriptions, payments, payment methods, invoices, and quotes" (Stripe basics link above). Stripe Connect adds a platform-over-accounts layer: "manage and support" connected accounts, with distinct roles for onboarding, risk and pricing (https://docs.stripe.com/get-started/account/teams/roles). That is the closest public analogue of Fllare staff managing many customer organizations.
- Zoho: Organization contains domains, users, groups; the dashboard shows "subscription plan, billing cycle, and renewal date, plus a count of domains, users, and groups" (Zoho blog link above). Zoho also has a "partner admin" concept visible in the Organization menu (https://www.zoho.com/mail/help/adminconsole/overview.html, per search result; not opened in full).

So the Fllare object model is: **Organization** (today's "workspace") has **Domains**, **People** (mailboxes), later **Subscription**, plus **Notes, Cases and Timeline**. That matches what `GET /op/v1/workspaces/{id}` already returns (`domains[]`, `people[]`, `usage`, `signup`, `notes`).

### 1.3 Global search that is object-aware

Stripe's search covers customers, invoices, payments, payouts, products and connected accounts, with filters (`email:`, `status:`, `is:customer`, `last4:`), shareable URLs, and "Use object identifiers ... to take you directly to the object" (https://docs.stripe.com/dashboard/search). Microsoft and Google both put search at the top of the console (M365 link above says "use the search bar to quickly find what you're looking for"). Fllare's bar says "Jump to a workspace or signup", which is already the right pattern but limited to two object types.

### 1.4 Customer 360 page

Stripe's customer page aggregates subscriptions, payments, methods, invoices (Stripe basics). Partner Center aggregates subscriptions, users, service health, support (links above). The consistent pattern: identity and status at the top, a small set of tabs or sections for each child object, a timeline, and actions in one menu.

### 1.5 Health, incidents and maintenance are separate concepts

Microsoft's Service health page has: an Overview of every service with state, "Issues for your organization to act on", "Active issues Microsoft is working on", Issue history (7 or 30 days), and "Reported issues". Issues are typed incident (service or a major function unavailable) or advisory (some users affected, service still available), carry an ID, affected service, start time, origin (Microsoft or your environment), status and a feed of updates. Statuses include Investigating, Service degradation, Service interruption, Restoring service, Extended recovery, Service restored, False positive, Post-incident report published. Planned maintenance is deliberately not in Service health but in Message center (https://learn.microsoft.com/en-us/microsoft-365/enterprise/view-service-health). Screenshot: `refs/05b-m365-service-health-ui.png`.

Statuspage models components and incidents that move from "investigating" to "resolved", with templates and subscribers (https://www.atlassian.com/software/statuspage). Public incident posts show the lifecycle Investigating, Identified, Monitoring, Resolved and a component impact such as "Degraded performance" or "Partial outage" (example: https://status.openai.com/incidents/b6tkh7zdsgwc; I did not read Statuspage's own definitions page, so treat the exact vocabulary as an observed convention). Partner Center puts service health per customer under "Service management" (Partner Center link above). Google's Alert center is the "needs attention" inbox for admins, with types such as Gmail, user, device, administrative, customer abuse and custom rule alerts (https://knowledge.workspace.google.com/admin/security/view-alert-details).

### 1.5b Deliverability and suppression (the part most relevant to an email provider)

- **Suppression lists are a first-class page everywhere.** SendGrid: Bounces, Blocks, Spam reports, Invalid emails, Global unsubscribes, and a distinction that a "block" means the sending IP is on a deny list or blocked by an ISP, while a bounce is about the recipient (https://www.twilio.com/docs/sendgrid/ui/sending-email/index-suppressions via search result). Postmark: per-stream Suppressions tab, reasons are hard bounce, unsubscribe, spam complaint, manually added; hard bounces and unsubscribes can be reactivated by the customer, but a spam complaint cannot, and needs Postmark support plus evidence of the recipient's request (https://postmarkapp.com/support/article/903-an-address-has-been-marked-as-inactive-how-can-i-reactivate-it and https://postmarkapp.com/support/article/1157-how-to-fix-spam-complaints). Cloudflare Email Service: reasons Manual, Spam complaint (never expires), Hard bounce (mostly 7 days, permanent if mailbox or domain does not exist), Soft bounce (24 hours); scopes `account` vs `sending_domain`; a `read_only` flag that decides mutability (https://developers.cloudflare.com/email-service/concepts/suppressions/). Mailgun: bounces, unsubscribes, complaints, allowlist, and the allowlist does not override complaints or unsubscribes (https://help.mailgun.com/hc/en-us/articles/360012287493, via search result).
- **Bounces are classified, not just counted.** SendGrid classifies into Invalid Address, Technical, Content, Reputation, Frequency/Volume Too High, Mailbox Unavailable, Unclassified (https://www.twilio.com/docs/sendgrid/ui/analytics-and-reporting/bounce-and-block-classifications). That gives operators an action per class (fix DNS, investigate content, request delisting, slow down).
- **There are public thresholds to alert on.** Google: keep spam rate in Postmaster Tools "below 0.10%" and avoid ever reaching 0.30%; senders over 5,000 messages a day to Gmail must have SPF, DKIM and DMARC; DKIM keys at least 1024 bits, 2048 recommended; one-click unsubscribe for marketing mail (https://support.google.com/a/answer/81126). Postmaster Tools dashboards cover spam rate, reputation, authentication and delivery errors (https://support.google.com/mail/answer/9981691).

### 1.6 Staff roles, gating and audit

- **Stripe** has named, narrow roles, including Support Specialist, Support Associate, Dispute Analyst, Refund Analyst, View Only, IAM Administrator and Connect Risk Analyst. Observations that matter for Fllare: Administrator cannot change the account owner (only the owner can); IAM Administrator can manage access but "can't do anything beyond access management" and cannot assign Administrator or Super Administrator; Connect Risk Analyst can pause a connected account's payments and payouts and write Radar rules but cannot invite users; and Stripe warns that roles that can invite users are a compromise path ("If an attacker compromises a user with one, they can invite additional users"). Roles are additive when several are assigned. Source: https://docs.stripe.com/get-started/account/teams/roles.
- **Google**: pre-built roles per business function plus custom roles built from the same privilege set (https://knowledge.workspace.google.com/admin/users/about-administrator-roles). **Microsoft**: the Service Support admin and Helpdesk admin roles can view service health (view-service-health link above); Partner Center uses delegated admin (GDAP) with "least-privileged role by task" guidance (Partner Center overview link).
- **Retool** guidance: build roles around job functions, keep them narrow, assign roles to groups, "grant only the minimum permissions needed", and review assignments periodically (https://docs.retool.com/permissions/concepts/permissions-best-practices). Retool's security checklist also says audit logs can expose data and should be limited to privileged users (per search result at https://docs.retool.com/education/coe/customer-resources/security-checklist; I did not open this page).
- **Audit**: Cloudflare keeps 18 months, filters by user email, domain, date range, CSV export (Cloudflare audit link above). Proton's organization monitor records admin actions (adding and removing users, granting admin roles, admins signing in as users, revoking sessions, security setting changes); each event shows when, which admin, what was affected; events cannot be edited or deleted; stored permanently; export up to 10,000 events as CSV (https://proton.me/support/organization-monitor). Zendesk puts audit log under Account (Zendesk link above).

---

## 2. Critique of the current Fllare Admin

What is good and should be kept: the flat paper/ink look; the environment band with "Internal tool. Every action is recorded in the audit log." (`03_overview_light.png`); the search plus Cmd-K; the funnel idea; the "Needs attention" list; the card style of System health; the typed-confirmation on delete in the API; copy-ID chips; the dot on the sidebar item that signals a problem.

What reads as amateur, with the evidence:

1. **Sidebar is five flat items with no grouping or section labels.** Overview, Signups, Workspaces, System health, Settings (every screenshot). Serious consoles group (Stripe's primary vs product vs Shortcuts sections; Zendesk's seven areas).
2. **"Signups" is an event log, not an object or a job.** The page (`04_signups_light.png`) is really an onboarding pipeline: tabs In progress 17, Abandoned 17, Expired 7, Waitlist 7, Approved 8, Completed 28, with "Furthest step" values (Company details, No domain yet, Verify domain, Prove domain, Secure account). It mixes leads (waitlist), live attempts (in progress), dead leads (abandoned, expired) and finished ones (completed, which are already organizations). "Completed 28" is a duplicate of the Workspaces list. There is no notion of "stuck for N days" even though "Last activity" is shown (e.g. "2 d ago" on a row at "Prove domain").
3. **"Workspaces" is the product's word, not the operator's word.** The subtitle says "Every customer workspace on the platform." (`06_workspaces_light.png`). Operators think in customers or organizations; Microsoft says Customers in Partner Center, Stripe says Customers, Zoho says Organization.
4. **Audit log is hidden as the last tab of Settings** (`11_settings_audit_light.png`), next to Signup mode, Invite codes, Blocklist, Operators. Audit is the control that makes the band text ("Every action is recorded") true and should be first-class. Operators (staff) is also a Settings tab; it should be Staff and access.
5. **No roles, and the audit trail proves it matters.** Both `ops@fllare.test` and `support@fllare.test` appear in the audit log; `support@` performs `settings.signup_mode` (29 Nov 15:45 and 30 Nov 04:11) and `signup.approve`. The sidebar footer shows only "Operator" for the signed-in user (`03_overview_light.png`). Compare Stripe's support roles, which "can't ... configure any product settings" (Stripe roles link).
6. **The funnel on Overview is non-monotonic.** Started 41, Email verified 25, Workspace created 7, Domain proven 6, Mail live 6, Two or more people 7 (`03_overview_light.png`). The last step is larger than the two before it, and the percentages (-39%, -72%, -14%, 0%, 0%) are step-over-step deltas that read as noise. Fix: define every stage as "reached at least this stage" within a cohort, or draw the last step as a separate adoption metric, not part of the funnel. The API's `funnel[].id` list (`started, email_verified, workspace_created, domain_proven, mail_live, two_plus_users`) supports either.
7. **Overview leads with vanity counts, not decisions.** Six KPI tiles and two charts come first; "Needs attention" is a half-width card below them (`03_overview_light.png`). Stripe's Home "surfaces important notifications, like unresolved disputes" and is customizable (Stripe basics link); Google gives an "Alerts" tile on Home (Google console map link). Put the attention list first. The two charts have no y-axis values.
8. **Alerts are dead ends.** "Outbound queue is over 100 messages ... 231 messages queued, mostly one destination" and "SPF used to pass and now fails" (`03_overview_light.png`) have no page behind them. The system page shows only "231 messages queued" and "Alert above 100" (`09_health_light.png`). There is no queue breakdown by destination or organization, no deliverability page, so an operator is told something is wrong and cannot look further. This is the single biggest missing area for an email provider (section 3, Mail operations).
9. **System health mixes four jobs on one page**: live service state, deploy information (version/build/digests), backup and restore evidence, and an error inbox (`09_health_light.png`). Also the Errors card says Operational under the heading "37 server 5xx and 41 client errors in 24 h" while the detail says "Server 5xx, last hour 0"; the status logic is not explainable at a glance.
10. **Implementation jargon in operator copy.** "Pinned digest / Running digest sha256:..." and `stalwartlabs/stalwart:v0.11.8` on the headline Mail engine card; "FLLARE_SIGNUP_MODE" and "Follow the environment (open)" in Signup mode (`10_settings_signup_mode_light.png`); raw enum values in the organization Profile ("Current provider: other", "Domain choice: email", "Planned mailboxes 22", `07_workspace_detail_light.png`); mono action codes ("workspace.suspend", "settings.signup_mode") as the only action label in the audit table. Engine identity should live under "Engine & versions", consistent with the engine independence decision.
11. **Organization detail (`07_workspace_detail_light.png`) is one long page.** Domains, People (20 rows), a 15-row Profile card, Usage, then presumably timeline and notes further down; actions are hidden in a "More" menu beside Suspend. It has no health or deliverability summary, no plan or billing area, no support context, no sending limit, no "open cases". The Profile card is sales and onboarding data (website, size, industry, provider, planned mailboxes) mixed with operational data (owner, domain proof, last active).
12. **Audit rows lack detail where it matters.** `settings.signup_mode` rows show target "—" and detail "mode=invite" with no before value, so the log cannot answer "what did it change from?" (`11_settings_audit_light.png`). "workspace.suspend" for Sable Logistics appears on 27 Nov and again on 1 Dec, with a restore in between for other orgs; there is no case or reason history view.
13. **Small finish issues.** Native browser date inputs ("dd/mm/yyyy") in filter bars (`04_signups_light.png`, `11_settings_audit_light.png`); the Review change button looks disabled (`10_settings_signup_mode_light.png`); environment band in the same blue as the accent, so "development" and primary color are visually the same thing.
14. **Missing areas** relative to every reference: Customers beyond one list (no People or Domains view), Support, Mail operations (queue, deliverability, suppressions), Trust and safety (abuse reports, restrictions, sending limits), Incidents and maintenance, Billing, Roles.

---

## 3. Proposed information architecture

### 3.1 Naming decisions (proposed; founder decides, section 6)

| Today | Proposed | Why |
|---|---|---|
| Overview | Home | Microsoft, Stripe: "Home" (links in section 1) |
| Workspaces | Organizations (customer-facing product term "workspace" stays in the product; detail page can show "Fllare workspace") | Partner Center and Stripe say Customers, Zoho says Organization |
| Signups | Onboarding (page title "Onboarding pipeline") | It is a funnel with stages and stuck cases |
| System health | Service health, inside the Platform section | Microsoft: "Service health" |
| Settings > Audit log | Audit log under Staff and access | Zendesk, Proton, Cloudflare |
| Settings > Operators | Staff (page title "Staff") | The word "Operator" stays in the API only |
| Settings > Blocklist | Blocks and suspensions, under Trust and safety | Enforcement, not configuration. Keep the name "Blocks" distinct from "Suppressions" (recipient-side) and RBL checks (reputation) |
| Settings > Invite codes | Invite codes (under Settings, or as a tab of Onboarding) | Founder's choice |

### 3.2 Sidebar

Rules: section labels in small caps; no more than 5 items under a section; a count badge only where it is a work queue (Onboarding stuck, Abuse reports open, Requests open); the dot on Service health stays; hidden sections (Revenue) are not rendered until the backend exists, rather than rendered disabled. Stripe's "Shortcuts" (pinned and recently visited) is worth adding later (Stripe basics link).

```
Home

CUSTOMERS
  Organizations
  People
  Domains
  Onboarding            [badge: stuck]

SUPPORT
  Requests              [badge: open]
  Conversations         (future: assistant handoff)

MAIL OPERATIONS
  Delivery & queue
  Deliverability
  Suppressions

TRUST & SAFETY
  Abuse reports         [badge: open]
  Blocks & suspensions
  Sending limits

PLATFORM
  Service health        [dot]
  Incidents & maintenance
  Background jobs
  Engine & versions
  Backups

REVENUE                 (hidden until billing exists)
  Plans
  Subscriptions
  Invoices

STAFF & ACCESS
  Staff
  Roles & permissions
  Audit log

SETTINGS
  Signup policy
  Invite codes
```

Phase 1 sidebar (what the existing API supports, nothing dead):

```
Home
CUSTOMERS         Organizations · Onboarding
PLATFORM          Service health   (sections inside: Services, Jobs, Engine & versions, Backups, Errors)
TRUST & SAFETY    Blocks & suspensions
STAFF & ACCESS    Staff · Audit log
SETTINGS          Signup policy · Invite codes
```

### 3.3 Per-item justification and Operator API support

Legend: **Yes** = works with the current spec; **Partial** = some of it; **New** = needs new endpoint(s). Paths are from `operator-api.yaml`.

| Item | Reference basis | Operator API today | Needs new |
|---|---|---|---|
| **Home** | Stripe Home surfaces notifications; Google Alerts tile; M365 Home cards | **Yes**: `GET /op/v1/overview` (signups, funnel, workspaces, mailboxes, storage, mailVolume, alerts); `GET /op/v1/system` for a health strip | Bounce and complaint rates, queue by destination, open cases, revenue tiles |
| **Organizations** (list) | Partner Center customer list; Google Partner Sales Console customer list (search, sort, filter, status) | **Yes**: `GET /workspaces` (`status`, `q`), `GET /workspaces.csv` | List accepts no `limit`/`offset`, no sort, no filter by domain status, size or plan, no health columns; server-side saved views |
| **Organization 360** | Stripe customer page; Partner Center customer | **Yes**: `GET /workspaces/{id}` (profile, domains with DNS records and `deliverability.regressions`, people, usage, signup, notes count); `GET /workspaces/{id}/timeline`; `GET`/`POST /workspaces/{id}/notes`; actions `suspend`, `restore`, `DELETE` (typed confirm via `x-fllare-confirm`), `undelete`, `extend-claim`, `reset-owner-access`, `transfer-ownership` | Sending stats per org (bounce, complaint, blocked), sending limit, plan/subscription, invoices, open support requests, org-level suppressions, recheck-DNS action, suspension reason and date as fields (today the reason is only in the audit trail via the `reason` body parameter; the `Workspace` schema has no suspended-at or reason field) |
| **People** (all mailboxes across orgs) | M365 Users; Zoho User management; Fastmail Users and Sharing | **Partial**: people only inside `GET /workspaces/{id}` (`email, name, role, usedBytes, quotaBytes, suspended, twoFactor, createdAt`); read-only | Cross-org search endpoint (`GET /people?q=`), person-level actions (suspend, reset 2-step, force sign-out), last sign-in |
| **Domains** (all domains) | Google Domains tile; Zoho Domain setup; Partner Center | **Partial**: per-org inside the detail payload (`domains[]` with `records.list[]` of `ok/missing/conflict/unknown`, `mxLiveAt`, `checkedAt`); list `Workspace.domain.status` is `pending/verified/records_ready/live` | `GET /domains` cross-org with filters (records failing, claim expiring, no MX live), recheck-now action, domain claim contested view (the `Signup.contested` flag exists) |
| **Onboarding** | Funnel/pipeline; Stripe Radar covers signup screening under risk (Radar link) | **Yes**: `GET /signups` (`status, choice, q, from, to, limit, offset`, plus per-status `counts`), `GET /signups/{id}` with events, `POST /signups/{id}/resend`, `/block`, `/approve`, `GET /signups.csv`, funnel from `/overview`, invites via `/invites` | Server-side "stuck" definition and dwell time per stage (computable client-side from `step` + `lastActivityAt` now), assignee/notes on signups (notes exist only for workspaces), bulk actions, nudge templates |
| **Support > Requests** | M365 Support (service requests); Partner Center support requests; Zendesk | **No** (only internal notes on workspaces) | Request intake from the customer app, status, assignee, SLA; or an integration with a helpdesk tool |
| **Support > Conversations** | Future assistant handoff | **No** | Conversation store, handoff events |
| **Delivery & queue** | Postmark/SendGrid activity | **Partial**: `queue.messages` and `queue.available` in `GET /system`; `mailVolume.sent24h/7d/30d` and `perDay` in `/overview`; `Alert.kind: queue` | Queue by destination domain, by org, oldest age, deferral reasons; message search; retry/flush/delete actions; all behind the MailEngine adapter |
| **Deliverability** | Google Postmaster Tools metrics; SendGrid bounce classes; Google thresholds | **Partial**: per-domain DNS regression list in the workspace detail (`domains[].deliverability.regressions`); jobs `deliverability` and `dmarc` visible in `/system` `jobs[]`; `Alert.kind: deliverability` | Bounce and complaint rates by org, domain and class; blocklist (RBL) checks for sending IPs; DMARC aggregate reports; Gmail/Microsoft reputation feeds; thresholds config |
| **Suppressions** | Postmark, SendGrid, Mailgun, Cloudflare (section 1.5b) | **No** | List, search, add, remove, reason, scope (platform vs org vs domain), expiry, `read_only` flag, export; engine adapter |
| **Abuse reports** | Google Alert center "Customer abuse"; Stripe Radar review queue | **No** (suspension reasons exist only as audit detail) | Abuse case entity (source: feedback loop, abuse@ mailbox, internal detection), status, assignee, outcome, linked org |
| **Blocks & suspensions** | Stripe Radar lists; Connect Risk Analyst can pause accounts | **Yes**: `GET`/`POST /blocklist`, `DELETE /blocklist/{kind}/{value}` (kinds `email, domain, free_mail, free_mail_allow`); `GET /workspaces?status=suspended`; `POST /workspaces/{id}/suspend` and `/restore` | Suspension reason, date, operator and expiry as queryable fields; person-level suspend |
| **Sending limits** | Cloudflare/Postmark rate controls; Google "Frequency/Volume Too High" class | **Partial**: `GET /settings` returns `unverifiedDailySends` (read-only) | Per-org limits, per-plan defaults, edit action, history |
| **Service health** | M365 Service health; Partner Center Service management | **Yes**: `GET /system` (engine, gateway, queue, backup, restoreTest, contractSuite, errors, jobs); `DELETE /system/errors/{fingerprint}` | Historical uptime, thresholds editable, dependency checks (DNS, object store) |
| **Incidents & maintenance** | M365 incidents vs advisories and Message center; Statuspage; incident.io | **No** (alerts exist, no incident entity) | Incident entity with lifecycle, updates feed, affected components, scheduled maintenance, public status page or integration |
| **Background jobs** | Job list | **Yes** (read-only): `jobs[]` in `/system` (`mail_scheduler, domain_checks, deliverability, dmarc, import, maintenance, purge`, with `status, lastRunAt, lastOkAt, lastError, runs`) | Run-now, pause, history |
| **Engine & versions** | n/a (engine independence decision) | **Yes**: `engine` and `contractSuite` in `/system` | Upgrade checklist, version history |
| **Backups** | n/a | **Yes**: `backup` and `restoreTest` in `/system` | Backup history, on-demand backup |
| **Revenue** | Stripe Billing; Google/Microsoft Billing | **No** (`Workspace.plan` is typed `null`, "no plans yet") | Plans, subscriptions, invoices, usage |
| **Staff** | Stripe team; Google/Microsoft roles | **Partial**: `GET /settings` returns `operators[]` (`email`, `twoFactor`) read-only, sourced from `FLLARE_OPERATORS`; `GET /auth/me` returns `email` and `idleTimeout` only | Role in `/auth/me`; staff CRUD, invite, disable, force 2-step, session list |
| **Roles & permissions** | Stripe roles | **No** | Role definitions, server-side enforcement on every endpoint, permission check responses |
| **Audit log** | Cloudflare, Proton, Zendesk | **Yes**: `GET /audit` (`operator, action prefix, q, from, to, before, limit, includeRequests`), `GET /audit.csv` (up to 50,000 rows) | Structured target type and id, before/after values, required reason, role at time of action, session id, integrity guarantee, retention policy |
| **Signup policy** | Stripe settings split by product | **Yes**: `GET /settings`, `PUT /settings/signup-mode` | Free-mail rules UI already covered by blocklist kinds |
| **Invite codes** | n/a | **Yes**: `GET`/`POST /invites`, `DELETE /invites/{id}` | None |
| **Global search** | Stripe search with filters | **Partial**: can be assembled client-side from `GET /workspaces?q=` and `GET /signups?q=` | A real `/search` endpoint returning typed results (orgs, people, domains, signups, cases) with filters like `email:` |

---

## 4. Page specs (existing Fllare Admin design language)

Common frame (unchanged): environment band at top; dark sidebar with section labels; top bar with global search and Cmd-K; page header = title, one-line purpose sentence, primary actions on the right; hairline-bordered cards on paper background; ink text; deep ink blue only for primary action, selected state and links; no shadows, glows or gradients; mono type for IDs, domains, hashes and action codes; every table row opens a detail drawer or page; relative times with absolute time on hover. Status vocabulary (use everywhere): Active, Needs attention, Suspended, Pending, Live, Degraded, Down. Severity: Critical, Warning, Info (already used by `Alert.level`). Environment band: keep; decide whether production shows a distinct treatment (decision 8).

### 4.1 Home

Purpose: answer "what needs me right now" in under 10 seconds.

Layout (12-column grid):
1. Row 1: **Needs attention** as a full-width list (max 8, grouped by severity). Each row: severity chip, one-line title, target, age, one action ("Open"). Source: `overview.alerts[]` (kinds `engine, backup, queue, errors, job, deliverability, claim`). Every alert has a destination page (Delivery & queue, Deliverability, Service health, Organization 360).
2. Row 2: **Platform strip**, 5 compact cells: Service health (worst status from `/system`), Outbound queue (messages, oldest age later), Deliverability (complaint rate, later), Backups (age in hours, `backup.ageHours`), Jobs (count failing). Each cell links to its page.
3. Row 3: **Customers** KPIs (4 tiles): Active organizations, Mailboxes, Storage used of allotted, Messages sent 24 h (all in `/overview`), each with a 30-day sparkline where `perDay` exists.
4. Row 4: left **Onboarding pipeline** (the funnel, redefined, section 2 item 6) with a "stuck" count linking to Onboarding filtered; right **Recent activity** (last 8 audit events, from `GET /audit?limit=8`).
5. Drop the two large charts or move them to Customers > Organizations as a collapsible trend strip. Add y-axis values if kept.

Actions: Refresh; click-through only. Empty state (no alerts): "Nothing needs attention. Last checked 12 s ago." with a green check, not a blank card. Error state: card-level banner "Couldn't load alerts. Retry" while other cards still render; per-card timestamps ("Updated 2 min ago") so stale data is never silent.

### 4.2 Organization 360 (detail)

Purpose: everything an operator needs to resolve a customer issue without leaving the page.

Header: name, status chip, primary domain in mono, org ID with Copy ID, plan chip (later), owner. Right side: primary action **Suspend** (or Restore), and an **Actions** menu (grouped: Access: Reset owner access, Transfer ownership; Lifecycle: Extend domain claim, Delete; Notes). Destructive actions require a reason and typed confirmation, as the API already enforces for delete (`x-fllare-confirm` = exact name). Breadcrumb: Customers / Organizations / Name.

Summary strip (4 cells, always visible): Health (domain records ok/total, any regressions), Mail (sent 24 h, sent 30 d), Storage (used of quota), People (count, % with 2-step). All from `usage`, `domains[].records`, `people[]`.

Tabs (replaces one long page): **Overview** | **People** | **Domains** | **Mail health** (later) | **Activity** | **Notes** | **Billing** (later) | **Support** (later).
- Overview: Domains card (per-domain: status chip, 3 of 4 records, MX live since, checked time, "Recheck now" later), Open flags (claim expiring in N days from `claim.daysLeft`, `contested`, deliverability regressions), Profile split into two small blocks: Account (owner, contact, created, last active, domain proof method) and Company (name, website, size, industry, previous provider, planned mailboxes), values humanized ("Previous provider: Google" not `other`).
- People: table (Name, Role, Status, 2-step, Storage, Joined), search, filter, CSV; read-only now; per-person actions later.
- Domains: records table with expected vs found, per record status (`ok, missing, conflict, unknown`), required vs optional.
- Activity: `GET /workspaces/{id}/timeline` (signup, domain, workspace, operator events), filter by kind.
- Notes: `GET`/`POST /workspaces/{id}/notes`; composer pinned at top; author and time; never shown to customer.

Empty states: no notes ("No notes yet. Notes are internal and never shown to the customer."), no regressions ("All DNS records match."). Error states: deleted org shows a restore banner with purge date (`purgeAfter`) and an Undelete action; 404 shows "Organization not found" with the ID searched; if the detail loads but timeline fails, only that tab shows the retry.

### 4.3 Onboarding pipeline

Purpose: see where prospects stall and unblock them. This is where today's Signups page lives.

Header: title "Onboarding", subtitle "Everyone who started setting up, by stage". Right: Export CSV, Invite codes (opens the invite panel), Signup policy chip showing the current mode (Open, Invite only, Closed) linking to Settings.

Top: a **stage board / summary**, one column per stage, each with a count and "N stuck": Email verified, Company details, Domain, Verify domain, Prove domain, Secure account, Workspace created, Mail live. Click a column to filter. Stage names are the existing `Signup.step` values (`company, no_domain, verify, prove, secure, created, waitlist`) mapped to operator language. Define **Stuck** as: in progress with no activity for more than X hours (default 24 h, configurable per stage). Computable today from `lastActivityAt`.

Below: the table keeps current columns (Contact, Company, Furthest step, Status, Started, Last activity) and adds **Stuck for** and **Flags** (domain contested, blocked-domain match, free-mail domain). Tabs become: Needs action (stuck + waitlist awaiting approval), In progress, Waitlist, Completed, Dead (abandoned and expired). Counts per tab come from `counts`.

Row drawer (existing): signup details and event trail (`GET /signups/{id}` events) with actions: **Resend resume link**, **Approve and send invite**, **Block email or domain**; completed signups show "Open organization".

Empty states: "No stuck signups. Everyone who started in the last 7 days is moving." Error states: action failures show the API error code translated (e.g. `signup_complete`, `waitlisted`, `free_mail_domain` have human messages).

### 4.4 Deliverability (new; Mail operations)

Purpose: protect sending reputation, which is the product for an email provider.

Header: "Deliverability", subtitle "Reputation, bounces, complaints and authentication across the platform." Scope switcher: Platform | Organization | Domain.

Rows:
1. **Reputation summary** (4 tiles): Spam complaint rate (alert at 0.10%, critical at 0.30%, following Google's published thresholds), Hard bounce rate, Blocklist status (clean or N listings across sending IPs), Authentication (share of active domains with SPF, DKIM and DMARC passing).
2. **Trend** (14/30 days): complaints, hard bounces, deferred, delivered; flat line chart with threshold lines.
3. **Bounce classes** table using SendGrid's classes (Invalid address, Technical, Content, Reputation, Frequency or volume, Mailbox unavailable, Unclassified) with a suggested action per class.
4. **Organizations at risk** (sorted by complaint rate or bounce rate, min volume threshold): org, domain, sent 7 d, complaint %, bounce %, DNS regression, **Open organization**, **Restrict sending** (links to Sending limits), **Suspend**.
5. **Authentication & DMARC**: domains failing SPF/DKIM/DMARC, DMARC aggregate summary, DNS regressions (the data in `domains[].deliverability.regressions` today).
6. **Blocklist (RBL) checks**: list of monitored IPs and domains with last check time and results.

API now: only DNS regressions per domain (workspace detail), job statuses for `deliverability` and `dmarc` in `/system`, alerts of kind `deliverability`. Everything else is new (section 3.3). Empty state: "No sending problems detected. 0 organizations above thresholds." Not-configured state: "Deliverability data source not connected" with a link to Engine & versions instead of fake zeros. Error: "Reputation data is 3 h old; the check job is failing" with a link to Background jobs.

### 4.5 Service health

Purpose: is the platform working, and if not, what is the incident.

Keep the existing card grid, which is good, and restructure around Microsoft's model (section 1.5):
- Header: overall banner (All systems operational / Some systems need attention) as now, plus "Checked just now" and Refresh.
- **Services** (cards): Mail engine, Gateway, Outbound queue, plus the Inbound side and DNS checks when available. Each card has status chip (Operational, Degraded, Down), one headline sentence, 3 to 4 facts, last checked. Remove digests and image names from the headline card; show them in Engine & versions.
- **Active incidents** (new): list with ID, title, affected component, status (Investigating, Identified, Monitoring, Resolved), started time, last update; "Create incident" for staff with permission. History tab (7 and 30 days).
- Tabs or sub-pages: Services | Incidents & maintenance | Background jobs | Engine & versions | Backups. The errors inbox ("Error groups", with Dismiss) becomes a section in Services.
- Fix status logic: if a card says Operational, its headline must not contradict it (Errors card today). Show rule text ("Degraded when queue above 100") on hover.

API now: everything except incidents (`GET /system`, `DELETE /system/errors/{fingerprint}`). Empty state for incidents: "No active incidents." Error state: if `/system` fails, show "Health check unavailable", which is itself a Critical state, not a spinner.

### 4.6 Audit log

Purpose: the trustworthy record of who did what to which object.

Header: "Audit log", subtitle "Every staff sign-in and action. Entries cannot be edited or deleted." (only say this once it is true; Proton's monitor makes that promise in https://proton.me/support/organization-monitor). Export CSV.

Filters: free text (target, detail), Staff member, Action (grouped by object: Organization, Signup, Staff, Settings, Auth), Result (ok / failed / denied), date range with a proper date picker, "Include requests" toggle (exists). Saved views: "Suspensions", "Settings changes", "Failed sign-ins".

Table: When (UTC with relative), Staff (email and role chip), Action as a human label with the code in mono below ("Suspended organization" / `workspace.suspend`), Target (name plus ID, linked), Reason, Result, IP. Row drawer: before and after values for settings and role changes, request ID, session ID, and "Open target".

API now: `GET /audit` and `.csv` cover operator, action prefix, text, dates, paging by `before`, includeRequests. New: structured target, before/after, reason as a field, role at time of action, denied-attempt logging. Empty state: "No events match these filters." Error: show the filter state and a Retry, never an empty table. Retention: decision 10.

---

## 5. Staff roles and permissions model

### 5.1 Principles (all from the references)

- Roles are job-shaped and narrow (Retool's guidance; Stripe's Refund Analyst, Dispute Analyst, Support Specialist).
- A person can hold several roles; permissions add up (Stripe: "assigned all the permissions of each individual role").
- Whoever manages access cannot silently grant themselves more: Stripe IAM Administrator "can't assign a user to the Administrator or Super Administrator role"; only the owner changes the owner. Roles that can invite are a compromise path, so protect them (Stripe warning).
- Enforcement is server-side on every Operator API route, not just hidden buttons. The UI hides what you cannot do and explains why on hover.
- Everything privileged is audited, including denied attempts.

### 5.2 Roles

| Role | Job | Can | Cannot |
|---|---|---|---|
| **Owner** (1 to 2 people) | Platform accountability | Everything, including staff and roles, signup policy, delete, transfer ownership of an organization | Delete audit entries (nobody can) |
| **Operations** | Platform and mail operations | Service health, jobs, queue actions, engine and backups views, deliverability, sending limits, extend claim, organization restore | Change roles, delete organizations, change signup policy |
| **Support** | Help customers | Search, view Organization 360, add notes, resend resume links, reset owner access, extend claim, approve invites, create invites | Suspend, delete, transfer ownership, change settings, see billing details |
| **Trust and safety** | Abuse and restrictions | Abuse reports, suspend and restore, blocks, suppression overrides, sending limits | Reset access, change roles, platform settings |
| **Read-only** (auditor, advisor) | Visibility | View everything including audit; export | Any write |
| **Finance** (when billing exists) | Billing | Plans, subscriptions, invoices | Customer data beyond billing |

Start with four roles in phase 1 (Owner, Operations, Support, Read-only) and add Trust and safety when abuse volume justifies a dedicated person, or fold its rights into Operations until then.

### 5.3 Action gating matrix (using today's endpoints)

| Action (endpoint) | Owner | Ops | Support | T&S | Read-only | Gate |
|---|---|---|---|---|---|---|
| View lists and details (`GET` everything but `/audit`) | Y | Y | Y | Y | Y | none |
| View audit, export CSV (`/audit`, `/audit.csv`) | Y | Y | own actions only | Y | Y | none; CSV export itself audited |
| Add note (`POST /workspaces/{id}/notes`) | Y | Y | Y | Y | N | none |
| Resend resume link (`/signups/{id}/resend`) | Y | Y | Y | N | N | rate limit |
| Approve signup, create invite (`/signups/{id}/approve`, `POST /invites`) | Y | Y | Y | N | N | note optional |
| Revoke invite (`DELETE /invites/{id}`) | Y | Y | Y | N | N | none |
| Extend domain claim (`/extend-claim`) | Y | Y | Y | N | N | reason; max 60 days (already in API) |
| Reset owner access (`/reset-owner-access`) | Y | Y | Y | N | N | reason; 2-step reset option requires Owner or Ops |
| Dismiss error group (`DELETE /system/errors/...`) | Y | Y | N | N | N | none |
| Block signup email or domain (`/signups/{id}/block`, `POST /blocklist`) | Y | Y | N | Y | N | reason |
| Remove block (`DELETE /blocklist/...`) | Y | Y | N | Y | N | reason |
| Suspend organization (`/suspend`) | Y | Y | N | Y | N | reason required (field exists) |
| Restore (`/restore`), undelete (`/undelete`) | Y | Y | N | Y | N | reason |
| Delete organization (`DELETE /workspaces/{id}`) | Y | N | N | N | N | reason + typed name (exists) + second approver (decision 5) |
| Transfer ownership (`/transfer-ownership`) | Y | N | N | N | N | reason + typed confirm + second approver |
| Change signup mode (`PUT /settings/signup-mode`) | Y | N | N | N | N | confirmation dialog stating current and new value; audited with before/after |
| Manage staff and roles (new) | Y | N | N | N | N | second approver for granting Owner |

Action tiers: **Tier 1** reversible and low impact (notes, resend, invites): no friction. **Tier 2** reversible but customer-visible (suspend, restore, reset access, block): reason required. **Tier 3** destructive or security-sensitive (delete, transfer, signup mode, role changes): reason, typed confirmation, optional four-eyes approval, and a notification to Owners. This extends what the API already does (typed confirmation on delete, `own_workspace` and `bootstrap_workspace` guards).

### 5.4 Audit requirements

Each event records: timestamp (UTC), staff identity and role at the time, session, IP, action code and human label, target type and ID and display name, reason, before and after for changes, result (ok, failed, denied). Denied attempts are logged. No edit or delete path, including for Owners (Proton: "nobody can delete or edit events"; its monitor cannot be disabled). Retention is a decision (Cloudflare 18 months, Proton permanent). Limit who can read the audit log if it can expose customer data (Retool's checklist warning), which is why Support sees only its own actions in the matrix above. Sign-in requires 2-step for every staff account (the Settings payload already exposes `twoFactor` per operator, and the audit log shows a `two_factor_required` result, so the mechanism exists).

Today's implementation gap: `/auth/me` returns only `email` and `idleTimeout`; operators come from the `FLLARE_OPERATORS` env variable. Roles need to be carried there first (phase 1) and enforced in the gateway, not the SPA.

---

## 6. Phased plan and decisions

### Phase 0: restructure now, no backend work

1. New sidebar (Phase 1 list in 3.2), section labels, rename: Overview to Home, Workspaces to Organizations, Signups to Onboarding, System health to Service health, Blocklist to Blocks and suspensions.
2. Promote Audit log and Staff out of Settings into Staff and access. Settings keeps Signup policy and Invite codes only.
3. Home: Needs attention first; funnel definition fixed; drop or relocate the large charts.
4. Onboarding: stage summary, "stuck" computed client-side from `step` and `lastActivityAt`, tabs Needs action / In progress / Waitlist / Completed / Dead.
5. Organization 360: tabs, summary strip, Actions menu, humanized profile values; move engine and digest details to an Engine & versions section on Service health.
6. Global search: grouped results (Organizations, Signups) via the two existing `q` parameters.
7. Copy cleanup: remove env var names, raw enums, `stalwartlabs/...` from headline cards; human labels for audit action codes (client-side map).
8. Finish: replace native date inputs; clearer Review change button; environment band decision.

### Phase 1: small, targeted backend changes

1. Staff roles: extend operator config with role, return role in `/auth/me`, enforce per route, log denied attempts.
2. Audit enrichments: structured target, before/after, required reason on Tier 2 and 3 actions.
3. Workspace fields: `suspendedAt`, `suspendedBy`, `suspendReason`; pagination on `GET /workspaces`; filters by domain status.
4. `GET /domains` and `GET /people?q=`; DNS recheck action.
5. Jobs: run-now and history.
6. Global `/search`.

### Phase 2: mail-engine data (behind the MailEngine adapter)

1. Queue by destination and organization; retry and flush actions.
2. Bounce and complaint events, classification, per-org rates; suppressions list with reasons, scope, expiry.
3. Reputation: RBL checks, DMARC aggregate reports, Postmaster-style feeds.
4. Sending limits per org and per plan.
5. Abuse report intake and cases; Trust and safety section goes live.
6. Incidents entity, maintenance windows, optional public status page.

Keep these adapter-level so the admin stays engine-independent (the standing engine independence decision).

### Phase 3: business systems

Support requests and assistant conversations; Revenue (plans, subscriptions, invoices); Shortcuts and saved views server-side; staff session management.

### Decisions needed from the founder

1. **Term for the customer entity in the admin**: Organizations (recommended), Customers, or keep Workspaces.
2. **Term for staff**: Staff (recommended for the UI) vs Operators vs Admins. The API stays `op`.
3. **Where Invite codes and Blocklist live**: recommended Invite codes in Settings (or as a panel inside Onboarding) and Blocks inside Trust and safety; alternative is to keep both in Settings as originally sketched.
4. **How many roles at launch**: recommended Owner, Operations, Support, Read-only; add Trust and safety and Finance later.
5. **Four-eyes approval** for delete, ownership transfer and Owner grants: yes or no, and who approves while the team is small.
6. **Support**: build requests and conversations in the admin, or integrate a helpdesk product and link out (Zendesk keeps support config in its own Admin Center; Partner Center links out to the Microsoft 365 admin center for service details).
7. **Status page**: build incidents inside the admin and publish, or use a hosted tool (Statuspage, incident.io are the two I reviewed) and link it.
8. **Environment band**: keep ink blue in all environments, or production shows a distinct, sober treatment so "development" is never confused with the accent color.
9. **Hidden vs disabled future sections**: recommended hidden until real.
10. **Audit retention**: fixed period (Cloudflare 18 months) or permanent (Proton).
11. **"Sign in as customer" support tool**: recommended not at launch. If built, log it as a Tier 3 action with customer-visible notice (Proton logs admins signing in as users as a distinct audited event).
12. **Deliverability thresholds**: adopt Google's 0.10% and 0.30% spam rate numbers as platform defaults.

---

## 7. Source list (pages opened or returned by search)

- Google Admin console map: https://knowledge.workspace.google.com/admin/getting-started/admin-console-map
- Google Alert center: https://knowledge.workspace.google.com/admin/security/view-alert-details
- Google admin roles: https://knowledge.workspace.google.com/admin/users/about-administrator-roles
- Google Partner Sales Console quickstart: https://knowledge.workspace.google.com/reseller/workspace/console/google-workspace-quickstart-for-resellers ; https://support.google.com/channelservices/answer/9400042 ; https://support.google.com/work/reseller/answer/6182374
- Google sender guidelines: https://support.google.com/a/answer/81126 ; Postmaster Tools: https://support.google.com/mail/answer/9981691
- Microsoft 365 admin center: https://learn.microsoft.com/en-us/microsoft-365/admin/admin-overview/admin-center-overview ; Service health: https://learn.microsoft.com/en-us/microsoft-365/enterprise/view-service-health
- Microsoft Partner Center: https://learn.microsoft.com/en-us/partner-center/customers/customers-overview ; https://learn.microsoft.com/en-us/partner-center/customers/check-service-health ; https://learn.microsoft.com/en-us/partner-center/customers/report-problems-on-behalf-of-a-customer
- Zoho Mail: https://www.zoho.com/mail/admin-console.html ; https://www.zoho.com/blog/mail/getting-started-with-zoho-mail-admin-console.html
- Fastmail: https://www.fastmail.help/hc/en-us/articles/360058752594-Managing-users-as-an-admin (search result: admin-only settings, combined login log)
- Proton: https://proton.me/support/organization-monitor
- Stripe: https://docs.stripe.com/dashboard/basics ; https://docs.stripe.com/dashboard/search ; https://docs.stripe.com/radar ; https://docs.stripe.com/get-started/account/teams/roles
- Cloudflare: https://developers.cloudflare.com/fundamentals/account/account-security/review-audit-logs/ ; https://developers.cloudflare.com/email-service/concepts/suppressions/
- Postmark: https://postmarkapp.com/support/article/903-an-address-has-been-marked-as-inactive-how-can-i-reactivate-it ; https://postmarkapp.com/support/article/1157-how-to-fix-spam-complaints
- SendGrid: https://www.twilio.com/docs/sendgrid/ui/sending-email/index-suppressions ; https://www.twilio.com/docs/sendgrid/ui/analytics-and-reporting/bounce-and-block-classifications
- Mailgun: https://help.mailgun.com/hc/en-us/articles/360012287493 (search result)
- Zendesk: https://support.zendesk.com/hc/en-us/articles/4581766374554-Using-Admin-Center
- Retool: https://docs.retool.com/permissions/concepts/permissions-best-practices ; https://docs.retool.com/education/coe/customer-resources/security-checklist (search result)
- Statuspage: https://www.atlassian.com/software/statuspage ; example public incident: https://status.openai.com/incidents/b6tkh7zdsgwc
- incident.io: https://incident.io/status-pages (marketing page screenshot only)
- Vercel RBAC: https://vercel.com/docs/rbac (page opened; it only links to role details, so no role claims are made from it)

---

## 8. Reference screenshot index (`refs/`, all 1440x900 captured with Playwright, channel chrome)

| File | What it shows |
|---|---|
| 01-google-admin-console-map.png | Google Admin console map, Home tile list |
| 02-google-alert-center.png | Google Alert center alert types |
| 03-google-admin-roles.png | Google admin roles page |
| 04-m365-admin-center-nav.png | M365 admin center left-nav table |
| 05-m365-service-health.png | M365 Service health doc |
| 05b-m365-service-health-ui.png | **M365 Service health UI** (issues to act on, active issues, ID, type, updated) |
| 06-partner-center-customers.png | Partner Center Customers workspace |
| 07-partner-center-service-health.png | Partner Center per-customer service health |
| 08-zoho-mail-admin-console.png | Zoho Mail Admin Console marketing hero |
| 08b-zoho-admin-dashboard-ui.png | **Zoho admin console section list** |
| 09-zoho-admin-overview-blog.png / 09b-zoho-blog-ui.png | Zoho admin overview article |
| 10-postmark-suppressions.png | Postmark suppression reactivation |
| 11-sendgrid-suppressions.png | SendGrid suppressions overview |
| 12-sendgrid-bounce-classes.png | SendGrid bounce and block classes |
| 13-cloudflare-email-suppressions.png | Cloudflare suppression reasons and scopes |
| 14-cloudflare-audit-logs.png | Cloudflare audit logs |
| 15-stripe-dashboard-basics.png | Stripe Dashboard navigation doc |
| 16-stripe-radar.png | Stripe Radar doc map |
| 17-stripe-roles.png | Stripe roles doc |
| 18-stripe-radar-marketing.png / 18b-stripe-radar-ui.png | Stripe Radar marketing and product UI |
| 19-zendesk-admin-center.png | Zendesk Admin Center sections |
| 20-proton-org-monitor.png | Proton organization monitor |
| 21-retool-permissions.png | Retool permissions best practices |
| 22-statuspage.png / 22b-statuspage-ui.png | Statuspage marketing |
| 23-incidentio-status-pages.png / 23b-incidentio-statuspage-ui.png | incident.io status pages |
| 24-google-sender-guidelines.png | Google sender thresholds |
| 25-google-postmaster.png | Postmaster Tools help |
| 26-fastmail-admin-users.png | Fastmail admin users |
| 27-vercel-rbac.png | Vercel RBAC |

Quality note: most captures are doc pages, not product UI, because consoles themselves are behind login. The ones that show real product UI are 05b (Microsoft), 08b (Zoho nav), 18b (Stripe), 23b and 22b (status pages, marketing renderings). For the founder reference board, consider adding screenshots from your own free-tier accounts (Stripe test mode, Google Workspace trial, Postmark trial); I did not sign up to any service.

---

## 9. Limits of this study

- Not found or not verified: a Zoho partner/reseller panel (searched, no result); Netlify and Intercom admin structure (not researched in this pass); Cloudflare dashboard navigation (only its account, audit and email-suppression docs were read); Statuspage's own definitions of component statuses; Postmaster Tools per-dashboard detail beyond the four named dashboards; Mailgun and Retool's security checklist are from search-result summaries only. None of these are used as sole evidence.
- Provider-internal consoles of Google, Microsoft or Fastmail staff are not public; recommendations that go beyond customer and partner consoles (Trust and safety, Mail operations) draw on Stripe Connect and Radar, and on the suppression and deliverability tooling of Postmark, SendGrid, Mailgun and Cloudflare.
- Screenshots of Fllare Admin are mock data (`.example` domains, repeated names); observations about data are about the UI behavior, not real customers.
