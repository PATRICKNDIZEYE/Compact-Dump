import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/product/calendar",
  crumb: { group: "Product", label: "Calendar" },
  meta: {
    title: "Calendar: invitations everyone can accept · {{brand}}",
    description: "A calendar on your own domain: standard iCalendar invitations that Gmail, Outlook and Apple Calendar accept, Quick meeting, five views and keyboard control.",
  },
  hero: {
    eyebrow: "Calendar",
    title: "Invitations that work with everyone.",
    lede: "Invitations leave as standard calendar email, so guests on Gmail, Outlook or Apple Calendar accept them where they already are, and their answers update your event.",
    visual: { shot: "calendar-month", alt: "{{brand}} Calendar in month view, busy with meetings, with Up next, Quick meeting and shortcuts on the right." },
  },
  facts: [
    { value: "5", label: "Views: day, 3 days, week, month and agenda" },
    { value: "iCalendar", label: "The standard every calendar speaks, used for every invitation" },
    { value: "30 min", label: "What Quick meeting looks for: the next free half hour with a colleague" },
    { value: ".ics", label: "Import old calendars without re-inviting anyone" },
  ],
  sections: [
    {
      id: "invitations",
      eyebrow: "Invitations",
      title: "One invitation format, understood everywhere.",
      body: [
        "When you invite someone, {{brand}} sends a standard iCalendar invitation by email (iTIP over iMIP, RFC 6047). Their calendar shows Accept, Maybe and Decline, and their reply comes back and updates who's coming on your event.",
        "Invitations you receive appear in the Calendar lane of your inbox with the same buttons. Answer from the message; the event lands in your calendar.",
      ],
      bullets: ["Guests on any provider, no account needed", "Replies update attendance on your event", "Video call links, locations, reminders and descriptions travel with the invitation"],
      visual: { shot: "calendar-new", alt: "The New event dialog: title, date and time, repeat, guests, video call link, location, calendar, busy status, reminder and description." },
    },
    {
      id: "quick",
      eyebrow: "Quick meeting",
      title: "Pick a colleague. Get the next free half hour.",
      body: [
        "Press `F`, choose someone on your team, and {{brand}} finds the next half hour you're both free, using the busy times in your workspace, and you send the invitation from there.",
      ],
      visual: { shot: "calendar", alt: "Week view with Up next and the Quick meeting box in the right panel." },
      flip: true,
    },
    {
      id: "event",
      eyebrow: "Events",
      title: "Everything about a meeting, one click away.",
      body: [
        "Click an event for its time, place, calendar and guests; edit or delete it with `E` or Delete. Repeating events, all-day events, busy or free, reminders before the start: the details you need, without a settings maze.",
      ],
      visual: { shot: "calendar-event", alt: "An event opened from the week grid: Board prep, Monday 10:00 to 11:30, Room 1." },
    },
    {
      id: "keyboard",
      eyebrow: "Keyboard",
      title: "A calendar you can drive.",
      body: [
        "`C` creates, `T` jumps to today, `J` and `K` move, `D` `3` `W` `M` `A` switch views, `F` opens Quick meeting, `[` hides the sidebar and `⌘K` opens the command menu. The shortcuts sit in the side panel until you know them.",
      ],
      dark: true,
    },
  ],
  steps: {
    eyebrow: "Moving your calendar",
    title: "Bring your calendar without bothering anyone.",
    items: [
      { title: "Export", text: "Download your calendar as an .ics file from your old provider." },
      { title: "Import", text: "Choose the file under Import, in your settings or in the admin console. Events land in your calendar." },
      { title: "Nobody is re-invited", text: "Imported events are added quietly; no invitation goes out to guests." },
    ],
  },
  grid: {
    eyebrow: "Details",
    title: "Small things, done properly.",
    items: [
      { icon: "clock", title: "Time zones", text: "Times follow the device; a second zone can be shown in the calendar’s view options." },
      { icon: "calendar", title: "Five views", text: "Day, 3 days, week, month and agenda, with a mini month for jumping." },
      { icon: "bell", title: "Reminders", text: "A reminder before each event, chosen per event." },
      { icon: "inbox", title: "Invitations in Mail", text: "Invitations and replies get their own lane in the split inbox." },
      { icon: "list", title: "Up next", text: "The next meetings with a countdown, always in the side panel." },
      { icon: "phone", title: "Phone layout", text: "Agenda and day views built for the phone in the browser." },
      { icon: "share", title: "Sync to other apps", text: "CalDAV sync to other calendar apps isn’t available today." },
      { icon: "users", title: "Busy times", text: "Quick meeting uses your colleagues’ busy times, never the details of their events." },
    ],
  },
  faq: [
    { q: "Can people outside our company accept invitations?", a: "Yes. Invitations are standard iCalendar email, which Gmail, Outlook, Apple Calendar and most calendar apps understand." },
    { q: "Can I see my calendar in Apple Calendar or Outlook?", a: "Not today. CalDAV sync isn’t available yet; the calendar lives in the web app, which also has a phone layout." },
    { q: "Do imported events send invitations?", a: "No. Importing an .ics file adds the events quietly." },
    { q: "Does Quick meeting show my colleagues’ event titles?", a: "No. It looks only for times when you are both free." },
  ],
  related: [
    { label: "Mail", href: "/product/mail", text: "Invitations get their own lane." },
    { label: "Contacts", href: "/product/contacts", text: "Upcoming meetings on every contact." },
    { label: "Calendar invitations, explained", href: "/help/calendar-invites", text: "How replies and updates travel." },
  ],
  close: { title: "Meetings, without the friction.", text: "Tell us about your team, and we’ll set you up.", cta: { label: "Get early access", href: "/contact" } },
}
export default page
