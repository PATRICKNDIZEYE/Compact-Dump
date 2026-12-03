// Settings › Notifications and Keyboard shortcuts.
import { useEffect, useState } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { ShortcutList } from "@/frame/TopBar"
import { ALL_TYPES, TYPES_KEY, type NoteKind, type NoteTypes } from "@/frame/notifications"
import { getPref, setPref } from "@/mail/editor/templatesStore"
import { RailCard, SettingsPage, ToggleRow, type SettingsCtx } from "./ui"

const KINDS: [NoteKind, string, string][] = [
  ["mail", "New mail from people", "Unread mail in your inbox from real people, not newsletters or automated senders."],
  ["invite", "Calendar invitations", "Invitations and updates that arrive by mail."],
  ["meeting", "Meetings starting soon", "15 minutes before an event on your calendar."],
  ["snooze", "Snoozed mail returning", "When a snoozed conversation comes back to your inbox."],
]

export function NotificationsPage({ ctx }: { ctx: SettingsCtx }) {
  const supported = typeof window !== "undefined" && "Notification" in window
  const [desktop, setDesktop] = useState(() => localStorage.getItem("fllare.notify") === "1" && supported && Notification.permission === "granted")
  const [perm, setPerm] = useState<string>(() => (supported ? Notification.permission : "unsupported"))
  const [types, setTypes] = useState<NoteTypes | null>(null)
  useEffect(() => { void getPref<Partial<NoteTypes>>(TYPES_KEY, ALL_TYPES).then((t) => setTypes({ ...ALL_TYPES, ...t })) }, [])

  const toggleDesktop = async (on: boolean) => {
    if (!on) { localStorage.setItem("fllare.notify", "0"); setDesktop(false); ctx.notify("Desktop notifications off"); return }
    if (!supported) { ctx.notify("This browser doesn’t support notifications."); return }
    const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission
    setPerm(p)
    if (p !== "granted") { ctx.notify("Notifications are blocked for this site in your browser’s settings."); return }
    localStorage.setItem("fllare.notify", "1"); setDesktop(true); ctx.notify("Desktop notifications on")
  }
  const setType = (k: NoteKind, v: boolean) => {
    if (!types) return
    const before = types
    const next = { ...types, [k]: v }
    setTypes(next)
    setPref(TYPES_KEY, next)
      .then(() => ctx.notify("Saved", () => { setTypes(before); void setPref(TYPES_KEY, before) }))
      .catch(() => { setTypes(before); ctx.notify("Couldn’t save. Try again.") })
  }
  return (
    <SettingsPage title="Notifications" description="What appears in the bell and, while Compact is in the background, on your desktop."
      rail={<RailCard title="This device">
        <p>{perm === "granted" ? "Your browser allows notifications from Compact." : perm === "denied" ? "Your browser is blocking notifications from Compact. Allow them in the site settings." : perm === "unsupported" ? "This browser doesn’t support notifications." : "Your browser will ask the first time you turn them on."}</p>
      </RailCard>}>
      <div className="rounded-lg border bg-card">
        <ToggleRow id="s-notify" label={desktop ? "Desktop notifications are on" : "Desktop notifications are off"} help="Applies to this device only." checked={desktop} onChange={(v) => void toggleDesktop(v)}
          locked={perm === "denied" ? "Blocked by your browser." : undefined} />
      </div>
      <section className="flex flex-col gap-3">
        <div><h2 className="text-sm font-semibold">Notify me about</h2><p className="mt-0.5 text-[13px] text-muted-foreground">Saved to your account; applies to the bell and to desktop notifications.</p></div>
        <div className="rounded-lg border bg-card" data-note-types>
          {!types ? <div className="p-4"><Skeleton className="h-40" /></div> : KINDS.map(([k, label, help]) => (
            <ToggleRow key={k} id={`s-note-${k}`} label={label} help={help} checked={types[k]} onChange={(v) => setType(k, v)} />
          ))}
        </div>
      </section>
    </SettingsPage>
  )
}

export function ShortcutsPage() {
  return (
    <SettingsPage title="Keyboard shortcuts" description="Work through Compact without the mouse. Press ? anywhere to see these." wide>
      <div className="rounded-lg border bg-card p-5"><ShortcutList /></div>
    </SettingsPage>
  )
}
