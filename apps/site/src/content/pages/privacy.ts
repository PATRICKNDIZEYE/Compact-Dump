import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/solutions/privacy",
  crumb: { group: "Solutions", label: "Privacy-sensitive work" },
  meta: {
    title: "Email for privacy-sensitive work · {{brand}}",
    description: "For firms that hold other people’s secrets: no ads, no trackers, no analytics, tracking images blocked, no training on mail, sealed secrets and an audit log.",
  },
  hero: {
    eyebrow: "Privacy-sensitive organisations",
    title: "For people who hold other people’s secrets.",
    lede: "Law firms, clinics, NGOs and finance teams write things that must not leak, be profiled or be fed to a model. {{brand}} is built so the default is the careful choice.",
    visual: { shot: "mail", alt: "{{brand}} Mail with a conversation open." },
    cta: [{ label: "Get early access", href: "/contact" }, { label: "Trust and privacy", href: "/security/trust" }],
  },
  facts: [
    { value: "0", label: "Analytics, advertising or third-party trackers in the product" },
    { value: "Blocked", label: "Remote images in mail you receive, by default" },
    { value: "ChaCha20-Poly1305", label: "Sealing for two-step secrets and stored connection secrets" },
    { value: "Append-only", label: "Audit log of admin and security actions" },
  ],
  sections: [
    {
      id: "no-business-model",
      eyebrow: "What we don’t do",
      title: "Your mail isn’t the product.",
      body: [
        "We don’t sell data, show ads, build advertising profiles or use the content of your mail to train models. We process it to deliver, store, secure and back it up, and we don’t read it except where you ask us to for support or the law requires it.",
        "The product has no analytics, advertising or third-party tracking. The only cookies are the ones that keep you signed in, plus optional preferences you can turn off.",
      ],
      visual: { diagram: "platform" },
    },
    {
      id: "tracking",
      eyebrow: "Mail that can’t report back",
      title: "Senders don’t learn when you opened their message.",
      body: [
        "Remote images in mail you receive are blocked by default, so tracking pixels can’t tell a sender when or where you read something. HTML mail renders in a sandboxed frame, separate from the app and your session.",
        "Attachments preview inside {{brand}}, so a PDF or a spreadsheet doesn’t need to leave for a third-party viewer.",
      ],
      visual: { shot: "mail-attachments", alt: "An attachment previewed inside Mail." },
      flip: true,
    },
    {
      id: "access",
      eyebrow: "Who gets in",
      title: "A stolen password alone isn’t enough.",
      body: [
        "Passwords never sit in the browser: signing in creates a server-side session and the browser keeps only a random identifier in an HttpOnly cookie. Require two-step sign-in for everyone, and give each mail app its own revocable app password.",
        "Two-step secrets are sealed with ChaCha20-Poly1305 under a server key kept out of the codebase; recovery codes are stored only as hashes.",
      ],
      visual: { shot: "settings", alt: "Settings with two-step sign-in and app passwords.", crop: [0, 0, 20, 0] },
    },
    {
      id: "accountability",
      eyebrow: "Accountability",
      title: "A record of who touched what.",
      body: [
        "Every admin and security action is recorded with who, what, when and from where, in a log the database refuses to edit or delete. If {{brand}} staff ever act on your workspace, those actions appear in the same log.",
        "Sign-in history shows each person’s web sign-ins, including failed and refused attempts.",
      ],
      visual: { shot: "admin-audit", alt: "The audit log table in the admin console." },
      flip: true,
    },
    {
      id: "portability",
      eyebrow: "Your records stay yours",
      title: "Retention policies need an exit.",
      body: [
        "Customer Data belongs to you under our Terms. Mail is reachable over IMAP from any client, contacts export as vCard or CSV, and files download as they were uploaded. Nothing is held in a format only {{brand}} can read.",
      ],
      visual: { diagram: "export" },
    },
  ],
  grid: {
    eyebrow: "Defaults",
    title: "Careful by default.",
    items: [
      { icon: "eyeOff", title: "No trackers", text: "No analytics, advertising or third-party tracking in the product." },
      { icon: "mail", title: "Tracking images blocked", text: "Remote images stay off until you choose to load them." },
      { icon: "lock", title: "Server-side sessions", text: "The browser never holds your password. 8 hours idle, 7 days at most." },
      { icon: "shield", title: "Two-step sign-in", text: "Required for admins or everyone, with single-use recovery codes." },
      { icon: "key", title: "Sealed secrets", text: "Two-step and connection secrets encrypted at rest; tokens stored as hashes." },
      { icon: "history", title: "Append-only audit", text: "Admin and security actions, never editable." },
      { icon: "send", title: "Signed mail", text: "DKIM on outgoing mail, with SPF, DMARC and MTA-STS for your domain." },
      { icon: "download", title: "Standard exits", text: "IMAP for mail, vCard and CSV for contacts." },
    ],
  },
  faq: [
    { q: "Are you HIPAA or GDPR compliant?", a: "We don’t make compliance claims or hold certifications today. We describe what is built, on the [Security page](/security), so you and your advisers can judge it against your own obligations." },
    { q: "Is there a Data Processing Addendum?", a: "Yes, as a draft at [/legal/dpa](/legal/dpa). Write to us for the version to sign." },
    { q: "Is mail end-to-end encrypted?", a: "No. Mail is encrypted in transit, and we don’t describe it as end-to-end." },
    { q: "Where is our data stored?", a: "{{brand}} is one global service. The infrastructure providers that process customer data will be listed on the [Subprocessors](/legal/subprocessors) page, which is being completed before launch." },
    { q: "Can your staff read our mail?", a: "Staff access only what is needed to operate, secure or support the service, and actions they take on your workspace appear in its audit log. We don’t read mail content except where you ask us to for support or the law requires it." },
  ],
  related: [
    { label: "Trust and privacy", href: "/security/trust", text: "What we do and don’t do with data, cookies and subprocessors." },
    { label: "Data ownership", href: "/security/data-ownership", text: "How you get everything out." },
    { label: "Security", href: "/security", text: "Every measure that is built and running today." },
  ],
  close: {
    title: "Confidential work deserves a careful default.",
    text: "Tell us about your organisation and what you need to protect. We’ll answer with specifics.",
    cta: { label: "Talk to us", href: "/contact" },
  },
}

export default page
