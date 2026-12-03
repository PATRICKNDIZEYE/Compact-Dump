// Settings › Signatures, Auto-reply, Forwarding & rules, Mail preferences. Real backends only:
// JMAP Identity, VacationResponse, the Sieve rules module (src/mail/rules.ts) and the synced prefs.
import { ArrowRight, Columns2, Filter } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Chip, Empty } from "@/admin/ui"
import type { JmapClient, Vacation } from "@/jmap"
import { RichEditor, type RichEditorHandle } from "@/mail/editor/RichEditor"
import { loadIdentities, saveSignature, signatureHtml, type SigIdentity } from "@/mail/editor/signatures"
import { syncedPrefs } from "@/mail/model"
import { compileSieve, forwardRule, installSieve, RULES_PREF, sieveSupported, type Rule } from "@/mail/rules"
import { FormCard, RailCard, SettingsPage, ToggleRow, useDirty, type SettingsCtx } from "./ui"

const errText = (e: unknown) => (e instanceof Error ? e.message : "Couldn’t save.")

/* ---------------- signatures ---------------- */

function SignatureCard({ client, identity, onSaved, ctx }: { client: JmapClient; identity: SigIdentity; onSaved: () => void; ctx: SettingsCtx }) {
  const ed = useRef<RichEditorHandle>(null)
  const initial = signatureHtml(identity)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [k, setK] = useState(0)
  useDirty(`sig-${identity.id}`, dirty)
  const save = async () => {
    setBusy(true); setError(null)
    try { await saveSignature(client, identity.id, ed.current?.getHtml() ?? ""); setDirty(false); setSaved(true); ctx.notify("Signature saved"); onSaved() }
    catch (e) { setError(errText(e)) }
    setBusy(false)
  }
  return (
    <FormCard title={identity.name ? `${identity.name} · ${identity.email}` : identity.email} dirty={dirty} busy={busy} saved={saved} onSave={() => void save()}
      onCancel={() => { setDirty(false); setK((x) => x + 1) }} footerLeft="Added to new messages, replies and forwards.">
      <div className="flex h-40 flex-col overflow-hidden rounded-md border bg-card" key={k} data-signature-editor>
        <RichEditor ref={ed} minimal initialHtml={initial} placeholder="Your name, role, links…" ariaLabel={`Signature for ${identity.email}`}
          uploadImage={() => Promise.reject(new Error("Images aren’t supported in signatures."))} vars={() => ({})}
          onChange={() => { setDirty((ed.current?.getHtml() ?? "") !== initial); setSaved(false) }} />
      </div>
      {error && <FieldError role="alert">{error}</FieldError>}
    </FormCard>
  )
}

export function SignaturesPage({ client, ctx }: { client: JmapClient; ctx: SettingsCtx }) {
  const [list, setList] = useState<SigIdentity[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = () => loadIdentities(client).then(setList).catch(() => setError("Couldn’t load your sending addresses."))
  useEffect(() => { void load() }, [client]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SettingsPage title="Signatures" description="One signature per sending address, added automatically when you write."
      rail={<RailCard title="Tips"><p className="text-muted-foreground">Keep it short: name, role and one link. Formatting and links work; images don’t.</p><p className="text-muted-foreground">You can also edit a signature from the composer’s ⋯ menu.</p></RailCard>}>
      {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
      {!list ? <Skeleton className="h-56" /> : list.length === 0 ? <Empty>No sending address on this account.</Empty> : list.map((i) => <SignatureCard key={i.id} client={client} identity={i} ctx={ctx} onSaved={() => void load()} />)}
    </SettingsPage>
  )
}

/* ---------------- auto-reply ---------------- */

const toInput = (iso: string | null) => (iso ? iso.slice(0, 10) : "")
const fromInput = (d: string, end = false) => (d ? `${d}T${end ? "23:59:59" : "00:00:00"}Z` : null)
const same = (a: Vacation, b: Vacation) => a.isEnabled === b.isEnabled && a.fromDate === b.fromDate && a.toDate === b.toDate && (a.subject ?? "") === (b.subject ?? "") && (a.textBody ?? "") === (b.textBody ?? "")

export function AutoReplyPage({ client, ctx }: { client: JmapClient; ctx: SettingsCtx }) {
  const [saved, setSaved] = useState<Vacation | null>(null)
  const [v, setV] = useState<Vacation | null>(null)
  const [busy, setBusy] = useState(false)
  const [ok, setOk] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    client.vacation().then((x) => { setSaved(x); setV(x) }).catch(() => { const x = { isEnabled: false, fromDate: null, toDate: null, subject: null, textBody: null }; setSaved(x); setV(x) })
  }, [client])
  const dirty = Boolean(v && saved && !same(v, saved))
  useDirty("vacation", dirty)
  const save = async () => {
    if (!v) return
    if (v.isEnabled && !v.textBody?.trim()) { setError("Write the reply people will receive."); return }
    setBusy(true); setError(null)
    try { await client.setVacation(v); setSaved(v); setOk(true); ctx.notify(v.isEnabled ? "Auto-reply is on" : "Auto-reply is off") }
    catch (e) { setError(errText(e)) }
    setBusy(false)
  }
  return (
    <SettingsPage title="Auto-reply" description="Reply automatically while you’re away. Each sender gets the reply once."
      rail={<RailCard title="Status">{saved ? <p>{saved.isEnabled ? <><b className="font-medium">On</b>{saved.toDate ? ` until ${new Date(saved.toDate).toLocaleDateString([], { dateStyle: "medium" })}` : ""}</> : "Off"}</p> : <Skeleton className="h-4" />}<p className="text-xs text-muted-foreground">Your mail rules keep working while auto-reply is on.</p></RailCard>}>
      {!v ? <Skeleton className="h-72" /> : (
        <FormCard dirty={dirty} busy={busy} saved={ok && !dirty} onSave={() => void save()} onCancel={() => { if (saved) setV(saved); setError(null) }}>
          <div className="-mx-4 -mt-4 border-b">
            <ToggleRow id="s-von" label={v.isEnabled ? "Automatic replies are on" : "Automatic replies are off"} help="Turn on, write your message, then save." checked={v.isEnabled} onChange={(x) => { setV({ ...v, isEnabled: x }); setOk(false) }} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field><FieldLabel htmlFor="s-from">First day (optional)</FieldLabel><Input id="s-from" type="date" value={toInput(v.fromDate)} onChange={(e) => setV({ ...v, fromDate: fromInput(e.target.value) })} /></Field>
            <Field><FieldLabel htmlFor="s-to">Last day (optional)</FieldLabel><Input id="s-to" type="date" value={toInput(v.toDate)} onChange={(e) => setV({ ...v, toDate: fromInput(e.target.value, true) })} /></Field>
          </div>
          <Field><FieldLabel htmlFor="s-vsub">Subject</FieldLabel><Input id="s-vsub" value={v.subject ?? ""} placeholder="Out of office" onChange={(e) => setV({ ...v, subject: e.target.value || null })} /></Field>
          <Field><FieldLabel htmlFor="s-vbody">Message</FieldLabel><Textarea id="s-vbody" rows={6} value={v.textBody ?? ""} placeholder="I’m away until Monday and will reply when I’m back." onChange={(e) => setV({ ...v, textBody: e.target.value || null })} /></Field>
          {error && <FieldError role="alert">{error}</FieldError>}
        </FormCard>
      )}
    </SettingsPage>
  )
}

/* ---------------- forwarding and rules ---------------- */

/** Compile and install the rules, then save them (same steps as Mail's Rules dialog). */
async function installRules(client: JmapClient, next: Rule[]) {
  if (!sieveSupported(client)) throw new Error("This server doesn’t support mail rules.")
  const boxes = await client.mailboxes()
  const role = (r: string) => boxes.find((b) => b.role === r)
  const box = (b?: { id: string; name: string }) => (b ? { id: b.id, name: b.name } : undefined)
  let archive = box(role("archive"))
  if (!archive && next.some((r) => r.enabled && r.actions.some((a) => a.type === "archive"))) archive = { id: await client.ensureMailbox("archive", "Archive"), name: "Archive" }
  await installSieve(client, compileSieve(next, { archive, trash: box(role("trash")), junk: box(role("junk")) }))
  await syncedPrefs.save(RULES_PREF, next)
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const summary = (r: Rule) => {
  const c = r.conditions.map((x) => `${x.field === "has-attachment" ? "has attachment" : `${x.field} ${x.op === "is" ? "is" : x.op === "not-contains" ? "doesn’t contain" : "contains"} “${x.value}”`}`).join(r.match === "any" ? " or " : " and ")
  const a = r.actions.map((x) => x.type === "forward" ? `forward to ${x.to}` : x.type === "label" ? `label ${x.name}` : x.type === "move" ? `move to ${x.name}` : x.type === "read" ? "mark read" : x.type).join(", ")
  return `${c || "Every message"} → ${a}`
}

export function ForwardingPage({ client, ctx, onOpenRules }: { client: JmapClient; ctx: SettingsCtx; onOpenRules?: () => void }) {
  const [rules, setRules] = useState<Rule[] | null>(null)
  const [to, setTo] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const supported = sieveSupported(client)
  useEffect(() => {
    syncedPrefs.load().catch(() => undefined).then(() => {
      const r = syncedPrefs.get<Rule[]>(RULES_PREF, [])
      setRules(r); setTo(r.find((x) => x.kind === "forward")?.actions.find((a) => a.type === "forward")?.to ?? "")
    })
  }, [])
  const fwd = rules?.find((r) => r.kind === "forward")
  const current = fwd?.actions.find((a) => a.type === "forward")
  const currentTo = current?.type === "forward" ? current.to : ""
  const dirty = to.trim().toLowerCase() !== currentTo.toLowerCase()
  useDirty("forwarding", dirty)
  const apply = async (next: Rule[], msg: string, undo?: Rule[]) => {
    setBusy(true); setError(null)
    try { await installRules(client, next); setRules(next); ctx.notify(msg, undo ? () => void installRules(client, undo).then(() => setRules(undo)) : undefined) }
    catch (e) { setError(errText(e)) }
    setBusy(false)
  }
  const saveForward = () => {
    if (!rules) return
    const addr = to.trim().toLowerCase()
    if (addr && !EMAIL.test(addr)) { setError("Enter a full email address."); return }
    const others = rules.filter((r) => r.kind !== "forward")
    void apply(addr ? [...others, forwardRule(addr, fwd?.id)] : others, addr ? `Forwarding to ${addr}` : "Forwarding off")
  }
  const filters = rules?.filter((r) => r.kind !== "forward") ?? []
  return (
    <SettingsPage title="Forwarding and rules" description="Forward your mail elsewhere and sort it automatically as it arrives." wide
      rail={undefined}>
      {!supported && <p className="text-[13px] text-destructive">This server doesn’t support mail rules, so forwarding and rules are unavailable.</p>}
      <FormCard title="Forwarding" dirty={dirty} busy={busy} onSave={saveForward} onCancel={() => { setTo(currentTo); setError(null) }}
        saveLabel={to.trim() || !fwd ? "Save forwarding" : "Turn off forwarding"} footerLeft={fwd ? <>Forwarding to <b className="font-medium text-foreground">{currentTo}</b></> : "Off"}>
        <Field>
          <FieldLabel htmlFor="s-fwd">Forward a copy of every message to</FieldLabel>
          <Input id="s-fwd" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@example.com" className="max-w-sm" disabled={!supported || !rules} />
          <FieldDescription>A copy always stays in your Compact inbox. Leave empty and save to stop forwarding.</FieldDescription>
        </Field>
        {fwd && (
          <div className="flex items-center gap-3"><Switch id="s-fwd-on" checked={fwd.enabled} disabled={busy} onCheckedChange={(v) => rules && void apply(rules.map((r) => (r.id === fwd.id ? { ...r, enabled: v } : r)), v ? "Forwarding resumed" : "Forwarding paused", rules)} />
            <label htmlFor="s-fwd-on" className="text-[13px]">{fwd.enabled ? "Forwarding is active" : "Forwarding is paused"}</label></div>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
      </FormCard>

      <section className="flex flex-col gap-3">
        <div className="flex items-end gap-3">
          <div className="flex-1"><h2 className="text-sm font-semibold">Rules</h2><p className="mt-0.5 text-[13px] text-muted-foreground">Run on the server, so they work even when Compact is closed.</p></div>
          {onOpenRules && <Button variant="outline" size="sm" onClick={onOpenRules}><Filter /> Edit rules in Mail</Button>}
        </div>
        <div className="rounded-lg border bg-card" data-rules-list>
          {rules === null ? <div className="p-4"><Skeleton className="h-16" /></div> : filters.length === 0 ? <Empty action={onOpenRules && <Button size="sm" onClick={onOpenRules}>Create a rule</Button>}>No rules yet.</Empty> : filters.map((r) => (
            <div key={r.id} className="flex min-h-12 items-center gap-3 border-b px-4 py-2 text-[13px] last:border-b-0">
              <div className="min-w-0 flex-1"><div className="flex items-center gap-2 font-medium">{r.name}{r.kind !== "filter" && <Chip className="capitalize">{r.kind}</Chip>}</div><div className="truncate text-xs text-muted-foreground">{summary(r)}</div></div>
              <Switch checked={r.enabled} disabled={busy || !supported} aria-label={`${r.name} on`} onCheckedChange={(v) => void apply(rules.map((x) => (x.id === r.id ? { ...x, enabled: v } : x)), v ? `“${r.name}” on` : `“${r.name}” off`, rules)} />
            </div>
          ))}
        </div>
      </section>
    </SettingsPage>
  )
}

/* ---------------- mail preferences ---------------- */

export const REMIND_HOURS = "mail.remind.hours"

export function MailPrefsPage({ ctx, onOpenSplits }: { ctx: SettingsCtx; onOpenSplits?: () => void }) {
  const [hours, setHours] = useState<number | null>(null)
  useEffect(() => { syncedPrefs.load().catch(() => undefined).then(() => setHours(syncedPrefs.get<number>(REMIND_HOURS, 72))) }, [])
  const set = (h: number) => {
    const before = hours ?? 72
    setHours(h)
    syncedPrefs.save(REMIND_HOURS, h).then(() => ctx.notify("Reminder delay saved", () => { setHours(before); void syncedPrefs.save(REMIND_HOURS, before) })).catch((e) => ctx.notify(errText(e)))
  }
  const opts = [[24, "1 day"], [48, "2 days"], [72, "3 days"], [120, "5 days"], [168, "1 week"], [336, "2 weeks"]] as const
  return (
    <SettingsPage title="Mail" description="How Compact handles your inbox.">
      <div className="rounded-lg border bg-card">
        <div className="flex min-h-14 items-center gap-6 border-b px-4 py-3">
          <div className="min-w-0 flex-1"><label htmlFor="s-remind" className="text-[13px] font-medium">“Remind me if no reply” waits</label><p className="mt-0.5 text-xs text-muted-foreground">When you tick it in the composer, the message comes back to your inbox if nobody answers in this time.</p></div>
          {hours === null ? <Skeleton className="h-8 w-32" /> : (
            <Select value={String(hours)} onValueChange={(v) => set(Number(v))}>
              <SelectTrigger id="s-remind" className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent>{(opts.some(([h]) => h === hours) ? opts : [...opts, [hours, `${hours} hours`] as const]).map(([h, l]) => <SelectItem key={h} value={String(h)}>{l}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </div>
        <div className="flex min-h-14 items-center gap-6 px-4 py-3">
          <div className="min-w-0 flex-1"><div className="text-[13px] font-medium">Split inbox</div><p className="mt-0.5 text-xs text-muted-foreground">Choose which tabs your inbox is split into (Important, Updates, newsletters…).</p></div>
          {onOpenSplits && <Button variant="outline" size="sm" onClick={onOpenSplits}><Columns2 /> Split settings <ArrowRight /></Button>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Undo send (10 seconds) and conversation view are always on.</p>
    </SettingsPage>
  )
}
