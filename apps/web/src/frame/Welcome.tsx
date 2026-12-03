// First-run welcome for a person an admin just added: name, theme, signature, optional two-step sign-in, a short tour.
// Shown once: the gateway queues it (preference `onboarding` = {state:"pending"}) when the admin creates the account,
// and this component records {state:"done"} or {state:"skipped"}. Every step is optional and skippable.
import { Command, Keyboard, LayoutGrid, Loader2, Moon, Sun } from "lucide-react"
import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { prefsApi } from "@/lib/api"
import { account, type SecurityState } from "@/settings/api"
import { CodeInput, groupSecret, QrCode, RecoveryCodes } from "@/settings/TwoStep"
import { CopyButton, errText } from "@/admin/ui"
import { loadIdentities, saveSignature } from "@/mail/editor/signatures"
import type { Identity, JmapClient } from "@/jmap"
import { Key } from "./bits"
import { shouldWelcome, signatureToHtml } from "./welcomeModel"

import { ONBOARDING_PREF, type OnboardingState } from "./welcomeModel"

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

interface Props { client: JmapClient; identity: Identity | null; dark: boolean; onToggleTheme: () => void; onIdentity: (i: Identity) => void }

export function Welcome(props: Props) {
  const [show, setShow] = useState(false)
  useEffect(() => {
    let live = true
    prefsApi.all().then((p) => { if (live && shouldWelcome(p[ONBOARDING_PREF])) setShow(true) }).catch(() => undefined)
    return () => { live = false }
  }, [])
  if (!show || !props.identity) return null
  return <Flow {...props} identity={props.identity} close={() => setShow(false)} />
}

function Flow({ client, identity, dark, onToggleTheme, onIdentity, close }: Props & { identity: Identity; close: () => void }) {
  const [sec, setSec] = useState<SecurityState | null>(null)
  const [step, setStep] = useState(0)
  const [name, setName] = useState(identity.name || "")
  const [sig, setSig] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { account.security().then(setSec).catch(() => undefined) }, [])

  // Two-step sign-in is offered only when this server can do it and the person has not got it yet.
  const offerTwoStep = Boolean(sec && sec.twoFactor.available && !sec.twoFactor.enabled)
  const steps = ["name", "theme", "signature", ...(offerTwoStep ? ["two-step"] : []), "tour"] as const
  const id = steps[Math.min(step, steps.length - 1)]!

  const finish = (state: OnboardingState) => {
    void prefsApi.put(ONBOARDING_PREF, { state, at: new Date().toISOString() }).catch(() => undefined)
    close()
  }
  const next = () => { setError(null); setStep((s) => s + 1) }
  const run = async (f: () => Promise<void>) => { setBusy(true); setError(null); try { await f(); next() } catch (e) { setError(errText(e)) } setBusy(false) }

  const saveName = () => run(async () => {
    const n = name.trim()
    if (n && n !== identity.name) { await client.updateIdentity(identity.id, { name: n }); onIdentity({ ...identity, name: n }) }
  })
  const saveSig = () => run(async () => {
    const html = signatureToHtml(sig)
    if (!html) return
    const ids = await loadIdentities(client)
    const mine = ids.find((i) => i.email.toLowerCase() === identity.email.toLowerCase()) ?? ids[0]
    if (!mine) throw new Error("No sending address found on this account.")
    await saveSignature(client, mine.id, html)
  })

  return (
    <Dialog open onOpenChange={(o) => { if (!o) finish("skipped") }}>
      <DialogContent showCloseButton={false} className="flex max-h-[92vh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg" data-welcome data-step={id}>
        <header className="flex items-center gap-3 border-b px-5 py-3">
          <span className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase" data-welcome-progress>Step {step + 1} of {steps.length}</span>
          <ol className="flex flex-1 gap-1" aria-hidden="true">{steps.map((s, i) => <li key={s} className={cn("h-0.5 flex-1 rounded-full", i <= step ? "bg-foreground" : "bg-border")} />)}</ol>
          <Button variant="ghost" size="sm" onClick={() => finish("skipped")} data-welcome-skip>Skip for now</Button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-6">
          {id === "name" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5"><DialogTitle className="text-xl font-medium tracking-[-0.02em]">Welcome to Compact</DialogTitle><DialogDescription>Your workspace for mail, calendar, contacts and files. A few quick choices; you can change all of them later in Settings.</DialogDescription></div>
              <Field><FieldLabel htmlFor="w-name">Your name</FieldLabel><Input id="w-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus autoComplete="name" />
                <FieldDescription>Shown as the sender on mail you send. Your picture is your initials.</FieldDescription></Field>
            </div>
          )}
          {id === "theme" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5"><DialogTitle className="text-xl font-medium tracking-[-0.02em]">Pick how it looks</DialogTitle><DialogDescription>Light is paper, dark is ink. It follows you to every device you sign in on.</DialogDescription></div>
              <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-3">
                {([[false, "Light", Sun], [true, "Dark", Moon]] as const).map(([d, label, Icon]) => (
                  <button key={label} type="button" role="radio" aria-checked={dark === d} onClick={() => { if (dark !== d) onToggleTheme() }}
                    className={cn("flex h-24 flex-col items-start justify-between rounded-lg border p-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring", dark === d ? "border-foreground" : "hover:bg-panel")}>
                    <Icon className="size-4 stroke-[1.5]" aria-hidden="true" /><span className="text-[13px] font-medium">{label}</span>
                  </button>))}
              </div>
            </div>
          )}
          {id === "signature" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5"><DialogTitle className="text-xl font-medium tracking-[-0.02em]">Add a signature</DialogTitle><DialogDescription>Added to the mail you write. Optional; keep it short.</DialogDescription></div>
              <Field><FieldLabel htmlFor="w-sig">Signature</FieldLabel><Textarea id="w-sig" value={sig} onChange={(e) => setSig(e.target.value)} rows={4} maxLength={600} placeholder={`${name.trim() || "Your name"}\nYour role`} /></Field>
            </div>
          )}
          {id === "two-step" && <TwoStepStep email={identity.email} onDone={next} />}
          {id === "tour" && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5"><DialogTitle className="text-xl font-medium tracking-[-0.02em]">Three things to know</DialogTitle><DialogDescription>You’re ready. Here is how to get around quickly.</DialogDescription></div>
              <ul className="flex flex-col divide-y rounded-lg border">
                <li className="flex items-start gap-3 p-3"><Command className="mt-0.5 size-4 shrink-0 stroke-[1.5]" aria-hidden="true" /><span className="text-[13px]"><b className="font-medium">Search and commands.</b> Press <span className="inline-flex gap-0.5 align-middle"><Key>{isMac ? "⌘" : "Ctrl"}</Key><Key>K</Key></span> anywhere to find mail, people and files, or to do something without the mouse.</span></li>
                <li className="flex items-start gap-3 p-3"><LayoutGrid className="mt-0.5 size-4 shrink-0 stroke-[1.5]" aria-hidden="true" /><span className="text-[13px]"><b className="font-medium">The rail on the left.</b> Switch between Home, Mail, Calendar, Contacts and Files. Your admin also sees Admin.</span></li>
                <li className="flex items-start gap-3 p-3"><Keyboard className="mt-0.5 size-4 shrink-0 stroke-[1.5]" aria-hidden="true" /><span className="text-[13px]"><b className="font-medium">Keyboard shortcuts.</b> Press <Key>?</Key> to see them all. <Key>C</Key> writes a message, <Key>E</Key> archives.</span></li>
              </ul>
            </div>
          )}
          {error && <FieldError role="alert" className="mt-3">{error}</FieldError>}
        </div>
        <footer className="flex items-center gap-2 border-t px-5 py-3">
          {step > 0 && id !== "two-step" && <Button variant="ghost" onClick={() => { setError(null); setStep(step - 1) }} disabled={busy}>Back</Button>}
          <span className="flex-1" />
          {id === "name" && <Button onClick={() => void saveName()} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : null}Continue</Button>}
          {id === "theme" && <Button onClick={next}>Continue</Button>}
          {id === "signature" && <><Button variant="ghost" onClick={next} disabled={busy}>Not now</Button><Button onClick={() => void saveSig()} disabled={busy || !sig.trim()}>{busy ? <Loader2 className="animate-spin" /> : null}Save signature</Button></>}
          {id === "tour" && <Button onClick={() => finish("done")} data-welcome-finish>Start using Compact</Button>}
        </footer>
      </DialogContent>
    </Dialog>
  )
}

/** Optional two-step sign-in: the same setup as Settings › Security, with "Cancel setup" and a way to say not now. */
function TwoStepStep({ email, onDone }: { email: string; onDone: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauth: string } | null>(null)
  const [code, setCode] = useState("")
  const [codes, setCodes] = useState<string[] | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const act = async (f: () => Promise<void>) => { setBusy(true); setError(null); try { await f() } catch (e) { setError(errText(e)); setCode("") } setBusy(false) }

  if (codes) {
    return (
      <div className="flex flex-col gap-4" data-welcome-codes>
        <div className="flex flex-col gap-1.5"><DialogTitle className="text-xl font-medium tracking-[-0.02em]">Save your recovery codes</DialogTitle><DialogDescription>If you lose your phone, each code signs you in once. They won’t be shown again.</DialogDescription></div>
        <RecoveryCodes codes={codes} email={email} />
        <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4" />I’ve saved these codes</label>
        <Button className="w-fit" disabled={!saved} onClick={onDone}>Continue</Button>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-4" data-welcome-twostep>
      <div className="flex flex-col gap-1.5"><DialogTitle className="text-xl font-medium tracking-[-0.02em]">Protect your account</DialogTitle><DialogDescription>Two-step sign-in asks for a 6-digit code from your phone after your password. Optional, and you can turn it on later in Settings.</DialogDescription></div>
      {!setup ? (
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => void act(async () => setSetup(await account.setup()))} data-welcome-2fa-start>{busy ? <Loader2 className="animate-spin" /> : null}Set up now</Button>
          <Button variant="ghost" onClick={onDone} disabled={busy}>Not now</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-ink-2">Scan the code with an authenticator app (1Password, Google Authenticator, Microsoft Authenticator…), then enter the code it shows.</p>
          <div className="flex flex-wrap items-start gap-4">
            <QrCode text={setup.otpauth} size={140} />
            <div className="flex min-w-0 flex-1 flex-col gap-1 text-[13px]"><span className="text-muted-foreground">Can’t scan? Enter this key:</span><span className="flex items-center gap-1"><code className="font-mono text-xs break-all" data-secret>{groupSecret(setup.secret)}</code><CopyButton text={setup.secret} label="Copy key" /></span></div>
          </div>
          <Field><FieldLabel htmlFor="w-code">Code from the app</FieldLabel><CodeInput id="w-code" value={code} onChange={setCode} autoFocus /></Field>
          {error && <FieldError role="alert">{error}</FieldError>}
          <div className="flex gap-2">
            <Button disabled={busy || code.length !== 6} onClick={() => void act(async () => { const r = await account.enable(code); setCodes(r.recoveryCodes) })}>{busy ? "Checking…" : "Turn on"}</Button>
            <Button variant="ghost" disabled={busy} data-welcome-2fa-cancel onClick={() => void act(async () => { await account.cancelSetup(); setSetup(null); setCode("") })}>Cancel setup</Button>
          </div>
        </div>
      )}
      {error && !setup && <FieldError role="alert">{error}</FieldError>}
    </div>
  )
}
