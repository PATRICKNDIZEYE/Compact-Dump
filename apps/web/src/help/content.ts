// What the stuck helper says, step by step. Every sentence is specific to the step and true of the product
// (no self-serve password reset exists, so we never offer one). Screens pass the live context (countdowns,
// addresses, the detected DNS host) and the callbacks behind the actions.
import { SUPPORT_EMAIL } from "@/legal/versions"
import type { StuckReason } from "./stuck"

export interface HelpAction {
  id: string
  label: string
  /** A link (help page, provider, mailto). */
  href?: string
  /** Opens in a new tab (external sites). */
  external?: boolean
  /** Or an action on this screen (resend, switch method…). */
  onSelect?: () => void
  disabled?: boolean
}

export interface HelpHint {
  id: string
  /** Which signals this answers. */
  when: StuckReason[]
  /** For repeated errors: only this field. */
  field?: string
  title: string
  body: string
  /** Optional numbered steps (e.g. where to click at a DNS host). */
  steps?: string[]
  actions: HelpAction[]
}

const mail = (subject: string, body = "") =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}${body ? `&body=${encodeURIComponent(body)}` : ""}`

export const supportAction = (subject: string, body?: string): HelpAction => ({ id: "support", label: "Email support", href: mail(subject, body) })

/** "0:24" */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`

const ALL: StuckReason[] = ["idle", "repeated-error", "back-and-forth"]

/** Pick the hint for a signal: the first one that answers the reason (and the field, when it names one). */
export function pickHint(hints: HelpHint[], reason: StuckReason, field?: string): HelpHint | null {
  return hints.find((h) => h.when.includes(reason) && (!h.field || h.field === field))
    ?? hints.find((h) => h.when.includes(reason) && !h.field)
    ?? null
}

/* ---------------- Sign-in ---------------- */

export function signInEmailHelp(): HelpHint[] {
  return [
    {
      id: "signin-email-format", when: ["repeated-error"], field: "email",
      title: "Use your full work address",
      body: "Compact needs the whole address, including the part after the @, like name@company.com. If your company signs in with Microsoft or Google, we show those buttons on the next step.",
      actions: [supportAction("I can't sign in to Compact")],
    },
    {
      id: "signin-email-idle", when: ["idle"],
      title: "Which email should I use?",
      body: "The address your company gave you on Compact. If you were invited, it’s the address the invitation was sent to. New here? You can create a workspace for your company instead.",
      actions: [{ id: "signup", label: "Create a workspace", href: "/signup" }, supportAction("Which address do I sign in with?")],
    },
  ]
}

export function signInPasswordHelp(ctx: { email: string; onChangeEmail: () => void; sso: boolean }): HelpHint[] {
  return [
    {
      id: "signin-password-errors", when: ["repeated-error"], field: "password",
      title: "Still not getting in?",
      body: `Passwords are case-sensitive, so check Caps Lock. Make sure ${ctx.email} is the right address. Compact doesn’t have a self-serve reset: your workspace admin can set a temporary password for you from Admin › People. After 10 wrong attempts, sign-in pauses for 10 minutes.`,
      actions: [{ id: "change-email", label: "Use a different email", onSelect: ctx.onChangeEmail }, supportAction("I can't sign in to Compact", `My address: ${ctx.email}`)],
    },
    {
      id: "signin-password-idle", when: ["idle", "back-and-forth"],
      title: ctx.sso ? "Your company sign-in or a password" : "Forgot your password?",
      body: ctx.sso
        ? "If your company uses Microsoft or Google, choose that button: it’s the same account you use for work. Mail apps like Outlook use app passwords, created in Settings › Security after you sign in here."
        : "Your workspace admin can reset it from Admin › People and give you a temporary password. If you are the admin and you’re locked out, write to us from your company address.",
      actions: [supportAction("I can't sign in to Compact", `My address: ${ctx.email}`)],
    },
  ]
}

export function twoStepHelp(ctx: { recovery: boolean; onToggleRecovery: () => void }): HelpHint[] {
  return [
    {
      id: "two-step-codes", when: ["repeated-error"], field: "code",
      title: "Codes not working?",
      body: "Codes change every 30 seconds, so type the one showing now. If they’re always rejected, your phone’s clock may be off: turn on automatic date and time. Lost the phone? Use one of the recovery codes you saved.",
      actions: [{ id: "recovery", label: ctx.recovery ? "Use the app code instead" : "Use a recovery code", onSelect: ctx.onToggleRecovery }, supportAction("Two-step sign-in isn't working")],
    },
    {
      id: "two-step-idle", when: ["idle"],
      title: "Where’s the code?",
      body: "Open the authenticator app you used when you turned on two-step sign-in (Google Authenticator, 1Password, Microsoft Authenticator…) and look for Compact. No phone? A recovery code works once instead. Your admin can also reset two-step sign-in for you.",
      actions: [{ id: "recovery", label: ctx.recovery ? "Use the app code instead" : "Use a recovery code", onSelect: ctx.onToggleRecovery }, supportAction("I can't get my two-step code")],
    },
  ]
}

/* ---------------- Signup ---------------- */

export function aboutHelp(): HelpHint[] {
  return [
    {
      id: "about-email", when: ["repeated-error"], field: "email",
      title: "Any address you can read right now",
      body: "This is where we send your code, and it stays your recovery address. It can be a personal address like Gmail or Outlook. You choose your company’s domain on the next step.",
      actions: [supportAction("Help with signing up")],
    },
    {
      id: "about-idle", when: ["idle", "repeated-error", "back-and-forth"],
      title: "Why we ask",
      body: "Your name and role go on the workspace owner’s profile. The phone number is optional, used only for account recovery and support, and we don’t send texts. You can change all of this later in Admin.",
      actions: [{ id: "privacy", label: "How we use your details", href: "/legal/privacy#information-we-collect", external: true }, supportAction("Help with signing up")],
    },
  ]
}

export function companyHelp(ctx: { onPickNoDomain: () => void; onPickNoEmail: () => void }): HelpHint[] {
  return [
    {
      id: "company-free-mail", when: ["repeated-error"], field: "workEmail",
      title: "That looks like a personal address",
      body: "Gmail, Outlook.com, Yahoo and similar addresses can’t be a company’s domain. Use an address at your company’s own domain. If you own a domain but nobody has email on it yet, choose “I have a domain but no email yet”.",
      actions: [{ id: "no-email", label: "I have a domain, no email yet", onSelect: ctx.onPickNoEmail }, { id: "no-domain", label: "I don’t have a domain", onSelect: ctx.onPickNoDomain }],
    },
    {
      id: "company-domain", when: ["repeated-error"], field: "domain",
      title: "Just the domain",
      body: "Type only the name, like yourcompany.com: no https://, no www and no slash. It has to be a domain you control, because you’ll prove it with one DNS record.",
      actions: [{ id: "no-domain", label: "I don’t have a domain yet", onSelect: ctx.onPickNoDomain }, supportAction("Help with my company domain")],
    },
    {
      id: "company-idle", when: ["idle", "back-and-forth", "repeated-error"],
      title: "Not sure about your domain?",
      body: "Your domain is the part after the @ in your company’s email, or your website’s address. Already get email there? Choose the first option. You own it but nobody has an address on it yet? Choose the second. No domain at all? Choose the third: we’ll explain how to get one and save your progress.",
      actions: [{ id: "no-domain", label: "I don’t have a domain yet", onSelect: ctx.onPickNoDomain }, supportAction("Help with my company domain")],
    },
  ]
}

export function verifyHelp(ctx: { to: string; resendIn: number; onResend: () => void; onStartOver?: () => void; onUseDns?: () => void }): HelpHint[] {
  const resend: HelpAction = { id: "resend", label: ctx.resendIn > 0 ? `Resend in ${clock(ctx.resendIn)}` : "Send a new code", onSelect: ctx.onResend, disabled: ctx.resendIn > 0 }
  const alt: HelpAction[] = ctx.onUseDns
    ? [{ id: "use-dns", label: "Prove it with DNS instead", onSelect: ctx.onUseDns }]
    : ctx.onStartOver ? [{ id: "start-over", label: "Use a different email", onSelect: ctx.onStartOver }] : []
  return [
    {
      id: "verify-wrong-code", when: ["repeated-error"], field: "code",
      title: "That code didn’t match",
      body: "Use the newest email if you asked for more than one code: each new code replaces the last. Codes work for 10 minutes. If it keeps failing, send a fresh one.",
      actions: [resend, ...alt],
    },
    {
      id: "verify-no-code", when: ["idle", "back-and-forth", "repeated-error"],
      title: "Didn’t get the code?",
      body: `It went to ${ctx.to} from Compact. Check spam and other tabs like Promotions or Updates, and make sure the address is spelled right. ${ctx.resendIn > 0 ? `You can resend in ${clock(ctx.resendIn)}.` : "You can send a new one now."}`,
      actions: [resend, ...alt],
    },
  ]
}

export function proveHelp(ctx: { domain: string; onCheck: () => void }): HelpHint[] {
  return [{
    id: "prove-waiting", when: ALL,
    title: "Waiting for your record",
    body: `DNS changes usually show up in 5–30 minutes, sometimes longer. Add the TXT record where ${ctx.domain}’s DNS is managed (often where you bought it), with the name and value exactly as shown. Leave this page open and check again.`,
    actions: [{ id: "check", label: "Check now", onSelect: ctx.onCheck }, supportAction(`Proving ${ctx.domain}`)],
  }]
}

export function noDomainHelp(ctx: { onEmailLink: () => void }): HelpHint[] {
  return [{
    id: "no-domain", when: ALL,
    title: "Take your time",
    body: "Buying a domain takes a few minutes at any registrar. We keep your answers: get a link by email and come back on any device when you have it. The link works for 7 days.",
    actions: [{ id: "email-link", label: "Email me a link", onSelect: ctx.onEmailLink }, supportAction("Choosing a domain")],
  }]
}

export function secureHelp(ctx: { minLength: number }): HelpHint[] {
  return [
    {
      id: "secure-password", when: ["repeated-error"], field: "password",
      title: "A password that passes",
      body: `Use at least ${ctx.minLength} characters and leave your email address out of it. Three or four unrelated words are easier to remember and harder to guess. A password manager can create and keep one for you.`,
      actions: [supportAction("Help choosing a password")],
    },
    {
      id: "secure-terms", when: ["repeated-error"], field: "terms",
      title: "One box left",
      body: "Tick the box to accept the Terms of Service and the Privacy Policy for your company. Both open in a new tab if you want to read them first.",
      actions: [{ id: "terms", label: "Read the Terms", href: "/legal/terms", external: true }, { id: "privacy", label: "Read the Privacy Policy", href: "/legal/privacy", external: true }],
    },
    {
      id: "secure-idle", when: ["idle", "back-and-forth", "repeated-error"],
      title: "Two-step sign-in is optional now",
      body: "It’s recommended for the owner, but you can skip it and turn it on later in Settings › Security. If you started setting it up, finish with a code from the app or choose “Skip for now”.",
      actions: [supportAction("Help with two-step sign-in")],
    },
  ]
}

export function reviewHelp(): HelpHint[] {
  return [{
    id: "review", when: ALL,
    title: "Ready when you are",
    body: "Creating the workspace doesn’t change your current email: mail keeps arriving where it does today until you choose to switch. You can rename the workspace later.",
    actions: [supportAction("Question before creating my workspace")],
  }]
}

export function joinHelp(ctx: { minLength: number }): HelpHint[] {
  return [{
    id: "join-password", when: ALL,
    title: "Choosing your password",
    body: `Use at least ${ctx.minLength} characters and leave your email address out of it. If this invitation isn’t for you, or the link stopped working, ask the person who invited you to send a new one.`,
    actions: [supportAction("Help joining a Compact workspace")],
  }]
}

/* ---------------- Onboarding: connect the domain ---------------- */

export function dnsHelp(ctx: { domain: string; host: { name: string; url: string; steps: string[] } | null; onEmailSteps: () => void; onCheck: () => void }): HelpHint[] {
  return [{
    id: "dns-waiting", when: ALL,
    title: ctx.host ? `Your DNS is at ${ctx.host.name}` : "Not sure where your DNS is managed?",
    body: ctx.host
      ? `We read ${ctx.domain}’s nameservers and they point to ${ctx.host.name}. Here’s exactly where to click:`
      : `It’s usually where you bought ${ctx.domain}. Search your inbox for the domain’s receipt or renewal reminder. If someone else manages it, email them these steps.`,
    steps: ctx.host?.steps,
    actions: [
      ...(ctx.host ? [{ id: "open-host", label: `Open ${ctx.host.name}`, href: ctx.host.url, external: true }] : []),
      { id: "email-steps", label: "Email these steps", onSelect: ctx.onEmailSteps },
      { id: "check", label: "Check now", onSelect: ctx.onCheck },
    ].slice(0, 3),
  }]
}
