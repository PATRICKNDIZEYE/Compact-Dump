import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/security/disclosure",
  crumb: { group: "Security", label: "Responsible disclosure" },
  meta: {
    title: "Responsible disclosure · {{brand}}",
    description: "Found a vulnerability in {{brand}}? How to report it, what to include, what is in scope, the rules for testing, and what we commit to once you have written to us.",
  },
  hero: {
    eyebrow: "Responsible disclosure",
    title: "Found something? Tell us first.",
    lede: "If you find a security issue in {{brand}}, write to {{securityEmail}}. We read every report, and we would rather hear about a problem from you than from anyone else.",
    cta: [{ label: "Write to {{securityEmail}}", href: "mailto:{{securityEmail}}?subject=Security%20report" }, { label: "Security", href: "/security" }],
  },
  facts: [
    { value: "1 address", label: "{{securityEmail}}, for every security report" },
    { value: "3 areas", label: "Web app, gateway API and mail protocols in scope" },
    { value: "0", label: "Paid bug bounty programmes, today" },
  ],
  sections: [
    {
      id: "report",
      eyebrow: "How to report",
      title: "Send the details. We’ll take it from there.",
      body: [
        "Write to {{securityEmail}} with what you found, where, and the steps to reproduce it. Plain text is fine; a short proof of concept helps more than a long write-up.",
      ],
      bullets: [
        "The affected URL, endpoint or protocol",
        "Steps to reproduce, with the requests and responses that show the issue",
        "What an attacker could do with it, as you understand it",
        "Whether any data other than your own was exposed to you",
        "How to reach you, and whether you’d like to be credited",
      ],
    },
    {
      id: "scope",
      eyebrow: "Scope",
      title: "What to look at.",
      body: [
        "The {{brand}} web app, the gateway’s public API (sign-in, sessions, admin, single sign-on and SCIM endpoints), and the mail protocols we expose: IMAP and SMTP submission.",
        "Out of scope: denial of service and load testing, social engineering of our staff or customers, physical attacks, and issues in third-party services such as your identity provider or DNS host.",
      ],
    },
    {
      id: "rules",
      eyebrow: "Rules",
      title: "Test without hurting anyone.",
      body: [
        "Use only accounts and workspaces you own. Don’t access, change or keep other people’s data; if you reach some by accident, stop, and tell us what you saw. Don’t degrade the service for others. Give us reasonable time to fix the issue before you disclose it.",
        "Our [Acceptable Use Policy](/legal/acceptable-use) asks for written permission before active security testing. Our formal disclosure policy and safe harbour terms are being finalised; until they are published, write to us before you start testing and we’ll agree the scope with you in writing.",
      ],
      dark: true,
    },
    {
      id: "commit",
      eyebrow: "What we commit to",
      title: "An answer, and updates until it’s fixed.",
      body: [
        "We acknowledge your report, keep you updated as we investigate and fix it, and tell you when it is resolved. If an incident affects customer data, we tell the affected workspace owners without undue delay.",
        "We don’t run a paid bug bounty programme today. If that changes, it will be announced on this page.",
      ],
    },
  ],
  steps: {
    eyebrow: "After you write",
    title: "What happens next.",
    items: [
      { title: "We acknowledge", text: "You hear back from a person that the report arrived." },
      { title: "We investigate", text: "We reproduce the issue and judge its impact, and may ask you questions." },
      { title: "We fix and update you", text: "You hear from us as the fix progresses." },
      { title: "We agree on disclosure", text: "Once it’s fixed, we agree with you when and how it is made public." },
    ],
  },
  grid: {
    eyebrow: "Context for researchers",
    title: "What is already in place.",
    items: [
      { icon: "lock", title: "Server-side sessions", text: "HttpOnly, SameSite=Strict cookies; no password in the browser." },
      { icon: "shield", title: "CSRF header", text: "Every state-changing request needs a header a cross-site form can’t send." },
      { icon: "file", title: "Strict headers", text: "A strict CSP, X-Frame-Options, nosniff, no-referrer and a Permissions-Policy." },
      { icon: "clock", title: "Rate limits", text: "Lockout on repeated failed sign-ins, and limits on signup codes and other sensitive actions." },
      { icon: "building", title: "Workspace isolation", text: "Enforced in the gateway and tested on every admin endpoint." },
      { icon: "history", title: "Append-only audit", text: "Admin and security actions recorded in a log the database refuses to edit." },
    ],
  },
  faq: [
    { q: "Do you pay bounties?", a: "No, not today. If that changes, it will be on this page." },
    { q: "Is there a safe harbour?", a: "Our safe harbour terms are being finalised. Until they are published, write to us before testing and we’ll agree the scope in writing." },
    { q: "Can I publish my findings?", a: "Yes, once the issue is fixed and we’ve agreed the timing with you." },
    { q: "Where do I report spam or abuse from a {{brand}} address?", a: "That’s not a security vulnerability. See the [Acceptable Use Policy](/legal/acceptable-use) for how to report abuse." },
  ],
  related: [
    { label: "Security", href: "/security", text: "Every measure that is built and running today." },
    { label: "Identity and SSO", href: "/security/identity", text: "How sign-in works, layer by layer." },
    { label: "Trust and privacy", href: "/security/trust", text: "What we do and don’t do with data." },
  ],
  close: {
    title: "Thank you for looking.",
    text: "Every report makes {{brand}} safer for the companies that rely on it.",
    cta: { label: "Write to {{securityEmail}}", href: "mailto:{{securityEmail}}?subject=Security%20report" },
  },
}

export default page
