# Fllare Files: build spec (v2)

Tokens: bg `#FAF9F6`, panel `#F1EEE9`, ink `#111`, secondary `#6B6760`, hairline `#DEDBD6`, accent `#0007CB` (selection, focus, links, primary). Flat, no shadows, no gradients. Geist UI; Geist Mono for sizes, dates, hashes.

References (URLs in SOURCES.md): Google Drive (`google-drive_*`), OneDrive (`onedrive_*`), Dropbox (`dropbox_*`). Box's pages exposed no UI imagery (cookie wall and abstract art), so Box is not cited; Box behaviours (metadata columns, access-level badges) are product knowledge and marked "(knowledge)". Drive's marketing images are illustrations; the first one (`google-drive_home...jpg`) is a real UI frame. OneDrive's `onedrive_photos-gallery...png` is the real web UI at small size.

## 1. Shell layout (1440x900)

Ref: `google-drive_home_suggested-folders_file-list.jpg`, `google-drive_share-dialog_role-menu_expiry.webp`, `onedrive_photos-gallery_left-nav_storage-meter.png`.

| Region | Width | Notes |
|---|---|---|
| Module nav | 240px, bg `#F1EEE9`, hairline right | Drive's rail is ~250px; OneDrive's ~190px |
| Main | flex | bg `#FAF9F6` |
| Details/preview panel | 360px, hairline left, toggle `I` | Hidden by default, remembered |

Module nav top to bottom: `New` button (primary, accent fill, 36px high, full width minus 16px margin; Drive's `+ New` pill; ours rectangular radius 6), then Home, Activity, Recent, Starred, Shared with me, My files, Shared drives (Teams), Trash; at the bottom storage meter (below). Active item: bg `#E8E9FB` (accent 8%), accent icon and ink text 13px/500; rows 32px, icon 16px, gap 10px. Drive uses a blue-tinted pill for the active item (`google-drive_home...`), OneDrive a bold label with accent icon; we use the tinted rectangle radius 6.

Storage meter (OneDrive ref: `Storage` label, thin bar, `42.29 GB used of 1.05 TB`): 12px label `Storage`, 4px bar `#DEDBD6` with fill ink (accent turns to `#B3261E`-ish danger only at >=90%), caption 11px mono `42.3 GB of 1 TB`, link `Get more storage` accent. Click opens usage breakdown (later).

## 2. Top bar / search

Ref: `google-drive_home...` (search pill with `Get answers from Drive` and filter-sliders icon), `google-drive_search_type-people-modified-chips.webp`.
- Search field 480px (in global chrome, but Files adds scope): placeholder `Search files`, focus opens dropdown with suggestions: recent files and folders rows 40px (icon, name, modified date right in mono, as in Drive: `Corporate Policies  Jul 8`), and filter chips row below the field: `Type`, `People`, `Modified`, `Location` (Drive). Chips 28px, hairline border, radius 14, active = ink fill + white text. Results page = list view with the same chips persisted.
- Advanced filter button (sliders icon) opens a 400px panel: type, owner, modified range, in folder, contains words, shared with, trashed.

## 3. Main header

48px: breadcrumb left, view controls right.
- Breadcrumbs (ref `google-drive_desktop-sync_folder-tree.webp` shows back/forward arrows + `> Project files` breadcrumb): back/forward chevrons 28px, then `My files / Clients / Acme / Contracts` 13px; each segment is a link, hover bg `#F1EEE9`; last segment ink 600 with a caret opening folder menu (New folder, Share, Details, Download, Rename, Colour). Truncate middle segments to `...` with a dropdown at width < 480px. Drop-target: dragging a file onto a breadcrumb segment moves it.
- Right: sort control (`Name v` with direction toggle), view toggle (list | grid, 2 icons 28px, active ink on `#F1EEE9`; Drive's toggle is the list icon top-right of `My Drive`, `google-drive_share-dialog...`), details toggle (info icon).
- Filter chips row 40px (below header): `Type v | People v | Modified v | Source v` plus `Clear`. Appears on Home, Recent, Shared with me.

## 4. List view (default)

Ref: `google-drive_home_suggested-folders_file-list.jpg` (columns Name | Details), `dropbox_admin-console_activity-table.webp` (dense table with filters on top), `onedrive_files-list-overview.png`.
- Header row 32px sticky: `Name`, `Owner`, `Modified`, `Size`, `Sharing`, `Location` (Recent only) in 11px/600 uppercase `#6B6760`; sort arrow on active column; right-click header toggles columns; resizable.
- Row 40px (Drive rows are ~54px in the marketing frame: too loose; target 40, compact 32, comfortable 52). Columns: checkbox 32 (hover/selection only) | type icon 20px (flat monochrome glyph, coloured only by type: doc, sheet, slide, pdf, image, video, archive, folder; use ink tones plus a 3px tint square, no brand colours, folders `#8A8479` filled) | name 13px/500 flex min 260, with trailing 14px glyphs: shared (people), starred, lock | Owner 24px avatar + name 12px (160) | Modified `Jan 22, 2026` mono 12px (120) with `You edited` / `Alvaro edited` actor prefix in details variant | Size mono 12px right-aligned (80) | Sharing chips/avatars stack 20px (100) | `...` row menu 28px.
- Suggested sections on Home (Drive ref): `Suggested folders` = 3-4 cards 280x48 (folder glyph, name 13px, `in Campaigns` 12px `#6B6760`, `...`), radius 8, bg `#F1EEE9`; `Suggested files` list under it with `Details` column showing last activity (`You opened - 3:45 PM`, `Jessie Williams shared with you`). Sections collapse with chevron. Folders sort first optionally (setting).
- Row states: hover `#F5F3EF` + checkbox + quick actions (Share, Download, Star, `...`) appear right-aligned over Size area; selected `#E8E9FB` with accent left 2px; focused: accent outline inset; renaming: input replaces name, extension not selected; dragging: ghost chip `3 files` 28px ink on `#F1EEE9`; drop target folder row: 1.5px accent dashed outline + tint; uploading: row with 2px accent progress under name + `Uploading 42%`, cancel `x`; error: red text + retry; offline/pending sync icon (Drive `Syncing new changes` toast ref `google-drive_desktop-sync_folder-tree.webp`).
- Multi-select: shift/cmd click, drag marquee; bulk bar replaces header `3 selected | Share | Move | Download | Star | Delete | x`.
- Context menu (right-click, 240px, hairline, bg `#FAF9F6`, items 32px, shortcuts mono right): Open, Open with, Preview (Space), Share (S), Get link, Move to (M), Add shortcut, Star, Rename (F2), Make a copy, Download, Version history, Details, Delete (Del, red).

## 5. Grid view

Ref: `onedrive_photos-gallery_left-nav_storage-meter.png` (gallery: 4-up tiles with `For you` cards above, date range label `Feb 12 - Apr 14, 2024`), `dropbox_shared-folder_member-avatars.png` (folder with avatars).
- Tiles: default 200x168 (thumbnail 200x120 area + 48px label bar). Grid gap 12px, padding 24px; size slider S 160 / M 200 / L 280. 1440 with 240 nav: (1440-240-48)/(200+12) = 5 columns.
- Tile: thumbnail radius 6 on `#F1EEE9`, 1px hairline; below: type icon 16px + name 13px (1 line ellipsis) + sub line 11px `#6B6760` (`Edited 2d ago`); folders show a folder glyph tile with item count mono. Checkbox top-left on hover (22px), `...` top-right, shared avatars bottom-right 18px.
- Images/videos: object-fit cover; video duration badge bottom-right (OneDrive shows `0:48` pill): 11px mono white on `#111` 80%.
- Photo mode (later): justified rows grouped by date with sticky date labels (OneDrive `Feb 12 - Apr 14, 2024`), `For you` memories row of 3 cards.
- Thumbnails generated server-side (docs: first page; PDF: page 1; images: 400px; fallback: type glyph on panel colour). Loading: tile skeleton `#EBE8E3`; failed: glyph.

## 6. Preview and details panel

Ref: `google-drive_activity-feed_comments-approvals.webp`, `google-drive_search...`, and the Drive highlight-to-comment illustration (not saved) for annotation.
- Quick preview (Space): modal 90vw x 90vh bg `#FAF9F6` over `rgba(17,17,17,.45)` scrim (flat scrim ok), top bar 48px: filename, `< >` previous/next in folder, Share, Download, Open in editor, `x`. Viewers: PDF (page nav mono `1 / 9`, zoom), images (fit/100%), video/audio, office docs (read-only render), text/code (Geist Mono), unsupported = icon + Download.
- Details panel 360px: tabs `Details | Activity | Comments`. Details: large 64px thumbnail, name, type, size, owner, created/modified, location (breadcrumb link), sharing summary (avatars + `Manage access`), description, tags, version history link. Activity: reverse-chronological rows with avatar, `Rachel edited`, time (Drive `Activity` feed ref groups by `Recent comments`, `Shared with me`, rows 48px with action link `Open comment` in accent on the right).
- Comments: thread cards, @mention contacts, resolve button; highlight-to-comment on PDF/doc.

## 7. Sharing UI

Ref: `google-drive_share-dialog_role-menu_expiry.webp`, `dropbox_share-dialog_hero.png`, `dropbox_share-dialog_people-and-roles.png`, `dropbox_share-link-copy_realtime-activity.png`, `google-drive_shared-drive-settings_permissions.webp`.
Dialog 560px wide, radius 12, bg `#FAF9F6`, 1px hairline, scrim behind, padding 24px (no shadow).
1. Title `Share "Presentation"` 18px/600 (Drive).
2. Add-people field 44px: chips for recipients (avatar 18 + name + `x`, Drive's `Rachel Thomas x`), autocomplete from Contacts (avatar, name, email, company), role select at right `Editor v` 120px: Viewer / Commenter / Editor with check on current (Drive menu), divider, `Edit expiration`. Dropbox's equivalent: `Can edit / Can view` dropdown beside each person (`dropbox_share-dialog_people-and-roles.png`).
3. Under the field: `Access expires Aug 16, 11:59 PM` row with timer icon (mono time), `Notify people` checkbox (default on), optional message textarea 80px.
4. `People with access` list: rows 48px: avatar 32, name 13/500, email 12 secondary, role select right; owner row says `Owner` plain; Dropbox shows eye/pencil icon for view/edit status.
5. `General access`: row with globe/lock icon, select `Restricted | Anyone in <workspace> | Anyone with the link`, role select; helper text 12px.
6. Footer: `Copy link` (link icon + text, secondary button) left; `Done`/`Send` (accent fill) right. Link options (later): password, expiry, disable download (Dropbox: passwords, expiration dates).
States: loading list skeleton; send error inline; external-domain warning banner `Sharing outside Acme`; no-permission-to-share = fields disabled + note.
Shared drives/Teams settings (admin, ref `google-drive_shared-drive-settings_permissions.webp`): checkbox list `Allow people outside of the org`, role permission toggles; later.

## 8. Upload, new, drag-drop

- `New` menu 240px: New folder, File upload, Folder upload, then Doc, Sheet, Slide (links to workspace editors), Request files (later).
- Drag files over window: full main-area dashed 2px accent outline, tint `#E8E9FB`, caption `Drop to upload to Contracts`.
- Upload tray bottom-right 360px: header `Uploading 3 items` + collapse; rows 36px (name, progress 3px accent bar, status, cancel); done = check; `Show in folder`. Failed rows red text + retry. Large-file resumable.

## 9. Activity and admin

- Activity page: filter bar (Date from/to, Member, Content, Activity chips, `Add activity +`) and table Date | Member | Activity | Content | Sharing (Dropbox admin ref `dropbox_admin-console_activity-table.webp`: 5 columns, 36px rows, `Create report` link). Later; but per-file activity is must-have.
- Trash: 30-day retention banner, `Restore`/`Delete forever`, `Empty trash`.

## 10. Empty, loading, error states

| Surface | Empty | Loading | Error |
|---|---|---|---|
| Folder | Centered 24px folder glyph, `This folder is empty`, `Drop files here or use New`, buttons `Upload` `New folder` | 8 skeleton rows 40px / 10 tiles | Banner `Couldn't load Contracts. Retry` |
| Search | `No results for "x"` + `Clear filters` + tips | Result skeletons | Banner |
| Shared with me | `Nothing shared with you yet` | skeleton | banner |
| Starred / Recent | tailored copy + hint | skeleton | banner |
| Trash | `Trash is empty` | skeleton | banner |
| Preview | spinner-free: filename + skeleton page | skeleton page | `Can't preview this file` + Download |
Quota full: nav meter turns danger colour, banner `Storage is full. Uploads are paused` with Manage/Upgrade link.

## 11. Mail and Calendar integration

- Mail composer `Attach from Files` (picker modal 720x480, same list view, multi-select, `Insert as link` default for >10MB).
- Received attachments: `Save to Files` action chooses folder; Files auto-collects `Mail attachments` smart folder.
- Calendar event attachments reference Files; contact record `Files` tab lists shared items.
- Drive ref: Drive attach to email (`google-drive_*` images 01-02 in harvest, not saved).

## 12. Keyboard

`/` search, `G then H/R/S/T` go to Home/Recent/Starred/Trash, arrows move selection, `Space` preview, `Enter` open, `F2` rename, `S` share, `M` move, `Del` trash, `Cmd+A` select all, `Cmd+Z` undo move/delete (toast 6s), `I` details, `V` toggle view.

## 13. Must-have vs later

Must-have: list + grid, breadcrumbs, sort/filter chips, search with type/people/modified chips, upload with progress/resume, drag-move, new folder, rename, move/copy, trash with restore, preview (PDF, image, text, video), details panel with activity, sharing dialog (people + roles + link access + expiry), Shared with me, Recent, Starred, storage meter, versions, mail attach integration, context menu, bulk actions, empty/loading/error states, keyboard.
Later: shared drives/teams, comments/annotations, photo gallery mode, request files, link passwords, retention/legal hold (Box knowledge), admin activity reports (Dropbox ref), desktop sync, offline, AI summaries/search answers (Drive `Get answers from Drive`), e-signature approvals (ref `google-drive_approvals_esign-requests.webp`).

## 14. Top 5 patterns

1. Left nav with prominent `New` + storage meter at bottom (Drive, OneDrive).
2. List with Name / Owner / Modified / Size / Sharing columns at 40px rows, hover quick-actions, folders first (Drive, Dropbox).
3. Breadcrumb header with back/forward, drop-target segments, list/grid toggle, details toggle (Drive, OneDrive).
4. Share dialog: people chips + inline role select, expiry, notify checkbox, general-access row, Copy link + primary footer (Drive, Dropbox).
5. Search with type/people/modified/location filter chips and recent-file suggestions (Drive).
