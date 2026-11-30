// /legal/terms and /legal/privacy: placeholder drafts the founder replaces before launch. They say so plainly.
import { AuthLayout } from "./AuthLayout"

const VERSION = "2026-12-01-draft"

const TERMS = [
  ["Who these terms are between", "These terms are between Fllare and the company that creates a workspace (“you”). The person who signs up confirms they may accept them for that company."],
  ["Your workspace", "You are responsible for the people you add, the domains you connect and how your workspace is used. Keep your owner and admin accounts secure."],
  ["Acceptable use", "Don’t use Fllare to send spam, phishing or malware, or to break the law. We may suspend a workspace that harms others or the service."],
  ["Your data", "Your mail, files and calendars belong to you. We process them only to run the service, as described in the Privacy Policy."],
  ["Changes and ending", "We’ll tell workspace owners before terms change. You can stop using Fllare and export your data at any time."],
]

const PRIVACY = [
  ["What we collect", "Account details you give us at signup (name, work email, job title, optional phone number, company details), the content of your workspace, and sign-in records used for security."],
  ["How we use it", "To run and secure your workspace, to contact the owner about the account, and to meet legal obligations. We don’t sell personal data and don’t show ads."],
  ["Who can see it", "People and admins in your workspace, according to the permissions you set, and Fllare staff only when needed to operate or support the service."],
  ["How long we keep it", "For as long as your workspace exists, then for a short period to allow recovery, after which it is deleted."],
  ["Your choices", "You can correct or export your details and ask for deletion by contacting your workspace owner or Fllare support."],
]

export function LegalPage({ theme, onToggleTheme, kind }: { theme: string; onToggleTheme: () => void; kind: "terms" | "privacy" }) {
  const title = kind === "terms" ? "Terms of Service" : "Privacy Policy"
  const sections = kind === "terms" ? TERMS : PRIVACY
  return (
    <AuthLayout theme={theme} onToggleTheme={onToggleTheme} wide>
      <article className="flex flex-col gap-6" data-legal={kind}>
        <p role="note" className="rounded-lg border px-3 py-2.5 text-sm" data-legal-draft>
          <b className="font-medium">Draft.</b> This is placeholder text for review and will be replaced by the final version before launch. Version {VERSION}.
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {sections.map(([h, p]) => (
          <section key={h} className="flex flex-col gap-1.5">
            <h2 className="text-base font-medium">{h}</h2>
            <p className="text-sm text-muted-foreground">{p}</p>
          </section>
        ))}
        <a href={kind === "terms" ? "/legal/privacy" : "/legal/terms"} className="text-sm text-brand underline underline-offset-4">{kind === "terms" ? "Read the Privacy Policy" : "Read the Terms of Service"}</a>
      </article>
    </AuthLayout>
  )
}
