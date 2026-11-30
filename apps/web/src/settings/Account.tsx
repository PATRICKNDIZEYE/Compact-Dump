// Settings › Profile and Appearance.
import { Building2 } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PersonAvatar } from "@/frame/bits"
import { Chip, Meter, size } from "@/admin/ui"
import type { Identity, JmapClient } from "@/jmap"
import { userTimeZone } from "@/calendarTime"
import { fmtHM } from "@/lib/timeFormat"
import { currentAppearance, saveAppearance, type Appearance } from "./appearance"
import { ChoiceRow, FormCard, RailCard, SettingsPage, useDirty, type SettingsCtx } from "./ui"

export function ProfilePage({ client, identity, isAdmin, onIdentity, onOpenAdmin, ctx }: {
  client: JmapClient; identity: Identity | null; isAdmin: boolean; onIdentity: (i: Identity) => void; onOpenAdmin?: () => void; ctx: SettingsCtx
}) {
  const [name, setName] = useState(identity?.name ?? "")
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [storage, setStorage] = useState<{ used: number; limit: number } | null>(null)
  useEffect(() => { client.storage().then(setStorage).catch(() => undefined) }, [client])
  const email = identity?.email ?? client.session.username
  const dirty = name.trim() !== (identity?.name ?? "") && Boolean(name.trim())
  useDirty("profile", dirty)
  const save = async () => {
    if (!identity) { setError("No sending identity on this account."); return }
    setBusy(true); setError(null)
    try { await client.updateIdentity(identity.id, { name: name.trim() }); onIdentity({ ...identity, name: name.trim() }); setSaved(true); ctx.notify("Profile saved") }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn’t save.") }
    setBusy(false)
  }
  const tz = userTimeZone()
  return (
    <SettingsPage title="Profile" description="How you appear to the people you email and work with."
      rail={<>
        <RailCard title="Your account">
          <div className="flex items-center gap-2"><PersonAvatar name={name || email} email={email} size={32} /><span className="min-w-0"><span className="block truncate font-medium">{name || email}</span><span className="block truncate text-xs text-muted-foreground">{email}</span></span></div>
          <div className="flex gap-1.5"><Chip>{isAdmin ? "Workspace admin" : "Member"}</Chip></div>
          {isAdmin && onOpenAdmin && <Button variant="link" size="sm" className="h-auto w-fit px-0" onClick={onOpenAdmin}><Building2 /> Admin console</Button>}
        </RailCard>
        {storage && storage.limit > 0 && (
          <RailCard title="Storage">
            <span className="font-mono text-xs tabular-nums">{size(storage.used)} of {size(storage.limit)}</span>
            <Meter used={storage.used} total={storage.limit} label="Storage used" />
            <span className="text-xs text-muted-foreground">Mail, contacts, calendars and files all count.</span>
          </RailCard>
        )}
      </>}>
      <section className="flex items-center gap-4">
        <PersonAvatar name={name || email} email={email} size={64} />
        <div className="text-[13px]"><p className="font-medium">Your picture is your initials</p><p className="text-muted-foreground">Photo uploads aren’t available yet; the colour comes from your address.</p></div>
      </section>
      <FormCard title="Name" dirty={dirty} busy={busy} saved={saved && !dirty} onSave={() => void save()} onCancel={() => setName(identity?.name ?? "")}>
        <Field>
          <FieldLabel htmlFor="s-name">Display name</FieldLabel>
          <Input id="s-name" value={name} onChange={(e) => { setName(e.target.value); setSaved(false) }} maxLength={120} className="max-w-sm" />
          <FieldDescription>Shown as the sender on mail you send.</FieldDescription>
        </Field>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      </FormCard>
      <div className="rounded-lg border bg-card">
        <div className="flex min-h-14 items-center gap-6 border-b px-4 py-3"><div className="flex-1"><div className="text-[13px] font-medium">Email address</div><p className="text-xs text-muted-foreground">Your admin manages addresses and aliases.</p></div><code className="font-mono text-[13px]" data-my-email>{email}</code></div>
        <div className="flex min-h-14 items-center gap-6 border-b px-4 py-3"><div className="flex-1"><div className="text-[13px] font-medium">Language</div><p className="text-xs text-muted-foreground">Fllare is in English for now.</p></div><span className="text-[13px]">English</span></div>
        <div className="flex min-h-14 items-center gap-6 px-4 py-3"><div className="flex-1"><div className="text-[13px] font-medium">Time zone</div><p className="text-xs text-muted-foreground">Taken from this device, so times are right wherever you are. Add a second zone in Calendar’s view options.</p></div><span className="text-[13px]">{tz.replace(/_/g, " ")}</span></div>
      </div>
    </SettingsPage>
  )
}

export function AppearancePage({ theme, onToggleTheme, ctx }: { theme: string; onToggleTheme: () => void; ctx: SettingsCtx }) {
  const [a, setA] = useState<Appearance>(currentAppearance)
  const set = <K extends keyof Appearance>(k: K, v: Appearance[K], label: string) => {
    const before = a[k]
    setA({ ...a, [k]: v })
    saveAppearance({ [k]: v } as Partial<Appearance>)
      .then(() => ctx.notify(`${label} saved`, () => { setA((x) => ({ ...x, [k]: before })); void saveAppearance({ [k]: before } as Partial<Appearance>) }))
      .catch(() => ctx.notify("Saved on this device; couldn’t sync to your account."))
  }
  const sample = new Date(2026, 10, 30, 14, 30)
  return (
    <SettingsPage title="Appearance" description="How Fllare looks and how dates and times are shown. Saved to your account."
      rail={<RailCard title="Preview">
        <div className="overflow-hidden rounded-md border bg-background">
          <div className="flex h-5 items-center gap-1 border-b bg-panel px-2"><span className="size-1.5 rounded-full bg-muted-foreground/40" /><span className="size-1.5 rounded-full bg-muted-foreground/40" /></div>
          <div className="flex h-20">
            <div className="w-6 border-e bg-panel" />
            <div className={a.mailLayout === "split" ? "w-1/2 border-e" : "flex-1"}>{[0, 1, 2].map((i) => <div key={i} className="mx-1.5 mt-1.5 h-2 rounded-sm bg-panel-2" />)}</div>
            {a.mailLayout === "split" && <div className="flex-1 p-1.5"><div className="h-2 w-2/3 rounded-sm bg-panel-2" /><div className="mt-1 h-1.5 rounded-sm bg-panel" /></div>}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">Times look like <b className="font-mono font-medium text-foreground">{a.timeFormat === "12h" ? "2:30 PM" : fmtHM(sample)}</b>; weeks start on {a.weekStart === "1" ? "Monday" : a.weekStart === "0" ? "Sunday" : "Saturday"}.</p>
      </RailCard>}>
      <div className="rounded-lg border bg-card">
        <ChoiceRow name="theme" label="Theme" help="Paper light or dark." value={theme === "t-dark" ? "dark" : "light"} options={[["light", "Light"], ["dark", "Dark"]]}
          onChange={() => { onToggleTheme(); ctx.notify("Theme changed", onToggleTheme) }} />
        <ChoiceRow name="layout" label="Mail layout" help="Open messages beside the list, or full width." value={a.mailLayout} options={[["split", "Reading pane"], ["full", "Full width"]]} onChange={(v) => set("mailLayout", v, "Mail layout")} />
      </div>
      <div className="rounded-lg border bg-card">
        <ChoiceRow name="time" label="Time format" help="Used across mail, calendar and Home." value={a.timeFormat} options={[["24h", "24-hour"], ["12h", "12-hour"]]} onChange={(v) => set("timeFormat", v, "Time format")} />
        <ChoiceRow name="week" label="Week starts on" help="For the calendar’s week and month views." value={a.weekStart} options={[["1", "Monday"], ["0", "Sunday"], ["6", "Saturday"]]} onChange={(v) => set("weekStart", v, "Week start")} />
        <ChoiceRow name="calview" label="Calendar opens in" value={a.calView} options={[["day", "Day"], ["week", "Week"], ["month", "Month"], ["agenda", "Agenda"]]} onChange={(v) => set("calView", v, "Calendar view")} />
        <ChoiceRow name="density" label="Calendar density" help="Height of an hour in day and week views." value={a.calDensity} options={[["compact", "Compact"], ["default", "Default"], ["roomy", "Roomy"]]} onChange={(v) => set("calDensity", v, "Calendar density")} />
      </div>
      <p className="text-xs text-muted-foreground">The accent colour is fixed so that selection, links and primary actions always look the same.</p>
    </SettingsPage>
  )
}
