# Fllare Mail + Workspace Frame: build spec (v2)

Scope: the workspace frame (top bar, app rail, global search, right context panel) and the Mail module.
Target viewport: 1440×900 (design at 1x; all px values below are CSS px).
Stack: shadcn/ui + Tailwind, Geist / Geist Mono, flat (no shadows, glows or gradients).

Each pattern cites its evidence as `[R# file]`. The reference key below maps every R# to a file in this folder and its source URL. The full table is in `SOURCES.md`.

**How the measurements were taken.** Reference images were measured in image pixels and converted to CSS px using each image's scale:
- Missive and Playwright captures: 2.0×
- Intercom hero: about 1.6× (nav-item pitch 52 image px = 32 CSS px)
- Gmail GM3: about 1.55× (row pitch 62 image px = 40 px, Gmail's known default density)
- Superhuman video: about 2.2×

Where a reference value is given, the Fllare value is a deliberate choice informed by it, not a blind copy.

---

## 0. Reference key

| Key | File | URL |
|---|---|---|
| R1 | superhuman_split_inbox.png | https://superhuman.com/mail |
| R2 | superhuman_inbox_rows_selected_frame.png | https://superhuman.com/mail (hero video frame) |
| R3 | superhuman_split_inbox_settings.png | https://help.superhuman.com/hc/en-us/articles/38458392810643-Split-Inbox |
| R4 | superhuman_compose_send_later_remind.png | https://superhuman.com/mail |
| R5 | outlook_web_three_pane_toolbar.png | https://www.microsoft.com/en-us/microsoft-365/outlook/outlook-for-business |
| R6 | outlook_focused_other_desktop.png | https://www.microsoft.com/en-us/microsoft-365/outlook/outlook-for-business |
| R7 | outlook_search_scope_chips.png | https://support.microsoft.com/en-us/office/what-s-new-in-new-outlook-for-windows-c4c33813-1e9a-4304-8499-90fe7f164bd1 |
| R8 | gmail_inbox_gm3_rail_nav.png | https://blog.google/products-and-platforms/products/gmail/gmail-design-update/ |
| R9 | gmail_search_results_grouped.png | https://blog.google/products-and-platforms/products/gmail/gmail-design-update/ (video frame) |
| R10 | gmail_search_typeahead.png | same as R9 |
| R11 | front_advanced_search_operators.png | https://help.front.com/en/articles/3449728 |
| R12 | front_conversation_list_tabs.png | https://help.front.com/en/articles/3449728 |
| R13 | front_rail_and_inbox_nav.png | https://help.front.com/en/articles/3449728 |
| R14 | front_conversation_header_tags.png | https://help.front.com/en/articles/3449728 |
| R15 | missive_shared_inbox_three_pane.png | https://missiveapp.com/ |
| R16 | missive_task_view_grouped.png | https://missiveapp.com/ |
| R17 | missive_context_panel_integrations.png | https://missiveapp.com/ |
| R18 | missive_page_capture_hero.png | https://missiveapp.com/ |
| R19 | missive_page_capture_reading_header.png | https://missiveapp.com/ |
| R20 | hey_imbox_new_vs_previously_seen.png | https://www.hey.com/ |
| R21 | hey_screener.png | https://www.hey.com/ |
| R22 | hey_focus_and_reply.png | https://www.hey.com/how-it-works/ |
| R23 | intercom_inbox_full_frame.png | https://www.intercom.com/inbox |
| R24 | intercom_command_k_palette.png | https://www.intercom.com/inbox |
| R25 | intercom_details_context_panel.png | https://www.intercom.com/inbox |
| R26 | intercom_nav_views_counts.png | https://www.intercom.com/inbox |
| R27 | intercom_page_capture_hero.png | https://www.intercom.com/inbox |
| R28 | outlook_compose_external_warning.png | https://www.microsoft.com/en-us/microsoft-365/outlook/outlook-for-business |
| R29 | hey_all_files.png | https://www.hey.com/how-it-works/ |
| R30 | superhuman_auto_draft.png | https://superhuman.com/mail |

---

## 1. What v1 got wrong, and the rule that fixes it

| v1 problem | Rule in v2 | Evidence |
|---|---|---|
| Mail rows were 140 px bordered cards | Rows are 40 px (one line) or 60 px (two lines), separated by 1 px hairlines. No cards and no per-row borders. | Gmail rows are 40 px [R8 gmail_inbox_gm3_rail_nav]. Superhuman rows are about 42 px on one line [R1 superhuman_split_inbox, R2]. Missive's three-line rows are 80 px, its maximum [R15 missive_shared_inbox_three_pane]. |
| Too much empty space | Four or five panes are always populated: rail, nav, list, reading pane, and an optional context panel. The empty reading pane teaches shortcuts. | Every reference uses three to five panes [R23 intercom_inbox_full_frame, R15, R5 outlook_web_three_pane_toolbar, R11 front_advanced_search_operators]. |
| No top bar or global search | A 48 px top bar with a centred global search (⌘K or /), plus a typeahead that groups results by type | Gmail has a top bar with search and status [R8]. Grouped typeahead [R10 gmail_search_typeahead]. Command palette [R24 intercom_command_k_palette]. |
| Shallow features | Split inbox, bulk actions, hover actions, snooze/remind, send later, shared inboxes, labels, saved views, person panel, keyboard everything | See §12 |
| Flat grey everything | A clear hierarchy of three surface tones and three ink tones, one accent used only for state, and count badges everywhere | Missive's two-part counts [R15]. Intercom's counts next to every nav item [R26 intercom_nav_views_counts]. |

---

## 2. Tokens (paper + ink blue)

### Surfaces

| Token | Hex | Use |
|---|---|---|
| `--bg` | `#FAF9F6` | List and reading pane, the main work surface |
| `--panel` | `#F1EEE9` | App rail, mail nav, context panel, date-group headers, hover |
| `--panel-2` | `#E9E5DE` | Pressed states, key-cap fill, skeleton bars |
| `--raised` | `#FFFFFF` | Popovers, menus, ⌘K, composer card. Uses a 1 px `--line` border and no shadow. |
| `--line` | `#DEDBD6` | Every hairline |
| `--line-strong` | `#CFCBC4` | Input borders, checkbox borders |

Surface roles follow Intercom (grey nav panel, white list and conversation) [R23] and Missive (grey sidebar, white list) [R15].

### Ink

| Token | Hex | Use |
|---|---|---|
| `--ink` | `#111111` | Unread sender and subject, titles |
| `--ink-2` | `#4A4744` | Read sender and subject, body chrome |
| `--ink-3` | `#8A857E` | Snippets, timestamps, counts, section labels |
| `--ink-4` | `#B5B0A8` | Placeholders, disabled |

### Accent (ink blue)

The accent is used only for selection, focus, links, unread markers and primary actions.

| Token | Value | Use |
|---|---|---|
| `--accent` | `#0007CB` | |
| `--accent-hover` | `#0006A8` | |
| `--accent-tint-8` | `#E6E6F3` | Open/selected row, active nav item. This is 8 % accent on `--bg`. |
| `--accent-tint-5` | `#EEEDF4` | Multi-selected rows |
| `--accent-ring` | 2 px `#0007CB` at 100 % | Focus ring; use 1 px inset inside dense rows |

### Semantic colours

Only icons and text use these, never fills larger than an 8 px dot:
- danger `#B42318`
- success `#1F7A3D`
- warn `#9A6700`

### Label dots

Label dots are user data, not accent. Pick from a muted set:
`#8B6F47` `#5B7C6B` `#7A5C8C` `#9A5B4F` `#4F6F8C` `#8C7A3E` `#5E5E5E` `#3F7F7F`.

Labels render as text on `--panel` with a 6 px dot. They never use a coloured fill. This deliberately deviates from Superhuman's pink and orange pills [R1] and Front's coloured tag text [R14]: it keeps the one-accent rule.

### Type: Geist

| Role | Size / line-height | Weight |
|---|---|---|
| Section label (uppercase, 0.06em tracking) | 11/16 | 600 |
| Meta: time, count, chip | 12/16 | 400 |
| UI default: list, nav, buttons | 13/20 | 400 or 500 |
| Message body | 14/22 | 400 |
| Pane title ("Inbox") | 15/20 | 600 |
| Thread subject | 20/28 | 600 |

Use Geist Mono 12/16 for timestamps, counts, key caps and IDs. Tabular figures keep the right-aligned date column steady, the way Gmail and Superhuman align dates [R8, R1].

### Spacing, radius, motion

- **Spacing:** 4 px grid.
- **Radius:**
  - 4 px: pills, key caps, checkboxes
  - 6 px: buttons, inputs, nav items, rows when highlighted
  - 8 px: popovers and ⌘K
- **Motion:** 120 ms ease-out for hover and selection, and 160 ms for panel open/close (width transition). No animated gradients or shimmer.

### Icons

lucide, 16 px in lists and nav, 18 px in toolbars, 20 px in the rail. Stroke 1.5.

---

## 3. Layout grid (1440×900)

```
┌──────────────────────────────────────────── Top bar 48 ───────────────────────────────────────────────┐
│ [Workspace ▾] 276            [ ⌕ Search mail, people, files…           ⌘K ] 560          [? ] [🔔3] [⚙] [Avatar] │
├──────┬──────────────┬──────────────────────────┬─────────────────────────────────────┬─────────────────┤
│ Rail │ Mail nav     │ List                     │ Reading pane                        │ Context panel   │
│ 56   │ 220          │ 380 (resizable 320–520)  │ flex, min 560                       │ 320 (toggle)    │
│      │ --panel      │ --bg                     │ --bg                                │ --panel         │
└──────┴──────────────┴──────────────────────────┴─────────────────────────────────────┴─────────────────┘
```

### Pane widths

- **Top bar:** 48 px tall, `--bg`, 1 px bottom `--line`. Gmail's top bar holds search, status, help, settings, apps and avatar [R8]. Outlook puts search centred in the top bar [R5].
- **App rail:** 56 px wide, `--panel`, 1 px right `--line`. Gmail's rail is about 70 px with labels [R8]. Front [R13] and Intercom [R23] are about 56 px, icon only.
- **Mail nav:** 220 px. Intercom's nav is about 236 px [R23], Missive's 228 px [R15], Gmail's about 256 px [R8].
- **List:** 380 px by default, with a drag handle on its right hairline (4 px hit area). Intercom's list is about 309 px [R23], Missive's 316 px [R15]. We use 380 px because our two-line rows put subject and snippet together.
- **Reading pane:** fills the remaining width, minimum 560 px. The message body column is max 720 px, centred.
- **Context panel:** 320 px, `--panel`, 1 px left `--line`. Intercom's details panel is about 320 px [R23, R25]. Missive has a context panel plus an integration icon rail [R17].

### Responsive rules (exact)

1. **At 1440:**
   - Default state: rail + nav + list + reading = 56 + 220 + 380 + 784. The context panel is closed.
   - Opening the context panel (button or `I`) auto-collapses the nav to 0, leaving rail + list + reading + panel = 56 + 380 + 684 + 320.
   - The nav reopens with `[` or the rail's Mail icon.
2. **At 1600 px and wider:** all five panes are open by default.
3. **Below 1280:** the nav collapses to 0 and the context panel becomes an overlay sheet. It is still flat: a 1 px border, with no scrim shadow (scrim is `#111` at 12 %).
4. **Layout toggle:** two list modes, persisted per user. Intercom puts a split/list toggle at the bottom of its list [R23 intercom_inbox_full_frame, bottom-left of the list].
   - **Split (default):** three panes, 60 px two-line rows.
   - **Full list:** the list takes the full width, 40 px one-line rows, and opening a thread replaces the list (Esc returns). This follows Gmail [R8] and Superhuman [R1, R2].

---

## 4. Top bar (48 px)

Left to right:

1. **Workspace switcher.** Its width is 276 px so it aligns with rail + nav.
   - Lit-L logo at 20 px, workspace name 13/600 `--ink`, and a chevron-down icon at 14 px.
   - Clicking opens a menu: workspaces, Settings, Admin console, Sign out.
2. **Global search, centred in the remaining space.** It is 560 px wide and 32 px tall, with radius 6, bg `--panel`, and no border.
   - Contents: search icon (16 px, `--ink-3`), placeholder "Search mail, people, files…" (13 px, `--ink-4`), and a right-hand key cap `⌘K` (Mono 11, bg `--bg`, 1 px `--line`, radius 4, 18 px tall).
   - Focused: bg `--raised`, 1 px `--accent` border plus 2 px ring offset 0, and width grows to 640 px.
   - The search is placed and weighted like Gmail's "Search in mail" [R8] and Outlook's top-bar search [R5]. The key-cap hint follows Intercom's "Use ⌘K for shortcuts" [R23] and ⌘K palette [R24].
3. **Right cluster.** Icon buttons are 32×32 with radius 6 and an `--panel` hover. Gmail's right cluster is help, settings, apps and avatar, with Active status [R8].
   - Help (`?` opens the shortcuts sheet)
   - Notifications bell, with a count badge: min-width 16 px, Mono 10, white on `--accent`, radius 8
   - Settings
   - Avatar at 28 px, with an 8 px presence dot (success colour) and a 2 px `--bg` ring

## 5. App rail (56 px)

- **Items.** Each item is 56×52: a 20 px icon over a 10/12 label in `--ink-3`. Gmail labels its rail icons (Mail / Chat / Spaces / Meet) [R8]. Front and Intercom are icon only [R13, R23]. We keep labels because they help first-time business users.
- **Item order:** Mail, Calendar, Contacts, Files, Tasks. Unbuilt modules are hidden, not shown as greyed out.
- **Active item:** a 40×32 pill behind the icon in `--accent-tint-8`, icon and label in `--accent`, label weight 600.
  - Intercom's rail marks the active item with a 2 px left accent bar plus an icon badge [R23].
  - We use the pill instead of a bar so the rail differs from the list's keyboard-cursor bar.
- **Unread badge** on the Mail icon: top-right offset (+10, -4), the same style as the bell. Gmail shows a red "4" badge on the Mail icon [R8]; we make it accent, not red.
- **Bottom cluster:** "What's new", Help, then the user avatar (28 px). Intercom keeps settings and the avatar at the bottom of its rail [R23]. Front's bottom cluster is help, settings and avatar [R13].

## 6. Mail nav (220 px, `--panel`)

### Header block (padding 12)

- Full-width **Compose** button: 36 px tall, `--accent` bg, white 13/600 "Compose", a pen icon (16 px), and a right key cap `C` (Mono 11, white at 70 %, 1 px white-at-30 % border).
- Gmail's Compose is the most prominent nav element [R8]. Front pairs its "+" compose with a split dropdown [R13], so ours also has a dropdown: New email, New from template, Schedule message.

### Item spec

- Height 30 px, padding-x 10, radius 6, 2 px vertical gap.
- Icon 16 px in `--ink-3`, label 13/400 in `--ink-2`, count right-aligned in Mono 12 `--ink-3`.
- **Unread count:** when the folder has unread mail, the label weight becomes 600 in `--ink` and the count becomes `--ink` 600.
- **Hover:** `--panel-2`.
- **Active:** `--accent-tint-8` bg, label and icon in `--accent` 600.
  - Intercom's active item is a white pill on the grey panel [R23, R26]. Gmail's is a tinted fill with a bold count [R8]. Missive's is a filled grey pill with a two-part count [R15].
- **Two-part count for shared inboxes and teams:** `[2 | 8]` means 2 unread for me (accent text on `--accent-tint-8`) and 8 open total (`--ink-3` on `--panel-2`). Each chip is 18 px tall with radius 4. The pattern is Missive's "1 4" and "2 8" [R15 missive_shared_inbox_three_pane, R18].

### Structure

Each line below is an exact item.

**Personal**
- Inbox (count)
- Starred
- Snoozed (count)
- Reminders (count, threads waiting on a reply)
- Drafts (count)
- Scheduled (count)
- Sent
- Archive
- "More ▾", which reveals Spam (count) and Trash

Sources: Gmail's Inbox / Starred / Snoozed / Important / Sent / Drafts / More [R8]. Front's Open / Later / Done / Drafts / "Less ▴" / Sent / Trash / Spam [R13]. Superhuman's reminders [R4].

**SHARED INBOXES**
- support@, sales@, billing@ … each with an avatar or colour square (16 px) and a two-part count.
- Missive groups these under "Team spaces" [R15]. Front calls them "Shared" (Help Center 48, Escalations 6, Support 37) [R11, R13].

**LABELS**
- Each label has a 6 px dot and a count. A "+" appears on header hover.
- Gmail's Labels have coloured markers and a "+" [R8]. Missive also has a Labels section [R15].

**VIEWS (saved searches)**
- "Needs reply", "From VIPs", "Has attachment · this week", and user-created views.
- Intercom's VIEWS show counts per view [R23, R26]. Front also has Views [R11].

### Section header

- 28 px tall, 11/600 uppercase, `--ink-3`, 0.06em tracking.
- A chevron (12 px) collapses the section, and a "+" appears on hover.
- Intercom's TEAMS / TEAMMATES / VIEWS headers have chevrons [R23, R26]. Missive's "Team spaces" and "Labels" headers work the same way [R15].

### Footer (pinned bottom)

- "Keyboard shortcuts" with a `?` key cap, then "Customize sidebar".
- Intercom pins "Practise shortcuts" and "Edit sidebar" at the bottom of its nav [R23]. Missive has "Pin to sidebar" [R15].

## 7. List pane

### 7.1 List header (44 px, `--bg`, bottom 1 px `--line`)

- **Left:** title 15/600 ("Inbox") and a count in Mono 12 `--ink-3` ("128 · 12 unread").
- **Right:** icon buttons at 28×28:
  - Filter (opens chips: Unread, Has attachment, From VIP, Needs reply)
  - Sort ("Newest ▾" as text plus chevron)
  - Density
  - Layout toggle
- Sources: Intercom's "5 Open ▾ … Newest ▾" [R23]. Front's list title plus filter and sort icons [R12, R13]. Missive's search field with a filter icon above the list [R15].

### 7.2 Split-inbox tabs (36 px, under the header)

- **Tabs:** Important · Calendar · Team · Newsletters · Notifications · Other, then a final "+" that opens split settings.
- **Tab text:** 13/500 `--ink-2`, followed by a space and the count in Mono 12 `--ink-3`. Padding-x 10, and the tabs scroll horizontally with fade-free clipping.
- **Active tab:** `--ink` 600 text with a 2 px `--accent` underline flush with the bottom hairline. Its count shows in `--accent`.
- **Source:** Superhuman's "Important 4 Calendar 18 Team 15 Docs 40 Other 200", where the active tab is coloured and counts are lighter [R1 superhuman_split_inbox, R2 superhuman_inbox_rows_selected_frame].
- **Related patterns:**
  - Outlook's Focused/Other is the same idea in two tabs [R5, R6].
  - Front uses status tabs (Unassigned / Assigned / Snoozed / Archived) with an underline [R12].
  - HEY splits one view into "NEW FOR YOU" and "PREVIOUSLY SEEN" [R20].
- **Split settings** (dialog, 560 px):
  - Active and Inactive tabs. Each row shows the split name (13/600) and a description (12 `--ink-3`), a drag handle, and a gear icon.
  - "Add split" lets you choose a rule: from domains, to address, label, calendar invites, newsletters, or a query.
  - A library of presets: VIP, CRM (by domain), Team (by your domain), News, Notifications.
  - Source: Superhuman's Split Inbox Settings and library [R3 superhuman_split_inbox_settings].

### 7.3 Date-group headers (sticky, 28 px)

- Labels: "Today", "Yesterday", "This week", "Last week", then the month name.
- Style: 11/600 uppercase, `--ink-3`, bg `--panel`, padding-x 16, 1 px bottom `--line`.
- Sources: Missive's Today / Yesterday bands on a grey background [R15, R18]. Outlook's Today / Yesterday / Last week [R5, R6].

### 7.4 Row anatomy: Split mode (two lines, 60 px)

```
| 3 |12| [24 avatar] |10| Sender Name (2)                         📎 ⏰  11:42 |16|
|   |  |             |  | Subject in ink — snippet in ink-3 …   ● Label      |  |
```

**Container**
- Height 60 px, padding 10 px vertical, 16 px right, 15 px left (12 px plus a 3 px reserved bar slot).
- 1 px bottom `--line`, inset 16 px from the left so hairlines don't touch the bar.

**Avatar slot (24×24 circle)**
- Shows a photo, or initials (11/600 on a label-dot colour at 16 % tint with full-strength text). Brand senders use a favicon.
- On row hover or multi-select mode, the avatar becomes a 16 px checkbox centred in the slot.
- Sources: Outlook shows a selection circle in place of the avatar [R5 top row]. Intercom uses 24 px avatars in rows [R23]. Missive uses small 16–20 px avatars [R15].

**Line 1 (20 px)**
- Sender: 13 px, max 1 line, ellipsis.
- Thread count "(3)" in Mono 12 `--ink-3`. Gmail shows "Lauren, me 2" [R8]. Missive shows a "2" chip [R15].
- Right meta, in this order and with 6 px gaps:
  - Attachment icon (14 px, `--ink-3`)
  - Reminder or snooze icon if set
  - Assignee avatar (16 px) for shared inboxes
  - Time: Mono 12, `--ink-3`, right-aligned, fixed width 56 px
- Time format: "11:42" today, "Tue" this week, "Nov 8" this year, "8 Nov 2025" older. Every reference right-aligns dates [R8, R1, R15, R23].

**Line 2 (20 px)**
- Subject (13 px, `--ink-2`, or `--ink` when unread), then " — " and the snippet (13 px, `--ink-3`) on the **same line**, truncated with an ellipsis.
- Source: Gmail's "Subject — snippet" [R8, R9]. Superhuman shows the subject then a grey snippet on one line [R1].
- At the far right: up to 2 label chips (20 px tall, 11/500 `--ink-2` on `--panel`, 6 px dot, radius 4), then "+2". Superhuman puts label pills before the subject [R1]. Missive puts tag chips at the right of the row [R15].

### 7.5 Row anatomy: Full-list mode (one line, 40 px)

```
|3|12|[□ 16]|8|[☆ 16]|12| Sender (fixed 200) |16| ●Label  Subject — snippet ……………… |16| 📎 |8| 11:42 |16|
```

- **Columns:** checkbox, star, a fixed 200 px sender column, then labels, subject and snippet filling the middle, and the time on the right.
- **Hover:** the time is replaced by a hover action group (§7.7).
- **Sources:**
  - Gmail's checkbox / star / sender ~200 px / subject — snippet / attachment / date, with 40 px rows [R8 gmail_inbox_gm3_rail_nav].
  - Superhuman's fixed sender column of about 190 px with no checkbox or avatar [R1, R2]. We keep the checkbox because business users bulk-select.

### 7.6 States (all rows, both modes)

| State | Visual |
|---|---|
| Default (read) | bg `--bg`. Sender and subject 13/400 `--ink-2`. |
| **Unread** | A 6 px `--accent` dot centred in the 15 px left gutter. Sender and subject weight 600 `--ink`. Time weight 600 `--ink`. Gmail uses bold sender, subject and date [R8]. Missive shows a blue dot left of the subject [R15]. HEY uses a dot left of the avatar [R20]. Outlook adds a left blue bar and a blue subject [R5]. We use dot + weight only, never coloured subject text. |
| Hover | bg `--panel`. Time hides and hover actions appear (§7.7). The avatar becomes a checkbox. Cursor is default (not pointer). |
| **Open / selected** (the thread shown in the reading pane) | bg `--accent-tint-8`. A 3 px `--accent` bar in the left bar slot, full row height. Text colours unchanged. Superhuman uses a left accent bar with a light tint [R1, R2]. Intercom uses a lavender filled rounded row [R23]. Outlook uses a tint plus a left bar [R5]. Missive's solid blue fill with white text [R15] is rejected as too heavy for paper. |
| **Keyboard cursor** (j/k), when different from open | A 3 px `--accent` bar only, with no tint. In split mode the cursor and the open thread are the same row, so this state only appears in full-list mode and during multi-select. Source: Superhuman's cursor bar [R2]. |
| Focus-visible (Tab navigation) | A 2 px inset `--accent` ring at radius 0. Never combined with the hover bg. |
| **Multi-selected** | Checkbox checked (16 px, `--accent` fill, white tick, radius 4). Row bg `--accent-tint-5`. The selection count shows in the bulk bar (§7.8). Gmail [R8] and Outlook [R5] both use checkbox selection. |
| Snoozed / returning | A clock icon on line 1 and "Back 4 PM" in Mono 12 `--ink-3` in place of the time |
| Draft in thread | A "Draft" label in 12/600 `--danger` before the subject, as Gmail does |
| Muted / Newsletter | Sender `--ink-3`, and no unread weight in the "Newsletters" split. HEY shows feed items as quieter [R20]. |
| Dragging | The row lifts as a 1 px `--accent` outline at 92 % opacity. Drop targets in the nav get an `--accent-tint-8` background. No shadow. |

### 7.7 Hover actions (right side of the row, replacing meta)

- Four 28×28 icon buttons with 2 px gaps: **Archive** `E`, **Delete** `#`, **Mark read/unread** `U`, **Snooze** `H`.
- Icons are 16 px `--ink-2`, with an `--panel-2` hover.
- The tooltip shows the label and its key cap, for example "Archive  E".
- Sources: Gmail's on-hover row actions, and the Superhuman key map E / # / H / R / J / K / C / ⌘K / / [R4 and Superhuman marketing]. Outlook shows flag and delete icons in the row [R6].

### 7.8 Bulk-action bar

When one or more rows are selected, the bar **replaces** the list header at the same 44 px height.

- Tri-state checkbox, then "3 selected" (13/600).
- Then 28 px icon buttons: Archive `E`, Delete `#`, Mark read `⇧I`, Mark unread `⇧U`, Snooze `H`, Move to `V`, Label `L`, Assign (shared inboxes only), and "⋯" for Mute, Spam, Block sender and Create filter.
- A right link "Select all 1,240 in Inbox" in `--accent` 12.
- Esc clears the selection.
- Sources: Gmail's select-all checkbox and refresh toolbar above the list [R8, R9]. Outlook's command bar: Delete, Archive, Junk, Sweep, Move to, Categories, Undo [R5 outlook_web_three_pane_toolbar].

### 7.9 Undo toast

- Bottom-left of the list, 40 px tall, bg `--ink`, white 13 px text.
- Example: "Archived 3 conversations", followed by an "Undo  Z" button.
- Disappears after 6 s.
- Source: Superhuman's "Reminder set … UNDO" toast [R4], rendered flat and dark.

## 8. Reading pane

### 8.1 Toolbar (48 px, bottom 1 px `--line`)

- **Left:** Back/close `Esc` (full-list mode only), Archive `E`, Snooze `H`, Move `V`, Label `L`, Mark unread `U`, Delete `#`, then "⋯": Print, Show original, Mute, Block, Create filter, Copy link.
- **Shared inboxes add:** an "Assign to me" split button and a status button (Open / Done).
- **Right:** "12 of 128" in Mono 12 `--ink-3`, then prev/next chevrons `K`/`J`, then the context-panel toggle `I` (sidebar icon, active = `--accent`).
- Sources:
  - Missive: "Assign to me ▾", reply, snooze clock, archive, trash, more [R15, R19 missive_page_capture_reading_header].
  - Intercom: star, more, ticket, call, snooze, primary [R23].
  - Front: snooze, assignee chip, status "Open" [R14 front_conversation_header_tags].
  - Gmail: prev/next chevrons [R8].

### 8.2 Thread header (padding 24 top, 32 sides)

- **Subject:** 20/600 `--ink`, max 2 lines. Beside it, label chips (§7.4), then the message count in Mono 12.
- **Meta row (12 px, `--ink-3`):** "4 messages · 3 participants · Last activity 11:42", plus a participants avatar stack (16 px, up to 4, then "+n").
  - Front's meta row shows inbox, ticket ID, participant avatars "5" and links [R14].
  - Missive shows the task count "0/2" and a tag next to the subject [R15, R19].
- **AI summary line** (later, see §12): a 1-line `--panel` strip, 32 px, with a sparkle icon at 14 px `--ink-3` and the text "Lance reported a battery issue and asked for a replacement…", expandable. Source: Front's AI one-liner under the header [R14].

### 8.3 Messages

**Collapsed older messages**
- 44 px rows: avatar 24, sender 13/600, snippet 13 `--ink-3`, time Mono 12 right.
- More than 3 collapsed messages fold into a divider "⋯ 5 earlier messages" (12/500 `--accent`, centred on a hairline).

**Expanded message card**
- No card border. Messages are separated by a 1 px `--line` and 24 px of vertical padding.
- **Header row:**
  - Avatar 32.
  - Name 14/600 `--ink`, and "<email>" 13 `--ink-3` on the same line.
  - Line 2: "to me, Jessica +2 ▾" (12 `--ink-3`, a disclosure that opens a From / To / Cc / Date / Mailed-by table).
  - Right side: time (Mono 12 `--ink-3`), then Reply and ⋯ icons.
- **Body:** 14/22, max-width 720 px.
  - Quoted text is collapsed behind a "⋯" pill (24×16, `--panel`).
  - Attachments sit below the body as 56 px chips: file icon, name 13, size Mono 12, and download on hover. They lay out in a 2- or 3-column grid.
- Sources:
  - Missive's message header with name (domain), recipient line, time, reply and more [R15, R18].
  - Front's "Lance Hodge <email> To: …" with time "3h" [R14].
  - HEY's sender + "to Julie Young" pattern [R22].
  - Outlook's attachment thumbnails [R5].

### 8.4 Inline reply composer (docked at the bottom of the thread)

**Collapsed**
- A 44 px bar with "Reply", "Reply all" and "Forward" ghost buttons, plus the hint "R to reply · A reply all · F forward" in 12 `--ink-3`.

**Expanded**
- A `--raised` box with a 1 px `--line-strong` border and radius 8, min-height 160 px.
- **Top row:** a mode dropdown (Reply / Reply all / Forward / Internal note on shared inboxes), then To / Cc chips.
- **Editor:** 14/22.
- **Bottom toolbar (40 px):** Format, Attach, Snippet `;`, Emoji, Schedule, AI draft (later).
- **Right side:** a **Send** split button (`--accent`, 32 px): main "Send ⌘↵" plus a chevron menu: Send later…, Send + archive, Remind me if no reply.
- **Sources:**
  - Intercom's docked "Reply ▾" composer with placeholder "Use ⌘K for shortcuts" and an icon toolbar [R23].
  - Superhuman's Send / Send later / Remind me [R4].
  - HEY's inline reply box beside the message [R22].
  - The internal-note mode follows Front's "Add internal comment visible to teammates" [R11] and Missive's "Chat with your team…" [R15].

### 8.5 Full compose (new email, `C`)

- A docked panel at the bottom-right of the reading pane: 560×520, `--raised`, a 1 px `--line` border, radius 8 top corners, no shadow.
- Pressing `⇧C` pops it out to a centred dialog at 720 px.
- **Fields:**
  - From (a dropdown when the user has shared addresses)
  - To, with contact typeahead: avatar, name and email per row
  - Cc/Bcc toggle
  - Subject
  - Body
- **Footer:** same as the inline composer.
- **External-recipient warning strip:** 32 px, `--panel`, warn-colour icon, text "You're emailing people outside Acme".
- **Sources:**
  - Outlook's "Emailing external recipients" warning bar, recipient chips with avatars, and the attachment chip with its size [R28 outlook_compose_external_warning]. Treat this as a business must-have.
  - Superhuman's snippets with variables `{first_name}` (later).

## 9. Right context panel (320 px, `--panel`)

**Tabs (40 px)**
- **Person** · **Thread** · **AI** (later).
- 13/500 `--ink-2`. The active tab is `--ink` 600 with a 2 px `--accent` underline.
- Source: Intercom's "Details | AI Copilot" tabs with an accent underline [R23, R25].

**Person tab, top to bottom**

1. **Header (padding 16).**
   - Avatar 48, name 15/600, title and company 13 `--ink-2`, email 13 `--accent` (a link), and local time "14:32 local" in Mono 12 `--ink-3`.
   - Action row of 28 px icon buttons: New email, Copy email, Add to contacts, Open profile.
   - Source: Missive's contact header with name, email and an open-external icon [R17].
2. **DETAILS** (collapsible, 11/600 uppercase header, 40 px).
   - Key/value rows 32 px tall. The label is 13 `--ink-3` at 40 % width; the value is 13 `--ink`.
   - Rows: Company, Role, Phone, Website, First contacted, Last contacted.
   - Empty values show "+ Add" in `--ink-3`.
   - Source: Intercom's DETAILS / CONVERSATION ATTRIBUTES / USER DATA with label-value rows and "+ Add" [R25 intercom_details_context_panel, R23].
3. **RECENT CONVERSATIONS** (count chip).
   - 4 rows at 52 px. Line 1: subject 13/500. Line 2: snippet 12 `--ink-3` with the time on the right.
   - A status chip on the right (Open / Done) in 11/500 on `--panel-2`.
   - Ends with "See all" in `--accent`.
   - Source: Intercom's "Recent conversations 4" with Open/Closed chips and "See all" [R25].
4. **SHARED FILES.** The last 6 attachments exchanged with this person: 40 px rows (icon, name, size, date). HEY has a Files view of every attachment, each with a name, sender and size/date [R29 hey_all_files].
5. **UPCOMING.** The next 3 meetings with this person, as 44 px rows (date block, title, time). Outlook's search panel lists Upcoming events [R5 left card].
6. **NOTES.** A private note textarea, autosaved, with a 12 px "Only you can see this" hint. HEY lets you add a note to any contact (features page, https://www.hey.com/features/).
7. **COMPANY** (when the domain is recognised): Company name, Domain, People from this company (avatar stack + count). Source: Intercom's COMPANY DETAILS [R25].

**Thread tab**
- Participants list with roles (From / To / Cc).
- Labels (editable).
- Assignee and status (shared inboxes).
- All attachments in the thread.
- Activity log: assigned, labelled, snoozed, with Mono timestamps.
- Source: Front's "Resolved, tagged, +2 more" collapsed activity [R14].

**Integrations (later)**
- A 32 px icon strip at the panel's right edge (CRM, Billing, Calendar). Clicking one swaps the panel body.
- Source: Missive's far-right integration rail and Shopify card (lifetime spent, orders) [R17 missive_context_panel_integrations, R15].

## 10. Global search and ⌘K

### 10.1 Triggers

- `/` or clicking the field focuses search.
- `⌘K` opens the command palette, which shares the same dropdown and has an "Actions" group first.

### 10.2 Dropdown

- 640 px wide, anchored under the field, `--raised`, a 1 px `--line` border, radius 8, max-height 520 px.

**Empty query**
- **RECENT:** up to 5 recent searches, with a history icon and 36 px rows.
- **TRY:** filter suggestion chips such as `from:` `has:attachment` `is:unread` `label:` `after:`.
- Sources: Gmail's empty search shows recent queries with history icons [R10 gmail_search_typeahead]. Front's operator chips are grouped by Inbox / Message / Teammates / Properties [R11 front_advanced_search_operators].

**Typing.** Results are grouped in this fixed order, each group with an 11/600 uppercase header (28 px) and at most 4 items plus "See all n":

1. **Actions** (⌘K mode, or when the query matches a verb). Each row (36 px) is icon + label + right key caps.
   - Examples: "Compose  C", "Go to Snoozed  G S", "Snooze…  H".
   - Source: Intercom's palette of Compose a reply R / Compose a note N / Use macro # / Ask AI Copilot ⌘/ [R24 intercom_command_k_palette].
2. **People.** Avatar 24, name 13/500, email 12 `--ink-3`. Selecting one opens a "from:person" filter or their profile. Outlook has a People scope [R7 outlook_search_scope_chips].
3. **Messages.** Two-line rows of 48 px: subject 13/500 with **matched text in weight 600 on `#ECE6D6`** (a warm highlight, not accent), and sender + date in 12 `--ink-3`. Gmail shows subject over sender for message suggestions [R10] and highlights matches [R9].
4. **Files.** File icon, name, size, sender and date. Outlook has a Files scope [R7]. Gmail mixes Docs into suggestions [R10].
5. **Labels and views.**

**Footer (32 px, `--panel`, top `--line`)**
- `↑↓ navigate`  `↵ open`  `⌘↵ see all results`  `esc close`, with key caps in Mono 11.
- Source: the Intercom palette footer "↑↓ to navigate ↵ to select Esc to close" [R24].

**Tokens**
- Typing an operator converts it to a token chip inside the field: 22 px, `--panel`, radius 4, with an × button. Example: "From: Megan Bowen ×".
- Sources: Outlook's "From: Megan Bowen ×" token [R7]. Front's operators [R11].

### 10.3 Results page (in the list pane, replacing the folder)

- **Header (44 px):** "Results for 'pottery'" plus a count, and a scope segmented control **Mail | People | Files** (28 px tall, active = `--accent-tint-8` + `--accent` text). Gmail uses a Mail / Messages / Spaces segment [R9]. Outlook uses All / Mail / Files / Teams / People [R7].
- **Filter chip row (36 px, horizontal scroll):** From ▾, To ▾, Date ▾ (Any time / 7 days / 30 days / custom), Has attachment, Is unread, Label ▾, In: folder ▾.
  - Chip: 28 px, 1 px `--line-strong`, radius 6, 13 px. When active: `--accent-tint-8` bg and an `--accent` border.
  - Source: Gmail's From / To / Anytime / Has attachment / Is unread chips [R9 gmail_search_results_grouped].
- **Groups:** "BEST MATCHES" (top 3 by relevance) then "ALL RESULTS" (by date). Each group header is collapsible, with the same style as the date groups. Source: Gmail's "Best Match" then "All results" [R9].
- **Rows:** identical to the list rows, with highlighted matches.

## 11. Empty, loading and error states

All of these are flat, use no illustrations, and teach shortcuts.

| Where | Spec | Evidence |
|---|---|---|
| Inbox zero (list) | Centred vertically in the list. A 20 px check icon `--ink-3`, then "You're all caught up" 15/600, then "3 snoozed conversations return today at 16:00" 13 `--ink-3`, then a ghost button "View snoozed". | HEY's calm sectioned Imbox [R20]. We deliberately avoid hero art, per the founder's direction. |
| Empty split tab | "Nothing in Calendar" 13/500 + "Edit split" link `--accent` | Superhuman split settings [R3] |
| Reading pane, nothing open | Centred: "No conversation selected" 15/600, then a 2-column cheat sheet of 8 shortcuts (key cap + label: J/K next/prev, E archive, R reply, C compose, H snooze, / search, ⌘K commands, ? all shortcuts) | Intercom's composer hint "Use ⌘K for shortcuts" and "Practise shortcuts" [R23]; the Superhuman shortcut set [R4 page] |
| Search, no results | "No results for 'x'" + "Try removing filters:" followed by the active chips with × + "Search all folders" | Gmail chips [R9] |
| Loading list | 12 skeleton rows at the exact row height. Bars on `--panel-2`, radius 4: avatar 24 circle, sender 120×10, time 32×10, subject 220×10. Opacity pulses 1 → 0.6, 1.2 s. No shimmer gradient. | — |
| Loading thread | A header skeleton (subject 320×16) + 3 message skeletons | — |
| Offline / sync error | A 32 px strip at the top of the list: `--panel`, warn icon, "Can't reach the server. Retrying in 8 s", "Retry" link | — |

## 12. Feature list

### Must-have for v2 (build now)

1. Five-pane frame: top bar, rail, nav, list, reading pane, context panel. Responsive rules as in §3. [R23, R15, R8]
2. Global search: typeahead grouped by type, operators that become token chips, a results page with scope + chips + Best/All groups. [R9, R10, R7, R11]
3. ⌘K command palette with every action and its shortcut. [R24]
4. Full keyboard map:
   - j/k, Enter, Esc
   - e archive, # delete, r/a/f reply / reply all / forward, c compose, h snooze, u unread, l label, v move, x select, s star
   - g i / g s / g d to go to Inbox / Sent / Drafts
   - / search, ⌘K, ? help
   - Hints in every tooltip and key caps in menus. [R4, R24, R23]
5. Split inbox: default splits plus user-defined splits (rules by from-domain / to / label / query), with tab counts. [R1, R3]
6. Two density modes (60 px split, 40 px full list) and a layout toggle. [R8, R1, R23]
7. Every row state from §7.6, including hover actions and multi-select with the bulk bar. [R8, R5]
8. Date-group headers. [R15, R5]
9. Snooze (with presets: Later today, Tomorrow 09:00, Next week, Custom) and Remind me if no reply. [R4]
10. Send later (scheduled), Undo send (10 s), and an undo toast for every destructive action. [R4]
11. Labels (dots, multi-label) and saved Views in the nav with counts. [R8, R26]
12. Shared inboxes: assign, Open/Done status, two-part counts, internal notes in the thread. [R15, R14, R11]
13. Threaded reading pane: collapsed history, quoted-text folding, attachment chips, an inline docked reply. [R15, R23, R14]
14. Person context panel: details, recent conversations, shared files, upcoming meetings, notes. [R25, R17]
15. External-recipient warning in compose. [R28]
16. Empty and loading states as in §11.

### Later (v2.x)

- **AI:** a one-line thread summary [R14], auto-draft ("Auto Draft to Maria" card) [R30 superhuman_auto_draft], and an AI tab in the context panel [R23].
- **Snippets/templates** with `{first_name}` variables, shared with the team. [superhuman.com/mail "Team Snippets"]
- **Screener** for first-time senders (Yes/No). [R21]
- **Focus & Reply** mode: work through the "Reply later" queue with inline replies. [R22]
- **Tasks from emails and a task view** grouped by assignee. [R16 missive_task_view_grouped, R15]
- **Integration rail** in the context panel (CRM, billing). [R17]
- **Read receipts or tracking blocking** (HEY's "spy tracker" blocking is worth considering as a privacy differentiator; https://www.hey.com/how-it-works/).
- **Analytics and SLA** for shared inboxes. [R27 page / Intercom]
- **Mobile layouts.**

---

## 13. Implementation notes (shadcn/ui mapping)

| Part | Component |
|---|---|
| Panes | `ResizablePanelGroup` (list ↔ reading pane handle only). Nav and context panel are fixed width and toggle width with a transition. |
| List | Virtualised (`@tanstack/react-virtual`). Row heights are constant (60 or 40, groups 28), so use the fixed-size estimator. |
| Search / ⌘K | `Command` (cmdk) inside a `Popover` for the top-bar field, and `CommandDialog` for ⌘K. Group order is fixed as in §10.2. |
| Tabs | `Tabs` with an underline variant (custom: the 2 px `--accent` underline sits on the bottom hairline). |
| Tooltips with key caps | `Tooltip` + a `Kbd` component (Mono 11, 18 px tall, padding-x 4, `--bg`, 1 px `--line`, radius 4). |
| Menus | `DropdownMenu` items 32 px with a right `Kbd`. |
| Composer | Tiptap or Lexical inside a `--raised` box. Send is a split `Button` + `DropdownMenu`. |
| Shadows | Remove all shadcn default `shadow-*` classes, project-wide (Popover, Dialog, Dropdown, Toast). Replace with a 1 px `--line` border. |
