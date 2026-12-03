# Fllare Calendar: build spec (v2)

Tokens used: bg `#FAF9F6`, panel `#F1EEE9`, ink `#111`, hairline `#DEDBD6`, accent `#0007CB` (selection, focus, links, primary, "now" line, today marker). Flat: no shadows, gradients, glows. Popovers and menus are separated by a 1px hairline and a panel-or-bg fill, never a drop shadow. Geist for UI, Geist Mono for times/shortcuts. Desktop reference width 1440x900.

Reference sources (all in this folder, URLs in SOURCES.md): Notion Calendar (`notion-calendar_*`), Fantastical (`fantastical_*`), Google Calendar (`google-calendar_*`). Outlook Calendar and Cron/Amie marketing pages exposed no real UI images (only hero art / blocked help centre), so Outlook is not cited; Outlook behaviours below (scheduling assistant, RSVP) come from general product knowledge and are marked "(knowledge)".

Honesty note on measurements: Notion images are 2x crops of the real app (`notion-calendar_3day-view...webp` is 2048px wide = 1024 CSS px), so px values there are read off at half scale. Google images are stylised illustrations; used for anatomy, not pixel values.

## 1. Shell layout (1440x900)

Reference: `notion-calendar_3day-view_minimonth_calendar-list_side-panel.webp`, `notion-calendar_week-view_desktop-plus-mobile.webp`.

| Region | Width | Notes |
|---|---|---|
| App rail + top bar | inherited from Fllare platform chrome | Calendar adds only the toolbar row below |
| Left sidebar | 240px fixed, bg `#F1EEE9`, right hairline | Collapsible to 0 (shortcut `[`). Notion's is ~203px; we need room for account emails + shared calendars |
| Main grid | flex, min 560px | bg `#FAF9F6` |
| Right context panel | 280px, optional, hairline left | Event detail / scheduling snippet / quick meeting. Hidden below 1280px width. Notion uses ~250px |

Left sidebar, top to bottom (Notion ref): mini-month, then "My calendars" grouped by account, then "Add calendar account", with the sidebar scrolling as a unit.
1. Mini-month (padding 16px): header `Month YYYY` 13px/600 + chevrons 24px hit targets. Weekday row 11px Geist Mono uppercase `#6B6760`. Day cells 28x28, 12px; today = solid accent circle with white numeral (Notion uses a red circle; we use accent blue); selected range (the visible week or 3-day span) = `#E6E3DD` rounded pill spanning cells; out-of-month days `#B5B1AA`. Click = jump, drag = select range.
2. Calendar list: account header (email, 11px, `#6B6760`, ellipsised) then rows 28px high: 14px checkbox-square tinted with the calendar colour (checked = filled, unchecked = 1px outline) + name 13px. Row hover shows a `...` button (rename, colour, settings, hide others). Groups: Personal / Work / Shared with me / Subscribed (holidays, ICS). Google ref: `google-calendar_my-calendars-list_checkboxes_colour-blocks.webp` shows square checkboxes filled with the colour, group title "My calendars". "Other calendars" is a second collapsible group with `+` to add (subscribe by URL, browse company, create).
3. Footer: "Add calendar account" ghost button 28px.

## 2. Toolbar (48px tall, hairline bottom)

Ref: Notion toolbar `3 days v | Today | < >` plus a big `January 2024` title; Fantastical week view (`fantastical_week-view_ipad.webp`).
- Left: title `Month YYYY` 20px/600 ink; for a week spanning months `Jan 29 - Feb 4, 2024`. ISO week number in Geist Mono 11px `#6B6760` beside it.
- Centre-right: `Today` button (28px high, 1px hairline, radius 6, 13px), prev/next chevron buttons 28x28 (shortcuts `J`/`K` or arrows), view switcher.
- View switcher: segmented control, 28px high: `Day | 3 days | Week | Month | Agenda`; active segment = ink text on `#F1EEE9`, accent 2px underline not needed. Dropdown fallback below 1100px (Notion uses a dropdown `3 days v`). Shortcuts `D`, `3`, `W`, `M`, `A`.
- Far right: timezone chip (Geist Mono 11px, e.g. `PST`), search, `New event` primary button (accent fill, white text, 28px high, `C`).
- Dual time zones: the grid gutter can show two zones side by side (Notion shows `EST` and `PST` labels at the head of the gutter, with a `+` to add one; the second gutter is 40px). Must-have: one secondary zone.

## 3. Time grid (Day, 3 days, Week)

Ref: `notion-calendar_3day-view...` (gutter + columns), `notion-calendar_week-view...`.
- Hour height 48px (Notion ~47px); half-hour hairline `#EBE8E3` dashed optional, hour line `#DEDBD6`. Density toggle: Compact 36px / Default 48px / Roomy 64px. Visible 8 hours by default at 900px height; scroll starts at 07:00 or at "now -1h" on today.
- Gutter: 56px per time zone, labels 11px Geist Mono `#6B6760` right aligned, first label hidden at 00:00.
- Day header row 56px: weekday 11px uppercase mono + date numeral 20px/500. Today: numeral in solid accent circle 28px, white text. Weekend columns tinted `#F5F3EF` (Fantastical and Google both differentiate weekends or days off); non-working hours (outside working hours set in settings) tinted the same.
- All-day / multi-day strip below header: chips 20px high, radius 4, 12px text, max 3 rows then `+N more`; collapsible with a chevron at the gutter (Notion has the collapse caret at left of the strip). Section is part of the scroll-stable header.
- Current time line: 2px accent, a 8px accent dot at the left of the gutter edge, plus a mono time label `10:10` in the gutter replacing the nearest hour label (Notion: `10:10 AM` bold in gutter, black line across today). Spans all columns at 1px lighter `rgba(0,7,203,.35)` except in today's column.
- Column width: (main width - gutter) / N days; week at 1440 with sidebar+panel = about (1440-240-280-56)/7 = 123px. Minimum 96px, below that horizontal scroll or fall back to 3-day.

## 4. Event block anatomy

Ref: Notion blocks in `notion-calendar_3day-view...` (3px left bar, tinted fill, 2-line text), Fantastical chips in `fantastical_event-chips_conference-join_attendee-rsvp.png`.
- Fill: calendar colour at 14% over bg (flat, solid precomputed hex, no alpha stack); left bar 3px solid calendar colour; radius 4px (right side only if bar is flush); 1px gap between adjacent blocks; 2px inset from column edge.
- Text: title 12px/500 ink, 1-line clamp when height < 36px (then time inline after title in 11px mono `#6B6760`, like Notion's `Checkin w/ Salvador 4:...`), else title wraps (max lines = floor((h-8)/15)) and time `10 - 11 AM` in 11px Geist Mono below. Icon prefix 12px for conferencing/recurring/lock (Notion prefixes emoji/icons on titles).
- Min height 20px (15 min = 12px at 48px/h; snap visual min to 20).
- Overlaps: columns split side-by-side with 40% overlap stagger (Notion indents the second event and overlaps it, e.g. "Data Scienc..." over "DS Quarterly"); cascade with 12px offset, hover brings to front. Max 3 lanes then collapse to `+N`.
- States: default; hover (bar thickens to 4px, bg +4% ink); selected (1.5px accent outline, 2px offset ring not allowed as shadow so draw as border); focus (keyboard, same accent outline); dragging (opacity .85, snaps to 15 min, shows time tooltip mono 11px on `#111` text white); resizing (bottom handle 6px, `ns-resize`); declined (strikethrough title, fill transparent, 1px dashed bar; Notion strikes through declined events); tentative/"maybe" (diagonal hatch is a gradient, so use dashed 1px outline + no fill, as in Notion's dashed "needs response" blocks); needs-response (dashed accent outline); past events today (text `#6B6760`); all-day chip solid at 20% tint; birthday/holiday chips grey `#EBE8E3`.
- Calendar colour palette: exception to "one accent". Calendar identity colours are data, not chrome. Use 8 desaturated swatches: `#C9542B`, `#B8860B`, `#3F7F4F`, `#2B7A8C`, `#6B4FA3`, `#A33D6B`, `#5C6672`, `#8A6A3F`; the interface accent `#0007CB` is reserved for selection/today/now/primary and is not offered as a calendar colour. Decision to confirm with founder.

## 5. Event popover (click) and detail panel (double click / Enter)

Ref: `notion-calendar_day-view_event-context-menu_calendar-picker.webp` (right-hand detail with date/time row, conferencing, location, participants, calendar selector), `fantastical_event-chips_conference-join_attendee-rsvp.png` (Join button, attendee avatars with RSVP ticks), `google-calendar_appointment-booking-slots_picker.webp`.
Popover: 360px wide, anchored beside the block, 1px hairline border, bg `#FAF9F6`, radius 8, padding 16px, no shadow (use bg contrast + border).
1. Top row (28px): actions right-aligned: edit (pencil), delete, copy link, `...`, close. Left: colour dot 10px + calendar name 12px.
2. Title 16px/600; below it date + time `Wed, Jan 17 - 10:00 - 11:00 AM` 13px; duration `(1h)` and recurrence `Weekly on Wed` 12px `#6B6760`; time zone if differs.
3. Join row (if conferencing): primary button `Join Fllare Meet` (accent) 28px + copy-link icon; dial-in collapsed.
4. Location row (map pin) with link.
5. Attendees: avatar stack 24px + `7 guests - 4 yes, 1 no, 2 pending` and expand to list rows 32px: avatar, name, role (organizer), RSVP icon (check = yes, x = no, ? = pending). Free/busy dot for each at event time.
6. Description (3-line clamp) + attachments chips (from Files).
7. Footer RSVP segmented control: `Yes | Maybe | No` (28px), active = ink on `#F1EEE9`, selected Yes gets accent check. "More options" dropdown: propose new time, reply to all.
Loading: skeleton lines in `#EBE8E3` (no shimmer gradient: use opacity pulse 1s). Error: inline banner with retry.

## 6. Create / edit event

Ref: Notion right panel (date, participants, conferencing, calendar) and Google appointment ref.
- Quick create: click-drag on grid creates a ghost block with accent outline; releasing opens a 360px popover: title input (autofocus), time range editable, guests input, calendar select, `More options` opens the full editor. Natural-language title parsing (Fantastical's signature feature): `Lunch with Rob tomorrow 12-1pm at Nobu` pre-fills fields live, with parsed tokens underlined in accent. Later; core parser for date/time/duration is must-have.
- Full editor: right panel 400px or modal 720px. Sections as rows with 20px icon column: title (20px), time (start/end pickers, all-day toggle, time zone link, repeat), guests, conferencing (Add Fllare Meet / Zoom / Meet), location, description (rich text mini), calendar and colour, visibility (default/private), busy/free, reminders (add multiple), attachments.
- Guest input: autocomplete from Contacts (avatar, name, email, company). Typing an email not in Contacts shows `Invite email@...`. Free/busy resolved inline: after adding, a `Find a time` link opens the availability view (section 7).

## 7. Availability / scheduling

Ref: `google-calendar_appointment-booking-slots_picker.webp` (month picker with day dots + slot buttons 9:00-12:00 in a column), Notion's "Share availability" and "Quick meeting" blocks in the right panel (`notion-calendar_3day-view...`), `fantastical_event-chips_conference-join_attendee-rsvp.png`.
- Find a time (must-have): side-by-side lanes in the time grid, one lane per attendee, busy blocks as solid `#E3DFD8` with a 1px border (no hatch or gradients), working hours in tint, suggested slots outlined in accent with a `Hold` affordance. Top bar chips for each attendee with RSVP and tz offset. Auto-suggest the 3 best slots (all free, inside everyone's working hours).
- Share availability: `S` opens a picker; user clicks slots on the grid (blue outlined) and gets a copyable snippet `Wed 17 Jan: 10:00-11:00, 14:00-15:00 (PST)`. Right panel block: button `Share availability` + mono key `S`; `Quick meeting` row with `Meet with...` field + key `F` (opens contact search, shows overlap).
- Booking pages (later): slot picker 320px card: month grid (day dots), selected day highlighted accent circle, slot buttons 36px high full width outlined, selected slot accent fill, timezone select.

## 8. Month view and Agenda

- Month: 6x7 grid, cells min 120px high at 1440. Date numeral top-right 12px (today = accent circle 22px), event rows 20px chips with a 6px colour dot + title 12px + start time mono (all-day = filled chip). Max 4 per cell, then `+N more` opens a 280px popover day list. Previous/next month days at 50% ink. Drag chips between days. Week number column 32px optional.
- Agenda (must-have for scanning): single column 720px centred or fill, grouped by day with sticky day header 32px (`Wed 17 Jan - Today`), rows 40px: time range mono 80px, colour dot, title, location/guests right, RSVP state. Supports infinite scroll and `Jump to date`.

## 9. Other panels

- Notifications and reminders: popup 320px at top-right 5 min before (title, time, Join button) mirroring the Notion menu bar popover `notion-calendar_menubar-upcoming-events-popover.webp` which lists today's events with time, a Join button on the current one and shortcuts. Fllare: "Up next" widget in the global top bar (`Standup in 12 min  Join`).
- Time insights (later): donut of hours by calendar plus weekly meeting load bar; ref `google-calendar_time-insights_breakdown.webp` (donut with legend: Important / Personal / Accounting). Render as flat rings in the 8 calendar colours.
- Settings (later): working hours per weekday, density, week start, secondary tz, appearance (Light/Dark/Device cards; ref `google-calendar_appearance_density-and-theme.webp` shows 3 selectable cards plus a compact/comfortable density picker).

## 10. States checklist

| Surface | Empty | Loading | Error | Other |
|---|---|---|---|---|
| Grid | Faint "Nothing scheduled. Press C to create an event" centred, ink 14px + mono key chip, only on a fully empty visible range | Column skeleton blocks at 3 heights, hour lines render immediately | Top banner `Couldn't sync Work calendar. Retry` with accent link; stale events remain | Offline: banner + read-only |
| Calendar list | `No calendars. Add an account` button | 3 skeleton rows | Row-level warning icon + tooltip | Hidden calendars text `#B5B1AA` |
| Popover | n/a | skeleton | inline | Read-only (no edit icons) for shared view-only calendars |
| Find a time | `Add guests to compare availability` | lane skeletons | `Couldn't read Sam's availability` row with dashed lane | No common slot: banner offering nearest 3 |
| Agenda | `Your day is clear` | row skeletons | banner | |

## 11. Accessibility and keyboard

Grid is a `grid` role, events are buttons in tab order; arrow keys move the cursor by 15 min / day; `Enter` opens popover; `E` edit; `Backspace` delete (with undo toast 5s); `T` today; focus ring 2px accent. Shortcuts shown as Geist Mono chips on buttons and in `?` overlay (Notion lists Command menu, Go to date, All keyboard shortcuts in its panel). Cmd+K opens a command menu with `Go to date`, `New event`, `Switch view`.

## 12. Must-have vs later

Must-have (v1 replaces Outlook basics): mini-month; calendar list with colours/visibility; Day/3-day/Week/Month/Agenda; toolbar with Today/arrows; now line; drag/resize/create; event popover and full editor; guests with RSVP and free/busy; find-a-time; recurrence; reminders; all-day strip; Join conferencing button; timezone secondary column; keyboard shortcuts; subscribe ICS; Google/Outlook CalDAV sync; undo; empty/loading/error states.
Later: natural-language create; booking pages and share availability links; time insights; focus time/OOO blocks; tasks panel with drag-to-schedule (ref `notion-calendar_tasks-panel_drag-to-schedule_minimonth.webp`: left list grouped by status `Not started 3`, draggable card onto the grid); menubar/desktop widget; rooms/resources; multi-timezone planning; themes.

## 13. Findings: top patterns (what to copy)

1. Left sidebar = mini-month + grouped calendar list with colour squares (Notion, Google).
2. Event block = 3px left bar + tinted fill + title/time two-line, adaptive to height (Notion).
3. Toolbar: large month title + Today + chevrons + view dropdown/segmented (Notion, Fantastical).
4. Dedicated right context panel with Share availability / Quick meeting and shortcut chips (Notion).
5. Dashed/outlined styling for unconfirmed events, strike-through for declined (Notion).
