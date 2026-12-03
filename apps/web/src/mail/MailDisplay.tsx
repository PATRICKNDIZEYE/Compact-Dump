// Reading pane (spec §8): toolbar with position, thread header, collapsed history with a fold,
// expanded messages with quoted-text folding and attachment chips, and the docked reply composer.
import {
  AlarmClock, Archive, ArrowLeft, ChevronDown, ChevronUp, Download, FileArchive, FileImage, FileSpreadsheet, FileText,
  Forward, Link2, Loader2, Mail, UserRound, ArrowDown, ArrowUp, MoreHorizontal, PanelRight, Printer, Reply, ReplyAll, ShieldAlert, Filter, BellOff, Ban, Star, Tag, Trash2, FolderInput, FileCode2, LifeBuoy } from "lucide-react"
import { SHARE_EVENT } from "@/support/Assistant"
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { IconBtn, Key, LabelChip, LabelDot, PersonAvatar } from "@/frame/bits"
import type { Attachment, Email, EmailAddress, Mailbox } from "@/jmap"
import { HtmlMail } from "@/MailBody"
import { clock, fileSize, labelsOf, rowTime } from "@/mail/model"
import type { Outgoing, ReplyMode } from "@/mail/ReplyBox"
import { SnoozeMenu } from "@/mail/SnoozeMenu"
import type { Contact } from "@/RecipientInput"
import type { Uploaded } from "@/Compose"
import { previewable } from "@/mail/viewer/kinds"
import { useClient } from "@/mail/editor/client"
const InviteCard = lazy(() => import("@/calendar/InviteCard").then((m) => ({ default: m.InviteCard })))

/** Accept / Maybe / Decline for messages carrying a text/calendar invitation (Calendar phase 2). */
function Invite({ email }: { email: Email }) {
  const client = useClient()
  return client ? <Suspense fallback={null}><InviteCard client={client} email={email} /></Suspense> : null
}
import { fetchBlob } from "@/mail/viewer/blob"
import { thumbnail } from "@/mail/viewer/thumbs"

// The viewer and its libraries (pdf.js, mammoth, SheetJS) load only when a file is opened.
// The reply editor (Tiptap) loads when a reply is opened.
const ReplyBox = lazy(() => import("@/mail/ReplyBox").then((m) => ({ default: m.ReplyBox })))
const AttachmentViewer = lazy(() => import("@/mail/viewer/AttachmentViewer"))
import { displayName, folderLabel, fullTime } from "@/util"

function bodyOf(e: Email): { html?: string; text?: string } {
  const v = e.bodyValues ?? {}
  const join = (parts?: { partId?: string | null }[]) => (parts ?? []).map((p) => (p.partId ? v[p.partId]?.value : undefined) ?? "").join("\n")
  const html = join(e.htmlBody)
  if (e.htmlBody?.some((p) => p.type === "text/html") && html.trim()) return { html }
  return { text: join(e.textBody) }
}

/** Split plain text at the reply quote ("On … wrote:" or a run of > lines). */
export function splitQuote(text: string): { main: string; quote: string } {
  const m = text.match(/\n+(On .{4,200} wrote:\s*\n>|-{5,} ?Forwarded message|-{5,} ?Original Message)/i) ?? text.match(/\n+>.*(\n>.*)*\s*$/)
  return m?.index !== undefined && m.index > 0 ? { main: text.slice(0, m.index).trimEnd(), quote: text.slice(m.index).replace(/^\n+/, "") } : { main: text, quote: "" }
}

/** Remove the trailing quoted block from HTML mail (Gmail, Outlook, Apple Mail markers). */
function splitHtmlQuote(html: string): { main: string; hasQuote: boolean } {
  if (typeof DOMParser === "undefined") return { main: html, hasQuote: false }
  const doc = new DOMParser().parseFromString(html, "text/html")
  const q = doc.querySelectorAll(".gmail_quote, blockquote[type=cite], #divRplyFwdMsg, #appendonsend")
  if (!q.length) return { main: html, hasQuote: false }
  q.forEach((n) => { if (n.id === "appendonsend") { let s = n.nextSibling; while (s) { const nx = s.nextSibling; s.remove(); s = nx } } n.remove() })
  return { main: doc.body.innerHTML, hasQuote: true }
}

const me_ = (a: EmailAddress, me: string) => a.email.toLowerCase() === me.toLowerCase()
function recipLine(e: Email, me: string): string {
  const all = [...(e.to ?? []), ...(e.cc ?? [])]
  if (!all.length) return "to undisclosed recipients"
  const names = all.map((a) => (me_(a, me) ? "me" : (a.name || a.email).split(" ")[0]!))
  const head = names.slice(0, 2).join(", ")
  return `to ${head}${names.length > 2 ? ` +${names.length - 2}` : ""}`
}

function fileIcon(a: Attachment) {
  const t = a.type ?? "", n = (a.name ?? "").toLowerCase()
  if (t.startsWith("image/")) return FileImage
  if (/sheet|excel|csv/.test(t) || /\.(xlsx?|csv|numbers)$/.test(n)) return FileSpreadsheet
  if (/zip|compressed|tar/.test(t)) return FileArchive
  if (/json|xml|html|javascript/.test(t)) return FileCode2
  return FileText
}

function AttachmentChip({ a, onDownload, onOpen }: { a: Attachment; onDownload: (a: Attachment) => Promise<void>; onOpen: () => void }) {
  const client = useClient()
  const [busy, setBusy] = useState(false)
  const [src, setSrc] = useState<string | null>(null)
  const canView = previewable(a)
  useEffect(() => {
    if (!client) return
    let live = true
    void thumbnail(a, client).then((u) => { if (live && u) setSrc(u) })
    return () => { live = false }
  }, [a.blobId, client]) // eslint-disable-line react-hooks/exhaustive-deps
  const Icon = fileIcon(a)
  const ext = (a.name?.split(".").pop() ?? "").slice(0, 4).toUpperCase()
  return (
    <li className="group/att relative flex h-14 min-w-0 items-center gap-3 rounded-md border bg-card ps-2 pe-2 hover:bg-panel">
      <button type="button" onClick={() => (canView ? onOpen() : (setBusy(true), void onDownload(a).finally(() => setBusy(false))))}
        aria-label={canView ? `Preview ${a.name ?? "attachment"}` : `Download ${a.name ?? "attachment"}`}
        className="flex h-full min-w-0 flex-1 items-center gap-3 rounded text-start outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded bg-panel">
          {src ? <img src={src} alt="" className="size-full object-cover object-top" /> : (
            <span className="flex flex-col items-center gap-0.5"><Icon className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden="true" />{ext && <span className="font-mono text-[8px] leading-none font-semibold text-muted-foreground">{ext}</span>}</span>
          )}
        </span>
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate text-[13px] font-medium text-foreground">{a.name || "Untitled"}</span>
          <span className="font-mono text-xs text-muted-foreground">{fileSize(a.size)}</span>
        </span>
      </button>
      <IconBtn label={`Download ${a.name ?? "attachment"}`} disabled={busy} onClick={() => { setBusy(true); void onDownload(a).finally(() => setBusy(false)) }}
        className="opacity-0 group-hover/att:opacity-100 focus-visible:opacity-100">
        {busy ? <Loader2 className="animate-spin" /> : <Download />}
      </IconBtn>
    </li>
  )
}

/** Inline images (cid:) in HTML mail: fetched from the attachment blobs and swapped in as data URLs. */
function useCidImages(email: Email, html: string | undefined): string | undefined {
  const client = useClient()
  const [map, setMap] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!client || !html || !/cid:/i.test(html)) return
    const parts = (email.attachments ?? []).filter((a) => a.cid && (a.size ?? 0) < 6_000_000 && (a.type ?? "").startsWith("image/"))
    let live = true
    void Promise.all(parts.map(async (a) => {
      const blob = await fetchBlob(client, a)
      const data = await new Promise<string>((res) => { const f = new FileReader(); f.onload = () => res(String(f.result)); f.readAsDataURL(blob) })
      return [a.cid!.replace(/^<|>$/g, ""), data] as const
    })).then((pairs) => { if (live) setMap(Object.fromEntries(pairs)) }).catch(() => undefined)
    return () => { live = false }
  }, [email.id, html, client]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!html || !Object.keys(map).length) return html
  return html.replace(/cid:([^"'\s)>]+)/gi, (m, id: string) => map[decodeURIComponent(id)] ?? m)
}

function Message({ email, me, expanded, phone, onToggle, onDownload, onPreview, onReply, onReplyAll, onForward, onOriginal }: {
  email: Email; me: string; expanded: boolean; phone?: boolean; onToggle: () => void
  onDownload: (a: Attachment) => Promise<void>; onPreview: (files: Attachment[], i: number) => void
  onReply: () => void; onReplyAll: () => void; onForward: () => void; onOriginal: () => void
}) {
  const name = displayName(email.from)
  const addr = email.from?.[0]?.email ?? ""
  const body0 = useMemo(() => (expanded ? bodyOf(email) : {}), [email, expanded])
  const cidHtml = useCidImages(email, body0.html)
  const body = useMemo(() => (cidHtml !== undefined ? { ...body0, html: cidHtml } : body0), [body0, cidHtml])
  const text = useMemo(() => (body.text !== undefined ? splitQuote(body.text) : null), [body.text])
  const html = useMemo(() => (body.html ? splitHtmlQuote(body.html) : null), [body.html])
  const [showQuote, setShowQuote] = useState(false)
  const [details, setDetails] = useState(false)
  const files = (email.attachments ?? []).filter((a) => a.disposition !== "inline" || !a.cid)

  if (!expanded) {
    return (
      <button type="button" onClick={onToggle} className={cn("flex w-full items-center gap-3 border-b text-start outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", phone ? "h-14 px-4" : "h-11 px-8")}>
        <PersonAvatar name={name} email={addr} size={24} />
        <span className={cn("shrink-0 truncate text-[13px] font-semibold text-foreground", phone ? "w-28" : "w-40")}>{name}</span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{email.preview}</span>
        {(email.attachments?.length ?? 0) > 0 && <FileText className="size-3.5 text-muted-foreground" aria-label="Has attachment" />}
        <time className="shrink-0 font-mono text-xs text-muted-foreground" dateTime={email.receivedAt}>{rowTime(email.receivedAt)}</time>
      </button>
    )
  }
  const quoteBtn = (
    <button type="button" onClick={() => setShowQuote((s) => !s)} aria-label={showQuote ? "Hide quoted text" : "Show quoted text"} aria-expanded={showQuote}
      className="mt-3 flex h-4 w-6 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-[4px] bg-panel text-muted-foreground hover:bg-panel-2 hover:text-foreground">
      <MoreHorizontal className="size-3.5" aria-hidden="true" />
    </button>
  )
  return (
    <article className={cn("border-b", phone ? "px-4 py-4" : "px-8 py-6")} aria-label={`Message from ${name}`}>
      <div className="flex items-start gap-3">
        <PersonAvatar name={name} email={addr} size={32} />
        <div className="grid min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <button type="button" onClick={onToggle} className="inline-flex min-h-6 pointer-coarse:min-h-11 items-center truncate text-[14px] font-semibold text-foreground hover:underline">{name}</button>
            <span className={cn("truncate text-[13px] text-muted-foreground", phone && "hidden")}>&lt;{addr}&gt;</span>
          </div>
          <button type="button" onClick={() => setDetails((d) => !d)} aria-expanded={details} className="flex min-h-6 pointer-coarse:min-h-11 w-fit items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
            {recipLine(email, me)}<ChevronDown className={cn("size-3 transition-transform", details && "rotate-180")} aria-hidden="true" />
          </button>
        </div>
        <time className="mt-0.5 shrink-0 font-mono text-xs text-muted-foreground" dateTime={email.receivedAt} title={fullTime(email.receivedAt)}>{rowTime(email.receivedAt)}{new Date(email.receivedAt).toDateString() !== new Date().toDateString() ? ` ${clock(new Date(email.receivedAt))}` : ""}</time>
        <IconBtn label="Reply" keys="R" onClick={onReply} className="-mt-1"><Reply /></IconBtn>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><IconBtn label="More" className="-mt-1"><MoreHorizontal /></IconBtn></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52 rounded-lg">
            <DropdownMenuItem className="h-8 text-[13px]" onSelect={onReply}><Reply /> Reply<Key className="ms-auto">R</Key></DropdownMenuItem>
            <DropdownMenuItem className="h-8 text-[13px]" onSelect={onReplyAll}><ReplyAll /> Reply all<Key className="ms-auto">A</Key></DropdownMenuItem>
            <DropdownMenuItem className="h-8 text-[13px]" onSelect={onForward}><Forward /> Forward<Key className="ms-auto">F</Key></DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="h-8 text-[13px]" onSelect={onOriginal}><FileCode2 /> Show original</DropdownMenuItem>
            <DropdownMenuItem className="h-8 text-[13px]" data-share-with-support onSelect={() => window.dispatchEvent(new CustomEvent(SHARE_EVENT, { detail: { subject: email.subject ?? "", snippet: (email.preview ?? "").slice(0, 300) } }))}><LifeBuoy /> Share with support…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {details && (
        <dl className={cn("mt-3 grid w-fit max-w-full grid-cols-[auto_1fr] gap-x-4 gap-y-1 break-words rounded-md border bg-panel px-3 py-2 text-xs", !phone && "ms-11")}>
          <dt className="text-muted-foreground">From</dt><dd>{name} &lt;{addr}&gt;</dd>
          <dt className="text-muted-foreground">To</dt><dd>{(email.to ?? []).map((a) => a.name ? `${a.name} <${a.email}>` : a.email).join(", ") || "—"}</dd>
          {email.cc?.length ? <><dt className="text-muted-foreground">Cc</dt><dd>{email.cc.map((a) => a.name ? `${a.name} <${a.email}>` : a.email).join(", ")}</dd></> : null}
          <dt className="text-muted-foreground">Date</dt><dd className="font-mono">{fullTime(email.receivedAt)}</dd>
          <dt className="text-muted-foreground">Mailed by</dt><dd>{addr.split("@")[1] ?? "—"}</dd>
        </dl>
      )}
      <div className={cn("mt-4 max-w-[720px] text-foreground", phone ? "text-[15px] leading-6" : "ms-11 text-[14px] leading-[22px]")}>
        {html ? (
          <>
            <HtmlMail html={showQuote ? body.html! : html.main} />
            {html.hasQuote && quoteBtn}
          </>
        ) : (
          <div className="whitespace-pre-wrap break-words">
            {text?.main}
            {text?.quote && quoteBtn}
            {text?.quote && showQuote && <div className="mt-3 border-s-2 ps-3 text-ink-2">{text.quote}</div>}
          </div>
        )}
        <Invite email={email} />
        {files.length > 0 && (
          <ul className="mail-files mt-5 grid grid-cols-2 gap-2 xl:grid-cols-3" aria-label={`${files.length} attachment${files.length > 1 ? "s" : ""}`}>
            {files.map((a) => <AttachmentChip key={a.blobId + (a.partId ?? "")} a={a} onDownload={onDownload} onOpen={() => onPreview(files.filter(previewable), files.filter(previewable).indexOf(a))} />)}
          </ul>
        )}
      </div>
    </article>
  )
}

const CHEATS: [string, string][] = [["J K", "Next / previous"], ["E", "Archive"], ["R", "Reply"], ["C", "Compose"], ["H", "Snooze"], ["/", "Search"], ["⌘ K", "Commands"], ["?", "All shortcuts"]]

interface Props {
  /** Phone layout: full-screen thread, compact toolbar, sticky reply bar. */
  phone?: boolean
  /** Tablet: the compact toolbar (the reading pane is narrow). */
  compact?: boolean
  /** Sieve-backed thread rules (same handlers as the context panel's Thread tab); null when unsupported. */
  rules?: { muted: boolean; blocked: boolean; onCreateFilter: () => void; onMute: () => void; onBlock: () => void } | null
  messages: Email[] | null
  loading: boolean
  error: boolean
  me: string
  sig: string
  labels: Mailbox[]
  folders: Mailbox[]
  position: { index: number; total: number } | null
  starred: boolean
  showBack: boolean
  contextOpen: boolean
  canArchive: boolean
  canSchedule: boolean
  maxDelay: number
  contacts: Contact[]
  reply: { mode: ReplyMode; n: number } | null
  onBack: () => void
  onRetry: () => void
  onArchive: () => void
  onDelete: () => void
  onSnooze: (d: Date) => void
  onMoveTo: (id: string) => void
  onLabel: (id: string, on: boolean) => void
  onMarkUnread: () => void
  onToggleStar: () => void
  onSpam: () => void
  onPrev: () => void
  onNext: () => void
  onToggleContext: () => void
  onSend: (o: Outgoing) => Promise<void>
  onUpload: (f: File) => Promise<Uploaded>
  onPopOut: (o: Outgoing) => void
  onDownload: (a: Attachment) => Promise<void>
  thumb: (a: Attachment) => Promise<string>
  onOriginal: (e: Email) => void
  onCopyLink: () => void
  snoozeOpen: boolean
  onSnoozeOpen: (o: boolean) => void
}

export function MailDisplay(p: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [unfold, setUnfold] = useState(false)
  const [composer, setComposer] = useState<ReplyMode | null>(null)
  const [viewer, setViewer] = useState<{ files: Attachment[]; index: number } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const msgs = p.messages
  const last = msgs?.[msgs.length - 1]
  const threadKey = msgs?.[0]?.threadId ?? msgs?.[0]?.id

  useEffect(() => {
    if (!msgs) return
    setOpen(new Set(msgs.filter((m, i) => i === msgs.length - 1 || !m.keywords?.$seen).map((m) => m.id)))
    setUnfold(false)
    setComposer(null)
    scroller.current?.scrollTo(0, 0)
  }, [threadKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (p.reply && msgs) setComposer(p.reply.mode) }, [p.reply?.n]) // eslint-disable-line react-hooks/exhaustive-deps

  const participants = useMemo(() => {
    const m = new Map<string, EmailAddress>()
    for (const e of msgs ?? []) for (const a of [...(e.from ?? []), ...(e.to ?? []), ...(e.cc ?? [])]) if (!m.has(a.email.toLowerCase())) m.set(a.email.toLowerCase(), a)
    return [...m.values()]
  }, [msgs])
  const threadLabels = useMemo(() => {
    const ids = new Set<string>()
    for (const e of msgs ?? []) for (const l of labelsOf(e, p.labels)) ids.add(l.id)
    return p.labels.filter((l) => ids.has(l.id))
  }, [msgs, p.labels])

  const phoneToolbar = (
    <div className="flex h-[52px] shrink-0 items-center gap-0.5 border-b ps-1 pe-1">
      {p.showBack && <IconBtn size={32} label="Back to list" onClick={p.onBack}><ArrowLeft /></IconBtn>}
      <span className="min-w-0 flex-1" />
      {last && (
        <>
          {p.canArchive && <IconBtn size={32} label="Archive" onClick={p.onArchive}><Archive /></IconBtn>}
          <IconBtn size={32} label="Delete" onClick={p.onDelete}><Trash2 /></IconBtn>
          <SnoozeMenu onPick={p.onSnooze} open={p.snoozeOpen} onOpenChange={p.onSnoozeOpen}><IconBtn size={32} label="Snooze"><AlarmClock /></IconBtn></SnoozeMenu>
          <IconBtn size={32} label={p.starred ? "Unstar" : "Star"} onClick={p.onToggleStar} aria-pressed={p.starred} className={cn(p.starred && "text-foreground")}>
            <Star className={cn(p.starred && "fill-current")} />
          </IconBtn>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><IconBtn size={32} label="More"><MoreHorizontal /></IconBtn></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 rounded-lg">
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.onMarkUnread}><Mail /> Mark as unread</DropdownMenuItem>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="h-8 text-[13px]"><FolderInput /> Move to</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-52">
                  {p.folders.map((b) => <DropdownMenuItem key={b.id} className="h-8 text-[13px]" onSelect={() => p.onMoveTo(b.id)}>{folderLabel(b)}</DropdownMenuItem>)}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="h-8 text-[13px]"><Tag /> Label</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-52">
                  {!p.labels.length && <p className="px-2 py-1.5 text-xs text-muted-foreground">No labels yet.</p>}
                  {p.labels.map((l) => {
                    const on = threadLabels.some((x) => x.id === l.id)
                    return <DropdownMenuCheckboxItem key={l.id} className="h-8 gap-2 text-[13px]" checked={on} onCheckedChange={(v) => p.onLabel(l.id, Boolean(v))} onSelect={(e) => e.preventDefault()}><LabelDot name={l.name} />{l.name}</DropdownMenuCheckboxItem>
                  })}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="h-8 text-[13px]" disabled={!p.position || p.position.index <= 1} onSelect={p.onPrev}><ArrowUp /> Newer conversation</DropdownMenuItem>
              <DropdownMenuItem className="h-8 text-[13px]" disabled={!p.position || p.position.index >= p.position.total} onSelect={p.onNext}><ArrowDown /> Older conversation</DropdownMenuItem>
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.onToggleContext}><UserRound /> Details and people</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => last && p.onOriginal(last)}><FileCode2 /> Show original</DropdownMenuItem>
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.onCopyLink}><Link2 /> Copy link</DropdownMenuItem>
              {p.rules && <>
                <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.rules.onCreateFilter}><Filter /> Create filter…</DropdownMenuItem>
                <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.rules.onMute}><BellOff /> {p.rules.muted ? "Unmute conversation" : "Mute conversation"}</DropdownMenuItem>
                <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.rules.onBlock}><Ban /> {p.rules.blocked ? "Unblock sender" : "Block sender"}</DropdownMenuItem>
              </>}
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.onSpam}><ShieldAlert /> Report spam</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
    </div>
  )

  const toolbar = p.phone || p.compact ? phoneToolbar : (
    <div className="flex h-12 shrink-0 items-center gap-0.5 overflow-x-auto border-b px-3 [scrollbar-width:none]">
      {p.showBack && <IconBtn size={32} label="Back to list" keys="Esc" onClick={p.onBack}><ArrowLeft /></IconBtn>}
      {last && (
        <>
          {p.canArchive && <IconBtn size={32} label="Archive" keys="E" onClick={p.onArchive}><Archive /></IconBtn>}
          <SnoozeMenu onPick={p.onSnooze} open={p.snoozeOpen} onOpenChange={p.onSnoozeOpen}><IconBtn size={32} label="Snooze" keys="H"><AlarmClock /></IconBtn></SnoozeMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><IconBtn size={32} label="Move to" keys="V"><FolderInput /></IconBtn></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52 rounded-lg">
              <DropdownMenuLabel className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Move to</DropdownMenuLabel>
              {p.folders.map((b) => <DropdownMenuItem key={b.id} className="h-8 text-[13px]" onSelect={() => p.onMoveTo(b.id)}>{folderLabel(b)}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><IconBtn size={32} label="Label" keys="L"><Tag /></IconBtn></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52 rounded-lg">
              <DropdownMenuLabel className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Labels</DropdownMenuLabel>
              {!p.labels.length && <p className="px-2 py-1.5 text-xs text-muted-foreground">No labels yet.</p>}
              {p.labels.map((l) => {
                const on = threadLabels.some((x) => x.id === l.id)
                return <DropdownMenuCheckboxItem key={l.id} className="h-8 gap-2 text-[13px]" checked={on} onCheckedChange={(v) => p.onLabel(l.id, Boolean(v))} onSelect={(e) => e.preventDefault()}><LabelDot name={l.name} />{l.name}</DropdownMenuCheckboxItem>
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <IconBtn size={32} label="Mark as unread" keys="U" onClick={p.onMarkUnread}><Mail /></IconBtn>
          <IconBtn size={32} label="Delete" keys="#" onClick={p.onDelete}><Trash2 /></IconBtn>
          <IconBtn size={32} label={p.starred ? "Unstar" : "Star"} keys="S" onClick={p.onToggleStar} aria-pressed={p.starred} className={cn(p.starred && "text-foreground")}>
            <Star className={cn(p.starred && "fill-current")} />
          </IconBtn>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><IconBtn size={32} label="More"><MoreHorizontal /></IconBtn></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52 rounded-lg">
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => window.print()}><Printer /> Print</DropdownMenuItem>
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => last && p.onOriginal(last)}><FileCode2 /> Show original</DropdownMenuItem>
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.onCopyLink}><Link2 /> Copy link</DropdownMenuItem>
              {p.rules && <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.rules.onCreateFilter}><Filter /> Create filter…</DropdownMenuItem>
                <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.rules.onMute}><BellOff /> {p.rules.muted ? 'Unmute conversation' : 'Mute conversation'}</DropdownMenuItem>
                <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.rules.onBlock}><Ban /> {p.rules.blocked ? 'Unblock sender' : 'Block sender'}</DropdownMenuItem>
              </>}
              <DropdownMenuSeparator />
              <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.onSpam}><ShieldAlert /> Report spam</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
      <div className="ms-auto flex items-center gap-0.5">
        {p.position && <span className="me-1.5 hidden font-mono md:inline text-xs text-muted-foreground tabular-nums">{p.position.index} of {p.position.total.toLocaleString()}</span>}
        {last && <IconBtn size={32} label="Previous" keys="K" onClick={p.onPrev} disabled={!p.position || p.position.index <= 1}><ChevronUp /></IconBtn>}
        {last && <IconBtn size={32} label="Next" keys="J" onClick={p.onNext} disabled={!p.position || p.position.index >= p.position.total}><ChevronDown /></IconBtn>}
        <IconBtn size={32} label={p.contextOpen ? "Hide details" : "Show details"} keys="I" active={p.contextOpen} aria-pressed={p.contextOpen} onClick={p.onToggleContext}><PanelRight /></IconBtn>
      </div>
    </div>
  )

  if (p.loading || p.error || !msgs || !last) {
    return (
      <div className="flex h-full min-w-0 flex-col bg-background">
        {toolbar}
        {p.loading ? (
          <div className={cn("mx-auto w-full max-w-[784px] pt-6", p.phone ? "px-4" : "px-8")} role="status" aria-label="Opening conversation">
            <div className="h-4 w-80 max-w-full animate-[pulse_1.2s_ease-in-out_infinite] rounded-[4px] bg-panel-2" />
            <div className="mt-3 h-2.5 w-56 animate-[pulse_1.2s_ease-in-out_infinite] rounded-[4px] bg-panel-2" />
            {[0, 1, 2].map((i) => (
              <div key={i} className="mt-8 flex gap-3">
                <div className="size-8 shrink-0 animate-[pulse_1.2s_ease-in-out_infinite] rounded-full bg-panel-2" />
                <div className="flex flex-1 flex-col gap-2.5"><div className="h-2.5 w-40 animate-[pulse_1.2s_ease-in-out_infinite] rounded-[4px] bg-panel-2" /><div className="h-2.5 w-full animate-[pulse_1.2s_ease-in-out_infinite] rounded-[4px] bg-panel-2" /><div className="h-2.5 w-3/4 animate-[pulse_1.2s_ease-in-out_infinite] rounded-[4px] bg-panel-2" /></div>
              </div>
            ))}
          </div>
        ) : p.error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            <p className="text-[15px] font-semibold">Couldn’t open this conversation</p>
            <button type="button" onClick={p.onRetry} className="h-8 rounded-md border border-line-strong px-3 text-[13px] font-medium hover:bg-panel">Try again</button>
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-5 p-8 text-center">
            <p className="text-[15px] font-semibold text-foreground">No conversation selected</p>
            <dl className="grid grid-cols-2 gap-x-10 gap-y-2.5 text-start">
              {CHEATS.map(([k, label]) => (
                <div key={label} className="flex items-center gap-2.5">
                  <dt className="flex w-12 justify-end gap-0.5">{k.split(" ").map((x) => <Key key={x}>{x}</Key>)}</dt>
                  <dd className="text-[13px] text-ink-2">{label}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    )
  }

  const subject = msgs[0]?.subject?.replace(/^(re|fwd?):\s*/i, "") || "(no subject)"
  // Fold: when more than three collapsed messages sit between the first and the expanded tail.
  const firstOpenIdx = msgs.findIndex((m, i) => i > 0 && open.has(m.id))
  const middle = firstOpenIdx > 1 ? msgs.slice(1, firstOpenIdx) : []
  const fold = !unfold && middle.length > 3

  return (
    <div className="flex h-full min-w-0 flex-col bg-background">
      {toolbar}
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[848px]">
          <header className={cn("pb-4", p.phone ? "px-4 pt-4" : "px-8 pt-6")}>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <h2 className={cn("mail-subject font-semibold tracking-[-0.01em] text-foreground", p.phone ? "text-[22px] leading-7" : "line-clamp-2 text-[20px] leading-7")}>{subject}</h2>
              {threadLabels.map((l) => <LabelChip key={l.id} name={l.name} />)}
              {msgs.length > 1 && <span className="font-mono text-xs text-muted-foreground">{msgs.length}</span>}
            </div>
            <div className="mt-2 flex items-center gap-2.5 text-xs text-muted-foreground">
              <span className="flex -space-x-1">
                {participants.slice(0, 4).map((a) => <PersonAvatar key={a.email} name={a.name || a.email} email={a.email} size={16} className="ring-2 ring-background" />)}
              </span>
              {participants.length > 4 && <span className="font-mono">+{participants.length - 4}</span>}
              <span>{msgs.length} message{msgs.length > 1 ? "s" : ""} · {participants.length} participant{participants.length > 1 ? "s" : ""} · Last activity <span className="font-mono">{rowTime(last.receivedAt)}</span></span>
            </div>
          </header>
          <div className="border-t">
            {msgs.map((m, i) => {
              if (fold && i > 0 && i < firstOpenIdx) {
                if (i !== 1) return null
                return (
                  <div key="fold" className="relative flex h-9 items-center justify-center border-b">
                    <button type="button" onClick={() => setUnfold(true)} className="relative z-10 rounded-full border bg-background px-3 py-0.5 text-xs font-medium text-brand hover:bg-brand-tint">
                      ⋯ {middle.length} earlier messages
                    </button>
                  </div>
                )
              }
              return (
                <Message key={m.id} email={m} me={p.me} phone={p.phone} expanded={open.has(m.id)} onDownload={p.onDownload} onPreview={(files, i) => setViewer({ files, index: i })}
                  onToggle={() => setOpen((s) => { const n = new Set(s); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n })}
                  onReply={() => setComposer("reply")} onReplyAll={() => setComposer("all")} onForward={() => setComposer("forward")} onOriginal={() => p.onOriginal(m)} />
              )
            })}
          </div>
        </div>
      </div>
      {p.phone ? (
        composer ? (
          <Suspense fallback={<div className="fixed inset-0 z-[55] flex items-center justify-center bg-background text-[13px] text-muted-foreground">Opening reply…</div>}>
            <ReplyBox phone latest={last} mode={composer} me={p.me} sig={p.sig} contacts={p.contacts} canSchedule={p.canSchedule} maxDelay={p.maxDelay} canArchive={p.canArchive}
              onMode={setComposer} onSend={p.onSend} onUpload={p.onUpload} onClose={() => setComposer(null)} onPopOut={p.onPopOut} />
          </Suspense>
        ) : (
          <div data-reply-bar className="flex shrink-0 items-center gap-2 border-t bg-background px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <button type="button" onClick={() => setComposer("reply")} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-line-strong text-[15px] font-medium text-foreground outline-none active:bg-panel focus-visible:ring-2 focus-visible:ring-ring"><Reply className="size-4 stroke-[1.5]" aria-hidden="true" />Reply</button>
            <IconBtn size={32} label="Reply all" onClick={() => setComposer("all")} className="border"><ReplyAll /></IconBtn>
            <IconBtn size={32} label="Forward" onClick={() => setComposer("forward")} className="border"><Forward /></IconBtn>
          </div>
        )
      ) : (
      <div className="mx-auto flex max-h-[55%] w-full max-w-[848px] shrink-0 flex-col px-8 pt-2 pb-4">
                      {composer ? (
              <Suspense fallback={<div className="flex h-40 items-center justify-center rounded-lg border text-[13px] text-muted-foreground">Opening reply…</div>}><ReplyBox latest={last} mode={composer} me={p.me} sig={p.sig} contacts={p.contacts} canSchedule={p.canSchedule} maxDelay={p.maxDelay} canArchive={p.canArchive}
                onMode={setComposer} onSend={p.onSend} onUpload={p.onUpload} onClose={() => setComposer(null)} onPopOut={p.onPopOut} /></Suspense>
            ) : (
              <div className="flex h-11 items-center gap-1 rounded-lg border px-1.5">
                <button type="button" onClick={() => setComposer("reply")} className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-ink-2 hover:bg-panel hover:text-foreground"><Reply className="size-4 stroke-[1.5]" aria-hidden="true" />Reply</button>
                <button type="button" onClick={() => setComposer("all")} className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-ink-2 hover:bg-panel hover:text-foreground"><ReplyAll className="size-4 stroke-[1.5]" aria-hidden="true" />Reply all</button>
                <button type="button" onClick={() => setComposer("forward")} className="flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-ink-2 hover:bg-panel hover:text-foreground"><Forward className="size-4 stroke-[1.5]" aria-hidden="true" />Forward</button>
                <span className="ms-auto hidden pe-2 text-xs text-muted-foreground lg:inline"><span className="font-mono">R</span> to reply · <span className="font-mono">A</span> reply all · <span className="font-mono">F</span> forward</span>
              </div>
            )}
          </div>
      )}
      {viewer && (
        <Suspense fallback={null}>
          <AttachmentViewer files={viewer.files} index={viewer.index} onIndex={(index) => setViewer({ ...viewer, index })} onClose={() => setViewer(null)}
            onDownload={p.onDownload} onOpenFiles={() => { window.location.hash = "/files" }} />
        </Suspense>
      )}
    </div>
  )
}
