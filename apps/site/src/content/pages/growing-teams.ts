import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/solutions/growing-teams",
  crumb: { group: "Solutions", label: "Growing teams" },
  meta: {
    title: "Email and admin for growing teams · {{brand}}",
    description: "For teams of 20 to 300: roles, bulk add from a list, groups and shared inboxes, storage defaults, deliverability monitoring, reports and an audit log.",
  },
  hero: {
    eyebrow: "For teams of 20 to 300",
    title: "Run the workspace without an IT department.",
    lede: "Somewhere past twenty people, email stops being a set of accounts and becomes a system. {{brand}} gives whoever runs it the controls a larger company uses, laid out so one person can handle them on a Friday afternoon.",
    visual: { shot: "admin-people", alt: "The People table in the admin console: role, status, two-step sign-in and storage for each person." },
    cta: [{ label: "Get early access", href: "/contact" }, { label: "See the admin console", href: "/product/admin" }],
  },
  facts: [
    { value: "≤ 100", label: "People added at once from a list" },
    { value: "15 GB", label: "Default storage per person, adjustable" },
    { value: "3 roles", label: "Owner, admin and member" },
    { value: "7 checks", label: "MX, SPF, DKIM, DMARC, MTA-STS, TLS-RPT and PTR, on a schedule" },
  ],
  sections: [
    {
      id: "people",
      eyebrow: "People",
      title: "Add a department in one go.",
      body: [
        "Paste a list of up to 100 people and {{brand}} creates every mailbox, with a result for each row and a temporary password shown once. Or send invitations, up to 50 at a time, so each person picks their own password from a 7-day link.",
        "Every person’s page shows their groups, shared inboxes, sessions and recent sign-ins. Suspend, sign out everywhere, reset a password or reset two-step sign-in from the same place.",
      ],
      visual: { shot: "admin-people", alt: "The People table with role, status, two-step sign-in and storage columns.", crop: [0, 0, 30, 0] },
    },
    {
      id: "groups",
      eyebrow: "Groups and shared inboxes",
      title: "Two kinds of team address, for two kinds of work.",
      body: [
        "A **group** copies mail to every member’s own inbox. Use it for `all@` and announcements. A **shared inbox** keeps one mailbox the team works from together: assign a conversation, leave internal notes, mark it done, reply as the shared address.",
        "Remove someone from a shared inbox and it leaves their Mail at once. Nothing to chase down on their laptop.",
      ],
      bullets: [
        "Groups: distribution lists; members can be any address",
        "Shared inboxes: assignment, notes, done and reopen, snooze",
        "Aliases: extra addresses for a person, checked against every person, alias and group",
      ],
      visual: { shot: "admin-groups", alt: "The Groups page in the admin console, listing team addresses and their members." },
      flip: true,
    },
    {
      id: "roles",
      eyebrow: "Roles and policy",
      title: "Clear roles, one security policy.",
      body: [
        "The owner can do everything. Admins manage people, domains, security, groups, shared inboxes, import, the audit log and reports. Members use their own mail, calendar, contacts and files. Nobody can change their own role.",
        "Require two-step sign-in for admins or for everyone, and set a minimum password length from 8 to 128 characters. Both apply at each person’s next sign-in.",
      ],
      visual: { shot: "admin-security", alt: "The Security page: two-step sign-in policy and password rules." },
    },
    {
      id: "mail",
      eyebrow: "For everyone else",
      title: "An inbox that stays calm as the company gets louder.",
      body: [
        "Split inbox gives colleagues, invitations, newsletters and notifications their own tabs, and anyone can add a split of their own. Rules run on the server as standard Sieve, so they apply in every mail app, and mute or block is one click.",
      ],
      visual: { shot: "mail-rules", alt: "The rules editor in Mail: conditions and actions for incoming mail." },
      flip: true,
    },
    {
      id: "visibility",
      eyebrow: "Reports and audit",
      title: "Know what changed, and whether mail is getting through.",
      body: [
        "Reports show mail sent and received per day, bounce notices and storage per person. Deliverability monitoring checks your DNS on a schedule and flags any check that used to pass. DMARC reports show who is sending as your domain.",
        "Every admin and security action goes into an append-only audit log: who, what, when and from where. Filter it, and export it as CSV.",
      ],
      visual: { shot: "admin-reports", alt: "Reports: a chart of mail traffic per day and storage used per person." },
    },
  ],
  grid: {
    eyebrow: "The admin console",
    title: "Everything one person needs to run it.",
    items: [
      { icon: "users", title: "Bulk add", text: "Up to 100 people from a list, with a result per row." },
      { icon: "send", title: "Invitations", text: "Up to 50 at a time. Each person chooses their own password." },
      { icon: "folder", title: "Storage defaults", text: "15 GB per person unless you change it; set limits per person or apply the default to everyone." },
      { icon: "inbox", title: "Shared inboxes", text: "One mailbox per team address, with assignment and notes." },
      { icon: "list", title: "Groups", text: "Distribution lists for announcements." },
      { icon: "alert", title: "Deliverability", text: "Scheduled DNS checks with history, and warnings when one regresses." },
      { icon: "history", title: "Audit log", text: "Append-only, filterable, CSV export." },
      { icon: "lock", title: "Suspension", text: "Ends sessions and stops mail apps at once. Mail keeps arriving." },
    ],
  },
  faq: [
    { q: "What is the difference between a group and a shared inbox?", a: "A group delivers a copy to each member’s own inbox. A shared inbox is one mailbox the team works from, with assignment, internal notes and done. Use groups for announcements, shared inboxes for work you track." },
    { q: "What happens when someone’s mailbox is full?", a: "New mail to them is refused until they free space or you raise the limit, and senders get a bounce. The Overview warns you when someone is close to their limit." },
    { q: "Can we move everyone’s old mail?", a: "Admins can import each mailbox over IMAP from any provider that accepts a password or app password. Google Workspace and Microsoft 365 work accounts usually don’t, so for those we plan the move with you. See [Switch](/switch)." },
    { q: "Someone is leaving. What should we do?", a: "Suspend them. They are signed out everywhere, their password and app passwords stop working in mail apps, and their mail keeps arriving so nothing is lost." },
    { q: "Do reports include spam statistics or delivery traces?", a: "Not today. Reports count mail sent, received and bounce notices per day, and storage per person." },
  ],
  related: [
    { label: "Admin console", href: "/product/admin", text: "People, groups, shared inboxes, security, reports and audit." },
    { label: "Enterprise", href: "/enterprise", text: "SSO, SCIM and the controls larger organisations ask for." },
    { label: "Mail", href: "/product/mail", text: "Split inbox, server-side rules, snooze and shared inboxes." },
  ],
  close: {
    title: "Bring the whole team across.",
    text: "Tell us how many people and what you use today. We’ll reply with an invitation code and a plan.",
    cta: { label: "Get early access", href: "/contact" },
  },
}

export default page
