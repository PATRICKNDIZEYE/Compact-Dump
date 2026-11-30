// Contact and company records (spec §3, §4): about | activity timeline | details, three panes at 1440.
import { Building2, CalendarPlus, ChevronLeft, FileText, Mail, MoreHorizontal, Pencil, Phone, StickyNote, Trash2, UserPlus, Download } from "lucide-react"
import { useMemo, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Hint, IconBtn, LabelChip, PersonAvatar } from "@/frame/bits"
import type { Attachment, JmapClient } from "@/jmap"
import { fileSize } from "@/mail/model"
import { addNote, removeNote, groupNameError, groupName } from "./api"
import { domainOf, EMAIL_RE, inputOf, isFreeMail, lc, relTime, statFor, type Contact, type ContactInput, type Stat } from "./model"
import { buildActivity, Timeline, useActivity, type Activity } from "./Timeline"
import { Bar, CopyButton, EditableList, EditableText, Section, useIsPhone } from "./ui"

export interface RecordHandlers {
  onBack: () => void
  onCompany: (name: string) => void
  onOpenContact: (c: Contact) => void
  onEmail: (to: string) => void
  onMeet: (c: Contact) => void
  onSave: (c: Contact, input: ContactInput) => Promise<void>
  onGroups: (c: Contact, groups: string[]) => Promise<void>
  onDelete: (c: Contact) => void
  onSaveColleague: (c: Contact) => Promise<void>
  onEditDrawer: (c: Contact) => void
  onExport: (c: Contact) => void
  onOpenEmail: (id: string) => void
  onOpenCalendar: () => void
  onViewFiles: (files: Attachment[], index: number) => void
  onNotesChanged: () => void
  notify: (t: string) => void
}

const Round = ({ label, children, onClick, href, primary, disabled }: { label: string; children: ReactNode; onClick?: () => void; href?: string; primary?: boolean; disabled?: boolean }) => {
  const cls = cn("flex size-8 items-center justify-center rounded-full border pointer-coarse:size-11 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background [&_svg]:size-4 [&_svg]:stroke-[1.5]",
    primary ? "border-brand bg-brand text-brand-foreground hover:bg-brand-hover" : "bg-background text-foreground hover:bg-panel-2", disabled && "pointer-events-none opacity-40")
  return (
    <div className="flex w-14 flex-col items-center gap-1.5">
      {href ? <a href={href} aria-label={label} className={cls}>{children}</a> : <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className={cls}>{children}</button>}
      <span className="text-[11px] text-ink-2" aria-hidden="true">{label}</span>
    </div>
  )
}

function Breadcrumb({ trail, actions, onBack }: { trail: string; actions?: ReactNode; onBack: () => void }) {
  if (useIsPhone()) return (
    <header className="flex h-[52px] shrink-0 items-center gap-1 border-b ps-1 pe-2">
      <IconBtn label="Back to contacts" size={32} className="size-11" onClick={onBack}><ChevronLeft /></IconBtn>
      <h1 className="min-w-0 flex-1 truncate ps-1 text-[15px] font-medium tracking-[-0.01em]">{trail}</h1>
      <span className="flex items-center gap-1">{actions}</span>
    </header>
  )
  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b ps-3 pe-3">
      <Button variant="ghost" size="sm" className="h-7 gap-1 ps-1.5 pe-2 text-[13px] text-ink-2" onClick={onBack}><ChevronLeft className="size-4" />Contacts</Button>
      <span className="text-muted-foreground" aria-hidden="true">/</span>
      <h1 className="min-w-0 truncate ps-1 text-[13px] font-semibold">{trail}</h1>
      <span className="ms-auto flex items-center gap-1">{actions}</span>
    </header>
  )
}

const meetingLine = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })

/** Facts drawn from the activity: last email, next meeting, shared files. */
function useFacts(items: Activity[], stat: Stat) {
  return useMemo(() => {
    const emails = items.filter((i) => i.kind === "email")
    const upcoming = items.filter((i) => i.kind === "meeting" && i.upcoming).sort((a, b) => a.at.localeCompare(b.at))
    return { lastEmail: emails[0], upcoming, files: items.filter((i) => i.kind === "file"), last: stat.last ?? emails[0]?.at }
  }, [items, stat])
}

function DetailRow({ k, children }: { k: string; children: ReactNode }) {
  return <div className="flex min-h-9 items-center gap-3 text-[13px]"><span className="w-[104px] shrink-0 text-muted-foreground">{k}</span><span className="min-w-0 flex-1 truncate">{children}</span></div>
}

function DetailsPane({ facts, items, loading, total, extra, h, files }: { facts: ReturnType<typeof useFacts>; items: Activity[]; loading: boolean; total: number; extra?: ReactNode; h: RecordHandlers; files: Attachment[] }) {
  const threads = items.filter((i) => i.kind === "email").slice(0, 3)
  const none = <span className="text-muted-foreground">—</span>
  return (
    <>
      <Section id="det" title="Details">
        {loading ? <div className="flex flex-col gap-3 py-1" aria-hidden="true"><Bar className="h-2.5 w-3/4" /><Bar className="h-2.5 w-2/3" /><Bar className="h-2.5 w-1/2" /></div> : (
          <>
            <DetailRow k="Last contacted">{facts.last ? <span title={new Date(facts.last).toLocaleString()}>{relTime(facts.last)}</span> : none}</DetailRow>
            <DetailRow k="Last email">{facts.lastEmail ? facts.lastEmail.title : none}</DetailRow>
            <DetailRow k="Next meeting">{facts.upcoming[0] ? <button type="button" onClick={h.onOpenCalendar} className="max-w-full truncate text-brand underline-offset-2 hover:underline">{facts.upcoming[0].title} · {relTime(facts.upcoming[0].at)}</button> : none}</DetailRow>
            <DetailRow k="Emails"><span className="font-mono text-xs">{total}</span></DetailRow>
          </>
        )}
      </Section>
      {extra}
      <Section id="meet" title="Upcoming meetings" count={loading ? undefined : facts.upcoming.length}>
        {loading ? <Bar className="h-2.5 w-2/3" /> : !facts.upcoming.length ? <p className="text-[13px] text-muted-foreground">Nothing scheduled.</p> : (
          <ul className="flex flex-col">{facts.upcoming.slice(0, 3).map((m) => (
            <li key={m.key}><button type="button" onClick={h.onOpenCalendar} aria-label={`Open calendar: ${m.title}`} className="flex w-full flex-col rounded-md px-1 py-1.5 text-start hover:bg-panel-2"><span className="truncate text-[13px] font-medium">{m.title}</span><span className="font-mono text-xs text-muted-foreground">{meetingLine(m.at)}</span></button></li>
          ))}</ul>
        )}
      </Section>
      <Section id="threads" title="Mail threads" count={loading ? undefined : threads.length}>
        {loading ? <Bar className="h-2.5 w-2/3" /> : !threads.length ? <p className="text-[13px] text-muted-foreground">No conversations yet.</p> : (
          <ul className="flex flex-col">{threads.map((t) => (
            <li key={t.key}><button type="button" onClick={() => h.onOpenEmail(t.mailId!)} aria-label={`Open in Mail: ${t.title}`} className="flex w-full flex-col rounded-md px-1 py-1.5 text-start hover:bg-panel-2"><span className="truncate text-[13px] font-medium">{t.title}</span><span className="text-xs text-muted-foreground">{t.out ? "You" : "Them"} · {relTime(t.at)} · Open in Mail</span></button></li>
          ))}</ul>
        )}
      </Section>
      <Section id="files" title="Files shared" count={loading ? undefined : facts.files.length}>
        {loading ? <Bar className="h-2.5 w-2/3" /> : !facts.files.length ? <p className="text-[13px] text-muted-foreground">No attachments yet.</p> : (
          <ul className="flex flex-col">{facts.files.slice(0, 4).map((f) => (
            <li key={f.key}><button type="button" onClick={() => h.onViewFiles(files, files.findIndex((a) => a.blobId === f.att!.blobId))} aria-label={`Preview ${f.title}`} className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-start hover:bg-panel-2"><FileText className="size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" /><span className="min-w-0 flex-1 truncate text-[13px]">{f.title}</span><span className="font-mono text-xs text-muted-foreground">{fileSize(f.att?.size)}</span></button></li>
          ))}</ul>
        )}
      </Section>
    </>
  )
}

export function ContactRecord({ client, me, c, all, stats, wide, noteReq, h }: { client: JmapClient; me: string; c: Contact; all: Contact[]; stats: Map<string, Stat>; wide: boolean; noteReq: number; h: RecordHandlers }) {
  const book = c.source === "book"
  const { data, error, reload } = useActivity(client, c.emails, me)
  const items = useMemo(() => buildActivity(data, c.noteList), [data, c.noteList])
  const facts = useFacts(items, statFor(c, stats))
  const files = useMemo(() => items.filter((i) => i.kind === "file").map((i) => i.att!), [items])
  const phone = useIsPhone()
  const [tab, setTab] = useState<"activity" | "details">("activity")
  const [noteBump, setNoteBump] = useState(0)
  const save = (patch: Partial<ContactInput>) => h.onSave(c, { ...inputOf(c), ...patch })
  const coworkers = c.company ? all.filter((x) => x.id !== c.id && lc(x.company) === lc(c.company)).length : 0
  const domain = domainOf(c.emails[0] ?? "")
  const mailValidate = (v: string) => (v && !EMAIL_RE.test(v) ? "Enter a valid email address." : null)

  const addGroup = async (raw: string) => {
    const g = groupName(raw), bad = groupNameError(g)
    if (bad) throw new Error(bad)
    if (!c.groups.includes(g)) await h.onGroups(c, [...c.groups, g])
  }

  const aboutBody = (
    <>
          <div className="flex flex-col items-start gap-2 border-b p-4">
            <PersonAvatar name={c.name} email={c.emails[0]} size={64} />
            <div className="min-w-0 max-w-full">
              <h2 className="contact-name truncate text-xl font-semibold tracking-[-0.02em]">{c.name}</h2>
              <p className="contact-role truncate text-[13px] text-ink-2">
                {c.title}{c.title && c.company ? " · " : ""}
                {c.company && <button type="button" onClick={() => h.onCompany(c.company)} className="contact-company text-brand hover:underline">{c.company}</button>}
              </p>
            </div>
            {c.emails[0] && <div className="-mt-1 flex w-full items-center gap-1"><span className="min-w-0 truncate font-mono text-xs">{c.emails[0]}</span><CopyButton text={c.emails[0]} label="Copy email" /></div>}
            {c.phones[0] && <div className="-mt-2 flex w-full items-center gap-1"><span className="min-w-0 truncate font-mono text-xs text-ink-2">{c.phones[0]}</span><CopyButton text={c.phones[0]} label="Copy phone" /></div>}
            <div className="mt-2 flex w-full items-start justify-between gap-1 md:justify-start" role="group" aria-label="Actions">
              <Round label="Email" primary onClick={() => h.onEmail(c.emails.join(", "))} disabled={!c.emails.length}><Mail /></Round>
              <Round label="Meet" onClick={() => h.onMeet(c)} disabled={!c.emails.length}><CalendarPlus /></Round>
              <Round label="Note" onClick={() => { setTab("activity"); setNoteBump((n) => n + 1) }} disabled={!book}><StickyNote /></Round>
              <Round label="Call" href={c.phones[0] ? `tel:${c.phones[0].replace(/[^\d+]/g, "")}` : undefined} disabled={!c.phones[0]}><Phone /></Round>
            </div>
          </div>
          {!book && (
            <div className="border-b p-4"><p className="mb-2 text-[13px] text-ink-2">{c.name} is a colleague in your directory. Save them to add notes, groups and a phone number.</p><Button size="sm" onClick={() => void h.onSaveColleague(c)}><UserPlus />Save to my contacts</Button></div>
          )}
          <Section id="about" title="About this contact">
            <EditableText label="Name" value={c.name} readOnly={!book} onSave={(v) => (v ? save({ name: v }) : Promise.reject(new Error("A contact needs a name.")))} />
            <EditableList label="Email" values={c.emails} readOnly={!book} mono placeholder="name@company.com" validate={mailValidate} hrefOf={(v) => `mailto:${v}`}
              onSave={(next) => save({ emails: next, email: next[0] ?? "" })} />
            <EditableList label="Phone" values={c.phones} readOnly={!book} mono placeholder="+1 415 555 0100" hrefOf={(v) => `tel:${v.replace(/[^\d+]/g, "")}`}
              onSave={(next) => save({ phones: next, phone: next[0] ?? "" })} />
            <EditableText label="Company" value={c.company} readOnly={!book} onSave={(v) => save({ company: v })} />
            <EditableText label="Job title" value={c.title} readOnly={!book} onSave={(v) => save({ title: v })} />
            <EditableText label="Address" value={c.address} readOnly={!book} onSave={(v) => save({ address: v })} />
            <EditableText label="Website" value={c.website} readOnly={!book} onSave={(v) => save({ website: v })} link={c.website && /^https?:\/\//i.test(c.website) ? c.website : undefined} />
          </Section>
          <Section id="groups" title="Groups" count={c.groups.length}>
            <div className="flex flex-wrap items-center gap-1.5">
              {c.groups.map((g) => (
                <span key={g} className="inline-flex items-center gap-0.5">
                  <LabelChip name={g} />
                  {book && <button type="button" aria-label={`Remove from ${g}`} onClick={() => void h.onGroups(c, c.groups.filter((x) => x !== g))} className="inline-flex size-4 items-center justify-center rounded text-muted-foreground hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">×</button>}
                </span>
              ))}
              {!c.groups.length && !book && <span className="text-[13px] text-muted-foreground">—</span>}
              {book && <GroupAdder onAdd={addGroup} />}
            </div>
          </Section>
          {coworkers > 0 && (
            <Section id="co" title="Company">
              <button type="button" onClick={() => h.onCompany(c.company)} className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-start hover:bg-panel-2">
                <span className="flex size-8 items-center justify-center rounded-md bg-panel-2"><Building2 className="size-4 stroke-[1.5]" aria-hidden="true" /></span>
                <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{c.company}</span><span className="block text-xs text-muted-foreground">{domain && !isFreeMail(domain) ? `${domain} · ` : ""}{coworkers + 1} people</span></span>
              </button>
            </Section>
          )}
    </>
  )

  const actionsMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 gap-1 text-[13px] pointer-coarse:h-11 pointer-coarse:min-w-11" aria-label="Actions"><MoreHorizontal className="size-4" /><span className="max-md:sr-only">Actions</span></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 rounded-lg">
        {book ? <DropdownMenuItem className="h-8 text-[13px] pointer-coarse:h-11" onSelect={() => h.onEditDrawer(c)}><Pencil />Edit contact</DropdownMenuItem> : <DropdownMenuItem className="h-8 text-[13px] pointer-coarse:h-11" onSelect={() => void h.onSaveColleague(c)}><UserPlus />Save to my contacts</DropdownMenuItem>}
        <DropdownMenuItem className="h-8 text-[13px] pointer-coarse:h-11" onSelect={() => h.onExport(c)}><Download />Export vCard</DropdownMenuItem>
        {book && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" className="h-8 text-[13px] pointer-coarse:h-11" onSelect={() => h.onDelete(c)}><Trash2 />Delete contact</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  // Phones: one stacked page, no side panels. About, details, then the activity timeline.
  if (phone) return (
    <div className="flex h-full min-h-0 flex-col" data-record={c.id} data-record-phone>
      <Breadcrumb trail={c.name} onBack={h.onBack} actions={actionsMenu} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {aboutBody}
        <DetailsPane facts={facts} items={items} loading={!data && !error} total={data?.mailTotal ?? 0} h={h} files={files} />
        <Section id="activity" title="Activity">
          <Timeline stacked items={items} loading={!data && !error} error={error} onRetry={reload} notesEnabled={book} noteAuthorFocus={noteReq + noteBump}
            onAddNote={async (text) => { await addNote(client, c, text); h.onNotesChanged(); h.notify("Note added") }}
            onDeleteNote={(id) => { void removeNote(client, c.id, id).then(() => { h.onNotesChanged(); h.notify("Note deleted") }).catch((e) => h.notify(`Couldn’t delete the note: ${e instanceof Error ? e.message : ""}`)) }}
            onOpenEmail={h.onOpenEmail} onOpenMeeting={h.onOpenCalendar} onOpenFile={(a) => h.onViewFiles(files, Math.max(0, files.findIndex((f) => f.blobId === a.blobId)))}
            empty={<><p>No activity yet.</p><p className="mt-1">Send an email or schedule a meeting.</p></>} />
        </Section>
      </div>
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col" data-record={c.id}>
      <Breadcrumb trail={c.name} onBack={h.onBack} actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 gap-1 text-[13px] pointer-coarse:h-11 pointer-coarse:min-w-11" aria-label="Actions"><MoreHorizontal className="size-4" /><span className="max-md:sr-only">Actions</span></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52 rounded-lg">
            {book ? <DropdownMenuItem className="h-8 text-[13px] pointer-coarse:h-11" onSelect={() => h.onEditDrawer(c)}><Pencil />Edit contact</DropdownMenuItem> : <DropdownMenuItem className="h-8 text-[13px] pointer-coarse:h-11" onSelect={() => void h.onSaveColleague(c)}><UserPlus />Save to my contacts</DropdownMenuItem>}
            <DropdownMenuItem className="h-8 text-[13px] pointer-coarse:h-11" onSelect={() => h.onExport(c)}><Download />Export vCard</DropdownMenuItem>
            {book && <><DropdownMenuSeparator /><DropdownMenuItem variant="destructive" className="h-8 text-[13px] pointer-coarse:h-11" onSelect={() => h.onDelete(c)}><Trash2 />Delete contact</DropdownMenuItem></>}
          </DropdownMenuContent>
        </DropdownMenu>
      } />
      <div className="flex min-h-0 flex-1">
        {!phone && <aside aria-label="About" className="flex w-[300px] shrink-0 flex-col overflow-y-auto border-e">{aboutBody}</aside>}
        <section aria-label="Activity" className="flex min-w-0 flex-1 flex-col">
          {!wide && (
            <div className="flex h-9 shrink-0 items-center gap-1 border-b px-3" role="group" aria-label="Pane">
              {(["activity", "details"] as const).map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={cn("h-7 rounded-md px-2.5 text-[13px] capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === t ? "bg-brand-tint font-semibold text-brand" : "text-ink-2 hover:bg-panel-2")}>{t}</button>)}
            </div>
          )}
          {(wide || tab === "activity") ? (
            <>
              <div className="flex h-10 shrink-0 items-center gap-4 border-b px-4 text-[13px] text-ink-2" aria-label="Summary">
                <span>Last email <b className="ms-1 font-medium text-foreground">{data ? (facts.lastEmail ? relTime(facts.lastEmail.at) : "never") : "…"}</b></span>
                <span>Next meeting <b className="ms-1 font-medium text-foreground">{data ? (facts.upcoming[0] ? relTime(facts.upcoming[0].at) : "none") : "…"}</b></span>
              </div>
              <Timeline items={items} loading={!data && !error} error={error} onRetry={reload} notesEnabled={book} noteAuthorFocus={noteReq + noteBump}
                onAddNote={async (text) => { await addNote(client, c, text); h.onNotesChanged(); h.notify("Note added") }}
                onDeleteNote={(id) => { void removeNote(client, c.id, id).then(() => { h.onNotesChanged(); h.notify("Note deleted") }).catch((e) => h.notify(`Couldn’t delete the note: ${e instanceof Error ? e.message : ""}`)) }}
                onOpenEmail={h.onOpenEmail} onOpenMeeting={h.onOpenCalendar} onOpenFile={(a) => h.onViewFiles(files, Math.max(0, files.findIndex((f) => f.blobId === a.blobId)))}
                empty={<><p>No activity yet.</p><p className="mt-1">Send an email or schedule a meeting.</p><div className="mt-3 flex justify-center gap-2"><Button size="sm" onClick={() => h.onEmail(c.emails.join(", "))} disabled={!c.emails.length}>Email {c.name.split(" ")[0]}</Button><Button size="sm" variant="outline" onClick={() => h.onMeet(c)} disabled={!c.emails.length}>Schedule a meeting</Button></div></>} />
            </>
          ) : <div className="min-h-0 flex-1 overflow-y-auto bg-panel"><DetailsPane facts={facts} items={items} loading={!data && !error} total={data?.mailTotal ?? 0} h={h} files={files} /></div>}
        </section>
        {wide && <aside aria-label="Details" className="w-[320px] shrink-0 overflow-y-auto border-s bg-panel"><DetailsPane facts={facts} items={items} loading={!data && !error} total={data?.mailTotal ?? 0} h={h} files={files} /></aside>}
      </div>
    </div>
  )
}

function GroupAdder({ onAdd }: { onAdd: (g: string) => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const [v, setV] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const go = async () => {
    if (!v.trim()) { setOpen(false); return }
    try { await onAdd(v); setV(""); setOpen(false); setErr(null) } catch (e) { setErr(e instanceof Error ? e.message : "Couldn’t add the group.") }
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="inline-flex h-5 items-center rounded-[4px] border border-dashed px-1.5 text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">+ Add group</button>
  return (
    <span className="flex flex-col">
      <input autoFocus value={v} aria-label="Group name" onChange={(e) => { setV(e.target.value); setErr(null) }} onBlur={() => void go()} placeholder="Group name"
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void go() } else if (e.key === "Escape") { e.stopPropagation(); setV(""); setOpen(false) } }}
        className="h-6 w-28 rounded-md border border-brand bg-card px-1.5 text-xs outline-none ring-2 ring-ring/30" />
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </span>
  )
}

export function CompanyRecord({ client, me, name, people, stats, wide, h }: { client: JmapClient; me: string; name: string; people: Contact[]; stats: Map<string, Stat>; wide: boolean; h: RecordHandlers }) {
  const ranked = useMemo(() => [...people].sort((a, b) => statFor(b, stats).count - statFor(a, stats).count), [people, stats])
  const emails = useMemo(() => ranked.flatMap((p) => p.emails).slice(0, 12), [ranked])
  const { data, error, reload } = useActivity(client, emails, me)
  const items = useMemo(() => buildActivity(data, []), [data])
  const files = useMemo(() => items.filter((i) => i.kind === "file").map((i) => i.att!), [items])
  const last = ranked.map((p) => statFor(p, stats).last).filter(Boolean).sort().pop()
  const facts = useFacts(items, { count: 0, last })
  const counts = new Map<string, number>()
  for (const e of people.flatMap((p) => p.emails)) { const d = domainOf(e); if (d && !isFreeMail(d)) counts.set(d, (counts.get(d) ?? 0) + 1) }
  const domain = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""
  const phone = useIsPhone()
  const [tab, setTab] = useState<"activity" | "people">("activity")

  const aboutBody = (
    <>
          <div className="flex flex-col items-start gap-2 border-b p-4">
            <span className="flex size-16 items-center justify-center rounded-lg bg-panel-2"><Building2 className="size-7 stroke-[1.25] text-ink-2" aria-hidden="true" /></span>
            <h2 className="company-name max-w-full truncate text-xl font-semibold tracking-[-0.02em]">{name}</h2>
            {domain && <p className="-mt-1 font-mono text-xs text-ink-2">{domain}</p>}
          </div>
          <Section id="co-about" title="About this company">
            <EditableText label="Domain" value={domain} readOnly onSave={() => undefined} />
            <EditableText label="People" value={String(people.length)} readOnly onSave={() => undefined} />
            <EditableText label="Last contacted" value={last ? relTime(last) : ""} readOnly onSave={() => undefined} />
            <EditableText label="Emails exchanged" value={data ? String(data.mailTotal) : ""} readOnly onSave={() => undefined} />
          </Section>
    </>
  )

  const peopleList = (
    <Section id="co-people" title="People" count={people.length}>
      <ul className="flex flex-col">{ranked.map((p) => (
        <li key={p.id}><button type="button" onClick={() => h.onOpenContact(p)} aria-label={`Open ${p.name}`} data-company-person className="flex h-10 w-full items-center gap-2.5 rounded-md px-1 text-start pointer-coarse:h-12 hover:bg-panel-2">
          <PersonAvatar name={p.name} email={p.emails[0]} size={24} />
          <span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{p.name}</span><span className="block truncate text-xs text-muted-foreground">{p.title || p.emails[0]}</span></span>
          <span className="font-mono text-xs text-muted-foreground">{relTime(statFor(p, stats).last)}</span>
        </button></li>
      ))}</ul>
    </Section>
  )

  if (phone) return (
    <div className="flex h-full min-h-0 flex-col" data-company={name} data-record-phone>
      <Breadcrumb trail={name} onBack={h.onBack} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {aboutBody}
        {peopleList}
        <Section id="co-activity" title="Activity">
          <Timeline stacked items={items} loading={!data && !error} error={error} onRetry={reload} notesEnabled={false}
            onOpenEmail={h.onOpenEmail} onOpenMeeting={h.onOpenCalendar} onOpenFile={(a) => h.onViewFiles(files, Math.max(0, files.findIndex((f) => f.blobId === a.blobId)))}
            empty={<p>No activity with {name} yet.</p>} />
        </Section>
      </div>
    </div>
  )

  return (
    <div className="flex h-full min-h-0 flex-col" data-company={name}>
      <Breadcrumb trail={name} onBack={h.onBack} />
      <div className="flex min-h-0 flex-1">
        {!phone && <aside aria-label="About" className="flex w-[300px] shrink-0 flex-col overflow-y-auto border-e">{aboutBody}</aside>}
        <section aria-label="Activity" className="flex min-w-0 flex-1 flex-col">
          {!wide && (
            <div className="flex h-9 shrink-0 items-center gap-1 border-b px-3" role="group" aria-label="Pane">
              {(["activity", "people"] as const).map((t) => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)} className={cn("h-7 rounded-md px-2.5 text-[13px] capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring", tab === t ? "bg-brand-tint font-semibold text-brand" : "text-ink-2 hover:bg-panel-2")}>{t}</button>)}
            </div>
          )}
          {(wide || tab === "activity") ? (
            <Timeline items={items} loading={!data && !error} error={error} onRetry={reload} notesEnabled={false}
              onOpenEmail={h.onOpenEmail} onOpenMeeting={h.onOpenCalendar} onOpenFile={(a) => h.onViewFiles(files, Math.max(0, files.findIndex((f) => f.blobId === a.blobId)))}
              empty={<p>No activity with {name} yet.</p>} />
          ) : <div className="min-h-0 flex-1 overflow-y-auto bg-panel">{peopleList}</div>}
        </section>
        {wide && <aside aria-label="People" className="w-[320px] shrink-0 overflow-y-auto border-s bg-panel">{peopleList}<span className="sr-only">{facts.upcoming.length} upcoming meetings</span></aside>}
      </div>
    </div>
  )
}

export { Hint, IconBtn }
