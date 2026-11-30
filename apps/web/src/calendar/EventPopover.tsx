// Event popover (spec §5): calendar, title, when, join, location, guests with RSVP, notes, your RSVP.
import { Check, Clock3, Mail, MapPin, Pencil, Repeat, Trash2, Users, Video, X } from "lucide-react"
import { useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { IconBtn, PersonAvatar } from "@/frame/bits"
import { describeRule } from "@/calendarTime"
import { durationText, guestsOf, joinLabel, joinUrl, locationText, myStatus, rsvpCounts, whenText, type Occ, type PartStat } from "./model"
import { RsvpIcon, STATUS_LABEL } from "./ui"

interface Props {
  o: Occ
  calName: string
  color: string
  me: string[]
  tz: string
  canEdit: boolean
  canDelete: boolean
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onRsvp: (s: PartStat) => Promise<void>
  onEmail: () => void
  /** Rendered inside the phone bottom sheet. */
  sheet?: boolean
}

const URL_RE = /(https?:\/\/[^\s<>"')\]]+)/g

export function EventPopover({ o, calName, color, me, tz, canEdit, canDelete, onClose, onEdit, onDelete, onRsvp, onEmail, sheet }: Props) {
  const [more, setMore] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [busy, setBusy] = useState<PartStat | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ev = o.ev
  const guests = guestsOf(ev)
  const counts = rsvpCounts(guests)
  const mine = myStatus(ev, me)
  const organizer = guests.find((g) => g.organizer)
  const invited = mine !== null && !(organizer && me.includes(organizer.email))
  const link = joinUrl(ev)
  const loc = locationText(ev)
  const mins = Math.round((o.end.getTime() - o.start.getTime()) / 60000)
  const rule = ev.recurrenceRules?.[0]
  const zone = ev.timeZone && ev.timeZone !== tz && !o.allDay ? ev.timeZone : null
  const summary = [counts.yes && `${counts.yes} yes`, counts.no && `${counts.no} no`, counts.maybe && `${counts.maybe} maybe`, counts.pending && `${counts.pending} awaiting`].filter(Boolean).join(", ")
  const list = showAll ? guests : guests.slice(0, 6)

  const rsvp = async (s: PartStat) => {
    setBusy(s); setError(null)
    try { await onRsvp(s) } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t send your reply.") } finally { setBusy(null) }
  }

  return (
    <div className={cn("flex flex-col", sheet ? "max-h-[75svh]" : "max-h-[min(640px,calc(100vh-96px))]")} data-cal="popover">
      <div className="flex h-7 items-center gap-0.5 pointer-coarse:h-11">
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
        <span className="ms-1.5 min-w-0 flex-1 truncate text-xs text-ink-2">{calName}</span>
        {canEdit && <IconBtn label="Edit" keys="E" onClick={onEdit} data-cal="edit" className="pointer-coarse:size-11"><Pencil /></IconBtn>}
        {guests.length > 1 && <IconBtn label="Email guests" onClick={onEmail} data-cal="email-guests" className="pointer-coarse:size-11"><Mail /></IconBtn>}
        {canDelete && <IconBtn label="Delete" keys="⌫" onClick={onDelete} data-cal="delete" className="pointer-coarse:size-11"><Trash2 /></IconBtn>}
        <IconBtn label="Close" keys="Esc" onClick={onClose} className="pointer-coarse:size-11"><X /></IconBtn>
      </div>

      <div className="mt-2 min-h-0 overflow-y-auto">
        <h2 className={cn("text-base leading-snug font-semibold tracking-[-0.01em] break-words", (mine === "declined" || ev.status === "cancelled") && "line-through")} data-cal="popover-title">{o.title}</h2>
        {ev.status === "cancelled" && <p className="mt-1 text-xs font-medium text-destructive">This event was cancelled by the organiser.</p>}
        <div className="mt-2 flex items-start gap-2.5 text-[13px]">
          <Clock3 className="mt-0.5 size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0">
            <p data-cal="popover-when">{whenText(o)}</p>
            <p className="text-xs text-muted-foreground">
              {!o.allDay && durationText(mins)}
              {rule && <><span className="mx-1">·</span><Repeat className="inline size-3 -translate-y-px" aria-hidden="true" /> {describeRule(rule, ev.start)}</>}
              {zone && <><span className="mx-1">·</span>{zone.replace(/_/g, " ")}</>}
            </p>
          </div>
        </div>

        {link && (
          <div className="mt-3 flex items-center gap-2">
            <Button asChild size="sm" className="h-7 rounded-md bg-brand px-3 pointer-coarse:h-11 pointer-coarse:px-4 text-[13px] text-brand-foreground hover:bg-brand-hover">
              <a href={link} target="_blank" rel="noreferrer noopener" data-cal="join"><Video aria-hidden="true" /> {joinLabel(link)}</a>
            </Button>
            <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">{link.replace(/^https?:\/\//, "")}</span>
          </div>
        )}

        {loc && (
          <div className="mt-3 flex items-start gap-2.5 text-[13px]">
            <MapPin className="mt-0.5 size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
            {/^https?:\/\//i.test(loc) ? <a className="min-w-0 break-all text-brand underline-offset-2 hover:underline" href={loc} target="_blank" rel="noreferrer noopener">{loc}</a>
              : <a className="min-w-0 break-words underline-offset-2 hover:underline" href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(loc)}`} target="_blank" rel="noreferrer noopener">{loc}</a>}
          </div>
        )}

        {guests.length > 0 && (
          <div className="mt-3 flex items-start gap-2.5 text-[13px]" data-cal="guests">
            <Users className="mt-0.5 size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p><span className="font-medium">{guests.length} {guests.length === 1 ? "guest" : "guests"}</span> <span className="text-xs text-muted-foreground">{summary}</span></p>
              <ul className="mt-1">
                {list.map((g) => (
                  <li key={g.key} className="flex h-8 items-center gap-2 pointer-coarse:h-10" data-cal="guest" data-status={g.status}>
                    <span className="relative">
                      <PersonAvatar name={g.name || g.email} email={g.email} size={24} />
                      <RsvpIcon status={g.status} className="absolute -right-1 -bottom-1 size-3.5 outline-2 outline-popover [&_svg]:size-2" />
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {g.name || g.email}{me.includes(g.email) && <span className="text-muted-foreground"> (you)</span>}
                      {g.organizer && <span className="ms-1.5 text-xs text-muted-foreground">Organiser</span>}
                    </span>
                    <span className={cn("shrink-0 text-xs", g.status === "needs-action" ? "text-muted-foreground" : "text-ink-2")}>{STATUS_LABEL[g.status]}</span>
                  </li>
                ))}
              </ul>
              {guests.length > 6 && (
                <button type="button" onClick={() => setShowAll(!showAll)} className="text-xs font-medium text-brand underline-offset-2 hover:underline pointer-coarse:h-11">
                  {showAll ? "Show fewer" : `Show all ${guests.length}`}
                </button>
              )}
            </div>
          </div>
        )}

        {ev.description && (
          <div className="mt-3 border-t pt-3">
            <p className={cn("text-[13px] whitespace-pre-wrap text-ink-2 break-words", !more && "line-clamp-3")}>
              {ev.description.split(URL_RE).map((part, i) => i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="text-brand underline-offset-2 hover:underline">{part}</a> : part)}
            </p>
            {ev.description.length > 160 && <button type="button" onClick={() => setMore(!more)} className="text-xs font-medium text-brand underline-offset-2 hover:underline">{more ? "Show less" : "Show more"}</button>}
          </div>
        )}
      </div>

      {invited && ev.status !== "cancelled" && (
        <div className="mt-3 flex items-center gap-3 border-t pt-3" data-cal="rsvp">
          <span className="text-[13px] font-medium">Going?</span>
          <div className="ms-auto flex h-7 overflow-hidden rounded-md border pointer-coarse:h-11" role="radiogroup" aria-label="Your reply">
            {([["accepted", "Yes"], ["tentative", "Maybe"], ["declined", "No"]] as const).map(([s, label], i) => (
              <button key={s} type="button" role="radio" aria-checked={mine === s} disabled={busy !== null} onClick={() => void rsvp(s)} data-rsvp={s}
                className={cn("flex items-center gap-1 px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60", i > 0 && "border-s",
                  mine === s ? "bg-panel font-semibold text-foreground" : "text-ink-2 hover:bg-panel")}>
                {mine === s && s === "accepted" && <Check className="size-3.5 stroke-[2.5] text-brand" aria-hidden="true" />}
                {busy === s ? "Sending…" : label}
              </button>
            ))}
          </div>
        </div>
      )}
      {invited && <p className="mt-1.5 text-end text-[11px] text-muted-foreground">Your reply is emailed to {organizer?.name || organizer?.email || "the organiser"}.</p>}
      {error && <p role="alert" className="mt-2 rounded-md border border-destructive/40 px-2 py-1.5 text-xs text-destructive">{error}</p>}
    </div>
  )
}
