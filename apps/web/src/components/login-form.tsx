import { useRef, useState, type FormEvent } from "react"
import { ArrowLeft, Building2, Loader2, Smartphone } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { discover, startUrl, type ProviderId, type SignInMethods } from "@/sso"
import { AuthHeading } from "@/signup/AuthLayout"
import { BrokenLinkIllustration, PausedIllustration } from "@/assets/auth/illustrations"
import { StuckHelper } from "@/help/StuckHelper"
import { useStuckDetector } from "@/help/useStuckDetector"
import { signInEmailHelp, signInPasswordHelp } from "@/help/content"

interface LoginFormProps extends Omit<React.ComponentProps<"div">, "onSubmit"> {
  onSignIn: (email: string, password: string) => Promise<void>
  /** Shown above the form, e.g. "Your session expired". */
  notice?: string | null
  /** A single sign-on that came back with an error (already a sentence). */
  ssoError?: string | null
  /** Turns a thrown error into a sentence a person can act on. */
  describeError: (err: unknown) => string
  /** Below the email step, e.g. "Create a workspace". */
  footer?: React.ReactNode
  /** Tells whether a thrown sign-in error is a wrong password (counts toward the "stuck" prompt). */
  isWrongPassword?: (err: unknown) => boolean
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PASSWORD_ONLY: Omit<SignInMethods, "domain"> = { password: true, ssoOnly: false, providers: [] }

/** Brand marks as the providers require them on sign-in buttons (flat, no effects). */
function ProviderMark({ id }: { id: ProviderId }) {
  if (id === "microsoft") {
    return (
      <svg viewBox="0 0 21 21" className="size-4" aria-hidden="true">
        <rect x="1" y="1" width="9" height="9" fill="#F25022" /><rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
        <rect x="1" y="11" width="9" height="9" fill="#00A4EF" /><rect x="11" y="11" width="9" height="9" fill="#FFB900" />
      </svg>
    )
  }
  if (id === "google") {
    return (
      <svg viewBox="0 0 48 48" className="size-4" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
    )
  }
  return <Building2 className="size-4" aria-hidden="true" />
}

/**
 * Identifier-first sign-in (the Vercel / Notion / Proton pattern):
 * step 1 asks only for the work email; the gateway says which methods the email's domain uses
 * (without revealing whether the person exists); step 2 offers "Continue with Microsoft / Google /
 * <Company>" and, unless the workspace requires single sign-on, the password.
 */
export function LoginForm({ className, onSignIn, notice, ssoError, describeError, footer, isWrongPassword, ...props }: LoginFormProps) {
  const [step, setStep] = useState<"email" | "method">("email")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [leaving, setLeaving] = useState<ProviderId | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState(false)
  const [methods, setMethods] = useState<Omit<SignInMethods, "domain">>(PASSWORD_ONLY)
  const [breakGlass, setBreakGlass] = useState(false)
  const passwordRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const domain = email.split("@")[1] ?? ""
  const providers = methods.providers
  const showPasswordForm = methods.password || breakGlass
  const stuck = useStuckDetector(step === "email" ? "signin-email" : "signin-password")

  const toMethod = async (e: FormEvent) => {
    e.preventDefault()
    const typed = email.trim()
    if (!EMAIL.test(typed)) { setError("Enter your full work email, like name@company.com."); stuck.reportError("email"); return }
    setError(null)
    setEmail(typed)
    setChecking(true)
    // If discovery fails (offline gateway), fall back to the password; the server still enforces SSO-only.
    const m = await discover(typed).catch(() => PASSWORD_ONLY)
    setChecking(false)
    setMethods(m)
    setBreakGlass(false)
    setStep("method")
    if (m.password && m.providers.length === 0) setTimeout(() => passwordRef.current?.focus(), 0)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !password) return
    setBusy(true)
    setError(null)
    try {
      await onSignIn(email, password)
    } catch (err) {
      setError(describeError(err))
      if (!isWrongPassword || isWrongPassword(err)) stuck.reportError("password")
      setBusy(false)
      passwordRef.current?.select()
    }
  }

  const back = () => {
    setStep("email"); setPassword(""); setError(null); setHint(false); setBreakGlass(false); setLeaving(null)
    setTimeout(() => emailRef.current?.focus(), 0)
  }

  const go = (id: ProviderId) => {
    setLeaving(id)
    // Come back to the same place (e.g. /#/calendar) after the provider.
    window.location.assign(startUrl(id, email, window.location.pathname + window.location.hash))
  }

  const subtitle = step === "email"
    ? "Use your work email. We’ll show you the sign-in your company uses."
    : providers.length && !showPasswordForm ? "Continue with your company sign-in."
    : providers.length ? "Choose how to sign in."
    : "Enter your password to continue."

  // Arriving after a session ended, or back from a single sign-on that didn't finish, gets its own headline.
  const expired = step === "email" && Boolean(notice) && !ssoError
  const title = ssoError && step === "email" ? "That sign-in didn’t finish" : expired ? "Your session ended" : step === "email" ? "Sign in to Compact" : "Welcome back"
  const text = ssoError && step === "email" ? "Nothing changed in your account. Read what happened below, then try again." : expired ? notice : subtitle

  return (
    <div className={cn("flex flex-col gap-8", className)} {...props}>
      <AuthHeading title={title} text={text}
        art={ssoError && step === "email" ? <BrokenLinkIllustration /> : expired ? <PausedIllustration /> : undefined} />

      {ssoError && (
        <p role="alert" className="rounded-md border border-destructive/40 bg-card px-3 py-2.5 text-sm text-destructive" data-sso-error>{ssoError}</p>
      )}
      {expired && <p role="status" className="sr-only">{notice}</p>}

      {step === "email" ? (
        <form onSubmit={(e) => void toMethod(e)} noValidate key="email" className="animate-in fade-in duration-200">
          <FieldGroup>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor="email">Work email</FieldLabel>
              <Input
                ref={emailRef}
                id="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                autoFocus
                spellCheck={false}
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={error ? true : undefined}
                className="h-10"
              />
              {error && <FieldError>{error}</FieldError>}
            </Field>
            <Button type="submit" size="lg" className="h-10 w-full" disabled={checking}>
              {checking && <Loader2 className="animate-spin" aria-hidden="true" />}
              Continue
            </Button>
            {footer}
          </FieldGroup>
        </form>
      ) : (
        <div key="method" className="flex flex-col gap-6 animate-in fade-in slide-in-from-right-2 duration-200" data-signin-methods>
          <div className="flex items-center gap-3 rounded-md border bg-card px-3 py-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted font-mono text-sm uppercase">
              {email[0]}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-sm font-medium">{email}</span>
              <span className="truncate text-xs text-muted-foreground">{domain} workspace</span>
            </span>
            <Button type="button" variant="ghost" size="sm" className="ms-auto" onClick={back}>
              <ArrowLeft /> Change
            </Button>
          </div>

          {providers.length > 0 && (
            <div className="flex flex-col gap-2.5" data-sso-providers>
              {providers.map((p) => (
                <Button key={p.id} type="button" variant="outline" size="lg" className="h-10 w-full justify-center gap-2.5"
                  disabled={leaving !== null} onClick={() => go(p.id)} data-sso-provider={p.id}>
                  {leaving === p.id ? <Loader2 className="animate-spin" aria-hidden="true" /> : <ProviderMark id={p.id} />}
                  {p.label}
                </Button>
              ))}
            </div>
          )}

          {methods.ssoOnly && providers.length === 0 && (
            <p role="status" className="rounded-md border bg-card px-3 py-2.5 text-sm text-muted-foreground">
              Your workspace signs in with single sign-on, which isn’t available right now. Contact your workspace admin.
            </p>
          )}

          {providers.length > 0 && showPasswordForm && (
            <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
              <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
            </div>
          )}

          {showPasswordForm && (
            <form onSubmit={submit} noValidate key="password">
              <FieldGroup>
                {/* Hidden username keeps password managers pairing the right account. */}
                <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
                {breakGlass && (
                  <p className="text-sm text-muted-foreground" data-break-glass-note>
                    Only the workspace’s break-glass owners can sign in with a password here, and a two-step code is always required.
                  </p>
                )}
                <Field data-invalid={error ? true : undefined}>
                  <div className="flex items-center">
                    <FieldLabel htmlFor="password">Password</FieldLabel>
                    <button type="button" onClick={() => setHint((h) => !h)} aria-expanded={hint}
                      className="ms-auto text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Input
                      ref={passwordRef}
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      aria-invalid={error ? true : undefined}
                      className="h-10 pe-16"
                    />
                    <Button type="button" variant="ghost" size="xs" onClick={() => setShowPassword((s) => !s)}
                      aria-pressed={showPassword} aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground">
                      {showPassword ? "Hide" : "Show"}
                    </Button>
                  </div>
                  {hint && <FieldDescription data-forgot-hint>Compact doesn’t have a self-serve reset. Your workspace admin can set a temporary password for you from Admin › People.</FieldDescription>}
                  {error && <FieldError id="auth-error">{error}</FieldError>}
                </Field>
                <Button type="submit" size="lg" className="h-10 w-full" variant={providers.length ? "secondary" : "default"} disabled={busy || !password}>
                  {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
                  {busy ? "Signing in" : providers.length ? "Sign in with password" : "Sign in"}
                </Button>
              </FieldGroup>
            </form>
          )}

          {methods.ssoOnly && !breakGlass && (
            <button type="button" onClick={() => { setBreakGlass(true); setTimeout(() => passwordRef.current?.focus(), 0) }}
              className="self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" data-break-glass>
              Workspace owner? Use break-glass sign-in
            </button>
          )}

          {providers.length > 0 && (
            <p className="flex gap-2 text-xs text-muted-foreground" data-mail-apps-hint>
              <Smartphone className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>Using Outlook, Apple Mail or a phone mail app? Sign in here first, then create an app password in Settings › Security. Mail apps use app passwords, not your company sign-in.</span>
            </p>
          )}
        </div>
      )}
      <StuckHelper detector={stuck} hints={step === "email" ? signInEmailHelp() : signInPasswordHelp({ email, onChangeEmail: back, sso: providers.length > 0 })} />
    </div>
  )
}
