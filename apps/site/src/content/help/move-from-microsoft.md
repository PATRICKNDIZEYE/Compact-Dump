---
id: move-from-microsoft
title: Move from Microsoft 365
summary: An honest plan for moving from Microsoft 365 or Outlook.com, and why work accounts need a planned move.
keywords: microsoft 365, office 365, exchange online, outlook.com, hotmail, migrate, move, switch, basic authentication, imap, cutover
category: Moving in
order: 3
updated: 2026-12-03
---
{{brand}} copies mail over **IMAP with a password or app password**. Microsoft has turned that kind of sign-in off for work and school accounts, so read this first.

## Will password import work for you?

- **Personal Outlook.com or Hotmail**: usually yes. Turn on two-step verification on the Microsoft account, create an **app password**, and use it in the import.
- **Microsoft 365 work or school accounts**: no. Microsoft has disabled **basic authentication** (password sign-in) for Exchange Online in all tenants, and {{brand}}'s import signs in with a password.

If your accounts are Microsoft 365, **[talk to a person](/help/contact-support) at {{brand}} to plan the move** before you start. Everything else on this page (domain, contacts, calendars, cut-over) still applies.

## The plan

1. **Connect your domain** without touching MX: add the ownership, SPF, DKIM and DMARC records and wait for **records ready**. If your SPF record includes Microsoft, keep that entry until you switch; {{brand}} shows a merged value. See [Connect your domain](/help/domain-overview) and [One SPF record per domain](/help/dns-spf).
2. **Add your people** in **Admin › People**. See [Invite your team](/help/team-invites).
3. **Copy mail** where password import works: **Admin › Import** or **Settings › Import mail and contacts**. Choose **Outlook.com / Microsoft 365**, use the full address and the app password, **Test connection**, then **Start import**.
4. **Switch MX** to {{brand}} and remove Microsoft's MX entry. See [Switch your MX](/help/mx-switch).
5. **Wait a few hours**, because other servers cache the old MX, then press **Sync again** on each import.
6. **Contacts**: export your contacts from Outlook as a vCard (`.vcf`) or `.csv` file. Import a `.vcf` file in **Settings › Import mail and contacts**, or use **Import contacts** in the Contacts app, which accepts both `.vcf` and `.csv`.
7. **Calendars**: export or save each calendar from Outlook as an `.ics` file, then import it in **Settings › Import mail and contacts**. Nobody is emailed an invitation, and events already there are skipped.
8. **Set up mail apps and phones** with app passwords. Outlook can keep working as an IMAP account; see [Outlook for Windows and Mac](/help/mail-outlook).
9. **Keep the Microsoft accounts** until the final sync is done and everyone has checked their mail.

Optional: you can let people sign in with their Microsoft work account. See [Single sign-on with Microsoft Entra ID](/help/sso-entra).

Rolling back is possible: put Microsoft's MX value back. Nothing in {{brand}} is deleted.
