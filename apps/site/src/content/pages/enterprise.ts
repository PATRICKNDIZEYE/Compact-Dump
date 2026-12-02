import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/enterprise",
  crumb: { group: "Solutions", label: "Enterprise" },
  meta: {
    title: "Enterprise: SSO, SCIM and audit · {{brand}}",
    description: "Single sign-on with Entra ID, Google or any OIDC provider, SCIM 2.0, an append-only audit log, suspension that reaches mail apps, and tested restores.",
  },
  hero: {
    eyebrow: "Enterprise",
    title: "Controls you can verify, not just read about.",
    lede: "Your identity provider decides who gets in. {{brand}} enforces it everywhere mail is reachable, records every change in a log the database refuses to edit, and tells you plainly what it doesn’t do yet.",
    visual: { diagram: "identity" },
    cta: [{ label: "Talk to us", href: "/contact" }, { label: "Security", href: "/security" }],
  },
  facts: [
    { value: "1–5", label: "Break-glass owners when SSO is required" },
    { value: "SCIM 2.0", label: "Create, update and suspend people from your directory" },
    { value: "8 h / 7 days", label: "Idle and absolute session limits" },
    { value: "0", label: "Audit entries that can be edited or deleted" },
  ],
  sections: [
    {
      id: "sso",
      eyebrow: "Single sign-on",
      title: "Sign in with the identity provider you already run.",
      body: [
        "Connect Microsoft Entra ID, Google Workspace, or any OpenID Connect provider such as Okta, JumpCloud, Ping or Keycloak. Every sign-in uses PKCE, a single-use state bound to the browser, a nonce, and a signature check against the provider’s published keys.",
        "Entra sign-ins must come from the tenant you pin; personal Microsoft accounts are refused. Google sign-ins must carry a verified email on your Workspace domain. A company connector’s client secret is sealed at rest and never shown again.",
      ],
      bullets: [
        "SSO only: password sign-in stops for everyone but the break-glass owners",
        "Just-in-time creation on first sign-in, off by default",
        "Trust your provider’s MFA, or keep {{brand}}’s own second step",
      ],
      visual: { shot: "admin-sso", alt: "Single sign-on settings: Microsoft and Google switches and a company OIDC connector form." },
    },
    {
      id: "break-glass",
      eyebrow: "When the IdP is down",
      title: "Break-glass access, written down.",
      body: [
        "Requiring SSO means choosing one to five admins as break-glass owners. They keep password sign-in, always with a second step, and every such sign-in is written to the audit log as its own event.",
        "In SSO sessions there is no password to re-enter, so sensitive changes such as creating an app password or turning off two-step sign-in ask for a fresh confirmation with your provider within the last 10 minutes.",
      ],
      visual: { shot: "admin-security", alt: "Security settings for the workspace." },
      flip: true,
    },
    {
      id: "scim",
      eyebrow: "Provisioning",
      title: "Your directory is the source of truth.",
      body: [
        "SCIM 2.0 at `/scim/v2` creates mailboxes, follows name changes and suspends people when you set `active:false`. Deleting a user suspends and hides the mailbox rather than destroying mail; provisioning the same address again brings it back. Groups pushed from your provider become shared inboxes.",
        "Entra’s and Okta’s known quirks are handled. The bearer token is shown once and stored as a hash, and requests with a wrong token count toward the sign-in lockout and appear in the audit log.",
      ],
      visual: { shot: "admin-sso", alt: "The provisioning panel: SCIM tenant URL and token.", crop: [40, 0, 0, 0] },
    },
    {
      id: "control",
      eyebrow: "Control",
      title: "Suspension that reaches every client.",
      body: [
        "Suspending a person ends their sessions, refuses web and SSO sign-in, and stops their password and every app password at the mail server, so IMAP and SMTP clients stop too. Their mail keeps arriving, so nothing is lost while you decide.",
        "Workspace isolation is enforced in the gateway: an admin’s workspace always comes from their own address, never from the request, and automated tests cover every admin endpoint.",
      ],
      visual: { shot: "admin-people", alt: "People in the admin console, with status and two-step sign-in for each person." },
      flip: true,
    },
    {
      id: "audit",
      eyebrow: "Evidence",
      title: "An audit log the database won’t let anyone rewrite.",
      body: [
        "Admin and security actions, SSO sign-ins and refusals, SCIM changes and break-glass sign-ins are recorded with actor, action, target, result and IP address. The table has triggers that refuse UPDATE and DELETE. If {{brand}} staff ever act on your workspace, it shows there too, as `operator:` and their address.",
        "Filter by actor, event, target and date, and export it as CSV for your auditor. Sign-in history per person includes failed and refused attempts, with the reason.",
      ],
      visual: { shot: "admin-audit", alt: "The audit log: a table of events with time, actor, event, target and result." },
    },
  ],
  grid: {
    eyebrow: "In place today",
    title: "What a security review will find.",
    items: [
      { icon: "key", title: "SSO", text: "Entra ID, Google and any OIDC provider, with PKCE, nonce and signature checks." },
      { icon: "users", title: "SCIM 2.0", text: "Users and groups, with filters and paging. `active:false` suspends." },
      { icon: "history", title: "Append-only audit", text: "Database triggers refuse edits and deletes. CSV export." },
      { icon: "globe", title: "Multiple domains", text: "Add and verify more domains; SSO and SCIM cover every verified one." },
      { icon: "alert", title: "Deliverability and DMARC", text: "Scheduled DNS checks with regressions flagged, and DMARC aggregate reports summarised." },
      { icon: "server", title: "Tested restores", text: "Encrypted backup archives with integrity checks, and a restore procedure that is tested end to end." },
      { icon: "checkCircle", title: "Four-eyes approval", text: "A second admin approves the most sensitive changes before they apply.", coming: true },
      { icon: "shield", title: "Passkeys and security keys", text: "Phishing-resistant second steps next to authenticator apps.", coming: true },
    ],
  },
  faq: [
    { q: "Do you support SAML?", a: "Not today. Single sign-on uses OpenID Connect, which Entra ID, Google Workspace, Okta, JumpCloud, Ping and Keycloak all offer." },
    { q: "Do mail apps use SSO?", a: "No. IMAP and SMTP clients sign in with app passwords, one per device. With SSO required, the mailbox password stops working in mail apps." },
    { q: "Do you hold ISO 27001 or SOC 2?", a: "Not yet, and we won’t imply otherwise. The [Security page](/security) lists what is built and running." },
    { q: "Can we sign a DPA?", a: "A draft Data Processing Addendum is at [/legal/dpa](/legal/dpa). Write to us for the version to sign." },
    { q: "What support do you offer?", a: "Talk to us about what your organisation needs. We’d rather agree it in writing than list tiers here." },
  ],
  related: [
    { label: "Identity and SSO", href: "/security/identity", text: "Sessions, two-step sign-in, SSO flows and re-authentication in detail." },
    { label: "Trust and privacy", href: "/security/trust", text: "What we do and don’t do with your data." },
    { label: "Data ownership", href: "/security/data-ownership", text: "How you get everything out, and why leaving is designed in." },
  ],
  close: {
    title: "Bring your security team.",
    text: "Tell us about your identity provider, your domains and your requirements. We’ll answer with specifics.",
    cta: { label: "Talk to us", href: "/contact" },
  },
}

export default page
