# Fllare UI v2: what's wrong and the plan

## What's wrong (honest diagnosis)

1. **It's a component demo, not a product.** Every screen is stock shadcn blocks arranged neatly, with no product-specific design. The mail list is close to the shadcn "mail" example. Nothing on screen says "Fllare".
2. **Empty space instead of information.**
   - Settings uses about a third of the screen.
   - Admin leaves a quarter of the screen blank on the right.
   - Files is a blank canvas, and Home cards sit half empty.
   - Real workspaces fill the space with context: who this person is, what's next, what changed.
3. **No density.**
   - Each mail is a bordered card about 140px tall, so 6 fit on a screen. Outlook, Gmail and Superhuman fit 15 to 25.
   - Tables and lists have loose spacing everywhere, which reads as "template".
4. **No product chrome.**
   - There's no top bar, no global search box, no notifications, no workspace identity and no help.
   - The left rail is just icons.
   - A paying business expects the frame around the apps to feel like a platform.
5. **Shallow features.**
   - Mail is missing split inbox, labels, snooze, hover actions, scheduled send, templates, and a contact panel in the reading pane.
   - Calendar has no mini month, calendar list, attendees, RSVP, month view or event popover.
   - Admin has no overview, groups, aliases, security, audit log or billing.
   - None of this reads as "replace Outlook".
6. **The palette was over-corrected.**
   - We removed every colour, so nothing has emphasis and everything has the same grey weight.
   - Intercom doesn't do that. Their paper page also carries a deep blue (#0007CB, used 32× on their inbox page) and an orange (#FF5600) for emphasis, plus strong black blocks and imagery (measured 29 Nov 2026).
   - Paper needs one disciplined accent and real contrast anchors.
7. **Weak craft details.**
   - Avatars are identical grey initials.
   - Icons don't carry meaning, and the type scale has two sizes.
   - Hover and selected states are faint, and there are no keyboard hints in the lists.
   - Empty states are a sentence and a button.
8. **Thin demo data.**
   - 11 emails, files of 74 bytes and "0 KB" storage make the product look fake.
   - Screens must be judged with realistic volume: hundreds of emails, real PDF and DOCX files, three months of calendar.
9. **Process failure (mine).** I built screen by screen without a reference board or a spec, then asked you to judge finished work. That's how "vibe coded" happens.

## The plan

Every phase ends with screenshots that you approve before the next phase starts. Nothing ships to you unreviewed against a reference.

### Phase 0: Reference board (first; you approve it)
- Capture 40+ real screens from products people pay for:
  - **Mail:** Superhuman, Outlook, Gmail, Front, Missive, HEY
  - **Calendar:** Notion Calendar, Google Calendar
  - **Contacts:** Attio, Folk
  - **Admin:** Google Workspace Admin, Microsoft 365 Admin, Vercel and Linear settings
  - **Brand:** Intercom
- For each Fllare screen, write down the specific patterns we'll adopt (density, layout, panels, states). No pattern without a reference.
- **Deliverable:** `Fllare_Design/research_v2/`, with a board per screen and a one-page spec per screen.

### Phase 1: Design system v2 (one hero screen first)
- **Accent decision:** pick one, used only for selection, focus, links, unread and primary actions. Options are below.
- **Type scale:** 6 steps from 11 to 32px, with tabular numbers in lists.
- **Density:** a compact mode as the default for lists (about 36px rows) and a comfortable mode as an option.
- **Avatars:** photos where available, otherwise a stable tinted initials colour per person (muted, paper-friendly). Logos for companies.
- **Strong states:** hover, selected (accent bar plus tint), focus and keyboard-selected.
- **Empty states:** a useful layout preview plus actions, not one sentence.
- **Tables:** sticky headers, sortable columns, row hover actions, bulk select.
- **Deliverable:** Mail rebuilt to the spec as the hero screen. You approve it before anything else is touched.

### Phase 2: The workspace frame
- **Top bar:**
  - workspace name and logo
  - global search across mail, people, files and events, with grouped results
  - a "New" menu
  - notifications, help, and an avatar with status
- **Rail:** icons with labels, unread counts, and pinned items.
- **Right context panel:** shared by all apps, showing the person, the event or file details.

### Phase 3: Mail, made competitive
- **Inbox:** split inbox (Important, Other, Newsletters) and labels with colours.
- **Rows:** dense rows with hover actions (archive, snooze, mark read, label) and bulk select with a toolbar.
- **Reading pane:**
  - Full thread view with attachment previews (PDF and image thumbnails).
  - A **person panel** beside it: role, company, recent threads, shared files, and the next meeting together.
- **Sending:** undo send (10s), scheduled send, snooze, templates, and signatures per identity.
- *Backend needed:* snooze and scheduled send (Stalwart supports delayed delivery; the gateway needs a job). Labels map to JMAP keywords.

### Phase 4: Calendar
- **Layout:** a mini month, a list of calendars with colours, and day, week and month views.
- **Events:** an event popover on click, a full editor with attendees (from the directory), RSVP and a video-link field.
- **Mail link:** "schedule from email" in Mail, and invites sent and received through iMIP.

### Phase 5: Contacts and Files
- **Contacts:** a profile page with an interaction timeline (emails, meetings, files), company grouping, and import from CSV and vCard.
- **Files:** grid and list views with thumbnails, a preview panel, a storage meter, recent and shared views, and drag-and-drop.

### Phase 6: Admin console
- **Overview dashboard:** seats, storage, mail volume, delivery health, a security checklist and DNS status.
- **Users and groups:** aliases, groups and distribution lists, suspend, storage limits, bulk CSV import.
- **Security:** enforce 2FA, active sessions, password policy.
- **Audit log** with filters, and **billing** (plan, seats, invoices) as a placeholder until payments exist.
- *Backend needed:* groups, aliases, suspend, 2FA and audit log endpoints.

### Phase 7: Settings
- Real sub-pages: account, security (password, 2FA, sessions), mail (signatures, rules and filters, forwarding, vacation), calendar, notifications, appearance and density.

### Phase 8: Demo data at real volume
- **Mail:** about 300 emails over 3 months, threads with real PDF, DOCX and XLSX attachments, newsletters and receipts.
- **Calendar and contacts:** a full calendar with attendees, and 40 contacts across 10 companies.
- **Files:** 60 real files.

## Order and gates
Phase 0 is the reference board, then the Phase 1 hero Mail screen. Your approval at both gates sets the bar for everything after, and only then do phases 2 to 8 roll out. Each phase is verified by the test suite and the accessibility audit, plus screenshots placed side by side with the references.

## Decision needed from you
**Accent colour, for selection, focus, links and primary actions only:**
- **A. Deep ink blue** (near Intercom's #0007CB). Serious and trustworthy, and it works on paper.
- **B. Ink only, with stronger contrast anchors** (black blocks, heavier type). Monochrome done properly.
- **C. Muted forest green.** Calm and distinct from Outlook's blue and Gmail's red.
