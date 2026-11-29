import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { Archive, ArrowLeft, Download, Flag, Forward, Loader2, MailOpen, Paperclip, Reply, ReplyAll, Trash2 } from "lucide-react"

import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Attachment, Email, EmailAddress } from "@/jmap"
import { HtmlMail } from "@/MailBody"
import { displayName, fullTime, initials, shortTime } from "@/util"

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
const addrs = (a?: EmailAddress[] | null) => (a ?? []).map((x) => x.name || x.email).join(", ")
const size = (n?: number) => (!n ? "" : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`)

function bodyOf(e: Email): { html?: string; text?: string } {
  const v = e.bodyValues ?? {}
  const join = (parts?: { partId?: string | null }[]) => (parts ?? []).map((p) => (p.partId ? v[p.partId]?.value : undefined) ?? "").join("\n")
  const html = join(e.htmlBody)
  if (e.htmlBody?.some((p) => p.type === "text/html") && html.trim()) return { html }
  return { text: join(e.textBody) }
}
function trimQuote(text: string) {
  const m = text.match(/\n+On .{4,200} wrote:\n>/)
  return m?.index !== undefined ? { main: text.slice(0, m.index).trimEnd(), quoted: true } : { main: text, quoted: false }
}

function ToolButton({ label, shortcut, onClick, children, pressed }: { label: string; shortcut?: string; onClick: () => void; children: React.ReactNode; pressed?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" onClick={onClick} aria-label={label} aria-pressed={pressed}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}{shortcut && <Kbd className="ms-2">{shortcut}</Kbd>}</TooltipContent>
    </Tooltip>
  )
}

function Message({ email, expanded, onToggle, onDownload }: { email: Email; expanded: boolean; onToggle: () => void; onDownload: (a: Attachment) => Promise<void> }) {
  const name = displayName(email.from)
  const body = useMemo(() => (expanded ? bodyOf(email) : {}), [email, expanded])
  const text = useMemo(() => (body.text !== undefined ? trimQuote(body.text) : null), [body.text])
  const [quote, setQuote] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const files = (email.attachments ?? []).filter((a) => a.disposition !== "inline" || !a.cid)

  if (!expanded) {
    return (
      <button onClick={onToggle} className="flex w-full items-center gap-3 px-4 py-3 text-start text-sm hover:bg-accent/60">
        <Avatar className="size-7"><AvatarFallback className="text-[11px]">{initials(name)}</AvatarFallback></Avatar>
        <span className="w-28 shrink-0 truncate font-medium sm:w-40">{name}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{email.preview}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{shortTime(email.receivedAt)}</span>
      </button>
    )
  }
  return (
    <article className="flex flex-col">
      <div className="flex items-start gap-4 p-4">
        <Avatar><AvatarFallback>{initials(name)}</AvatarFallback></Avatar>
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex items-baseline gap-2">
            <span className="font-semibold">{name}</span>
            <span className="truncate text-xs text-muted-foreground">{email.from?.[0]?.email}</span>
          </div>
          <div className="line-clamp-1 text-xs text-muted-foreground">
            To: {addrs(email.to) || "undisclosed recipients"}{email.cc?.length ? ` · Cc: ${addrs(email.cc)}` : ""}
          </div>
        </div>
        <time className="hidden shrink-0 text-xs text-muted-foreground sm:block" dateTime={email.receivedAt}>{fullTime(email.receivedAt)}</time>
      </div>
      <div className="px-4 pb-4 text-sm sm:ps-[4.25rem]">
        {body.html ? <HtmlMail html={body.html} /> : (
          <div className="whitespace-pre-wrap leading-relaxed">
            {quote || !text ? body.text : text.main}
            {text?.quoted && !quote && (
              <Button variant="outline" size="xs" className="mt-3 block tracking-widest" onClick={() => setQuote(true)} aria-label="Show quoted text">•••</Button>
            )}
          </div>
        )}
        {files.length > 0 && (
          <div className="mail-files mt-4 flex flex-col gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Paperclip className="size-3.5" aria-hidden="true" />{files.length} attachment{files.length > 1 ? "s" : ""}</span>
            <ul className="grid gap-2 sm:grid-cols-2">
              {files.map((a) => (
                <li key={a.blobId} className="flex items-center gap-3 rounded-lg border p-2 ps-3">
                  <span className="grid min-w-0 flex-1 leading-tight">
                    <span className="truncate text-sm font-medium">{a.name || "Untitled"}</span>
                    <span className="text-xs text-muted-foreground">{size(a.size)}</span>
                  </span>
                  <Button variant="ghost" size="icon" disabled={busy === a.blobId} aria-label={`Download ${a.name ?? "attachment"}`}
                    onClick={() => { setBusy(a.blobId); void onDownload(a).finally(() => setBusy(null)) }}>
                    {busy === a.blobId ? <Loader2 className="animate-spin" /> : <Download />}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </article>
  )
}

interface Props {
  messages: Email[] | null
  loading: boolean
  error: boolean
  flagged: boolean
  replyToName: string
  showBack?: boolean
  onBack: () => void
  onRetry: () => void
  onReply: () => void
  onReplyAll: () => void
  onForward: () => void
  onQuickReply: (text: string) => Promise<void>
  onArchive?: () => void
  onDelete?: () => void
  onToggleFlag: () => void
  onMarkUnread: () => void
  onDownload: (a: Attachment) => Promise<void>
}

export function MailDisplay(p: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const msgs = p.messages
  const last = msgs?.[msgs.length - 1]
  const many = last ? (last.to?.length ?? 0) + (last.cc?.length ?? 0) > 1 : false

  useEffect(() => {
    if (!msgs) return
    setOpen(new Set(msgs.filter((m, i) => i === msgs.length - 1 || !m.keywords?.$seen).map((m) => m.id)))
    setDraft("")
    scroller.current?.scrollTo(0, 0)
  }, [msgs])

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!draft.trim() || sending) return
    setSending(true)
    try { await p.onQuickReply(draft); setDraft("") } finally { setSending(false) }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[52px] items-center gap-1 px-2">
        {p.showBack && <Button variant="ghost" size="icon" onClick={p.onBack} aria-label="Back to list"><ArrowLeft /></Button>}
        {last && (
          <>
            {p.onArchive && <ToolButton label="Archive" shortcut="E" onClick={p.onArchive}><Archive /></ToolButton>}
            {p.onDelete && <ToolButton label="Move to trash" shortcut="#" onClick={p.onDelete}><Trash2 /></ToolButton>}
            <Separator orientation="vertical" className="mx-1 h-6" />
            <ToolButton label="Mark as unread" shortcut="U" onClick={p.onMarkUnread}><MailOpen /></ToolButton>
            <ToolButton label={p.flagged ? "Remove flag" : "Flag"} shortcut="S" onClick={p.onToggleFlag} pressed={p.flagged}>
              <Flag className={cn(p.flagged && "fill-foreground text-foreground")} />
            </ToolButton>
            <div className="ms-auto flex items-center gap-1">
              <ToolButton label="Reply" shortcut="R" onClick={p.onReply}><Reply /></ToolButton>
              {many && <ToolButton label="Reply all" onClick={p.onReplyAll}><ReplyAll /></ToolButton>}
              <ToolButton label="Forward" shortcut="F" onClick={p.onForward}><Forward /></ToolButton>
            </div>
          </>
        )}
      </div>
      <Separator />
      {p.loading && <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground"><Loader2 className="me-2 size-4 animate-spin" />Opening…</div>}
      {p.error && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm">
          <p className="font-medium">Couldn’t open this conversation</p>
          <Button variant="outline" size="sm" onClick={p.onRetry}>Try again</Button>
        </div>
      )}
      {!p.loading && !p.error && !msgs && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="text-sm text-muted-foreground">No message selected</p>
          <p className="flex flex-wrap items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <Kbd>J</Kbd><Kbd>K</Kbd> to move · <Kbd>R</Kbd> reply · <Kbd>E</Kbd> archive · <Kbd>C</Kbd> compose
          </p>
        </div>
      )}
      {!p.loading && !p.error && msgs && last && (
        <>
          <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex items-baseline gap-3 px-4 pt-5 pb-1">
              <h2 className="mail-subject text-lg font-semibold tracking-tight">{msgs[0]?.subject?.replace(/^(re|fwd?):\s*/i, "") || "(no subject)"}</h2>
              {msgs.length > 1 && <span className="text-xs text-muted-foreground">{msgs.length} messages</span>}
            </div>
            <div className="flex flex-col divide-y">
              {msgs.map((m) => (
                <Message key={m.id} email={m} expanded={open.has(m.id)} onDownload={p.onDownload}
                  onToggle={() => setOpen((s) => { const n = new Set(s); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n })} />
              ))}
            </div>
          </div>
          <Separator />
          <form className="p-4" onSubmit={submit}>
            <div className="grid gap-3">
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit() } }}
                placeholder={`Reply to ${p.replyToName}…`}
                aria-label="Quick reply"
                className="min-h-20 resize-none"
              />
              <div className="flex items-center">
                <span className="hidden items-center gap-1 text-xs text-muted-foreground sm:flex"><Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd><Kbd>↵</Kbd> to send</span>
                <Button type="submit" size="sm" className="ms-auto" disabled={!draft.trim() || sending}>
                  {sending && <Loader2 className="animate-spin" />}Send
                </Button>
              </div>
            </div>
          </form>
        </>
      )}
    </div>
  )
}
