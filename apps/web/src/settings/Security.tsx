// Settings › Password & two-step, Sessions & activity, App passwords (settings spec §4.12–14).
import { KeyRound, Laptop, Lock, Monitor, Plus, ShieldCheck, Smartphone, Trash2 } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Confirm, CopyButton, Empty, ErrorBox, SecretDialog, Status, ago, device, stamp } from "@/admin/ui"
import { SigninResult } from "@/admin/UserDetail"
import { account, type AppPassword, type MySession, type MySignIn, type SecurityState, type SignInFacts } from "./api"
import { confirmWithProvider } from "@/sso"
import { CodeInput, QrCode, RecoveryCodes, groupSecret } from "./TwoStep"
import { RailCard, SettingsPage, useDirty, type SettingsCtx } from "./ui"

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")

/** 0–4 from length and variety; flat segmented bar. */
export function strength(p: string): number {
  if (!p) return 0
  let s = p.length >= 16 ? 3 : p.length >= 12 ? 2 : p.length >= 8 ? 1 : 0
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length
  if (kinds >= 3) s += 1
  if (/^(.)\1+$/.test(p) || /^(password|12345678|qwerty)/i.test(p)) s = 0
  return Math.min(4, s)
}

function PasswordCard({ min, ctx }: { min: number; ctx: SettingsCtx }) {
  const [cur, setCur] = useState("")
  const [next, setNext] = useState("")
  const [again, setAgain] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = Boolean(cur || next || again)
  useDirty("password", dirty)
  const s = strength(next)
  const problem = next && next.length < min ? `Use at least ${min} characters.` : again && again !== next ? "The new passwords don’t match." : null
  const save = async () => {
    if (problem || !cur || !next || next !== again) { setError(problem ?? "Fill in all three fields."); return }
    setBusy(true); setError(null)
    try { await account.changePassword(cur, next); setCur(""); setNext(""); setAgain(""); ctx.notify("Password changed. Your other sessions were signed out.") }
    catch (e) { setError(errText(e)) }
    setBusy(false)
  }
  return (
    <form className="rounded-lg border bg-card" onSubmit={(e) => { e.preventDefault(); void save() }} data-password-form>
      <header className="border-b px-4 py-2.5 text-[13px] font-semibold">Password</header>
      <div className="flex flex-col gap-4 px-4 py-4">
        <Field><FieldLabel htmlFor="pw-current">Current password</FieldLabel><Input id="pw-current" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} className="max-w-sm" /></Field>
        <Field>
          <FieldLabel htmlFor="pw-new">New password</FieldLabel>
          <Input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className="max-w-sm" aria-describedby="pw-strength" />
          <div className="flex max-w-sm items-center gap-2" id="pw-strength">
            <div className="flex flex-1 gap-1" aria-hidden="true">{[1, 2, 3, 4].map((i) => <span key={i} className={cn("h-1 flex-1 rounded-full", next && s >= i ? (s <= 1 ? "bg-destructive" : "bg-foreground") : "bg-panel-2")} />)}</div>
            <span className="w-16 text-end text-xs text-muted-foreground">{next ? ["Too weak", "Weak", "Fair", "Good", "Strong"][s] : ""}</span>
          </div>
          <FieldDescription>At least {min} characters. A few unrelated words make a strong, memorable password.</FieldDescription>
        </Field>
        <Field><FieldLabel htmlFor="pw-again">Confirm new password</FieldLabel><Input id="pw-again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className="max-w-sm" /></Field>
        {(error || problem) && <FieldError role="alert">{error ?? problem}</FieldError>}
      </div>
      <footer className="flex min-h-12 items-center gap-2 border-t px-4 py-2">
        <span className="text-xs text-muted-foreground">{dirty ? "Unsaved changes" : "Changing it signs you out everywhere else."}</span>
        <Button type="button" variant="outline" size="sm" className="ms-auto" disabled={!dirty || busy} onClick={() => { setCur(""); setNext(""); setAgain(""); setError(null) }}>Cancel</Button>
        <Button type="submit" size="sm" disabled={busy || !cur || !next || !again || Boolean(problem)}>{busy ? "Changing…" : "Change password"}</Button>
      </footer>
    </form>
  )
}

const PROVIDER_NAMES: Record<string, string> = { google: "Google", microsoft: "Microsoft", oidc: "your company sign-in" }

/** In an SSO session there is no password to change: say how this session signed in instead. */
function SsoCard({ st }: { st: SecurityState }) {
  const f = st.signIn!
  return (
    <section className="rounded-lg border bg-card" data-sso-card>
      <header className="flex items-center gap-2 border-b px-4 py-2.5 text-[13px] font-semibold">Sign-in<span className="ms-auto"><Status tone="ok">Single sign-on</Status></span></header>
      <div className="flex flex-col gap-3 px-4 py-4 text-[13px]">
        <p>You signed in with <b className="font-medium">{f.signedInWithName ?? PROVIDER_NAMES[f.signedInWith ?? ""]}</b>. Your workspace manages your password there, so there’s nothing to change here.</p>
        {f.identities.length > 0 && (
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground" data-my-identities>
            {f.identities.map((i, n) => <li key={n}>Connected to {PROVIDER_NAMES[i.provider] ?? i.provider} {ago(i.createdAt).toLowerCase()}{i.lastUsed ? ` · last used ${ago(i.lastUsed).toLowerCase()}` : ""}</li>)}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">Mail apps such as Outlook, Apple Mail, Thunderbird and phone mail apps can’t use single sign-on. Create an app password for each one in <b className="font-medium text-foreground">App passwords</b>.</p>
      </div>
    </section>
  )
}

/** For SSO sessions: sensitive changes need a recent confirmation from the provider. */
function ReauthNote({ facts, email, section }: { facts: SignInFacts; email: string; section: string }) {
  if (!facts.signedInWith) return null
  const name = facts.signedInWithName ?? PROVIDER_NAMES[facts.signedInWith]
  return facts.reauthLeft > 0
    ? <p className="text-xs text-muted-foreground" data-reauth-ok>You confirmed it’s you with {name} recently, so no password is needed.</p>
    : (
      <div className="flex flex-col gap-2 rounded-md border px-3 py-2.5 text-[13px]" data-reauth-needed>
        <p>For your security, confirm it’s you with {name} first. You’ll come straight back here.</p>
        <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => confirmWithProvider(facts.signedInWith!, email, section)} data-reauth>Confirm with {name}</Button>
      </div>
    )
}

function TwoStepCard({ st, reload, ctx }: { st: SecurityState; reload: () => void; ctx: SettingsCtx }) {
  const [setup, setSetup] = useState<{ secret: string; otpauth: string } | null>(null)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const [dialog, setDialog] = useState<null | "disable" | "regen">(null)
  const t = st.twoFactor
  const start = async () => { setError(null); setBusy(true); try { setSetup(await account.setup()) } catch (e) { setError(errText(e)) } setBusy(false) }
  const cancel = async () => {
    setBusy(true); setError(null)
    try { await account.cancelSetup(); setSetup(null); setCode(""); ctx.notify("Setup cancelled. Nothing was turned on.") }
    catch (e) { setError(errText(e)) }
    setBusy(false)
  }
  const confirm = async () => {
    setBusy(true); setError(null)
    try { const r = await account.enable(code); setCodes(r.recoveryCodes); setSetup(null); setCode(""); ctx.notify("Two-step sign-in is on"); reload() }
    catch (e) { setError(errText(e)); setCode("") }
    setBusy(false)
  }
  return (
    <section className="rounded-lg border bg-card" data-two-step-card>
      <header className="flex items-center gap-2 border-b px-4 py-2.5 text-[13px] font-semibold">Two-step sign-in
        <span className="ms-auto">{t.enabled ? <Status tone="ok">On</Status> : <Status tone="off">Off</Status>}</span></header>
      {codes ? (
        <div className="flex flex-col gap-3 px-4 py-4" data-new-codes>
          <p className="text-[13px]"><b className="font-medium">Save your recovery codes.</b> <span className="text-muted-foreground">If you lose your phone, each code signs you in once. They won’t be shown again.</span></p>
          <RecoveryCodes codes={codes} email={st.email} />
          <Button size="sm" className="w-fit" onClick={() => setCodes(null)}>I’ve saved them</Button>
        </div>
      ) : setup ? (
        <div className="flex flex-col gap-4 px-4 py-4" data-setup>
          <ol className="flex flex-col gap-1 text-[13px] text-ink-2"><li>1. Open an authenticator app (1Password, Google Authenticator, Microsoft Authenticator…).</li><li>2. Scan the code, or enter the key by hand.</li><li>3. Enter the 6-digit code the app shows.</li></ol>
          <div className="flex flex-wrap items-start gap-5">
            <QrCode text={setup.otpauth} size={168} />
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="text-[13px]"><span className="text-muted-foreground">Key</span><div className="flex items-center gap-1"><code className="font-mono text-xs break-all" data-secret>{groupSecret(setup.secret)}</code><CopyButton text={setup.secret} label="Copy key" /></div></div>
              <Field><FieldLabel htmlFor="tfa-code">Code from the app</FieldLabel><CodeInput id="tfa-code" value={code} onChange={setCode} autoFocus /></Field>
              {error && <FieldError role="alert">{error}</FieldError>}
              <div className="flex gap-2"><Button size="sm" disabled={busy || code.length !== 6} onClick={() => void confirm()}>{busy ? "Checking…" : "Turn on"}</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => void cancel()} data-cancel-2fa>Cancel setup</Button></div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex min-h-14 items-center gap-4 border-b px-4 py-3">
            <span className="flex size-8 items-center justify-center rounded-md bg-panel"><Smartphone className="size-4 stroke-[1.5]" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">Authenticator app</div><p className="text-xs text-muted-foreground">{t.enabled ? `Turned on ${t.enabledAt ? ago(t.enabledAt).toLowerCase() : ""}. You’ll enter a 6-digit code after your password.` : "After your password, enter a 6-digit code from your phone."}</p></div>
            {t.enabled ? (t.required
              ? <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="size-3.5" aria-hidden="true" />Required by your organisation</span>
              : <Button variant="outline" size="sm" onClick={() => setDialog("disable")}>Turn off</Button>)
              : <Button size="sm" onClick={() => void start()} disabled={busy || !t.available} data-enable-2fa>Set up</Button>}
          </div>
          {t.enabled && (
            <div className="flex min-h-14 items-center gap-4 border-b px-4 py-3">
              <span className="flex size-8 items-center justify-center rounded-md bg-panel"><KeyRound className="size-4 stroke-[1.5]" aria-hidden="true" /></span>
              <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">Recovery codes</div><p className="text-xs text-muted-foreground">{t.recoveryCodesLeft} of 10 unused. Each one signs you in once if you lose your phone.</p></div>
              <Button variant="outline" size="sm" onClick={() => setDialog("regen")}>Generate new</Button>
            </div>
          )}
          <p className="px-4 py-3 text-xs text-muted-foreground">
            {!t.available ? "Two-step sign-in isn’t available on this server yet." : t.required && !t.enabled ? "Your organisation requires it; you’ll be asked to set it up when you next sign in." : t.protectsMailApps ? "With two-step sign-in on, mail apps (Apple Mail, Outlook, Thunderbird) need an app password." : "Protects signing in to Compact on the web."}
          </p>
          {error && <p role="alert" className="px-4 pb-3 text-xs text-destructive">{error}</p>}
        </>
      )}
      {dialog && <SecondFactorDialog st={st} mode={dialog} onClose={() => setDialog(null)} onDone={(c) => { setDialog(null); if (c) setCodes(c); ctx.notify(c ? "New recovery codes ready" : "Two-step sign-in is off"); reload() }} />}
    </section>
  )
}

/** Re-authentication for turning two-step off (password + code) or minting recovery codes (code). */
function SecondFactorDialog({ st, mode, onClose, onDone }: { st: SecurityState; mode: "disable" | "regen"; onClose: () => void; onDone: (codes?: string[]) => void }) {
  const sso = st.signIn?.signedInWith ? st.signIn : null
  const [pw, setPw] = useState("")
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = async () => {
    setBusy(true); setError(null)
    try {
      if (mode === "disable") { await account.disable(sso ? null : pw, code); onDone() }
      else onDone((await account.recoveryCodes(code)).recoveryCodes)
    } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); void go() }} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{mode === "disable" ? "Turn off two-step sign-in?" : "Generate new recovery codes?"}</DialogTitle>
            <DialogDescription>{mode === "disable" ? "Your account will be protected by your password only. Confirm it’s you." : "Your old recovery codes stop working. Enter a code from your authenticator app."}</DialogDescription>
          </DialogHeader>
          {mode === "disable" && sso && <ReauthNote facts={sso} email={st.email} section="security" />}
          {mode === "disable" && !sso && <Field><FieldLabel htmlFor="re-pw">Password</FieldLabel><Input id="re-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus /></Field>}
          <Field><FieldLabel htmlFor="re-code">{mode === "disable" ? "Code from your app, or a recovery code" : "Code from your app"}</FieldLabel><CodeInput id="re-code" value={code} onChange={setCode} allowRecovery={mode === "disable"} autoFocus={mode === "regen"} /></Field>
          {error && <FieldError role="alert">{error}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" variant={mode === "disable" ? "destructive" : "default"} disabled={busy || !code || (mode === "disable" && (sso ? sso.reauthLeft <= 0 : !pw))} data-confirm-2fa>{busy ? "Checking…" : mode === "disable" ? "Turn off" : "Generate"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function SecurityPage({ ctx }: { ctx: SettingsCtx }) {
  const [st, setSt] = useState<SecurityState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => { setError(null); account.security().then(setSt).catch((e) => setError(errText(e))) }, [])
  useEffect(() => { load() }, [load])
  return (
    <SettingsPage title="Password and two-step sign-in" description="Keep your account secure."
      rail={<>
        <RailCard title="Your protection">
          {st ? <>
            <span className="flex items-center gap-2"><ShieldCheck className="size-4" aria-hidden="true" />{st.signIn?.signedInWith ? `${st.signIn.signedInWithName ?? "Single sign-on"}${st.twoFactor.enabled ? " + authenticator" : ""}` : st.twoFactor.enabled ? "Password + authenticator" : "Password only"}</span>
            <span className="text-xs text-muted-foreground">{st.twoFactor.enabled ? `${st.twoFactor.recoveryCodesLeft} recovery codes left.` : "Turning on two-step sign-in stops someone who knows your password."}</span>
          </> : <Skeleton className="h-10" />}
        </RailCard>
        <RailCard title="Good to know"><p className="text-xs text-muted-foreground">Changes to your password and two-step sign-in are recorded in your organisation’s audit log.</p></RailCard>
      </>}>
      {error && <ErrorBox message={error} onRetry={load} />}
      {!st ? <Skeleton className="h-72" /> : <>
        {st.signIn?.signedInWith ? <SsoCard st={st} /> : <PasswordCard min={st.minPasswordLength} ctx={ctx} />}
        {!st.signIn?.signedInWith && st.signIn?.breakGlass && (
          <p className="rounded-lg border bg-panel px-4 py-3 text-[13px] text-muted-foreground" data-break-glass-owner>
            Your workspace requires single sign-on. You’re a break-glass owner, so you can still sign in with your password and a two-step code if single sign-on is down. Keep both safe.
          </p>
        )}
        <TwoStepCard st={st} reload={load} ctx={ctx} />
      </>}
    </SettingsPage>
  )
}

/* ---------------- sessions and activity ---------------- */

const DeviceIcon = ({ agent }: { agent: string }) => {
  const I = /iPhone|Android/.test(agent) ? Smartphone : /Mac|Windows|Linux/.test(agent) ? Laptop : Monitor
  return <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-panel"><I className="size-4 stroke-[1.5]" aria-hidden="true" /></span>
}

export function SessionsPage({ ctx }: { ctx: SettingsCtx }) {
  const [list, setList] = useState<MySession[] | null>(null)
  const [signins, setSignins] = useState<MySignIn[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const load = useCallback(() => {
    setError(null)
    account.sessions().then(setList).catch((e) => setError(errText(e)))
    account.signins().then(setSignins).catch(() => setSignins([]))
  }, [])
  useEffect(() => { load() }, [load])
  const cur = list?.find((s) => s.current)
  const others = list?.filter((s) => !s.current) ?? []
  return (
    <SettingsPage title="Sessions and activity" description="Where you’re signed in to Compact, and recent sign-ins." wide>
      {error && <ErrorBox message={error} onRetry={load} />}
      <section className="flex flex-col gap-3">
        <div><h2 className="text-sm font-semibold">Sessions</h2><p className="mt-0.5 text-[13px] text-muted-foreground">Devices signed in to your account on the web.</p></div>
        {!list ? <Skeleton className="h-14" /> : cur && (
          <div className="flex min-h-14 items-center gap-3 rounded-lg border bg-card px-4 py-2.5" data-current-session>
            <DeviceIcon agent={cur.agent} />
            <div className="min-w-0 flex-1 text-[13px]"><div className="font-medium">{device(cur.agent)}</div><div className="text-xs"><span className="font-medium">This session</span><span className="text-muted-foreground"> · <span className="font-mono">{cur.ip || "unknown IP"}</span> · signed in {ago(cur.createdAt).toLowerCase()}</span></div></div>
          </div>
        )}
        {list && (
          <div className="rounded-lg border bg-card" data-other-sessions>
            <header className="flex h-10 items-center gap-3 border-b px-4 text-[13px]">
              <span className="flex-1 font-medium">{others.length} other {others.length === 1 ? "session" : "sessions"}</span>
              {others.length > 0 && <Button variant="ghost" size="sm" onClick={() => setConfirm(true)} data-revoke-all>Sign out all others</Button>}
            </header>
            {others.length === 0 ? <p className="px-4 py-3 text-[13px] text-muted-foreground">You’re not signed in anywhere else.</p> : (all ? others : others.slice(0, 5)).map((s) => (
              <div key={s.id} className="flex min-h-12 items-center gap-3 border-b px-4 py-2 last:border-b-0">
                <DeviceIcon agent={s.agent} />
                <div className="min-w-0 flex-1 text-[13px]"><div className="font-medium">{device(s.agent)}</div><div className="text-xs text-muted-foreground"><span className="font-mono">{s.ip || "unknown IP"}</span> · last seen {ago(s.lastSeen).toLowerCase()}</div></div>
                <Button variant="ghost" size="sm" onClick={() => void account.revoke(s.id).then(() => { ctx.notify("Signed out that session"); load() }).catch((e) => ctx.notify(errText(e)))}>Sign out</Button>
              </div>
            ))}
            {!all && others.length > 5 && <button type="button" onClick={() => setAll(true)} className="h-10 w-full border-t px-4 text-start text-[13px] text-brand">Show all</button>}
          </div>
        )}
      </section>
      <section className="flex flex-col gap-3">
        <div><h2 className="text-sm font-semibold">Recent sign-ins</h2><p className="mt-0.5 text-[13px] text-muted-foreground">Web sign-ins in the last 30 days. Something you don’t recognise? Sign out all other sessions and change your password.</p></div>
        <div className="overflow-hidden rounded-lg border bg-card">
          {!signins ? <div className="p-4"><Skeleton className="h-24" /></div> : signins.length === 0 ? <Empty>No sign-ins recorded yet.</Empty> : (
            <table className="w-full text-[13px]" data-my-signins>
              <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th className="w-40">Time</th><th>Result</th><th>Device</th><th>IP address</th></tr></thead>
              <tbody>{signins.slice(0, 30).map((s, i) => (
                <tr key={i} className="h-10 border-b last:border-b-0 [&>td]:px-4"><td className="font-mono text-xs text-muted-foreground">{stamp(s.at)}</td><td><SigninResult r={s.result} /></td><td>{device(s.agent)}</td><td className="font-mono text-xs">{s.ip || "—"}</td></tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </section>
      {confirm && <Confirm title="Sign out all other sessions?" action="Sign out others" onClose={() => setConfirm(false)}
        description="Every other browser signed in to your account will be signed out. This one stays signed in."
        onConfirm={async () => { const r = await account.revokeOthers(); setConfirm(false); ctx.notify(`Signed out ${r.count} ${r.count === 1 ? "session" : "sessions"}`); load() }} />}
    </SettingsPage>
  )
}

/* ---------------- app passwords ---------------- */

export function AppPasswordsPage({ ctx }: { ctx: SettingsCtx }) {
  const [list, setList] = useState<AppPassword[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [secret, setSecret] = useState<{ name: string; secret: string } | null>(null)
  const [deleting, setDeleting] = useState<AppPassword | null>(null)
  const [st, setSt] = useState<SecurityState | null>(null)
  const load = useCallback(() => {
    setError(null)
    account.appPasswords().then(setList).catch((e) => setError(errText(e)))
    account.security().then(setSt).catch(() => setSt(null))
  }, [])
  useEffect(() => { load() }, [load])
  return (
    <SettingsPage title="App passwords" description="Use Compact mail in another app, such as Apple Mail, Outlook or Thunderbird (IMAP and SMTP)." wide>
      {error && <ErrorBox message={error} onRetry={load} />}
      <div className="rounded-lg border bg-card" data-app-passwords>
        <header className="flex h-10 items-center gap-3 border-b px-4 text-[13px]">
          <span className="flex-1 font-medium">{list ? `${list.length} app ${list.length === 1 ? "password" : "passwords"}` : "App passwords"}</span>
          <Button size="sm" variant="ghost" onClick={() => setCreating(true)}><Plus /> Create app password</Button>
        </header>
        {!list ? <div className="p-4"><Skeleton className="h-12" /></div> : list.length === 0 ? <Empty action={<Button size="sm" onClick={() => setCreating(true)}>Create app password</Button>}>No app passwords. Create one to use Compact in another mail app.</Empty> : list.map((a) => (
          <div key={a.id} className="flex min-h-12 items-center gap-3 border-b px-4 py-2 last:border-b-0">
            <span className="flex size-8 items-center justify-center rounded-md bg-panel"><KeyRound className="size-4 stroke-[1.5]" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1 text-[13px]"><div className="font-medium">{a.name}</div><div className="text-xs text-muted-foreground">Created {ago(a.createdAt).toLowerCase()}{a.expiresAt ? ` · expires ${new Date(a.expiresAt).toLocaleDateString()}` : ""}</div></div>
            <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDeleting(a)}><Trash2 /> Revoke</Button>
          </div>
        ))}
      </div>
      {st?.signIn?.signedInWith && (
        <div className="rounded-lg border px-4 py-3 text-[13px]" data-sso-mail-apps>
          <p className="font-medium">You sign in with {st.signIn.signedInWithName ?? "single sign-on"}</p>
          <p className="mt-1 text-muted-foreground">Mail apps can’t sign in with your company account. Create an app password here for each app or phone, and use it in place of a password. Your workspace can revoke it at any time.</p>
        </div>
      )}
      <div className="rounded-lg border bg-panel px-4 py-3 text-[13px]">
        <p className="font-medium">Settings for your mail app</p>
        <p className="mt-1 text-muted-foreground">Username: your full email address. Password: the app password. Your mail app’s account setup asks for the incoming (IMAP) and outgoing (SMTP) server; your admin can give you those addresses.</p>
      </div>
      {creating && <CreateAppPassword st={st} onClose={() => setCreating(false)} onCreated={(n, s) => { setCreating(false); setSecret({ name: n, secret: s }); load() }} />}
      {secret && <SecretDialog title={`App password for ${secret.name}`} secret={secret.secret} onDone={() => setSecret(null)}
        description="Enter this in the app instead of your password. Copy it now: it won’t be shown again. Revoke it here if you stop using the app." />}
      {deleting && <Confirm title={`Revoke “${deleting.name}”?`} action="Revoke" destructive onClose={() => setDeleting(null)}
        description="The app using it will stop syncing mail until you give it a new app password."
        onConfirm={async () => { await account.deleteAppPassword(deleting.id); setDeleting(null); ctx.notify("App password revoked"); load() }} />}
    </SettingsPage>
  )
}

function CreateAppPassword({ st, onClose, onCreated }: { st: SecurityState | null; onClose: () => void; onCreated: (name: string, secret: string) => void }) {
  const sso = st?.signIn?.signedInWith ? st.signIn : null
  const [name, setName] = useState("")
  const [pw, setPw] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const go = async () => {
    setBusy(true); setError(null)
    try { const r = await account.createAppPassword(name.trim(), sso ? null : pw); onCreated(r.name, r.secret) } catch (e) { setError(errText(e)); setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); void go() }} className="grid gap-4">
          <DialogHeader><DialogTitle>Create an app password</DialogTitle><DialogDescription>Name it after the app or device so you know which to revoke later.</DialogDescription></DialogHeader>
          <Field><FieldLabel htmlFor="ap-name">Name</FieldLabel><Input id="ap-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Thunderbird on my laptop" maxLength={64} autoFocus /></Field>
          {sso && st ? <ReauthNote facts={sso} email={st.email} section="app-passwords" /> : (
            <Field><FieldLabel htmlFor="ap-pw">Your password</FieldLabel><Input id="ap-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /><FieldDescription>To confirm it’s you.</FieldDescription></Field>
          )}
          {error && <FieldError role="alert">{error}</FieldError>}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || !name.trim() || (sso ? sso.reauthLeft <= 0 : !pw)}>{busy ? "Creating…" : "Create"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

