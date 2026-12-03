import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/solutions/multi-domain",
  crumb: { group: "Solutions", label: "Multiple domains" },
  meta: {
    title: "Several domains, one workspace · {{brand}}",
    description: "Add and verify more domains in one workspace: DNS checked per domain, steps emailed to whoever runs DNS, Cloudflare one-click, people on any verified domain.",
  },
  hero: {
    eyebrow: "Multiple domains",
    title: "Several brands, one workspace.",
    lede: "Holding companies, agencies, firms with a second brand: put every domain in one workspace, checked one by one, with people on whichever address they write from.",
    visual: { diagram: "domain" },
    cta: [{ label: "Get early access", href: "/contact" }, { label: "How domains work", href: "/product/domains" }],
  },
  facts: [
    { value: "Per domain", label: "Ownership, records, checks and status" },
    { value: "2 keys", label: "Ed25519 and RSA DKIM keys for each domain" },
    { value: "≤ 3", label: "People emailed the setup steps for a domain at once" },
    { value: "Every 5 min", label: "Re-checks of a domain that isn’t ready, in its first day" },
  ],
  sections: [
    {
      id: "add",
      eyebrow: "Adding a domain",
      title: "Each domain gets its own proof, keys and checks.",
      body: [
        "Add a domain in Admin › Domains and {{brand}} creates its DKIM keys, a `dmarc@` mailbox for its reports and an ownership token. Publish the `_fllare-verify` TXT record and the domain is verified.",
        "Records are read from that domain’s own nameservers and every domain moves through its own statuses: pending, verified, records ready, live. You get an email when the records are ready and another when the first message arrives.",
      ],
      visual: { diagram: "dns-flow" },
    },
    {
      id: "dns-owner",
      eyebrow: "Someone else runs the DNS",
      title: "Send the steps to whoever holds the keys.",
      body: [
        "When a domain’s DNS sits with a client’s IT team or an outside agency, send its setup steps by email to up to three people, with a note, straight from your own address. They see the exact records for that domain and nothing else of your workspace.",
        "{{brand}} recognises the DNS host from the nameservers, including Cloudflare, GoDaddy, Namecheap, Squarespace, IONOS, Route 53, OVH and Hostinger, and shows short steps for that provider.",
      ],
      visual: { shot: "admin-overview", alt: "The admin overview with the domain setup checklist.", crop: [0, 0, 40, 0] },
      flip: true,
    },
    {
      id: "cloudflare",
      eyebrow: "Cloudflare one-click",
      title: "One token, one domain, records written.",
      body: [
        "For each domain on Cloudflare, paste an API token scoped to that zone. {{brand}} shows what it will write, merges SPF in place, keeps an existing DMARC policy, writes mail records as DNS only, and touches MX only when you tick the cut-over.",
        "The token is used for that request only: not stored, not logged, not in the audit trail.",
      ],
      visual: { diagram: "domain" },
    },
    {
      id: "scope",
      eyebrow: "What is per domain",
      title: "Where each domain stands on its own, and where it doesn’t.",
      body: [
        "Per domain: ownership, DNS records, checks and status, DKIM keys, the DMARC report mailbox, deliverability checks, Cloudflare one-click and the steps you email. People can be created on any verified domain, and single sign-on and SCIM cover every verified domain.",
        "On the primary domain only, today: groups, aliases, shared inboxes and the colleague directory. A `support@` for a second brand is not available yet; plan team addresses on the primary domain.",
      ],
      bullets: [
        "A domain belongs to one workspace",
        "A domain with people on it can’t be removed",
        "Removing a domain needs its name typed to confirm",
      ],
    },
  ],
  steps: {
    eyebrow: "Adding a second domain",
    title: "Four steps, one domain at a time.",
    items: [
      { title: "Add it", text: "Type the domain in Admin › Domains. Keys, report mailbox and ownership token are created." },
      { title: "Prove it", text: "Publish the `_fllare-verify` TXT record, or email the steps to whoever runs its DNS." },
      { title: "Add the records", text: "By hand with registrar-specific steps, or with Cloudflare one-click." },
      { title: "Add people on it", text: "Once verified, create mailboxes on the new domain next to the primary one." },
    ],
  },
  grid: {
    eyebrow: "Per domain",
    title: "What each domain gets.",
    items: [
      { icon: "check", title: "Ownership proof", text: "Its own TXT token, checked at its nameservers." },
      { icon: "key", title: "DKIM keys", text: "Ed25519 and RSA, created with the domain." },
      { icon: "shield", title: "SPF and DMARC", text: "SPF merged into the record you have; DMARC starting at `p=none`." },
      { icon: "mail", title: "DMARC mailbox", text: "A `dmarc@` mailbox for the domain’s aggregate reports." },
      { icon: "send", title: "Emailed steps", text: "The exact records, sent to up to three people with a note." },
      { icon: "cloud", title: "Cloudflare one-click", text: "A token per zone, used once." },
      { icon: "alert", title: "Warnings", text: "Existing MX, duplicate SPF, SPF over 10 lookups, proxied mail hostnames." },
      { icon: "users", title: "People", text: "Mailboxes on any verified domain." },
    ],
  },
  faq: [
    { q: "Can people have addresses on more than one domain?", a: "A person’s mailbox is on one verified domain. Aliases are on the primary domain today." },
    { q: "Can a shared inbox use a second domain?", a: "Not today. Shared inboxes, groups and aliases use the primary domain." },
    { q: "Does single sign-on work for people on added domains?", a: "Yes. SSO and SCIM apply to every verified domain in the workspace. Domains that aren’t verified keep password sign-in only." },
    { q: "Do security policies cover every domain?", a: "The two-step and password policies are set on the primary domain today. If you rely on them for people on added domains, [talk to us](/contact) first." },
    { q: "Can we manage separate clients as separate companies?", a: "A domain belongs to one workspace, and admins only see their own workspace. For clients that should stay apart, each gets its own workspace." },
  ],
  related: [
    { label: "Your domain", href: "/product/domains", text: "DNS checks, registrar steps and cut-over in detail." },
    { label: "Growing teams", href: "/solutions/growing-teams", text: "Roles, bulk add, groups and reports." },
    { label: "Admin console", href: "/product/admin", text: "Where domains, people and policies are managed." },
  ],
  close: {
    title: "Bring every domain.",
    text: "Tell us how many domains and who runs their DNS. We’ll reply with an invitation code.",
    cta: { label: "Get early access", href: "/contact" },
  },
}

export default page
