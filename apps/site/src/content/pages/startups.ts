import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/solutions/startups",
  crumb: { group: "Solutions", label: "Startups" },
  meta: {
    title: "Company email for startups · {{brand}}",
    description: "Company email on your own domain from day one: DNS checked at your nameservers, two-step sign-in from the start, a shared hello@, and no lock-in later.",
  },
  hero: {
    eyebrow: "For founders",
    title: "Your company’s address, set up properly.",
    lede: "Day one is when habits form. Put your company’s email on your own domain, on open standards, with the security a bigger company would expect, before there are fifty people to migrate.",
    visual: { shot: "admin-overview", alt: "The admin overview with the “Set up your workspace” checklist: domain, import and team.", crop: [0, 0, 35, 0] },
    cta: [{ label: "Get early access", href: "/contact" }, { label: "How the domain works", href: "/product/domains" }],
  },
  facts: [
    { value: "5 steps", label: "From signup to a workspace you can sign in to" },
    { value: "1 click", label: "DNS records written for you on Cloudflare" },
    { value: "15 GB", label: "Default storage per person, which admins can change" },
    { value: "10", label: "Single-use recovery codes with two-step sign-in" },
  ],
  sections: [
    {
      id: "domain",
      eyebrow: "Your domain",
      title: "Connect the domain in the time it takes to make coffee.",
      body: [
        "Already have email on the domain? Signup proves it with a code sent to that address. A domain with no email yet is proven with one DNS record. Either way, your current mail keeps flowing until you switch the MX record yourself.",
        "{{brand}} reads the records from your domain’s own nameservers, not a cached resolver, and tells you which ones are missing. If your DNS is on Cloudflare, paste a token and the records are written for you; the token is used once and never stored.",
      ],
      bullets: [
        "Registrar recognised from your nameservers, with steps for that provider",
        "Your existing SPF record merged, never duplicated",
        "DKIM, DMARC, MTA-STS and TLS reporting set up with the domain",
      ],
      visual: { diagram: "dns-flow" },
    },
    {
      id: "people",
      eyebrow: "The first people",
      title: "Invite your co-founders. They choose their own passwords.",
      body: [
        "Send an invitation to the address each person reads today. They get a link, valid for 7 days, and pick their own password. Or create a mailbox and hand over a temporary password, shown once.",
        "Roles are simple: one owner, admins who run the workspace, and members who use it. You can promote someone the day they start managing IT.",
      ],
      visual: { shot: "admin-people", alt: "The People table: each person’s role, status, two-step sign-in and storage use." },
      flip: true,
    },
    {
      id: "two-step",
      eyebrow: "Security from the start",
      title: "Two-step sign-in before you have anything to lose.",
      body: [
        "Turn on two-step sign-in for yourself during signup, then require it for admins or for everyone. People without it are walked through setup at their next sign-in, with an authenticator app and 10 single-use recovery codes.",
        "Mail apps get their own app passwords, so your main password never sits in a phone or a laptop’s mail client. Revoke one when a device goes missing; the others keep working.",
      ],
      visual: { shot: "settings", alt: "Personal settings with sections for two-step sign-in, app passwords, signatures, auto-reply and forwarding.", crop: [0, 0, 20, 0] },
    },
    {
      id: "shared-inbox",
      eyebrow: "hello@ and support@",
      title: "One address for customers, the whole team behind it.",
      body: [
        "A shared inbox gives `hello@` or `support@` its own mailbox. Members see it next to their own, reply as the shared address, assign a conversation, leave internal notes and mark it done. When the customer writes again, it reopens.",
        "For announcements that everyone should get in their own inbox, use a group such as `team@` instead.",
      ],
      visual: { shot: "mail-reply", alt: "Replying to a conversation in Mail." },
      flip: true,
    },
    {
      id: "no-lock-in",
      eyebrow: "As you grow",
      title: "Built so you never have to migrate again.",
      body: [
        "Mail is reachable over IMAP and SMTP from any mail app, invitations are standard calendar email, and contacts export to vCard or CSV. Nothing you put in {{brand}} needs {{brand}} to read it back out.",
        "When the company adopts an identity provider, connect it: Microsoft Entra ID, Google, or any OpenID Connect provider for sign-in, and SCIM 2.0 to create and suspend people from your directory.",
      ],
      visual: { diagram: "export" },
    },
  ],
  steps: {
    eyebrow: "Day one",
    title: "From no email to a working company address.",
    items: [
      { title: "Create the workspace", text: "With an invitation code, sign up with any address you read today, then tell us about the company and the domain." },
      { title: "Prove the domain", text: "By a code sent to an address on it, or by one DNS record if it has no email yet." },
      { title: "Add the records", text: "Follow the steps for your registrar, or let {{brand}} write them on Cloudflare. You get an email when they are ready." },
      { title: "Invite the team", text: "Send invitations, set up `hello@` as a shared inbox, and require two-step sign-in." },
      { title: "Switch the MX", text: "When you are ready, point the MX record at {{brand}}. You get an email when the first message lands." },
    ],
  },
  grid: {
    eyebrow: "What a small team gets",
    title: "The parts that matter on day one.",
    items: [
      { icon: "globe", title: "Your own domain", text: "Addresses on the company’s domain from the first message, with DKIM, SPF and DMARC in place." },
      { icon: "shield", title: "Two-step sign-in", text: "Authenticator apps and recovery codes, required for admins or everyone." },
      { icon: "inbox", title: "Split inbox", text: "Team, newsletters, notifications and calendar mail in their own tabs." },
      { icon: "users", title: "Shared inboxes", text: "Assign, add notes, mark done. New replies reopen the conversation." },
      { icon: "calendar", title: "Calendar invitations", text: "Standard invitations that guests on Gmail, Outlook and Apple Calendar answer where they are." },
      { icon: "folder", title: "Files", text: "Personal file storage with previews, and attachments saved in one click." },
      { icon: "key", title: "App passwords", text: "One per device, revocable on their own." },
      { icon: "history", title: "Audit log", text: "Every admin action recorded from the first day, and never editable." },
    ],
  },
  faq: [
    { q: "Can we sign up today?", a: "We’re opening by invitation. [Tell us about your company](/contact) and we’ll send an invitation code; with it, you create the workspace yourself." },
    { q: "We have a domain but no email on it yet. Is that a problem?", a: "No. Signup proves the domain with a DNS record instead of a code. Until the record is found, the workspace works inside, but inviting people and sending outside the company stay locked, and the claim lapses after 14 days." },
    { q: "Do I need a business address to sign up?", a: "No. Sign up with any address you read, including Gmail or Outlook. It stays your recovery address; your company mailbox is created on your domain." },
    { q: "What does it cost?", a: "Pricing isn’t set yet. It will be published on this site before anyone is asked to pay." },
    { q: "Can we use Apple Mail or Outlook?", a: "Yes, over IMAP and SMTP with an app password. Calendars and contacts live in the web app, which has phone layouts." },
    { q: "What if we outgrow {{brand}}?", a: "Then you leave with everything. Mail is reachable over IMAP and contacts export as vCard or CSV. See [Data ownership](/security/data-ownership)." },
  ],
  related: [
    { label: "Your domain", href: "/product/domains", text: "How DNS checks, registrar steps and Cloudflare one-click work." },
    { label: "Growing teams", href: "/solutions/growing-teams", text: "Groups, roles, bulk add and reports for 20 to 300 people." },
    { label: "Identity and SSO", href: "/security/identity", text: "Sessions, two-step sign-in and single sign-on in detail." },
  ],
  close: {
    title: "Start the company on its own address.",
    text: "Tell us about the company and the domain. We’ll reply with an invitation code.",
    cta: { label: "Get early access", href: "/contact" },
  },
}

export default page
