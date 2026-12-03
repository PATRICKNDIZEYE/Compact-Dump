# Fllare user Settings: build spec (v2)

Palette and rules as in admin/SPEC.md (paper #FAF9F6, panels #F1EEE9, ink #111, hairlines #DEDBD6, one ink-blue accent for selection/focus/links/primary, flat, Geist + Geist Mono, shadcn/ui). No location or residency messaging in UI copy.

Reference base is thinner than admin (see SOURCES.md). Cited files are in this folder unless prefixed `admin/`. Where no reference exists the pattern is marked "own composition".

Problem to fix: v1 Settings used a third of the screen. Fix: a real two-pane settings layout (nav 240px + content), content column 720px for forms with a 300px right rail, many more sections, and dense row anatomy.

## 1. Layout (1440x900)
- Settings opens as a full page (route /settings/:section), not a modal. Top bar 48px as the mail app. "Back to mail" at nav top.
- Left settings nav: 240px, bg panels #F1EEE9, hairline right. Grouped with 11px uppercase group labels (Account, Mail, Workspace, Security, Advanced), items 32px high 13px. Active: paper bg + 2px ink-blue left edge. Search box at nav top ("Search settings", 32px, `/` hint) so users never hunt (own composition; Notion offers the same, ref https://www.notion.com/help/workspace-settings, text only).
- Content: scroll region; page header (title 20/28, description 13 muted) sticky; then sections. Form column max 720px left-aligned at 32px from nav; right rail 300px (summary, related links, "Last changed ..."). Total used width at 1440: 240 + 32 + 720 + 48 + 300 = ~1340. Row-heavy pages (Filters, Aliases, Sessions) switch to full 1000px width.
- Workspace-switch/Preferences entry: avatar menu with Preferences (shortcut G then S), Admin console (if admin), Switch account, Sign out. Ref `linear-workspace-menu-preferences.png` (Preferences shortcut chip, Workspace settings, Invite and manage members, Switch workspace, Log out). URL https://linear.app/docs/workspaces.

## 2. Section grouping and row anatomy
- Page structure: Title + subtitle, hairline, then repeated blocks of: section title (14/20 600), description (13 muted), then a bordered card. Ref `linear-security-access-sessions.png` (title "Security & Access", subtitle, hairline, "Sessions / Devices logged into your account", bordered list card). URL https://linear.app/docs/security-and-access. Adaptation: Linear's column is ~545px and centered, which is what made our v1 empty; we keep the structure but at 720px plus right rail.
- List card anatomy (48px rows, hairline between): 32px icon tile (panels bg), title 13/500, secondary line 12 muted (device, last seen), right-aligned action (ghost button or "..." menu). Card header row (40px) holds count ("19 other sessions") left and bulk action right ("Revoke all"). Current item flagged with green "Current session" text. Footer "Show all" link row. Ref `linear-security-access-sessions.png`.
- Chip rows: value + status chips (Verified, Primary) + "..." menu with Set as primary / Delete; "Add another" ghost button beneath; grey footer note inside the card for constraints. Ref `vercel-account-email-rows.png`. URL https://vercel.com/docs/accounts/create-a-team.
- Form card: header (title 13/600), hairline, helper text, label above input (12 muted), input 36px, footer row: link left ("Learn more"), primary button right ("Save"). Ref `admin/vercel-assign-project-role-card.png` (grey card, hairline separators, "Add another" ghost button, footer with link left and button right). URL https://vercel.com/docs/rbac/managing-team-members.
- Inline-toggle row: title + switch inline, paragraph below, optional checkbox options. Ref `admin/zoho-security-nav-smime-toggle.jpg` (S/MIME heading with toggle + checkbox). URL https://www.zoho.com/mail/help/adminconsole/security.html.
- Table-in-settings with Add button and empty state "No certificates configured": ref `zoho-user-security-smime-empty-table.png`.
- Policy/limit rows with helper text under label and control at right: ref `admin/zoho-mail-policy-limits-form.jpg`.

## 3. Save patterns
- Toggles and selects: save instantly with a toast "Saved" (bottom-left, flat, 2s) and Undo link. No Save button.
- Text forms (profile, signature, auto-reply): card with footer Save (primary) + Cancel; button disabled until dirty; on dirty, show "Unsaved changes" text in footer; leave-page guard.
- Destructive: Danger zone card (hairline in danger red #B3261E at 40% opacity, no fill) at page bottom; each action is a row: title, one sentence, outlined danger button; confirm dialog requiring typed value for irreversible ones (delete account, remove all data).
- Sensitive changes (password, 2FA off) require re-auth dialog.
- Errors: inline under field 12px danger text; page-level banner for failed saves with Retry. Cite (own composition, standard shadcn Form).

## 4. Sections and pages
Account
1. Profile: avatar upload 64px, display name, first/last, job title, language, timezone (select, searchable), date/time format. Right rail: your email address (read-only), role chip, "Admin console" link if admin. Danger: none.
2. Email addresses and aliases: primary row + alias rows with chips (Primary, Verified), Set as primary, Remove, "Add alias" (only if admin allows; show disabled reason). Ref `vercel-account-email-rows.png`.
3. Appearance: theme (Paper light default, System), density (Comfortable 44px / Compact 32px list rows), reading pane (Right / Bottom / Off), list preview lines (0/1/2), accent is fixed (not user-selectable). Own composition; show live preview thumbnail (flat) in right rail.
Mail
4. Signatures: list of signatures (name, default for new / replies) + editor (rich text, 640px, toolbar; Save/Cancel footer), "Use for" selects.
5. Auto-reply (Out of office): switch, date range (start/end), subject, message, "Only reply to contacts" checkbox, "Send to my organisation only" checkbox. Admin counterpart: admin user detail > Mailbox (ref `admin/zoho-user-detail-delegation-tab.jpg` sub-nav lists Out of Office, Signature, Email Forwarding, Delegated to).
6. Forwarding and filters: Forwarding card (address chips, verification state, keep copy checkbox). Filters table (name, condition summary, action summary, on/off switch, drag order, edit/delete) with "New filter" sheet (conditions builder rows: From/To/Subject/Has attachment + actions: label, move, mark read, forward, delete). Own composition.
7. Reading and composing: default reply behaviour, undo-send delay (5/10/20/30s), conversation view, mark-as-read delay, external image loading, default font.
8. Labels and folders: table with colour dot, name, message count, show/hide switch, edit/delete; "New label".
9. Delegation (later): "People with access to my mailbox" table (person, permission Read/Write, Send as / on behalf, status). Ref `admin/zoho-user-detail-delegation-tab.jpg`.
Workspace
10. Notifications: matrix table rows = event (new mail, mentions, shared mailbox, calendar), columns = In-app / Desktop / Email digest switches; quiet hours row with time range. Own composition.
11. Keyboard shortcuts: two-column list of action + Geist Mono key chips (G then S style, ref the "G then S" chip in `linear-workspace-menu-preferences.png`); "Enable shortcuts" switch; search filter.
12. Connected apps and API: app passwords (needed for IMAP/SMTP clients) table (name, created, last used, Revoke) + "Create app password" dialog that shows the secret once with copy; connected OAuth apps list.
Security
13. Security and access: ordered as Linear. Sections: Password (Change password form card: current, new, confirm, strength meter flat segmented bar, Save), Two-factor authentication (status card: Authenticator app, Passkeys, Recovery codes with "Generate new"), Sessions (current session on top in its own card, then "N other sessions" card with Revoke all; row = device icon, "Chrome on macOS", "IP · Last seen 33 minutes ago", Revoke), Passkeys (card with count, "Register new passkey", rows with last used). Refs `linear-security-access-sessions.png` (sessions + passkeys), `zoho-user-detail-security-tab-table.jpg` (sub-nav: Allowed IP, Change password, Login email address, S/MIME, TFA).
14. Login activity: table (time, source Web/IMAP/SMTP/App, IP mono, result), last 30 days, "This wasn't me" link per row opening a sign-out-everywhere flow. Columns model: `admin/zoho-security-suspicious-login-log.jpg`.
15. Data and privacy: Export mailbox (request, status row, download link when ready), Delete account (danger zone).
If admin-enforced settings exist (2FA required), show a locked row with a lock icon and "Managed by your organisation" in muted text (own composition).

## 5. Empty, loading and error states
Skeleton rows in list cards (hairline bars, no shimmer gradient: use a flat opacity pulse). Empty cards: single sentence + primary action ("No app passwords. Create one to use Fllare in another mail client"). Error: inline banner with Retry.

## 6. Priority
Must-have: Profile, Aliases (read-only OK), Appearance, Signatures, Auto-reply, Forwarding and filters, Security and access (password, 2FA, sessions), Notifications, Keyboard shortcuts, App passwords, Login activity, Danger zone.
Later: Delegation, labels management depth, data export, passkeys, connected OAuth apps.

## 7. Backend needs
| Need | Status |
|---|---|
| Change own password | Partial: reset password endpoint exists for admins; self-service change needs NEW user-scoped endpoint with current-password check |
| Profile read/update (name, timezone, language) | NEW (Stalwart principal fields + gateway store for prefs) |
| Preferences store (appearance, density, shortcuts, notification matrix) | NEW gateway key-value per user (no Stalwart equivalent) |
| Signatures, identities | NEW (JMAP Identity) |
| Auto-reply | NEW (JMAP VacationResponse) |
| Filters and forwarding | NEW (Sieve scripts via JMAP/managesieve; verify Stalwart API) |
| Aliases (user-visible) | NEW (read from principal emails) |
| Sessions list/revoke, login activity | NEW (gateway session store + auth events) |
| 2FA (TOTP), passkeys, recovery codes | NEW |
| App passwords | NEW (Stalwart supports app passwords per account; gateway proxy needed) |
| Labels | NEW (JMAP Mailbox/keywords) |
| Mailbox export, account deletion | NEW |
| Delegation | NEW (Stalwart ACLs) |
