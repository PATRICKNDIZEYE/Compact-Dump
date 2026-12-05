// Compact's legal documents as structured drafts. They are written for a business email and workspace service,
// and every statement about the product is true of what is built. Square-bracket placeholders are for the
// founder and counsel to fill: [COMPANY LEGAL NAME], [REGISTERED ADDRESS], [GOVERNING LAW] and the like.
// Inline markup: **bold** and [label](/href).
import { LEGAL_EMAIL, PRIVACY_EMAIL, SECURITY_EMAIL, SUPPORT_EMAIL, type LegalDocId } from "./versions"

export type Block =
  | { p: string }
  | { ul: string[] }
  | { ol: string[] }
  | { table: { head: string[]; rows: string[][]; caption?: string } }
  | { callout: string }

export interface LegalSection { id: string; title: string; blocks: Block[] }
export interface LegalDoc { id: LegalDocId; title: string; short: string; summary: string; sections: LegalSection[] }

const ENTITY = "[COMPANY LEGAL NAME]"

const terms: LegalDoc = {
  id: "terms", title: "Terms of Service", short: "Terms",
  summary: "The agreement between Compact and the company that creates a workspace: what we provide, what you’re responsible for, and how either of us can end it.",
  sections: [
    { id: "agreement", title: "The agreement", blocks: [
      { p: `These Terms of Service (the “Terms”) are an agreement between ${ENTITY}, registered at [REGISTERED ADDRESS] (“Compact”, “we”, “us”), and the company or organisation that creates or uses a Compact workspace (the “Customer”, “you”).` },
      { p: "The person who creates a workspace confirms that they are authorised to accept these Terms on the Customer’s behalf. If you don’t have that authority, don’t create the workspace." },
      { p: "These Terms include the [Acceptable Use Policy](/legal/acceptable-use), the [Privacy Policy](/legal/privacy) and, where you need one, the [Data Processing Addendum](/legal/dpa)." },
    ] },
    { id: "definitions", title: "Definitions", blocks: [
      { ul: [
        "**Service**: Compact’s hosted business email, calendar, contacts and files service, its web app, its admin console and its standard protocols (IMAP, SMTP and JMAP).",
        "**Workspace**: the Customer’s account on the Service, tied to one or more domains the Customer controls.",
        "**Users**: people the Customer gives a mailbox or access to in its workspace, including owners and admins.",
        "**Customer Data**: the mail, files, calendars, contacts and other content that the Customer and its Users store in or send through the Service.",
      ] },
    ] },
    { id: "the-service", title: "The Service", blocks: [
      { p: "We provide the Service as described on our website and in the product at the time you use it. We may improve, change or retire features. If a change materially reduces the core email service you rely on, we’ll tell workspace owners in advance." },
      { p: "Some features depend on things outside our control, such as your domain’s DNS, your identity provider (for example Microsoft or Google), and other mail servers accepting your messages. We’ll help, but we can’t guarantee those parties." },
    ] },
    { id: "your-workspace", title: "Your workspace and domains", blocks: [
      { ul: [
        "You must control every domain you connect, and prove it when asked (by an email code or a DNS record). A domain belongs to only one workspace. If a domain is not proven within the stated time, the workspace closes until it is.",
        "You decide who gets a mailbox, who is an admin and which security policies apply (for example required two-step sign-in or single sign-on).",
        "You’re responsible for your Users’ use of the Service and for keeping owner and admin credentials secure. Tell us promptly at " + SECURITY_EMAIL + " if you suspect unauthorised access.",
        "Account details you give us must be accurate, and you must keep the owner’s contact address current so we can reach you about the workspace.",
      ] },
    ] },
    { id: "customer-data", title: "Customer Data", blocks: [
      { p: "Customer Data belongs to the Customer. You give us the rights we need to host, transmit, process and back it up only to provide, secure and support the Service, and as the law requires." },
      { p: "We don’t sell Customer Data, use it for advertising, or use the content of your mail to train models. How we handle personal data is set out in the [Privacy Policy](/legal/privacy) and the [Data Processing Addendum](/legal/dpa)." },
      { p: "You can export your data at any time with standard protocols (for example IMAP for mail) and the export tools in the product (for example vCard for contacts)." },
    ] },
    { id: "acceptable-use", title: "Acceptable use", blocks: [
      { p: "You and your Users must follow the [Acceptable Use Policy](/legal/acceptable-use). In short: no spam, phishing, malware or illegal content, and no attempts to break or overload the Service. We may limit sending or suspend a workspace that puts others or the Service at risk, as described in that policy." },
    ] },
    { id: "fees", title: "Plans and fees", blocks: [
      { p: "[PLANS AND PRICING: to be completed before paid plans launch. Include billing cycle, taxes, renewals, price changes with notice, and what happens on non-payment.]" },
      { p: "Until a paid plan applies to your workspace, the Service is provided without charge, and we may change or end free access with reasonable notice." },
    ] },
    { id: "security", title: "Security", blocks: [
      { p: "We protect the Service with the measures described on our [Security overview](/legal/security), including encrypted connections in production, two-step sign-in, app passwords for mail apps, an append-only audit log of admin actions, sealed secrets and regular backups. No system is perfectly secure; we’ll tell affected owners without undue delay if a security incident affects their Customer Data." },
    ] },
    { id: "suspension", title: "Suspension", blocks: [
      { p: "We may suspend a User or a workspace, fully or partly, if we reasonably believe it is needed to prevent harm to others or to the Service, to stop a serious breach of these Terms, or because the law requires it. Where we can, we’ll tell the owner first and give a chance to fix the problem. We lift a suspension once the reason is resolved." },
    ] },
    { id: "term-and-ending", title: "Term, ending and deletion", blocks: [
      { ul: [
        "These Terms apply from the moment the workspace is created until it is closed.",
        "You can stop using the Service and close your workspace at any time. Export what you need first.",
        "We can end these Terms with [NOTICE PERIOD] written notice to the owner, or immediately for a serious breach that isn’t fixed after notice.",
        "After a workspace is closed, we keep Customer Data for [RETENTION AFTER CLOSURE, e.g. 30 days] so it can be recovered if closed by mistake, then delete it from live systems. Copies in backups are overwritten as backups rotate (see the [Privacy Policy](/legal/privacy#retention)).",
      ] },
    ] },
    { id: "warranties", title: "Warranties and disclaimers", blocks: [
      { p: "We’ll provide the Service with reasonable skill and care. Except as stated in these Terms, the Service is provided “as is”, and to the extent the law allows we disclaim implied warranties such as merchantability, fitness for a particular purpose and non-infringement." },
    ] },
    { id: "liability", title: "Limitation of liability", blocks: [
      { p: "[LIMITATION OF LIABILITY: counsel to draft. Typically: no liability for indirect or consequential loss or lost profits; total liability capped at the fees paid in the 12 months before the claim (or a fixed amount for free plans); no cap for fraud, death or personal injury caused by negligence, or anything that can’t be limited by law.]" },
    ] },
    { id: "indemnity", title: "Indemnity", blocks: [
      { p: "[INDEMNITIES: counsel to decide whether and how each party indemnifies the other, for example the Customer for Customer Data and breaches of the Acceptable Use Policy, and Compact for third-party IP claims about the Service.]" },
    ] },
    { id: "changes", title: "Changes to these Terms", blocks: [
      { p: "We may update these Terms. For material changes we’ll notify workspace owners at least [30] days before they take effect, by email and in the product. If you don’t agree, you can close your workspace before the change applies. Each version is dated and numbered at the top of this page, and the version accepted at signup is recorded with the time." },
    ] },
    { id: "law", title: "Governing law and disputes", blocks: [
      { p: "These Terms are governed by [GOVERNING LAW]. The courts of [JURISDICTION] have exclusive jurisdiction, unless mandatory law where the Customer is established says otherwise." },
    ] },
    { id: "general", title: "General", blocks: [
      { ul: [
        "If any part of these Terms is unenforceable, the rest still applies.",
        "Not enforcing a right straight away isn’t a waiver of it.",
        "Neither party may transfer these Terms without the other’s consent, except to a successor of its business.",
        "Neither party is liable for delays caused by events beyond its reasonable control.",
        `Notices to us go to ${LEGAL_EMAIL}; notices to you go to the workspace owner’s contact address.`,
      ] },
    ] },
  ],
}

const privacy: LegalDoc = {
  id: "privacy", title: "Privacy Policy", short: "Privacy",
  summary: "What personal data Compact collects, why, who can see it, how long it’s kept, and the rights you have over it.",
  sections: [
    { id: "who-we-are", title: "Who we are", blocks: [
      { p: `${ENTITY}, [REGISTERED ADDRESS] (“Compact”) provides business email, calendar, contacts and files. Write to us about privacy at ${PRIVACY_EMAIL}. [DATA PROTECTION OFFICER OR REPRESENTATIVE, if required.]` },
      { p: "This policy covers two roles. For the **content of a workspace** (mail, files, calendars, contacts), the Customer that owns the workspace decides how it’s used, and Compact processes it on the Customer’s behalf as a processor (see the [Data Processing Addendum](/legal/dpa)). For **account, billing, security and website data**, Compact decides how it’s used and is the controller." },
    ] },
    { id: "information-we-collect", title: "Information we collect", blocks: [
      { table: { head: ["What", "Examples", "Where it comes from"], rows: [
        ["Signup details", "Name, contact email, job title, optional phone number, company name, website, size, industry, current email provider, planned number of mailboxes", "You, when you create a workspace"],
        ["Account details", "Mailbox address, display name, aliases, groups, role (owner, admin, member)", "The workspace admin, or you"],
        ["Workspace content", "Email messages and attachments, calendars and events, contacts, files", "You, your colleagues, and people who write to you"],
        ["Security records", "Sign-in history (time, IP address, browser), two-step sign-in status, admin actions in the audit log", "Generated when the Service is used"],
        ["Preferences", "Settings such as theme, layout, signatures and notification choices", "You"],
        ["Support messages", "What you write to us and our replies", "You"],
      ] } },
      { p: "We don’t use analytics, advertising or third-party tracking on Compact. Tracking images in the mail you receive are blocked by default." },
    ] },
    { id: "how-we-use", title: "How we use it, and our legal bases", blocks: [
      { table: { head: ["Purpose", "Legal basis"], rows: [
        ["Provide the Service: deliver and store mail, sync calendars, run the admin console", "Performance of our contract with the Customer"],
        ["Keep the Service secure: sign-in protection, lockouts after repeated failures, audit logs, abuse prevention", "Legitimate interests in security, and legal obligations"],
        ["Verify that a domain and an email address belong to you", "Performance of the contract and legitimate interests"],
        ["Contact the workspace owner about the account, security, or changes to these policies", "Performance of the contract and legitimate interests"],
        ["Answer support requests", "Legitimate interests, or contract"],
        ["Meet legal obligations and enforce our Terms", "Legal obligation and legitimate interests"],
      ] } },
      { p: "We don’t sell personal data, show ads or build advertising profiles, and we don’t read the content of your mail except where you ask us to for support, or where the law requires it." },
    ] },
    { id: "sharing", title: "Who can see it", blocks: [
      { ul: [
        "**People in your workspace**, according to the permissions your admins set (for example shared inboxes and calendars you share).",
        "**Workspace admins** can manage accounts, see sign-in history and the audit log, and reset passwords. They can’t see your password.",
        "**Compact staff**, only when needed to operate, secure or support the Service, with access limited and logged.",
        "**Service providers** that host our infrastructure, listed on the [Subprocessors](/legal/subprocessors) page.",
        "**Providers you connect**: if your workspace uses single sign-on with Microsoft, Google or another identity provider, or the one-click DNS setup with Cloudflare, data passes to that provider as you instruct.",
        "**Authorities**, when the law requires it. We check that requests are lawful and, where allowed, tell the Customer first.",
      ] },
    ] },
    { id: "transfers", title: "International transfers", blocks: [
      { p: "Compact is used by companies everywhere. Where personal data is transferred to a country without an adequacy decision, we use appropriate safeguards such as standard contractual clauses. [TRANSFER MECHANISMS: counsel to confirm once hosting locations are fixed.]" },
    ] },
    { id: "retention", title: "How long we keep it", blocks: [
      { ul: [
        "**Workspace content**: for as long as the workspace exists and the content isn’t deleted. When you delete mail or files, they’re removed from live systems; copies in backups are overwritten as backups rotate (by default the 14 most recent backup archives are kept).",
        "**After a workspace closes**: [RETENTION AFTER CLOSURE, e.g. 30 days] to allow recovery, then deleted.",
        "**Unfinished signups**: drafts expire automatically; resume links work for 7 days.",
        "**Sign-in history and audit log**: [AUDIT RETENTION PERIOD]. The audit log is append-only, so entries can’t be edited.",
        "**Support messages**: [SUPPORT RETENTION PERIOD].",
      ] },
    ] },
    { id: "your-rights", title: "Your rights", blocks: [
      { p: "Depending on where you are, you may have the right to access your personal data, correct it, delete it, restrict or object to its use, and receive a portable copy. You can also withdraw any consent you gave, and complain to a data protection authority." },
      { p: `For workspace content, contact your workspace admin first: they control it, and we help them answer. For anything else, write to ${PRIVACY_EMAIL}. We answer within one month, and tell you if we need longer.` },
    ] },
    { id: "deletion", title: "Deleting your account", blocks: [
      { p: "A member’s mailbox is deleted by their workspace admin. A workspace owner can close the whole workspace; ask us at " + SUPPORT_EMAIL + " if you need help. Export anything you want to keep first, using IMAP or the export tools." },
    ] },
    { id: "security", title: "Security", blocks: [
      { p: "The measures we use are described on our [Security overview](/legal/security)." },
    ] },
    { id: "children", title: "Children", blocks: [
      { p: "Compact is a service for businesses and isn’t directed at children. Workspaces must not create mailboxes for children under the age required by local law without the necessary consent." },
    ] },
    { id: "changes", title: "Changes", blocks: [
      { p: "We’ll post any update here with a new version and date, and tell workspace owners about material changes before they apply." },
    ] },
  ],
}

const cookies: LegalDoc = {
  id: "cookies", title: "Cookie Policy", short: "Cookies",
  summary: "The few cookies and storage items Compact uses, why each one is there, and how to change your choice.",
  sections: [
    { id: "short-version", title: "The short version", blocks: [
      { p: "Compact uses only what it needs to sign you in and keep you secure, plus, if you allow it, a few preferences remembered on your device. We don’t use analytics cookies, advertising cookies or third-party trackers." },
      { callout: "You can change your choice at any time with “Cookie settings” at the bottom of any public page, or in Settings once you’re signed in." },
    ] },
    { id: "necessary", title: "Strictly necessary", blocks: [
      { p: "These are always on, because the Service can’t work safely without them. The law doesn’t require consent for them, but we list them so you know exactly what they are." },
      { table: { head: ["Name", "Type", "Purpose", "Lifetime"], rows: [
        ["fllare_session", "Cookie (first-party, HttpOnly, SameSite=Strict, Secure in production)", "Keeps you signed in. It holds a random identifier only; your password is never stored in the browser.", "Until you sign out; at most 7 days, or 8 hours without activity"],
        ["fllare_sso", "Cookie (first-party, HttpOnly, SameSite=Lax)", "Ties a single sign-on round trip to this browser so nobody can finish a sign-in you didn’t start.", "Up to 10 minutes, only while signing in with SSO"],
        ["fllare.signup", "Local storage", "Lets you leave signup and continue later. It’s a random token; your answers stay on our server.", "Until the workspace is created or the draft expires"],
        ["fllare.signedin", "Local storage", "Remembers that this browser was signed in, so the app loads faster. Holds no credentials.", "Until you sign out"],
        ["fllare.consent", "Local storage", "Remembers your cookie choice (and, when you’re signed in, it’s also saved to your account so you aren’t asked on every device).", "Until you change it, or we ask again because the purposes changed"],
      ] } },
      { p: "Protection against cross-site request forgery uses a request header, not a cookie." },
    ] },
    { id: "preferences", title: "Preferences (optional)", blocks: [
      { table: { head: ["Name", "Type", "Purpose", "Lifetime"], rows: [
        ["fllare.theme", "Local storage", "Light or dark mode", "Until cleared"],
        ["fllare.layout, fllare.cal.view, fllare.cal.density", "Local storage", "Mail layout, calendar view and density", "Until cleared"],
        ["fllare.timeFormat, fllare.weekStart", "Local storage", "12- or 24-hour time, first day of the week", "Until cleared"],
        ["fllare.admin.nav", "Local storage", "Whether the admin sidebar is collapsed", "Until cleared"],
        ["fllare.help.muted", "Local storage", "Help prompts you asked us not to show again", "Until cleared"],
      ] } },
      { p: "If you turn Preferences off, everything still works and your choices apply while the tab is open; Compact removes them from this device when you close it. Choices saved to your account in Settings still follow you when you sign in." },
    ] },
    { id: "analytics", title: "Analytics and advertising", blocks: [
      { p: "None. Compact doesn’t use analytics, advertising, social media or other third-party cookies, pixels or trackers. If that ever changes, we’ll update this policy and ask for your consent first." },
    ] },
    { id: "control", title: "Your controls", blocks: [
      { ul: [
        "Use “Cookie settings” in the footer of any public page, or the link in Settings.",
        "Your browser can also block or delete cookies and site data. Blocking the session cookie stops you from signing in.",
      ] },
    ] },
  ],
}

const aup: LegalDoc = {
  id: "acceptable-use", title: "Acceptable Use Policy", short: "Acceptable use",
  summary: "What you and your users must not do with Compact, so the service stays reliable and your mail keeps being delivered.",
  sections: [
    { id: "why", title: "Why this matters", blocks: [
      { p: "Email works because receivers trust senders. One workspace sending spam can get shared infrastructure blocked for everyone. This policy protects your deliverability and everyone else’s." },
    ] },
    { id: "not-allowed", title: "Not allowed", blocks: [
      { ul: [
        "Sending unsolicited bulk or commercial email, or mail to purchased, rented or scraped lists.",
        "Phishing, impersonation, spoofing, or misleading headers and sender names.",
        "Malware, ransomware, or links designed to compromise devices or accounts.",
        "Content or activity that is illegal where it is sent or received, including child sexual abuse material, which we report to the authorities.",
        "Harassment, threats or incitement to violence.",
        "Infringing other people’s intellectual property or privacy.",
        "Probing, scanning or testing the Service’s security without our written permission (see the [Security overview](/legal/security) for how to report a vulnerability).",
        "Overloading the Service, getting around rate limits, or reselling it without an agreement with us.",
        "Using domains you don’t control, or hiding who you are to avoid this policy.",
      ] },
    ] },
    { id: "bulk-mail", title: "Newsletters and bulk mail", blocks: [
      { p: "Compact is for people and teams writing to each other. For newsletters and marketing campaigns, use a dedicated email service provider with consent management and unsubscribe handling. Day-to-day mail to people who expect it is fine." },
    ] },
    { id: "enforcement", title: "What we do about it", blocks: [
      { p: "We may limit sending, suspend a mailbox or suspend a workspace when we see a breach or a real risk of harm. Where we can, we tell the workspace owner first and explain how to fix it. Serious or repeated breaches can end the agreement under the [Terms](/legal/terms#suspension)." },
    ] },
    { id: "reporting", title: "Reporting abuse", blocks: [
      { p: `Report abuse coming from a Compact workspace to [ABUSE MAILBOX, e.g. abuse@runcompact.com] with the full message headers. Report security issues to ${SECURITY_EMAIL}.` },
    ] },
  ],
}

const dpa: LegalDoc = {
  id: "dpa", title: "Data Processing Addendum", short: "DPA",
  summary: "An overview of how Compact processes personal data on your behalf as a processor. The signed DPA is available on request.",
  sections: [
    { id: "overview", title: "Overview", blocks: [
      { callout: `This page summarises the Data Processing Addendum (“DPA”) that forms part of the Terms when Compact processes personal data for a Customer. To receive the full DPA for signature, write to ${LEGAL_EMAIL}. [FULL DPA TEXT: counsel to prepare, incorporating the standard contractual clauses where needed.]` },
    ] },
    { id: "roles", title: "Roles", blocks: [
      { p: "The Customer is the controller of personal data in its workspace content. Compact is the processor and processes it only on the Customer’s documented instructions: the Terms, the DPA, and the Customer’s use and configuration of the Service." },
    ] },
    { id: "scope", title: "Subject matter and duration", blocks: [
      { table: { head: ["Item", "Detail"], rows: [
        ["Subject matter", "Hosting and processing workspace content to provide the Service"],
        ["Nature and purpose", "Storing, transmitting, indexing for search, backing up, securing and deleting data"],
        ["Data subjects", "The Customer’s Users, and people they correspond or share calendars and files with"],
        ["Categories of data", "Contact details, mail content and attachments, calendar entries, contacts, files, and connection metadata such as IP addresses"],
        ["Special categories", "Not intended; the Customer controls what its Users send and store"],
        ["Duration", "For the term of the agreement, plus the deletion period after the workspace closes"],
      ] } },
    ] },
    { id: "commitments", title: "Compact’s commitments", blocks: [
      { ul: [
        "Process personal data only on the Customer’s instructions, and tell the Customer if an instruction seems to break the law.",
        "Make sure people with access are bound by confidentiality.",
        "Apply the technical and organisational measures on the [Security overview](/legal/security).",
        "Use subprocessors only under written terms with equivalent protections, list them on the [Subprocessors](/legal/subprocessors) page, and give [30] days’ notice of new ones so the Customer can object.",
        "Help the Customer answer data subject requests and carry out impact assessments, where reasonable.",
        "Notify the Customer without undue delay, and within [48] hours where possible, after becoming aware of a personal data breach affecting its data.",
        "At the end of the agreement, delete or return the Customer’s personal data, unless the law requires keeping it.",
        "Make information available to show compliance, and allow reasonable audits under the conditions in the DPA.",
      ] },
    ] },
    { id: "transfers", title: "International transfers", blocks: [
      { p: "Where personal data leaves a country that restricts transfers, the DPA applies the relevant standard contractual clauses or another lawful mechanism. [COUNSEL TO CONFIRM.]" },
    ] },
  ],
}

const subprocessors: LegalDoc = {
  id: "subprocessors", title: "Subprocessors", short: "Subprocessors",
  summary: "Third parties that process customer personal data for Compact. Compact runs its own mail engine; the subprocessors are the infrastructure providers the operator chooses and Anthropic for the support assistant.",
  sections: [
    { id: "current", title: "Current subprocessors", blocks: [
      { p: "Compact runs its own mail, calendar and files engine and its own gateway. It doesn’t send your data to analytics or advertising providers. The third parties that process Customer Data are the infrastructure providers chosen for the production deployment and Anthropic, whose model answers the “Need a hand?” support assistant. The assistant never reads mailboxes, calendars, contacts or files: it sees only what a person writes to it, the page they are on, and, if they choose to share one, a message’s subject and first line." },
      { callout: "Placeholder: the operator completes this table before launch with the providers actually used. Until then, no subprocessor is in use for customer data beyond the hosting chosen by the operator." },
      { table: { caption: "Subprocessors (to be completed)", head: ["Provider", "Purpose", "Data processed", "Where data is processed"], rows: [
        ["[HOSTING PROVIDER]", "Servers and storage that run the Service", "All workspace data (encrypted in transit)", "[LOCATION]"],
        ["[BACKUP STORAGE PROVIDER]", "Off-site storage of encrypted backup archives", "Encrypted backups of all workspace data", "[LOCATION]"],
        ["[OUTBOUND MAIL RELAY, if used]", "Delivery of outgoing mail to other servers", "Outgoing messages and their metadata", "[LOCATION]"],
        ["Anthropic, PBC", "Support assistant (“Need a hand?”): answers questions about using the Service", "What people write to the assistant, the page and step they are on, and a shared message’s subject and first line when they choose to share one. No mail content, calendars, contacts or files", "United States"],
      ] } },
    ] },
    { id: "not-subprocessors", title: "Providers you choose", blocks: [
      { p: "Some providers are chosen and contracted by the Customer, not by Compact, so they aren’t Compact’s subprocessors: your identity provider for single sign-on (for example Microsoft or Google), your domain registrar and DNS host, and Cloudflare if you use its one-click DNS setup (your API token is used for that request only and never stored)." },
    ] },
    { id: "changes", title: "Changes to this list", blocks: [
      { p: `We give [30] days’ notice before adding a subprocessor, by updating this page and emailing workspace owners who asked for notifications at ${LEGAL_EMAIL}. Customers may object on reasonable data protection grounds, as described in the [DPA](/legal/dpa).` },
    ] },
  ],
}

const security: LegalDoc = {
  id: "security", title: "Security overview", short: "Security",
  summary: "The security measures built into Compact today, described plainly. No certifications are claimed.",
  sections: [
    { id: "approach", title: "Our approach", blocks: [
      { p: "This page describes what is built and running in Compact, not aspirations. Compact doesn’t currently hold third-party certifications such as ISO 27001 or SOC 2; when that changes, we’ll say so here." },
    ] },
    { id: "accounts", title: "Accounts and sign-in", blocks: [
      { ul: [
        "**Passwords never sit in the browser.** Signing in creates a server-side session; the browser holds only a random session identifier in an HttpOnly, SameSite=Strict cookie. Sessions end after 8 hours idle or 7 days at most.",
        "**Two-step sign-in** with authenticator apps (TOTP) and single-use recovery codes. Admins can require it for the whole workspace.",
        "**App passwords** for mail and calendar apps like Outlook and Apple Mail, so your main password isn’t stored in them, and each one can be revoked.",
        "**Single sign-on** with Microsoft, Google or any OpenID Connect provider, optionally required for everyone, with break-glass owners who always need a second step.",
        "**Lockout**: repeated failed sign-ins from one address pause sign-in for 10 minutes.",
        "**Sessions** can be reviewed and ended from Settings, and admins can sign a person out everywhere.",
      ] },
    ] },
    { id: "data", title: "Data protection", blocks: [
      { ul: [
        "**Encryption in transit**: production deployments require TLS for the web app (with HSTS) and for mail protocols (IMAPS and SMTPS).",
        "**Sealed secrets at rest**: two-step secrets and stored connection secrets are encrypted with ChaCha20-Poly1305 under a server key kept out of the codebase; recovery codes and integration tokens are stored only as hashes.",
        "**Outgoing mail is signed** with DKIM, and domains are set up with SPF, DMARC and optional MTA-STS.",
        "**Tracking images are blocked** by default in mail you receive.",
        "**Backups**: the mail engine data and the gateway database are backed up into archives that can be encrypted, with integrity checks and a tested restore procedure.",
      ] },
    ] },
    { id: "application", title: "Application security", blocks: [
      { ul: [
        "A strict Content Security Policy, plus X-Frame-Options, nosniff, a no-referrer policy and a Permissions-Policy that turns off camera, microphone and location.",
        "Protection against cross-site request forgery on every state-changing request.",
        "Request size limits and rate limits on sign-in, signup codes and other sensitive actions.",
        "Workspace isolation is enforced on every admin endpoint: an admin can act only inside their own workspace, and this is covered by automated tests.",
      ] },
    ] },
    { id: "visibility", title: "Visibility for admins", blocks: [
      { ul: [
        "An **append-only audit log** of admin and security actions (who, what, when, from where), which the database itself refuses to edit or delete.",
        "**Sign-in history** for each person, including failed and refused attempts.",
        "Domain health checks for SPF, DKIM, DMARC and MX, with plain-language explanations.",
      ] },
    ] },
    { id: "report", title: "Report a vulnerability", blocks: [
      { p: `Write to ${SECURITY_EMAIL} with the details and steps to reproduce. Please give us reasonable time to fix the issue before disclosing it, and don’t access other people’s data or degrade the service while testing. We’ll acknowledge your report and keep you updated. [DISCLOSURE POLICY AND SAFE HARBOUR: to be confirmed.]` },
    ] },
  ],
}

const contact: LegalDoc = {
  id: "contact", title: "Contact and legal notice", short: "Contact",
  summary: "Who operates Compact and how to reach the right people.",
  sections: [
    { id: "operator", title: "Operator", blocks: [
      { table: { head: ["", ""], rows: [
        ["Company", ENTITY],
        ["Registered address", "[REGISTERED ADDRESS]"],
        ["Company number", "[COMPANY REGISTRATION NUMBER]"],
        ["Tax / VAT number", "[TAX OR VAT NUMBER, if applicable]"],
        ["Responsible person", "[NAME OF DIRECTOR OR RESPONSIBLE PERSON]"],
      ] } },
    ] },
    { id: "write-to-us", title: "Write to us", blocks: [
      { table: { head: ["About", "Address"], rows: [
        ["Help with your workspace", SUPPORT_EMAIL],
        ["Privacy and data requests", PRIVACY_EMAIL],
        ["Security reports", SECURITY_EMAIL],
        ["Legal notices and the DPA", LEGAL_EMAIL],
      ] } },
      { p: "If you use Compact at work, your workspace admin can help with most account questions, such as resetting a password or two-step sign-in, faster than we can." },
    ] },
  ],
}

export const LEGAL_DOCS: LegalDoc[] = [terms, privacy, cookies, aup, dpa, subprocessors, security, contact]
export const legalDoc = (id: string) => LEGAL_DOCS.find((d) => d.id === id) ?? null
