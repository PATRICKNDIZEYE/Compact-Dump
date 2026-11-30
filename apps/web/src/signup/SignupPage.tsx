// Create a workspace: a business signup in five validated, resumable steps (about you, your company, verify
// your email, secure your account, review). The server keeps the draft; this browser keeps only its token.
import { ArrowLeft, Check, Loader2, Mail, ShieldCheck } from "lucide-react"
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { CodeInput, QrCode, RecoveryCodes, groupSecret } from "@/settings/TwoStep"
import type { Session } from "@/jmap"
import { ApiError, signup, signupToken, type Company, type Draft, type SignupConfig } from "./api"
import { AuthLayout, StepBar, StepList } from "./AuthLayout"
import { DIAL_CODES, PROVIDER_LABELS, SIGNUP_STEPS, SIZE_LABELS, fromE164, passwordStrength, toE164, type SignupStep } from "./model"

interface Props { theme: string; onToggleTheme: () => void; onCreated: (s: Session) => void }

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")
const codeOf = (e: unknown) => (e instanceof ApiError ? e.code ?? "" : "")

export function SignupPage({ theme, onToggleTheme, onCreated }: Props) {
  const [config, setConfig] = useState<SignupConfig | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [step, setStep] = useState<SignupStep>("about")
  const [loading, setLoading] = useState(true)
  const [fatal, setFatal] = useState<string | null>(null)
  // Step 4 → 5: the password stays in memory only, never in storage.
  const [password, setPassword] = useState("")
  const [accepted, setAccepted] = useState(false)

  useEffect(() => {
    let live = true
    signup.config().then((c) => { if (live) setConfig(c) }).catch((e) => setFatal(errText(e)))
    if (signupToken.get()) {
      signup.draft()
        .then((d) => { if (!live) return; setDraft(d); setStep(d.step) })
        .catch(() => signupToken.clear())
        .finally(() => live && setLoading(false))
    } else setLoading(false)
    return () => { live = false }
  }, [])

  const startOver = () => { signupToken.clear(); setDraft(null); setPassword(""); setAccepted(false); setStep("about") }
  const doneUpTo = (id: string) => SIGNUP_STEPS.findIndex((s) => s.id === id) < SIGNUP_STEPS.findIndex((s) => s.id === step)

  const side = (
    <StepList steps={SIGNUP_STEPS} current={step} done={doneUpTo} title="Create your Fllare workspace"
      intro="Business email, calendar and files on your own domain. Setting up takes about five minutes." />
  )

  let body: ReactNode
  if (loading || (!config && !fatal)) body = <div className="flex justify-center py-20"><Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
  else if (fatal || !config) body = <p role="alert" className="rounded-lg border border-destructive/40 px-3 py-2.5 text-sm text-destructive">{fatal}</p>
  else if (config.mode === "closed") body = <Closed />
  else if (step === "about") body = <AboutStep config={config} draft={draft} onDone={(d) => { setDraft(d); setStep(d.company ? (d.verified ? "secure" : "verify") : "company") }} onStartOver={startOver} />
  else if (step === "company" && draft) body = <CompanyStep config={config} draft={draft} onBack={() => setStep("about")} onDone={(d) => { setDraft(d); setStep(d.verified ? "secure" : "verify") }} />
  else if (step === "verify" && draft) body = <VerifyStep draft={draft} onBack={() => setStep("company")} onStartOver={startOver} onDone={(d) => { setDraft(d); setStep("secure") }} />
  else if (step === "secure" && draft) body = <SecureStep draft={draft} config={config} password={password} setPassword={setPassword} accepted={accepted} setAccepted={setAccepted} onDraft={setDraft} onBack={() => setStep("company")} onDone={() => setStep("review")} />
  else if (step === "review" && draft) body = <ReviewStep draft={draft} password={password} onEdit={setStep} onCreated={(s) => { signupToken.clear(); onCreated(s) }} />
  else body = <AboutStep config={config} draft={null} onDone={(d) => { setDraft(d); setStep("company") }} onStartOver={startOver} />

  return (
    <AuthLayout theme={theme} onToggleTheme={onToggleTheme} side={side} wide
      footer={<a href="/" className="ms-auto underline-offset-4 hover:text-foreground hover:underline">Already have an account? Sign in</a>}>
      <div className="flex flex-col gap-8" data-signup data-step={step}>
        {config?.mode !== "closed" && <StepBar steps={SIGNUP_STEPS} current={step} />}
        {body}
      </div>
    </AuthLayout>
  )
}

function Heading({ title, text }: { title: string; text?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {text && <p className="text-muted-foreground">{text}</p>}
    </div>
  )
}

function Closed() {
  return (
    <div className="flex flex-col gap-6" data-signup-closed>
      <Heading title="Signups are paused" text="New workspaces can’t be created here right now. If your company already uses Fllare, ask your admin for an invitation." />
      <Button asChild variant="outline" className="h-10 self-start"><a href="/">Back to sign in</a></Button>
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

const EMAIL_CODES = ["free_mail", "domain_taken", "invalid_email", "invalid_local_part"]

function AboutStep({ config, draft, onDone, onStartOver }: { config: SignupConfig; draft: Draft | null; onDone: (d: Draft) => void; onStartOver: () => void }) {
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
    if (!draft && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) local.email = "Enter your work email, like you@yourcompany.com."
    if (!title.trim()) local.title = "Enter your job title or role."
    if (config.inviteRequired && !draft && !invite.trim()) local.invite = "Enter the invite code you were given."
    setErrors(local)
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
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="about">
      <Heading title="Tell us about you" text="You’ll be the owner of your company’s workspace." />
      <FieldGroup>
        <Field data-invalid={errors.name ? true : undefined}>
          <FieldLabel htmlFor="su-name">Full name</FieldLabel>
          <Input id="su-name" autoComplete="name" autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-invalid={errors.name ? true : undefined} className="h-10" />
          {errors.name && <FieldError>{errors.name}</FieldError>}
        </Field>
        <Field data-invalid={errors.email ? true : undefined}>
          <FieldLabel htmlFor="su-email">Work email</FieldLabel>
          <Input id="su-email" type="email" inputMode="email" autoComplete="email" spellCheck={false} placeholder="you@yourcompany.com"
            value={email} onChange={(e) => setEmail(e.target.value)} readOnly={Boolean(draft)} aria-invalid={errors.email ? true : undefined} className="h-10" />
          {draft ? (
            <FieldDescription>Your workspace will use <b className="font-medium text-foreground">{draft.domain}</b>. <button type="button" onClick={onStartOver} className="underline underline-offset-4 hover:text-foreground">Use a different email</button></FieldDescription>
          ) : (
            <FieldDescription>Use the address you already use at work. Its domain becomes your workspace’s domain.</FieldDescription>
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
            <FieldDescription>Fllare is opening to new companies gradually. Your code came from the Fllare team.</FieldDescription>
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

function CompanyStep({ config, draft, onBack, onDone }: { config: SignupConfig; draft: Draft; onBack: () => void; onDone: (d: Draft) => void }) {
  const c = draft.company
  const [form, setForm] = useState<Company>({
    companyName: c?.companyName ?? draft.suggested.workspaceName, website: c?.website ?? draft.suggested.website,
    size: c?.size ?? "", industry: c?.industry ?? "", currentProvider: c?.currentProvider ?? "", plannedMailboxes: c?.plannedMailboxes ?? 0, country: c?.country ?? "",
  })
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = <K extends keyof Company>(k: K, v: Company[K]) => setForm((f) => ({ ...f, [k]: v }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!form.companyName.trim()) local.companyName = "Enter your company’s name."
    if (!form.size) local.size = "Choose your company’s size."
    if (!form.industry) local.industry = "Choose an industry."
    if (!form.currentProvider) local.currentProvider = "Tell us where your email is today."
    if (!(form.plannedMailboxes >= 1)) local.plannedMailboxes = "Enter how many mailboxes you plan to create (at least 1)."
    setErrors(local)
    if (Object.keys(local).length) return
    setBusy(true)
    try { onDone(await signup.company({ ...form, companyName: form.companyName.trim(), website: form.website.trim() })) } catch (x) {
      const code = codeOf(x)
      const field = code === "company_required" ? "companyName" : code === "invalid_website" ? "website" : code === "size_required" ? "size" : code === "industry_required" ? "industry" : code === "provider_required" ? "currentProvider" : code === "invalid_mailboxes" ? "plannedMailboxes" : "form"
      setErrors({ [field]: errText(x) }); setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="company">
      <Heading title="About your company" text="This sets up your workspace. You can change it later in Admin." />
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
        {errors.form && <FieldError role="alert">{errors.form}</FieldError>}
      </FieldGroup>
      <Actions busy={busy} label="Continue" onBack={onBack} />
    </form>
  )
}

/* ---------------- 3. Verify your email ---------------- */

function VerifyStep({ draft, onBack, onStartOver, onDone }: { draft: Draft; onBack: () => void; onStartOver: () => void; onDone: (d: Draft) => void }) {
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [wait, setWait] = useState(draft.resendIn)
  const [sent, setSent] = useState(draft.codeSent)

  const send = async () => {
    setSending(true); setError(null)
    try {
      const d = await signup.sendCode()
      setSent(true); setWait(d.resendIn); setInfo(d.delivery === "logged" ? "Development server: the code is in the gateway log." : null)
    } catch (x) { setError(errText(x)) } finally { setSending(false) }
  }
  // The first code goes out as soon as this step opens.
  useEffect(() => { if (!draft.codeSent) void send() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (code.length !== 6) { setError("Enter the 6-digit code."); return }
    setBusy(true); setError(null)
    try { onDone(await signup.verify(code)) } catch (x) { setError(errText(x)); setBusy(false) }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="verify">
      <Heading title="Check your inbox" text={<>We {sent ? "sent" : "are sending"} a 6-digit code to <b className="font-medium text-foreground">{draft.email}</b>. It proves you own this address. Your current email keeps working as it is.</>} />
      <div className="flex items-start gap-3 rounded-lg border px-4 py-3 text-sm">
        <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="text-muted-foreground">The email comes from Fllare. It can take a minute; check spam if you don’t see it. The code works for 10 minutes.</span>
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
        <button type="button" onClick={onStartOver} className="underline-offset-4 hover:text-foreground hover:underline">Wrong address? Start again</button>
      </div>
      <Actions busy={busy} label="Verify" onBack={onBack} disabled={code.length !== 6} />
    </form>
  )
}

/* ---------------- 4. Secure your account ---------------- */

function SecureStep({ draft, config, password, setPassword, accepted, setAccepted, onDraft, onBack, onDone }: {
  draft: Draft; config: SignupConfig; password: string; setPassword: (p: string) => void; accepted: boolean; setAccepted: (a: boolean) => void
  onDraft: (d: Draft) => void; onBack: () => void; onDone: () => void
}) {
  const [show, setShow] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [termsError, setTermsError] = useState<string | null>(null)
  const strength = useMemo(() => passwordStrength(password, draft.email, draft.minPasswordLength), [password, draft])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setError(strength.ok ? null : strength.hint)
    setTermsError(accepted ? null : "Accept the Terms of Service and Privacy Policy to continue.")
    if (!strength.ok || !accepted) return
    if (draft.twoFactor === "pending") { setError("Finish setting up two-step sign-in, or skip it."); return }
    onDone()
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-8 animate-in fade-in duration-200" data-step-form="secure">
      <Heading title="Secure your account" text={<>Choose the password for <b className="font-medium text-foreground">{draft.email}</b> on Fllare.</>} />
      <FieldGroup>
        <input type="email" name="username" autoComplete="username" value={draft.email} readOnly hidden />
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
          <RecoveryCodes codes={codes} email={draft.email} />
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

function ReviewStep({ draft, password, onEdit, onCreated }: { draft: Draft; password: string; onEdit: (s: SignupStep) => void; onCreated: (s: Session) => void }) {
  const [name, setName] = useState(draft.company?.companyName ?? draft.suggested.workspaceName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const missingPassword = !password
  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (missingPassword) { onEdit("secure"); return }
    setBusy(true); setError(null)
    try { onCreated(await signup.create(password, draft.termsVersion, name.trim())) } catch (x) {
      setError(errText(x)); setBusy(false)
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
      <Heading title="Review and create" text="Check the details, then create your workspace. Next, we’ll help you connect your domain." />
      <Field>
        <FieldLabel htmlFor="su-ws">Workspace name</FieldLabel>
        <Input id="su-ws" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className="h-10" />
        <FieldDescription>Shown to your team. You can rename it later.</FieldDescription>
      </Field>
      <dl className="rounded-lg border" data-review>
        {row("Domain", <span className="font-mono">{draft.domain}</span>)}
        {row("Owner", <>{draft.about.name}<span className="block text-muted-foreground">{draft.email}{draft.about.title ? ` · ${draft.about.title}` : ""}</span></>, "about")}
        {c && row("Company", <>{c.companyName}<span className="block text-muted-foreground">{SIZE_LABELS[c.size] ?? c.size} · {c.industry} · {c.plannedMailboxes} mailbox{c.plannedMailboxes === 1 ? "" : "es"}</span></>, "company")}
        {c && row("Email today", PROVIDER_LABELS[c.currentProvider] ?? c.currentProvider, "company")}
        {row("Security", <>{missingPassword ? "Password not set" : "Password set"} · Two-step sign-in {draft.twoFactor === "on" ? "on" : "off"}</>, "secure")}
      </dl>
      <p className="text-sm text-muted-foreground">Nothing changes for your current email when you create the workspace. Mail keeps arriving where it does today until you choose to switch.</p>
      {error && <FieldError role="alert">{error}</FieldError>}
      <Actions busy={busy} label={missingPassword ? "Set your password" : busy ? "Creating…" : "Create workspace"} onBack={() => onEdit("secure")} />
    </form>
  )
}
