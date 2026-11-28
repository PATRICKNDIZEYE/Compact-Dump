import { useState, type FormEvent } from "react"
import { Loader2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"

interface LoginFormProps extends Omit<React.ComponentProps<"form">, "onSubmit"> {
  onSignIn: (email: string, password: string) => Promise<void>
  /** Shown above the form, e.g. "Your session expired". */
  notice?: string | null
  /** Turns a thrown error into a sentence a person can act on. */
  describeError: (err: unknown) => string
}

export function LoginForm({ className, onSignIn, notice, describeError, ...props }: LoginFormProps) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onSignIn(email.trim(), password)
    } catch (err) {
      setError(describeError(err))
      setBusy(false)
    }
  }

  return (
    <form className={cn("flex flex-col gap-6", className)} onSubmit={submit} noValidate {...props}>
      <FieldGroup>
        <div className="flex flex-col items-center gap-1 text-center">
          <h1 className="text-2xl font-bold">Sign in to Fllare</h1>
          <p className="text-sm text-balance text-muted-foreground">
            Enter your work email and password
          </p>
        </div>
        {notice && !error && (
          <p role="status" className="rounded-lg border bg-muted px-3 py-2 text-sm text-muted-foreground">
            {notice}
          </p>
        )}
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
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
            className="bg-background"
          />
        </Field>
        <Field data-invalid={error ? true : undefined}>
          <div className="flex items-center">
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <button
              type="button"
              onClick={() => setHint((h) => !h)}
              aria-expanded={hint}
              className="ms-auto text-sm underline-offset-4 hover:underline"
            >
              Forgot your password?
            </button>
          </div>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={error ? true : undefined}
              className="bg-background pe-16"
            />
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setShowPassword((s) => !s)}
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute end-1.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            >
              {showPassword ? "Hide" : "Show"}
            </Button>
          </div>
          {hint && (
            <FieldDescription>
              Ask your workspace admin to reset it from the Fllare admin console.
            </FieldDescription>
          )}
          {error && <FieldError id="auth-error">{error}</FieldError>}
        </Field>
        <Field>
          <Button type="submit" disabled={busy || !email || !password}>
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {busy ? "Signing in" : "Sign in"}
          </Button>
          <FieldDescription className="text-center">
            Your mail is stored in Rwanda and never leaves it.
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
  )
}
