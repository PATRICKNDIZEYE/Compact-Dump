// Joining from an invitation: /join#t=<token> (a fragment, so the token never reaches server logs).
// The invited person chooses their password and is signed in; their personal welcome follows.
import { Loader2 } from "lucide-react"
import { useEffect, useMemo, useState, type FormEvent } from "react"

import { APP_PATH } from "@/appPath"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { Session } from "@/jmap"
import { join } from "./api"
import { AuthHeading, AuthLayout } from "./AuthLayout"
import { BrandPanel, BrandStrip } from "@/auth/BrandPanel"
import { BrokenLinkIllustration, InviteIllustration, KeyIllustration } from "@/assets/auth/illustrations"
import { StuckHelper } from "@/help/StuckHelper"
import { useStuckDetector } from "@/help/useStuckDetector"
import { joinHelp } from "@/help/content"
import { passwordStrength } from "./model"

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")

export function JoinPage({ theme, onToggleTheme, onJoined }: { theme: string; onToggleTheme: () => void; onJoined: (s: Session) => void }) {
  const token = useMemo(() => new URLSearchParams(window.location.hash.replace(/^#/, "")).get("t") ?? "", [])
  const [info, setInfo] = useState<{ email: string; workspace: string; minPasswordLength: number } | null>(null)
  const [fatal, setFatal] = useState<string | null>(null)
  const [password, setPassword] = useState("")
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [signInAs, setSignInAs] = useState<string | null>(null)

  useEffect(() => {
    if (!token) { setFatal("This invitation link is incomplete. Open the link from your invitation email again."); return }
    join.lookup(token).then(setInfo).catch((e) => setFatal(errText(e)))
  }, [token])
  const strength = passwordStrength(password, info?.email ?? "", info?.minPasswordLength ?? 10)
  const stuck = useStuckDetector("join", { enabled: Boolean(info) && !signInAs && !fatal })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!strength.ok) { setError(strength.hint); stuck.reportError("password"); return }
    setBusy(true); setError(null)
    try {
      const r = await join.accept(token, password)
      history.replaceState(null, "", APP_PATH)
      if ("signIn" in r) setSignInAs(String((r as { email: string }).email))
      else onJoined(r as Session)
    } catch (x) { setError(errText(x)); stuck.reportError("password"); setBusy(false) }
  }

  return (
    <AuthLayout theme={theme} onToggleTheme={onToggleTheme} strip={<BrandStrip />}
      side={<BrandPanel theme={theme} shot="calendar" eyebrow="You’re invited" headline={<>Mail, calendar and files your team already&nbsp;shares.</>} />}>
      <div className="flex flex-col gap-8" data-join>
        {fatal ? (
          <>
            <AuthHeading art={<BrokenLinkIllustration />} title="This link doesn’t work" text={<span role="alert">{fatal} Invitations work once and expire after a while; the person who invited you can send a new one.</span>} />
            <Button asChild variant="outline" className="h-10 self-start"><a href={APP_PATH}>Go to sign in</a></Button>
          </>
        ) : signInAs ? (
          <>
            <AuthHeading art={<KeyIllustration />} title="Password saved" text={<>Your workspace asks for two-step sign-in. Sign in as <b className="font-medium text-foreground">{signInAs}</b> to set it up: it takes a minute with an authenticator app.</>} />
            <Button asChild className="h-10 self-start"><a href={APP_PATH}>Sign in</a></Button>
          </>
        ) : !info ? (
          <div className="flex justify-center py-20"><Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" /></div>
        ) : (
          <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-8">
            <AuthHeading art={<InviteIllustration />} eyebrow="Invitation" title={<>Join {info.workspace}</>}
              text={<>Your address is ready: <b className="font-medium text-foreground">{info.email}</b>. Choose a password to finish, and you’re in.</>} />
            <FieldGroup>
              <input type="email" name="username" autoComplete="username" value={info.email} readOnly hidden />
              <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="join-password">Password</FieldLabel>
                <div className="relative">
                  <Input id="join-password" type={show ? "text" : "password"} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="h-10 pe-16" />
                  <Button type="button" variant="ghost" size="xs" onClick={() => setShow((s) => !s)} aria-pressed={show} aria-label={show ? "Hide password" : "Show password"} className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground">{show ? "Hide" : "Show"}</Button>
                </div>
                <div className="flex flex-col gap-1.5" aria-live="polite">
                  <div className="flex gap-1" aria-hidden="true">{[1, 2, 3, 4].map((i) => <span key={i} className={cn("h-1 flex-1 rounded-full", i <= strength.score ? (strength.ok ? "bg-foreground" : "bg-destructive") : "bg-border")} />)}</div>
                  <span className="text-xs text-muted-foreground">{strength.label && <b className="font-medium text-foreground">{strength.label}. </b>}{strength.hint}</span>
                </div>
                {error && <FieldError role="alert">{error}</FieldError>}
              </Field>
              <Button type="submit" size="lg" className="h-10 w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" aria-hidden="true" />}Join and sign in</Button>
              <p className="text-xs leading-5 text-muted-foreground">By joining, you use Compact under your company’s agreement with us and our <a href="/legal/acceptable-use" className="underline underline-offset-4 hover:text-foreground">Acceptable Use Policy</a>. See how we handle your data in the <a href="/legal/privacy" className="underline underline-offset-4 hover:text-foreground">Privacy Policy</a>.</p>
            </FieldGroup>
          </form>
        )}
        <StuckHelper detector={stuck} hints={joinHelp({ minLength: info?.minPasswordLength ?? 10 })} />
      </div>
    </AuthLayout>
  )
}
