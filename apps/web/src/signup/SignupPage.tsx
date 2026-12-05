// Create a workspace: a business signup in five validated, resumable steps (about you, your company, verify
// your email, secure your account, review). The server keeps the draft; this browser keeps only its token, and
// an emailed resume link (#resume=…) continues it anywhere. The contact address can be any address the person
// reads; "Your company domain" decides the workspace's domain: a) a domain with email on it, b) a domain without
// email yet (proven later by DNS, the workspace starts pending), c) no domain yet (guidance, saved for later).
import { ArrowLeft, Check, ExternalLink, Globe, Loader2, Lock, Mail, RotateCw, ShieldCheck } from "lucide-react"
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react"

import { APP_PATH } from "@/appPath"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { CodeInput, QrCode, RecoveryCodes, groupSecret } from "@/settings/TwoStep"
import type { Session } from "@/jmap"
import { CopyButton, Mono } from "@/admin/ui"
import { ApiError, signup, signupToken, type Company, type DomainChoice, type Draft, type SignupConfig } from "./api"
import { AuthHeading, AuthLayout, StepBar, StepList } from "./AuthLayout"
import { CodeIllustration, DeskIllustration, DomainIllustration, KeyIllustration } from "@/assets/auth/illustrations"
import { StuckHelper } from "@/help/StuckHelper"
import { useStuckDetector, type StuckDetector } from "@/help/useStuckDetector"
import { aboutHelp, companyHelp, noDomainHelp, proveHelp, reviewHelp, secureHelp, verifyHelp } from "@/help/content"
import { AssistantRoot } from "@/support/Assistant"
import { AssistantLauncher } from "@/support/Launcher"
import { DIAL_CODES, PROVIDER_LABELS, SIGNUP_STEPS, SIZE_LABELS, barStep, cleanDomainInput, fromE164, passwordStrength, toE164, type SignupStep } from "./model"

interface Props { theme: string; onToggleTheme: () => void; onCreated: (s: Session) => void }

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")
const codeOf = (e: unknown) => (e instanceof ApiError ? e.code ?? "" : "")

export function SignupPage({ theme, onToggleTheme, onCreated }: Props) {
  const [config, setConfig] = useState<SignupConfig | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  // The server's step ("no_domain" and "prove" are sub-steps of company and verify), or a step the person went back to.
  const [step, setStep] = useState<SignupStep | "no_domain" | "prove">("about")
  const [loading, setLoading] = useState(true)
  const [fatal, setFatal] = useState<string | null>(null)
  // Step 4 → 5: the password stays in memory only, never in storage.
  const [password, setPassword] = useState("")
  const [accepted, setAccepted] = useState(false)

  useEffect(() => {
    let live = true
    signup.config().then((c) => { if (live) setConfig(c) }).catch((e) => setFatal(errText(e)))
    const resume = new URLSearchParams(window.location.hash.slice(1)).get("resume")
    if (resume) {
      // A link from "Email me a link to continue": a fresh token for this browser.
      history.replaceState(null, "", "/signup")
      signup.resume(resume)
        .then((r) => { if (!live) return; signupToken.set(r.token); setDraft(r.draft); setStep(r.draft.step) })
        .catch((e) => live && setFatal(errText(e)))
        .finally(() => live && setLoading(false))
    } else if (signupToken.get()) {
      signup.draft()
        .then((d) => { if (!live) return; setDraft(d); setStep(d.step) })
        .catch(() => signupToken.clear())
        .finally(() => live && setLoading(false))
    } else setLoading(false)
    return () => { live = false }
  }, [])

  const startOver = () => { signupToken.clear(); setDraft(null); setPassword(""); setAccepted(false); setStep("about") }
  const bar = barStep(step)
  const doneUpTo = (id: string) => SIGNUP_STEPS.findIndex((s) => s.id === id) < SIGNUP_STEPS.findIndex((s) => s.id === bar)
  const after = (d: Draft) => { setDraft(d); setStep(d.step) }

  // One detector for the whole flow, so it also notices going back and forth between steps.
  const stuck = useStuckDetector(`signup-${step}`, { idleMs: step === "prove" ? 180_000 : 50_000, enabled: config?.mode !== "closed" })
  const art = bar === "company" ? <DomainIllustration /> : bar === "verify" ? <CodeIllustration /> : bar === "secure" ? <KeyIllustration /> : <DeskIllustration />
  const side = (
    <StepList steps={SIGNUP_STEP_HINTS} current={bar} done={doneUpTo} title="Create your Compact workspace"
      intro="Business email, calendar and files on your own domain. It takes about five minutes, and you can stop and come back.">
      <div className={cn("text-foreground", bar === "about" || bar === "review" ? "w-full max-w-[340px]" : "w-[180px]")} aria-hidden="true" data-signup-art={bar}>{art}</div>
    </StepList>
  )

  let body: ReactNode
  if (loading || (!config && !fatal)) body = <div className="flex justify-center py-20"><Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
  else if (fatal || !config) body = <p role="alert" className="rounded-lg border border-destructive/40 px-3 py-2.5 text-sm text-destructive">{fatal}</p>
  else if (config.mode === "closed") body = <Closed />
  else if (step === "about") body = <AboutStep stuck={stuck} config={config} draft={draft} onDone={after} onStartOver={startOver} />
  else if (step === "company" && draft) body = <CompanyStep stuck={stuck} config={config} draft={draft} onBack={() => setStep("about")} onDone={after} />
  else if (step === "no_domain" && draft) body = <NoDomainStep stuck={stuck} config={config} draft={draft} onBack={() => setStep("company")} />
  else if (step === "verify" && draft) body = <VerifyStep stuck={stuck} key={draft.verified ? "work" : "contact"} draft={draft} onBack={() => setStep("company")} onStartOver={startOver} onDone={after} />
  else if (step === "prove" && draft) body = <ProveStep stuck={stuck} draft={draft} onBack={() => setStep("company")} onDone={after} />
  else if (step === "secure" && draft) body = <SecureStep stuck={stuck} draft={draft} config={config} password={password} setPassword={setPassword} accepted={accepted} setAccepted={setAccepted} onDraft={setDraft} onBack={() => setStep("company")} onDone={() => setStep("review")} />
  else if (step === "review" && draft) body = <ReviewStep stuck={stuck} draft={draft} password={password} onEdit={setStep} onCreated={(s) => { signupToken.clear(); onCreated(s) }} />
  else body = <AboutStep stuck={stuck} config={config} draft={null} onDone={(d) => { setDraft(d); setStep("company") }} onStartOver={startOver} />

  return (
    <AssistantRoot who="visitor" surface="signup" step={step}>
    <AuthLayout theme={theme} onToggleTheme={onToggleTheme} side={side} wide assist={<AssistantLauncher />}
      topRight={<span className="text-sm text-muted-foreground" data-signin-link><span className="max-sm:sr-only">Have an account? </span><a href={APP_PATH} className="font-medium text-brand underline-offset-4 hover:underline">Sign in</a></span>}>
      <div className="flex flex-col gap-8" data-signup data-step={step}>
        {config?.mode !== "closed" && <StepBar steps={SIGNUP_STEPS} current={bar} />}
        {body}
      </div>
    </AuthLayout>
    </AssistantRoot>
  )
}

function Heading({ title, text }: { title: string; text?: ReactNode }) {
  return <AuthHeading title={title} text={text} />
}

/** The side panel's step list, with one line on what each step is for. */
const SIGNUP_STEP_HINTS = SIGNUP_STEPS.map((s) => ({ ...s, hint: {
  about: "Who’s setting up the workspace.",
  company: "Your company and its domain.",
  verify: "A 6-digit code proves the address is yours.",
  secure: "Your password, and two-step sign-in if you like.",
  review: "Check everything, then create.",
}[s.id] }))

function Closed() {
  return (
    <div className="flex flex-col gap-6" data-signup-closed>
      <Heading title="Signups are paused" text="New workspaces can’t be created here right now. If your company already uses Compact, ask your admin for an invitation." />
      <Button asChild variant="outline" className="h-10 self-start"><a href={APP_PATH}>Back to sign in</a></Button>
    </div>
  )
}

function Actions({ busy, label, onBack, disabled }: { busy: boolean; label: string; onBack?: () => void; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      {onBack && <Button type="button" variant="ghost" className="h-10" onClick={onBack} disabled={busy}><ArrowLeft /> Back</Button>}
      <Button type="submit" size="lg" className="ms-auto h-10 min-w-36" disabled={busy || disabled}>
        {busy && <Loader2 className="animate-spin" aria-hidden="true" />}{label}
      </Button>
    </div>
  )
}

/* ---------------- 1. About you ---------------- */

const EMAIL_CODES = ["domain_taken", "domain_pending", "invalid_email"]

function AboutStep({ stuck, config, draft, onDone, onStartOver }: { stuck: StuckDetector; config: SignupConfig; draft: Draft | null; onDone: (d: Draft) => void; onStartOver: () => void }) {
  const initialPhone = fromE164(draft?.about.phone ?? "")
  const [name, setName] = useState(draft?.about.name ?? "")
  const [email, setEmail] = useState(draft?.email ?? "")
  const [title, setTitle] = useState(draft?.about.title ?? "")
  const [dial, setDial] = useState(draft?.about.phone ? initialPhone.code : "1")
  const [phone, setPhone] = useState(draft?.about.phone ? initialPhone.number : "")
  const [invite, setInvite] = useState("")
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!name.trim()) local.name = "Enter your full name."
    if (!draft && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) local.email = "Enter an email address you can read now."
    if (!title.trim()) local.title = "Enter your job title or role."
    if (config.inviteRequired && !draft && !invite.trim()) local.invite = "Enter the invite code you were given."
    setErrors(local)
    Object.keys(local).forEach((f) => stuck.reportError(f))
    if (Object.keys(local).length) return
    setBusy(true)
    try {
      const about = { name: name.trim(), title: title.trim(), phone: toE164(dial, phone) }
      if (draft) onDone(await signup.about(about))
      else {
        const r = await signup.start({ ...about, email: email.trim(), ...(config.inviteRequired ? { inviteCode: invite.trim() } : {}) })
        signupToken.set(r.token)
        onDone(r.draft)
      }
    } catch (x) {
      const c = codeOf(x)
      const field = EMAIL_CODES.includes(c) ? "email" : c === "name_required" ? "name" : c === "title_required" ? "title" : c === "invalid_phone" ? "phone" : c.startsWith("invite") || c === "invalid_invite" ? "invite" : "form"
      setErrors({ [field]: errText(x) })
      stuck.reportError(field)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="about">
      <StuckHelper detector={stuck} hints={aboutHelp()} />
      <Heading title="Tell us about you" text="You’ll own your company’s workspace: you can add admins and your team later." />
      <FieldGroup>
        <Field data-invalid={errors.name ? true : undefined}>
          <FieldLabel htmlFor="su-name">Full name</FieldLabel>
          <Input id="su-name" autoComplete="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-invalid={errors.name ? true : undefined} className="h-10" />
          {errors.name && <FieldError>{errors.name}</FieldError>}
        </Field>
        <Field data-invalid={errors.email ? true : undefined}>
          <FieldLabel htmlFor="su-email">Your email</FieldLabel>
          <Input id="su-email" type="email" inputMode="email" autoComplete="email" spellCheck={false} placeholder="you@example.com"
            value={email} onChange={(e) => setEmail(e.target.value)} readOnly={Boolean(draft)} aria-invalid={errors.email ? true : undefined} className="h-10" />
          {draft ? (
            <FieldDescription>We send codes here, and it stays your recovery address. <button type="button" onClick={onStartOver} className="underline underline-offset-4 hover:text-foreground">Use a different email</button></FieldDescription>
          ) : (
            <FieldDescription>Any address you can read now: a work address, or a personal one like Gmail or Outlook. We send your code here, and it stays your recovery address. Your company’s domain comes next.</FieldDescription>
          )}
          {errors.email && <FieldError data-email-error>{errors.email}</FieldError>}
        </Field>
        <Field data-invalid={errors.title ? true : undefined}>
          <FieldLabel htmlFor="su-title">Job title or role</FieldLabel>
          <Input id="su-title" autoComplete="organization-title" placeholder="Founder, Head of IT, Office manager…" value={title} onChange={(e) => setTitle(e.target.value)} aria-invalid={errors.title ? true : undefined} className="h-10" />
          {errors.title && <FieldError>{errors.title}</FieldError>}
        </Field>
        <Field data-invalid={errors.phone ? true : undefined}>
          <FieldLabel htmlFor="su-phone">Phone <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
          <div className="flex gap-2">
            <Select value={dial} onValueChange={setDial}>
              <SelectTrigger aria-label="Country calling code" className="h-10 w-24 shrink-0 [&_[data-dial-name]]:hidden" data-dial-code><SelectValue /></SelectTrigger>
              <SelectContent className="max-h-72">
                {DIAL_CODES.map((c) => <SelectItem key={`${c.code}-${c.name}`} value={c.code} textValue={`+${c.code} ${c.name}`}><span className="font-mono">+{c.code}</span> <span className="text-muted-foreground" data-dial-name>{c.name}</span></SelectItem>)}
              </SelectContent>
            </Select>
            <Input id="su-phone" type="tel" inputMode="tel" autoComplete="tel-national" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={errors.phone ? true : undefined} className="h-10" />
          </div>
          <FieldDescription>Only for account recovery and support. We don’t send texts.</FieldDescription>
          {errors.phone && <FieldError>{errors.phone}</FieldError>}
        </Field>
        {config.inviteRequired && !draft && (
          <Field data-invalid={errors.invite ? true : undefined}>
            <FieldLabel htmlFor="su-invite">Invite code</FieldLabel>
            <Input id="su-invite" autoComplete="off" spellCheck={false} placeholder="ABCD-EFGH-JKLM" value={invite} onChange={(e) => setInvite(e.target.value)} className="h-10 font-mono uppercase" />
            <FieldDescription>Compact is opening to new companies gradually. Your code came from the Compact team.</FieldDescription>
            {errors.invite && <FieldError>{errors.invite}</FieldError>}
          </Field>
        )}
        {errors.form && <FieldError role="alert">{errors.form}</FieldError>}
      </FieldGroup>
      <Actions busy={busy} label="Continue" />
    </form>
  )
}

/* ---------------- 2. Your company ---------------- */

function CompanyStep({ stuck, config, draft, onBack, onDone }: { stuck: StuckDetector; config: SignupConfig; draft: Draft; onBack: () => void; onDone: (d: Draft) => void }) {
  const c = draft.company
  const [form, setForm] = useState<Company>({
    companyName: c?.companyName ?? draft.suggested.workspaceName, website: c?.website ?? draft.suggested.website,
    size: c?.size ?? "", industry: c?.industry ?? "", currentProvider: c?.currentProvider ?? "", plannedMailboxes: c?.plannedMailboxes ?? 0, country: c?.country ?? "",
  })
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof Company>(k: K, v: Company[K]) => setForm((f) => ({ ...f, [k]: v }))
  // "Your company domain": a) domain and email on it, b) domain without email yet, c) no domain yet.
  const [choice, setChoice] = useState<DomainChoice | "">(draft.domainChoice ?? "")
  const [workEmail, setWorkEmail] = useState(draft.workEmail ?? (draft.suggested.domain ? draft.contact : ""))
  const [domain, setDomain] = useState(draft.domainChoice === "no_email" ? draft.domain : draft.suggested.domain)
  const [localPart, setLocalPart] = useState(draft.localPart ?? draft.suggested.localPart)
  const typedDomain = cleanDomainInput(domain)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!form.companyName.trim()) local.companyName = "Enter your company’s name."
    if (!form.size) local.size = "Choose your company’s size."
    if (!form.industry) local.industry = "Choose an industry."
    if (!form.currentProvider) local.currentProvider = "Tell us where your email is today."
    if (!(form.plannedMailboxes >= 1)) local.plannedMailboxes = "Enter how many mailboxes you plan to create (at least 1)."
    if (!choice) local.choice = "Tell us about your company’s domain."
    if (choice === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail.trim())) local.workEmail = "Enter your work email, like you@yourcompany.com."
    if (choice === "no_email" && !typedDomain.includes(".")) local.domain = "Enter your domain, like yourcompany.com."
    if (choice === "no_email" && !localPart.trim()) local.localPart = "Choose the name before the @."
    setErrors(local)
    Object.keys(local).forEach((f) => stuck.reportError(f))
    if (Object.keys(local).length || !choice) return
    setBusy(true)
    try {
      await signup.company({ ...form, companyName: form.companyName.trim(), website: form.website.trim() })
      onDone(await signup.domain(choice === "email" ? { choice, workEmail: workEmail.trim() } : choice === "no_email" ? { choice, domain: typedDomain, localPart: localPart.trim().toLowerCase() } : { choice }))
    } catch (x) {
      const code = codeOf(x)
      const domainField = choice === "email" ? "workEmail" : "domain"
      const field = code === "company_required" ? "companyName" : code === "invalid_website" ? "website" : code === "size_required" ? "size" : code === "industry_required" ? "industry" : code === "provider_required" ? "currentProvider" : code === "invalid_mailboxes" ? "plannedMailboxes"
        : ["invalid_local_part", "reserved_local_part"].includes(code) ? (choice === "email" ? "workEmail" : "localPart") : ["free_mail", "invalid_work_email", "invalid_domain", "domain_taken"].includes(code) ? domainField : code === "choice_required" ? "choice" : "form"
      setErrors({ [field]: errText(x) }); stuck.reportError(field); setBusy(false)
    }
  }
  const option = (value: DomainChoice, title: string, text: string) => (
    <label className={cn("flex cursor-pointer items-start gap-3 rounded-md border px-3 py-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", choice === value && "border-brand bg-brand-tint")} data-domain-choice={value}>
      <RadioGroupItem value={value} className="mt-0.5" />
      <span className="flex flex-col gap-0.5"><span className="font-medium">{title}</span><span className="text-muted-foreground">{text}</span></span>
    </label>
  )

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="company">
      <StuckHelper detector={stuck} hints={companyHelp({ onPickNoDomain: () => setChoice("none"), onPickNoEmail: () => { setChoice("no_email"); setErrors((x) => ({ ...x, workEmail: "" })) } })} />
      <Heading title="About your company" text="This shapes your workspace and the setup steps that follow. You can change it later in Admin." />
      <FieldGroup>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field data-invalid={errors.companyName ? true : undefined}>
            <FieldLabel htmlFor="co-name">Company or legal name</FieldLabel>
            <Input id="co-name" autoComplete="organization" value={form.companyName} onChange={(e) => set("companyName", e.target.value)} className="h-10" />
            {errors.companyName && <FieldError>{errors.companyName}</FieldError>}
          </Field>
          <Field data-invalid={errors.website ? true : undefined}>
            <FieldLabel htmlFor="co-web">Website</FieldLabel>
            <Input id="co-web" inputMode="url" spellCheck={false} value={form.website} onChange={(e) => set("website", e.target.value)} className="h-10" />
            {errors.website && <FieldError>{errors.website}</FieldError>}
          </Field>
        </div>
        <FieldSet data-invalid={errors.size ? true : undefined}>
          <FieldLegend variant="label">Company size</FieldLegend>
          <RadioGroup value={form.size} onValueChange={(v) => set("size", v)} className="grid grid-cols-2 gap-2 sm:grid-cols-5" aria-label="Company size">
            {config.sizes.map((s) => (
              <label key={s} className={cn("flex h-10 cursor-pointer items-center justify-center gap-2 rounded-md border px-2 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", form.size === s && "border-brand bg-brand-tint text-foreground")}>
                <RadioGroupItem value={s} className="sr-only" />{s === "1000+" ? "1,000+" : s.replace("-", "–")}
              </label>
            ))}
          </RadioGroup>
          {errors.size && <FieldError>{errors.size}</FieldError>}
        </FieldSet>
        <div className="grid gap-6 sm:grid-cols-2">
          <Field data-invalid={errors.industry ? true : undefined}>
            <FieldLabel htmlFor="co-industry">Industry</FieldLabel>
            <Select value={form.industry} onValueChange={(v) => set("industry", v)}>
              <SelectTrigger id="co-industry" className="h-10 w-full"><SelectValue placeholder="Choose one" /></SelectTrigger>
              <SelectContent>{config.industries.map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
            </Select>
            {errors.industry && <FieldError>{errors.industry}</FieldError>}
          </Field>
          <Field data-invalid={errors.plannedMailboxes ? true : undefined}>
            <FieldLabel htmlFor="co-boxes">Mailboxes you plan to create</FieldLabel>
            <Input id="co-boxes" type="number" min={1} inputMode="numeric" value={form.plannedMailboxes || ""} onChange={(e) => set("plannedMailboxes", Number(e.target.value))} className="h-10" />
            {errors.plannedMailboxes && <FieldError>{errors.plannedMailboxes}</FieldError>}
          </Field>
        </div>
        <FieldSet data-invalid={errors.currentProvider ? true : undefined}>
          <FieldLegend variant="label">Where is your email today?</FieldLegend>
          <FieldDescription>We use this to tailor the step that copies your existing mail.</FieldDescription>
          <RadioGroup value={form.currentProvider} onValueChange={(v) => set("currentProvider", v)} className="grid gap-2 sm:grid-cols-2" aria-label="Current email provider">
            {config.providers.map((p) => (
              <label key={p} className={cn("flex h-10 cursor-pointer items-center gap-2.5 rounded-md border px-3 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", form.currentProvider === p && "border-brand bg-brand-tint")}>
                <RadioGroupItem value={p} />{PROVIDER_LABELS[p] ?? p}
              </label>
            ))}
          </RadioGroup>
          {errors.currentProvider && <FieldError>{errors.currentProvider}</FieldError>}
        </FieldSet>
        <FieldSet data-invalid={errors.choice ? true : undefined} data-domain-question>
          <FieldLegend variant="label">Your company domain</FieldLegend>
          <FieldDescription>Compact runs your email on your company’s own domain, like yourcompany.com.</FieldDescription>
          <RadioGroup value={choice} onValueChange={(v) => setChoice(v as DomainChoice)} className="grid gap-2" aria-label="Your company domain">
            {option("email", "I have a domain and email on it", "You already get email at your company’s address. We send it a code to prove the domain is yours.")}
            {option("no_email", "I have a domain but no email yet", "You own a domain but nobody has an address on it yet. You prove it with a DNS record after signing up.")}
            {option("none", "I don’t have a domain yet", "We explain how to get one, and save your progress so you can come back.")}
          </RadioGroup>
          {errors.choice && <FieldError>{errors.choice}</FieldError>}
        </FieldSet>
        {choice === "email" && (
          <Field data-invalid={errors.workEmail ? true : undefined}>
            <FieldLabel htmlFor="co-work">Your work email</FieldLabel>
            <Input id="co-work" type="email" inputMode="email" autoComplete="email" spellCheck={false} placeholder="you@yourcompany.com" value={workEmail} onChange={(e) => { setWorkEmail(e.target.value); setErrors((x) => ({ ...x, workEmail: "" })) }} className="h-10" />
            <FieldDescription>{workEmail.trim().toLowerCase() === draft.contact ? "The code you get next proves both your email and the domain." : "Its domain becomes your workspace’s domain, and this becomes your Compact address. We send it its own code."}</FieldDescription>
            {errors.workEmail && <FieldError data-domain-error>{errors.workEmail}</FieldError>}
          </Field>
        )}
        {choice === "no_email" && (
          <div className="grid gap-6 sm:grid-cols-2">
            <Field data-invalid={errors.domain ? true : undefined}>
              <FieldLabel htmlFor="co-domain">Your domain</FieldLabel>
              <Input id="co-domain" inputMode="url" spellCheck={false} placeholder="yourcompany.com" value={domain} onChange={(e) => { setDomain(e.target.value); setErrors((x) => ({ ...x, domain: "" })) }} className="h-10" />
              {errors.domain && <FieldError data-domain-error>{errors.domain}</FieldError>}
            </Field>
            <Field data-invalid={errors.localPart ? true : undefined}>
              <FieldLabel htmlFor="co-local">Your Compact address</FieldLabel>
              <div className="flex h-10 items-center rounded-md border focus-within:ring-2 focus-within:ring-ring">
                <input id="co-local" spellCheck={false} autoComplete="off" value={localPart} onChange={(e) => { setLocalPart(e.target.value); setErrors((x) => ({ ...x, localPart: "" })) }} className="h-full min-w-0 flex-1 rounded-s-md rounded-e-none border-0 bg-transparent px-3 py-0 text-sm outline-none focus:border-0 focus-visible:outline-none" aria-describedby="co-local-domain" />
                <span id="co-local-domain" className="max-w-[55%] truncate border-s px-3 font-mono text-xs text-muted-foreground">@{typedDomain || "yourcompany.com"}</span>
              </div>
              {errors.localPart && <FieldError>{errors.localPart}</FieldError>}
            </Field>
            <p className="text-sm text-muted-foreground sm:col-span-2" data-pending-note>Your workspace is ready as soon as you sign up, and you can use it right away. Until you add one DNS record that proves the domain is yours, inviting your team and sending mail outside Compact stay locked. You have {draft.claimDays} days.</p>
          </div>
        )}
        {errors.form && <FieldError role="alert">{errors.form}</FieldError>}
      </FieldGroup>
      <Actions busy={busy} label="Continue" onBack={onBack} />
    </form>
  )
}

/* ---------------- 3. Verify your email ---------------- */

function VerifyStep({ stuck, draft, onBack, onStartOver, onDone }: { stuck: StuckDetector; draft: Draft; onBack: () => void; onStartOver: () => void; onDone: (d: Draft) => void }) {
  // First the contact address; then, for a work address that is not the contact address, the work address.
  const target: "contact" | "work" = draft.verified ? "work" : "contact"
  const to = target === "work" ? draft.workEmail ?? "" : draft.contact
  const alreadySent = target === "work" ? draft.work.codeSent : draft.codeSent
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [wait, setWait] = useState(target === "work" ? draft.work.resendIn : draft.resendIn)
  const [sent, setSent] = useState(alreadySent)

  const send = async () => {
    setSending(true); setError(null)
    try {
      const d = await signup.sendCode(target)
      setSent(true); setWait(target === "work" ? d.work.resendIn : d.resendIn); setInfo(d.delivery === "logged" ? "Development server: the code is in the gateway log." : null)
      stuck.reportProgress()
    } catch (x) { setError(errText(x)) } finally { setSending(false) }
  }
  // The first code goes out as soon as this step opens.
  useEffect(() => { if (!alreadySent) void send() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (code.length !== 6) { setError("Enter the 6-digit code."); stuck.reportError("code"); return }
    setBusy(true); setError(null)
    try { onDone(await signup.verify(code, target)) } catch (x) { setError(errText(x)); stuck.reportError("code"); setBusy(false) }
  }
  // Can't get mail at the work address? Prove the domain with a DNS record instead (path b with the same name).
  const useDns = async () => {
    setBusy(true); setError(null)
    const [local, domain] = (draft.workEmail ?? "").split("@")
    try { onDone(await signup.domain({ choice: "no_email", domain, localPart: local })) } catch (x) { setError(errText(x)); setBusy(false) }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="verify" data-verify-target={target}>
      <StuckHelper detector={stuck} hints={verifyHelp({ to, resendIn: wait, onResend: () => void send(), ...(target === "work" ? { onUseDns: () => void useDns() } : { onStartOver }) })} />
      <Heading title={target === "work" ? "Confirm your work address" : "Check your inbox"} text={target === "work"
        ? <>Your email is confirmed. Now we {sent ? "sent" : "are sending"} a code to <b className="font-medium text-foreground">{to}</b>. It proves {draft.domain} is your company’s domain. Your current email keeps working as it is.</>
        : <>We {sent ? "sent" : "are sending"} a 6-digit code to <b className="font-medium text-foreground">{to}</b>. It proves this address is yours.{draft.mailbox === to ? " It also proves your company’s domain." : ""}</>} />
      <div className="flex items-start gap-3 rounded-lg border px-4 py-3 text-sm">
        <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="text-muted-foreground">The email comes from Compact. It can take a minute; check spam if you don’t see it. The code works for 10 minutes.</span>
      </div>
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor="su-code">Confirmation code</FieldLabel>
        <CodeInput id="su-code" value={code} onChange={setCode} autoFocus />
        {info && <FieldDescription data-dev-code-note>{info}</FieldDescription>}
        {error && <FieldError role="alert">{error}</FieldError>}
      </Field>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <button type="button" onClick={() => void send()} disabled={sending || wait > 0} className="underline-offset-4 enabled:hover:text-foreground enabled:hover:underline disabled:opacity-60" data-resend>
          {sending ? "Sending…" : wait > 0 ? `Send a new code in ${wait}s` : "Send a new code"}
        </button>
        {target === "work"
          ? <button type="button" onClick={() => void useDns()} className="underline-offset-4 hover:text-foreground hover:underline" data-use-dns>Can’t get mail there? Prove the domain with a DNS record instead</button>
          : <button type="button" onClick={onStartOver} className="underline-offset-4 hover:text-foreground hover:underline">Wrong address? Start again</button>}
      </div>
      <Actions busy={busy} label="Verify" onBack={onBack} disabled={code.length !== 6} />
    </form>
  )
}

/* ---------------- 2b. No domain yet ---------------- */

function NoDomainStep({ stuck, config, draft, onBack }: { stuck: StuckDetector; config: SignupConfig; draft: Draft; onBack: () => void }) {
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState<{ to: string; logged: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const emailLink = async () => {
    setSending(true); setError(null)
    try { const r = await signup.resumeLink(); setSent({ to: r.sentTo, logged: r.delivery === "logged" }); stuck.reportProgress() } catch (x) { setError(errText(x)) } finally { setSending(false) }
  }
  return (
    <div className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="no_domain">
      {!sent && <StuckHelper detector={stuck} hints={noDomainHelp({ onEmailLink: () => void emailLink() })} />}
      <Heading title="First, get a domain" text="Your company’s email will live on its own domain, like yourcompany.com. It takes a few minutes to get one, and your progress here is saved." />
      <section className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
        <h2 className="flex items-center gap-2 font-medium"><Globe className="size-4" aria-hidden="true" /> What a domain is</h2>
        <p className="text-muted-foreground">A domain is your company’s name on the internet. You rent it yearly from a registrar, usually for a modest fee. Once you have it, Compact gives everyone an address on it (you@yourcompany.com), and your website can use it too.</p>
        <ol className="flex flex-col gap-2 text-muted-foreground">
          <li className="flex gap-3"><span className="font-mono">1</span><span>Choose a name that’s short and easy to spell. Most registrars show at once whether it’s free.</span></li>
          <li className="flex gap-3"><span className="font-mono">2</span><span>Register it in your company’s name, with an address you’ll keep reading. Turn on automatic renewal so it never lapses.</span></li>
          <li className="flex gap-3"><span className="font-mono">3</span><span>Come back here and choose “I have a domain but no email yet”. We show you the one DNS record to add.</span></li>
        </ol>
      </section>
      <section className="flex flex-col gap-3" data-registrars>
        <h2 className="text-sm font-medium">Some well-known registrars</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {config.noDomain.registrars.map((r) => (
            <li key={r.name}><a href={r.url} target="_blank" rel="noreferrer" className="flex h-10 items-center justify-between rounded-md border px-3 text-sm hover:bg-muted/50">{r.name}<ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" /></a></li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Listed alphabetically. Compact has no arrangement with any of them; many countries also have their own registrars for local endings.</p>
      </section>
      <section className="flex flex-col gap-3 border-t pt-6">
        {sent ? (
          <p role="status" className="text-sm" data-resume-sent>We sent a link to <b className="font-medium">{sent.to}</b>. Open it on any device to continue where you left off; it works for 7 days.{sent.logged && <span className="block text-muted-foreground">Development server: the link is in the gateway log.</span>}</p>
        ) : (
          <p className="text-sm text-muted-foreground">We’ll keep your answers. Get a link at {draft.contact} to continue later, on any device.</p>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="ghost" className="h-10" onClick={onBack}><ArrowLeft /> I have a domain now</Button>
          <Button type="button" className="ms-auto h-10" onClick={() => void emailLink()} disabled={sending} data-resume-link>{sending ? <Loader2 className="animate-spin" /> : <Mail />} Email me a link to continue</Button>
        </div>
      </section>
    </div>
  )
}

/* ---------------- 3b. Prove a contested domain ---------------- */

function ProveStep({ stuck, draft, onBack, onDone }: { stuck: StuckDetector; draft: Draft; onBack: () => void; onDone: (d: Draft) => void }) {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const rec = draft.dnsRecord
  const check = async () => {
    setBusy(true); setError(null)
    try { const d = await signup.checkDomain(); setStatus(d.dnsStatus ?? null); if (d.step !== "prove") onDone(d) } catch (x) { setError(errText(x)) } finally { setBusy(false) }
  }
  const rel = rec ? rec.name.slice(0, -(draft.domain.length + 1)) : ""
  return (
    <div className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="prove">
      <StuckHelper detector={stuck} hints={proveHelp({ domain: draft.domain, onCheck: () => void check() })} />
      <Heading title={`Prove ${draft.domain} is yours`} text={<>Someone else has started a Compact workspace on {draft.domain} but hasn’t proven it. Whoever adds their record first gets the domain. Add this record where {draft.domain}’s DNS is managed, then check.</>} />
      {rec && (
        <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-lg border px-4 py-3 text-sm" data-prove-record>
          <dt className="text-muted-foreground">Type</dt><dd><Mono>{rec.type}</Mono></dd>
          <dt className="text-muted-foreground">Name</dt><dd className="flex items-start gap-1"><Mono className="break-all">{rel}</Mono><CopyButton text={rel} label="Copy record name" /></dd>
          <dt className="text-muted-foreground">Value</dt><dd className="flex items-start gap-1"><Mono className="break-all">{rec.value}</Mono><CopyButton text={rec.value} label="Copy record value" /></dd>
        </dl>
      )}
      <p className="text-sm text-muted-foreground" role="status" aria-live="polite" data-prove-status={status ?? ""}>
        {status === "missing" ? "Not found yet. DNS changes usually show up in 5–30 minutes." : status === "unknown" ? "The domain’s nameservers didn’t answer. Try again in a moment." : "We read the domain’s own nameservers, so a record counts as soon as they publish it."}
      </p>
      {error && <FieldError role="alert">{error}</FieldError>}
      <div className="flex items-center gap-3">
        <Button type="button" variant="ghost" className="h-10" onClick={onBack} disabled={busy}><ArrowLeft /> Back</Button>
        <Button type="button" size="lg" className="ms-auto h-10 min-w-36" onClick={() => void check()} disabled={busy} data-prove-check>{busy ? <Loader2 className="animate-spin" /> : <RotateCw />} Check now</Button>
      </div>
    </div>
  )
}

/* ---------------- 4. Secure your account ---------------- */

function SecureStep({ stuck, draft, config, password, setPassword, accepted, setAccepted, onDraft, onBack, onDone }: {
  stuck: StuckDetector; draft: Draft; config: SignupConfig; password: string; setPassword: (p: string) => void; accepted: boolean; setAccepted: (a: boolean) => void
  onDraft: (d: Draft) => void; onBack: () => void; onDone: () => void
}) {
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [termsError, setTermsError] = useState<string | null>(null)
  const mailbox = draft.mailbox ?? draft.contact
  const strength = useMemo(() => passwordStrength(password, mailbox, draft.minPasswordLength), [password, mailbox, draft.minPasswordLength])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(strength.ok ? null : strength.hint)
    setTermsError(accepted ? null : "Accept the Terms of Service and Privacy Policy to continue.")
    if (!strength.ok) stuck.reportError("password")
    if (!accepted) stuck.reportError("terms")
    if (!strength.ok || !accepted) return
    if (draft.twoFactor === "pending") { setError("Finish setting up two-step sign-in, or skip it."); return }
    onDone()
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="secure">
      <StuckHelper detector={stuck} hints={secureHelp({ minLength: draft.minPasswordLength })} />
      <Heading title="Secure your account" text={<>Choose the password for <b className="font-medium text-foreground">{mailbox}</b>, your Compact address.{mailbox !== draft.contact && <> You can also sign in with {draft.contact}.</>}</>} />
      <FieldGroup>
        <input type="email" name="username" autoComplete="username" value={mailbox} readOnly hidden />
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="su-password">Password</FieldLabel>
          <div className="relative">
            <Input id="su-password" type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-10 pe-16" aria-describedby="su-strength" />
            <Button type="button" variant="ghost" size="xs" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? "Hide password" : "Show password"} className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground">{show ? "Hide" : "Show"}</Button>
          </div>
          <div id="su-strength" className="flex flex-col gap-1.5" data-strength={strength.score} aria-live="polite">
            <div className="flex gap-1" aria-hidden="true">{[1, 2, 3, 4].map((i) => <span key={i} className={cn("h-1 flex-1 rounded-full", i <= strength.score ? (strength.ok ? "bg-foreground" : "bg-destructive") : "bg-border")} />)}</div>
            <span className="text-xs text-muted-foreground">{strength.label && <b className="font-medium text-foreground">{strength.label}. </b>}{strength.hint}</span>
          </div>
          {error && <FieldError role="alert">{error}</FieldError>}
        </Field>
      </FieldGroup>
      {config.twoFactorAvailable && <TwoStepCard draft={draft} onDraft={onDraft} />}
      <Field data-invalid={termsError ? true : undefined}>
        <label className="flex items-start gap-3 text-sm">
          <Checkbox checked={accepted} onCheckedChange={(c) => setAccepted(c === true)} className="mt-0.5" aria-label="I accept the Terms of Service and Privacy Policy" data-accept-terms />
          <span>I accept the <a href="/legal/terms" target="_blank" rel="noreferrer" className="text-brand underline underline-offset-4">Terms of Service</a> and the <a href="/legal/privacy" target="_blank" rel="noreferrer" className="text-brand underline underline-offset-4">Privacy Policy</a> on behalf of my company.</span>
        </label>
        {termsError && <FieldError>{termsError}</FieldError>}
      </Field>
      <Actions busy={false} label="Continue" onBack={onBack} />
    </form>
  )
}

function TwoStepCard({ draft, onDraft }: { draft: Draft; onDraft: (d: Draft) => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauth: string } | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(null); try { await f() } catch (x) { setError(errText(x)) } setBusy(false) }

  if (draft.twoFactor === "on" && !codes) {
    return (
      <div className="flex items-center gap-3 rounded-lg border px-4 py-3 text-sm" data-twofa="on">
        <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">Two-step sign-in is on.</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => void run(async () => onDraft(await signup.twoFactorRemove()))} disabled={busy}>Turn off</Button>
      </div>
    )
  }
  return (
    <section className="flex flex-col gap-4 rounded-lg border p-4" aria-label="Two-step sign-in" data-twofa={draft.twoFactor}>
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div className="flex flex-1 flex-col gap-1">
          <span className="text-sm font-medium">Two-step sign-in <span className="ms-1 rounded-sm bg-brand-tint px-1.5 py-0.5 text-xs font-medium text-brand">Recommended</span></span>
          <span className="text-sm text-muted-foreground">As the owner you can change everything in your workspace. A code from an authenticator app keeps your account safe even if your password leaks.</span>
        </div>
      </div>
      {codes ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">Save these recovery codes</p>
          <p className="text-sm text-muted-foreground">Each one works once if you lose your phone. Keep them somewhere safe, like a password manager.</p>
          <RecoveryCodes codes={codes} email={draft.mailbox ?? draft.contact} />
          <Button type="button" variant="outline" className="self-start" onClick={() => setCodes(null)} data-codes-saved><Check /> I’ve saved them</Button>
        </div>
      ) : setup ? (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <QrCode text={setup.otpauth} size={148} className="shrink-0 self-start rounded-md border bg-white p-1" />
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">Scan this with an authenticator app (Google Authenticator, 1Password, Microsoft Authenticator), or type the key:</p>
            <code className="font-mono text-xs break-all" data-twofa-secret={setup.secret}>{groupSecret(setup.secret)}</code>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor="su-totp">Code from the app</FieldLabel>
              <div className="flex gap-2">
                <CodeInput id="su-totp" value={code} onChange={setCode} />
                <Button type="button" onClick={() => void run(async () => { const r = await signup.twoFactorEnable(code); setCodes(r.recoveryCodes); onDraft(await signup.draft()) })} disabled={busy || code.length !== 6} data-twofa-confirm>Confirm</Button>
              </div>
              {error && <FieldError>{error}</FieldError>}
            </Field>
            <button type="button" className="self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => void run(async () => { setSetup(null); onDraft(await signup.twoFactorRemove()) })}>Skip for now</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={() => void run(async () => { setSetup(await signup.twoFactorSetup()); onDraft({ ...draft, twoFactor: "pending" }) })} disabled={busy} data-twofa-start>Set up two-step sign-in</Button>
          <span className="text-xs text-muted-foreground">Or skip it and turn it on later in Settings.</span>
          {error && <FieldError className="w-full">{error}</FieldError>}
        </div>
      )}
    </section>
  )
}

/* ---------------- 5. Review & create ---------------- */

function ReviewStep({ stuck, draft, password, onEdit, onCreated }: { stuck: StuckDetector; draft: Draft; password: string; onEdit: (s: SignupStep) => void; onCreated: (s: Session) => void }) {
  const [name, setName] = useState(draft.company?.companyName ?? draft.suggested.workspaceName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const missingPassword = !password
  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (missingPassword) { onEdit("secure"); return }
    setBusy(true); setError(null)
    try { onCreated(await signup.create(password, draft.termsVersion, name.trim())) } catch (x) {
      setError(errText(x)); setBusy(false); stuck.reportError("create")
      if (codeOf(x) === "weak_password") onEdit("secure")
    }
  }
  const row = (label: string, value: ReactNode, edit?: SignupStep) => (
    <div className="flex items-start gap-4 border-b px-4 py-3 text-sm last:border-b-0">
      <dt className="w-32 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{value}</dd>
      {edit && <button type="button" onClick={() => onEdit(edit)} className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Edit</button>}
    </div>
  )
  const c = draft.company
  return (
    <form onSubmit={(e) => void create(e)} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="review">
      <StuckHelper detector={stuck} hints={reviewHelp()} />
      <Heading title="Review and create" text="Check the details, then create your workspace. Next, we’ll help you connect your domain." />
      <Field>
        <FieldLabel htmlFor="su-ws">Workspace name</FieldLabel>
        <Input id="su-ws" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="h-10" />
        <FieldDescription>Shown to your team. You can rename it later.</FieldDescription>
      </Field>
      <dl className="rounded-lg border" data-review>
        {row("Domain", <><span className="font-mono">{draft.domain}</span><span className="block text-muted-foreground" data-review-proof={draft.proof ?? "pending"}>{draft.proof === "email" ? "Proven by the code to your work address" : draft.proof === "dns" ? "Proven by your DNS record" : "Not proven yet: you’ll add one DNS record after creating"}</span></>, "company")}
        {row("Owner", <>{draft.about.name}<span className="block text-muted-foreground">{draft.mailbox}{draft.about.title ? ` · ${draft.about.title}` : ""}</span><span className="block text-muted-foreground">Contact and recovery: {draft.contact}</span></>, "about")}
        {c && row("Company", <>{c.companyName}<span className="block text-muted-foreground">{SIZE_LABELS[c.size] ?? c.size} · {c.industry} · {c.plannedMailboxes} mailbox{c.plannedMailboxes === 1 ? "" : "es"}</span></>, "company")}
        {c && row("Email today", PROVIDER_LABELS[c.currentProvider] ?? c.currentProvider, "company")}
        {row("Security", <>{missingPassword ? "Password not set" : "Password set"} · Two-step sign-in {draft.twoFactor === "on" ? "on" : "off"}</>, "secure")}
      </dl>
      {draft.proof ? (
        <p className="text-sm text-muted-foreground">Nothing changes for your current email when you create the workspace. Mail keeps arriving where it does today until you choose to switch.</p>
      ) : (
        <div className="flex items-start gap-3 rounded-lg border px-4 py-3 text-sm" data-review-pending>
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground">You can use your workspace right away. Inviting your team and sending mail outside Compact unlock when the DNS record proves {draft.domain} is yours. You have {draft.claimDays} days; after that the workspace closes until the record appears.</span>
        </div>
      )}
      {error && <FieldError role="alert">{error}</FieldError>}
      <Actions busy={busy} label={missingPassword ? "Set your password" : busy ? "Creating…" : "Create workspace"} onBack={() => onEdit("secure")} />
    </form>
  )
}
