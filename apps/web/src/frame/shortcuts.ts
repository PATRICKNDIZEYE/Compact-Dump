// Every keyboard shortcut in one place, grouped for the help sheet and the shortcuts dialog.
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
const M = isMac ? "⌘" : "Ctrl"

export const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  { group: "Navigate", items: [["J", "Next conversation"], ["K", "Previous conversation"], ["↵", "Open conversation"], ["Esc", "Back or close"], ["G I", "Go to Inbox"], ["G S", "Go to Sent"], ["G D", "Go to Drafts"], ["G A", "Go to Archive"], ["[", "Show or hide the mail nav"], ["I", "Show or hide the details panel"]] },
  { group: "Act on mail", items: [["E", "Archive"], ["#", "Delete"], ["H", "Snooze"], ["S", "Star"], ["L", "Label"], ["V", "Move to"], ["X", "Select"], ["U", "Mark unread"], ["⇧ I", "Mark read"], ["Z", "Undo"]] },
  { group: "Write", items: [["C", "Compose"], ["⇧ C", "Compose in a window"], ["R", "Reply"], ["A", "Reply all"], ["F", "Forward"], [`${M} ↵`, "Send"], ["Esc", "Close the message"]] },
  { group: "Formatting", items: [[`${M} B`, "Bold"], [`${M} I`, "Italic"], [`${M} U`, "Underline"], [`${M} K`, "Add or edit a link"], [";", "Insert a template (at the start of a line)"]] },
  { group: "Attachment viewer", items: [["← →", "Previous or next PDF page"], ["+ -", "Zoom"], ["⇧ ← →", "Previous or next file"], ["Esc", "Close"]] },
  { group: "Calendar", items: [["D", "Day"], ["3", "3 days"], ["W", "Week"], ["M", "Month"], ["A", "Agenda"], ["T", "Today"], ["J", "Next period"], ["K", "Previous period"], ["C", "New event"], ["E", "Edit event"], ["⌫", "Delete event"], ["[", "Show or hide the calendar list"], ["Z", "Undo"]] },
  { group: "Contacts", items: [["J", "Next contact"], ["K", "Previous contact"], ["↵", "Open contact"], ["Space", "Quick look"], ["X", "Select"], ["C", "New contact"], ["Esc", "Close or clear selection"]] },
  { group: "Files", items: [["↑ ↓ ← →", "Move between files"], ["↵", "Open"], ["Space", "Preview"], ["F2", "Rename"], ["⌫", "Delete"], ["M", "Move to"], ["I", "Show or hide details"], ["V", "Switch list and grid"], [`${M} A`, "Select all"]] },
  { group: "Find and go", items: [["/", "Search"], [`${M} K`, "Commands"], ["?", "Help and shortcuts"], ["Tab", "First Tab on any screen: Skip to content"]] },
  { group: "On a phone", items: [["←", "Swipe a message left: archive"], ["→", "Swipe a message right: snooze"], ["Tap", "Tap an avatar to select"], ["Back", "The Back gesture closes an open thread"]] },
]
