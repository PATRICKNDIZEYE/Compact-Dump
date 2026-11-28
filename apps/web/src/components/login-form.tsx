import { useRef, useState, type FormEvent } from "react"
import { ArrowLeft, Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

interface LoginFormProps extends Omit<React.ComponentProps<"div">, "onSubmit"> {
  onSignIn: (email: string, password: string) => Promise<void>
  /** Shown above the form, e.g. "Your session expired". */
  notice?: string | null
  /** Turns a thrown error into a sentence a person can act on. */
  describeError: (err: unknown) => string
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Identifier-first sign-in (the Vercel / Notion / Proton pattern):
 * step 1 asks only for the work email, step 2 confirms the workspace and asks for the password.
 * This is where SSO routing by domain will plug in later.
 */
export function LoginForm({ className, onSignIn, notice, describeError, ...props }: LoginFormProps) {
  const [step, setStep] = useState<"email" | "password">("email")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState(false)
  const passwordRef = useRef<HTMLInputElement>(null)
  const emailRef = useRef<HTMLInputElement>(null)
  const domain = email.split("@")[1] ?? ""

  const toPassword = (e: FormEvent) => {
    e.preventDefault()
    if (!EMAIL.test(email.trim())) { setError("Enter your full work email, like name@company.com."); return }
    setError(null)
    setEmail(email.trim())
    setStep("password")
    setTimeout(() => passwordRef.current?.focus(), 0)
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
      setBusy(false)
      passwordRef.current?.select()
    }
  }

  const back = () => {
    setStep("email"); setPassword(""); setError(null); setHint(false)
    setTimeout(() => emailRef.current?.focus(), 0)
  }

  return (
    <div className={cn("flex flex-col gap-8", className)} {...props}>
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Welcome back</h1>
        <p className="text-muted-foreground">
          {step === "email" ? "Sign in to your Fllare workspace." : "Enter your password to continue."}
        </p>
      </div>

      {notice && !error && (
        <p role="status" className="rounded-lg border bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">{notice}</p>
      )}

      {step === "email" ? (
        <form onSubmit={toPassword} noValidate key="email" className="animate-in fade-in duration-200">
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
            <Button type="submit" size="lg" className="h-10 w-full">Continue</Button>
          </FieldGroup>
        </form>
      ) : (
        <form onSubmit={submit} noValidate key="password" className="animate-in fade-in slide-in-from-right-2 duration-200">
          <FieldGroup>
            <div className="flex items-center gap-3 rounded-lg border px-3 py-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium uppercase">
                {email[0]}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">{email}</span>
                <span className="truncate text-xs text-muted-foreground">{domain} · Kigali region</span>
              </span>
              <Button type="button" variant="ghost" size="sm" className="ms-auto" onClick={back}>
                <ArrowLeft /> Change
              </Button>
            </div>
            {/* Hidden username keeps password managers pairing the right account. */}
            <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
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
              {hint && <FieldDescription>Your workspace admin can reset it from the Fllare admin console.</FieldDescription>}
              {error && <FieldError id="auth-error">{error}</FieldError>}
            </Field>
            <Button type="submit" size="lg" className="h-10 w-full" disabled={busy || !password}>
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
              {busy ? "Signing in" : "Sign in"}
            </Button>
          </FieldGroup>
        </form>
      )}
    </div>
  )
}
