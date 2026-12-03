import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/product/domains",
  crumb: { group: "Product", label: "Your domain" },
  meta: {
    title: "Your domain, live in minutes · {{brand}}",
    description: "Add your domain and {{brand}} works out MX, SPF, DKIM, DMARC, MTA-STS and TLS reporting, checks them at your own nameservers, and sets them up on Cloudflare in one click.",
  },
  hero: {
    eyebrow: "Your domain",
    title: "Your domain, live in minutes.",
    lede: "{{brand}} works out every record, reads your domain’s own nameservers to check them, and tells you in plain words what’s missing. On Cloudflare it’s one click; everywhere else, steps for your registrar.",
    visual: { diagram: "domain" },
  },
  facts: [
    { value: "Authoritative", label: "Checks ask your nameservers directly, not a cached resolver" },
    { value: "1 click", label: "On Cloudflare, with a token that is never stored" },
    { value: "20+", label: "DNS hosts recognised, each with its own steps" },
    { value: "2 emails", label: "When the records are ready, and when the first mail arrives" },
  ],
  sections: [
    {
      id: "records",
      eyebrow: "Every record, worked out",
      title: "The records, written for you.",
      body: [
        "Adding a domain creates its DKIM keys (Ed25519 and RSA), a mailbox for DMARC reports and an ownership token. The console then lists exactly what to publish: ownership, MX, SPF, DKIM and DMARC as required, MTA-STS, TLS reporting and the autoconfig records that let mail apps set themselves up as recommended.",
        "An existing SPF record is merged, never duplicated, and counted against SPF’s ten-lookup limit. An existing DMARC policy is kept.",
      ],
      visual: { diagram: "dns-flow" },
    },
    {
      id: "checks",
      eyebrow: "Checked at the source",
      title: "No waiting for caches to agree.",
      body: [
        "{{brand}} finds your domain’s delegation and asks each of its nameservers directly, with recursion off. A record counts only when every answering server has it. Each record shows as found, missing or in conflict, with the reason in a sentence.",
        "The domain is re-checked every few minutes on its first day and hourly after that, and you get an email when the records are ready and another when the first message arrives.",
      ],
      bullets: ["Warnings for an existing MX, two SPF records, SPF over ten lookups, or Cloudflare’s proxy on mail hostnames", "Domains move from pending to verified to ready to live", "Deliverability keeps being checked after you go live"],
    },
    {
      id: "cloudflare",
      eyebrow: "Cloudflare",
      title: "One click, and nothing kept.",
      body: [
        "Paste a Cloudflare API token and {{brand}} writes the records itself: SPF merged in place, your DMARC policy kept, mail records set to DNS-only. MX is changed only if you ask, at the moment you choose to switch.",
        "The token is used for that request and then forgotten: not stored, not logged, not in the audit trail.",
      ],
      dark: true,
    },
    {
      id: "registrars",
      eyebrow: "Everywhere else",
      title: "Steps for the DNS host you actually use.",
      body: [
        "{{brand}} recognises your DNS host from its nameservers: GoDaddy, Namecheap, Squarespace, IONOS, Amazon Route 53, OVHcloud, Hostinger and more. The console shows the short steps for that host, and the [setup guides](/guides#dns) walk through each one.",
        "Not the one who manages DNS? Send the exact steps by email to up to three people, from inside the setup.",
      ],
    },
  ],
  steps: {
    eyebrow: "From sign-up to live",
    title: "The path a domain takes.",
    items: [
      { title: "Prove it’s yours", text: "With a code sent to an address on the domain, or a TXT record." },
      { title: "Publish the records", text: "One click on Cloudflare, or the steps for your host." },
      { title: "Wait for the check", text: "Usually minutes. You get an email when it’s ready." },
      { title: "Switch MX", text: "When you’re ready. New mail starts arriving here." },
    ],
  },
  faq: [
    { q: "Will adding my domain affect my current email?", a: "No. Nothing changes for your current mail until you change the MX record, and the console explains your existing MX before you do." },
    { q: "Can I add more than one domain?", a: "Yes. Each added domain is proven, gets its own records and checks, and people can have addresses on any verified domain. See [Multi-domain](/solutions/multi-domain)." },
    { q: "What if I don’t have a domain yet?", a: "You’ll need one: buy it from any registrar first. Signup saves your progress and can email you a link to continue." },
    { q: "Do you need my registrar password?", a: "No. On Cloudflare you lend us a scoped API token for one request; everywhere else, you publish the records yourself." },
  ],
  related: [
    { label: "DNS guides by registrar", href: "/guides#dns", text: "Twenty hosts, step by step." },
    { label: "Which records and why", href: "/help/dns-records-reference", text: "Every record, explained." },
    { label: "Move in", href: "/switch", text: "From Google Workspace or Microsoft 365." },
  ],
}
export default page
