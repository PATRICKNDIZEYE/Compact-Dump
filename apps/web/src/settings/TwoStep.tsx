// Two-step sign-in pieces: QR code (generated in the browser from the otpauth URI), code input,
// recovery-code list, and the second step of sign-in (verify, or set up when the organisation requires it).
import { ArrowLeft, Download, Loader2 } from "lucide-react"
import { useMemo, useRef, useState, type FormEvent } from "react"
import { encode } from "uqr"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { CopyButton } from "@/admin/ui"
import type { Session } from "@/jmap"
import { verifySignIn } from "./api"

/** QR code as crisp SVG modules; dark modules on a light tile in both themes (scanners need that polarity). */
export function QrCode({ text, size = 176, className }: { text: string; size?: number; className?: string }) {
  const { data } = useMemo(() => encode(text, { ecc: "M", border: 2 }), [text])
  const n = data.length
  const path = useMemo(() => {
    let d = ""
    data.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x} ${y}h1v1h-1z` }))
    return d
  }, [data])
  return (
    <svg role="img" aria-label="QR code for your authenticator app" viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges"
      className={cn("rounded-md border bg-card text-card-foreground dark:bg-foreground dark:text-background", className)} data-qr>
      <path d={path} fill="currentColor" />
    </svg>
  )
}

/** Secret grouped in fours for typing by hand. */
export const groupSecret = (s: string) => s.replace(/(.{4})/g, "$1 ").trim()

export function CodeInput({ id, value, onChange, autoFocus, allowRecovery }: { id: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; allowRecovery?: boolean }) {
  return (
    <Input id={id} value={value} autoFocus={autoFocus} autoComplete="one-time-code" inputMode={allowRecovery ? "text" : "numeric"} spellCheck={false}
      onChange={(e) => onChange(allowRecovery ? e.target.value.slice(0, 12) : e.target.value.replace(/\D/g, "").slice(0, 6))}
      placeholder={allowRecovery ? "123456 or abcd-efgh" : "123456"} className="h-10 w-48 max-w-48 font-mono text-lg tracking-[0.2em]" />
  )
}

export function RecoveryCodes({ codes, email }: { codes: string[]; email: string }) {
  const text = codes.join("\n")
  return (
    <div className="flex flex-col gap-3">
      <ol className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-lg border bg-panel px-4 py-3 font-mono text-sm" data-recovery-codes>
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ol>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={text} label="Copy codes" withText />
        <Button type="button" variant="ghost" size="sm" onClick={() => {
          const a = document.createElement("a")
          a.href = URL.createObjectURL(new Blob([`Compact recovery codes for ${email}\nEach code works once.\n\n${text}\n`], { type: "text/plain" }))
          a.download = "compact-recovery-codes.txt"; a.click()
        }}><Download /> Download</Button>
      </div>
    </div>
  )
}

export interface PendingSignIn { kind: "verify" | "setup"; challenge: string; email: string; secret?: string; otpauth?: string }

/** Second step of sign-in, shown by the Login screen in place of the password form. */
export function TwoStepSignIn({ pending, onDone, onCancel, recovery: recoveryProp, onRecoveryChange, onCodeError }: {
  pending: PendingSignIn; onDone: (s: Session) => void; onCancel: () => void
  /** Optional control of "use a recovery code" (the sign-in page's help prompt can switch it). */
  recovery?: boolean; onRecoveryChange?: (r: boolean) => void
  /** A code was rejected (feeds the sign-in page's "stuck" detection). */
  onCodeError?: () => void
}) {
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recoveryState, setRecoveryState] = useState(false)
  const recovery = recoveryProp ?? recoveryState
  const setRecovery = (r: boolean) => { setRecoveryState(r); onRecoveryChange?.(r) }
  const [saved, setSaved] = useState<{ session: Session; codes: string[] } | null>(null)
  const [ack, setAck] = useState(false)
  const ref = useRef<HTMLFormElement>(null)
  const setup = pending.kind === "setup"
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !code) return
    setBusy(true); setError(null)
    try {
      const r = await verifySignIn(pending.challenge, code)
      if (r.recoveryCodes?.length) setSaved({ session: r.session, codes: r.recoveryCodes })
      else onDone(r.session)
    } catch (x) {
      const err = x as { message?: string; code?: string; attemptsLeft?: number }
      onCodeError?.()
      if (err.code === "challenge_expired" || err.attemptsLeft === 0) { setError("Too many wrong codes or too slow. Sign in again."); setTimeout(onCancel, 1800) }
      else setError(`${err.message ?? "That code isn’t valid."}${err.attemptsLeft ? ` ${err.attemptsLeft} ${err.attemptsLeft === 1 ? "try" : "tries"} left.` : ""}`)
      setCode(""); setBusy(false)
    }
  }

  if (saved) {
    return (
      <div className="flex flex-col gap-6" data-two-step="codes">
        <div className="flex flex-col gap-2">
          <h1 className="text-[32px] leading-[1.1] font-normal tracking-[-0.035em]">Save your recovery codes</h1>
          <p className="text-muted-foreground">If you lose your phone, each of these codes signs you in once. Keep them somewhere safe; they won’t be shown again.</p>
        </div>
        <RecoveryCodes codes={saved.codes} email={pending.email} />
        <div className="flex items-center gap-2"><Checkbox id="ack-codes" checked={ack} onCheckedChange={(v) => setAck(v === true)} /><Label htmlFor="ack-codes" className="font-normal">I’ve saved these codes</Label></div>
        <Button size="lg" disabled={!ack} onClick={() => onDone(saved.session)}>Continue to Compact</Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6" data-two-step={pending.kind}>
      <div className="flex flex-col gap-2">
        <h1 className="text-[32px] leading-[1.1] font-normal tracking-[-0.035em]">{setup ? "Set up two-step sign-in" : "Two-step sign-in"}</h1>
        <p className="text-muted-foreground">{setup ? "Your organisation requires a second step when you sign in. Scan this code with an authenticator app (1Password, Google Authenticator, Microsoft Authenticator…), then enter the 6-digit code it shows." : recovery ? "Enter one of the recovery codes you saved when you set up two-step sign-in." : "Enter the 6-digit code from your authenticator app."}</p>
      </div>
      {setup && pending.otpauth && (
        <div className="flex items-start gap-4">
          <QrCode text={pending.otpauth} size={152} />
          <div className="flex min-w-0 flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Can’t scan? Enter this key:</span>
            <code className="font-mono text-xs break-all" data-secret>{groupSecret(pending.secret ?? "")}</code>
            <CopyButton text={pending.secret ?? ""} label="Copy key" withText className="-ms-2 w-fit" />
          </div>
        </div>
      )}
      <form ref={ref} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field data-invalid={error ? true : undefined}>
          <FieldLabel htmlFor="code">{recovery ? "Recovery code" : "Code"}</FieldLabel>
          <CodeInput id="code" value={code} onChange={setCode} autoFocus allowRecovery={recovery} />
          {error ? <FieldError role="alert">{error}</FieldError> : <FieldDescription>Signing in as {pending.email}</FieldDescription>}
        </Field>
        <Button type="submit" size="lg" disabled={busy || (!recovery && code.length !== 6) || (recovery && code.length < 8)}>
          {busy ? <><Loader2 className="animate-spin" /> Checking…</> : setup ? "Turn on and continue" : "Verify"}
        </Button>
      </form>
      <div className="flex items-center justify-between text-sm">
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Use a different account</button>
        {!setup && <button type="button" onClick={() => { setRecovery(!recovery); setCode(""); setError(null) }} className="text-primary underline-offset-4 hover:underline">{recovery ? "Use authenticator code" : "Use a recovery code"}</button>}
      </div>
    </div>
  )
}
