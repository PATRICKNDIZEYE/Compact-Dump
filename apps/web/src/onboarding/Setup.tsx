// First run for a new workspace's owner: one calm, full-screen sequence (account → domain → import → team →
// done) with a progress indicator. Every step can be skipped and the progress lives on the server, so the
// owner can leave and come back (the banner and Admin › Overview bring them back). Invited members never see
// this; they get the short personal welcome instead.
import { ArrowRight, Check, Copy, Download, LifeBuoy, Loader2, Lock, UsersRound, X } from "lucide-react"
import { askAssistant } from "@/support/Assistant"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Textarea } from "@/components/ui/textarea"
import { Wordmark } from "@/Wordmark"
import { onboarding, team, type InviteResult, type Onboarding, type StepState } from "@/signup/api"
import { PROVIDER_LABELS, SETUP_STEPS, nextSetupStep, parseTeam, type SetupStep } from "@/signup/model"
import { DomainStep } from "./DomainStep"

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")

interface Props {
  state: Onboarding
  me: string
  onState: (s: Onboarding) => void
  /** Leave the flow for now (it stays resumable). */
  onClose: () => void
  /** Go somewhere in the app (closes the flow), e.g. the Import page. */
  onOpen: (hash: string) => void
}

export function Setup({ state, me, onState, onClose, onOpen }: Props) {
  const [step, setStep] = useState<SetupStep>(() => nextSetupStep(state.steps))
  const domain = state.workspace?.primaryDomain ?? ""
  const save = async (s: "domain" | "import" | "team", v: StepState, next: SetupStep) => {
    setStep(next)
    try { onState(await onboarding.put({ step: s, state: v })) } catch { /* progress is saved again on the next step */ }
  }
  const finish = async () => {
    try { onState(await onboarding.put({ complete: true })) } catch { /* the flow closes anyway */ }
    onClose()
  }
  const done = (id: string) => id === "account" || (id !== "done" && Boolean(state.steps?.[id as "domain"]) && state.steps?.[id as "domain"] !== "todo") || (id === "domain" && Boolean(state.domain?.recordsReady))
  const provider = state.currentProvider ? PROVIDER_LABELS[state.currentProvider] : undefined

  return (
    <div className="fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-background text-foreground" role="dialog" aria-modal="true" aria-label="Set up your workspace" data-setup data-setup-step={step}>
      <header className="flex h-14 shrink-0 items-center gap-4 border-b px-5">
        <Wordmark height={20} />
        <span className="hidden text-sm text-muted-foreground sm:inline">{state.workspace?.name}</span>
        <Button variant="ghost" size="sm" className="ms-auto" onClick={() => askAssistant({ surface: step === "domain" ? "domain" : "onboarding", step })} data-setup-help><LifeBuoy /> Need a hand?</Button>
        <Button variant="ghost" size="sm" onClick={onClose} data-setup-close><X /> Close</Button>
      </header>
      <nav aria-label="Setup progress" className="border-b">
        <ol className="mx-auto flex max-w-3xl items-center gap-1 overflow-x-auto px-5 py-3">
          {SETUP_STEPS.map((s, i) => {
            const current = s.id === step
            const ok = done(s.id) && !current
            return (
              <li key={s.id} className="flex items-center gap-1" aria-current={current ? "step" : undefined} data-progress-step={s.id} data-done={ok}>
                {i > 0 && <span className="mx-1 h-px w-4 bg-border sm:w-8" aria-hidden="true" />}
                <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-xs", current && "border-brand bg-brand text-brand-foreground", ok && "border-foreground bg-foreground text-background")}>{ok ? <Check className="size-3" /> : i + 1}</span>
                <span className={cn("text-sm whitespace-nowrap", current ? "font-medium" : "text-muted-foreground", !current && "max-sm:sr-only")}>{s.title}</span>
              </li>
            )
          })}
        </ol>
      </nav>
      <main className="mx-auto w-full max-w-2xl flex-1 px-5 py-8 md:py-12">
        {step === "domain" || step === "account" ? (
          <DomainStep domain={domain} me={me} claim={state.claim} onContinue={() => void save("domain", "done", "import")} onLater={() => void save("domain", "later", "import")} />
        ) : step === "import" ? (
          <StepFrame title="Bring your existing email" text={provider && state.currentProvider !== "none" ? `Copy mail from ${provider} into Compact. Your ${provider} account is only read, never changed.` : "Copy mail from your current provider into Compact. The old account is only read, never changed."}>
            <ImportHelp provider={state.currentProvider ?? ""} />
            <div className="flex flex-wrap items-center gap-3">
              {state.currentProvider !== "none" && <Button size="lg" className="h-10" onClick={() => { void save("import", "done", "team"); onOpen("/admin/import") }} data-import-open><Download /> Start copying mail</Button>}
              <Button variant="ghost" className="ms-auto" onClick={() => void save("import", "skipped", "team")} data-skip>{state.currentProvider === "none" ? "Continue" : "Skip for now"}</Button>
            </div>
          </StepFrame>
        ) : step === "team" ? (
          <TeamStep domain={domain} locked={Boolean(state.claim?.pending)} onDone={(any) => void save("team", any ? "done" : "skipped", "done")} />
        ) : (
          <StepFrame title="You’re all set" text="Your workspace is ready. You can come back to any of these steps from Admin › Overview.">
            <ul className="flex flex-col gap-2 text-sm">
              <Summary ok={Boolean(state.domain?.recordsReady)} text={state.domain?.recordsReady ? `${domain} is connected` : `${domain} isn’t connected yet. We’ll remind you.`} />
              <Summary ok={state.steps?.import === "done"} text={state.steps?.import === "done" ? "Mail import started" : "Mail import not started"} />
              <Summary ok={state.steps?.team === "done"} text={state.steps?.team === "done" ? "Team invited" : "No one invited yet"} />
            </ul>
            <Button size="lg" className="h-10 self-start" onClick={() => void finish()} data-setup-finish>Go to your inbox <ArrowRight /></Button>
          </StepFrame>
        )}
      </main>
      {/* The assistant opens inside this dialog, so it stays reachable for screen readers. */}
      <div data-assistant-host />
    </div>
  )
}

function StepFrame({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6 animate-in fade-in duration-200">
      <div className="flex flex-col gap-2"><h2 className="text-2xl font-semibold tracking-tight">{title}</h2><p className="text-muted-foreground">{text}</p></div>
      {children}
    </div>
  )
}

function Summary({ ok, text }: { ok: boolean; text: string }) {
  return <li className="flex items-center gap-3"><span className={cn("flex size-5 items-center justify-center rounded-full border", ok && "border-foreground bg-foreground text-background")} aria-hidden="true">{ok && <Check className="size-3" />}</span>{text}</li>
}

const IMPORT_TIPS: Record<string, string[]> = {
  google: ["In Google, turn on 2-Step Verification for each account, then create an app password (Google Account › Security › App passwords).", "In Compact’s Import page choose Gmail / Google Workspace, and enter the address and that app password.", "Compact copies every label and keeps copying new mail until you switch."],
  microsoft: ["Make sure IMAP is allowed for the mailbox (Microsoft 365 admin center › Users › Mail › Manage email apps).", "In Compact’s Import page choose Outlook / Microsoft 365, and sign in with the address and its password or app password.", "Compact copies every folder and keeps copying new mail until you switch."],
  zoho: ["In Zoho Mail turn on IMAP access (Settings › Mail Accounts › IMAP) and create an application-specific password.", "In Compact’s Import page choose Zoho, and enter the address and that password."],
  other: ["Find your provider’s IMAP server name (often imap.yourprovider.com) and an app password if they offer one.", "In Compact’s Import page choose Other, and enter the server, address and password."],
  none: ["Nothing to bring over. Everyone starts with a fresh inbox."],
}

function ImportHelp({ provider }: { provider: string }) {
  const tips = IMPORT_TIPS[provider] ?? IMPORT_TIPS.other!
  return (
    <ol className="flex flex-col gap-3 rounded-lg border p-4 text-sm" data-import-tips={provider}>
      {tips.map((t, i) => <li key={i} className="flex gap-3"><span className="font-mono text-muted-foreground">{i + 1}</span><span>{t}</span></li>)}
    </ol>
  )
}

function TeamStep({ domain, locked, onDone }: { domain: string; locked: boolean; onDone: (anyInvited: boolean) => void }) {
  const [raw, setRaw] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<InviteResult[] | null>(null)
  const parsed = parseTeam(raw, domain)

  const invite = async () => {
    if (parsed.invalid.length) { setError(`These don’t look like addresses: ${parsed.invalid.join(", ")}`); return }
    if (!parsed.emails.length) { setError("Type at least one name or address."); return }
    setBusy(true); setError(null)
    try { setResults((await team.invite(parsed.emails.map((email) => ({ email })))).results); setRaw("") } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  const invited = results?.filter((r) => r.status === "invited") ?? []
  if (locked) {
    return (
      <StepFrame title="Invite your team" text={`Inviting people unlocks when ${domain} is proven to be yours.`}>
        <div className="flex items-start gap-3 rounded-lg border px-4 py-3 text-sm" data-team-locked>
          <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span className="text-muted-foreground">Anyone could type a domain, so Compact only creates addresses on {domain} once its DNS shows the ownership record from the domain step. Add it, and come back here from Admin › Overview.</span>
        </div>
        <Button variant="ghost" className="self-start" onClick={() => onDone(false)} data-skip>Skip for now</Button>
      </StepFrame>
    )
  }

  return (
    <StepFrame title="Invite your team" text={`Type the people who should have a Compact mailbox at ${domain}. Each gets a mailbox and an email with a link to choose their password.`}>
      {!results ? (
        <>
          <Field data-invalid={error ? true : undefined}>
            <FieldLabel htmlFor="team-emails">Names or addresses</FieldLabel>
            <Textarea id="team-emails" rows={4} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={`ada\nben@${domain}`} className="font-mono text-sm" data-team-input />
            <FieldDescription>One per line, or separated by commas. A name like <b className="font-medium">ada</b> becomes ada@{domain}.{parsed.emails.length > 0 && ` ${parsed.emails.length} ${parsed.emails.length === 1 ? "person" : "people"}.`}</FieldDescription>
            {error && <FieldError role="alert">{error}</FieldError>}
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg" className="h-10" onClick={() => void invite()} disabled={busy || !raw.trim()} data-team-invite>{busy ? <Loader2 className="animate-spin" /> : <UsersRound />} Invite</Button>
            <Button variant="ghost" className="ms-auto" onClick={() => onDone(false)} data-skip>Skip for now</Button>
          </div>
        </>
      ) : (
        <>
          <ul className="overflow-hidden rounded-lg border" data-team-results>
            {results.map((r) => (
              <li key={r.email} className="flex flex-wrap items-center gap-3 border-b px-4 py-3 text-sm last:border-b-0" data-invite-status={r.status}>
                <span className="min-w-0 flex-1 truncate font-mono">{r.email}</span>
                {r.status === "invited" ? (
                  <>
                    <span className="text-muted-foreground">{r.delivery === "failed" ? "Mailbox created; the email didn’t go out" : "Invited"}</span>
                    {r.link && <CopyLink link={r.link} />}
                  </>
                ) : <span className="text-muted-foreground">{r.status === "exists" ? "Already has a mailbox" : r.message}</span>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">Until your domain receives mail at Compact, an invitation may land in the person’s new Compact mailbox rather than the inbox they use today. Copy their link and send it to them directly if they don’t see it.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="lg" className="h-10" onClick={() => onDone(invited.length > 0)} data-team-continue>Continue <ArrowRight /></Button>
            <Button variant="ghost" onClick={() => setResults(null)}>Invite more</Button>
          </div>
        </>
      )}
    </StepFrame>
  )
}

function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button variant="outline" size="sm" data-invite-link={link} onClick={() => { void navigator.clipboard?.writeText(link).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
      {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy invite link"}
    </Button>
  )
}
