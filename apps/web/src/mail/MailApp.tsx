// Mail: nav + list + reading pane + context panel, the data behind them, and the keyboard map.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import type { Attachment, Email, JmapClient, Json, Mailbox } from "@/jmap"
import { ContextPanel } from "@/mail/ContextPanel"
import { MailDisplay } from "@/mail/MailDisplay"
import { MailList, type BulkAction, type QuickFilter, type Scope } from "@/mail/MailList"
import { MailNav } from "@/mail/MailNav"
import type { RowAction } from "@/mail/MailRow"
import type { Outgoing, ReplyMode } from "@/mail/ReplyBox"
import type { FoundFile } from "@/frame/GlobalSearch"
import {
  activeSplits, activityStore, counterpart, NOTHING, OTHER_SPLIT, parseQuery, prefs, savedViews as savedStore, searchFilter,
  snoozeStore, splitFilters, splitPrefs, tokenText, viewFilter, VIEW_LABEL, type Loc, type SavedView, type SplitPrefs, type Token, type ViewId,
} from "@/mail/model"
import { SplitSettings } from "@/mail/SplitSettings"
import { folderLabel } from "@/util"

const PAGE = 50
const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)
const AND = (c: Json[]): Json => (c.length === 1 ? c[0]! : { operator: "AND", conditions: c })

export interface MailAppProps {
  client: JmapClient
  boxes: Mailbox[]
  tick: number
  me: string
  domain: string
  sig: string
  contacts: { name: string; email: string }[]
  vips: string[]
  isPhone: boolean
  blocked: boolean
  live: boolean
  searchReq: { q: string; n: number } | null
  openReq: { email: Email; n: number } | null
  locReq: { loc: Loc; n: number } | null
  navReq: number
  onVip: (email: string, on: boolean) => void
  onBoxes: () => Promise<void>
  onCompose: (init: { to?: string; cc?: string; subject?: string; body?: string; inReplyTo?: string[]; references?: string[]; attachments?: Outgoing["attachments"]; window?: boolean; schedule?: boolean }) => void
  onSend: (o: Outgoing) => Promise<void>
  onUpload: (f: File) => Promise<{ blobId: string; name: string; type: string; size: number }>
  notify: (text: string, undo?: () => void) => void
  onHelp: () => void
  onSearchUi: (q: string) => void
  onOpenFiles: () => void
}

function useWidth() {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => { const on = () => setW(window.innerWidth); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on) }, [])
  return w
}

export function MailApp(p: MailAppProps) {
  const { client, boxes } = p
  const width = useWidth()
  const wide = width >= 1600
  const narrow = width < 1280
  const inboxId = boxes.find((b) => b.role === "inbox")?.id ?? ""
  const roleOf = (r: string) => boxes.find((b) => b.role === r)?.id
  const labels = useMemo(() => boxes.filter((b) => !b.role).sort((a, b) => a.name.localeCompare(b.name)), [boxes])
  const folders = useMemo(() => boxes.filter((b) => b.role && b.role !== "drafts"), [boxes])

  const [loc, setLoc] = useState<Loc | null>(null)
  const [splitP, setSplitP] = useState<SplitPrefs>(() => splitPrefs.get())
  const [split, setSplit] = useState<string>(() => prefs.get("split", "important"))
  const [sort, setSort] = useState<"newest" | "oldest">("newest")
  const [filters, setFilters] = useState<Set<QuickFilter>>(new Set())
  const [mode, setMode] = useState<"split" | "full">(() => prefs.get("layout", "split"))
  const [emails, setEmails] = useState<Email[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [retryIn, setRetryIn] = useState<number | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const anchor = useRef<string | null>(null)
  const [cursorId, setCursorId] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [thread, setThread] = useState<Email[] | null>(null)
  const [readState, setReadState] = useState<"idle" | "loading" | "error">("idle")
  const [snoozes, setSnoozes] = useState<Record<string, string>>(() => snoozeStore.all())
  const [views, setViews] = useState<SavedView[]>(() => savedStore.get())
  const [scope, setScope] = useState<Scope>("mail")
  const [files, setFiles] = useState<FoundFile[] | null>(null)
  const [navOpen, setNavOpen] = useState(() => window.innerWidth >= 1280)
  const [ctxOpen, setCtxOpen] = useState(() => window.innerWidth >= 1600)
  const [listW, setListW] = useState<number>(() => prefs.get("listW", 380))
  const [reply, setReply] = useState<{ mode: ReplyMode; n: number } | null>(null)
  const [splitDialog, setSplitDialog] = useState(false)
  const [phoneNav, setPhoneNav] = useState(false)
  const [snoozeOpen, setSnoozeOpen] = useState(false)
  const [scheduledSubs, setScheduledSubs] = useState<{ id: string; emailId: string; sendAt: string }[]>([])
  const undoRef = useRef<{ label: string; run: () => Promise<void> } | null>(null)
  const reqId = useRef(0)
  const gPending = useRef(0)
  const canSchedule = client.maxDelayedSend > 0

  // Responsive defaults (spec §3): ≥1600 all five panes; <1280 nav collapses, context is an overlay.
  const prevBand = useRef(wide ? "wide" : narrow ? "narrow" : "mid")
  useEffect(() => {
    const band = wide ? "wide" : narrow ? "narrow" : "mid"
    if (band === prevBand.current) return
    prevBand.current = band
    if (band === "wide") { setNavOpen(true); setCtxOpen(true) }
    else if (band === "mid") { setNavOpen(true); setCtxOpen(false) }
    else { setNavOpen(false); setCtxOpen(false) }
  }, [wide, narrow])

  // Initial location: the Inbox.
  useEffect(() => { if (!loc && inboxId) setLoc({ kind: "box", id: inboxId }) }, [inboxId, loc])

  const ctxVips = p.vips
  const sFilters = useMemo(() => (inboxId ? splitFilters(activeSplits(splitP), { inboxId, domain: p.domain, vips: ctxVips }, labels) : {}), [inboxId, splitP, p.domain, ctxVips, labels])
  const splitsOn = Boolean(loc && loc.kind === "box" && loc.id === inboxId && splitP.enabled && inboxId)
  const activeSplit = splitsOn ? (sFilters[split] ? split : activeSplits(splitP)[0]?.id ?? "other") : null
  const search = loc?.kind === "search" ? parseQuery(loc.q) : null

  /** The JMAP filter behind the current list. */
  const baseFilter = useCallback((): Json | "scheduled" => {
    if (!loc) return NOTHING
    const vctx = { inboxId, sentId: roleOf("sent"), trashId: roleOf("trash"), junkId: roleOf("junk"), vips: ctxVips, me: p.me }
    if (loc.kind === "box") return activeSplit ? sFilters[activeSplit] ?? { inMailbox: loc.id } : { inMailbox: loc.id }
    if (loc.kind === "view") return loc.id === "scheduled" ? "scheduled" : viewFilter(loc.id, vctx) ?? NOTHING
    const q = parseQuery(loc.q)
    return searchFilter(q.text, q.tokens, boxes)
  }, [loc, activeSplit, sFilters, boxes, inboxId, ctxVips, p.me]) // eslint-disable-line react-hooks/exhaustive-deps

  const listFilter = useCallback((): Json | "scheduled" => {
    const b = baseFilter()
    if (b === "scheduled") return b
    const extra: Json[] = []
    if (filters.has("unread")) extra.push({ notKeyword: "$seen" })
    if (filters.has("attachment")) extra.push({ hasAttachment: true })
    if (filters.has("vip")) extra.push(ctxVips.length ? { operator: "OR", conditions: ctxVips.map((v) => ({ from: v })) } : NOTHING)
    if (filters.has("needs-reply")) extra.push({ notKeyword: "$answered" })
    if (!extra.length) return b
    return AND([...(b ? [b] : []), ...extra])
  }, [baseFilter, filters, ctxVips])

  const load = useCallback(async (keep = PAGE) => {
    const f = listFilter()
    const id = ++reqId.current
    try {
      let res: { emails: Email[]; total: number }
      if (f === "scheduled") {
        const subs = await client.scheduled()
        setScheduledSubs(subs)
        const list = await client.getEmails(subs.map((s) => s.emailId))
        res = { emails: list.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)), total: list.length }
      } else res = await client.query(f, { limit: Math.max(PAGE, keep), ascending: sort === "oldest" })
      if (id !== reqId.current) return
      setEmails(res.emails); setTotal(res.total); setError(null); setRetryIn(null)
    } catch (e) {
      if (id !== reqId.current) return
      setError(msg(e))
      if (!navigator.onLine || /fetch|network|server returned 5/i.test(msg(e))) setRetryIn(8)
    }
  }, [client, listFilter, sort])

  // Counts for splits, views and saved views, in one or two batched requests.
  const loadCounts = useCallback(async () => {
    if (!inboxId) return
    const vctx = { inboxId, sentId: roleOf("sent"), trashId: roleOf("trash"), junkId: roleOf("junk"), vips: ctxVips, me: p.me }
    const f: Record<string, Json> = {}
    if (splitP.enabled) for (const [k, v] of Object.entries(sFilters)) f[k] = v
    for (const v of ["snoozed", "reminders", "needs-reply", "vip", "attach-week"] as ViewId[]) f[v] = viewFilter(v, vctx) ?? NOTHING
    for (const sv of views) { const q = parseQuery(sv.q); f[`saved:${sv.id}`] = searchFilter(q.text, q.tokens, boxes) }
    try {
      // "Remind me if no reply": once someone else writes back, the reminder is done.
      const rem = await client.query({ hasKeyword: "$remind" }, { limit: 50, collapse: false, props: ["threadId", "receivedAt", "keywords"] }).catch(() => null)
      if (rem?.emails.length) {
        const all = await client.threadEmails([...new Set(rem.emails.map((e) => e.threadId!).filter(Boolean))])
        const full = await client.getEmails(all.map((e) => e.id), ["from", "receivedAt", "threadId"])
        const done = rem.emails.filter((r) => full.some((e) => e.threadId === r.threadId && e.receivedAt > r.receivedAt && e.from?.[0]?.email?.toLowerCase() !== p.me.toLowerCase()))
        if (done.length) await client.patchMany(Object.fromEntries(done.map((d) => [d.id, { "keywords/$remind": null }]))).catch(() => undefined)
      }
      const c = await client.counts(f)
      if (canSchedule) c.scheduled = (await client.scheduled().catch(() => [])).length
      setCounts(c)
    } catch { /* counts are decoration; the list shows real errors */ }
  }, [client, inboxId, splitP.enabled, sFilters, views, boxes, ctxVips, p.me, canSchedule]) // eslint-disable-line react-hooks/exhaustive-deps

  // Reload when the location, split, filters or sort change.
  useEffect(() => {
    if (!loc) return
    setEmails(null); setSelected(new Set()); setCursorId(null)
    void load()
  }, [loc, activeSplit, filters, sort]) // eslint-disable-line react-hooks/exhaustive-deps

  // Live updates: push ticks refresh the list (keeping what's loaded) and the counts.
  useEffect(() => {
    if (!loc || p.tick === 0) return
    void load(emailsRef.current?.length ?? PAGE)
    void loadCounts()
  }, [p.tick]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void loadCounts() }, [loadCounts])

  // Offline strip countdown.
  useEffect(() => {
    if (retryIn === null) return
    if (retryIn <= 0) { void load(); setRetryIn(8); return }
    const t = setTimeout(() => setRetryIn((n) => (n === null ? null : n - 1)), 1000)
    return () => clearTimeout(t)
  }, [retryIn]) // eslint-disable-line react-hooks/exhaustive-deps

  const emailsRef = useRef<Email[] | null>(null)
  emailsRef.current = emails

  const loadMore = useCallback(async () => {
    const f = listFilter()
    const have = emailsRef.current?.length ?? 0
    if (f === "scheduled" || loadingMore || have >= total) return
    setLoadingMore(true)
    const id = reqId.current
    try {
      const r = await client.query(f, { limit: PAGE, position: have, ascending: sort === "oldest" })
      if (id !== reqId.current) return
      setEmails((cur) => { const seen = new Set((cur ?? []).map((m) => m.id)); return [...(cur ?? []), ...r.emails.filter((m) => !seen.has(m.id))] })
      setTotal(r.total)
    } catch (e) { p.notify(msg(e)) } finally { setLoadingMore(false) }
  }, [client, listFilter, loadingMore, total, sort, p])

  // Snoozed conversations come back when their time is due (checked while Fllare is open).
  const unsnooze = useCallback(async (ids: string[], quiet = false) => {
    const archiveId = roleOf("archive")
    const base = await client.getEmails(ids, ["threadId"])
    const all = await client.threadEmails([...new Set(base.map((e) => e.threadId!).filter(Boolean))])
    const patches: Record<string, Record<string, Json>> = {}
    const latest = [...all].sort((a, b) => (a.id < b.id ? 1 : -1))
    for (const e of all) {
      if (!e.keywords?.$snoozed) continue
      patches[e.id] = { "keywords/$snoozed": null, [`mailboxIds/${inboxId}`]: true, ...(archiveId && e.mailboxIds?.[archiveId] ? { [`mailboxIds/${archiveId}`]: null } : {}) }
    }
    if (latest[0] && patches[latest[0].id]) patches[latest[0].id]!["keywords/$seen"] = null
    await client.patchMany(patches)
    snoozeStore.clear([...ids, ...all.map((e) => e.id)])
    setSnoozes(snoozeStore.all())
    if (!quiet) p.notify(ids.length > 1 ? `${ids.length} conversations are back from snooze` : "A conversation is back from snooze")
  }, [client, inboxId, boxes]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!inboxId) return
    const check = () => {
      const now = Date.now()
      const due = Object.entries(snoozeStore.all()).filter(([, at]) => new Date(at).getTime() <= now).map(([id]) => id)
      if (due.length) void unsnooze(due).then(() => { void p.onBoxes(); void load(emailsRef.current?.length); void loadCounts() }).catch(() => undefined)
    }
    check()
    const t = setInterval(check, 30000)
    return () => clearInterval(t)
  }, [inboxId, unsnooze]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- opening ---------------- */

  const closeReader = useCallback(() => { setOpenId(null); setThread(null); setReadState("idle") }, [])

  const openEmail = useCallback(async (e: Email | string) => {
    const id = typeof e === "string" ? e : e.id
    setOpenId(id); setCursorId(id); setReadState("loading")
    try {
      const row = typeof e === "string" ? emailsRef.current?.find((m) => m.id === id) : e
      const threadId = row?.threadId ?? (await client.read(id)).threadId
      const msgs = threadId ? await client.thread(threadId) : [await client.read(id)]
      setOpenId((cur) => { if (cur === id) { setThread(msgs); setReadState("idle") } return cur })
      const unseen = msgs.filter((m) => !m.keywords?.$seen).map((m) => m.id)
      if (unseen.length) {
        await client.markSeenMany(unseen)
        setEmails((l) => l?.map((m) => (m.threadId === threadId ? { ...m, keywords: { ...m.keywords, $seen: true } } : m)) ?? l)
        void p.onBoxes()
      }
    } catch {
      setOpenId((cur) => { if (cur === id) setReadState("error"); return cur })
    }
  }, [client, p])

  useEffect(() => { if (p.openReq) void openEmail(p.openReq.email) }, [p.openReq?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p.locReq) pick(p.locReq.loc) }, [p.locReq?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p.searchReq) { setScope("mail"); pick({ kind: "search", q: p.searchReq.q }) } }, [p.searchReq?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p.navReq) setNavOpen(true) }, [p.navReq]) // eslint-disable-line react-hooks/exhaustive-deps

  // Files scope of the results page.
  useEffect(() => {
    if (!search || scope !== "files") return
    setFiles(null)
    const f = searchFilter(search.text, search.tokens, boxes)
    client.query(AND([...(f ? [f] : []), { hasAttachment: true }]), { limit: 40, collapse: false, props: ["from", "receivedAt", "attachments", "threadId"] })
      .then((r) => setFiles(r.emails.flatMap((e) => (e.attachments ?? []).filter((a) => a.disposition !== "inline" || !a.cid)
        .map((a) => ({ key: `${e.id}-${a.blobId}`, name: a.name || "Attachment", type: a.type || "", size: a.size, when: e.receivedAt, from: e.from?.[0]?.name || e.from?.[0]?.email, emailId: e.id })))))
      .catch(() => setFiles([]))
  }, [loc, scope]) // eslint-disable-line react-hooks/exhaustive-deps

  function pick(l: Loc) {
    setLoc(l); closeReader(); setPhoneNav(false); setFilters(new Set())
    if (l.kind !== "search") setScope("mail")
  }

  /* ---------------- actions ---------------- */

  const ensureArchive = async () => roleOf("archive") ?? (await client.ensureMailbox("archive", "Archive").then(async (id) => { await p.onBoxes(); return id }))

  /** Every email in the conversations behind these row ids. */
  const expand = async (rowIds: string[]) => {
    const rows = (emailsRef.current ?? []).filter((e) => rowIds.includes(e.id))
    const tids = [...new Set(rows.map((r) => r.threadId).filter(Boolean) as string[])]
    const extra = rowIds.filter((id) => !rows.some((r) => r.id === id))
    if (extra.length) { const got = await client.getEmails(extra, ["threadId"]); tids.push(...got.map((g) => g.threadId!).filter(Boolean)) }
    return { tids, all: await client.threadEmails([...new Set(tids)]) }
  }

  const drop = (rowIds: string[]) => {
    setEmails((l) => l?.filter((e) => !rowIds.includes(e.id)) ?? l)
    setTotal((t) => Math.max(0, t - rowIds.length))
    setSelected(new Set())
    if (openId && rowIds.includes(openId)) {
      // Move on to the next conversation, like Gmail's "auto-advance".
      const list = emailsRef.current ?? []
      const i = list.findIndex((e) => e.id === openId)
      const next = list.slice(i + 1).find((e) => !rowIds.includes(e.id)) ?? list.slice(0, i).reverse().find((e) => !rowIds.includes(e.id))
      if (next && mode === "split" && !p.isPhone) void openEmail(next); else closeReader()
    }
  }

  const finish = (label: string, tids: string[], undo: (() => Promise<void>) | null) => {
    activityStore.add(tids, label)
    if (undo) undoRef.current = { label, run: undo }
    p.notify(label, undo ? () => { undoRef.current = null; void undo().then(() => { p.notify("Undone"); void refreshAll() }) } : undefined)
    void refreshAll()
  }
  const refreshAll = async () => { await Promise.all([p.onBoxes(), load(emailsRef.current?.length ?? PAGE), loadCounts()]).catch(() => undefined) }

  /** Patch every email of the given conversations; returns an undo that restores mailboxes and keywords. */
  const apply = async (rowIds: string[], patchFor: (e: Email) => Record<string, Json> | null) => {
    const { tids, all } = await expand(rowIds)
    const patches: Record<string, Record<string, Json>> = {}
    const before: Record<string, Record<string, Json>> = {}
    for (const e of all) {
      const pt = patchFor(e)
      if (!pt || !Object.keys(pt).length) continue
      patches[e.id] = pt
      const inv: Record<string, Json> = {}
      for (const k of Object.keys(pt)) {
        if (k === "mailboxIds") inv.mailboxIds = (e.mailboxIds ?? {}) as Json
        else if (k.startsWith("mailboxIds/")) inv[k] = e.mailboxIds?.[k.slice(11)] ? true : null
        else if (k.startsWith("keywords/")) inv[k] = e.keywords?.[k.slice(9)] ? true : null
      }
      before[e.id] = inv
    }
    await client.patchMany(patches)
    return { tids, undo: () => client.patchMany(before) }
  }

  const leavesView = (kind: "archive" | "trash" | "spam" | "move" | "snooze") => {
    if (!loc) return true
    if (loc.kind === "search") return kind === "trash" || kind === "spam"
    if (loc.kind === "view") return loc.id === "snoozed" ? kind !== "archive" : loc.id !== "starred" || kind === "trash" || kind === "spam"
    return true
  }

  const act = async (a: BulkAction | "snooze" | "move" | "label" | "unlabel", rowIds: string[], arg?: string | Date) => {
    if (!rowIds.length) return
    const n = rowIds.length
    const what = n > 1 ? `${n} conversations` : "conversation"
    const curBox = loc?.kind === "box" ? loc.id : null
    try {
      if (loc?.kind === "view" && loc.id === "scheduled" && a === "trash") {
        for (const id of rowIds) { const s = scheduledSubs.find((x) => x.emailId === id); if (s) await client.cancelScheduled(s.id) }
        await client.patchMany(Object.fromEntries(rowIds.map((id) => [id, { "keywords/$scheduled": null, "keywords/$draft": true, mailboxIds: { [roleOf("drafts")!]: true } }])))
        drop(rowIds); finish(n > 1 ? `${n} scheduled messages cancelled and moved to Drafts` : "Scheduled send cancelled. The message is in Drafts", [], null)
        return
      }
      if (a === "archive") {
        const arch = await ensureArchive()
        const from = curBox && curBox !== arch && boxes.find((b) => b.id === curBox)?.role ? curBox : inboxId
        const r = await apply(rowIds, (e) => (e.mailboxIds?.[from] ? { [`mailboxIds/${from}`]: null, [`mailboxIds/${arch}`]: true } : null))
        if (leavesView("archive")) drop(rowIds)
        finish(`Archived ${what}`, r.tids, r.undo)
      } else if (a === "trash" || a === "spam") {
        const to = roleOf(a === "trash" ? "trash" : "junk")
        if (!to) { p.notify(`No ${a === "trash" ? "Trash" : "Spam"} folder on this account`); return }
        const r = await apply(rowIds, () => ({ mailboxIds: { [to]: true } }))
        drop(rowIds)
        finish(a === "trash" ? `Deleted ${what}` : `Reported ${what} as spam`, r.tids, r.undo)
      } else if (a === "read" || a === "unread") {
        const on = a === "read"
        setEmails((l) => l?.map((e) => (rowIds.includes(e.id) ? { ...e, keywords: { ...e.keywords, $seen: on } } : e)) ?? l)
        const r = await apply(rowIds, (e) => (Boolean(e.keywords?.$seen) === on ? null : { "keywords/$seen": on ? true : null }))
        setSelected(new Set())
        finish(on ? `Marked ${what} as read` : `Marked ${what} as unread`, r.tids, r.undo)
      } else if (a === "star") {
        const rows = (emailsRef.current ?? []).filter((e) => rowIds.includes(e.id))
        const on = !rows.every((e) => e.keywords?.$flagged)
        setEmails((l) => l?.map((e) => (rowIds.includes(e.id) ? { ...e, keywords: { ...e.keywords, $flagged: on } } : e)) ?? l)
        setThread((t) => t?.map((e) => (rowIds.includes(e.id) ? { ...e, keywords: { ...e.keywords, $flagged: on } } : e)) ?? t)
        await client.patchMany(Object.fromEntries(rowIds.map((id) => [id, { "keywords/$flagged": on ? true : null }])))
        if (n > 1) finish(on ? `Starred ${what}` : `Unstarred ${what}`, [], () => client.patchMany(Object.fromEntries(rowIds.map((id) => [id, { "keywords/$flagged": on ? null : true }]))))
        else void loadCounts()
      } else if (a === "move" && typeof arg === "string") {
        const from = curBox ?? inboxId
        const r = await apply(rowIds, (e) => (e.mailboxIds?.[from] ? { [`mailboxIds/${from}`]: null, [`mailboxIds/${arg}`]: true } : { [`mailboxIds/${arg}`]: true }))
        if (leavesView("move")) drop(rowIds)
        finish(`Moved ${what} to ${folderLabel(boxes.find((b) => b.id === arg) ?? { role: null, name: "folder" })}`, r.tids, r.undo)
      } else if ((a === "label" || a === "unlabel") && typeof arg === "string") {
        const on = a === "label"
        const r = await apply(rowIds, (e) => (Boolean(e.mailboxIds?.[arg]) === on ? null : { [`mailboxIds/${arg}`]: on ? true : null }))
        const name = boxes.find((b) => b.id === arg)?.name ?? "label"
        setEmails((l) => l?.map((e) => (rowIds.includes(e.id) ? { ...e, mailboxIds: { ...e.mailboxIds, [arg]: on } } : e)) ?? l)
        setThread((t) => t?.map((e) => ({ ...e, mailboxIds: { ...e.mailboxIds, [arg]: on } })) ?? t)
        setSelected(new Set())
        finish(on ? `Labelled ${what} “${name}”` : `Removed “${name}”`, r.tids, r.undo)
      } else if (a === "snooze" && arg instanceof Date) {
        const arch = await ensureArchive()
        const r = await apply(rowIds, (e) => ({ "keywords/$snoozed": true, ...(e.mailboxIds?.[inboxId] ? { [`mailboxIds/${inboxId}`]: null, [`mailboxIds/${arch}`]: true } : {}) }))
        const { all } = await expand(rowIds).catch(() => ({ all: [] as Email[] }))
        snoozeStore.set([...rowIds, ...all.map((e) => e.id)], arg)
        setSnoozes(snoozeStore.all())
        if (leavesView("snooze")) drop(rowIds)
        const when = arg.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })
        finish(`Snoozed ${what} until ${when}`, r.tids, async () => { await r.undo(); snoozeStore.clear([...rowIds, ...all.map((e) => e.id)]); setSnoozes(snoozeStore.all()) })
      }
    } catch (e) { p.notify(msg(e)); void refreshAll() }
  }

  const targetIds = (): string[] => (selected.size ? [...selected] : openId ? [openId] : cursorId ? [cursorId] : [])

  const rowAction = (a: RowAction, e: Email) => {
    if (a === "toggle-read") void act(e.keywords?.$seen ? "unread" : "read", [e.id])
    else if (a === "star") void act("star", [e.id])
    else void act(a, [e.id])
  }

  const onCheck = (e: Email, ev: { shift: boolean }) => {
    setSelected((s) => {
      const n = new Set(s)
      const list = emailsRef.current ?? []
      if (ev.shift && anchor.current) {
        const a = list.findIndex((x) => x.id === anchor.current), b = list.findIndex((x) => x.id === e.id)
        if (a >= 0 && b >= 0) { for (const x of list.slice(Math.min(a, b), Math.max(a, b) + 1)) n.add(x.id); return n }
      }
      if (n.has(e.id)) n.delete(e.id); else n.add(e.id)
      anchor.current = e.id
      return n
    })
    setCursorId(e.id)
  }

  const selectEverything = async () => {
    const f = listFilter()
    if (f === "scheduled") return
    try { setSelected(new Set(await client.queryIds(f))) } catch (e) { p.notify(msg(e)) }
  }

  /* ---------------- keyboard (spec §12.4) ---------------- */

  const list = emails ?? []
  const openIdx = list.findIndex((e) => e.id === openId)
  const step = (d: 1 | -1) => {
    const ref = mode === "full" && !openId ? cursorId : openId ?? cursorId
    const i = list.findIndex((e) => e.id === ref)
    const n = list[i < 0 ? (d === 1 ? 0 : list.length - 1) : Math.max(0, Math.min(list.length - 1, i + d))]
    if (!n) return
    if (mode === "full" && !openId) setCursorId(n.id); else void openEmail(n)
  }
  const openMenu = (label: string) => {
    const b = document.querySelector<HTMLButtonElement>(`[data-reading] button[aria-label="${label}"]`)
    if (!b) return
    b.focus()
    b.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
  }

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (p.blocked || ev.metaKey || ev.ctrlKey || ev.altKey || isTyping(ev.target)) return
      if (document.querySelector("[role=menu],[data-slot=popover-content],[role=dialog]")) return
      const k = ev.key
      if (gPending.current && Date.now() - gPending.current < 1200) {
        gPending.current = 0
        const r = k === "i" ? "inbox" : k === "s" ? "sent" : k === "d" ? "drafts" : k === "a" ? "archive" : null
        const id = r && roleOf(r)
        if (id) { ev.preventDefault(); pick({ kind: "box", id }) }
        return
      }
      const ids = targetIds()
      switch (k) {
        case "g": gPending.current = Date.now(); return
        case "j": step(1); break
        case "k": step(-1); break
        case "Enter": if (mode === "full" && cursorId && !openId) void openEmail(cursorId); else return; break
        case "Escape":
          if (selected.size) setSelected(new Set())
          else if (ctxOpen && narrow) setCtxOpen(false)
          else if (openId) { setCursorId(openId); closeReader() }
          else return
          break
        case "c": p.onCompose({ body: p.sig }); break
        case "C": p.onCompose({ body: p.sig, window: true }); break
        case "e": if (canArchive) void act("archive", ids); break
        case "#": void act("trash", ids); break
        case "u": if (openId && !selected.size) { void act("unread", [openId]); closeReader() } else void act("unread", ids); break
        case "U": void act("unread", ids); break
        case "I": void act("read", ids); break
        case "s": void act("star", ids.slice(0, selected.size ? undefined : 1)); break
        case "x": { const id = cursorId ?? openId; const e = list.find((m) => m.id === id); if (e) onCheck(e, { shift: false }); break }
        case "h": if (openId) setSnoozeOpen(true); else return; break
        case "l": if (openId) openMenu("Label"); else return; break
        case "v": if (openId) openMenu("Move to"); else return; break
        case "r": if (thread) setReply({ mode: "reply", n: Date.now() }); else return; break
        case "a": if (thread) setReply({ mode: "all", n: Date.now() }); else return; break
        case "f": if (thread) setReply({ mode: "forward", n: Date.now() }); else return; break
        case "z": { const u = undoRef.current; if (u) { undoRef.current = null; void u.run().then(() => { p.notify(`Undone: ${u.label}`); void refreshAll() }) } else return; break }
        case "[": setNavOpen((o) => !o); break
        case "i": toggleCtx(); break
        default: return
      }
      ev.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  function toggleCtx() {
    setCtxOpen((o) => {
      const next = !o
      // At 1440 opening the context panel makes room by collapsing the nav (spec §3.1).
      if (next && !wide && !narrow) setNavOpen(false)
      return next
    })
  }

  /* ---------------- derived view ---------------- */

  const curBox = loc?.kind === "box" ? boxes.find((b) => b.id === loc.id) : undefined
  const title = !loc ? "Mail" : loc.kind === "box" ? (curBox ? folderLabel(curBox) : "Mail") : loc.kind === "view" ? VIEW_LABEL[loc.id] : loc.kind === "saved" ? loc.name : "Search"
  const boxT = curBox as (Mailbox & { totalThreads?: number; unreadThreads?: number }) | undefined
  // The header shows what needs attention ("27 unread"); the total is in the tooltip, so nothing truncates.
  const unreadN = boxT ? boxT.unreadThreads ?? boxT.unreadEmails : 0
  const totalN = boxT ? boxT.totalThreads ?? boxT.totalEmails : total
  const meta = boxT && unreadN ? `${unreadN.toLocaleString()} unread` : `${totalN.toLocaleString()}`
  const metaHint = `${totalN.toLocaleString()} conversation${totalN === 1 ? "" : "s"}${boxT ? ` · ${unreadN.toLocaleString()} unread` : ""}`
  const sentLike = curBox?.role === "sent" || curBox?.role === "drafts" || (loc?.kind === "view" && loc.id === "scheduled")
  const canArchive = !(curBox?.role === "archive")
  const splitTabs = splitsOn ? [...activeSplits(splitP), OTHER_SPLIT].map((s) => ({ id: s.id, name: s.name, count: counts[s.id] ?? 0 })).filter((s) => s.count > 0 || s.id === activeSplit || s.id === "other") : null
  const splitName = splitTabs?.find((s) => s.id === activeSplit)?.name
  const snoozedToday = Object.values(snoozes).filter((at) => new Date(at).toDateString() === new Date().toDateString())
  const emptyState = (() => {
    if (splitsOn && activeSplit && activeSplit !== activeSplits(splitP)[0]?.id) return { title: `Nothing in ${splitName}`, link: { label: "Edit split", run: () => setSplitDialog(true) } }
    if (curBox?.role === "inbox" || splitsOn) {
      const next = snoozedToday.sort()[0]
      return {
        zero: true, title: "You’re all caught up",
        body: next ? `${snoozedToday.length} snoozed conversation${snoozedToday.length > 1 ? "s" : ""} return${snoozedToday.length > 1 ? "" : "s"} today at ${new Date(next).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}` : (counts.snoozed ? `${counts.snoozed} snoozed conversation${counts.snoozed > 1 ? "s" : ""} will come back later` : "New mail will appear here."),
        action: counts.snoozed ? { label: "View snoozed", run: () => pick({ kind: "view", id: "snoozed" }) } : undefined,
      }
    }
    if (loc?.kind === "view" && loc.id === "vip" && !ctxVips.length) return { title: "No VIPs yet", body: "Mark people as VIP from the details panel (I) to see their mail here." }
    if (loc?.kind === "view" && loc.id === "snoozed") return { title: "Nothing snoozed", body: "Press H on a conversation to bring it back later." }
    if (loc?.kind === "view" && loc.id === "reminders") return { title: "No reminders", body: "Choose “Remind me if no reply” in the Send menu." }
    if (loc?.kind === "view" && loc.id === "scheduled") return { title: "Nothing scheduled", body: "Use Send later in the Send menu." }
    return { title: `Nothing in ${title}` }
  })()

  const showing = readState === "idle" && thread && openId ? thread : null
  const person = thread ? counterpart(thread, p.me) : null
  const latest = thread?.[thread.length - 1]
  const peopleHits = search ? p.contacts.filter((c) => { const t = (search.text || search.tokens.map((x) => x.value).join(" ")).toLowerCase(); return t && (c.name.toLowerCase().includes(t) || c.email.toLowerCase().includes(t)) }) : []

  const download = async (a: Attachment) => {
    try {
      const url = await client.blobUrl(a)
      const link = document.createElement("a")
      link.href = url; link.download = a.name || "attachment"
      document.body.appendChild(link); link.click(); link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (e) { p.notify(msg(e)) }
  }
  const showOriginal = async (e: Email) => {
    try {
      const full = await client.getEmails([e.id], ["blobId"])
      const blobId = (full[0] as Email & { blobId?: string } | undefined)?.blobId
      if (!blobId) throw new Error("Original not available")
      const url = await client.blobUrl({ blobId, name: "original.eml", type: "text/plain" })
      window.open(url, "_blank", "noopener")
    } catch (err) { p.notify(msg(err)) }
  }

  const sendFromThread = async (o: Outgoing) => {
    await p.onSend(o)
    if (o.archive && openId) void act("archive", [openId])
  }

  const nav = (
    <MailNav boxes={boxes} loc={loc ?? { kind: "box", id: inboxId }} counts={counts} savedViews={views} canSchedule={canSchedule}
      onCompose={(o) => p.onCompose({ body: p.sig, window: o?.window, schedule: o?.schedule })}
      onPick={pick}
      onNewLabel={async (name) => { try { await client.createMailbox(name); await p.onBoxes(); p.notify(`Label “${name}” created`) } catch (e) { p.notify(msg(e)) } }}
      onNewView={(name, q) => { const v = [...views, { id: Date.now().toString(36), name, q }]; setViews(v); savedStore.set(v) }}
      onHelp={p.onHelp}
      onDropTo={(mid, ids) => { const b = boxes.find((x) => x.id === mid); void act(b?.role ? "move" : "label", ids, mid) }}
    />
  )

  const listEl = (
    <MailList
      title={title} meta={meta} metaHint={metaHint} emails={emails} total={total} error={error} retryIn={retryIn} loadingMore={loadingMore} refreshing={refreshing}
      labels={labels} folders={folders} mode={mode} splits={splitTabs} split={activeSplit ?? ""}
      openId={openId} cursorId={mode === "full" || selected.size ? cursorId : null} selected={selected} sort={sort} filters={filters}
      sentLike={sentLike} quiet={activeSplit === "newsletters"} snoozes={loc?.kind === "view" && loc.id === "snoozed" ? snoozes : {}}
      canArchive={canArchive} scopeName={title} empty={emptyState} showMenu={p.isPhone || (narrow && !navOpen)} onMenu={() => (p.isPhone ? setPhoneNav(true) : setNavOpen(true))}
      search={search && loc?.kind === "search" ? {
        q: loc.q, text: search.text, tokens: search.tokens, scope, people: peopleHits, files,
        onScope: setScope,
        onTokens: (t: Token[]) => { const q = [...t.map(tokenText), search.text].filter(Boolean).join(" "); setLoc({ kind: "search", q }); p.onSearchUi(q) },
        onPerson: (email) => { const q = `from:${email}`; setScope("mail"); setLoc({ kind: "search", q }); p.onSearchUi(q) },
        onFile: (f) => { if (f.emailId) void openEmail(f.emailId); else p.onOpenFiles() },
      } : null}
      onMode={(m) => { setMode(m); prefs.set("layout", m); if (m === "full") setCursorId(openId) }}
      onSplit={(id) => { setSplit(id); prefs.set("split", id); closeReader() }}
      onSplitSettings={() => setSplitDialog(true)}
      onSort={setSort} onFilters={setFilters}
      onOpen={(e) => void openEmail(e)} onCheck={onCheck}
      onSelectPage={(all) => setSelected(all ? new Set(list.map((e) => e.id)) : new Set())}
      onSelectEverything={() => void selectEverything()}
      onRowAction={rowAction}
      onSnooze={(ids, d, e) => void act("snooze", ids ?? (e ? [e.id] : []), d)}
      onBulk={(a) => void act(a, [...selected])}
      onMoveTo={(id) => void act("move", [...selected], id)}
      onLabel={(id, on) => void act(on ? "label" : "unlabel", [...selected], id)}
      onDragIds={(e) => (selected.has(e.id) ? [...selected] : [e.id])}
      onLoadMore={() => void loadMore()}
      onRefresh={() => { setRefreshing(true); void refreshAll().finally(() => setRefreshing(false)) }}
    />
  )

  const display = (
    <div data-reading className="h-full min-w-0">
      <MailDisplay
        messages={showing} loading={readState === "loading"} error={readState === "error"} me={p.me} sig={p.sig}
        labels={labels} folders={folders} position={openIdx >= 0 ? { index: openIdx + 1, total } : null}
        starred={Boolean(list[openIdx]?.keywords?.$flagged ?? latest?.keywords?.$flagged)}
        showBack={p.isPhone || mode === "full"} contextOpen={ctxOpen} canArchive={canArchive} canSchedule={canSchedule} maxDelay={client.maxDelayedSend}
        contacts={p.contacts} reply={reply}
        onBack={() => { setCursorId(openId); closeReader() }}
        onRetry={() => openId && void openEmail(openId)}
        onArchive={() => openId && void act("archive", [openId])}
        onDelete={() => openId && void act("trash", [openId])}
        onSnooze={(d) => openId && void act("snooze", [openId], d)}
        onMoveTo={(id) => openId && void act("move", [openId], id)}
        onLabel={(id, on) => openId && void act(on ? "label" : "unlabel", [openId], id)}
        onMarkUnread={() => { if (openId) { void act("unread", [openId]); closeReader() } }}
        onToggleStar={() => openId && void act("star", [openId])}
        onSpam={() => openId && void act("spam", [openId])}
        onPrev={() => step(-1)} onNext={() => step(1)} onToggleContext={toggleCtx}
        onSend={sendFromThread} onUpload={p.onUpload}
        onPopOut={(o) => p.onCompose({ to: o.to, cc: o.cc, subject: o.subject, body: o.body, inReplyTo: o.inReplyTo, references: o.references, attachments: o.attachments })}
        onDownload={download} thumb={(a) => client.blobUrl(a)} onOriginal={(e) => void showOriginal(e)}
        onCopyLink={() => { void navigator.clipboard?.writeText(`${location.origin}/#/mail`); p.notify("Link copied") }}
        snoozeOpen={snoozeOpen} onSnoozeOpen={setSnoozeOpen}
      />
    </div>
  )

  const ctx = (
    <ContextPanel client={client} thread={showing} person={person} me={p.me} inboxId={inboxId} labels={labels} people={p.contacts} vips={p.vips} overlay={narrow}
      onClose={() => setCtxOpen(false)} onCompose={(to) => p.onCompose({ to, body: p.sig })} onOpenEmail={(e) => void openEmail(e)}
      onSearchPerson={(email) => { const q = `from:${email}`; pick({ kind: "search", q }); p.onSearchUi(q) }}
      onLabel={(id, on) => openId && void act(on ? "label" : "unlabel", [openId], id)}
      onVip={p.onVip} onDownload={download} notify={(t) => p.notify(t)} />
  )

  const splitDlg = (
    <SplitSettings open={splitDialog} onOpenChange={setSplitDialog} prefs={splitP} labels={labels}
      onChange={(np) => { setSplitP(np); splitPrefs.set(np) }} />
  )

  if (p.isPhone) {
    return (
      <div className="h-full">
        <Sheet open={phoneNav} onOpenChange={setPhoneNav}>
          <SheetContent side="left" className="w-[240px] gap-0 border-e p-0">
            <SheetTitle className="sr-only">Folders</SheetTitle>
            {nav}
          </SheetContent>
        </Sheet>
        {openId ? display : listEl}
        {splitDlg}
      </div>
    )
  }

  const fullOpen = mode === "full" && openId
  return (
    <div className="flex h-full min-w-0">
      <div className={cn("shrink-0 overflow-hidden border-e transition-[width] duration-[160ms] ease-out", navOpen ? "w-[220px]" : "w-0 border-e-0")} aria-hidden={!navOpen || undefined} inert={!navOpen || undefined}>
        {nav}
      </div>
      {mode === "split" ? (
        <>
          <div className="relative shrink-0" style={{ width: listW }}>
            {listEl}
            <Resizer width={listW} onWidth={(w) => { setListW(w); prefs.set("listW", w) }} />
          </div>
          <div className="min-w-[560px] flex-1 border-s">{display}</div>
        </>
      ) : (
        <div className="min-w-0 flex-1">{fullOpen ? display : listEl}</div>
      )}
      {ctxOpen && narrow && <div className="fixed inset-0 top-12 z-30 bg-[#111]/12" onClick={() => setCtxOpen(false)} aria-hidden="true" />}
      {ctxOpen && ctx}
      {splitDlg}
    </div>
  )
}

/** 4px drag handle on the list's right hairline (320–520px), keyboard-adjustable. */
function Resizer({ width, onWidth }: { width: number; onWidth: (w: number) => void }) {
  const clamp = (w: number) => Math.max(320, Math.min(520, Math.round(w)))
  return (
    <div
      role="separator" aria-orientation="vertical" aria-label="Resize list" aria-valuenow={width} aria-valuemin={320} aria-valuemax={520} tabIndex={0}
      className="absolute inset-y-0 -end-0.5 z-20 w-1 cursor-col-resize outline-none hover:bg-brand/30 focus-visible:bg-brand"
      onKeyDown={(e) => { if (e.key === "ArrowLeft") onWidth(clamp(width - 16)); if (e.key === "ArrowRight") onWidth(clamp(width + 16)) }}
      onPointerDown={(e) => {
        const x0 = e.clientX, w0 = width
        const move = (ev: PointerEvent) => onWidth(clamp(w0 + ev.clientX - x0))
        const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up) }
        window.addEventListener("pointermove", move); window.addEventListener("pointerup", up)
      }}
    />
  )
}
