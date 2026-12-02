---
id: import-mail
title: Import your mail, contacts and calendars
summary: Copying existing mail from Gmail, Microsoft 365 or any IMAP provider, and importing contacts and calendars.
keywords: import, migrate, gmail, google, microsoft, outlook, office 365, imap, contacts, vcard, calendar, ics, sync
category: Moving in
order: 1
updated: 2026-12-03
---
## Mail

Admins import for the whole team from **Admin › Import**; each person can import their own mailbox from **Settings › Import mail and contacts**.

1. Choose your old provider. Presets fill in the server.
2. Enter the old address and its password or app password.
3. Test the connection, then start.

Folders keep their names and read state. Your old mailbox is only read, never changed.

- Gmail and Google Workspace need an app password from Google (with 2-Step Verification on) and IMAP enabled. Google Workspace work accounts may not allow this; see [Move from Google Workspace](/help/move-from-google).
- Microsoft 365 may need IMAP turned on by its admin. Work and school accounts usually cannot use password sign-in at all; see [Move from Microsoft 365](/help/move-from-microsoft).

Imports run in the background and can be synced again later (**Sync again**), which is useful after switching MX.

## Contacts and calendars

- **Contacts**: import a vCard (`.vcf`) file.
- **Calendars**: import an `.ics` file.

Both are in **Settings › Import mail and contacts**.
