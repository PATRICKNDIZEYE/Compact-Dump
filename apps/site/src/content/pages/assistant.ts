import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/product/assistant",
  crumb: { group: "Product", label: "Assistant" },
  meta: {
    title: "Assistant: help with sources · {{brand}}",
    description: "“Need a hand?” is the support assistant inside {{brand}}: answers grounded in our help articles, live DNS checks, one-click handoff to a person, and zero access to your mail.",
  },
  hero: {
    eyebrow: "Assistant",
    title: "Help that cites its sources, and never reads your mail.",
    lede: "“Need a hand?” sits inside {{brand}} to answer setup and workspace questions from our own help articles, check your domain’s live DNS records on request, show every source it used, and hand you to a person in one click.",
    cta: [{ label: "Get early access", href: "/contact" }, { label: "Read the help center", href: "/help" }],
    visual: {
      shot: "assistant",
      alt: "{{brand}} Mail with the Need a hand? assistant panel open on the right, checking meridian.example DNS records and citing two help articles.",
      caption: "The “Need a hand?” panel inside {{brand}}: labelled as AI, citing the exact help articles used, with live DNS inspection.",
    },
  },
  facts: [
    { value: "0", label: "Messages, events, contacts or files the assistant can read" },
    { value: "72", label: "Help articles indexed and cited inline under answers" },
    { value: "1 click", label: "To stop AI and hand the thread to a person" },
    { value: "Confirm", label: "Every account action waits for your button press" },
  ],
  sections: [
    {
      id: "what",
      eyebrow: "Grounded answers",
      title: "Answers about the product, backed by the docs.",
      body: [
        "Ask how to add a domain, why DMARC is still pending or how to set up Outlook, and the assistant answers from the [help center](/help), linking the exact articles it drew from so you can read them in place.",
        "Where it can inspect public state safely—such as querying your domain’s authoritative nameservers for MX, SPF, DKIM and DMARC—it runs the check live and reports what is verified and what is missing.",
      ],
      bullets: [
        "Clickable help-article sources under every answer",
        "“Did this solve it?” feedback on every reply so gaps get fixed",
        "Always explicitly badged as AI",
      ],
      visual: {
        shot: "assistant",
        crop: [0, 0, 12, 52],
        alt: "Close-up of the {{brand}} assistant answering a DMARC question with cited sources and an Open Domains button.",
      },
    },
    {
      id: "boundaries",
      eyebrow: "Hard boundaries",
      title: "Your mail stays out of it.",
      body: [
        "The assistant has no tool, permission or route to read your mail, your calendar, your contacts or your files. Nor is your workspace content ever used to train models.",
        "If you want our support team to inspect header metadata on one specific message, **Share with support** shows you the exact subject and first line before anything is sent. Full details live in the [assistant privacy note](/help/assistant-privacy).",
      ],
      bullets: [
        "Zero access to mailbox bodies, attachments, events or contacts",
        "Strict link allowlist: untrusted URLs can never be rendered",
        "Actions propose a confirmation card and never fire unprompted",
      ],
      dark: true,
    },
    {
      id: "people",
      eyebrow: "Human support",
      title: "Talk to a person is always in reach.",
      body: [
        "When you want a human—for a multi-mailbox Microsoft 365 cutover or an edge case—click **Talk to a person**. The AI stops for that conversation, our team receives the thread context, and replies arrive both inside the panel and by email.",
      ],
      visual: {
        shot: "assistant-handoff",
        crop: [0, 0, 10, 52],
        alt: "The Need a hand? panel handed over to {{brand}} support, with a human reply in the same thread.",
      },
      flip: true,
    },
  ],
  faq: [
    { q: "Does the assistant read my emails, calendar or files?", a: "No. It has no access to mailbox content, calendars, contacts or files, and we never train models on customer data. It sees only what you type to it, the screen you are on, and workspace setup/DNS state." },
    { q: "Who processes assistant answers?", a: "Answers are generated using Anthropic’s Claude models under our subprocessor agreement (listed on [/legal/subprocessors](/legal/subprocessors)), with zero training on conversation inputs." },
    { q: "How do I reach a person right away?", a: "Press “Talk to a person” at the foot of the panel at any point, or email support directly. Once handed over, AI stops replying in that thread." },
  ],
  related: [
    { label: "What the assistant can see", href: "/help/assistant-privacy", text: "Exact data boundaries, tools and subprocessor details." },
    { label: "Trust and privacy", href: "/security/trust", text: "What we never do with your workspace data." },
    { label: "Help center", href: "/help", text: "All 72 articles the assistant cites." },
  ],
}
export default page
