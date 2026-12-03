// What's new. Static, newest first, and only things that exist today.
export interface ChangelogEntry { date: string; title: string; items: string[] }

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: "2026-11-30",
    title: "Write better, read anything",
    items: [
      "Rich-text compose for new mail, replies and forwards: bold, italic, underline, lists, quotes and links. Messages go out as HTML with a plain-text version.",
      "Paste or drop an image into a message to place it inline.",
      "A signature for each sending address. Edit it from the ⋯ menu in any message.",
      "Templates: type ; at the start of a line, or use the template button. Variables fill from the recipient and from you.",
      "Preview attachments without leaving Compact: images, PDF, Word, Excel and CSV, text and Markdown. Save any attachment to Files.",
      "Notification centre in the top bar for mail from people, invitations, meetings about to start and snoozed mail coming back.",
      "Help: every keyboard shortcut and a getting-started checklist.",
    ],
  },
  {
    date: "2026-11-30",
    title: "Mail, redesigned",
    items: [
      "Split inbox with Important, Calendar, Team, Newsletters and Notifications tabs.",
      "Snooze (H), send later, scheduled mail and Remind me if no reply.",
      "Details panel (I) with who you are talking to, notes and VIPs.",
      "Search across mail, people and files from one field, with operators like from: and has:attachment.",
      "Undo send for ten seconds, and Z to undo the last action.",
    ],
  },
  {
    date: "2026-11-29",
    title: "A workspace, not just an inbox",
    items: [
      "Home, Mail, Calendar, Contacts and Files in one app rail, with an admin console for workspace owners.",
      "Files: upload, organise and download, backed by your mailbox storage.",
      "Contacts and a company directory that feed address suggestions.",
      "Light and dark themes.",
    ],
  },
  {
    date: "2026-11-28",
    title: "The foundation",
    items: [
      "Sign in, read, reply, forward with attachments and search.",
      "Live updates and desktop notifications when new mail arrives.",
      "Install Compact as an app on desktop or phone.",
    ],
  },
]
