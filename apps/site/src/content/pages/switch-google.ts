import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/switch/google-workspace",
  crumb: { group: "Switch", label: "From Google Workspace" },
  meta: {
    title: "Switch from Google Workspace · {{brand}}",
    description: "An honest guide to moving from Google Workspace: what comes across, the cut-over plan, keeping Google sign-in, and why Workspace accounts need a planned move.",
  },
  hero: {
    eyebrow: "Switch from Google Workspace",
    title: "Leave Google’s suite. Keep your address.",
    lede: "Your domain is yours, so your email can move. Here is how a move from Google Workspace works, what comes across, and the one constraint Google adds that you should know before you start.",
    visual: { diagram: "migration" },
    cta: [{ label: "Plan the move with us", href: "/contact" }, { label: "How switching works", href: "/switch" }],
  },
  facts: [
    { value: "Mail, .vcf, .ics", label: "Mail over IMAP, contacts and calendars from files" },
    { value: "MX last", label: "Your old provider delivers until you switch" },
    { value: "Read-only", label: "Import never writes to your Google account" },
    { value: "14 Mar 2025", label: "Since then, Google Workspace requires OAuth for IMAP" },
  ],
  sections: [
    {
      id: "constraint",
      eyebrow: "Read this first",
      title: "Google Workspace accounts need a planned move.",
      body: [
        "{{brand}} imports mail over IMAP with a password or an app password. Google says: “Starting March 14, 2025, you and your users must use OAuth with third-party apps to access Gmail, Google Calendar, and Google Contacts.” ([Google Workspace Admin Help](https://support.google.com/a/answer/14114704))",
        "App passwords are the remaining route, and Google notes they “can only be used with accounts that have 2-Step Verification turned on” ([Google Account Help](https://support.google.com/accounts/answer/185833)); they may be unavailable for work accounts. {{brand}}’s import doesn’t sign in with OAuth, so for Workspace accounts, we plan the move with you.",
      ],
      dark: true,
    },
    {
      id: "comes-across",
      eyebrow: "What comes across",
      title: "Mail, contacts and calendars, on standard formats.",
      body: [
        "Where an app password works, admins import every mailbox from Admin › Import, or people import their own. Gmail labels become folders; a message with two labels is copied once and shows in both. Read and starred state and original dates come with it.",
        "Contacts come across as a vCard (`.vcf`) export from Google Contacts. Calendars come across as `.ics` files from Google Calendar’s settings; events already there are skipped and nobody is sent an invitation.",
      ],
      visual: { shot: "admin-import", alt: "The import page in the admin console, with mail, contacts and calendar import." },
    },
    {
      id: "cutover",
      eyebrow: "The cut-over",
      title: "Google keeps delivering until you say so.",
      body: [
        "Connect the domain without touching MX: add the ownership, SPF, DKIM and DMARC records and wait for “records ready”. Google’s records stay in place. Add your people, copy the mail, then switch the MX record and remove Google’s.",
        "Other servers cache the old MX for a few hours, so run “Sync again” on each import afterwards to pick up the last messages that reached Google. Keep the Google accounts until everyone has checked their mail. Rolling back means putting Google’s MX values back; nothing in {{brand}} is deleted.",
      ],
      visual: { diagram: "dns-flow" },
      flip: true,
    },
    {
      id: "sign-in",
      eyebrow: "Keep Google sign-in",
      title: "Leave the suite, keep the identity.",
      body: [
        "If your company signs in with Google, it can keep doing so. Turn on single sign-on with Google and people sign in to {{brand}} with their Workspace account; only verified addresses on your Workspace domain are accepted, and consumer Gmail never signs in.",
        "Mail apps on phones and laptops use app passwords from {{brand}}.",
      ],
      visual: { shot: "admin-sso", alt: "Single sign-on settings with the Google switch." },
    },
    {
      id: "leave-behind",
      eyebrow: "What you leave behind",
      title: "{{brand}} is the communication core, not a suite.",
      body: [
        "{{brand}} doesn’t offer video meetings, document editing or team chat. Keep the meeting tool you use and paste its link into an event. Files previews Word, Excel and PDF but doesn’t edit them, and sharing files with colleagues is coming.",
        "Google changed its bill on its own schedule: “Now, that same customer will pay just $14 per user, per month — only $2 more than they were paying for Workspace without Gemini.” ([Google Workspace blog, 16 Jan 2025](https://workspace.google.com/blog/product-announcements/empowering-businesses-with-AI))",
      ],
      flip: true,
    },
  ],
  steps: {
    eyebrow: "The plan",
    title: "Six steps, no gap in your mail.",
    items: [
      { title: "Talk to us", text: "Tell us how many people and whether your accounts have app passwords. We plan the mail copy with you." },
      { title: "Connect the domain", text: "Add every record except MX. Google keeps delivering." },
      { title: "Add your people", text: "Invite them, add up to 100 from a list, or provision them with SCIM." },
      { title: "Bring contacts and calendars", text: "Export `.vcf` and `.ics` files from Google and import them." },
      { title: "Switch the MX", text: "Point MX at {{brand}} and remove Google’s. You get an email when the first message lands." },
      { title: "Sync again, then tidy up", text: "Pick up the last messages, set up mail apps with app passwords, and close the Google accounts when everyone is ready." },
    ],
  },
  grid: {
    eyebrow: "On the other side",
    title: "What you have after the move.",
    items: [
      { icon: "inbox", title: "Split inbox", text: "Team, newsletters, notifications and invitations in their own tabs." },
      { icon: "filter", title: "Rules on the server", text: "Standard Sieve, applied whichever app you use." },
      { icon: "users", title: "Shared inboxes", text: "Assign, notes, done and reopen." },
      { icon: "calendar", title: "Calendar invitations", text: "Standard invitations that Gmail users answer where they are." },
      { icon: "key", title: "Sign in with Google", text: "Single sign-on for your Workspace domain." },
      { icon: "history", title: "Append-only audit", text: "Every admin action recorded." },
    ],
  },
  faq: [
    { q: "Will import work for our Google Workspace accounts?", a: "Often not with a password: Google requires OAuth for IMAP since March 14, 2025, and app passwords need 2-Step Verification and may be unavailable for work accounts. [Talk to us](/contact) and we plan the move with you." },
    { q: "What about personal Gmail accounts?", a: "Usually yes, with an app password. App passwords need 2-Step Verification on the Google account." },
    { q: "Can we keep signing in with Google?", a: "Yes. Single sign-on with Google accepts verified accounts on your Workspace domain." },
    { q: "Do Google Docs and Drive come across?", a: "No. {{brand}} doesn’t edit documents. Files you download from Drive can be stored and previewed in Files." },
    { q: "Will our calendars sync to Google Calendar afterwards?", a: "Not over CalDAV today. Invitations you send are standard, so guests on Google Calendar answer them where they are." },
  ],
  related: [
    { label: "Switch", href: "/switch", text: "The general guide and the honest table of what {{brand}} does today." },
    { label: "From Microsoft 365", href: "/switch/microsoft-365", text: "The same guide for Microsoft 365." },
    { label: "Identity and SSO", href: "/security/identity", text: "How single sign-on with Google works." },
  ],
  close: {
    title: "Moving from Google Workspace? Plan it with us.",
    text: "Tell us how many people and when you’d like to move. We’ll reply with a plan and an invitation code.",
    cta: { label: "Plan the move with us", href: "/contact" },
  },
}

export default page
