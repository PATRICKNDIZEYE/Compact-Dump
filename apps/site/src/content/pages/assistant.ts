import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/product/assistant",
  crumb: { group: "Product", label: "Assistant" },
  meta: {
    title: "Assistant (coming): help with sources · {{brand}}",
    description: "Coming to {{brand}}: “Need a hand?”, an assistant inside the product that answers how-to questions from our help articles, cites its sources and never reads your mail.",
  },
  hero: {
    eyebrow: "Assistant",
    coming: true,
    title: "Help that cites its sources, and never reads your mail.",
    lede: "“Need a hand?” is an assistant inside {{brand}} that answers questions about using your workspace from our own help articles, shows where each answer came from, and hands you to a person when it should. It is in development and not available in workspaces yet.",
    cta: [{ label: "Get early access", href: "/contact" }, { label: "Read the help center", href: "/help" }],
  },
  sections: [
    {
      id: "what",
      eyebrow: "What it will do",
      title: "Answers about the product, grounded in the docs.",
      body: [
        "Ask how to add a domain, why a record is missing or how to set up Outlook, and the assistant answers from the [help center](/help), with links to the articles it used. Where it can look something up safely, such as which of your domain’s DNS records are published, it says so and shows what it found.",
      ],
      bullets: ["Sources under every answer", "“Did this solve it?” on every answer, so we fix the gaps", "Labelled as AI, always"],
      coming: true,
    },
    {
      id: "boundaries",
      eyebrow: "What it won’t do",
      title: "Your mail stays out of it.",
      body: [
        "The assistant doesn’t read your mail, your calendar, your contacts or your files. It isn’t trained on them either: we don’t use the content of your mail to train models, and that applies here too. How it handles the questions you ask is set out in the [assistant privacy note](/help/assistant-privacy).",
      ],
      dark: true,
      coming: true,
    },
    {
      id: "people",
      eyebrow: "A person, when it matters",
      title: "Talk to a person is always one click.",
      body: [
        "When the answer isn’t in the docs, or you’d simply rather ask a person, the conversation goes to our team with its context, and the reply comes back in the same panel and by email.",
      ],
      coming: true,
    },
  ],
  faq: [
    { q: "When will the assistant be available?", a: "We don’t promise dates. It moves to Available now on the home page when it ships." },
    { q: "Can admins turn it off?", a: "We’ll describe the controls here before it ships." },
    { q: "Does it use my mail to answer?", a: "No. It answers from our help articles and, where it says so, from checks like your domain’s public DNS records." },
  ],
  related: [
    { label: "Help center", href: "/help", text: "The articles it will answer from, available today." },
    { label: "Trust and privacy", href: "/security/trust", text: "What we never do with your data." },
    { label: "Available now and Coming", href: "/#roadmap", text: "The line, drawn plainly." },
  ],
}
export default page
