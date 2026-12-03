# Fllare Contacts: build spec (v2)

Tokens: bg `#FAF9F6`, panel `#F1EEE9`, ink `#111`, secondary text `#6B6760`, hairline `#DEDBD6`, accent `#0007CB` (selection, focus, links, primary). Flat, no shadows/gradients. Geist UI, Geist Mono for emails, phone numbers, counts, ids.

References (URLs in SOURCES.md): Attio (`attio_*`), Folk (`folk_*`), HubSpot (`hubspot_*`). Google Contacts: the marketing page and help centre exposed no UI images, so it is not cited; its basics (left nav of Contacts / Frequent / Merge and fix / Labels, list with checkbox + avatar + name + email + phone + job) are from product knowledge. Measurements: Attio/Folk/HubSpot images are scaled crops; widths below are read from proportions then rounded to our grid.

## 1. Information architecture

Contacts is a CRM-lite address book bound to Mail and Calendar. Objects: Person, Company (grouping), List (saved set, static or smart), Label. Left sub-nav (inside the module, 220px, bg `#F1EEE9`): All contacts, Companies, Frequent, Recently added, Needs review (duplicates), Lists (user), Labels. Mirrors Attio's sidebar `Records: People, Companies, Deals` + `Favorites` (`attio_deals-table_columns_chips_footer-aggregates.png`) and Folk's `Records` + `Favorites` groups (`folk_contact-record_summary_tabs_interactions_details-panel.png`).

## 2. List view (default)

Ref: `attio_deals-table_columns_chips_footer-aggregates.png`, `attio_home_companies-table_row-expansion-panel.png`, `hubspot_contacts-list_columns_create-contact-drawer.jpg`, `folk_people-list_sidebar_groups.png`.

Layout at 1440: app rail 56 + module nav 220 + table flex + (optional) preview panel 420.
- Header bar 48px: view name dropdown with 16px coloured icon (`All contacts v`, like Attio's `All deals v`), count in mono `2,813`, right side: `View settings`, `Import / Export`, primary `New contact` (accent fill, `C`).
- Toolbar 40px: ghost buttons `Sort`, `Filter` with dashed hairline border when empty (Attio uses dashed outline chips), active filter chips solid hairline with `x`; search field 240px (`/` focuses). Saved views as tabs above (HubSpot shows `All contacts | My contacts` tabs).
- Table: header row 32px, 11px/600 uppercase `#6B6760`, hairline bottom, sticky. Row 36px (comfortable 44px, compact 32px). Cell padding 0 12px, 13px text. Zebra none, row hairline `#EBE8E3`. Visible rows at 900px height: (900-48-40-32-footer 32)/36 = about 20 rows. Attio's real density is about 10 rows per 640px of crop; HubSpot also ~11 rows per 330px crop (30px rows). Target 36px.
- Columns (default, resizable, reorderable, hide/show): checkbox 40 | Name (avatar 20px + name 13px/500, min 220, frozen) | Company (favicon/logo 16px + name, link style, min 160) | Email (Geist Mono 12px, 220) | Phone (mono, 140) | Job title (160) | Label/Status chips (160) | Owner (avatar 20 + name, 140) | Last interaction (relative `11h ago`, 120) | Next meeting (120) | Location (140) | Added (100) | `+` add column. Right-aligned numerics (Attio right-aligns `$4,300` values).
- Chips (select values): 20px high, radius 10, 12px text, bg `#EBE8E3`, text ink; semantic variants using flat tints: green/amber/red/violet at 14% tint with dark text (Attio uses tinted pills for Type and Source). Status uses these; accent blue is not a chip colour.
- Footer row 32px sticky: per-column aggregates `2,813 count`, `+ Add calculation` ghost link (Attio footer shows `2,813 count`, `$83,560,165 sum`). Must-have: count only; later: sum/avg/min.
- Grouping: `Group by Company` renders collapsible group header rows 32px (chevron, company logo, name, count, `+` add contact) on `#F1EEE9`. HubSpot/Folk both group by company via association.
- Row states: hover bg `#F5F3EF` and checkbox appears (hidden until hover/selection to cut noise); selected bg `#E8E9FB` (accent 8% flat) with accent 2px left bar; focused cell 1px accent outline (cell-level keyboard nav, Attio-like); editing cell shows input with accent outline.
- Bulk bar: when >=1 selected a 40px bar replaces toolbar: `3 selected | Add to list | Add label | Email | Merge | Export | Delete`, `Esc` clears.
- Inline edit: click a cell to edit; `Enter` commit, `Esc` cancel.
- Sort/filter builder (ref `attio_filter-builder_where-and-conditions.png`): popover 520px; rows `Where | [field v] | [is v] | [value v]`, `And/Or` selector in first column, `Add filter`, `Remove all`. 32px rows, selects 28px, flat.

Empty: centred 320px block, 24px line icon, `No contacts yet`, 13px helper `Import a CSV, connect a mailbox or add one manually`, buttons `Import` / `New contact`. Filter-empty: `No contacts match` + `Clear filters`. Loading: 12 skeleton rows 36px with grey bars (opacity pulse, no gradient shimmer), header present immediately. Error: banner in toolbar slot with retry.

## 3. Contact record (full page)

Ref: `folk_contact-record_summary_tabs_interactions_details-panel.png` (3-pane: nav | main | details), `hubspot_contact-record_actions-row_email-composer.jpg`, `hubspot_company-record_about-panel_notes-timeline.jpg`, `hubspot_contact-record_task-in-timeline.jpg`, `attio_record-activity-timeline_event-attended.png`.

Three columns at 1440: module nav collapses to 0 on record page (breadcrumb instead). Left profile column 300px (HubSpot: ~300px, "About this contact"), centre timeline flex (max 720 content), right panel 320px (Folk's `Details` ~ 320px, collapsible with panel icon, hairline left). Under 1280 the right panel becomes a tab.

Left column (HubSpot pattern):
- Breadcrumb top `< Contacts` + `Actions v`.
- Avatar 64px, name 20px/600, title + company link 13px, email (mono, copy icon) and phone.
- Action row of 6 circular 32px buttons with 11px labels beneath: Note, Email, Call, Task, Log, Meet (HubSpot's orange circles; ours: outlined hairline circles with ink glyph, primary action `Email` accent-filled).
- "About this contact" collapsible sections (13px header with chevron, fields as label 11px `#6B6760` over value 13px ink; inline editable): Contact info, Owner, Lead status, Associated companies, Labels, Custom fields, Email subscriptions, Website activity. All sections collapsible.

Centre column:
- Header: breadcrumb `Clients & Prospects > Louise` (Folk) with `...` and share-link icon.
- Summary block (Folk "Relation summary"): 2-3 lines AI/generated summary 14px, label with spark glyph 12px. Later feature; v1 shows "Last email" and "Next meeting" summary line instead.
- Tabs: `Overview | Activity | Notes | Emails | Calls | Files | Tasks` with counts as mono superscripts (`Interactions 12`, `Notes 2`, `Tasks 3` in Folk). Active tab: ink text + 2px accent underline.
- Timeline: month group headers (`November 2022`, 12px mono uppercase) then cards. Row anatomy (Folk, dense list variant): 16px type icon (call/mail/calendar/message), title 13px/500 (`RE: Branding 2027`), snippet 13px `#6B6760` single-line ellipsis, relative time right 12px (`5m ago`, `Yesterday`, `Last week`, `7d ago`), row height 40px. HubSpot card variant: bordered 1px card, `Note by Denise Thijzen` header, timestamp right, body 13px, footer `Add comment` and `2 associations`. Use the dense list for Activity tab, cards for Notes. Threads group (`5 messages` with expand chevron).
- Filters above timeline: search activities field + `Collapse all` + type filter chips (Activity, Notes, Emails, Calls, Tasks, Meetings).
- Composer: `Create note` primary-outline button opens inline editor (HubSpot). Email composer opens bottom-right docked 560px (reuse Mail composer; ref `hubspot_contact-record_actions-row_email-composer.jpg`).

Right panel (Folk Details): label/value rows 36px, icon 16px + label 13px `#6B6760` (110px) + value 13px: Last interaction, Last touch point (avatar + name), Next meeting (underlined link + `In 5 min`), Owner, Status (chip), Opportunities, Phone, Email, `See more v`. Enrichment placeholder `Enriching...` with spark icon (later).
- Associated: Companies card (logo, name, domain), Deals (later), Files shared (links to Files, 3 thumbnails), Upcoming meetings (3 rows), Mail threads (3 rows) with `Open in Mail`.

## 4. Company grouping / record

Ref: `hubspot_company-record_about-panel_notes-timeline.jpg`, `attio_data-model_company-person-deal-associations.png`.
Company record = same 3-column template: left About (domain link, industry, owner, type, city, region, postal), centre timeline aggregates all people at the company, right `People (N)` list rows 40px (avatar, name, role, last interaction) and `Add person`. Association model: a Person can belong to many Companies (primary flagged); Company lists derived. In list views a `Company` cell links to the company record; hover card 280px shows logo, domain, # people, owner.

## 5. Quick-look preview panel (list view)

Ref: `attio_home_companies-table_row-expansion-panel.png`, `folk_call-log_list-with-detail-panel.png`.
Press `Space` or click name's `Open` arrow: right panel 420px slides in (instant, no animation >120ms) with avatar, name, company, email/phone (copy on click), last 5 interactions, `Open record` (accent link). `Esc` closes. Row stays selected.

## 6. Mail and Calendar integration (the differentiator)

- Auto-created contacts from every sent/received address; frequent contacts rank (Frequent list). `Needs review` queue for merges (duplicate email/name) with side-by-side compare and `Merge` primary.
- Mail reading pane contact card (right 320px) reuses the record's right panel; the HubSpot Gmail sidebar (`hubspot_gmail-sidebar_contact-card.png`) shows contact + `About`, `Timeline`, `Deals`, `Tasks` accordions in a 300px sidebar: use for Mail.
- Calendar guests autocomplete from Contacts; record timeline shows past/future meetings (Attio `Attended` event card in `attio_record-activity-timeline_event-attended.png`: green `Attended` chip, title, time range).

## 7. Lists / pipelines (later)

Kanban view per Folk/Attio (`folk_pipeline-kanban_group-view.png`, `attio_home_deals-kanban-board.png`): columns 280px, header with stage name, count and sum; cards 8px radius 1px hairline, 12px padding, title 13px/500, company, value, owner avatar, next-step line. Drag between stages. Not a v1 requirement: contacts v1 ships static Lists and Labels.

## 8. Create / edit

`New contact` = right drawer 440px (HubSpot create drawer, ref `hubspot_contacts-list_columns_create-contact-drawer.jpg`): required `Email` first, First name, Last name, Phone, Company (autocomplete), Job title, Labels, Owner; footer `Create` (accent) and `Create and add another`, `Cancel`. Validation inline 12px red `#B3261E` under field; duplicate email warns with link to existing record. Import wizard: upload, map columns (table 2-col), review errors, confirm.

## 9. States checklist

Record: loading (skeleton avatar + 6 lines + timeline rows), empty timeline (`No activity yet. Send an email or log a call.` with 2 buttons), error banner, deleted/merged redirect toast with undo, permission-limited (fields hidden with lock icon `Restricted`). List: empty, filter-empty, loading, error, selected, bulk, editing, inline validation, offline.

## 10. Must-have vs later

Must-have: list with resizable/reorderable columns, sort/filter/saved views, group by company, bulk actions, inline edit, record page (profile + timeline + details), notes, email/calendar timeline auto-linked, company records, duplicates/merge, import/export CSV/vCard, labels and static lists, quick-look panel, contact card in Mail, keyboard nav.
Later: AI relation summary, enrichment, kanban pipelines, calculations footer sums, deals, smart lists, sequences, call recording, data model editor (Attio ref `attio_data-model...`), warehouse sync.

## 11. Top 5 patterns

1. Dense table: 36px rows, frozen Name column, tinted pill chips, footer aggregates (Attio).
2. Three-pane record: profile/about | timeline | details with collapsible sections (HubSpot, Folk).
3. Mixed timeline: dense single-line interactions with relative time, plus note cards (Folk, HubSpot).
4. Action row of circular icon buttons under the name (Note/Email/Call/Task/Log/Meet) (HubSpot).
5. Filter builder `Where / And` rows with dashed ghost `Sort`/`Filter` buttons and saved-view dropdown (Attio).
