import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/switch/microsoft-365",
  crumb: { group: "Switch", label: "From Microsoft 365" },
  meta: {
    title: "Switch from Microsoft 365 · {{brand}}",
    description: "An honest guide to moving from Microsoft 365: what comes across, the cut-over plan, keeping Entra ID sign-in, and why work accounts need a planned move.",
  },
  hero: {
    eyebrow: "Switch from Microsoft 365",
    title: "Leave the suite. Keep your address.",
    lede: "Your domain is yours, so your email can move. Here is how a move from Microsoft 365 works, what comes across, and why work accounts need a move we plan with you.",
    visual: { diagram: "migration" },
    cta: [{ label: "Plan the move with us", href: "/contact" }, { label: "How switching works", href: "/switch" }],
  },
  facts: [
    { value: "Mail, .vcf, .ics", label: "Mail over IMAP, contacts and calendars from files" },
    { value: "MX last", label: "Your old provider delivers until you switch" },
    { value: "Entra ID", label: "Kept as your sign-in, with single sign-on" },
    { value: "Read-only", label: "Import never writes to your Microsoft account" },
  ],
  sections: [
    {
      id: "constraint",
      eyebrow: "Read this first",
      title: "Work accounts don’t accept a password over IMAP.",
      body: [
        "{{brand}} imports mail over IMAP with a password or an app password. Microsoft says: “Basic authentication is now disabled in all tenants.” ([Microsoft Learn](https://learn.microsoft.com/en-us/exchange/clients-and-mobile-in-exchange-online/deprecation-of-basic-authentication-exchange-online))",
        "So import by password doesn’t work for Microsoft 365 work and school accounts today. Write to us before you start and we plan the move with you. Personal Outlook.com accounts usually work with an app password.",
      ],
      dark: true,
    },
    {
      id: "comes-across",
      eyebrow: "What comes across",
      title: "Mail, contacts and calendars, on standard formats.",
      body: [
        "Where import works, folders map to mailboxes, read and flagged state come with them, and original dates are kept. Each folder resumes where it stopped.",
        "Contacts come across as a vCard (`.vcf`) or CSV export from Outlook; the Contacts app accepts both. Calendars come across as `.ics` files; events already there are skipped and nobody is sent an invitation.",
      ],
      visual: { shot: "admin-import", alt: "The import page in the admin console, with mail, contacts and calendar import." },
    },
    {
      id: "cutover",
      eyebrow: "The cut-over",
      title: "Microsoft keeps delivering until you say so.",
      body: [
        "Connect the domain without touching MX. If your SPF record includes Microsoft, keep that entry until you switch; {{brand}} shows one merged value, never a second record. When the records are ready, add your people, copy the mail, then switch MX and remove Microsoft’s entry.",
        "Run “Sync again” a few hours later to pick up the last messages, and keep the Microsoft accounts until everyone has checked their mail. Rolling back means putting Microsoft’s MX value back; nothing in {{brand}} is deleted.",
      ],
      visual: { diagram: "dns-flow" },
      flip: true,
    },
    {
      id: "sign-in",
      eyebrow: "Keep Entra ID",
      title: "Leave the suite, keep the directory.",
      body: [
        "Your Entra tenant can stay your source of truth. Single sign-on with Microsoft accepts only the tenant you pin and refuses personal Microsoft accounts. SCIM provisioning from Entra creates mailboxes, follows name changes and suspends people you deactivate.",
        "Outlook can keep working as an IMAP account with an app password.",
      ],
      visual: { shot: "admin-sso", alt: "Single sign-on settings with the Microsoft switch and tenant ID." },
    },
    {
      id: "leave-behind",
      eyebrow: "What you leave behind",
      title: "{{brand}} is the communication core, not a suite.",
      body: [
        "{{brand}} doesn’t offer video meetings, document editing or team chat. Keep the meeting tool you use and paste its link into an event. Files previews Word, Excel and PDF but doesn’t edit them, and sharing files with colleagues is coming.",
        "Microsoft has announced its own price changes: “Global list prices for core commercial, government, and nonprofit Microsoft 365 suites increase by 5% to 43% starting July 1, 2026.” ([Microsoft Licensing](https://www.microsoft.com/en-us/licensing/news/2026-m365-packaging-pricing-updates))",
      ],
      flip: true,
    },
  ],
  steps: {
    eyebrow: "The plan",
    title: "Six steps, no gap in your mail.",
    items: [
      { title: "Talk to us", text: "Tell us how many people and when. Work accounts need a planned mail copy; we work it out with you." },
      { title: "Connect the domain", text: "Add every record except MX, with SPF merged. Microsoft keeps delivering." },
      { title: "Add your people", text: "Invite them, add up to 100 from a list, or provision them from Entra with SCIM." },
      { title: "Bring contacts and calendars", text: "Export `.vcf` or `.csv` and `.ics` files from Outlook and import them." },
      { title: "Switch the MX", text: "Point MX at {{brand}} and remove Microsoft’s. You get an email when the first message lands." },
      { title: "Sync again, then tidy up", text: "Pick up the last messages, set up mail apps with app passwords, and retire the Microsoft licences when everyone is ready." },
    ],
  },
  grid: {
    eyebrow: "On the other side",
    title: "What you have after the move.",
    items: [
      { icon: "key", title: "Sign in with Entra ID", text: "Tenant pinned, PKCE, nonce and signature checks." },
      { icon: "users", title: "SCIM from Entra", text: "Entra’s provisioning quirks handled." },
      { icon: "inbox", title: "Split inbox", text: "Team, newsletters, notifications and invitations in their own tabs." },
      { icon: "filter", title: "Rules on the server", text: "Standard Sieve, applied whichever app you use." },
      { icon: "calendar", title: "Calendar invitations", text: "Standard invitations that Outlook users answer where they are." },
      { icon: "history", title: "Append-only audit", text: "Every admin action recorded, CSV export." },
    ],
  },
  faq: [
    { q: "Will import work for our Microsoft 365 accounts?", a: "Not by password: Microsoft has disabled basic authentication in all tenants. [Talk to us](/contact) and we plan the move with you." },
    { q: "What about Outlook.com or Hotmail?", a: "Usually yes. Turn on two-step verification on the Microsoft account and use an app password." },
    { q: "Can we keep Outlook?", a: "Yes, as an IMAP and SMTP account with an app password. Calendars and contacts stay in the {{brand}} web app." },
    { q: "Can we keep Entra ID?", a: "Yes. Single sign-on with Microsoft and SCIM provisioning both work with Entra ID." },
    { q: "Do Teams and SharePoint come across?", a: "No. {{brand}} doesn’t offer chat, meetings or document editing." },
  ],
  related: [
    { label: "Switch", href: "/switch", text: "The general guide and the honest table of what {{brand}} does today." },
    { label: "From Google Workspace", href: "/switch/google-workspace", text: "The same guide for Google Workspace." },
    { label: "Enterprise", href: "/enterprise", text: "SSO, SCIM and audit for larger organisations." },
  ],
  close: {
    title: "Moving from Microsoft 365? Plan it with us.",
    text: "Tell us how many people and when you’d like to move. We’ll reply with a plan and an invitation code.",
    cta: { label: "Plan the move with us", href: "/contact" },
  },
}

export default page
