---
id: move-from-google
title: Move from Google Workspace
summary: An honest plan for moving mail, contacts and calendars from Google Workspace or Gmail, including when password import won't work.
keywords: google workspace, gmail, g suite, migrate, move, switch, import, app password, oauth, imap, cutover
category: Moving in
order: 2
updated: 2026-12-03
---
{{brand}} copies mail over **IMAP with a password or app password**. That works for many Gmail accounts, but Google limits it for Google Workspace work accounts. Read this first so the move has no surprises.

## Will password import work for you?

- **Personal Gmail**: usually yes, with an **app password**. App passwords need 2-Step Verification on the Google account.
- **Google Workspace work accounts**: often no. Since **March 14, 2025**, Google Workspace requires OAuth ("Sign in with Google") for third-party apps that use IMAP, and {{brand}}'s import does not sign in that way. App passwords also need 2-Step Verification and may not be available for work accounts if your Google admin has turned them off.

If your accounts are Google Workspace, **[talk to a person](/help/contact-support) at {{brand}} to plan the move** before you start. Everything else on this page (domain, contacts, calendars, cut-over) still applies.

## The plan

1. **Connect your domain** without touching MX: add the ownership, SPF, DKIM and DMARC records and wait for **records ready**. Google's records can stay until the switch. See [Connect your domain](/help/domain-overview).
2. **Add your people** in **Admin › People**. See [Invite your team](/help/team-invites).
3. **Copy mail** where password import works: **Admin › Import** (whole team) or **Settings › Import mail and contacts** (one person). Choose **Gmail / Google Workspace**, use the full address and the app password, **Test connection**, then **Start import**. Gmail labels become folders; a message with two labels is copied once and shows in both.
4. **Switch MX** to {{brand}} and remove Google's MX entries. See [Switch your MX](/help/mx-switch).
5. **Wait a few hours**, because other servers cache the old MX, then press **Sync again** on each import to pick up the last messages that reached Google.
6. **Contacts**: in Google Contacts, export your contacts as a vCard (`.vcf`) file, then import it in **Settings › Import mail and contacts**.
7. **Calendars**: in Google Calendar's settings, export your calendars (you get `.ics` files), then import each one in **Settings › Import mail and contacts**. Nobody is emailed an invitation, and events already there are skipped.
8. **Set up mail apps and phones** with app passwords. See [Use {{brand}} in mail apps](/help/mail-apps).
9. **Keep the Google accounts** until the final sync is done and everyone has checked their mail.

Optional: once you are settled, you can let people sign in with their Google account. See [Single sign-on with Google](/help/sso-google).

Rolling back is possible: put Google's MX values back. Nothing in {{brand}} is deleted.
