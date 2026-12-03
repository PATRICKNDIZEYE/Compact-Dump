// Admin › Security › Single sign-on: Microsoft, Google and company (OIDC) sign-in, SSO-only with
// break-glass owners, just-in-time accounts, MFA trust, SCIM provisioning and linked identities.
import { KeyRound, Mail, RotateCw, Search, ShieldAlert } from "lucide-react"
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import type { AdminNav } from "@/Admin"
import { Chip, Confirm, CopyButton, Empty, ErrorBox, Mono, Panel, Row, SkeletonRows, Status, ago, errText } from "../ui"
import { PROVIDER_NAME, sso, type LinkedIdentity, type SsoPatch, type SsoSettings, type TestResult } from "./api"

type Save = (patch: SsoPatch, msg: string) => Promise<string | null>

export function SingleSignOn({ nav }: { nav: AdminNav }) {
  const [s, setS] = useState<SsoSettings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => { setError(null); sso.get().then(setS).catch((e) => setError(errText(e))) }, [])
  useEffect(() => { load() }, [load])

  /** Save a change; returns the error message (also announced) or null. */
  const save: Save = async (patch, msg) => {
    try {
      const next = await sso.save(patch)
      setS(next)
      const sync = next.credentialSync
      nav.notify(sync ? `${msg}. Mailbox passwords updated for ${sync.updated} ${sync.updated === 1 ? "person" : "people"}${sync.failed ? `, ${sync.failed} failed (see the audit log)` : ""}.` : msg)
      return null
    } catch (e) {
      const m = errText(e)
      nav.notify(m)
      return m
    }
  }

  if (error) return <ErrorBox message={error} onRetry={load} />
  if (!s) return <Skeleton className="h-96" />
  return (
    <div className="flex max-w-[760px] flex-col gap-5" data-sso-page>
      {!s.available.redirect && (
        <Notice icon={ShieldAlert} title="Single sign-on isn’t available on this server yet">
          Whoever runs Compact needs to set <Mono>FLLARE_OIDC_REDIRECT_BASE</Mono> (the public address people open Compact at). Until then no sign-in buttons are shown.
        </Notice>
      )}
      <Providers s={s} save={save} />
      <Connector s={s} save={save} />
      <Policy s={s} save={save} />
      <Provisioning s={s} nav={nav} reload={load} />
      <Identities nav={nav} />
      <Notice icon={Mail} title="Mail apps use app passwords">
        People who sign in with single sign-on don’t have a mailbox password. For Outlook, Apple Mail, Thunderbird and phone mail apps they create an app password in <i>Settings › Security › App passwords</i>.
      </Notice>
    </div>
  )
}

function Notice({ icon: Icon, title, children }: { icon: typeof Mail; title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg border bg-panel px-4 py-3 text-[13px]">
      <span className="flex items-center gap-2 font-medium"><Icon className="size-3.5" aria-hidden="true" />{title}</span>
      <p className="mt-1 text-muted-foreground">{children}</p>
    </div>
  )
}

function Toggle({ id, label, checked, disabled, onChange }: { id: string; label: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return <Switch id={id} aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
}

function ActiveStatus({ on, live }: { on: boolean; live: boolean }) {
  if (!on) return <Status tone="off">Off</Status>
  return live ? <Status tone="ok">On</Status> : <Status tone="warn">On, not usable yet</Status>
}

/* ---------------- Microsoft and Google ---------------- */

function Providers({ s, save }: { s: SsoSettings; save: Save }) {
  const [tenant, setTenant] = useState(s.config.microsoft.tenantId)
  const [hd, setHd] = useState(s.config.google.hostedDomain)
  const [msErr, setMsErr] = useState<string | null>(null)
  const [gErr, setGErr] = useState<string | null>(null)
  useEffect(() => { setTenant(s.config.microsoft.tenantId); setHd(s.config.google.hostedDomain) }, [s.config.microsoft.tenantId, s.config.google.hostedDomain])
  const ms = s.config.microsoft, g = s.config.google
  const saveMs = async (enabled: boolean, msg: string) => setMsErr(await save({ microsoft: { enabled, tenantId: tenant.trim() } }, msg))
  const saveG = async (enabled: boolean, msg: string) => setGErr(await save({ google: { enabled, hostedDomain: hd.trim() } }, msg))
  return (
    <Panel title="Sign in with Microsoft or Google" footer={s.redirectUri ? <>
      <span className="text-xs text-muted-foreground">Redirect URI</span>
      <Mono className="min-w-0 flex-1 truncate text-xs">{s.redirectUri}</Mono>
      <CopyButton text={s.redirectUri} label="Copy redirect URI" />
    </> : undefined}>
      <div data-sso-provider="microsoft">
        <Row label="Microsoft" htmlFor="sso-ms" help={s.available.microsoft
          ? "Work and school accounts from your Microsoft Entra tenant only. Personal Microsoft accounts are always refused."
          : <>Not set up on this server. Whoever runs Compact sets <Mono>FLLARE_OIDC_MICROSOFT_CLIENT_ID</Mono> and <Mono>FLLARE_OIDC_MICROSOFT_CLIENT_SECRET</Mono>.</>}>
          <ActiveStatus on={ms.enabled} live={s.active.includes("microsoft")} />
          <Toggle id="sso-ms" label="Sign in with Microsoft" checked={ms.enabled} disabled={!s.available.microsoft}
            onChange={(v) => void saveMs(v, v ? "Microsoft sign-in is on" : "Microsoft sign-in is off")} />
        </Row>
        {s.available.microsoft && (
          <Row label="Entra tenant ID" htmlFor="sso-tenant" help="Microsoft Entra admin center › Overview › Tenant ID. Only this tenant’s accounts can sign in.">
            <Input id="sso-tenant" value={tenant} onChange={(e) => setTenant(e.target.value)} placeholder="00000000-0000-0000-0000-000000000000"
              spellCheck={false} autoComplete="off" className="w-[300px] font-mono text-xs" aria-invalid={msErr ? true : undefined} aria-describedby={msErr ? "sso-ms-err" : undefined} />
            <Button variant="outline" size="sm" disabled={tenant.trim() === ms.tenantId} onClick={() => void saveMs(ms.enabled, "Tenant saved")}>Save</Button>
          </Row>
        )}
        {msErr && <FieldError id="sso-ms-err" className="border-b px-4 pb-3">{msErr}</FieldError>}
      </div>
      <div data-sso-provider="google">
        <Row label="Google" htmlFor="sso-google" help={s.available.google
          ? "Google Workspace accounts with a verified email on your Workspace domain. Personal Gmail accounts are always refused."
          : <>Not set up on this server. Whoever runs Compact sets <Mono>FLLARE_OIDC_GOOGLE_CLIENT_ID</Mono> and <Mono>FLLARE_OIDC_GOOGLE_CLIENT_SECRET</Mono>.</>}>
          <ActiveStatus on={g.enabled} live={s.active.includes("google")} />
          <Toggle id="sso-google" label="Sign in with Google" checked={g.enabled} disabled={!s.available.google}
            onChange={(v) => void saveG(v, v ? "Google sign-in is on" : "Google sign-in is off")} />
        </Row>
        {s.available.google && (
          <Row label="Google Workspace domain" htmlFor="sso-hd" help={`Your Google Workspace primary domain. Leave empty if it is ${s.domain}.`}>
            <Input id="sso-hd" value={hd} onChange={(e) => setHd(e.target.value)} placeholder={s.domain} spellCheck={false} autoComplete="off" className="w-[300px]"
              aria-invalid={gErr ? true : undefined} aria-describedby={gErr ? "sso-g-err" : undefined} />
            <Button variant="outline" size="sm" disabled={hd.trim() === g.hostedDomain} onClick={() => void saveG(g.enabled, "Workspace domain saved")}>Save</Button>
          </Row>
        )}
        {gErr && <FieldError id="sso-g-err" className="px-4 pb-3">{gErr}</FieldError>}
      </div>
    </Panel>
  )
}

/* ---------------- company connector ---------------- */

function Connector({ s, save }: { s: SsoSettings; save: Save }) {
  const c = s.config.oidc
  const init = useMemo(() => ({ name: c.name, issuer: c.issuer, clientId: c.clientId, emailClaim: c.emailClaim, nameClaim: c.nameClaim }), [c.name, c.issuer, c.clientId, c.emailClaim, c.nameClaim])
  const [f, setF] = useState(init)
  const [secret, setSecret] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [test, setTest] = useState<TestResult | null>(null)
  const [testing, setTesting] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setF(init) }, [init])
  const dirty = JSON.stringify(f) !== JSON.stringify(init) || secret.trim() !== ""
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const submit = async (enabled: boolean | undefined, msg: string) => {
    setBusy(true)
    const patch: SsoPatch = { oidc: { ...f, ...(secret.trim() ? { clientSecret: secret } : {}), ...(enabled !== undefined ? { enabled } : {}) } }
    const e = await save(patch, msg)
    setErr(e); setBusy(false)
    if (!e) setSecret("")
  }
  const runTest = async () => {
    setTesting(true); setTest(null)
    try { setTest(await sso.test(f.issuer.trim())) } catch (e) { setTest({ ok: false, code: "error", message: errText(e) }) }
    setTesting(false)
  }
  const field = (id: string, label: string, help: string, input: ReactNode) => <Row label={label} htmlFor={id} help={help}>{input}</Row>
  return (
    <Panel title="Company sign-in (OIDC)" action={<ActiveStatus on={c.enabled} live={s.active.includes("oidc")} />}
      footer={<>
        <span className="text-xs text-muted-foreground">{dirty ? "Unsaved changes" : c.enabled ? "People see “Continue with " + (c.name || "your company") + "”." : "Works with Okta, Microsoft Entra, Google Workspace, JumpCloud, Ping and Keycloak."}</span>
        <Button variant="outline" size="sm" className="ms-auto" disabled={!dirty || busy} onClick={() => void submit(undefined, "Company sign-in saved")}>Save</Button>
        {c.enabled
          ? <Button variant="outline" size="sm" disabled={busy} onClick={() => void submit(false, "Company sign-in is off")}>Turn off</Button>
          : <Button size="sm" disabled={busy || !s.available.redirect} onClick={() => void submit(true, "Company sign-in is on")}>Save and turn on</Button>}
      </>}>
      <div data-sso-provider="oidc">
        {!s.available.secretKey && <p className="border-b px-4 py-3 text-xs text-destructive">Storing a client secret needs <Mono>FLLARE_SECRET_KEY</Mono> on the server.</p>}
        {field("oidc-name", "Button name", "Shown as “Continue with …” on the sign-in page.",
          <Input id="oidc-name" value={f.name} onChange={set("name")} placeholder="Acme" maxLength={40} className="w-[300px]" />)}
        {field("oidc-issuer", "Issuer URL", "From your identity provider, e.g. https://acme.okta.com or https://login.microsoftonline.com/<tenant>/v2.0.",
          <>
            <Input id="oidc-issuer" value={f.issuer} onChange={set("issuer")} placeholder="https://acme.okta.com" spellCheck={false} autoComplete="off" className="w-[300px]" />
            <Button variant="outline" size="sm" data-test-connection disabled={!f.issuer.trim() || testing} onClick={() => void runTest()}>
              {testing && <RotateCw className="animate-spin" aria-hidden="true" />}Test connection
            </Button>
          </>)}
        {test && (
          <div className="border-b px-4 py-3 text-[13px]" role="status" data-test-result={test.ok ? "ok" : "failed"}>
            {test.ok ? (
              <div className="flex flex-col gap-1">
                <Status tone="ok">Connected. Found {test.signingKeys} signing {test.signingKeys === 1 ? "key" : "keys"}.</Status>
                <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                  <dt>Issuer</dt><dd className="font-mono break-all text-foreground">{test.issuer}</dd>
                  <dt>Authorization</dt><dd className="font-mono break-all">{test.authorizationEndpoint}</dd>
                  <dt>Token</dt><dd className="font-mono break-all">{test.tokenEndpoint}</dd>
                </dl>
              </div>
            ) : <Status tone="bad">{test.message}</Status>}
          </div>
        )}
        {field("oidc-client", "Client ID", "The application (client) ID of the app you created for Compact.",
          <Input id="oidc-client" value={f.clientId} onChange={set("clientId")} spellCheck={false} autoComplete="off" className="w-[300px] font-mono text-xs" />)}
        {field("oidc-secret", "Client secret", c.hasSecret ? "Saved and encrypted. Enter a new one to replace it." : "Stored encrypted; never shown again.",
          <>
            {c.hasSecret && !secret && <Status tone="ok">Saved</Status>}
            <Input id="oidc-secret" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={c.hasSecret ? "Replace secret" : ""} autoComplete="new-password" className="w-[220px]" />
          </>)}
        {field("oidc-email", "Email claim", "Which claim holds the work email. Usually email; preferred_username or upn for some Entra setups.",
          <Input id="oidc-email" value={f.emailClaim} onChange={set("emailClaim")} spellCheck={false} className="w-[200px] font-mono text-xs" />)}
        {field("oidc-namec", "Name claim", "Used for the display name of accounts created on first sign-in.",
          <Input id="oidc-namec" value={f.nameClaim} onChange={set("nameClaim")} spellCheck={false} className="w-[200px] font-mono text-xs" />)}
        {err && <FieldError className="px-4 py-3" role="alert">{err}</FieldError>}
      </div>
    </Panel>
  )
}

/* ---------------- policy ---------------- */

function Policy({ s, save }: { s: SsoSettings; save: Save }) {
  const c = s.config
  const [glass, setGlass] = useState<string[]>(c.breakGlass)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { setGlass(c.breakGlass) }, [c.breakGlass])
  const glassDirty = [...glass].sort().join(",") !== [...c.breakGlass].sort().join(",")
  const run = async (patch: SsoPatch, msg: string) => setErr(await save(patch, msg))
  const noTwoStep = s.admins.filter((a) => glass.includes(a.email) && !a.twoFactor)
  return (
    <Panel title="Sign-in policy">
      <div data-sso-only>
        <Row label="Require single sign-on (SSO only)" htmlFor="sso-only"
          help="Password sign-in stops for everyone except the break-glass owners, and mailbox passwords stop working in mail apps (people use app passwords).">
          <Status tone={c.ssoOnly ? "ok" : "off"}>{c.ssoOnly ? "Required" : "Optional"}</Status>
          <Toggle id="sso-only" label="Require single sign-on" checked={c.ssoOnly}
            onChange={(v) => void run({ ssoOnly: v, ...(v && glassDirty ? { breakGlass: glass } : {}) }, v ? "Single sign-on is now required" : "Passwords work again")} />
        </Row>
      </div>
      <div className="border-b px-4 py-3">
        <div className="text-[13px] font-medium" id="glass-label">Break-glass owners</div>
        <p className="mt-0.5 text-xs text-muted-foreground">If your identity provider is down, these admins can still sign in with their password and a two-step code. Every such sign-in is written to the audit log.</p>
        {s.admins.length === 0 ? <p className="mt-2 text-xs text-muted-foreground">No workspace admins on this domain.</p> : (
          <ul className="mt-2 flex flex-col gap-1.5" aria-labelledby="glass-label" data-break-glass>
            {s.admins.map((a) => (
              <li key={a.email} className="flex items-center gap-2 text-[13px]">
                <Checkbox id={`glass-${a.email}`} checked={glass.includes(a.email)}
                  onCheckedChange={(v) => setGlass(v ? [...glass, a.email] : glass.filter((x) => x !== a.email))} />
                <label htmlFor={`glass-${a.email}`} className="flex-1">{a.email}</label>
                {a.twoFactor ? <Status tone="ok">Two-step on</Status> : <Status tone="warn">No two-step yet</Status>}
              </li>
            ))}
          </ul>
        )}
        {noTwoStep.length > 0 && <p className="mt-2 text-xs text-muted-foreground">{noTwoStep.map((a) => a.email).join(", ")} will be asked to set up two-step sign-in at their next password sign-in.</p>}
        <div className="mt-2 flex justify-end">
          <Button variant="outline" size="sm" disabled={!glassDirty} onClick={() => void run({ breakGlass: glass }, "Break-glass owners saved")}>Save owners</Button>
        </div>
      </div>
      <Row label="Create accounts on first sign-in" htmlFor="sso-jit"
        help="Off: only people who already have a Compact mailbox (added by you or by provisioning) can sign in. On: a mailbox is created the first time someone from your identity provider signs in.">
        <Toggle id="sso-jit" label="Create accounts on first sign-in" checked={c.jit} onChange={(v) => void run({ jit: v }, v ? "Accounts are created on first sign-in" : "Only existing people can sign in")} />
      </Row>
      <Row label="Trust the identity provider’s MFA" htmlFor="sso-mfa"
        help="Skip Compact’s two-step code after single sign-on when the provider reports multi-factor sign-in (or reports no method at all). Turn on only if your provider enforces MFA.">
        <Toggle id="sso-mfa" label="Trust the identity provider’s MFA" checked={c.trustIdpMfa} onChange={(v) => void run({ trustIdpMfa: v }, v ? "Identity provider MFA is trusted" : "Compact’s two-step code applies after single sign-on")} />
      </Row>
      {err && <FieldError className="px-4 py-3" role="alert">{err}</FieldError>}
    </Panel>
  )
}

/* ---------------- SCIM ---------------- */

function Provisioning({ s, nav, reload }: { s: SsoSettings; nav: AdminNav; reload: () => void }) {
  const [confirm, setConfirm] = useState<"replace" | "revoke" | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const t = s.scim
  const generate = async () => {
    setBusy(true)
    try { const r = await sso.createScimToken(); setToken(r.token); nav.notify("Provisioning token created"); reload() } catch (e) { nav.notify(errText(e)) }
    setBusy(false)
  }
  return (
    <Panel title="Automatic provisioning (SCIM)" action={t.enabled ? <Status tone="ok">On</Status> : <Status tone="off">Off</Status>}>
      <Row label="Tenant URL" help="Paste this into your identity provider’s provisioning settings.">
        <Mono className="text-xs">{t.baseUrl}</Mono><CopyButton text={t.baseUrl} label="Copy tenant URL" />
      </Row>
      <Row label="Secret token" help={t.enabled ? `Ends in ${t.hint ?? "…"}. Created ${ago(t.createdAt)}${t.createdBy ? ` by ${t.createdBy}` : ""}; last used ${t.lastUsed ? ago(t.lastUsed) : "never"}.` : "Generate a token to let Okta or Microsoft Entra create, update and deactivate people."}>
        {t.enabled ? <>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => setConfirm("replace")}><KeyRound /> Replace</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm("revoke")}>Revoke</Button>
        </> : <Button size="sm" disabled={busy} onClick={() => void generate()}><KeyRound /> Generate token</Button>}
      </Row>
      {token && (
        <div className="border-b px-4 py-3" data-scim-token>
          <p className="text-[13px] font-medium">Copy this token now. It won’t be shown again.</p>
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border bg-panel px-3 py-2">
            <code className="font-mono text-xs break-all">{token}</code>
            <CopyButton text={token} withText label="Copy token" />
          </div>
          <div className="mt-2 flex justify-end"><Button variant="ghost" size="sm" onClick={() => setToken(null)}>I’ve copied it</Button></div>
        </div>
      )}
      <div className="grid gap-4 px-4 py-3 text-xs text-muted-foreground sm:grid-cols-2">
        <div>
          <p className="mb-1 font-medium text-foreground">Okta</p>
          Applications › your Compact app › Provisioning › Integration: SCIM connector base URL = Tenant URL, unique identifier = <Mono>userName</Mono>, authentication = HTTP Header with the token. Turn on Create Users, Update User Attributes and Deactivate Users.
        </div>
        <div>
          <p className="mb-1 font-medium text-foreground">Microsoft Entra</p>
          Enterprise applications › your Compact app › Provisioning › Automatic: Tenant URL and Secret Token as above, then Test Connection. Map <Mono>userPrincipalName</Mono> (or mail) to <Mono>userName</Mono>.
        </div>
        <p className="sm:col-span-2">userName must be the person’s work email on a domain of this workspace. Deactivating someone suspends them (sign-in, password and app passwords stop; mail keeps arriving). Deleting never destroys mail: the mailbox is suspended and kept.</p>
      </div>
      {confirm === "replace" && <Confirm title="Replace the provisioning token?" description="The current token stops working at once. Paste the new one into your identity provider straight away, or provisioning will fail."
        action="Replace token" onClose={() => setConfirm(null)} onConfirm={async () => { setConfirm(null); await generate() }} />}
      {confirm === "revoke" && <Confirm destructive title="Revoke the provisioning token?" description="Your identity provider can no longer create, update or deactivate people in Compact. People and mail are not changed."
        action="Revoke" onClose={() => setConfirm(null)} onConfirm={async () => { await sso.revokeScimToken(); setConfirm(null); nav.notify("Provisioning token revoked"); reload() }} />}
    </Panel>
  )
}

/* ---------------- linked identities ---------------- */

function Identities({ nav }: { nav: AdminNav }) {
  const [rows, setRows] = useState<LinkedIdentity[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState("")
  const [unlink, setUnlink] = useState<LinkedIdentity | null>(null)
  const load = useCallback(() => { setError(null); sso.identities().then(setRows).catch((e) => setError(errText(e))) }, [])
  useEffect(() => { load() }, [load])
  const shown = (rows ?? []).filter((r) => !q || r.email.includes(q.toLowerCase()) || r.subject.toLowerCase().includes(q.toLowerCase()))
  return (
    <Panel title="Linked identities" action={<span className="text-xs text-muted-foreground tabular-nums">{rows?.length ?? 0}</span>}>
      <div className="flex items-center gap-2 border-b px-4 py-2.5">
        <InputGroup className="h-8 w-64"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Person or identity" aria-label="Filter linked identities" /></InputGroup>
        <Button variant="ghost" size="sm" className="ms-auto" onClick={load}><RotateCw /> Refresh</Button>
      </div>
      {error ? <div className="p-4"><ErrorBox message={error} onRetry={load} /></div> : !rows ? <SkeletonRows n={2} /> : shown.length === 0 ? (
        <Empty>{rows.length === 0 ? "No one has signed in with single sign-on yet. Each person’s first sign-in links their identity to their mailbox." : "No match."}</Empty>
      ) : (
        <table className="w-full text-[13px]" data-sso-identities>
          <thead className="border-b text-xs text-muted-foreground"><tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Person</th><th>Provider</th><th>Identity</th><th>Linked</th><th>Last used</th><th className="w-20"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{shown.map((r) => (
            <tr key={r.id} className="h-11 border-b last:border-b-0 [&>td]:px-4">
              <td>{r.email}</td>
              <td><Chip className="whitespace-nowrap">{PROVIDER_NAME[r.provider] ?? r.provider}</Chip></td>
              <td className="max-w-[220px]"><span className="block truncate font-mono text-[11px] text-muted-foreground" title={`${r.issuer}${r.tenant ? ` · tenant ${r.tenant}` : ""} · ${r.subject}`}>{r.tenant ? `${r.tenant.slice(0, 8)}… / ` : ""}{r.subject}</span></td>
              <td className="text-muted-foreground">{ago(r.createdAt)}</td>
              <td className="text-muted-foreground">{r.lastUsed ? ago(r.lastUsed) : "—"}</td>
              <td className="text-end"><Button variant="ghost" size="sm" onClick={() => setUnlink(r)} aria-label={`Unlink ${PROVIDER_NAME[r.provider] ?? r.provider} from ${r.email}`}>Unlink</Button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      {unlink && <Confirm destructive title={`Unlink ${PROVIDER_NAME[unlink.provider] ?? unlink.provider} from ${unlink.email}?`}
        description="Their single sign-on sessions are signed out now. The next time they sign in with single sign-on, the identity is linked again under the usual rules (same work email, mailbox exists)."
        action="Unlink" onClose={() => setUnlink(null)}
        onConfirm={async () => { await sso.unlink(unlink.id); setUnlink(null); nav.notify(`Unlinked ${unlink.email}`); load() }} />}
    </Panel>
  )
}
