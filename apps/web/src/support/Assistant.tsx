// "Need a hand?": the support assistant panel (ASSISTANT_STUDY.md › 5.2) and its provider.
//
// - Opens only when the person asks (launcher, Help, ⌘K, the setup flow, a stuck hint, or a link from a support
//   email); never on its own, never steals focus from what the person is doing.
// - A non-modal side panel on desktop and a full-height sheet on phones. Flat: hairlines, paper and ink; the
//   accent only on primary actions, links and focus.
// - Streams answers with cited help articles, proposes actions as cards that act only on a button press, keeps
//   "Talk to a person" in view, says when the team replies, and continues by email.
// - Screen readers hear finished answers and team replies through one polite live region (not every streamed word).
//
// Hook point for other screens: `window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: { surface, step, errorCode, question } }))`
// opens the panel with that context (a stuck detector can use it to offer "Ask Fllare").
import DOMPurify from "dompurify"
import { marked } from "marked"
import {
  AlertCircle, ArrowLeft, ArrowRight, BookOpen, Check, ChevronDown, History, Loader2, LockKeyhole, Mail, MoreHorizontal, Paperclip, Plus,
  Send, ThumbsDown, ThumbsUp, UserRound, X,
} from "lucide-react"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { signupToken } from "@/signup/api"
import {
  anonToken, supportApi, SupportError, type ActionCard, type Article, type Context, type Conversation, type NavLink, type Status, type SupportMessage, type Who,
} from "./api"
import { availability, liveText, maskEmail, sharedRows, stamp, suggestions } from "./model"

export const ASK_EVENT = "fllare:ask"
export const SHARE_EVENT = "fllare:share-with-support"
export const OPEN_SETTINGS_EVENT = "fllare:open-settings"

export interface AskDetail { surface?: string; step?: string; errorCode?: string; question?: string }

interface Ctx { open: (d?: AskDetail) => void; unread: number; who: Who }
const AssistantCtx = createContext<Ctx | null>(null)

/** Open the assistant from anywhere inside an AssistantRoot. */
export function useAssistant() {
  return useContext(AssistantCtx)
}

/** Ask from anywhere, even outside the provider (the event is picked up by the mounted root). */
export function askFllare(d: AskDetail = {}) {
  window.dispatchEvent(new CustomEvent<AskDetail>(ASK_EVENT, { detail: d }))
}

const msgOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")

interface Streaming { text: string; status: string | null; actions: ActionCard[]; handedOff: boolean }

type View = "home" | "conversation" | "history" | "article"

export function AssistantRoot({ who, surface, step, children }: { who: Who; surface: string; step?: string; children: ReactNode }) {
  const api = useMemo(() => supportApi(who), [who])
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const [unread, setUnread] = useState(0)
  const [ask, setAsk] = useState<AskDetail | null>(null)
  const [share, setShare] = useState<{ subject: string; snippet: string } | null>(null)
  const [deepLink, setDeepLink] = useState<string | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  // Members always; visitors with a signup draft; anonymous signup visitors once they started a conversation.
  const hasIdentity = who === "member" || Boolean(signupToken.get()) || Boolean(anonToken.get())

  const refreshStatus = useCallback(() => { api.status().then(setStatus).catch(() => undefined) }, [api])
  const refreshUnread = useCallback(() => { if (hasIdentity) api.unread().then((u) => setUnread(u.unread)).catch(() => undefined) }, [api, hasIdentity])

  const doOpen = useCallback((d?: AskDetail) => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setAsk(d ?? {})
    setOpen(true)
    refreshStatus()
  }, [refreshStatus])

  useEffect(() => { refreshStatus(); refreshUnread() }, [refreshStatus, refreshUnread])
  useEffect(() => {
    if (!hasIdentity) return
    const t = setInterval(refreshUnread, 60_000)
    return () => clearInterval(t)
  }, [hasIdentity, refreshUnread])
  useEffect(() => {
    const onAsk = (e: Event) => doOpen((e as CustomEvent<AskDetail>).detail ?? {})
    const onShare = (e: Event) => {
      const d = (e as CustomEvent<{ subject: string; snippet: string }>).detail
      if (!d) return
      setShare({ subject: d.subject ?? "", snippet: d.snippet ?? "" })
      doOpen({ surface: "mail" })
    }
    window.addEventListener(ASK_EVENT, onAsk)
    window.addEventListener(SHARE_EVENT, onShare)
    return () => { window.removeEventListener(ASK_EVENT, onAsk); window.removeEventListener(SHARE_EVENT, onShare) }
  }, [doOpen])
  // A link from a support email: /?support=<id> (or /signup?support=<id>).
  useEffect(() => {
    const url = new URL(window.location.href)
    const id = url.searchParams.get("support")
    if (!id) return
    url.searchParams.delete("support")
    history.replaceState(history.state, "", url.pathname + url.search + url.hash)
    setDeepLink(id)
    doOpen({})
  }, [doOpen])

  const close = useCallback(() => {
    setOpen(false)
    refreshUnread()
    const el = opener.current
    if (el && document.contains(el)) setTimeout(() => el.focus(), 0)
  }, [refreshUnread])

  const ctx = useMemo<Ctx>(() => ({ open: doOpen, unread, who }), [doOpen, unread, who])
  return (
    <AssistantCtx.Provider value={ctx}>
      {children}
      {open && (
        <Panel api={api} who={who} status={status} surface={ask?.surface || surface} step={ask?.step ?? step} errorCode={ask?.errorCode} question={ask?.question}
          share={share} onShareDone={() => setShare(null)} deepLink={deepLink} onDeepLinkUsed={() => setDeepLink(null)} hasIdentity={hasIdentity}
          onClose={close} onUnread={refreshUnread} />
      )}
    </AssistantCtx.Provider>
  )
}

/* ---------------- the panel ---------------- */

interface PanelProps {
  api: ReturnType<typeof supportApi>; who: Who; status: Status | null; surface: string; step?: string; errorCode?: string; question?: string
  share: { subject: string; snippet: string } | null; onShareDone: () => void; deepLink: string | null; onDeepLinkUsed: () => void
  hasIdentity: boolean; onClose: () => void; onUnread: () => void
}

/** The portal target: the innermost open dialog that hosts the assistant (the setup flow), else the body. */
function hostElement(): HTMLElement {
  const hosts = document.querySelectorAll<HTMLElement>("[data-assistant-host]")
  return hosts[hosts.length - 1] ?? document.body
}

function Panel(p: PanelProps) {
  const { api } = p
  const [view, setView] = useState<View>("home")
  const [conv, setConv] = useState<Conversation | null>(null)
  const [list, setList] = useState<Conversation[] | null>(null)
  const [draft, setDraft] = useState(p.question ?? "")
  const [streaming, setStreaming] = useState<Streaming | null>(null)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<{ text: string; offerHuman: boolean } | null>(null)
  const [article, setArticle] = useState<Article | null>(null)
  const [articles, setArticles] = useState<Article[]>([])
  const [announce, setAnnounce] = useState("")
  const [notice, setNotice] = useState<string | null>(null)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [rated, setRated] = useState<"up" | "down" | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const prevView = useRef<View>("home")
  const seenStaff = useRef<number>(0)

  const available = Boolean(p.status?.assistant.available)
  const ready = p.status !== null
  const avail = availability(p.status?.hours)
  const human = conv?.mode === "human"
  const anonymous = p.who === "visitor" && !signupToken.get()
  const ctx: Context = { surface: p.surface, step: p.step, errorCode: p.errorCode, route: window.location.hash.slice(0, 120) || undefined }

  // Focus the composer when the panel opens (the person asked for it); Escape closes and returns focus.
  useEffect(() => { setTimeout(() => (inputRef.current ?? panelRef.current)?.focus(), 30) }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return
      if (!panelRef.current?.contains(document.activeElement) && document.activeElement !== document.body) return
      if (document.querySelector("[data-radix-popper-content-wrapper]")) return
      e.preventDefault()
      p.onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [p])

  // Help articles: shown on the home view when the assistant is unavailable or there is no identity yet.
  useEffect(() => {
    if (ready && (!available || !p.hasIdentity)) api.searchHelp(p.surface === "signup" ? "signup code domain" : p.surface).then((r) => setArticles(r.articles.slice(0, 4))).catch(() => undefined)
  }, [ready, available, p.hasIdentity, p.surface, api])

  // Deep link from an email.
  useEffect(() => {
    if (!p.deepLink) return
    api.get(p.deepLink).then((c) => { setConv(c); setView("conversation") }).catch(() => setNotice("That conversation is not available here.")).finally(p.onDeepLinkUsed)
  }, [p.deepLink]) // eslint-disable-line react-hooks/exhaustive-deps

  // A share request: open (or start) a conversation and show the consent card.
  useEffect(() => { if (p.share) setView("conversation") }, [p.share])

  const loadList = useCallback(() => { api.list().then((r) => setList(r.conversations)).catch(() => setList([])) }, [api])
  useEffect(() => { if (p.hasIdentity) loadList() }, [loadList, p.hasIdentity])

  // Team replies: poll an open human conversation; announce new replies without moving focus.
  useEffect(() => {
    if (!conv || conv.mode !== "human") return
    const t = setInterval(() => {
      api.get(conv.id).then((c) => setConv(c)).catch(() => undefined)
    }, 10_000)
    return () => clearInterval(t)
  }, [conv?.id, conv?.mode, api]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!conv?.messages) return
    const staff = conv.messages.filter((m) => m.author === "staff")
    const last = staff[staff.length - 1]
    if (last && last.id > seenStaff.current) {
      if (seenStaff.current) setAnnounce(`Fllare support replied: ${last.body}`)
      seenStaff.current = last.id
    }
    if (conv.unread > 0) { api.read(conv.id).then(p.onUnread).catch(() => undefined) }
  }, [conv]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the newest message in view (instant scroll; motion is the browser's choice).
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [conv?.messages?.length, streaming?.text, streaming?.status, streaming?.actions.length, view])

  const ensureConversation = async (): Promise<Conversation> => {
    if (conv) return conv
    const c = await api.create(ctx)
    setConv(c)
    return c
  }

  const send = async (raw?: string) => {
    const text = (raw ?? draft).trim()
    if (!text || sending) return
    setError(null); setNotice(null)
    setSending(true)
    setView("conversation")
    let c: Conversation
    try { c = await ensureConversation() } catch (e) { setError({ text: msgOf(e), offerHuman: false }); setSending(false); return }
    setDraft("")
    const temp: SupportMessage = { id: -Date.now(), author: "customer", authorLabel: "You", kind: "text", body: text, createdAt: new Date().toISOString(), sources: [], links: [], actions: [], offerHandoff: false }
    setConv((cur) => cur ? { ...cur, messages: [...(cur.messages ?? []), temp] } : cur)
    const toTeam = c.mode === "human" || !available
    if (!toTeam) setStreaming({ text: "", status: null, actions: [], handedOff: false })
    try {
      const r = await api.send(c.id, text, (ev) => {
        const d = ev.data
        if (ev.event === "message") {
          const m = d.message as SupportMessage
          setConv((cur) => cur ? { ...cur, messages: (cur.messages ?? []).map((x) => (x.id === temp.id ? m : x)) } : cur)
        } else if (ev.event === "status") {
          setStreaming((s) => s && { ...s, status: String(d.label ?? "") })
        } else if (ev.event === "delta") {
          setStreaming((s) => s && { ...s, text: s.text + String(d.text ?? ""), status: null })
        } else if (ev.event === "retract") {
          setStreaming((s) => s && { ...s, text: "" })
        } else if (ev.event === "action") {
          setStreaming((s) => s && { ...s, actions: [...s.actions, d as unknown as ActionCard] })
        } else if (ev.event === "handoff") {
          setStreaming((s) => s && { ...s, handedOff: true })
        } else if (ev.event === "done") {
          const m = d.message as SupportMessage
          const meta = d.conversation as Conversation
          setConv((cur) => cur ? { ...cur, ...meta, messages: [...(cur.messages ?? []), m] } : cur)
          setStreaming(null)
          setAnnounce(`Fllare assistant: ${m.body}`)
        } else if (ev.event === "error") {
          setStreaming(null)
          setError({ text: String(d.message ?? "The assistant is unavailable right now."), offerHuman: Boolean(d.offerHuman) })
          setAnnounce(String(d.message ?? ""))
        }
      })
      if (r.conversation) {
        setConv(r.conversation)
        setAnnounce(avail.line ? `Sent to the Fllare team. ${avail.line}` : "Sent to the Fllare team.")
      } else {
        setConv(await api.get(c.id))
      }
    } catch (e) {
      setStreaming(null)
      const se = e instanceof SupportError ? e : null
      setConv((cur) => cur ? { ...cur, messages: (cur.messages ?? []).filter((x) => x.id !== temp.id) } : cur)
      setDraft(text)
      setError({ text: msgOf(e), offerHuman: se?.code === "conversation_budget" || se?.status === 429 })
    } finally {
      setSending(false)
      loadList()
      setTimeout(() => inputRef.current?.focus(), 0)
    }
  }

  const talkToPerson = async () => {
    setError(null)
    try {
      const c = await ensureConversation()
      const next = await api.handoff(c.id, "The customer asked for a person")
      setConv(next)
      setView("conversation")
      setAnnounce(`A person from Fllare will reply here and by email. ${avail.line}`)
      loadList()
      setTimeout(() => inputRef.current?.focus(), 0)
    } catch (e) { setError({ text: msgOf(e), offerHuman: false }) }
  }

  const decide = async (a: ActionCard, yes: boolean) => {
    setBusyAction(a.id)
    try {
      const c = yes ? await api.confirm(a) : await api.cancel(a)
      setConv(c)
      const last = c.messages?.[c.messages.length - 1]
      if (last) setAnnounce(last.body)
    } catch (e) { setNotice(msgOf(e)) } finally { setBusyAction(null) }
  }

  const doShare = async () => {
    if (!p.share) return
    try {
      const c = await ensureConversation()
      setConv(await api.share(c.id, p.share.subject, p.share.snippet))
      p.onShareDone()
      setAnnounce("Shared with support.")
      setTimeout(() => inputRef.current?.focus(), 0)
    } catch (e) { setNotice(msgOf(e)) }
  }

  const transcript = async () => {
    if (!conv) return
    try {
      const r = await api.transcript(conv.id)
      setNotice(r.delivery === "sent" ? `We emailed this conversation to ${maskEmail(r.sentTo)}.` : "The transcript could not be emailed right now.")
    } catch (e) { setNotice(msgOf(e)) }
  }

  const rate = async (r: "up" | "down") => {
    if (!conv) return
    try { setConv(await api.rate(conv.id, r)); setRated(r) } catch (e) { setNotice(msgOf(e)) }
  }

  const openArticle = async (id: string) => {
    prevView.current = view === "article" ? prevView.current : view
    try { setArticle(await api.article(id)); setView("article") } catch (e) { setNotice(msgOf(e)) }
  }

  const go = (l: NavLink) => {
    if (l.go === "app-passwords" || l.go === "security") window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: { section: l.go } }))
    else window.location.hash = `/admin/${l.go}`
    if (window.matchMedia("(max-width: 767px)").matches) p.onClose()
  }

  const newConversation = () => { setConv(null); setError(null); setNotice(null); setRated(null); setView("home"); setTimeout(() => inputRef.current?.focus(), 0) }

  const messages = conv?.messages ?? []
  const lastAssistant = [...messages].reverse().find((m) => m.author === "assistant")
  const showRating = Boolean(conv && !streaming && !sending && !conv.rating && !rated && ((conv.mode === "assistant" && lastAssistant) || (conv.mode === "human" && conv.status === "solved")))
  // Anonymous signup visitors can ask (help articles only) while the assistant is available.
  const canCompose = p.who === "member" || Boolean(signupToken.get()) || (anonymous && available)
  const title = view === "history" ? "Your conversations" : view === "article" ? "Help article" : "Need a hand?"

  const panel = (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby="assistant-title"
      tabIndex={-1}
      data-assistant
      data-assistant-view={view}
      className={cn(
        "fixed z-[80] flex flex-col bg-background text-foreground outline-none",
        "inset-0 pb-[env(safe-area-inset-bottom)] md:inset-y-0 md:start-auto md:end-0 md:w-[400px] md:border-s",
        "animate-in fade-in slide-in-from-right-2 duration-150",
      )}
    >
      <header className="flex h-[52px] shrink-0 items-center gap-1 border-b ps-2 pe-2">
        {view !== "home" ? (
          <Button variant="ghost" size="icon" aria-label="Back" onClick={() => setView(view === "article" ? prevView.current : conv && view === "history" ? "conversation" : "home")}><ArrowLeft /></Button>
        ) : <span className="w-2" />}
        <h2 id="assistant-title" className="min-w-0 flex-1 truncate text-[15px] font-medium tracking-[-0.01em]">{title}</h2>
        {p.hasIdentity && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label="More"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="z-[90] w-60 rounded-lg">
              <DropdownMenuItem className="h-8 gap-2.5 text-[13px] pointer-coarse:h-11" onSelect={newConversation}><Plus className="size-4" /> New conversation</DropdownMenuItem>
              <DropdownMenuItem className="h-8 gap-2.5 text-[13px] pointer-coarse:h-11" onSelect={() => { loadList(); setView("history") }}><History className="size-4" /> Your conversations</DropdownMenuItem>
              {conv && !anonymous && <DropdownMenuItem className="h-8 gap-2.5 text-[13px] pointer-coarse:h-11" onSelect={() => void transcript()} data-transcript><Mail className="size-4" /> Email me this conversation</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <Button variant="ghost" size="icon" aria-label="Close" onClick={p.onClose} data-assistant-close><X /></Button>
      </header>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
        {view === "home" && (
          <Home who={p.who} anonymous={anonymous} available={available} ready={ready} canCompose={canCompose} surface={p.surface} step={p.step} articles={articles} list={list}
            onAsk={(q) => void send(q)} onArticle={(id) => void openArticle(id)} onOpen={(c) => { setConv(c); setView("conversation"); api.get(c.id).then(setConv).catch(() => undefined) }}
            onHistory={() => setView("history")} reason={p.status?.assistant.reason ?? null} />
        )}
        {view === "history" && (
          <HistoryList list={list} onOpen={(c) => { setRated(null); setConv(c); setView("conversation"); api.get(c.id).then(setConv).catch(() => undefined) }} />
        )}
        {view === "article" && article && <ArticleView a={article} />}
        {view === "conversation" && (
          <div className="flex flex-col gap-4 px-4 py-4" data-conversation={conv?.id ?? ""}>
            {p.share && (
              <section className="flex flex-col gap-3 rounded-lg border p-3" aria-label="Share a message with support" data-share-consent>
                <p className="flex items-center gap-2 text-[13px] font-medium"><Paperclip className="size-4" aria-hidden="true" /> Share this message with support?</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
                  <dt className="text-muted-foreground">Subject</dt><dd className="break-words">{p.share.subject || "(no subject)"}</dd>
                  <dt className="text-muted-foreground">First line</dt><dd className="break-words">{p.share.snippet || "(empty)"}</dd>
                </dl>
                <p className="text-xs text-muted-foreground">Only this subject and first line are sent. The message itself, its attachments and the people on it are not. The assistant and the team see it in this conversation.</p>
                <div className="flex gap-2"><Button size="sm" onClick={() => void doShare()} data-share-confirm>Share</Button><Button size="sm" variant="ghost" onClick={p.onShareDone}>Cancel</Button></div>
              </section>
            )}
            {messages.length === 0 && !p.share && <p className="text-[13px] text-muted-foreground">Ask anything about Fllare.</p>}
            {messages.map((m) => (
              <MessageView key={m.id} m={m} busyAction={busyAction} onDecide={(a, y) => void decide(a, y)} onArticle={(id) => void openArticle(id)} onGo={go}
                onHandoff={() => void talkToPerson()} human={human || anonymous} />
            ))}
            {streaming && <StreamingView s={streaming} />}
            {human && conv && <HandoffBanner conv={conv} line={avail.line} away={avail.away} />}
            {error && (
              <div role="alert" className="flex flex-col gap-2 rounded-lg border px-3 py-2.5 text-[13px]" data-assistant-error>
                <p className="flex items-start gap-2"><AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />{error.text}</p>
                {error.offerHuman && !human && !anonymous && <Button size="sm" variant="outline" className="w-fit" onClick={() => void talkToPerson()}>Talk to a person</Button>}
              </div>
            )}
            {showRating && <Rating onRate={(r) => void rate(r)} human={human} />}
            {rated === "down" && !human && !anonymous && (
              <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground" data-rated="down">Sorry that did not help. <Button size="sm" variant="outline" onClick={() => void talkToPerson()}>Talk to a person</Button></p>
            )}
            {rated === "up" && <p className="text-[13px] text-muted-foreground" data-rated="up">Glad that helped.</p>}
          </div>
        )}
        {notice && <p role="status" className="mx-4 mb-3 rounded-md border bg-muted px-3 py-2 text-[13px]" data-assistant-notice>{notice}</p>}
      </div>

      {canCompose && view !== "article" && view !== "history" && (
        <footer className="shrink-0 border-t px-3 pt-3 pb-3">
          <form onSubmit={(e) => { e.preventDefault(); void send() }} className="flex items-end gap-2">
            <label htmlFor="assistant-input" className="sr-only">{human || !available ? "Message to the Fllare team" : "Message to the Fllare assistant"}</label>
            <textarea
              id="assistant-input"
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }}
              rows={1}
              maxLength={4000}
              placeholder={human || !available ? "Write to the Fllare team…" : "Ask a question…"}
              className="field-sizing-content max-h-36 min-h-9 flex-1 resize-none rounded-lg border border-input bg-transparent px-3 py-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            />
            <Button type="submit" size="icon" aria-label={human || !available ? "Send to the team" : "Send"} disabled={!draft.trim() || sending} data-assistant-send>
              {sending ? <Loader2 className="animate-spin" /> : <Send />}
            </Button>
          </form>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span data-availability>{human ? "A person from Fllare is on this." : avail.line}</span>
            {!human && !anonymous && (
              <Button variant="link" size="xs" className="h-auto px-0 text-xs" onClick={() => void talkToPerson()} data-talk-to-person><UserRound /> Talk to a person</Button>
            )}
            {anonymous && <span data-anon-note>To reach a person, add your name and email in the form first.</span>}
          </div>
          {!human && available && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <LockKeyhole className="size-3 shrink-0" aria-hidden="true" />
              AI assistant. It never reads your mail.
              <button type="button" className="text-brand underline-offset-2 hover:underline" onClick={() => void openArticle("assistant-privacy")}>What it can see</button>
            </p>
          )}
        </footer>
      )}
      <div aria-live="polite" aria-atomic="true" className="sr-only" data-assistant-live>{announce}</div>
    </div>
  )
  return createPortal(panel, hostElement())
}

/* ---------------- pieces ---------------- */

function Home(p: {
  who: Who; anonymous: boolean; available: boolean; ready: boolean; canCompose: boolean; surface: string; step?: string; articles: Article[]; list: Conversation[] | null
  reason: string | null; onAsk: (q: string) => void; onArticle: (id: string) => void; onOpen: (c: Conversation) => void; onHistory: () => void
}) {
  const recent = (p.list ?? []).slice(0, 3)
  return (
    <div className="flex flex-col gap-6 px-4 py-5" data-assistant-home>
      <div className="flex flex-col gap-1.5">
        <p className="text-xl font-medium tracking-[-0.02em]">How can we help?</p>
        {!p.canCompose ? (
          <p className="text-[13px] text-ink-2">Start with your name and email in the form. Then the team can reply to you. Meanwhile, these help articles may answer your question.</p>
        ) : p.anonymous ? (
          <p className="text-[13px] text-ink-2">Ask the Fllare assistant about signing up. It answers from our help articles. To reach a person, add your name and email in the form first.</p>
        ) : p.available ? (
          <p className="text-[13px] text-ink-2">Ask the Fllare assistant. It knows your setup and answers from our help articles. A person is one click away.</p>
        ) : p.ready ? (
          <p className="text-[13px] text-ink-2" data-assistant-unavailable>The assistant is not available right now. Write to the Fllare team below and a person will reply here and by email.</p>
        ) : null}
      </div>
      {p.canCompose && p.available && (
        <section aria-label="Suggested questions" className="flex flex-col">
          <ul className="overflow-hidden rounded-lg border">
            {suggestions(p.surface, p.step).map((s) => (
              <li key={s.label} className="border-b last:border-b-0">
                <button type="button" onClick={() => p.onAsk(s.question)} data-suggestion
                  className="flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-start text-[13px] outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                  <span className="flex-1">{s.label}</span><ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(!p.available || !p.canCompose) && p.articles.length > 0 && (
        <section aria-label="Help articles" className="flex flex-col gap-2">
          <h3 className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Help articles</h3>
          <ul className="overflow-hidden rounded-lg border">
            {p.articles.map((a) => (
              <li key={a.id} className="border-b last:border-b-0">
                <button type="button" onClick={() => p.onArticle(a.id)} className="flex min-h-11 w-full items-start gap-3 px-3 py-2.5 text-start outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                  <BookOpen className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="grid min-w-0"><span className="text-[13px] font-medium">{a.title}</span><span className="text-xs text-muted-foreground">{a.summary}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {recent.length > 0 && (
        <section aria-label="Recent conversations" className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Recent</h3>
            {(p.list?.length ?? 0) > 3 && <Button variant="link" size="xs" className="px-0" onClick={p.onHistory}>See all</Button>}
          </div>
          <ConvList list={recent} onOpen={p.onOpen} />
        </section>
      )}
    </div>
  )
}

function ConvList({ list, onOpen }: { list: Conversation[]; onOpen: (c: Conversation) => void }) {
  return (
    <ul className="overflow-hidden rounded-lg border" data-conversation-list>
      {list.map((c) => (
        <li key={c.id} className="border-b last:border-b-0">
          <button type="button" onClick={() => onOpen(c)} className="flex min-h-12 w-full items-center gap-3 px-3 py-2.5 text-start outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            <span className="grid min-w-0 flex-1">
              <span className={cn("truncate text-[13px]", c.unread ? "font-semibold" : "font-medium")}>{c.subject || "New conversation"}</span>
              <span className="truncate text-xs text-muted-foreground">{c.statusLabel} · {stamp(c.updatedAt)}</span>
            </span>
            {c.unread > 0 && <span className="size-2 shrink-0 rounded-full bg-brand" aria-label="New reply" />}
          </button>
        </li>
      ))}
    </ul>
  )
}

function HistoryList({ list, onOpen }: { list: Conversation[] | null; onOpen: (c: Conversation) => void }) {
  if (list === null) return <p className="px-4 py-5 text-[13px] text-muted-foreground">Loading…</p>
  if (!list.length) return <p className="px-4 py-5 text-[13px] text-muted-foreground">No conversations yet.</p>
  return <div className="px-4 py-4"><ConvList list={list} onOpen={onOpen} /></div>
}

function ArticleView({ a }: { a: Article }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(a.body ?? "", { async: false }) as string), [a.body])
  return (
    <article className="flex flex-col gap-3 px-4 py-5" data-article={a.id}>
      <h3 className="text-lg font-medium tracking-[-0.02em]">{a.title}</h3>
      <div className="text-[13px] leading-6 text-ink-2 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-xs [&_li]:ms-5 [&_ol]:list-decimal [&_p]:mb-3 [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:mb-3 [&_ul]:list-disc"
        dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  )
}

function Label({ m }: { m: SupportMessage }) {
  return (
    <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
      {m.authorLabel}
      {m.author === "assistant" && <span data-ai-label className="rounded-[4px] border px-1 font-mono text-[10px] leading-4 font-normal tracking-normal">AI</span>}
      <span className="font-normal tracking-normal normal-case">· {stamp(m.createdAt)}</span>
    </span>
  )
}

function MessageView({ m, busyAction, onDecide, onArticle, onGo, onHandoff, human }: {
  m: SupportMessage; busyAction: string | null; onDecide: (a: ActionCard, yes: boolean) => void; onArticle: (id: string) => void; onGo: (l: NavLink) => void
  onHandoff: () => void; human: boolean
}) {
  if (m.kind === "event") {
    return <p className="flex items-center gap-2 text-xs text-muted-foreground" data-event={m.event ?? ""}><span className="h-px flex-1 bg-border" />{m.body}<span className="h-px flex-1 bg-border" /></p>
  }
  if (m.kind === "share") {
    return (
      <div className="ms-auto flex max-w-[88%] flex-col gap-1 rounded-lg border px-3 py-2 text-[13px]" data-share>
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Paperclip className="size-3.5" aria-hidden="true" /> You shared a message</span>
        <span className="font-medium break-words">{m.share?.subject || "(no subject)"}</span>
        <span className="break-words text-muted-foreground">{m.share?.snippet}</span>
      </div>
    )
  }
  if (m.author === "customer") {
    return <div className="ms-auto max-w-[88%] rounded-lg bg-muted px-3 py-2 text-[13px] leading-5 whitespace-pre-wrap break-words" data-message="customer">{m.body}</div>
  }
  return (
    <div className="flex flex-col gap-2" data-message={m.author}>
      <Label m={m} />
      <div className="text-[13px] leading-5 whitespace-pre-wrap break-words">{m.body}</div>
      {m.actions.map((a) => <ActionView key={a.id} a={a} busy={busyAction === a.id} onDecide={onDecide} />)}
      {m.sources.length > 0 && (
        <div className="flex flex-col gap-1" data-sources>
          <span className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Sources</span>
          <ul className="flex flex-col gap-0.5">
            {m.sources.map((s) => (
              <li key={s.id}><button type="button" onClick={() => onArticle(s.id)} className="inline-flex min-h-6 items-center gap-1.5 text-start text-[13px] text-brand underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring rounded-sm pointer-coarse:min-h-11"><BookOpen className="size-3.5 shrink-0" aria-hidden="true" />{s.title}</button></li>
            ))}
          </ul>
        </div>
      )}
      {(m.links.length > 0 || (m.offerHandoff && !human)) && (
        <div className="flex flex-wrap gap-2">
          {m.links.map((l) => <Button key={l.go} size="sm" variant="outline" onClick={() => onGo(l)} data-go={l.go}>{l.label}</Button>)}
          {m.offerHandoff && !human && <Button size="sm" variant="outline" onClick={onHandoff} data-ask-team><UserRound /> Ask the team</Button>}
        </div>
      )}
    </div>
  )
}

function ActionView({ a, busy, onDecide }: { a: ActionCard; busy: boolean; onDecide: (a: ActionCard, yes: boolean) => void }) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border p-3" aria-label={a.title} data-action={a.kind} data-action-status={a.status}>
      <p className="text-[13px] font-medium">{a.title}</p>
      <p className="text-[13px] text-muted-foreground">{a.detail}</p>
      {a.status === "proposed" && (
        <div className="flex gap-2">
          <Button size="sm" onClick={() => onDecide(a, true)} disabled={busy} data-action-confirm>{busy ? <Loader2 className="animate-spin" /> : null}{a.confirmLabel}</Button>
          <Button size="sm" variant="ghost" onClick={() => onDecide(a, false)} disabled={busy}>Cancel</Button>
        </div>
      )}
      {a.status === "running" && <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Working…</p>}
      {a.status === "done" && <p className="flex items-start gap-2 text-[13px]"><Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{a.result ?? "Done."}</p>}
      {a.status === "failed" && <p className="flex items-start gap-2 text-[13px]"><AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />{a.result ?? "That did not work."}</p>}
      {a.status === "cancelled" && <p className="text-[13px] text-muted-foreground">Cancelled. Nothing was done.</p>}
      {a.status === "expired" && <p className="text-[13px] text-muted-foreground">This suggestion expired. Nothing was done.</p>}
    </section>
  )
}

function StreamingView({ s }: { s: Streaming }) {
  const text = liveText(s.text)
  return (
    <div className="flex flex-col gap-2" data-streaming aria-busy="true">
      <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
        Fllare assistant <span className="rounded-[4px] border px-1 font-mono text-[10px] leading-4 font-normal tracking-normal">AI</span>
      </span>
      {text && <div className="text-[13px] leading-5 whitespace-pre-wrap break-words">{text}</div>}
      {s.actions.map((a) => <ActionView key={a.id} a={{ ...a, status: "proposed" }} busy onDecide={() => undefined} />)}
      {(s.status || !text) && (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground" data-tool-status><Loader2 className="size-3.5 animate-spin" aria-hidden="true" />{s.status ?? "Thinking…"}</p>
      )}
    </div>
  )
}

function HandoffBanner({ conv, line, away }: { conv: Conversation; line: string; away: boolean }) {
  const [open, setOpen] = useState(false)
  const rows = sharedRows(conv.shared)
  return (
    <section className="flex flex-col gap-2 rounded-lg border bg-muted/50 p-3 text-[13px]" aria-label="Handed to the Fllare team" data-handoff>
      <p className="flex items-start gap-2"><UserRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>A person from Fllare will reply here and by email to <b className="font-medium">{maskEmail(conv.replyTo)}</b>.</span></p>
      {line && <p className={cn("text-muted-foreground", away && "text-foreground")}>{line}</p>}
      <p className="text-xs text-muted-foreground">Replies to that email don’t reach us yet: answer here.</p>
      {rows.length > 0 && (
        <div>
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex items-center gap-1 text-[13px] text-brand underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring rounded-sm outline-none" data-what-shared>
            What did we share? <ChevronDown className={cn("size-3.5", open && "rotate-180")} aria-hidden="true" />
          </button>
          {open && (
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              {rows.map((r) => <div key={r.label} className="contents"><dt className="text-muted-foreground">{r.label}</dt><dd className="break-words">{r.value}</dd></div>)}
              <dt className="text-muted-foreground">Your mail</dt><dd>Not shared. The assistant and the team cannot read it.</dd>
            </dl>
          )}
        </div>
      )}
    </section>
  )
}

function Rating({ onRate, human }: { onRate: (r: "up" | "down") => void; human: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]" data-rating>
      <span className="text-muted-foreground">{human ? "Was this solved?" : "Did this solve it?"}</span>
      <Button size="sm" variant="outline" onClick={() => onRate("up")} data-rate="up"><ThumbsUp /> Yes</Button>
      <Button size="sm" variant="outline" onClick={() => onRate("down")} data-rate="down"><ThumbsDown /> No</Button>
    </div>
  )
}
