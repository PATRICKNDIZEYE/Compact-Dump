import type { ContentPageData } from "./types.ts"

const page: ContentPageData = {
  path: "/security/identity",
  crumb: { group: "Security", label: "Identity and SSO" },
  meta: {
    title: "Identity, sessions and SSO · {{brand}}",
    description: "Server-side sessions, two-step sign-in with recovery codes, app passwords, single sign-on with Entra ID, Google or OIDC, re-authentication and lockout.",
  },
  hero: {
    eyebrow: "Identity and SSO",
    title: "Who gets in, and how we know.",
    lede: "Every way into a {{brand}} mailbox, from the browser to a phone’s mail app, follows the same rules. Here is how sign-in works, layer by layer.",
    visual: { diagram: "identity" },
    cta: [{ label: "Security overview", href: "/security" }, { label: "Talk to us", href: "/contact" }],
  },
  facts: [
    { value: "8 h / 7 days", label: "Idle and absolute session limits" },
    { value: "10 min", label: "Window for re-confirming with your IdP before sensitive changes" },
    { value: "10 in 10 min", label: "Failed sign-ins from one address before a 10-minute pause" },
    { value: "10", label: "Single-use recovery codes, shown once" },
  ],
  sections: [
    {
      id: "sessions",
      eyebrow: "Sessions",
      title: "The browser never holds your password.",
      body: [
        "Signing in creates a session on our side, identified by a random 256-bit value. The browser keeps only that identifier, in an HttpOnly, SameSite=Strict cookie that scripts can’t read. Sessions end after 8 hours idle or 7 days at most.",
        "Every state-changing request also needs a header a cross-site form can’t send. People see their sessions, with device and address, and end any of them; changing your password signs out every other session.",
      ],
      visual: { shot: "settings", alt: "Personal settings, including sessions and security.", crop: [0, 0, 20, 0] },
    },
    {
      id: "two-step",
      eyebrow: "Two-step sign-in",
      title: "Authenticator codes that work once.",
      body: [
        "Two-step sign-in uses an authenticator app (TOTP) and 10 single-use recovery codes. Each code works once; a replayed code is refused. A sign-in challenge lives five minutes and dies after five wrong codes.",
        "Admins choose the policy: off, required for admins, or required for everyone. People without it are walked through setup at their next sign-in. An admin can reset someone’s two-step sign-in when they lose their phone and their codes.",
      ],
      bullets: [
        "Secrets sealed with ChaCha20-Poly1305; recovery codes stored as hashes",
        "Minimum password length set by the workspace, from 8 to 128",
        "Can’t be turned off by a person when the policy requires it",
      ],
      visual: { shot: "admin-security", alt: "The workspace security policy: two-step sign-in and password length." },
      flip: true,
    },
    {
      id: "app-passwords",
      eyebrow: "Mail apps",
      title: "One password per device, revocable on its own.",
      body: [
        "A mail app can’t ask for a code, so it gets an app password: shown once, named after the device, revoked without touching the others. With two-step sign-in on, the main password stops working in mail apps at the mail server itself, not only in the web app.",
      ],
      visual: { shot: "settings", alt: "The app passwords section in Settings.", crop: [20, 0, 0, 0] },
    },
    {
      id: "sso",
      eyebrow: "Single sign-on",
      title: "Your identity provider, checked on every token.",
      body: [
        "Microsoft Entra ID, Google Workspace and any OpenID Connect provider. Each sign-in carries PKCE, a single-use state bound to an HttpOnly cookie in this browser, and a nonce; the token’s signature, issuer, audience and expiry are checked before anything else happens.",
        "A provider identity links to one mailbox and stays linked. A mailbox that already has a linked identity is never linked to another by email address. Suspension is checked on every use of an SSO session.",
      ],
      bullets: [
        "Entra: tenant pinned, personal Microsoft accounts refused",
        "Google: verified email on your Workspace domain only",
        "OIDC: issuer must match its discovery document; unverified email refused",
      ],
      visual: { shot: "admin-sso", alt: "Single sign-on settings with Microsoft, Google and a company OIDC connector." },
      flip: true,
    },
    {
      id: "sso-policy",
      eyebrow: "Policy",
      title: "Make SSO the only way in, with a way back.",
      body: [
        "With SSO only, password sign-in is refused before the mail server sees the password, and the mailbox password stops working in mail apps. One to five admins are break-glass owners who keep password sign-in, always with a second step, each sign-in audited.",
        "SSO sessions have no password to re-enter, so creating an app password or turning off two-step sign-in asks for a fresh confirmation with your provider within the last 10 minutes.",
      ],
      visual: { shot: "admin-audit", alt: "The audit log, where SSO sign-ins, refusals and break-glass sign-ins are recorded." },
    },
  ],
  steps: {
    eyebrow: "An SSO sign-in",
    title: "What happens between the button and the inbox.",
    items: [
      { title: "Discover", text: "The email’s domain tells {{brand}} which providers the workspace allows. The answer is the same for any address on the domain." },
      { title: "Redirect", text: "You go to your provider with PKCE, a single-use state and a nonce." },
      { title: "Validate", text: "The returned token’s signature, issuer, audience, expiry and nonce are checked, then the provider’s own rules." },
      { title: "Second step", text: "Your enrolled code, unless the workspace trusts the provider’s MFA and the token shows it." },
    ],
  },
  grid: {
    eyebrow: "In place today",
    title: "Every layer of sign-in.",
    items: [
      { icon: "lock", title: "Server-side sessions", text: "HttpOnly, SameSite=Strict, 8 h idle and 7 days at most." },
      { icon: "shield", title: "Two-step sign-in", text: "TOTP with replay protection and recovery codes." },
      { icon: "key", title: "App passwords", text: "One per device, shown once, revoked on their own." },
      { icon: "globe", title: "SSO", text: "Entra ID, Google and any OIDC provider." },
      { icon: "users", title: "SCIM 2.0", text: "Your directory creates and suspends people." },
      { icon: "clock", title: "Lockout", text: "10 failed sign-ins in 10 minutes pause that address for 10 minutes." },
      { icon: "history", title: "Sign-in history", text: "30 days of your own web sign-ins; admins see each person’s, including refusals." },
      { icon: "key", title: "Passkeys and security keys", text: "Phishing-resistant second steps.", coming: true },
    ],
  },
  faq: [
    { q: "Do mail apps support SSO?", a: "No. IMAP and SMTP clients use app passwords. With SSO required, the mailbox password stops working in them." },
    { q: "What if our identity provider is down?", a: "Break-glass owners sign in with their password and a second step. Choose one to five of them before you turn on SSO only." },
    { q: "Are mail-app sign-ins in the sign-in history?", a: "No. Mail apps connect to the mail server directly, so sign-in history covers web and SSO sign-ins." },
    { q: "What happens when someone loses their phone?", a: "They sign in with a recovery code. With none left, an admin resets their two-step sign-in, and the reset is audited." },
    { q: "Do you support SAML?", a: "Not today. Single sign-on uses OpenID Connect." },
  ],
  related: [
    { label: "Enterprise", href: "/enterprise", text: "SSO, SCIM, audit and the controls larger organisations ask for." },
    { label: "Security", href: "/security", text: "Every measure that is built and running." },
    { label: "Responsible disclosure", href: "/security/disclosure", text: "How to report a vulnerability." },
  ],
  close: {
    title: "Bring your identity provider.",
    text: "Tell us which provider you use and how you want sign-in to work. We’ll answer with specifics.",
    cta: { label: "Talk to us", href: "/contact" },
  },
}

export default page
