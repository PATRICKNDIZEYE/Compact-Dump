// The top-bar bell: a popover of real events, grouped Today / Earlier, with mark-all-read. Each item navigates.
import { Bell, CalendarClock, CalendarPlus, AlarmClock } from "lucide-react"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { CountBadge, Eyebrow, IconBtn, PersonAvatar } from "@/frame/bits"
import { groupNotes, isUnread, useNotifications, type Note } from "@/frame/notifications"
import type { Email, JmapClient } from "@/jmap"
import { rowTime } from "@/mail/model"

interface Props {
  client: JmapClient
  tick: number
  inboxId?: string
  me: string
  onOpenEmail: (e: Email) => void
  onOpenCalendar: () => void
}

function Lead({ n }: { n: Note }) {
  const cls = "flex size-6 shrink-0 items-center justify-center rounded-full bg-panel-2 text-ink-2 [&_svg]:size-3.5 [&_svg]:stroke-[1.5]"
  if (n.kind === "meeting") return <span className={cls} aria-hidden="true"><CalendarClock /></span>
  if (n.kind === "invite") return <span className={cls} aria-hidden="true"><CalendarPlus /></span>
  if (n.kind === "snooze") return <span className={cls} aria-hidden="true"><AlarmClock /></span>
  return <PersonAvatar name={n.title} email={n.email?.from?.[0]?.email} size={24} />
}

export function NotificationCentre(p: Props) {
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const go = (n: Note) => { if (n.email) p.onOpenEmail(n.email); else p.onOpenCalendar() }
  const nf = useNotifications({ client: p.client, tick: p.tick, inboxId: p.inboxId, me: p.me, onOpen: go })
  useEffect(() => { if (!open) return; setNow(new Date()); const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t) }, [open])
  const groups = groupNotes(nf.notes, now)
  const label = nf.unread ? `Notifications, ${nf.unread} new` : "Notifications"

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconBtn size={32} label={label} className="relative" data-bell>
          <Bell />
          {nf.unread > 0 && <CountBadge n={nf.unread} className="absolute -top-0.5 -end-0.5 ring-2 ring-background" />}
        </IconBtn>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] gap-0 rounded-lg p-0" aria-label="Notifications">
        <div className="flex h-10 items-center justify-between border-b ps-3 pe-1.5">
          <Eyebrow>Notifications</Eyebrow>
          <Button type="button" variant="ghost" size="xs" disabled={nf.unread === 0} onClick={nf.markAll}>Mark all read</Button>
        </div>
        {nf.notes.length === 0 ? (
          <p className="px-3 py-8 text-center text-[13px] text-muted-foreground">{nf.loaded ? "You’re all caught up. New mail from people, invitations and upcoming meetings show here." : "Loading…"}</p>
        ) : (
          <div className="max-h-[420px] overflow-y-auto py-1">
            {groups.map((g) => (
              <section key={g.label} aria-label={g.label}>
                <div className="px-3 pt-2 pb-1"><Eyebrow>{g.label}</Eyebrow></div>
                <ul>
                  {g.items.map((n) => {
                    const unread = isUnread(n, nf.seen)
                    const mins = n.kind === "meeting" ? Math.max(0, Math.ceil((n.at.getTime() - now.getTime()) / 60000)) : 0
                    return (
                      <li key={n.id}>
                        <button type="button" data-note={n.kind} data-unread={unread || undefined} onClick={() => { nf.markRead(n.id); setOpen(false); go(n) }}
                          className="flex w-full items-start gap-2.5 px-3 py-2 text-start outline-none hover:bg-panel focus-visible:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                          <Lead n={n} />
                          <span className="grid min-w-0 flex-1">
                            <span className={`truncate text-[13px] ${unread ? "font-semibold" : "font-medium text-ink-2"}`}>{n.title}</span>
                            <span className="truncate text-xs text-muted-foreground">{n.kind === "meeting" ? `${mins <= 0 ? "Starting now" : `Starts in ${mins} min`}${n.body ? ` · ${n.body}` : ""}` : n.kind === "invite" ? `Invitation · ${n.body}` : n.body}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5 pt-0.5">
                            <span className="font-mono text-xs text-muted-foreground">{n.kind === "meeting" ? new Date(n.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }) : rowTime(n.at.toISOString(), now)}</span>
                            {unread && <span className="size-1.5 rounded-full bg-foreground" aria-label="Unread" />}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
