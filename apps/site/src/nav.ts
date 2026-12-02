// The site's information architecture: the header's mega-menus, the mobile menu and the footer all read this.
// Every href is a real page; `coming` items are labelled as such wherever they appear.
import { brand } from "./brand.ts"

export interface NavItem { label: string; href: string; desc: string; icon: string; coming?: boolean }
export interface NavGroup { title?: string; items: NavItem[] }
export interface Spotlight { eyebrow: string; title: string; text: string; href: string; cta: string }
export interface Menu { id: string; label: string; groups: NavGroup[]; spotlight: Spotlight[]; footer?: { label: string; href: string } }

export const menus: Menu[] = [
  {
    id: "product",
    label: "Product",
    groups: [{
      title: "Apps",
      items: [
        { label: "Mail", href: "/product/mail", icon: "mail", desc: "Split inbox, server-side snooze and rules, shared inboxes." },
        { label: "Calendar", href: "/product/calendar", icon: "calendar", desc: "Standard invitations that every calendar can accept." },
        { label: "Contacts", href: "/product/contacts", icon: "users", desc: "Everyone you write to, grouped by company." },
        { label: "Files", href: "/product/files", icon: "folder", desc: "Attachments saved, previewed and attached again." },
        { label: "Admin console", href: "/product/admin", icon: "building", desc: "People, domains, policy and an audit log that can't be edited." },
        { label: "Assistant", href: "/product/assistant", icon: "sparkle", desc: "Answers about your workspace, with sources. Never reads mail.", coming: true },
      ],
    }],
    spotlight: [
      { eyebrow: "Move in", title: "Move in from Google or Microsoft", text: "What comes across, how the cut-over works, and the honest table.", href: "/switch", cta: "How a switch works" },
      { eyebrow: "Your domain", title: "Your domain, live in minutes", text: "Records checked at your nameservers. One click on Cloudflare.", href: "/product/domains", cta: "See the setup" },
    ],
    footer: { label: "What’s built and what’s coming", href: "/#roadmap" },
  },
  {
    id: "solutions",
    label: "Solutions",
    groups: [
      {
        title: "By stage",
        items: [
          { label: "Startups", href: "/solutions/startups", icon: "rocket", desc: "Company email on day one, without a suite to grow out of." },
          { label: "Growing teams", href: "/solutions/growing-teams", icon: "users", desc: "Groups, shared inboxes, roles and reports for 20 to 300 people." },
          { label: "Enterprise", href: "/enterprise", icon: "building", desc: "SSO, SCIM, an append-only audit log and suspension that holds." },
        ],
      },
      {
        title: "By need",
        items: [
          { label: "Multi-domain and agencies", href: "/solutions/multi-domain", icon: "globe", desc: "Several domains in one workspace, each checked on its own." },
          { label: "Privacy-sensitive organisations", href: "/solutions/privacy", icon: "eyeOff", desc: "No ads, no trackers, no training on your mail." },
          { label: "Switching from Google Workspace", href: "/switch/google-workspace", icon: "door", desc: "Keep Google sign-in, move the mail. The real constraints." },
          { label: "Switching from Microsoft 365", href: "/switch/microsoft-365", icon: "door", desc: "Keep Entra ID, move the mail. Planned with you." },
        ],
      },
    ],
    spotlight: [
      { eyebrow: "For the enterprise", title: "Identity stays where it is", text: "Entra ID, Google or any OpenID Connect provider stays the source of truth.", href: "/security/identity", cta: "Identity and SSO" },
    ],
  },
  {
    id: "security",
    label: "Security",
    groups: [{
      items: [
        { label: "Security overview", href: "/security", icon: "shield", desc: "What runs today, in plain words, and what we don't claim." },
        { label: "Trust and privacy", href: "/security/trust", icon: "lock", desc: "What we do with your data, and what we never do." },
        { label: "Identity and SSO", href: "/security/identity", icon: "key", desc: "Sessions, two-step, app passwords, SSO and SCIM." },
        { label: "Data ownership and export", href: "/security/data-ownership", icon: "download", desc: "Your data is yours. Leaving is designed in." },
        { label: "Responsible disclosure", href: "/security/disclosure", icon: "alert", desc: `Found something? Write to ${brand.email.security}.` },
      ],
    }],
    spotlight: [
      { eyebrow: "Honesty", title: "What we don’t claim", text: "No certifications yet, no passkeys yet, not end-to-end. Listed, not hidden.", href: "/security#not-yet", cta: "Read the list" },
    ],
  },
  {
    id: "resources",
    label: "Resources",
    groups: [
      {
        title: "Learn",
        items: [
          { label: "Help center", href: "/help", icon: "life", desc: "Searchable answers, from first sign-in to DMARC reports." },
          { label: "Setup guides", href: "/guides", icon: "book", desc: "DNS by registrar, mail apps, and moving in." },
          { label: "Open standards", href: "/developers", icon: "code", desc: "Protocols, ports, app passwords and the records we publish." },
        ],
      },
      {
        title: "Follow",
        items: [
          { label: "Changelog", href: "/changelog", icon: "rss", desc: "What we built, month by month, from the real history." },
          { label: "Brand assets", href: "/brand", icon: "image", desc: "Wordmark, symbol and icons, light and dark." },
        ],
      },
    ],
    spotlight: [
      { eyebrow: "Guides", title: "DNS for your registrar", text: "Step-by-step for Cloudflare, GoDaddy, Namecheap, Squarespace, IONOS, Route 53 and more.", href: "/guides#dns", cta: "Find your registrar" },
    ],
  },
  {
    id: "company",
    label: "Company",
    groups: [{
      items: [
        { label: "Manifesto", href: "/manifesto", icon: "feather", desc: "Why companies should own their communication." },
        { label: "Contact", href: "/contact", icon: "message", desc: "Early access, switching plans, support and security." },
        { label: "Legal", href: "/legal", icon: "scale", desc: "Terms, privacy, cookies, DPA and subprocessors." },
      ],
    }],
    spotlight: [
      { eyebrow: "Manifesto", title: "The workspace should belong to the company that uses it.", text: "Four reasons why now.", href: "/manifesto", cta: "Read the manifesto" },
    ],
  },
]

/** Footer sitemap: the menus, flattened, plus the pages that only live here. */
export const footerColumns = menus.map((m) => ({
  title: m.label,
  links: [...m.groups.flatMap((g) => g.items), ...(m.id === "product" ? [{ label: "Your domain", href: "/product/domains", coming: false }, { label: "Move in", href: "/switch", coming: false }] : [])]
    .map((i) => ({ label: i.label, href: i.href, coming: Boolean((i as NavItem).coming) })),
}))
