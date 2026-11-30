// One conversation row (spec §7.4–7.7). Split mode: 60px, two lines. Full list: 40px, one line.
// The row is a listitem with a full-size "open" button underneath; the checkbox and hover actions
// sit above it as siblings, so no interactive element is nested inside another.
import { AlarmClock, Archive, MailOpen, Mail, Paperclip, Star, Trash2 } from "lucide-react"
import { memo, type MouseEvent } from "react"

import { cn } from "@/lib/utils"
import { Checkbox } from "@/components/ui/checkbox"
import { IconBtn, LabelChip, PersonAvatar } from "@/frame/bits"
import type { Email, Mailbox } from "@/jmap"
import { backLabel, highlight, labelsOf, rowTime } from "@/mail/model"
import { SnoozeMenu } from "@/mail/SnoozeMenu"
import { displayName } from "@/util"

export type RowAction = "archive" | "trash" | "toggle-read" | "star"

interface Props {
  email: Email
  mode: "split" | "full"
  labels: Mailbox[]
  sentLike: boolean
  quiet: boolean
  open: boolean
  cursor: boolean
  checked: boolean
  selecting: boolean
  snoozedUntil?: string
  query?: string
  canArchive: boolean
  onOpen: (e: Email) => void
  onCheck: (e: Email, ev: { shift: boolean }) => void
  onAction: (a: RowAction, e: Email) => void
  onSnooze: (e: Email, until: Date) => void
  onDragIds: (e: Email) => string[]
}

function Hl({ text, q }: { text: string; q?: string }) {
  if (!q) return <>{text}</>
  return <>{highlight(text, q).map((p, i) => (p.hit ? <mark key={i} className="rounded-[2px] bg-highlight font-semibold text-inherit">{p.t}</mark> : p.t))}</>
}

export const MailRow = memo(function MailRow(p: Props) {
  const e = p.email
  const unread = !e.keywords?.$seen && !e.keywords?.$draft
  const strong = unread && !p.quiet
  const draft = Boolean(e.keywords?.$draft)
  const flagged = Boolean(e.keywords?.$flagged)
  const who = p.sentLike ? `To: ${displayName(e.to)}` : displayName(e.from)
  const whoEmail = (p.sentLike ? e.to : e.from)?.[0]?.email
  const count = (e.threadSize ?? 1) > 1 ? e.threadSize : 0
  const chips = labelsOf(e, p.labels)
  const time = p.snoozedUntil ? backLabel(new Date(p.snoozedUntil)) : rowTime(e.receivedAt)
  const subject = e.subject || "(no subject)"
  const full = p.mode === "full"
  const name = `${unread ? "Unread. " : ""}${who}. ${subject}. ${rowTime(e.receivedAt)}${count ? `. ${count} messages` : ""}`

  const check = (ev: MouseEvent) => { ev.stopPropagation(); p.onCheck(e, { shift: ev.shiftKey }) }
  const actions = (
    <div className={cn("row-actions absolute end-0 top-0 bottom-px z-20 hidden w-max items-center gap-0.5 ps-2 pe-3 group-hover/row:flex group-has-[:focus-visible]/row:flex", p.open ? "bg-brand-tint" : p.checked ? "bg-brand-tint-2" : "bg-panel")}>
      {p.canArchive && <IconBtn label="Archive" keys="E" onClick={() => p.onAction("archive", e)}><Archive /></IconBtn>}
      <IconBtn label="Delete" keys="#" onClick={() => p.onAction("trash", e)}><Trash2 /></IconBtn>
      <IconBtn label={unread ? "Mark as read" : "Mark as unread"} keys="U" onClick={() => p.onAction("toggle-read", e)}>{unread ? <MailOpen /> : <Mail />}</IconBtn>
      <SnoozeMenu onPick={(d) => p.onSnooze(e, d)}>
        <IconBtn label="Snooze" keys="H"><AlarmClock /></IconBtn>
      </SnoozeMenu>
    </div>
  )

  return (
    <div
      role="listitem"
      data-unread={unread ? "true" : undefined}
      data-open={p.open ? "true" : undefined}
      className={cn(
        "mail-item group/row relative flex select-none transition-colors duration-[120ms] ease-out",
        full ? "h-10 items-center" : "h-[60px]",
        p.open ? "bg-brand-tint" : p.checked ? "bg-brand-tint-2" : "bg-background hover:bg-panel",
      )}
    >
      <button
        type="button"
        aria-label={name}
        aria-current={p.open ? "true" : undefined}
        draggable
        onDragStart={(ev) => { ev.dataTransfer.setData("application/x-fllare-ids", p.onDragIds(e).join(",")); ev.dataTransfer.effectAllowed = "move" }}
        onClick={(ev) => { if (ev.detail > 0) ev.currentTarget.blur(); if (ev.metaKey || ev.ctrlKey || ev.shiftKey || p.selecting) p.onCheck(e, { shift: ev.shiftKey }); else p.onOpen(e) }}
        className="absolute inset-0 z-0 cursor-default outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      />
      {/* 3px bar slot: open (with tint) or keyboard cursor (bar only) */}
      {(p.open || p.cursor) && <span className="pointer-events-none absolute inset-y-0 start-0 z-10 w-[3px] bg-brand" aria-hidden="true" />}
      {/* unread dot centred in the 15px gutter */}
      {strong && <span className="pointer-events-none absolute start-[5px] z-10 size-1.5 rounded-full bg-brand" style={{ top: full ? 17 : 17 }} aria-hidden="true" />}
      {/* hairline, inset from the bar */}
      <span className="pointer-events-none absolute inset-x-0 start-4 bottom-0 h-px bg-border" aria-hidden="true" />

      {full ? (
        <div className="pointer-events-none relative z-10 flex h-10 w-full min-w-0 items-center ps-[15px] pe-4">
          <span className="pointer-events-auto flex size-4 items-center justify-center" onClick={(ev) => ev.stopPropagation()}>
            <Checkbox checked={p.checked} onClick={check} aria-label={`Select ${who}`} className="size-4 rounded-[4px] border-line-strong bg-card" />
          </span>
          <button type="button" aria-label={flagged ? "Unstar" : "Star"} aria-pressed={flagged} onClick={(ev) => { ev.stopPropagation(); p.onAction("star", e) }}
            className={cn("pointer-events-auto ms-2 inline-flex size-5 items-center justify-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring", flagged ? "mail-flag text-ink-2" : "text-muted-foreground/70 hover:text-foreground")}>
            <Star className={cn("size-4 stroke-[1.5]", flagged && "fill-current")} aria-hidden="true" />
          </button>
          <span className={cn("ms-3 w-[200px] shrink-0 truncate text-[13px]", strong ? "font-semibold text-foreground" : p.quiet ? "text-muted-foreground" : "text-ink-2")}>
            {who}{count ? <span className="ms-1 font-mono text-xs font-normal text-muted-foreground">{count}</span> : null}
          </span>
          <span className="ms-4 flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">
            {chips.slice(0, 2).map((l) => <LabelChip key={l.id} name={l.name} />)}
            {chips.length > 2 && <span className="font-mono text-[11px] text-muted-foreground">+{chips.length - 2}</span>}
            {draft && <span className="shrink-0 text-xs font-semibold text-destructive">Draft</span>}
            <span className="min-w-0 truncate">
              <span className={cn(strong ? "font-semibold text-foreground" : "text-ink-2")}><Hl text={subject} q={p.query} /></span>
              {e.preview && <span className="text-muted-foreground"> — <Hl text={e.preview} q={p.query} /></span>}
            </span>
          </span>
          <span className="ms-4 flex shrink-0 items-center gap-2 group-hover/row:invisible group-has-[:focus-visible]/row:invisible">
            {e.hasAttachment && <Paperclip className="size-3.5 stroke-[1.5] text-muted-foreground" aria-label="Has attachment" />}
            {p.snoozedUntil && <AlarmClock className="size-3.5 stroke-[1.5] text-muted-foreground" aria-label="Snoozed" />}
            <time dateTime={e.receivedAt} className={cn("w-14 text-end font-mono text-xs tabular-nums", strong ? "font-semibold text-foreground" : "text-muted-foreground")}>{time}</time>
          </span>
          <span className="pointer-events-auto">{actions}</span>
        </div>
      ) : (
        <div className="pointer-events-none relative z-10 flex w-full min-w-0 gap-2.5 py-2.5 ps-[15px] pe-4">
          <span className="pointer-events-auto relative flex size-6 shrink-0 items-center justify-center" onClick={(ev) => ev.stopPropagation()}>
            <span className={cn("absolute inset-0 flex items-center justify-center", (p.selecting || p.checked) ? "hidden" : "group-hover/row:hidden")}>
              <PersonAvatar name={who.replace(/^To: /, "")} email={whoEmail} size={24} />
            </span>
            <Checkbox checked={p.checked} onClick={check} aria-label={`Select ${who}`}
              className={cn("size-4 rounded-[4px] border-line-strong bg-card", (p.selecting || p.checked) ? "" : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100")} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex h-5 items-center gap-1.5">
              <span className={cn("min-w-0 truncate text-[13px]", strong ? "font-semibold text-foreground" : p.quiet ? "text-muted-foreground" : "text-ink-2")}>{who}</span>
              {count ? <span className="shrink-0 font-mono text-xs text-muted-foreground">({count})</span> : null}
              <span className="ms-auto flex shrink-0 items-center gap-1.5 ps-2">
                {flagged && <Star className="mail-flag size-3.5 fill-current stroke-[1.5] text-ink-2" aria-label="Starred" />}
                {e.hasAttachment && <Paperclip className="size-3.5 stroke-[1.5] text-muted-foreground" aria-label="Has attachment" />}
                {p.snoozedUntil && <AlarmClock className="size-3.5 stroke-[1.5] text-muted-foreground" aria-label="Snoozed" />}
                <time dateTime={e.receivedAt} className={cn("min-w-10 text-end font-mono text-xs tabular-nums", strong ? "font-semibold text-foreground" : "text-muted-foreground")}>{time}</time>
              </span>
            </span>
            <span className="flex h-5 items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-[13px]">
                {draft && <span className="me-1.5 text-xs font-semibold text-destructive">Draft</span>}
                <span className={cn(strong ? "font-semibold text-foreground" : "text-ink-2")}><Hl text={subject} q={p.query} /></span>
                {e.preview && <span className="text-muted-foreground"> — <Hl text={e.preview} q={p.query} /></span>}
              </span>
              {chips.slice(0, 2).map((l) => <LabelChip key={l.id} name={l.name} className="max-w-[96px]" />)}
              {chips.length > 2 && <span className="font-mono text-[11px] text-muted-foreground">+{chips.length - 2}</span>}
            </span>
          </span>
          <span className="pointer-events-auto">{actions}</span>
        </div>
      )}
    </div>
  )
})

/** Skeleton row at the exact row height (spec §11). */
export function SkeletonRow({ mode, phone }: { mode: "split" | "full"; phone?: boolean }) {
  const bar = "rounded-[4px] bg-panel-2 animate-[pulse_1.2s_ease-in-out_infinite]"
  if (phone) return (
    <div className="relative flex h-[72px] items-center gap-3 ps-3 pe-4" aria-hidden="true">
      <span className={cn(bar, "size-10 rounded-full")} />
      <span className="flex flex-1 flex-col gap-2"><span className="flex"><span className={cn(bar, "h-2.5 w-[120px]")} /><span className={cn(bar, "ms-auto h-2.5 w-8")} /></span><span className={cn(bar, "h-2.5 w-[200px]")} /><span className={cn(bar, "h-2.5 w-[240px]")} /></span>
      <span className="absolute inset-x-0 start-4 bottom-0 h-px bg-border" />
    </div>
  )
  if (mode === "full") return (
    <div className="relative flex h-10 items-center gap-3 ps-[15px] pe-4" aria-hidden="true">
      <span className={cn(bar, "size-4")} /><span className={cn(bar, "h-2.5 w-[120px]")} /><span className={cn(bar, "ms-16 h-2.5 w-[220px]")} /><span className={cn(bar, "ms-auto h-2.5 w-8")} />
      <span className="absolute inset-x-0 start-4 bottom-0 h-px bg-border" />
    </div>
  )
  return (
    <div className="relative flex h-[60px] gap-2.5 py-2.5 ps-[15px] pe-4" aria-hidden="true">
      <span className={cn(bar, "size-6 rounded-full")} />
      <span className="flex flex-1 flex-col justify-center gap-2.5">
        <span className="flex"><span className={cn(bar, "h-2.5 w-[120px]")} /><span className={cn(bar, "ms-auto h-2.5 w-8")} /></span>
        <span className={cn(bar, "h-2.5 w-[220px]")} />
      </span>
      <span className="absolute inset-x-0 start-4 bottom-0 h-px bg-border" />
    </div>
  )
}
