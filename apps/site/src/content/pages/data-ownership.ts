import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/security/data-ownership",
  crumb: { group: "Security", label: "Data ownership" },
  meta: {
    title: "Data ownership and export · {{brand}}",
    description: "Your data belongs to you, in writing. Mail over IMAP, contacts as vCard or CSV, imports that never write to the source. Leaving {{brand}} is designed in.",
  },
  hero: {
    eyebrow: "Data ownership",
    title: "Leaving is designed in.",
    lede: "A provider you can’t leave isn’t a provider, it’s a landlord. {{brand}} keeps your data on standard protocols and formats, so the way out is as clear as the way in.",
    visual: { diagram: "export" },
    cta: [{ label: "Read the Terms", href: "/legal/terms#customer-data" }, { label: "Switch to {{brand}}", href: "/switch" }],
  },
  facts: [
    { value: "IMAP", label: "Every mailbox, reachable from any mail client" },
    { value: ".vcf / .csv", label: "Contacts export from the Contacts app" },
    { value: "Read-only", label: "Imports never write to your old provider" },
    { value: "Pinned", label: "Mail engine version, gated by contract tests" },
  ],
  sections: [
    {
      id: "yours",
      eyebrow: "In writing",
      title: "Customer Data belongs to the customer.",
      body: [
        "Our Terms say it plainly: the mail, files, calendars and contacts your company stores belong to your company. We get only the rights we need to host, transmit, process and back them up to provide, secure and support the service.",
        "We don’t sell it, use it for advertising, or use the content of your mail to train models.",
      ],
    },
    {
      id: "out",
      eyebrow: "Getting it out",
      title: "Standard protocols, standard files.",
      body: [
        "Mail is reachable over IMAP and SMTP with an app password, so any client or any other provider’s import tool can copy every folder. Contacts export from the Contacts app as vCard (`.vcf`) or CSV. Files download one by one exactly as they were stored.",
        "Calendar invitations are standard iCalendar email, so the meetings you send already sit in your guests’ calendars, wherever those are.",
      ],
      visual: { shot: "contacts", alt: "The Contacts app, grouped by company." },
      flip: true,
    },
    {
      id: "in",
      eyebrow: "Getting it in",
      title: "Imports that read and never write.",
      body: [
        "Mail import connects to your old provider over IMAP and only reads. Folders map to mailboxes, flags to keywords, and original dates are kept. Each folder resumes where it stopped, and “Sync again” picks up what arrived during the switch.",
        "The source password is sealed while the job exists and deleted with it, or after 30 idle days. Contacts come in from `.vcf` and `.csv` files, calendars from `.ics` files, and nobody is sent an invitation.",
      ],
      visual: { diagram: "import" },
    },
    {
      id: "engine",
      eyebrow: "No hidden dependency",
      title: "An engine you could replace.",
      body: [
        "The mail engine is pinned to an exact image digest, upgraded only after a contract test suite passes, and spoken to only over standard protocols. Nothing in your data depends on a format only {{brand}} can read.",
        "Next, an adapter that makes the engine itself replaceable.",
      ],
      visual: { diagram: "platform" },
      flip: true,
    },
    {
      id: "closing",
      eyebrow: "Closing a workspace",
      title: "You can leave at any time.",
      body: [
        "Export what you need first, then close the workspace. How long data is kept after closure, so a mistake can be undone, and when it is deleted from live systems are set out in the [Terms](/legal/terms#term-and-ending). Copies in backups are overwritten as backups rotate.",
      ],
    },
  ],
  steps: {
    eyebrow: "Leaving",
    title: "How to take everything with you.",
    items: [
      { title: "Copy the mail", text: "Point your next provider’s IMAP import, or any mail client, at each mailbox with an app password." },
      { title: "Export contacts", text: "In Contacts, choose Export contacts, then vCard or CSV." },
      { title: "Download files", text: "Download what you keep in Files." },
      { title: "Move the MX", text: "Point your domain’s MX at the new provider. The domain was always yours." },
    ],
  },
  grid: {
    eyebrow: "Ownership in practice",
    title: "What keeps you free to go.",
    items: [
      { icon: "globe", title: "Your domain", text: "Your address lives on a domain you control, not ours." },
      { icon: "mail", title: "IMAP and SMTP", text: "Every mailbox, from any client." },
      { icon: "users", title: "Contacts export", text: "vCard or CSV from the Contacts app." },
      { icon: "calendar", title: "Standard invitations", text: "iCalendar email that every calendar understands." },
      { icon: "download", title: "Read-only import", text: "Your old provider is never written to." },
      { icon: "server", title: "Pinned engine", text: "Exact version, contract-tested before every upgrade." },
      { icon: "lock", title: "Borrowed secrets, returned", text: "Import passwords deleted with the job; Cloudflare tokens never stored." },
      { icon: "copy", title: "A swappable engine", text: "An adapter that makes the mail engine replaceable.", coming: true },
    ],
  },
  faq: [
    { q: "Can we sync calendars and contacts to other apps?", a: "Not over CalDAV or CardDAV today. Calendars and contacts are in the web app, contacts export as vCard or CSV, and calendars come in from `.ics` files." },
    { q: "Do we need {{brand}}’s help to leave?", a: "No. Mail is reachable over IMAP and contacts export from the app. We’re happy to help if you ask." },
    { q: "What happens to our data after we close the workspace?", a: "It is kept for the period set out in the [Terms](/legal/terms#term-and-ending) so a mistaken closure can be undone, then deleted from live systems. Backup copies are overwritten as backups rotate." },
    { q: "Does import change anything in our old account?", a: "No. Import only reads from the source." },
  ],
  related: [
    { label: "Trust and privacy", href: "/security/trust", text: "What we do and don’t do with your data." },
    { label: "Switch", href: "/switch", text: "How a move to {{brand}} works." },
    { label: "Manifesto", href: "/manifesto", text: "Why the workspace should belong to the company that uses it." },
  ],
  close: {
    title: "Stay because you want to.",
    text: "Tell us about your company. We’ll reply with an invitation code.",
    cta: { label: "Get early access", href: "/contact" },
  },
}

export default page
