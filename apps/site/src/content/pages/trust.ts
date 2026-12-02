import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/security/trust",
  crumb: { group: "Security", label: "Trust and privacy" },
  meta: {
    title: "Trust and privacy · {{brand}}",
    description: "What {{brand}} does with your data and what it never does: no selling, no ads, no training on mail, no analytics. Cookies, subprocessors and what we don’t claim.",
  },
  hero: {
    eyebrow: "Trust and privacy",
    title: "What we do with your data. And don’t.",
    lede: "A workspace holds a company’s most complete record of how it works. Here is exactly what we do with it, in plain words, with links to the documents that bind us.",
    cta: [{ label: "Privacy Policy", href: "/legal/privacy" }, { label: "Security", href: "/security" }],
  },
  facts: [
    { value: "0", label: "Analytics, advertising or third-party cookies" },
    { value: "2", label: "Kinds of storage: necessary, and optional preferences" },
    { value: "Yours", label: "Customer Data belongs to the customer, under the Terms" },
    { value: "0", label: "Certifications claimed that we don’t hold" },
  ],
  sections: [
    {
      id: "what-we-do",
      eyebrow: "What we do",
      title: "We process your data to run the service. Nothing else.",
      body: [
        "We host, transmit, process and back up workspace content only to provide, secure and support the service, and as the law requires. For mail, calendars, contacts and files, your company decides how they are used and we act on its behalf as a processor.",
        "For account, security and website data, we decide and we say why: to sign you in, keep the service secure, prove a domain is yours, and reach the workspace owner about the account.",
      ],
      bullets: [
        "Deliver and store mail, sync calendars, run the admin console",
        "Protect sign-in, apply lockouts, keep audit logs, prevent abuse",
        "Answer support requests you send us",
      ],
    },
    {
      id: "what-we-dont",
      eyebrow: "What we don’t do",
      title: "No selling. No ads. No training on your mail.",
      body: [
        "We don’t sell personal data or Customer Data, show ads, build advertising profiles, or use the content of your mail to train models. We don’t read mail content except where you ask us to for support, or where the law requires it.",
        "Staff access is limited to what is needed to operate, secure or support the service. When staff act on a workspace, the action is written to that workspace’s own audit log, where its admins can see it.",
      ],
      visual: { shot: "admin-audit", alt: "The workspace audit log, where actions by staff appear next to admin actions." },
      flip: true,
    },
    {
      id: "cookies",
      eyebrow: "Cookies",
      title: "The cookies that keep you signed in. That’s it.",
      body: [
        "Strictly necessary items are always on: the session cookie, a short-lived cookie during single sign-on, and a few first-party storage items for signup and your cookie choice. Preferences such as theme and calendar view are optional; turn them off and everything still works.",
        "There are no analytics, advertising, social media or third-party cookies, pixels or trackers. If that ever changes, the [Cookie Policy](/legal/cookies) changes first and you’ll be asked.",
      ],
    },
    {
      id: "subprocessors",
      eyebrow: "Subprocessors",
      title: "Who else touches the data.",
      body: [
        "{{brand}} runs its own mail, calendar and files engine and its own gateway. It doesn’t send your data to analytics, advertising or AI providers. The only third parties that will process Customer Data are the infrastructure providers chosen for production.",
        "That list is on the [Subprocessors](/legal/subprocessors) page and is being completed before launch. Providers you choose yourself, such as your identity provider, your DNS host or Cloudflare for one-click setup, are yours, not ours.",
      ],
    },
    {
      id: "dont-claim",
      eyebrow: "What we don’t claim",
      title: "The whole picture, including the gaps.",
      body: [
        "Security pages tend to list only strengths. These are the things {{brand}} does not have or does not do today.",
      ],
      bullets: [
        "No third-party certifications such as ISO 27001 or SOC 2",
        "No end-to-end encryption of message content; mail is encrypted in transit",
        "No passkeys or hardware security keys yet; authenticator apps and recovery codes today",
        "No SAML; single sign-on uses OpenID Connect",
        "No published subprocessor list yet; it is completed before launch",
        "No compliance claims for any specific law or sector",
      ],
      dark: true,
    },
  ],
  grid: {
    eyebrow: "Commitments",
    title: "In writing, in the drafts that bind us.",
    items: [
      { icon: "file", title: "Customer Data is yours", text: "We get only the rights needed to provide, secure and support the service." },
      { icon: "eyeOff", title: "No advertising", text: "No ads, no advertising profiles, no selling of data." },
      { icon: "mail", title: "No training on mail", text: "The content of your mail is not used to train models." },
      { icon: "shield", title: "Tracking images blocked", text: "Remote images in mail you receive stay off by default." },
      { icon: "bell", title: "Incident notice", text: "Affected owners are told without undue delay if an incident affects their data." },
      { icon: "history", title: "Staff actions logged", text: "Actions on your workspace appear in its audit log." },
      { icon: "download", title: "Export any time", text: "With standard protocols and the export tools in the product." },
      { icon: "list", title: "Versioned policies", text: "Each policy is dated and numbered; the version accepted at signup is recorded." },
    ],
  },
  faq: [
    { q: "Are these policies final?", a: "They are drafts. Some details, such as retention periods and the company’s legal details, are still being completed and are marked as such in the documents." },
    { q: "Do you use AI on our mail?", a: "No. We don’t use the content of your mail to train models, and the product doesn’t send your data to AI providers." },
    { q: "Can we choose where our data is hosted?", a: "{{brand}} is one global service. The infrastructure providers will be listed on the [Subprocessors](/legal/subprocessors) page." },
    { q: "How do we make a privacy request?", a: "For workspace content, start with your workspace admin, who controls it. For anything else, write to us; the [Privacy Policy](/legal/privacy) has the address." },
  ],
  related: [
    { label: "Security", href: "/security", text: "Every measure that is built and running today." },
    { label: "Data ownership", href: "/security/data-ownership", text: "How you get everything out." },
    { label: "Privacy-sensitive work", href: "/solutions/privacy", text: "For firms that hold other people’s secrets." },
  ],
  close: {
    title: "Questions a policy doesn’t answer?",
    text: "Ask us directly. We’d rather explain than have you guess.",
    cta: { label: "Talk to us", href: "/contact" },
  },
}

export default page
