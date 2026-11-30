// Activity for a person or a company: emails, meetings, files and notes in one timeline (spec §3).
import { CalendarDays, FileText, Mail, MailOpen, Plus, Search, StickyNote, Trash2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { IconBtn } from "@/frame/bits"
import type { Attachment, JmapClient } from "@/jmap"
import { fileSize } from "@/mail/model"
import { allMeetings, mailWith, type MailItem, type MeetingItem } from "./api"
import { lc, monthKey, relTime, type Note } from "./model"
import { Bar, message } from "./ui"

export interface Activity {
  key: string
  kind: "email" | "meeting" | "note" | "file"
  at: string
  title: string
  sub?: string
  out?: boolean
  count?: number
  mailId?: string
  att?: Attachment
  noteId?: string
  upcoming?: boolean
}

export interface ActivityData { mail: MailItem[]; mailTotal: number; meetings: MeetingItem[] }

let meetingsCache: { at: number; p: Promise<Awaited<ReturnType<typeof allMeetings>>> } | null = null
/** Meetings are fetched once per minute and shared by every record. */
export function sharedMeetings(client: JmapClient) {
  if (!meetingsCache || Date.now() - meetingsCache.at > 60_000) meetingsCache = { at: Date.now(), p: allMeetings(client) }
  const p = meetingsCache.p
  p.catch(() => { meetingsCache = null })
  return p
}
export const forgetMeetings = () => { meetingsCache = null }

/** Load mail and meetings for a set of addresses. `reload` bumps to refetch. */
export function useActivity(client: JmapClient, emails: string[], me: string) {
  const [data, setData] = useState<ActivityData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [n, setN] = useState(0)
  const key = emails.map(lc).sort().join("|")
  useEffect(() => {
    let live = true
    setData(null); setError(null)
    if (!emails.length) { setData({ mail: [], mailTotal: 0, meetings: [] }); return }
    const set = new Set(emails.map(lc))
    Promise.all([mailWith(client, emails, me), sharedMeetings(client).catch(() => [])]).then(([m, ev]) => {
      if (!live) return
      setData({ mail: m.items, mailTotal: m.total, meetings: ev.filter((e) => e.emails.some((x) => set.has(x))) })
    }).catch((e) => { if (live) setError(message(e)) })
    return () => { live = false }
  }, [client, key, me, n]) // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, reload: useCallback(() => setN((x) => x + 1), []) }
}

export function buildActivity(d: ActivityData | null, notes: Note[], now = Date.now()): Activity[] {
  if (!d) return []
  const out: Activity[] = []
  for (const m of d.mail) {
    out.push({ key: `m:${m.id}`, kind: "email", at: m.at, title: m.subject, sub: m.preview, out: m.out, count: m.count, mailId: m.id })
    for (const a of m.attachments.slice(0, 4)) out.push({ key: `f:${m.id}:${a.blobId}`, kind: "file", at: m.at, title: a.name || "Attachment", sub: `${m.out ? "You sent" : "Received"} in “${m.subject}”${a.size ? ` · ${fileSize(a.size)}` : ""}`, att: a, mailId: m.id })
  }
  for (const e of d.meetings) out.push({ key: `e:${e.id}`, kind: "meeting", at: e.start, title: e.title, sub: `${e.allDay ? "All day" : `${new Date(e.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}–${new Date(e.end).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}`} · ${e.guests} ${e.guests === 1 ? "guest" : "guests"}`, upcoming: new Date(e.end).getTime() > now })
  for (const n of notes) out.push({ key: `n:${n.id}`, kind: "note", at: n.created ?? "1970-01-01T00:00:00Z", title: n.text, noteId: n.id })
  return out.sort((a, b) => b.at.localeCompare(a.at))
}

type Tab = "all" | Activity["kind"]
const TABS: { id: Tab; label: string }[] = [{ id: "all", label: "Activity" }, { id: "email", label: "Emails" }, { id: "meeting", label: "Meetings" }, { id: "note", label: "Notes" }, { id: "file", label: "Files" }]
const ICON = { email: Mail, meeting: CalendarDays, note: StickyNote, file: FileText }
const when = (iso: string) => new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })

export function Timeline({ items, loading, error, onRetry, notesEnabled, onAddNote, onDeleteNote, onOpenEmail, onOpenMeeting, onOpenFile, empty, noteAuthorFocus, stacked }: {
  items: Activity[]; loading: boolean; error: string | null; onRetry: () => void
  notesEnabled: boolean; onAddNote?: (text: string) => Promise<void>; onDeleteNote?: (id: string) => void
  onOpenEmail: (id: string) => void; onOpenMeeting: () => void; onOpenFile: (a: Attachment) => void
  empty: React.ReactNode
  /** Bumps when the Note action is pressed, to open the composer. */
  noteAuthorFocus?: number
  /** Phone record: no inner scroll, the page scrolls; the search field drops under the tabs. */
  stacked?: boolean
}) {
  const [tab, setTab] = useState<Tab>("all")
  const [q, setQ] = useState("")
  const [allUpcoming, setAllUpcoming] = useState(false)
  const [composing, setComposing] = useState(false)
  const [text, setText] = useState("")
  const [saving, setSaving] = useState(false)
  const [noteErr, setNoteErr] = useState<string | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (noteAuthorFocus) { setTab("note"); setComposing(true) } }, [noteAuthorFocus])
  useEffect(() => { if (composing) area.current?.focus() }, [composing])

  const counts = useMemo(() => { const c: Record<string, number> = { all: items.length }; for (const i of items) c[i.kind] = (c[i.kind] ?? 0) + 1; return c }, [items])
  const shown = useMemo(() => {
    const needle = lc(q)
    return items.filter((i) => (tab === "all" || i.kind === tab) && (!needle || `${i.title} ${i.sub ?? ""}`.toLowerCase().includes(needle)))
  }, [items, tab, q])
  const upcoming = shown.filter((i) => i.upcoming).sort((a, b) => a.at.localeCompare(b.at))
  const rest = shown.filter((i) => !i.upcoming)
  const groups: { label: string; rows: Activity[] }[] = []
  for (const i of rest) { const l = monthKey(i.at); const g = groups[groups.length - 1]; if (g?.label === l) g.rows.push(i); else groups.push({ label: l, rows: [i] }) }

  const save = async () => {
    if (!text.trim() || !onAddNote) return
    setSaving(true); setNoteErr(null)
    try { await onAddNote(text); setText(""); setComposing(false) } catch (e) { setNoteErr(message(e)) } finally { setSaving(false) }
  }

  const row = (i: Activity) => {
    const Icon = i.kind === "email" && !i.out ? MailOpen : ICON[i.kind]
    if (i.kind === "note") {
      return (
        <li key={i.key} className="group/note my-1 rounded-md border bg-card px-3 py-2.5">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <StickyNote className="size-3.5 stroke-[1.5]" aria-hidden="true" /><span className="font-medium text-ink-2">Note</span>
            <time dateTime={i.at} className="ms-auto font-mono">{i.at.startsWith("1970") ? "" : when(i.at)}</time>
            {onDeleteNote && <IconBtn label="Delete note" className="-me-1 opacity-0 group-hover/note:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" onClick={() => onDeleteNote(i.noteId!)}><Trash2 /></IconBtn>}
          </div>
          <p className="mt-1.5 text-[13px] leading-5 whitespace-pre-wrap">{i.title}</p>
        </li>
      )
    }
    const click = () => (i.kind === "email" ? onOpenEmail(i.mailId!) : i.kind === "meeting" ? onOpenMeeting() : onOpenFile(i.att!))
    const label = i.kind === "email" ? `Open email: ${i.title}` : i.kind === "meeting" ? `Open calendar: ${i.title}` : `Preview ${i.title}`
    return (
      <li key={i.key} data-activity={i.kind}>
        <button type="button" onClick={click} aria-label={label} className="flex h-10 w-full items-center gap-3 rounded-md px-2 text-start outline-none pointer-coarse:h-12 hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <Icon className="size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-[13px]">
            <span className="font-medium">{i.title}</span>
            {i.count && i.count > 1 ? <span className="ms-1.5 font-mono text-xs text-muted-foreground">{i.count} messages</span> : null}
            {i.sub && <span className="text-muted-foreground"> — {i.sub}</span>}
          </span>
          {i.kind === "email" && <span className="shrink-0 text-xs text-muted-foreground">{i.out ? "Sent" : "Received"}</span>}
          {i.upcoming && <span className="shrink-0 rounded-[4px] bg-brand-tint px-1.5 text-[11px] leading-5 font-medium text-brand">Upcoming</span>}
          <time dateTime={i.at} className="w-16 shrink-0 text-end font-mono text-xs text-muted-foreground">{relTime(i.at)}</time>
        </button>
      </li>
    )
  }

  return (
    <div className={cn("flex flex-col", stacked ? "-mx-4" : "min-h-0 flex-1")}>
      <div className={cn("flex shrink-0 items-stretch gap-1 border-b px-4", stacked ? "flex-col" : "min-h-10 flex-wrap")}>
        <div className={cn("flex h-10 items-stretch gap-1", stacked && "h-11 overflow-x-auto")} role="tablist" aria-label="Activity filters">
        {TABS.filter((t) => notesEnabled || t.id !== "note").map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn("relative flex shrink-0 items-center gap-1.5 px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", tab === t.id ? "font-semibold text-foreground" : "font-medium text-ink-2 hover:text-foreground")}>
            {t.label}<sup className="font-mono text-[10px] font-normal text-muted-foreground">{loading ? "" : counts[t.id] ?? 0}</sup>
            {tab === t.id && <span className="absolute inset-x-2.5 -bottom-px h-0.5 bg-brand" aria-hidden="true" />}
          </button>
        ))}
        </div>
        <div className={cn("relative", stacked ? "my-2 w-full" : "my-1.5 ms-auto w-52")}>
          <Search className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search activity" aria-label="Search activity"
            className="h-7 w-full rounded-md border bg-card ps-7 pe-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 pointer-coarse:h-11 pointer-coarse:text-base" />
        </div>
      </div>
      <div className={cn("px-4 py-3", !stacked && "min-h-0 flex-1 overflow-y-auto")} aria-live="polite">
        {notesEnabled && (composing ? (
          <div className="mb-3 rounded-md border bg-card p-2" data-note-composer>
            <textarea ref={area} value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Write a note. Only you can see it." aria-label="Note"
              onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setComposing(false) } else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") void save() }}
              className="w-full resize-none bg-transparent p-1 text-[13px] leading-5 outline-none placeholder:text-muted-foreground" />
            {noteErr && <p role="alert" className="px-1 pb-1 text-xs text-destructive">{noteErr}</p>}
            <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setComposing(false)}>Cancel</Button><Button size="sm" onClick={() => void save()} disabled={!text.trim() || saving}>Save note</Button></div>
          </div>
        ) : (
          <Button size="sm" variant="outline" className="mb-3 gap-1.5" onClick={() => setComposing(true)}><Plus />Create note</Button>
        ))}
        {error ? (
          <div role="alert" className="flex items-center gap-3 rounded-md border bg-panel px-3 py-2.5 text-[13px]">Couldn’t load activity. {error}<Button size="sm" variant="outline" className="ms-auto" onClick={onRetry}>Try again</Button></div>
        ) : loading ? (
          <div aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="flex h-10 items-center gap-3 px-2"><Bar className="size-4" /><Bar className="h-2.5 w-[55%]" /><Bar className="ms-auto h-2.5 w-10" /></div>)}</div>
        ) : !shown.length ? (
          <div className="py-10 text-center text-[13px] text-muted-foreground">{q || tab !== "all" ? "Nothing matches." : empty}</div>
        ) : (
          <>
            {upcoming.length > 0 && <Group label="Upcoming">{(allUpcoming ? upcoming : upcoming.slice(0, 5)).map(row)}{upcoming.length > 5 && <li><button type="button" onClick={() => setAllUpcoming(!allUpcoming)} className="h-8 rounded-md px-2 text-[13px] text-brand hover:underline">{allUpcoming ? "Show fewer" : `Show ${upcoming.length - 5} more upcoming`}</button></li>}</Group>}
            {groups.map((g) => <Group key={g.label} label={g.label}>{g.rows.map(row)}</Group>)}
          </>
        )}
      </div>
    </div>
  )
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mb-3">
      <h3 className="mb-1 px-2 font-mono text-[11px] tracking-[0.06em] text-muted-foreground uppercase">{label}</h3>
      <ul>{children}</ul>
    </section>
  )
}
