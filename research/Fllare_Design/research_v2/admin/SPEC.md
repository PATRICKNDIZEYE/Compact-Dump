# Fllare Admin Console: build spec (v2)

Goal: an admin console that reads as a paid business product, dense and complete, not a people table plus a DNS tab. Everything below is adapted to our palette: paper bg #FAF9F6, panels #F1EEE9, ink #111, hairlines #DEDBD6, ONE accent ink blue (~#0007CB) used only for selection, focus, links and primary buttons. Flat: no shadows, glows or gradients. shadcn/ui + Tailwind, Geist + Geist Mono. No location/residency messaging.

Reference images are in this folder; each pattern cites `file` and URL (full URL table in SOURCES.md). Short URL keys: ZA = https://www.zoho.com/mail/help/adminconsole/ (+page), MS = learn.microsoft.com admin docs, GW = workspace.google.com/products/admin, ST = docs.stripe.com/invoicing/dashboard, VC = vercel.com/docs/rbac/managing-team-members.

What the references taught us, in one paragraph: the paid-product feel comes from (1) a persistent left rail with ~10 sections, (2) every list page having the same toolbar (primary Add, Import, Export, Bulk, Filter, Total count) and dense two-line identity rows, (3) status shown as words+icon not just dots, (4) detail pages with their own grouped sub-nav, (5) setup flows (domains/DNS) shown as numbered instructions with a Verify button and per-record health, (6) a dashboard that mixes counts, one chart and plan/renewal info. Zoho is the closest functional analogue (email-first admin); Microsoft shows the reports and nav-grouping depth; Stripe sets the table craft bar.

## 1. Shell and layout (1440x900 reference)

- Top bar 48px, bg paper, bottom hairline. Left: Fllare mark + org switcher ("Acme Ltd" with chevron). Center: global admin search, 480px wide, 32px tall, placeholder "Search users, groups, domains, settings" with `/` key hint (Geist Mono 11px chip). Right: Help, Notifications (count badge in ink, not red), "Back to mail" ghost button, avatar. Refs: `zoho-admin-dashboard-overview.png` (quick-access search in header, bell, help), `ms365-admin-home-dashboard-tiles.png` (centered search bar in top bar). URLs: ZA amazon-workmail-to-zoho-mail-migration.html; MS add-users.
- Left rail 232px wide, bg panels #F1EEE9, right hairline. Sections as text+16px icon rows, 32px row height, 13px Geist 500. Active row: bg paper, 2px ink-blue left edge; text stays ink, blue only on the edge and icon (selection). Collapsible to 56px icon-only (button at bottom). Refs: `ms365-admin-home-simplified-nav.png` (grouped nav with expandable Users sub-items), `zoho-admin-dashboard-overview.png` (collapse control bottom-left, 10 rails). URLs as above.
- Content area: fluid, max 1200px, padding 24px sides, 20px top. Page header row: title 20/28 Geist 600, optional subtitle 13px muted, right-aligned actions. Header sits on a hairline; sticky on scroll (z above tables). Do NOT center narrow columns on list pages; lists and tables use the full 1200px. Settings-form pages use a 720px column left-aligned inside the 1200 area, with an optional 280px right "About this setting" panel to fill the width (see 5).
- Type scale: page title 20/28; section title 14/20 600; body 13/20; table cell 13/20; meta 12/16 muted (#6B6862); IDs, IPs, DNS values in Geist Mono 12px. Spacing grid 4px; row paddings 8/12.
- Density: table rows 44px (two-line identity rows) or 36px (single-line). Cards 16px padding, 8px radius, 1px hairline, bg paper (or panels on paper-bg pages). Never use shadows; use hairlines and bg steps only.

## 2. Information architecture (left rail)

Overview, People (Users, Groups & lists, Invitations, Roles), Domains (Domains, DNS & deliverability), Mail (Routing & policies, Spam & quarantine, Shared mailboxes, Retention), Security (Authentication, Sessions, Password policy, Allowed IPs, Audit log), Reports (Usage, Email traffic, Deliverability), Billing (Plan & seats, Invoices, Payment methods), Integrations (Apps, API keys, Webhooks, Migration), Settings (Organisation profile, Branding). Footer: Help centre, Status.
Cited: nav depth and grouping `ms365-admin-home-simplified-nav.png` (MS add-users), 10-item rail `zoho-admin-dashboard-overview.png` (Dashboard, Organization, Domains, Users, Groups, Data Migration, Mail Settings, Security & Compliance, Subscription, Other app settings), Security submenu list `zoho-security-nav-smime-toggle.jpg` (ZA security.html: TFA, Allowed IP Addresses, Password Policy, SAML, Suspicious Login, S/MIME, Idle Session Timeout).

## 3. Pages

### 3.1 Overview
Layout: 12-col grid, 24px gutters.
- Row 1: org identity strip (logo tile 64px, org name 20px, primary domain, plan chip "Business", renewal date, seats "43 of 50", "Manage plan" link). Ref: `zoho-admin-dashboard-overview.png` (name, super-admin email, plan, subscription duration, renewal date) ZA amazon-workmail page.
- Row 2: 4 stat tiles (domains, users, groups, seats), each 100px tall: 11px uppercase label, 28px number, 12px delta/secondary ("2 pending invites"). No colored bottom borders (Zoho uses them; we use a hairline only; blue number only if it is a link). Ref: same image.
- Row 3: left 5-col "Users summary" (stacked bar, not donut: Active / Inactive / Suspended with counts) and right 7-col "Email traffic" line chart (Incoming, Outgoing, Spam/blocked), range select (Last 7 days default; 24h, 30d), totals row under chart. Ref: `zoho-admin-dashboard-overview.png`, `ms365-usage-reports-overview.png` (period select "Past 30 days", multi-series line, "View more" ghost buttons).
- Row 4: "Needs attention" list (card): unverified domain, missing SPF/DKIM/DMARC, users without 2FA, storage over 90%, failed deliveries. Each row: status icon, sentence, action link (blue). Ref: `zoho-domains-list-status.jpg` (status messages as actions), `gws-admin-console-hero-tiles.png` (Alerts tile).
- Row 5: Quick actions bar under header (Add user, Reset password, Add group, Add domain) as ghost buttons with icons. Ref: `ms365-admin-home-dashboard-tiles.png` command bar (Add a user, Reset password, Add a group). Billing tile "Next invoice" with View invoices. Ref MS tile.
- States: loading skeletons (hairline bars), empty org (setup checklist replaces Row 3: Add domain, Verify DNS, Create users, Migrate mail), error banner inline.
- Backend: Row 2 users count = existing list users; domains count/groups/seats/traffic = NEW.

### 3.2 Users list (core page)
- Header: "Users" + total count chip; primary "Add user" (blue solid), secondary "Invite", "Import CSV", "Export", overflow. Ref: `zoho-users-list-bulk-actions.jpg` (Add, Invitees, Import, Export, Bulk Delete, Filter, Total users: 45) ZA adding-users.html.
- Tabs under header: Active, Invited, Suspended, Deleted (counts). Ref: MS Users sub-items Active/Contacts/Guest/Deleted in `ms365-admin-home-simplified-nav.png`; Stripe tabs All/Draft/Outstanding/Past due/Paid in `stripe-invoices-table-row-menu.png`.
- Filter bar (36px): search input (name/email), Filter popover (Role: Owner/Admin/Billing/Member; Status; Domain; 2FA on/off; Last sign-in range; Storage >80%), applied filters as removable chips; view switch "Default / Storage". Refs: `zoho-users-filter-menu.jpg` (role, active, inactive, blocked, expired, domains), `zoho-users-default-storage-view.jpg`.
- Table columns (44px rows): checkbox | Name+email (avatar 28px, name 13/600, email 12 muted, "+N" alias chip) | Role | Status (icon+word) | 2FA | Storage (used/quota with 4px bar, Geist Mono) | Last sign-in | row menu. Column chooser at header right. Sticky header, row hover bg #F1EEE9, selected row bg ink-blue at 6% + blue checkbox. Pagination footer 50/page, "1-50 of 245". Refs: `zoho-users-list-bulk-actions.jpg` (Name & Email, Last Sign In, Contact, Location, Status, column chooser icon), `zoho-groups-shared-mailbox-list.png` (colored initials avatar, bold name over email, column chooser). 
- Bulk action bar replaces toolbar when rows selected (blue-edged strip): "3 selected" | Suspend | Reset password | Change role | Add to group | Delete | Clear. Ref: Zoho "Bulk Delete" in toolbar (we do contextual, a step above).
- Row menu: Open, Reset password, Suspend/Reactivate, Sign out everywhere, Delete (danger text).
- Add user: right-side 480px sheet for quick add (first/last, username @ domain select, password with Auto-generate, role select, checkboxes "Email credentials", "Force change on first sign-in", "Show more fields" collapsed). Sticky footer with Cancel / Add user. Zoho uses a full page; sheet keeps list context. Ref: `zoho-add-user-form.png` (fields, Auto-generate link, role, two checkboxes, "Show additional fields", footer Add). URL ZA adding-users.html.
- Empty: illustration-free, "No users yet" + Add user + Import. Error: row-level inline retry.
- Backend: list/create/delete users EXIST. NEW: status filter, role, 2FA flag, quota used, last sign-in, aliases count, suspend, pagination/search params, bulk endpoints, CSV import, invites.

### 3.3 User detail
- Route /admin/users/:id. Header: back arrow, user switcher dropdown (prev/next within list), avatar 40px, name, email + copy icon, status chip, role chip; right: Reset password (secondary), Suspend, overflow (Delete). Ref: `zoho-user-detail-delegation-tab.jpg` (back arrow + name/email + user dropdown + copy icon).
- Left sub-nav 200px (grouped like Zoho): Profile; Aliases & forwarding; Groups; Mailbox (Quota, Delegation, Auto-reply, Signature); Security (2FA, Sessions, Allowed IPs, Password); Activity. Ref: same image (Personal Information, Groups, Mailbox Settings > Email Alias, Forwarding, Email Policy, Delegated to, Mailbox Actions, Out of Office, Signature; Incoming/Outgoing Email Settings) and `zoho-user-detail-delegation-tab.jpg`.
- Profile tab: fields in 2-col form (first, last, display name, job title, phone, role). Aliases: table with Add alias (inline row input). Delegation: table (Delegate, Delegated by, Permission Read/Write, Send as/on behalf, Status) with Add + Filter, total count in toolbar. Ref: `zoho-user-detail-delegation-tab.jpg`.
- Security tab: 2FA status + "Require setup" action, active sessions list with Revoke, last 10 sign-ins table, "Reset password" and "Force sign-out". Ref: `zoho-security-suspicious-login-log.jpg` columns; `zoho-user-detail-security-tab-table.jpg` (settings/).
- Mailbox quota card: bar + number input (GB) + Save. Danger zone card at bottom of Profile (Suspend, Delete mailbox with type-email-to-confirm dialog).
- Backend: all NEW except reset password (EXISTS) and delete (EXISTS).

### 3.4 Groups and lists
- List page identical toolbar (Create, Export, Filter, Total). Columns: Name+address (colored initials tile 32px) | Type (Distribution / Shared mailbox) | Who can send (Everyone / Org / Members / Moderators) | Members | Pending moderation. Ref: `zoho-groups-shared-mailbox-list.png` (Access Level, Member count, Moderation), Groups submenu Distribution List / Shared Mailbox. URL ZA collaborative-inbox-settings.html.
- Group detail: left sub-nav (General, Members, Incoming settings, Moderation, Advanced: Permissions, Notifications, Aliases, Delivery). Members table: member, role (Owner/Moderator/Member), status, post approval, "send from group address", Add/Import/Export/Bulk Remove toolbar. Refs: `zoho-group-members-table.png`, `zoho-group-general-settings.jpg`. URL ZA group-settings.html.
- Create flow: 2-step (details, members) with sticky footer "Proceed / Create". Ref: collaborative-inbox pages (Select Members step).
- Backend: NEW (Stalwart principals of type group/list).

### 3.5 Domains and DNS
- Domains list: columns Domain (primary star) | Status | Records health (MX SPF DKIM DMARC as 4 small icons) | Users count | Added | actions (View DNS records link in blue, delete). Status text with icon, amber for "Yet to configure SPF", green "Verified". Primary domain pinned with filled star. Refs: `zoho-domains-list-status.jpg` (status messages, registrar, View DNS records, trash), `zoho-domains-add-modal.jpg`.
- Add domain: modal 440px, one field + Add. Then wizard (2 steps: Verify ownership, Configure mail). Ref `zoho-domain-verify-cname-wizard.jpg` (stepper header, method dropdown: TXT recommended / CNAME / HTML file, instruction list, Verify + "Send to your DNS admin" secondary). URL ZA domain-verification.html.
- DNS records panel: tinted panel (#F1EEE9) containing numbered steps and a table Type | Host | Priority | Value (Geist Mono, copy icon on host and value, blue "Copied" feedback). Per-record status (Detected / Missing / Mismatch) and "Verify records" primary + "Send to DNS admin" (mailto/share) + "Regenerate" for DKIM. Refs: `zoho-dns-mx-records-table.jpg`, `zoho-dns-dkim-selector.jpg`. URLs ZA configure-email-delivery.html, dkim-configuration.html.
- Health check card: one line per check (MX, SPF, DKIM, DMARC, MTA-STS) with pass/warn/fail icon, plain-language message, "View record" link; "Re-check" button, last-checked time. Ref: `zoho-toolkit-email-health-checker.png`. URL ZA zoho-toolkit.html.
- Backend: DNS records EXISTS. NEW: add/remove domain, verify (live DNS lookup), per-record status, DKIM key generate/rotate, MTA-STS, DMARC aggregate report parsing (later).

### 3.6 Mail policies and routing (must-have: limits; later: rest)
- Policy form pattern: stacked rows, each with 13px label, 12px helper line under it, control at right or below (numeric with range hint "1-100", size with unit select, toggle). Ref: `zoho-mail-policy-limits-form.jpg` (max message size, max emails/minute 1-100, "Mailbox delegation access" toggle with helper). URL ZA mailbox-delegation-admin-settings.html.
- Pages: Limits (max message size, rate limit per user), Spam & quarantine (list with release/delete), Allow/Block lists, Routing and forwarding rules, Retention. Quarantine table columns: Received, From, To, Subject, Reason, Actions.
- Backend: NEW (Stalwart settings/sieve, queue, quarantine).

### 3.7 Security
- Left sub-nav inside the Security area (use page-level secondary nav 200px): Authentication, Sessions, Password policy, Allowed IPs, Login activity, Audit log. Ref: `zoho-security-nav-smime-toggle.jpg` (secondary list), `zoho-security-suspicious-login-log.jpg` (nav + content).
- Authentication: Setting block = H1 with inline toggle, one paragraph, optional checkbox options (Zoho pattern: title + switch inline, e.g. "S/MIME [on]"). Our version: Require 2FA for everyone (segmented: Off / Admins / Everyone, with grace period select 7/14/30 days), allowed methods (TOTP, passkey, recovery codes), "Users without 2FA: 12" with link to filtered users. Ref: `zoho-security-nav-smime-toggle.jpg`. SSO/SAML: later card "Single sign-on" with Configure.
- Password policy: min length, require mix, expiry days, history, lockout threshold; each a row (see 3.6 pattern); "Preview what users see" text. 
- Sessions: org-level idle timeout select (15m..24h..never), table of active sessions (user, device, IP, last seen, Revoke), "Sign out all users" danger.
- Allowed IPs: table + Add CIDR; warning banner "Include your current IP" before enabling.
- Login activity (Suspicious login): toggle "Alert users on unusual sign-in", Filter, table: avatar+name/email | Login time | Location (city, country only as data, not messaging) | Source (Web, IMAP, SMTP, App password) | IP (mono). Ref: `zoho-security-suspicious-login-log.jpg`. 
- Backend: all NEW (auth events, sessions, policy store, TOTP/WebAuthn). Biggest gap.

### 3.8 Audit log (no direct reference captured; derived from Zoho login log + Stripe table craft)
- Toolbar: date range select (Last 24h default), Actor search, Event type multiselect (user.created, user.deleted, password.reset, domain.added, setting.changed, login.failed), Target, IP; Export CSV. Applied filters as chips.
- Columns: Time (Geist Mono, UTC toggle) | Actor (avatar+email) | Event (mono token + human sentence) | Target | IP | Result chip. Row click opens right 420px drawer with full JSON payload (Geist Mono 12px, copy button).
- Pagination via cursor; live "tail" toggle later. Ref for table craft: `stripe-invoices-table-row-menu.png`.
- Backend: NEW (gateway must write admin events to an append-only store; Stalwart logs for auth).

### 3.9 Reports
- Usage page: left product sub-nav 200px (Overview, Email, Storage, Sign-ins), period select top-right, hero multi-line chart full width, then 4 "stat + small chart + View more" blocks. Ref: `ms365-usage-reports-overview.png`. Per-user report = same table pattern with export.
- Charts: single hue family. Use ink #111 and ink-blue plus greys; no gradients/area fills under lines (Zoho uses them; skip).
- Backend: NEW (metrics from Stalwart telemetry/queue/logs; per-user counts).

### 3.10 Billing
- Plan & seats: plan card (name, price per seat, billing cycle, renewal date) + seats table "Total / Used / Available" + add-on rows (Extra storage 1GB/5GB...) each with total/used/available. Ref: `zoho-plan-seats-addons.png`. URL ZA user-settings.html. Actions: Change plan, Add seats (inline stepper), Cancel (danger text link).
- Invoices: table Number (mono) | Date | Amount | Status chip (Paid/Open/Failed) | Download PDF; tabs All/Open/Paid; row menu (Download PDF, View). Ref: `stripe-invoices-table-row-menu.png` (ST). Payment methods list card with default chip. Billing contact + tax ID form.
- Backend: NEW (billing provider integration; likely Stripe). Seats count derivable from users list.

### 3.11 Integrations / Migration (later)
- Migration wizard 3 steps (Server details, Settings, Create) with stepper and source select (IMAP, Google, Microsoft). Ref: `zoho-domain-verify-cname-wizard.jpg` for stepper style. API keys table + Create key dialog showing secret once. Webhooks later.

## 4. Component inventory (shadcn mapping)
Sidebar (custom, shadcn Sidebar), Table (TanStack + shadcn Table), DropdownMenu, Popover+Command (filter), Tabs, Sheet (add user, audit drawer), Dialog (confirm delete: type name), Badge (status; outline only, no fills except muted), Switch, Checkbox, Select, Input, Textarea, Tooltip, Toast (Sonner, bottom-left, flat), Progress (4px), Skeleton, Calendar/DateRange. Charts: Recharts, flat strokes.

Status colors (semantic, small icon only; not accent): success #1F7A4D, warning #A15C00, danger #B3261E. Text stays ink. Accent blue is reserved for selection/focus/links/primary.

## 5. Filling the width on settings-type pages
Zoho/MS settings pages leave huge white; we avoid it: 720px form column + 320px right rail with "About this setting", current status summary, and related links; below the form, a "Recent changes" mini audit list for that setting. This is our own composition; no external reference.

## 6. Priority
Must-have for v2 (ship together): shell+nav, Overview, Users list (+filters, bulk, add sheet), User detail (Profile, Aliases, Security basics, Danger zone), Domains list + verify + DNS records + health check, Groups list/detail, Security (2FA enforcement, password policy, sessions, login activity), Audit log, Billing (Plan & seats, Invoices).
Later: Reports beyond overview, SSO/SAML, delegation, quarantine/spam tuning, retention/eDiscovery, migration wizard, webhooks, custom roles, branding.

## 7. Backend gap table (gateway = Rust over Stalwart)
| Need | Status |
|---|---|
| List/create/delete users, reset password, DNS records | EXISTS |
| Pagination, search, filters on user list; role; status; suspend; last sign-in; quota used | NEW |
| User detail GET/PATCH, aliases, forwarding, quota set | NEW (Stalwart principal API likely covers; verify) |
| Groups/lists CRUD + members | NEW (Stalwart groups/lists) |
| Domain add/remove/verify + per-record health + DKIM rotate | NEW (DNS records read exists) |
| Roles/permissions (Owner, Admin, Billing, Member) | NEW, gateway-side RBAC |
| 2FA enforcement, TOTP/passkeys, sessions, password policy, allowed IPs | NEW |
| Audit log store + query | NEW |
| Overview metrics, traffic/usage reports | NEW (Stalwart metrics/queue) |
| Billing/seats/invoices | NEW (external billing provider) |
| Invites, bulk ops, CSV import/export | NEW |
