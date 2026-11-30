// Right context panel (spec §9): Person tab (header, details, recent conversations, shared files,
// upcoming meetings, private notes, company) and Thread tab (shared-inbox assignment, status and
// internal notes; participants, labels, files, rules for this conversation, activity).
import { BellOff, Ban, ChevronDown, ChevronRight, Copy, ExternalLink, FileText, Filter, Mail, Star, Trash2, UserPlus, UserRound, X } from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Checkbox } from "@/components/ui/checkbox"
import { IconBtn, LabelDot, PersonAvatar } from "@/frame/bits"
import type { Attachment, Email, EmailAddress, JmapClient, Mailbox } from "@/jmap"
import { listContacts, createContact, type Contact } from "@/apps/contacts/api"
import type { SharedThread } from "@/lib/api"
import { clock, domainOf, fileSize, labelsOf, MAX_NOTE, notesStore, prefs, rowTime, useSyncedPrefs } from "@/mail/model"
import { displayName } from "@/util"

interface Props {
  client: JmapClient
  thread: Email[] | null
  person: { name: string; email: string } | null
  me: string
  inboxId: string
  labels: Mailbox[]
  people: { name: string; email: string }[]
  vips: string[]
  overlay?: boolean
  /** Phone: a full-screen page. */
  phone?: boolean
  onClose: () => void
  onCompose: (to: string) => void
  onOpenEmail: (e: Email) => void
  onSearchPerson: (email: string) => void
  onLabel: (id: string, on: boolean) => void
  onVip: (email: string, on: boolean) => void
  onDownload: (a: Attachment) => Promise<void>
  notify: (t: string) => void
  /** Set when the open conversation is in a shared inbox. */
  shared?: SharedCtx | null
  rules?: { muted: boolean; blocked: boolean; onCreateFilter: () => void; onMute: () => void; onBlock: () => void } | null
}

export interface SharedCtx {
  me: string
  members: { email: string; name: string }[]
  state: SharedThread | null
  error: string | null
  onRetry: () => void
  onAssign: (email: string | null) => void
  onStatus: (s: "open" | "done") => void
  onAddNote: (body: string) => Promise<boolean>
  onDeleteNote: (id: number) => void
}

function Section({ id, title, count, children, action }: { id: string; title: string; count?: number; children: ReactNode; action?: ReactNode }) {
  const [open, setOpen] = useState(() => prefs.get(`ctx.${id}`, true))
  return (
    <section className="border-b px-4 py-1">
      <div className="flex h-10 items-center gap-2">
        <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); prefs.set(`ctx.${id}`, !open) }}
          className="flex flex-1 items-center gap-2 text-start text-[11px] font-semibold tracking-[0.06em] text-foreground uppercase outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {title}
          {count !== undefined && <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-[4px] bg-brand-tint px-1 font-mono text-[11px] font-normal text-brand">{count}</span>}
          <span className="ms-auto text-muted-foreground">{open ? <ChevronDown className="size-3.5" aria-hidden="true" /> : <ChevronRight className="size-3.5" aria-hidden="true" />}</span>
        </button>
        {action}
      </div>
      {open && <div className="pb-3">{children}</div>}
    </section>
  )
}

function Row({ k, v, onAdd }: { k: string; v?: ReactNode; onAdd?: () => void }) {
  return (
    <div className="flex min-h-8 items-center text-[13px]">
      <span className="w-[40%] shrink-0 truncate text-muted-foreground">{k}</span>
      {v ? <span className="min-w-0 flex-1 truncate text-foreground">{v}</span>
        : <button type="button" onClick={onAdd} className="text-muted-foreground hover:text-foreground">+ Add</button>}
    </div>
  )
}

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : undefined)

interface PersonData {
  contact: Contact | null
  recent: Email[]
  total: number
  first?: string
  last?: string
  files: { a: Attachment; e: Email }[]
  meetings: { title: string; start: Date; time: string }[]
  offset: string | null
}

export function ContextPanel(p: Props) {
  const prefsVersion = useSyncedPrefs()
  const [tab, setTab] = useState<"person" | "thread">(p.shared ? "thread" : "person")
  const [data, setData] = useState<PersonData | null>(null)
  const [note, setNote] = useState("")
  const [saved, setSaved] = useState(false)
  const [dirty, setDirty] = useState(false)
  const email = p.person?.email ?? ""
  // Show the stored note (it may arrive after the panel opens) until the user starts typing.
  useEffect(() => { setDirty(false); setSaved(false) }, [email])
  useEffect(() => { if (!dirty && email) setNote(notesStore.get(email)) }, [email, dirty, prefsVersion])

  const [loadError, setLoadError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    setData(null); setLoadError(false)
    if (!email) return
    let live = true
    const c = p.client
    const now = new Date()
    const iso = (d: Date) => d.toISOString().replace(/\.\d+Z$/, "Z")
    // Mail facts come from one batched request, retried once; a failure shows an error, never a false "0".
    const mail = () => c.personMail(email).catch(() => new Promise((r) => setTimeout(r, 600)).then(() => c.personMail(email)))
    Promise.all([
      mail(),
      listContacts(c).catch(() => [] as Contact[]),
      c.eventsWithPeople(iso(now), iso(new Date(now.getTime() + 60 * 86400000))).catch(() => []),
    ]).then(([m, contacts, events]) => {
      if (!live) return
      const contact = contacts.find((x) => x.emails.some((e) => e.toLowerCase() === email.toLowerCase())) ?? null
      const files = m.files.flatMap((e) => (e.attachments ?? []).filter((a) => a.disposition !== "inline" || !a.cid).map((a) => ({ a, e }))).slice(0, 6)
      const firstName = (p.person?.name ?? "").toLowerCase().split(" ")[0] ?? ""
      const meetings = events
        .filter((ev) => Object.values(ev.participants ?? {}).some((x) => (x.email ?? Object.values(x.sendTo ?? {})[0] ?? "").toLowerCase().replace(/^mailto:/, "") === email.toLowerCase())
          || (firstName.length > 2 && `${ev.title ?? ""} ${ev.description ?? ""}`.toLowerCase().includes(firstName)))
        .map((ev) => { const start = new Date(ev.start); return { title: ev.title || "Untitled event", start, time: ev.showWithoutTime ? "All day" : clock(start) } })
        .filter((x) => x.start.getTime() >= now.getTime() - 3600000)
        .sort((a, b) => a.start.getTime() - b.start.getTime()).slice(0, 3)
      const sentAt = (m.lastFrom as (Email & { sentAt?: string }) | undefined)?.sentAt
      const offset = sentAt?.match(/([+-]\d{2}):?(\d{2})$/) ? sentAt.slice(-6) : null
      setData({ contact, recent: m.recent, total: m.total, first: m.first, last: m.last, files, meetings, offset })
    }).catch(() => { if (live) setLoadError(true) })
    return () => { live = false }
  }, [email, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!email) return
    if (!dirty) return
    const t = setTimeout(() => { if (note !== notesStore.get(email)) { notesStore.set(email, note); setSaved(true) } }, 500)
    return () => clearTimeout(t)
  }, [note, email, dirty])

  const localTime = useMemo(() => {
    if (!data?.offset) return null
    const m = data.offset.match(/([+-])(\d{2}):?(\d{2})/)
    if (!m) return null
    const mins = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
    const d = new Date(Date.now() + (mins + new Date().getTimezoneOffset()) * 60000)
    return `${clock(d)} local`
  }, [data?.offset])

  const domain = domainOf(email)
  const company = data?.contact?.company || (domain && !/gmail|outlook|hotmail|yahoo|icloud|proton/.test(domain) ? domain.split(".")[0]!.replace(/^./, (c) => c.toUpperCase()) : "")
  const colleagues = p.people.filter((x) => domainOf(x.email) === domain && x.email.toLowerCase() !== email.toLowerCase())
  const isVip = p.vips.some((v) => v.toLowerCase() === email.toLowerCase())

  const participants = useMemo(() => {
    const roles = new Map<string, { a: EmailAddress; role: string }>()
    for (const e of p.thread ?? []) {
      for (const a of e.from ?? []) if (!roles.has(a.email.toLowerCase())) roles.set(a.email.toLowerCase(), { a, role: "From" })
      for (const a of e.to ?? []) if (!roles.has(a.email.toLowerCase())) roles.set(a.email.toLowerCase(), { a, role: "To" })
      for (const a of e.cc ?? []) if (!roles.has(a.email.toLowerCase())) roles.set(a.email.toLowerCase(), { a, role: "Cc" })
    }
    return [...roles.values()]
  }, [p.thread])
  const threadFiles = (p.thread ?? []).flatMap((e) => (e.attachments ?? []).filter((a) => a.disposition !== "inline" || !a.cid).map((a) => ({ a, e })))
  const threadLabelIds = new Set((p.thread ?? []).flatMap((e) => labelsOf(e, p.labels).map((l) => l.id)))
  const threadId = p.thread?.[0]?.threadId ?? ""
  const sh = p.shared?.state
  const nameOf = (email: string | null | undefined) => (email ? (p.shared?.members.find((m) => m.email === email)?.name ?? email) : "")
  const activity = [
    ...(sh?.updatedAt ? [{ at: sh.updatedAt, text: `${nameOf(sh.updatedBy)} ${sh.assignee ? `assigned it to ${nameOf(sh.assignee)}` : "unassigned it"}` }] : []),
    ...(sh?.notes ?? []).map((n) => ({ at: n.createdAt, text: `${nameOf(n.author)} added a note` })),
    ...(p.thread ?? []).map((e) => ({ at: e.receivedAt, text: `${displayName(e.from)} ${e.from?.[0]?.email?.toLowerCase() === p.me.toLowerCase() ? "sent a reply" : "wrote"}` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8)

  const addContact = async () => {
    try {
      await createContact(p.client, { name: p.person?.name ?? email, email, phone: "", company, title: "", notes: "" })
      p.notify("Added to Contacts")
      setData((d) => (d ? { ...d, contact: { id: "new", name: p.person?.name ?? email, emails: [email], phones: [], company, title: "", notes: "", noteList: [], groups: [], address: "", website: "", source: "book" } } : d))
    } catch (e) { p.notify(e instanceof Error ? e.message : "Couldn’t add the contact") }
  }

  return (
    <aside aria-label="Details" className={cn("flex h-full w-[320px] shrink-0 flex-col overflow-hidden border-s bg-panel", p.overlay && "fixed top-12 end-0 bottom-0 z-40", p.phone && "fixed inset-0 top-0 z-[56] w-full border-s-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]")}>
      <div className="flex h-10 shrink-0 items-stretch border-b px-2">
        <div className="flex items-stretch" role="tablist" aria-label="Details">
        {(["person", "thread"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={cn("relative px-2.5 text-[13px] capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", tab === t ? "font-semibold text-foreground" : "font-medium text-ink-2 hover:text-foreground")}>
            {t}
            {tab === t && <span className="absolute inset-x-2.5 -bottom-px h-0.5 bg-brand" aria-hidden="true" />}
          </button>
        ))}
        </div>
        <IconBtn label="Close details" keys="I" onClick={p.onClose} className="my-auto ms-auto"><X /></IconBtn>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "person" && !p.person && <p className="p-6 text-center text-[13px] text-muted-foreground">Open a conversation to see who it’s with.</p>}
        {tab === "person" && p.person && (
          <>
            <div className="border-b p-4">
              <PersonAvatar name={p.person.name} email={email} size={48} />
              <div className="mt-3 flex items-center gap-1.5">
                <h3 className="truncate text-[15px] leading-5 font-semibold text-foreground">{data?.contact?.name || p.person.name}</h3>
                {isVip && <span className="rounded-[4px] bg-brand-tint px-1.5 font-mono text-[10px] leading-4 font-medium text-brand">VIP</span>}
              </div>
              {(data?.contact?.title || company) && <p className="truncate text-[13px] text-ink-2">{[data?.contact?.title, company].filter(Boolean).join(" · ")}</p>}
              <a href={`mailto:${email}`} onClick={(e) => { e.preventDefault(); p.onCompose(email) }} className="block truncate text-[13px] text-brand hover:underline">{email}</a>
              {localTime && <p className="mt-0.5 font-mono text-xs text-muted-foreground">{localTime}</p>}
              <div className="mt-3 flex gap-1">
                <IconBtn label="New email" onClick={() => p.onCompose(email)} className="border bg-background"><Mail /></IconBtn>
                <IconBtn label="Copy email" onClick={() => { void navigator.clipboard?.writeText(email); p.notify("Email address copied") }} className="border bg-background"><Copy /></IconBtn>
                {/* Hook for the Contacts app: opens this person's record (or the new-contact form). Handled in src/apps/contacts/ContactsApp.tsx. */}
                <IconBtn label="Open in Contacts" onClick={() => { window.location.hash = `/contacts?email=${encodeURIComponent(email)}` }} className="border bg-background"><UserRound /></IconBtn>
                {!data?.contact && <IconBtn label="Add to contacts" onClick={() => void addContact()} className="border bg-background"><UserPlus /></IconBtn>}
                <IconBtn label={isVip ? "Remove VIP" : "Mark as VIP"} active={isVip} aria-pressed={isVip} onClick={() => p.onVip(email, !isVip)} className={cn(!isVip && "border bg-background")}><Star className={cn(isVip && "fill-current")} /></IconBtn>
                <IconBtn label="All mail with this person" onClick={() => p.onSearchPerson(email)} className="border bg-background"><ExternalLink /></IconBtn>
              </div>
            </div>

            <Section id="details" title="Details">
              <Row k="Company" v={company || undefined} onAdd={() => void addContact()} />
              <Row k="Role" v={data?.contact?.title || undefined} onAdd={() => void addContact()} />
              <Row k="Phone" v={data?.contact?.phones[0] || undefined} onAdd={() => void addContact()} />
              <Row k="Website" v={domain && company ? domain : undefined} onAdd={() => void addContact()} />
              <Row k="First contacted" v={fmtDate(data?.first) ?? (data ? "—" : loadError ? "Unavailable" : "…")} />
              <Row k="Last contacted" v={fmtDate(data?.last) ?? (data ? "—" : loadError ? "Unavailable" : "…")} />
            </Section>

            <Section id="recent" title="Recent conversations" count={data?.total}>
              {loadError && (
                <p className="flex items-center gap-2 text-[13px] text-muted-foreground">Couldn’t load mail with {p.person.name.split(" ")[0]}.
                  <button type="button" onClick={() => setAttempt((n) => n + 1)} className="font-medium text-brand hover:underline">Try again</button></p>
              )}
              {!data && !loadError && <div className="flex flex-col gap-1.5">{[0, 1, 2].map((i) => <div key={i} className="h-[52px] animate-[pulse_1.2s_ease-in-out_infinite] rounded-md bg-panel-2" />)}</div>}
              {data?.recent.length === 0 && <p className="text-[13px] text-muted-foreground">No conversations yet.</p>}
              <ul className="flex flex-col gap-1.5">
                {data?.recent.map((e) => {
                  const done = !e.mailboxIds?.[p.inboxId]
                  return (
                    <li key={e.id}>
                      <button type="button" onClick={() => p.onOpenEmail(e)} className="flex h-[52px] w-full min-w-0 flex-col justify-center gap-0.5 rounded-md border bg-background px-2.5 text-start hover:border-line-strong">
                        <span className="flex w-full min-w-0 items-center gap-2">
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">{e.subject || "(no subject)"}</span>
                          <span className={cn("rounded-[4px] px-1.5 text-[11px] leading-4 font-medium", done ? "bg-panel-2 text-muted-foreground" : "bg-brand-tint text-brand")}>{done ? "Done" : "Open"}</span>
                        </span>
                        <span className="flex w-full min-w-0 items-center gap-2 text-xs text-muted-foreground"><span className="min-w-0 flex-1 truncate">{e.preview}</span><span className="font-mono">{rowTime(e.receivedAt)}</span></span>
                      </button>
                    </li>
                  )
                })}
              </ul>
              {(data?.total ?? 0) > 4 && <button type="button" onClick={() => p.onSearchPerson(email)} className="mt-2 text-[13px] font-medium text-brand hover:underline">See all</button>}
            </Section>

            <Section id="files" title="Shared files" count={data?.files.length}>
              {data?.files.length === 0 && <p className="text-[13px] text-muted-foreground">No files exchanged.</p>}
              <ul>
                {data?.files.map(({ a, e }) => (
                  <li key={e.id + a.blobId}>
                    <button type="button" onClick={() => void p.onDownload(a)} className="flex h-10 w-full items-center gap-2.5 rounded-md px-1 text-start hover:bg-panel-2">
                      <FileText className="size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-[13px]">{a.name || "Attachment"}</span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">{fileSize(a.size)} · {rowTime(e.receivedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>

            <Section id="upcoming" title="Upcoming">
              {data?.meetings.length === 0 && <p className="text-[13px] text-muted-foreground">No meetings scheduled together.</p>}
              <ul className="flex flex-col">
                {data?.meetings.map((m, i) => (
                  <li key={i} className="flex h-11 items-center gap-3">
                    <span className="flex w-9 shrink-0 flex-col items-center rounded-md border bg-background py-0.5 leading-none">
                      <span className="text-[9px] font-semibold text-muted-foreground uppercase">{m.start.toLocaleDateString([], { month: "short" })}</span>
                      <span className="font-mono text-[13px] font-semibold">{m.start.getDate()}</span>
                    </span>
                    <span className="grid min-w-0"><span className="truncate text-[13px] font-medium">{m.title}</span><span className="font-mono text-xs text-muted-foreground">{m.start.toLocaleDateString([], { weekday: "short" })} {m.time}</span></span>
                  </li>
                ))}
              </ul>
            </Section>

            <Section id="notes" title="Notes">
              <textarea value={note} maxLength={MAX_NOTE} onChange={(e) => { setNote(e.target.value); setDirty(true); setSaved(false) }} aria-label={`Private note about ${p.person.name}`} placeholder="Add a private note…"
                className="min-h-20 w-full resize-y rounded-md border border-line-strong bg-card px-2.5 py-2 font-sans text-[13px] outline-none placeholder:text-muted-foreground focus:border-ring" />
              <p className="mt-1 text-xs text-muted-foreground">Only you can see this{saved ? " · Saved" : ""}.</p>
            </Section>

            {company && (
              <Section id="company" title="Company">
                <Row k="Company name" v={company} />
                <Row k="Domain" v={domain} />
                <div className="flex min-h-8 items-center text-[13px]">
                  <span className="w-[40%] shrink-0 text-muted-foreground">People</span>
                  <span className="flex -space-x-1">{colleagues.slice(0, 5).map((c) => <PersonAvatar key={c.email} name={c.name || c.email} email={c.email} size={20} className="ring-2 ring-panel" />)}</span>
                  <span className="ms-2 font-mono text-xs text-muted-foreground">{colleagues.length + 1}</span>
                </div>
              </Section>
            )}
          </>
        )}

        {tab === "thread" && !p.thread && <p className="p-6 text-center text-[13px] text-muted-foreground">Open a conversation to see its details.</p>}
        {tab === "thread" && p.thread && (
          <>
            {p.shared && <SharedSection ctx={p.shared} threadId={threadId} />}
            <Section id="participants" title="Participants" count={participants.length}>
              <ul>
                {participants.map(({ a, role }) => (
                  <li key={a.email} className="flex h-9 items-center gap-2.5">
                    <PersonAvatar name={a.name || a.email} email={a.email} size={20} />
                    <span className="grid min-w-0 flex-1"><span className="truncate text-[13px]">{a.name || a.email}</span></span>
                    <span className="rounded-[4px] bg-panel-2 px-1.5 text-[11px] leading-4 font-medium text-ink-2">{role}</span>
                  </li>
                ))}
              </ul>
            </Section>
            <Section id="labels" title="Labels">
              {p.labels.length === 0 && <p className="text-[13px] text-muted-foreground">No labels yet. Create one from the mail nav.</p>}
              <ul>
                {p.labels.map((l) => (
                  <li key={l.id}>
                    <label className="flex h-8 items-center gap-2.5 text-[13px]">
                      <Checkbox checked={threadLabelIds.has(l.id)} onCheckedChange={(v) => p.onLabel(l.id, Boolean(v))} className="size-4 rounded-[4px] border-line-strong bg-card" />
                      <LabelDot name={l.name} />{l.name}
                    </label>
                  </li>
                ))}
              </ul>
            </Section>
            <Section id="tfiles" title="Attachments" count={threadFiles.length}>
              {threadFiles.length === 0 && <p className="text-[13px] text-muted-foreground">No attachments in this conversation.</p>}
              <ul>
                {threadFiles.map(({ a, e }) => (
                  <li key={e.id + a.blobId}>
                    <button type="button" onClick={() => void p.onDownload(a)} className="flex h-10 w-full items-center gap-2.5 rounded-md px-1 text-start hover:bg-panel-2">
                      <FileText className="size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-[13px]">{a.name || "Attachment"}</span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">{fileSize(a.size)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Section>
            {p.rules && (
              <Section id="trules" title="Rules">
                <div className="flex flex-col gap-1">
                  <button type="button" onClick={p.rules.onCreateFilter} className="flex h-8 items-center gap-2.5 rounded-md px-1 text-start text-[13px] hover:bg-panel-2">
                    <Filter className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />Create filter…
                  </button>
                  <button type="button" onClick={p.rules.onMute} className="flex h-8 items-center gap-2.5 rounded-md px-1 text-start text-[13px] hover:bg-panel-2">
                    <BellOff className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />{p.rules.muted ? "Unmute conversation" : "Mute conversation"}
                  </button>
                  <button type="button" onClick={p.rules.onBlock} className="flex h-8 items-center gap-2.5 rounded-md px-1 text-start text-[13px] hover:bg-panel-2">
                    <Ban className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />{p.rules.blocked ? "Unblock sender" : "Block sender"}
                  </button>
                </div>
              </Section>
            )}
            <Section id="activity" title="Activity">
              <ol className="relative ms-1 border-s ps-4">
                {activity.map((x, i) => (
                  <li key={i} className="relative flex min-h-7 items-center gap-2 text-[13px]">
                    <span className="absolute -start-[19.5px] size-1.5 rounded-full bg-line-strong" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-ink-2">{x.text}</span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground">{rowTime(x.at)}</span>
                  </li>
                ))}
              </ol>
            </Section>
          </>
        )}
      </div>
    </aside>
  )
}

/** Shared inbox: who owns the conversation, Open/Done, and internal notes (never sent). */
function SharedSection({ ctx, threadId }: { ctx: SharedCtx; threadId: string }) {
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  useEffect(() => { setDraft("") }, [threadId])
  const st = ctx.state
  const name = (e: string) => ctx.members.find((m) => m.email === e)?.name ?? e
  return (
    <Section id="shared" title="Shared inbox">
      {ctx.error && (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">{ctx.error}
          <button type="button" onClick={ctx.onRetry} className="font-medium text-brand hover:underline">Try again</button></p>
      )}
      {!st && !ctx.error && <div className="h-20 animate-[pulse_1.2s_ease-in-out_infinite] rounded-md bg-panel-2" />}
      {st && (
        <div className="flex flex-col gap-2">
          <label className="flex min-h-8 items-center text-[13px]">
            <span className="w-[40%] shrink-0 text-muted-foreground">Assignee</span>
            <select value={st.assignee ?? ""} onChange={(e) => ctx.onAssign(e.target.value || null)} aria-label="Assignee"
              className="h-8 min-w-0 flex-1 rounded-md border border-line-strong bg-card px-2 text-[13px]">
              <option value="">Unassigned</option>
              {ctx.members.map((m) => <option key={m.email} value={m.email}>{m.email === ctx.me ? `${m.name} (you)` : m.name}</option>)}
            </select>
          </label>
          <div className="flex min-h-8 items-center text-[13px]">
            <span className="w-[40%] shrink-0 text-muted-foreground">Status</span>
            <div className="flex flex-1 rounded-md border border-line-strong p-0.5" role="radiogroup" aria-label="Status">
              {(["open", "done"] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={st.status === s} onClick={() => ctx.onStatus(s)}
                  className={cn("h-7 flex-1 rounded-[5px] text-[13px] capitalize", st.status === s ? "bg-panel-2 font-semibold text-foreground" : "text-ink-2 hover:text-foreground")}>{s}</button>
              ))}
            </div>
          </div>
          <div className="mt-1">
            <p className="mb-1 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Internal notes</p>
            {st.notes.length === 0 && <p className="text-[13px] text-muted-foreground">No notes yet. Notes are only visible to members.</p>}
            <ul className="flex flex-col gap-1.5">
              {st.notes.map((n) => (
                <li key={n.id} className="group/note rounded-md border bg-background px-2.5 py-2">
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="min-w-0 flex-1 truncate font-medium text-ink-2">{name(n.author)}</span>
                    <span className="font-mono">{rowTime(n.createdAt)}</span>
                    {n.author === ctx.me && (
                      <button type="button" aria-label="Delete note" onClick={() => ctx.onDeleteNote(n.id)}
                        className="inline-flex size-5 items-center justify-center rounded text-muted-foreground opacity-0 group-hover/note:opacity-100 hover:text-foreground focus-visible:opacity-100"><Trash2 className="size-3.5" aria-hidden="true" /></button>
                    )}
                  </div>
                  <p className="mt-0.5 text-[13px] whitespace-pre-wrap text-foreground">{n.body}</p>
                </li>
              ))}
            </ul>
            <form className="mt-2 flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); if (!draft.trim() || busy) return; setBusy(true); void ctx.onAddNote(draft).then((ok) => { if (ok) setDraft("") }).finally(() => setBusy(false)) }}>
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000} aria-label="Internal note" placeholder="Add an internal note…"
                className="min-h-16 w-full resize-y rounded-md border border-line-strong bg-card px-2.5 py-2 font-sans text-[13px] outline-none placeholder:text-muted-foreground focus:border-ring" />
              <button type="submit" disabled={!draft.trim() || busy} className="h-8 self-end rounded-md bg-brand px-3 text-[13px] font-semibold text-brand-foreground hover:bg-brand-hover disabled:opacity-40">Add note</button>
            </form>
          </div>
        </div>
      )}
    </Section>
  )
}
