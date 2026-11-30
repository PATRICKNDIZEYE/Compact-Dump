// Inline reply composer docked at the bottom of the thread (spec §8.4).
import { ChevronDown, Forward, Paperclip, Reply, ReplyAll, Trash2, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"

import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { IconBtn, Key } from "@/frame/bits"
import type { Email } from "@/jmap"
import { fileSize } from "@/mail/model"
import { MoreMenu } from "@/mail/editor/MoreMenu"
import { RichEditor, type RichEditorHandle } from "@/mail/editor/RichEditor"
import { composeBody, forwardQuote, replyQuote, type InlineImage, type Quote } from "@/mail/editor/sanitize"
import { useSignature } from "@/mail/editor/signatures"
import { templateVars } from "@/mail/editor/templatesStore"
import { SendButton, type SendOpts } from "@/mail/SendButton"
import { RecipientInput, type Contact } from "@/RecipientInput"
import { displayName, forwardSubject, fullTime, replySubject } from "@/util"
import type { Uploaded } from "@/Compose"

export type ReplyMode = "reply" | "all" | "forward"

export interface Outgoing {
  to: string; cc: string; bcc?: string; subject: string; body: string
  /** HTML alternative (editor content, signature and quote). */
  html?: string
  inline?: InlineImage[]
  /** Editor content on its own plus the folded quote, to restore the composer (undo send, pop-out). */
  draft?: { html: string; quote?: Quote }
  /** Set only when popping the reply out into the full composer. */
  quote?: Quote
  inReplyTo?: string[]; references?: string[]; attachments?: Uploaded[]
  at?: Date; remind?: boolean; archive?: boolean
}

const MODES: { id: ReplyMode; label: string; icon: typeof Reply; key: string }[] = [
  { id: "reply", label: "Reply", icon: Reply, key: "R" },
  { id: "all", label: "Reply all", icon: ReplyAll, key: "A" },
  { id: "forward", label: "Forward", icon: Forward, key: "F" },
]

function textOf(e: Email): string {
  const v = e.bodyValues ?? {}
  return (e.textBody ?? []).map((p) => (p.partId ? v[p.partId]?.value ?? "" : "")).join("\n")
    || Object.values(v).map((x) => x.value).join("\n").replace(/<[^>]+>/g, "") || e.preview || ""
}

function htmlOf(e: Email): string | null {
  const v = e.bodyValues ?? {}
  if (!e.htmlBody?.some((x) => x.type === "text/html")) return null
  const h = e.htmlBody.map((x) => (x.partId ? v[x.partId]?.value ?? "" : "")).join("\n")
  return h.trim() ? h : null
}

/** Recipients and quote (collapsed under ⋯ in the editor) for a reply mode. */
export function prefill(e: Email, mode: ReplyMode, me: string): { to: string; cc: string; subject: string; quote: Quote; attachments: Uploaded[] } {
  const lower = me.toLowerCase()
  const fromMe = e.from?.[0]?.email?.toLowerCase() === lower
  const target = fromMe ? e.to ?? [] : e.replyTo?.length ? e.replyTo : e.from ?? []
  if (mode === "forward") {
    const addr = (a?: { name?: string | null; email: string }[] | null) => (a ?? []).map((x) => (x.name ? `${x.name} <${x.email}>` : x.email)).join(", ")
    const header = ["---------- Forwarded message ----------", `From: ${addr(e.from)}`, `Date: ${fullTime(e.receivedAt)}`, `Subject: ${e.subject ?? ""}`, `To: ${addr(e.to)}`, ...(e.cc?.length ? [`Cc: ${addr(e.cc)}`] : [])]
    const files = (e.attachments ?? []).filter((a) => a.disposition !== "inline" || !a.cid).map((a) => ({ blobId: a.blobId, name: a.name || "attachment", type: a.type || "application/octet-stream", size: a.size ?? 0 }))
    return { to: "", cc: "", subject: forwardSubject(e.subject), quote: forwardQuote(header, htmlOf(e), textOf(e)), attachments: files }
  }
  const others = mode === "all" ? [...(e.to ?? []), ...(e.cc ?? [])].filter((a) => a.email.toLowerCase() !== lower && !target.some((t) => t.email.toLowerCase() === a.email.toLowerCase())) : []
  return {
    // A trailing separator commits each address as a chip in the recipient field.
    to: target.map((a) => `${a.email}, `).join(""), cc: others.map((a) => `${a.email}, `).join(""), subject: replySubject(e.subject),
    quote: replyQuote(displayName(e.from), new Date(e.receivedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }), htmlOf(e), textOf(e)), attachments: [],
  }
}

interface Props {
  /** Phone: the reply takes the whole screen. */
  phone?: boolean
  latest: Email
  mode: ReplyMode
  me: string
  /** Ignored: the editor inserts the identity's signature itself. */
  sig?: string
  contacts: Contact[]
  canSchedule: boolean
  maxDelay: number
  canArchive: boolean
  onMode: (m: ReplyMode) => void
  onSend: (o: Outgoing) => Promise<void>
  onUpload: (f: File) => Promise<Uploaded>
  onClose: () => void
  onPopOut: (o: Outgoing) => void
}

export function ReplyBox(p: Props) {
  const init = useMemo(() => prefill(p.latest, p.mode, p.me), [p.latest, p.mode, p.me])
  const [to, setTo] = useState(init.to)
  const [cc, setCc] = useState(init.cc)
  const [showCc, setShowCc] = useState(Boolean(init.cc))
  const [dirty, setDirty] = useState(false)
  const [imgUploading, setImgUploading] = useState(0)
  const sig = useSignature(p.me)
  const sigDone = useRef(false)
  const baseline = useRef<string | null>(null)
  const [files, setFiles] = useState<Uploaded[]>(init.attachments)
  const [uploading, setUploading] = useState(0)
  const [busy, setBusy] = useState(false)
  const [remind, setRemind] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editor = useRef<RichEditorHandle>(null)
  const toRef = useRef<HTMLInputElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setTo(init.to); setCc(init.cc); setShowCc(Boolean(init.cc)); setFiles(init.attachments); setError(null)
    if (p.mode === "forward") toRef.current?.focus(); else editor.current?.focus("start")
  }, [init]) // eslint-disable-line react-hooks/exhaustive-deps

  // The signature is added once, above the quote, after the identities load.
  useEffect(() => {
    if (!sig.ready || sigDone.current) return
    sigDone.current = true
    if (sig.html) editor.current?.appendHtml(`<p></p><p>-- </p>${sig.html}`)
    baseline.current = editor.current?.getHtml() ?? null
  }, [sig.ready, sig.html])
  /** An edit counts only when the body differs from what the composer started with (signature and quote alone are empty). */
  const hasEdits = () => dirty && (baseline.current === null || editor.current?.getHtml() !== baseline.current)

  const out = (o: SendOpts = {}): Outgoing => {
    const raw = editor.current?.getHtml() ?? ""
    const b = composeBody(raw, init.quote)
    return {
    to, cc, subject: init.subject, body: b.text, html: b.html, inline: b.inline, draft: { html: raw, quote: init.quote }, attachments: files,
    inReplyTo: p.mode === "forward" ? undefined : p.latest.messageId ?? undefined,
    references: p.mode === "forward" ? undefined : [...(p.latest.references ?? []), ...(p.latest.messageId ?? [])],
    at: o.at, remind: o.remind ?? remind, archive: o.archive,
    }
  }
  const send = async (o: SendOpts = {}) => {
    if (busy) return
    if (!to.trim()) { setError("Add at least one recipient."); toRef.current?.focus(); return }
    if (uploading || imgUploading) { setError("Wait for attachments to finish uploading."); return }
    setBusy(true); setError(null)
    try { await p.onSend(out(o)); p.onClose() } catch (e) { setError(e instanceof Error ? e.message : "Couldn’t send."); setBusy(false) }
  }
  const onKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (!e.currentTarget.contains(e.target as Node)) return // keys from dialogs and menus portaled out of the form
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void send() }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (!hasEdits() || window.confirm("Discard this reply?")) p.onClose() }
  }
  const mode = MODES.find((m) => m.id === p.mode)!

  return (
    <form className={cn("reply-box flex flex-col bg-card", p.phone ? "fixed inset-0 z-[55] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] [&_.ProseMirror]:text-base [&_input]:text-base" : "min-h-40 rounded-lg border border-line-strong")} aria-label={mode.label}
      onSubmit={(e) => { e.preventDefault(); void send() }} onKeyDown={onKey}>
      <div className={cn("flex min-h-10 items-center gap-2 border-b px-2 py-1", p.phone && "flex-wrap")}>
        {p.phone && <IconBtn size={32} label="Close" onClick={() => { if (!hasEdits() || window.confirm("Discard this reply?")) p.onClose() }}><X /></IconBtn>}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex h-7 pointer-coarse:h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] font-semibold text-foreground hover:bg-panel aria-expanded:bg-panel" aria-label={`Mode: ${mode.label}`}>
              <mode.icon className="size-4 stroke-[1.5]" aria-hidden="true" />{mode.label}<ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48 rounded-lg">
            {MODES.map((m) => <DropdownMenuItem key={m.id} className="h-8 gap-2.5 text-[13px]" onSelect={() => p.onMode(m.id)}><m.icon />{m.label}<Key className="ms-auto">{m.key}</Key></DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        {p.phone && <span className="flex-1" />}
        <span className={cn("flex min-w-0 items-center gap-2", p.phone ? "order-last basis-full pb-1" : "flex-1")}>
        <span className="text-xs text-muted-foreground">To</span>
        <div className="reply-to flex min-w-0 flex-1"><RecipientInput ref={toRef} value={to} onChange={setTo} contacts={p.contacts} ariaLabel="To" placeholder="name@company.com" /></div>
        </span>
        {!showCc && <button type="button" onClick={() => setShowCc(true)} className="h-6 pointer-coarse:h-11 pointer-coarse:min-w-11 shrink-0 rounded px-1.5 text-xs text-muted-foreground hover:bg-panel hover:text-foreground">Cc</button>}
        {!p.phone && <IconBtn label="Open in a window" keys="⇧ C" onClick={() => { const o = out(); p.onPopOut({ ...o, html: o.draft?.html, quote: o.draft?.quote, body: "" }); p.onClose() }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></svg></IconBtn>}
        {!p.phone && <IconBtn label="Close" keys="Esc" onClick={() => p.onClose()}><X /></IconBtn>}
      </div>
      {showCc && (
        <div className="flex min-h-9 items-center gap-2 border-b px-3 py-1">
          <span className="w-[66px] text-end text-xs text-muted-foreground">Cc</span>
          <RecipientInput value={cc} onChange={setCc} contacts={p.contacts} ariaLabel="Cc" />
        </div>
      )}
      <RichEditor ref={editor} initialHtml="" placeholder={p.mode === "forward" ? "Add a note…" : `Reply to ${displayName(p.latest.from)}…`} ariaLabel="Reply" contentClass="reply-body"
        className={p.phone ? "min-h-0 flex-1 overflow-y-auto" : "min-h-24"} quote={init.quote} autoFocus={p.mode !== "forward"} onChange={() => setDirty(true)} onUploading={setImgUploading} onError={setError}
        uploadImage={(f) => p.onUpload(f)}
        vars={() => { const first = to.split(/[,;]/)[0]?.trim() ?? ""; return templateVars(first, p.contacts.find((c) => c.email.toLowerCase() === first.toLowerCase())?.name, sig.identity?.name || p.me.split("@")[0]!) }} />
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 px-3 pb-2" aria-label="Attachments">
          {files.map((f) => (
            <li key={f.blobId} className="flex h-7 items-center gap-1.5 rounded-md border bg-background ps-2 pe-1 text-xs">
              <Paperclip className="size-3.5 text-muted-foreground" aria-hidden="true" /><span className="max-w-40 truncate">{f.name}</span>
              <span className="font-mono text-muted-foreground">{fileSize(f.size)}</span>
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.blobId !== f.blobId))} className="inline-flex size-5 items-center justify-center rounded hover:bg-panel"><X className="size-3" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="px-4 pb-2 text-xs text-destructive">{error}</p>}
      <div className="flex h-10 pointer-coarse:h-14 shrink-0 items-center gap-0.5 border-t ps-2 pe-1.5">
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => {
          for (const f of Array.from(e.target.files ?? [])) {
            setUploading((n) => n + 1)
            p.onUpload(f).then((u) => setFiles((x) => [...x, u])).catch((err) => setError(err instanceof Error ? err.message : "Upload failed")).finally(() => setUploading((n) => n - 1))
          }
          e.target.value = ""
        }} />
        <IconBtn label="Attach files" onClick={() => fileRef.current?.click()}><Paperclip /></IconBtn>
        <IconBtn label="Discard" onClick={() => p.onClose()}><Trash2 /></IconBtn>
        <MoreMenu email={p.me} onSignatureSaved={sig.reload} />
        {uploading > 0 && <span className="ms-1 text-xs text-muted-foreground">Uploading…</span>}
        <span className={cn("ms-auto")}>
          <SendButton busy={busy} disabled={uploading > 0} canSchedule={p.canSchedule} maxDelay={p.maxDelay} canArchive={p.canArchive} remind={remind} onRemind={setRemind} onSend={(o) => void send(o)} />
        </span>
      </div>
    </form>
  )
}
