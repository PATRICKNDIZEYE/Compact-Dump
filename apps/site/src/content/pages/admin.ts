import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/product/admin",
  crumb: { group: "Product", label: "Admin console" },
  meta: {
    title: "Admin console: people, domains, policy, audit · {{brand}}",
    description: "Run your workspace from one console: people and groups, shared inboxes, domains, import, two-step and SSO policy, reports, and an audit log the database refuses to edit.",
  },
  hero: {
    eyebrow: "Admin console",
    title: "An admin console that answers your questions.",
    lede: "Who has access, what changed, which domain is healthy and where the storage went, without a support ticket. Every action you take is written to a log nobody can edit, including us.",
    visual: { shot: "admin-overview", alt: "The admin overview: a setup checklist, the workspace’s plan and seats, and people, storage, mail and delivery health.", crop: [0, 0, 18, 0] },
  },
  facts: [
    { value: "3", label: "Roles: owner, admin, member" },
    { value: "≤ 100", label: "People added at once from a list" },
    { value: "7", label: "Deliverability checks per domain, on a schedule" },
    { value: "0", label: "Audit entries that can be edited or deleted" },
  ],
  sections: [
    {
      id: "people",
      eyebrow: "People",
      title: "Everyone, with the facts that matter.",
      body: [
        "Each person’s role, status, two-step sign-in, storage and last sign-in in one table. Open someone for their aliases, groups, shared inboxes, sessions and sign-in history; reset their password or two-step, sign them out everywhere, or suspend them.",
        "Suspension is real: sessions end at once, and their password and app passwords stop working in mail apps too. Their mail keeps arriving, so nothing is lost while you decide.",
      ],
      bullets: ["Invite by email, or add up to 100 people from a list", "Aliases on any of your verified domains", "Per-person storage, with a default for everyone"],
      visual: { shot: "admin-people", alt: "The People table: name, role, status, two-step, storage used and last sign-in." },
    },
    {
      id: "groups",
      eyebrow: "Groups and shared inboxes",
      title: "Two kinds of team address, for two jobs.",
      body: [
        "A **group** is a distribution list: mail to team@ lands in every member’s own inbox. A **shared inbox** is a mailbox the team works from together: support@ with assignment, internal notes and done.",
      ],
      visual: { shot: "admin-groups", alt: "The Groups page: Everyone and Finance team distribution lists with member counts." },
      flip: true,
    },
    {
      id: "policy",
      eyebrow: "Security policy",
      title: "Policy in three clicks, enforced at the next sign-in.",
      body: [
        "Require two-step sign-in for nobody, admins or everyone, set a minimum password length, and see who hasn’t set it up yet. Turn on single sign-on with Microsoft, Google or your own OpenID Connect provider, and provision people with SCIM.",
      ],
      visual: { shot: "admin-security", alt: "Require two-step sign-in: off, admins or everyone, with the adoption count." },
    },
    {
      id: "audit",
      eyebrow: "Audit log",
      title: "A record nobody can rewrite.",
      body: [
        "Every admin and security action, with who, what, when, from which address and whether it worked. The database has triggers that refuse to update or delete an entry. Filter by person, event, target and date, and export to CSV.",
      ],
      visual: { shot: "admin-audit", alt: "The audit log: time, actor, event, target, IP address and result." },
      flip: true,
      dark: true,
    },
    {
      id: "reports",
      eyebrow: "Reports",
      title: "Mail traffic and storage, counted honestly.",
      body: [
        "Mail received and sent per day, bounce notices, web sign-ins and failed attempts, storage per person and mail per person, for 7, 14 or 30 days. And every few hours, your domains’ MX, SPF, DKIM, DMARC, MTA-STS, TLS reporting and reverse DNS are checked, with anything that used to pass and now fails raised on the overview.",
      ],
      visual: { shot: "admin-reports", alt: "Reports: received, sent, bounce notices, web sign-ins, a mail-per-day chart, storage per person and mail per person." },
    },
  ],
  steps: {
    eyebrow: "First run",
    title: "The setup checklist, in the order that works.",
    items: [
      { title: "Verify your DNS", text: "Publish MX, SPF, DKIM and DMARC; the console checks them at your nameservers." },
      { title: "Bring your own domain", text: "Add more domains; each gets its own records and checks." },
      { title: "Add your people", text: "Invite them, add a list, or connect SCIM." },
      { title: "Set a two-step policy", text: "Admins only, or everyone." },
      { title: "Create a shared inbox", text: "One address the team answers together." },
    ],
  },
  grid: {
    eyebrow: "Also in the console",
    title: "The rest of running a workspace.",
    items: [
      { icon: "globe", title: "Domains", text: "Records, live checks at your nameservers, Cloudflare one-click and registrar steps." },
      { icon: "download", title: "Import", text: "Import mailboxes over IMAP, plus contacts (.vcf) and calendars (.ics)." },
      { icon: "mail", title: "DMARC reports", text: "Aggregate reports collected in your workspace and summarised by sending address." },
      { icon: "building", title: "Workspace profile", text: "Company name, size and planned mailboxes, visible to owners and admins." },
      { icon: "history", title: "Sign-in activity", text: "Successful, failed and refused sign-ins, per person and for the workspace." },
      { icon: "lock", title: "Sessions", text: "Every signed-in session, ended from the console." },
      { icon: "shield", title: "Isolation", text: "An admin acts only inside their own workspace; tests cover every admin endpoint." },
      { icon: "users", title: "Four-eyes approval", text: "A second admin approves the most sensitive changes.", coming: true },
    ],
  },
  faq: [
    { q: "Can an admin read people’s mail?", a: "The console has no mail viewer: it manages accounts, policy and domains. An admin can reset someone’s password, and that reset is written to the audit log with who did it and when." },
    { q: "Who can change roles?", a: "Owners and admins can make someone an admin or a member. Nobody can change the owner or their own role from the console." },
    { q: "Can we export the audit log?", a: "Yes, as CSV, with your filters applied." },
    { q: "What happens to a suspended person’s mail?", a: "It keeps arriving. Their sessions end and their passwords stop working, including in mail apps, until you unsuspend them." },
  ],
  related: [
    { label: "Enterprise", href: "/enterprise", text: "SSO, SCIM and an audit trail from the first seat." },
    { label: "Identity and SSO", href: "/security/identity", text: "How sign-in works, step by step." },
    { label: "Your domain", href: "/product/domains", text: "Live in minutes, checked at the source." },
  ],
}
export default page
