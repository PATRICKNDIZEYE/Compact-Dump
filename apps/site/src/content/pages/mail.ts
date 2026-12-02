import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/product/mail",
  crumb: { group: "Product", label: "Mail" },
  meta: {
    title: "Mail: split inbox, server-side rules · {{brand}}",
    description: "Email on your own domain with a split inbox, snooze and reminders that run on the server, Sieve rules, shared inboxes, templates, undo send and a command menu.",
    og: "home",
  },
  hero: {
    eyebrow: "Mail",
    title: "Email that runs on the server, not on your laptop.",
    lede: "Snoozed mail comes back, reminders fire and rules file your mail while every device is closed. The inbox sorts itself into lanes, and every action is one key away.",
    visual: { shot: "mail", alt: "{{brand}} Mail: labels and saved views on the left, the inbox in the middle, a conversation about the Q1 budget on the right." },
  },
  facts: [
    { value: "6", label: "Inbox lanes: Important, Calendar, Team, Newsletters, Notifications, Other" },
    { value: "30 s", label: "How often the server wakes snoozed mail and reminders" },
    { value: "10 s", label: "To undo a send" },
    { value: "1 key", label: "Archive, reply, snooze, label, move: every action has one" },
  ],
  sections: [
    {
      id: "split",
      eyebrow: "Split inbox",
      title: "Lanes, not a pile.",
      body: [
        "The inbox splits into **Important** (starred conversations and people you marked as VIP), **Calendar** (invitations and replies), **Team** (colleagues on your domain), **Newsletters** (anything with a List-Id or unsubscribe header), **Notifications** (noreply@ and friends) and **Other**.",
        "Each lane is a tab. Turn lanes off or keep one inbox: what goes where is written out in Settings, not hidden in a model.",
      ],
      visual: { shot: "mail-label", alt: "Labelling a conversation from the toolbar: Board, Clients, Finance, Hiring, Legal, Product and Travel." },
    },
    {
      id: "snooze",
      eyebrow: "Snooze and reminders",
      title: "Out of sight until the moment it matters.",
      body: [
        "Press `H` to snooze a conversation to later today, tomorrow, next week or any time you pick. The server keeps the time and brings the conversation back to the top of your inbox, unread, even if nobody has the app open.",
        "Tick **Remind me if no reply** when you send. If nobody else writes in the thread by the time you chose (three days unless you change it), your own message comes back to the inbox so the follow-up can't slip.",
      ],
      bullets: ["Works in shared inboxes too", "Labels are kept when mail wakes up", "Reminders cancel themselves the moment someone replies"],
      visual: { shot: "mail-snooze", alt: "The snooze menu: later today, tomorrow, next week, or a date and time." },
      flip: true,
    },
    {
      id: "rules",
      eyebrow: "Rules",
      title: "Rules that work in every mail app.",
      body: [
        "Rules are compiled to Sieve, the standard filtering language, and run on the server as mail arrives. So a rule you make in the web app also applies to mail read in Apple Mail, Outlook or on a phone.",
        "Move, label, mark read, forward or file into a folder. **Mute** a conversation and later replies skip the inbox; **Block** a sender and their mail goes straight to spam. Out-of-office keeps working alongside your rules.",
      ],
      visual: { shot: "mail-rules", alt: "The Mail rules dialog with Rules, Muted and Blocked tabs." },
    },
    {
      id: "shared",
      eyebrow: "Shared inboxes",
      title: "sales@ and support@, answered as a team.",
      body: [
        "A shared inbox has its own address and appears for every member next to their own mail. Assign a conversation to a colleague, leave internal notes nobody outside sees, and mark it done. A new message from the customer reopens it automatically.",
        "Members reply from the shared address. Removing someone takes the inbox away from them at once; their access isn't a forwarded copy that lingers.",
      ],
      bullets: ["Assignment and notes are stored on the server, not in a browser", "Snooze works per shared conversation", "Admins create and staff inboxes in the console"],
      dark: true,
    },
    {
      id: "compose",
      eyebrow: "Compose",
      title: "Writing that keeps up with you.",
      body: [
        "Rich text with headings, lists, quotes, links and inline images. Templates for the replies you write every week. **Send later** with the server holding the message, and a ten-second **undo** for the ones you shouldn't have sent.",
        "Signatures, auto-reply and forwarding live in your settings; replies quote properly and keep the conversation together.",
      ],
      visual: { shot: "mail-reply", alt: "Replying inline to a conversation, with the formatting toolbar and the Send button." },
      flip: true,
    },
    {
      id: "keyboard",
      eyebrow: "Keyboard-first",
      title: "Every action is one key, or ⌘K away.",
      body: [
        "`J` and `K` move through the list, `E` archives, `R` replies, `A` replies to all, `F` forwards, `H` snoozes, `L` labels, `V` moves, `Z` undoes. The command menu (`⌘K`) reaches everything else, from jumping to Sent to starting a new event.",
      ],
      visual: { shot: "mail-commands", alt: "The command menu over the inbox: compose, go to inbox, snoozed, sent and drafts, open calendar, contacts and files." },
    },
  ],
  steps: {
    eyebrow: "Privacy by default",
    title: "What happens to a message before you read it.",
    items: [
      { title: "Checked on arrival", text: "Spam filtering runs on the server; SPF, DKIM and DMARC are checked for the sender." },
      { title: "Your rules run", text: "Your Sieve rules file, label, forward, mute or block, on the server." },
      { title: "Rendered in a sandbox", text: "HTML mail is shown in a sandboxed frame, separate from the app and your session." },
      { title: "Tracking blocked", text: "Remote images that report when you open a message are blocked until you choose otherwise." },
    ],
  },
  grid: {
    eyebrow: "And the rest",
    title: "The details people notice in week two.",
    items: [
      { icon: "tag", title: "Labels and views", text: "Colour labels, saved views like Needs reply and From VIPs, and search with operators: `from:`, `to:`, `subject:`, `has:`, `before:`, `after:`." },
      { icon: "file", title: "Attachments in place", text: "Preview PDFs, Word documents and spreadsheets without downloading them; save any attachment to Files." },
      { icon: "users", title: "Aliases and groups", text: "Several addresses per person, and group addresses that deliver to everyone on the list." },
      { icon: "send", title: "Scheduled", text: "A Scheduled folder for everything set to send later, so nothing is forgotten in a queue." },
      { icon: "phone", title: "Phone layouts", text: "A real phone layout in the browser: lists, threads and compose built for one hand." },
      { icon: "mail", title: "Any mail app", text: "IMAP and SMTP with app passwords for Apple Mail, Outlook, Thunderbird and phone apps." },
      { icon: "bell", title: "Notifications", text: "A notification centre for mail, reminders and workspace events, with per-kind settings." },
      { icon: "eyeOff", title: "Nothing watching", text: "No ads, no trackers in the product, and the content of your mail never trains a model." },
    ],
  },
  faq: [
    { q: "Do rules and snooze work if I use Outlook or Apple Mail?", a: "Yes. Rules run on the server as mail arrives, and snoozed mail and reminders are woken by the server, so every app sees the result." },
    { q: "Can we turn the split inbox off?", a: "Yes. Each person chooses their lanes, or none, in Settings › Mail." },
    { q: "Can a shared inbox reply from its own address?", a: "Yes. Members send from the shared address, and the reply appears in the shared conversation for everyone." },
    { q: "How long is undo send?", a: "Ten seconds after you press Send." },
    { q: "Is there a desktop or phone app?", a: "The web app has full phone layouts and works in any modern browser. For native apps, use any IMAP mail app with an app password." },
  ],
  related: [
    { label: "Calendar", href: "/product/calendar", text: "Invitations that every calendar accepts." },
    { label: "Shared work", href: "/solutions/growing-teams", text: "Groups, shared inboxes and roles for growing teams." },
    { label: "Keyboard shortcuts", href: "/help/keyboard-shortcuts", text: "Every key, in one list." },
  ],
  close: { title: "Mail that runs while you don’t.", text: "Tell us about your domain and your team, and we’ll set you up.", cta: { label: "Get early access", href: "/contact" } },
}
export default page
