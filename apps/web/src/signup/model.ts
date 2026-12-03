// Pure parts of signup and first-run setup (unit-tested in model.test.ts).

export const SIGNUP_STEPS = [
  { id: "about", title: "About you" },
  { id: "company", title: "Your company" },
  { id: "verify", title: "Verify email" },
  { id: "secure", title: "Secure account" },
  { id: "review", title: "Review" },
] as const
export type SignupStep = (typeof SIGNUP_STEPS)[number]["id"]

export const SETUP_STEPS = [
  { id: "account", title: "Account" },
  { id: "domain", title: "Domain" },
  { id: "import", title: "Import" },
  { id: "team", title: "Team" },
  { id: "done", title: "Done" },
] as const
export type SetupStep = (typeof SETUP_STEPS)[number]["id"]

/** The first setup step still open (todo), or "done". */
export function nextSetupStep(steps: Partial<Record<"domain" | "import" | "team", string>> | undefined): SetupStep {
  for (const s of ["domain", "import", "team"] as const) if (!steps?.[s] || steps[s] === "todo") return s
  return "done"
}

export interface Strength { score: 0 | 1 | 2 | 3 | 4; label: string; ok: boolean; hint: string }

/** A small, honest strength estimate: length and variety, minus obvious patterns and the person's own address. */
export function passwordStrength(pw: string, email = "", min = 10): Strength {
  if (!pw) return { score: 0, label: "", ok: false, hint: `Use at least ${min} characters.` }
  const lower = pw.toLowerCase()
  const local = email.split("@")[0]?.toLowerCase() ?? ""
  if (pw.length < min) return { score: 1, label: "Too short", ok: false, hint: `Use at least ${min} characters.` }
  if (email && (lower.includes(email.toLowerCase()) || (local.length >= 4 && lower.includes(local)))) {
    return { score: 1, label: "Weak", ok: false, hint: "Don’t use your email address in the password." }
  }
  if (new Set(pw).size < 4) return { score: 1, label: "Weak", ok: false, hint: "Use a less predictable password." }
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length
  const common = /(password|qwerty|123456|letmein|welcome|compact|fllare|admin)/.test(lower)
  let points = (pw.length >= 12 ? 1 : 0) + (pw.length >= 16 ? 1 : 0) + (kinds >= 2 ? 1 : 0) + (kinds >= 3 ? 1 : 0) - (common ? 2 : 0)
  points = Math.max(1, Math.min(4, points))
  const label = ["", "Weak", "Fair", "Good", "Strong"][points]!
  return {
    score: points as Strength["score"], label, ok: true,
    hint: points >= 3 ? "Good choice. A password manager can remember it for you." : "Longer is stronger: try a few unrelated words.",
  }
}

/** Calling codes for the phone field (number only; the product never asks where you are). */
export const DIAL_CODES: { code: string; name: string }[] = [
  { code: "1", name: "United States / Canada" }, { code: "44", name: "United Kingdom" }, { code: "353", name: "Ireland" },
  { code: "33", name: "France" }, { code: "49", name: "Germany" }, { code: "31", name: "Netherlands" }, { code: "32", name: "Belgium" },
  { code: "41", name: "Switzerland" }, { code: "34", name: "Spain" }, { code: "351", name: "Portugal" }, { code: "39", name: "Italy" },
  { code: "46", name: "Sweden" }, { code: "47", name: "Norway" }, { code: "45", name: "Denmark" }, { code: "358", name: "Finland" },
  { code: "48", name: "Poland" }, { code: "43", name: "Austria" }, { code: "30", name: "Greece" }, { code: "90", name: "Türkiye" },
  { code: "7", name: "Kazakhstan / Russia" }, { code: "380", name: "Ukraine" }, { code: "972", name: "Israel" }, { code: "971", name: "United Arab Emirates" },
  { code: "966", name: "Saudi Arabia" }, { code: "974", name: "Qatar" }, { code: "20", name: "Egypt" }, { code: "212", name: "Morocco" },
  { code: "234", name: "Nigeria" }, { code: "233", name: "Ghana" }, { code: "254", name: "Kenya" }, { code: "250", name: "Rwanda" },
  { code: "256", name: "Uganda" }, { code: "255", name: "Tanzania" }, { code: "251", name: "Ethiopia" }, { code: "27", name: "South Africa" },
  { code: "221", name: "Senegal" }, { code: "225", name: "Côte d’Ivoire" }, { code: "237", name: "Cameroon" }, { code: "260", name: "Zambia" },
  { code: "263", name: "Zimbabwe" }, { code: "91", name: "India" }, { code: "92", name: "Pakistan" }, { code: "880", name: "Bangladesh" },
  { code: "94", name: "Sri Lanka" }, { code: "86", name: "China" }, { code: "852", name: "Hong Kong" }, { code: "886", name: "Taiwan" },
  { code: "81", name: "Japan" }, { code: "82", name: "South Korea" }, { code: "65", name: "Singapore" }, { code: "60", name: "Malaysia" },
  { code: "62", name: "Indonesia" }, { code: "63", name: "Philippines" }, { code: "66", name: "Thailand" }, { code: "84", name: "Vietnam" },
  { code: "61", name: "Australia" }, { code: "64", name: "New Zealand" }, { code: "52", name: "Mexico" }, { code: "55", name: "Brazil" },
  { code: "54", name: "Argentina" }, { code: "56", name: "Chile" }, { code: "57", name: "Colombia" }, { code: "51", name: "Peru" },
]

/** `+<code><digits>` (E.164), or "" when no number was typed. */
export function toE164(code: string, number: string): string {
  const digits = number.replace(/\D/g, "").replace(/^0+/, "")
  return digits ? `+${code}${digits}` : ""
}

/** Split a stored E.164 number back into the longest matching calling code and the rest. */
export function fromE164(phone: string): { code: string; number: string } {
  const d = phone.replace(/^\+/, "")
  const hit = [...DIAL_CODES].sort((a, b) => b.code.length - a.code.length).find((c) => d.startsWith(c.code))
  return hit ? { code: hit.code, number: d.slice(hit.code.length) } : { code: "1", number: d }
}

export const PROVIDER_LABELS: Record<string, string> = {
  google: "Google Workspace", microsoft: "Microsoft 365", zoho: "Zoho Mail", other: "Another provider", none: "No email yet",
}
export const SIZE_LABELS: Record<string, string> = {
  "1-9": "1–9 people", "10-49": "10–49 people", "50-249": "50–249 people", "250-999": "250–999 people", "1000+": "1,000 or more",
}

/** "acme-tools.co.uk" → "Acme Tools" (what the server suggests too). */
export function nameFromDomain(domain: string): string {
  return (domain.split(".")[0] ?? "").split(/[-_]/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(" ")
}

const EMAIL = /^[a-z0-9._-]+@[a-z0-9.-]+\.[a-z0-9-]+$/

/**
 * People typed into the team step: one per line or separated by commas or spaces. A bare name like "ada"
 * becomes ada@<domain>. Returns the valid addresses (deduplicated) and what could not be read.
 */
export function parseTeam(raw: string, domain: string): { emails: string[]; invalid: string[] } {
  const parts = raw.split(/[\s,;]+/).map((p) => p.trim().toLowerCase().replace(/^<|>$/g, "")).filter(Boolean)
  const emails: string[] = []
  const invalid: string[] = []
  for (const p of parts) {
    const e = p.includes("@") ? p : `${p}@${domain}`
    if (EMAIL.test(e) && !e.startsWith(".")) { if (!emails.includes(e)) emails.push(e) } else invalid.push(p)
  }
  return { emails, invalid }
}

/** Plain-language explanations behind "What is this?" for each DNS record group. */
export const RECORD_HELP: Record<string, { title: string; text: string }> = {
  verify: { title: "Proves the domain is yours", text: "A harmless note in your DNS that only someone who controls the domain can add. Nothing about your mail changes." },
  spf: { title: "Lets Compact send as your domain", text: "Tells other mail servers that Compact is allowed to send mail for your domain, so your messages don’t land in spam. If you already have an SPF record, edit it to this value instead of adding a second one." },
  dkim: { title: "Signs your outgoing mail", text: "A public key that lets receivers check each message really came from you and wasn’t changed on the way." },
  dmarc: { title: "Protects your domain from forgery", text: "Asks receivers to report mail that pretends to come from you. It starts in watch-only mode, so nothing is blocked." },
  mx: { title: "Where your mail is delivered", text: "Switching this moves your incoming mail to Compact. Don’t change it yet: your current email keeps working until you switch." },
  mta_sts: { title: "Encrypted delivery (optional)", text: "Asks other servers to always use encryption when they deliver to you." },
  tls_rpt: { title: "Delivery reports (optional)", text: "Other servers tell you when encrypted delivery to you failed." },
  autoconfig: { title: "Mail apps set themselves up (optional)", text: "Outlook, Apple Mail and Thunderbird find the right settings on their own." },
  srv: { title: "App discovery (optional)", text: "Helps mail and calendar apps find the right server." },
}

/** The server's draft steps include two sub-steps; the progress bar shows them under their parent step. */
export function barStep(step: string): SignupStep {
  if (step === "no_domain") return "company"
  if (step === "prove") return "verify"
  return (SIGNUP_STEPS.some((s) => s.id === step) ? step : "about") as SignupStep
}

/** What a person types as a domain → the bare name ("https://www.Acme.com/" → "acme.com"), as the server does. */
export function cleanDomainInput(raw: string): string {
  let d = raw.trim().toLowerCase().replace(/^https?:\/\//, "")
  d = d.split(/[/?#]/)[0]!.replace(/\.+$/, "")
  return d.startsWith("www.") ? d.slice(4) : d
}

/** A mailbox name from a person's name ("Grace Uwase" → "grace"), as the server suggests. */
export function localFromName(name: string): string {
  const s = (name.trim().split(/\s+/)[0] ?? "").toLowerCase().replace(/[^a-z0-9]/g, "")
  return s || "owner"
}
