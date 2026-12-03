# Admin research: sources

Captured 30 Nov 2026 with Playwright (channel chrome, 1440x900 viewport, DSF 2). Help-centre images were downloaded at native resolution (not re-rendered), so sizes vary. Only public docs/marketing pages; no logins.

| File | What it shows | Source page |
|---|---|---|
| zoho-admin-dashboard-overview.png | Dashboard: org header, 4 count tiles, donut, traffic line chart, date range | https://www.zoho.com/mail/help/adminconsole/amazon-workmail-to-zoho-mail-migration.html |
| zoho-users-list-bulk-actions.jpg | Users list: toolbar (Add, Invitees, Import, Export, Bulk Delete, Filter), total count, columns | https://www.zoho.com/mail/help/adminconsole/adding-users.html |
| zoho-add-user-form.png | Add user full-page form, auto-generate password, role, force-change checkbox, sticky footer | https://www.zoho.com/mail/help/adminconsole/adding-users.html |
| zoho-users-filter-menu.jpg | Users filter dropdown (roles, active/inactive/blocked/expired, domains) | https://www.zoho.com/mail/help/adminconsole/user-settings.html |
| zoho-users-default-storage-view.jpg | Users list view switch: Default view vs Storage view | https://www.zoho.com/mail/help/adminconsole/user-settings.html |
| zoho-plan-seats-addons.png | Plan Details: total/used/available seats + add-on table | https://www.zoho.com/mail/help/adminconsole/user-settings.html |
| zoho-groups-shared-mailbox-list.png | Groups list: avatar tile, access level, member count, moderation | https://www.zoho.com/mail/help/adminconsole/collaborative-inbox-settings.html |
| zoho-group-members-table.png | Group detail: left sub-nav + members table (role, status, post approval) | https://www.zoho.com/mail/help/adminconsole/group-settings.html |
| zoho-group-general-settings.jpg | Group General tab: name, email, description, avatar | https://www.zoho.com/mail/help/adminconsole/group-settings.html |
| zoho-domains-list-status.jpg | Domains list with status text (Yet to configure SPF / MX), registrar, expiry, View DNS records | https://www.zoho.com/mail/help/adminconsole/domains.html |
| zoho-domains-add-modal.jpg | Add domain modal over the list | https://www.zoho.com/mail/help/adminconsole/add-domains.html |
| zoho-domain-verify-cname-wizard.jpg | 2-step verify wizard, method dropdown (TXT / CNAME / HTML file), record table, Verify + Send to DNS admin | https://www.zoho.com/mail/help/adminconsole/domain-verification.html |
| zoho-dns-mx-records-table.jpg | MX records table in a tinted instruction panel with numbered steps | https://www.zoho.com/mail/help/adminconsole/configure-email-delivery.html |
| zoho-dns-dkim-selector.jpg | DKIM TXT record with Verify / Send to DNS admin / Regenerate | https://www.zoho.com/mail/help/adminconsole/dkim-configuration.html |
| zoho-toolkit-email-health-checker.png | Email health check: per-record pass/warn/fail lines | https://www.zoho.com/mail/help/adminconsole/zoho-toolkit.html |
| zoho-user-detail-delegation-tab.jpg | User detail: back arrow + user switcher, grouped left sub-nav, delegation table | https://www.zoho.com/mail/help/adminconsole/mailbox-delegation-admin-settings.html |
| zoho-mail-policy-limits-form.jpg | Policy form: inline-help rows, numeric inputs with ranges, toggle | https://www.zoho.com/mail/help/adminconsole/mailbox-delegation-admin-settings.html |
| zoho-security-suspicious-login-log.jpg | Security sub-nav + login-activity log (user, time, location, source, IP) with Filter | https://www.zoho.com/mail/help/adminconsole/security.html |
| zoho-security-nav-smime-toggle.jpg | Security nav list (TFA, Allowed IPs, Password Policy, SAML, Suspicious Login, S/MIME, Idle Session Timeout); heading + toggle + checkbox | https://www.zoho.com/mail/help/adminconsole/security.html |
| ms365-admin-home-dashboard-tiles.png | Dashboard card grid, billing tile, command bar | https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/add-users |
| ms365-admin-home-simplified-nav.png | Left nav groups: Home, Users (Active/Contacts/Guest/Deleted), Teams & groups, Billing, Setup | https://learn.microsoft.com/en-us/microsoft-365/admin/add-users/add-users |
| ms365-usage-reports-overview.png | Reports: product sub-nav, period selector, active-users line chart, 4 stat+chart blocks | https://learn.microsoft.com/en-us/microsoft-365/admin/activity-reports/activity-reports |
| gws-admin-console-hero-tiles.png | Google Admin console tile preview (Users 16/55 + links, Billing, Domains, Alerts) | https://workspace.google.com/products/admin/ |
| stripe-invoices-table-row-menu.png | Craft benchmark: dense table, status chips, row action menu, tabs | https://docs.stripe.com/invoicing/dashboard |
| vercel-assign-project-role-card.png | Form card: grey card, header, two selects, add-another, footer with primary button | https://vercel.com/docs/rbac/managing-team-members |
| linear-enterprise-initiatives-table.png | Dense data table with health/progress columns (dark) | https://linear.app/enterprise |

## Not captured (and why)
- Google Workspace Admin console help pages (support.google.com/a): no screenshots exposed to the scripted fetch; only the marketing hero tiles were usable.
- Slack admin help: images are annotated illustrations, not real UI. Notion help: mobile mock only. GitHub docs, Stripe team settings, Vercel audit log: no usable images returned. Linear docs: videos only; one frame each extracted for settings (see settings/SOURCES.md).
- No audit-log screenshot with filters from a Tier-1 vendor was obtainable; Zoho's login-activity log is the closest. The audit-log spec uses that plus general knowledge, flagged as "no direct reference".
