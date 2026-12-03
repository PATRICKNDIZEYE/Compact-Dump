// Mail: nav + list + reading pane + context panel, the data behind them, and the keyboard map.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { JmapClient, parseAddresses, type Attachment, type Email, type Identity, type Json, type Mailbox } from "@/jmap"
import { mailApi, sharedApi, type SharedThread } from "@/lib/api"
import { sendRich } from "@/mail/editor/send"
import {
  blockRule, compileSieve, draftRuleFrom, ensureSieveActive, installSieve, muteRule, RULES_PREF, sieveSupported, threadRoot, type Rule,
} from "@/mail/rules"
import type { SharedCtx } from "@/mail/ContextPanel"
import { MailList, type BulkAction, type QuickFilter, type Scope } from "@/mail/MailList"
import { MailNav, type SharedNavItem } from "@/mail/MailNav"
import type { RowAction } from "@/mail/MailRow"
import type { Outgoing, ReplyMode } from "@/mail/ReplyBox"
import type { FoundFile } from "@/frame/GlobalSearch"
import {
  activeSplits, counterpart, DEFAULT_SPLITS, labelColors, NOTHING, OTHER_SPLIT, parseQuery, prefs, searchFilter, snoozeStore, SPLITS,
  splitFilters, syncedPrefs, tokenText, usePref, viewFilter, VIEW_LABEL, VIEWS, VIPS, vipStore, type Loc, type SavedView, type SplitPrefs, type Token, type ViewId,
} from "@/mail/model"
import { folderLabel } from "@/util"

// The reading pane (sanitiser, quote folding), details panel and dialogs load after the list has painted.
const loadDisplay = () => import("@/mail/MailDisplay")
const MailDisplay = lazy(() => loadDisplay().then((m) => ({ default: m.MailDisplay })))
const ContextPanel = lazy(() => import("@/mail/ContextPanel").then((m) => ({ default: m.ContextPanel })))
const RulesDialog = lazy(() => import("@/mail/RulesDialog").then((m) => ({ default: m.RulesDialog })))
const SplitSettings = lazy(() => import("@/mail/SplitSettings").then((m) => ({ default: m.SplitSettings })))

const PAGE = 50
const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)
const AND = (c: Json[]): Json => (c.length === 1 ? c[0]! : { operator: "AND", conditions: c })
const KW_DONE = "$fllare_done"
// Stable fallbacks: a fresh [] per render would change hook dependencies and loop the counts.
const NO_VIEWS: SavedView[] = []
const NO_RULES: Rule[] = []
/** The last rulesReq handled, so remounting Mail doesn't reopen the dialog. */
let rulesReqSeen = 0
let splitReqSeen = 0

type SharedTab = "open" | "mine" | "done"
interface SharedAcct { id: string; email: string; name: string; identity: Identity | null }

/**
 * The same client pointed at an account in the session (the user's own, or a shared inbox), whose
 * calls retry when Stalwart answers 429 (it allows only a few concurrent requests per account).
 */
function clientFor(c: JmapClient, accountId: string): JmapClient {
  const copy = Object.assign(Object.create(Object.getPrototypeOf(c) as object) as JmapClient, c)
  Object.defineProperty(copy, "accountId", { value: accountId })
  const call = JmapClient.prototype.call
  Object.defineProperty(copy, "call", {
    value: async (...args: Parameters<JmapClient["call"]>) => {
      for (let i = 0; ; i++) {
        try { return await call.apply(copy, args) }
        catch (e) { if (i >= 3 || (e as { status?: number }).status !== 429) throw e; await new Promise((r) => setTimeout(r, 300 * (i + 1))) }
      }
    },
  })
  return copy
}

function sharedFilter(tab: SharedTab, inbox: string): Json {
  const done: Json = { allInThreadHaveKeyword: KW_DONE }
  return tab === "done" ? AND([{ inMailbox: inbox }, done]) : AND([{ inMailbox: inbox }, { operator: "NOT", conditions: [done] }])
}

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
  /** Open the Rules dialog (from the Help sheet's "Create a rule"); a new value each time. */
  rulesReq?: number
  /** Settings › Mail asks Mail to open the split-inbox settings (a timestamp, like rulesReq). */
  splitReq?: number
  onVip: (email: string, on: boolean) => void
  onBoxes: () => Promise<void>
  onCompose: (init: { to?: string; cc?: string; subject?: string; body?: string; inReplyTo?: string[]; references?: string[]; attachments?: Outgoing["attachments"]; window?: boolean; schedule?: boolean }) => void
  onSend: (o: Outgoing) => Promise<void>
  onUpload: (f: File) => Promise<{ blobId: string; name: string; type: string; size: number }>
  notify: (text: string, undo?: () => void) => void
  onHelp: () => void
  onSearchUi: (q: string) => void
  onOpenFiles: () => void
  /** Phone: a thread is open, so the shell hides its bars. */
  onPhoneThread?: (open: boolean) => void
}

function useWidth() {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => { const on = () => setW(window.innerWidth); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on) }, [])
  return w
}

export function MailApp(p: MailAppProps) {
  const { client } = p
  const primaryBoxes = p.boxes
  const me = p.me.toLowerCase()

  /* ---------------- synced preferences ---------------- */
  useEffect(() => {
    syncedPrefs.onError((m) => p.notify(m))
    syncedPrefs.load().catch(() => p.notify("Couldn’t load your mail settings. Changes may not save."))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [splitP, setSplitPref] = usePref<SplitPrefs>(SPLITS, DEFAULT_SPLITS)
  const [views, setViews] = usePref<SavedView[]>(VIEWS, NO_VIEWS)
  const [rules] = usePref<Rule[]>(RULES_PREF, NO_RULES)
  const [vipPref] = usePref<string[] | null>(VIPS, null)
  // Until the user picks VIPs, the shell's default (people they write to most) applies.
  const ctxVips = vipPref ?? p.vips
  const setVip = (email: string, on: boolean) => {
    const next = on ? [...ctxVips.filter((v) => v.toLowerCase() !== email.toLowerCase()), email] : ctxVips.filter((v) => v.toLowerCase() !== email.toLowerCase())
    vipStore.set(next)
    p.onVip(email, on)
  }

  /* ---------------- shared inboxes (Stalwart groups: extra accounts in the session) ---------------- */
  const sharedList = useMemo(() => Object.entries(client.session.accounts as Record<string, { name?: string; isPersonal?: boolean; accountCapabilities?: Record<string, unknown> }>)
    .filter(([, a]) => a.isPersonal === false && a.accountCapabilities?.["urn:ietf:params:jmap:mail"])
    .map(([id, a]) => ({ id, email: a.name ?? id })), [client])
  const sharedClients = useMemo(() => Object.fromEntries(sharedList.map((a) => [a.id, clientFor(client, a.id)])), [client, sharedList])
  const [shared, setShared] = useState<Record<string, SharedAcct>>({})
  const [sharedBoxes, setSharedBoxes] = useState<Record<string, Mailbox[]>>({})
  const [sharedCounts, setSharedCounts] = useState<Record<string, { open: number; mine: number; done: number }>>({})
  const [members, setMembers] = useState<Record<string, { email: string; name: string }[]>>({})
  const [sharedTab, setSharedTab] = useState<SharedTab>("open")
  const [sharedState, setSharedState] = useState<SharedThread | null>(null)
  const [sharedErr, setSharedErr] = useState<string | null>(null)
  const width = useWidth()
  const wide = width >= 1600
  const narrow = width < 1280
  const tablet = !p.isPhone && width < 1100 // list + reading pane share a narrow screen
  const [loc, setLoc] = useState<Loc | null>(null)
  const sharedId = loc?.kind === "shared" ? loc.id : null
  /** The account the list and reading pane act on: the user's own, or the open shared inbox. */
  const ownClient = useMemo(() => clientFor(client, client.accountId), [client])
  const ac = sharedId ? sharedClients[sharedId] ?? ownClient : ownClient
  const boxes = useMemo(() => (sharedId ? sharedBoxes[sharedId] ?? [] : primaryBoxes), [sharedId, sharedBoxes, primaryBoxes])
  const primaryInbox = primaryBoxes.find((b) => b.role === "inbox")?.id ?? ""
  const inboxId = boxes.find((b) => b.role === "inbox")?.id ?? ""
  const roleOf = (r: string) => boxes.find((b) => b.role === r)?.id
  const labels = useMemo(() => boxes.filter((b) => !b.role).sort((a, b) => a.name.localeCompare(b.name)), [boxes])
  const folders = useMemo(() => boxes.filter((b) => b.role && b.role !== "drafts"), [boxes])
  const setSplitP = (np: SplitPrefs) => setSplitPref(np)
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
  const snoozes = snoozeStore.pending()
  const [rulesOpen, setRulesOpen] = useState(false)
  const [ruleDraft, setRuleDraft] = useState<Rule | null>(null)
  const [scope, setScope] = useState<Scope>("mail")
  const [files, setFiles] = useState<FoundFile[] | null>(null)
  const [navOpen, setNavOpen] = useState(() => window.innerWidth >= 1280)
  const [ctxOpen, setCtxOpen] = useState(() => window.innerWidth >= 1600)
  const [listW, setListW] = useState<number>(() => prefs.get("listW", 380))
  const [reply, setReply] = useState<{ mode: ReplyMode; n: number } | null>(null)
  const [splitDialog, setSplitDialog] = useState(false)
  const [phoneNav, setPhoneNav] = useState(false)
  const { onPhoneThread } = p
  const [snoozeOpen, setSnoozeOpen] = useState(false)
  const [scheduledSubs, setScheduledSubs] = useState<{ id: string; emailId: string; sendAt: string }[]>([])
  const undoRef = useRef<{ label: string; run: () => Promise<void> } | null>(null)
  const reqId = useRef(0)
  const gPending = useRef(0)
  const canSchedule = !sharedId && client.maxDelayedSend > 0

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
  // Turning auto-reply on or off switches the rules script off (Stalwart allows one active script).
  const hasRules = rules.some((r) => r.enabled)
  useEffect(() => {
    if (hasRules && sieveSupported(client)) void ensureSieveActive(client).catch(() => undefined)
  }, [hasRules, client])

  // Wait for synced preferences (splits) so the first list is the right one.
  const prefsReady = syncedPrefs.state === "ready" || syncedPrefs.state === "error"
  useEffect(() => { if (!loc && inboxId && prefsReady) setLoc({ kind: "box", id: inboxId }) }, [inboxId, loc, prefsReady])

  const primaryRole = (r: string) => primaryBoxes.find((b) => b.role === r)?.id
  const primaryLabels = useMemo(() => primaryBoxes.filter((b) => !b.role), [primaryBoxes])
  // Splits, views and their counts always describe the user's own account.
  const sFilters = useMemo(() => (primaryInbox ? splitFilters(activeSplits(splitP), { inboxId: primaryInbox, domain: p.domain, vips: ctxVips }, primaryLabels) : {}), [primaryInbox, splitP, p.domain, ctxVips, primaryLabels])
  const splitsOn = Boolean(loc && loc.kind === "box" && loc.id === inboxId && splitP.enabled && inboxId)
  const activeSplit = splitsOn ? (sFilters[split] ? split : activeSplits(splitP)[0]?.id ?? "other") : null
  const search = loc?.kind === "search" ? parseQuery(loc.q) : null

  /** The JMAP filter behind the current list. */
  const baseFilter = useCallback((): Json | "scheduled" => {
    if (!loc) return NOTHING
    if (loc.kind === "shared") return inboxId ? sharedFilter(sharedTab, inboxId) : NOTHING
    const vctx = { inboxId, sentId: roleOf("sent"), trashId: roleOf("trash"), junkId: roleOf("junk"), vips: ctxVips, me: p.me }
    if (loc.kind === "box") return activeSplit ? sFilters[activeSplit] ?? { inMailbox: loc.id } : { inMailbox: loc.id }
    if (loc.kind === "view") return loc.id === "scheduled" ? "scheduled" : viewFilter(loc.id, vctx) ?? NOTHING
    const q = parseQuery(loc.q)
    return searchFilter(q.text, q.tokens, boxes)
  }, [loc, activeSplit, sFilters, boxes, inboxId, ctxVips, p.me, sharedTab]) // eslint-disable-line react-hooks/exhaustive-deps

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
    // A shared inbox whose folders haven't loaded yet has no Inbox to filter on: keep the skeleton instead of an empty list.
    if (sharedId && !inboxId) return
    try {
      let res: { emails: Email[]; total: number }
      if (f === "scheduled") {
        const subs = await client.scheduled()
        setScheduledSubs(subs)
        const list = await client.getEmails(subs.map((s) => s.emailId))
        res = { emails: list.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)), total: list.length }
      } else if (sharedId && sharedTab === "mine") {
        // "Assigned to me": assignments live in the gateway, so filter the open conversations here.
        const mine = await sharedApi.assignments(sharedId)
        const r = await ac.query(f, { limit: 500, ascending: sort === "oldest" })
        const list = r.emails.filter((e) => e.threadId && mine[e.threadId] === me)
        res = { emails: list, total: list.length }
      } else res = await ac.query(f, { limit: Math.max(PAGE, keep), ascending: sort === "oldest" })
      if (id !== reqId.current) return
      setEmails(res.emails); setTotal(res.total); setError(null); setRetryIn(null)
    } catch (e) {
      if (id !== reqId.current) return
      setError(msg(e))
      if (!navigator.onLine || /fetch|network|server returned 5/i.test(msg(e))) setRetryIn(8)
    }
  }, [client, ac, listFilter, sort, sharedId, sharedTab, me, inboxId])

  // Counts for splits, views and saved views, in one or two batched requests.
  const loadCounts = useCallback(async () => {
    if (!primaryInbox) return
    const vctx = { inboxId: primaryInbox, sentId: primaryRole("sent"), trashId: primaryRole("trash"), junkId: primaryRole("junk"), vips: ctxVips, me: p.me }
    const f: Record<string, Json> = {}
    if (splitP.enabled) for (const [k, v] of Object.entries(sFilters)) f[k] = v
    for (const v of ["snoozed", "reminders", "needs-reply", "vip", "attach-week"] as ViewId[]) f[v] = viewFilter(v, vctx) ?? NOTHING
    for (const sv of views) { const q = parseQuery(sv.q); f[`saved:${sv.id}`] = searchFilter(q.text, q.tokens, primaryBoxes) }
    // Reminders are checked and fired by the gateway (it cancels them when someone replies).
    void loadSharedCounts()
    try {
      const c = await client.counts(f)
      if (canSchedule) c.scheduled = (await client.scheduled().catch(() => [])).length
      setCounts(c)
    } catch { /* counts are decoration; the list shows real errors */ }
  }, [client, primaryInbox, splitP.enabled, sFilters, views, primaryBoxes, ctxVips, p.me, canSchedule]) // eslint-disable-line react-hooks/exhaustive-deps

  // Reload when the location, split, filters or sort change.
  useEffect(() => {
    if (!loc) return
    setEmails(null); setSelected(new Set()); setCursorId(null)
    void load()
  }, [loc, activeSplit, filters, sort, sharedTab, sharedId ? inboxId : ""]) // eslint-disable-line react-hooks/exhaustive-deps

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
      if (sharedId && sharedTab === "mine") return
      const r = await ac.query(f, { limit: PAGE, position: have, ascending: sort === "oldest" })
      if (id !== reqId.current) return
      setEmails((cur) => { const seen = new Set((cur ?? []).map((m) => m.id)); return [...(cur ?? []), ...r.emails.filter((m) => !seen.has(m.id))] })
      setTotal(r.total)
    } catch (e) { p.notify(msg(e)) } finally { setLoadingMore(false) }
  }, [ac, listFilter, loadingMore, total, sort, p, sharedId, sharedTab])

  // Snoozed conversations are woken by the gateway; mirror its schedule here (for "Back 16:00").
  useEffect(() => {
    let live = true
    const refresh = () => snoozeStore.refresh().then((back) => {
      if (!live || !back.length) return
      p.notify(back.length > 1 ? `${back.length} conversations are back from snooze` : "A conversation is back from snooze")
      void p.onBoxes(); void load(emailsRef.current?.length); void loadCounts()
    }).catch(() => undefined)
    void refresh()
    const t = setInterval(refresh, 30000)
    return () => { live = false; clearInterval(t) }
  }, [p.tick]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- opening ---------------- */

  useEffect(() => { onPhoneThread?.(p.isPhone && Boolean(openId)); return () => onPhoneThread?.(false) }, [openId, p.isPhone]) // eslint-disable-line react-hooks/exhaustive-deps
  // Phone: the system Back gesture closes the thread instead of leaving the app.
  const threadPushed = useRef(false)
  useEffect(() => {
    if (!p.isPhone) return
    if (openId && !threadPushed.current) { history.pushState({ fllareThread: true }, ""); threadPushed.current = true }
    else if (!openId && threadPushed.current) { threadPushed.current = false; history.back() }
  }, [openId, p.isPhone])
  // Warm the reading pane once the list is on screen, so the first open is instant.
  useEffect(() => { const t = setTimeout(() => { void loadDisplay() }, 1200); return () => clearTimeout(t) }, [])
  const closeReader = useCallback(() => { setOpenId(null); setThread(null); setReadState("idle"); setSharedState(null); setSharedErr(null) }, [])
  useEffect(() => {
    const on = () => { if (threadPushed.current) { threadPushed.current = false; closeReader() } }
    window.addEventListener("popstate", on)
    return () => window.removeEventListener("popstate", on)
  }, [closeReader])

  /* ---------------- shared inboxes: accounts, counts, thread state ---------------- */

  const loadSharedAccounts = useCallback(async () => {
    await Promise.all(sharedList.map(async (a) => {
      const c = sharedClients[a.id]!
      const [bs, ids, mem] = await Promise.all([c.mailboxes(), c.identities().catch(() => [] as Identity[]), sharedApi.members(a.id).catch(() => [])])
      const identity = ids.find((i) => i.email.toLowerCase() === a.email.toLowerCase()) ?? ids[0] ?? null
      setSharedBoxes((m) => ({ ...m, [a.id]: bs }))
      setShared((m) => ({ ...m, [a.id]: { ...a, name: identity?.name || a.email.split("@")[0]!.replace(/^./, (x) => x.toUpperCase()), identity } }))
      setMembers((m) => ({ ...m, [a.id]: mem }))
    }))
  }, [sharedList, sharedClients])
  useEffect(() => { void loadSharedAccounts().catch(() => undefined) }, [loadSharedAccounts, p.tick])
  // The shared account's folders can be missing when the first load runs (the server creates them on the
  // first delivery, or answers 429/5xx while busy). The open shared inbox keeps asking until its Inbox exists.
  const [sharedTry, setSharedTry] = useState(0)
  useEffect(() => {
    if (!sharedId || inboxId) { setSharedTry(0); return }
    if (sharedTry >= 15) { setError("This shared inbox isn’t ready yet."); return }
    const t = setTimeout(() => { void loadSharedAccounts().catch(() => undefined).finally(() => setSharedTry((n) => n + 1)) }, 1200)
    return () => clearTimeout(t)
  }, [sharedId, inboxId, sharedTry, loadSharedAccounts])

  const loadSharedCounts = useCallback(async () => {
    for (const a of sharedList) {
      const c = sharedClients[a.id]!
      const inbox = (sharedBoxes[a.id] ?? []).find((b) => b.role === "inbox")?.id
      if (!inbox) continue
      try {
        const [n, mine, open] = await Promise.all([
          c.counts({ open: sharedFilter("open", inbox), done: sharedFilter("done", inbox) }),
          sharedApi.assignments(a.id),
          c.query(sharedFilter("open", inbox), { limit: 500, props: ["threadId"] }),
        ])
        const mineOpen = open.emails.filter((e) => e.threadId && mine[e.threadId] === me).length
        setSharedCounts((m) => ({ ...m, [a.id]: { open: n.open ?? 0, done: n.done ?? 0, mine: mineOpen } }))
      } catch { /* counts are decoration */ }
    }
  }, [sharedList, sharedClients, sharedBoxes, me])
  useEffect(() => { void loadSharedCounts() }, [loadSharedCounts])

  const loadSharedThread = async (acct: string, threadId: string) => {
    setSharedErr(null)
    try { const st = await sharedApi.thread(acct, threadId); setSharedState((cur) => (cur && cur.threadId !== threadId && cur.accountId === acct ? cur : st)) }
    catch (e) { setSharedErr(msg(e)) }
  }

  const updateShared = async (patch: { assignee?: string | null; status?: "open" | "done" }) => {
    const st = sharedState
    if (!sharedId || !st) return
    try {
      const next = await sharedApi.update(sharedId, st.threadId, patch)
      setSharedState(next)
      const who = next.assignee ? (next.assignee === me ? "you" : members[sharedId]?.find((x) => x.email === next.assignee)?.name ?? next.assignee) : null
      if (patch.status) {
        p.notify(patch.status === "done" ? "Marked as done" : "Reopened")
        const leaves = (sharedTab === "done") !== (patch.status === "done")
        if (leaves && openId) drop([openId])
      } else p.notify(who ? `Assigned to ${who}` : "Unassigned")
      if (sharedTab === "mine" && patch.assignee !== undefined && next.assignee !== me && openId) drop([openId])
      void loadSharedCounts()
    } catch (e) { p.notify(msg(e)) }
  }

  /* ---------------- rules (Sieve on the server) ---------------- */

  const saveRules = async (next: Rule[]) => {
    if (!sieveSupported(client)) throw new Error("This server doesn’t support mail rules.")
    const archiveId = primaryRole("archive") ?? (next.some((r) => r.enabled && r.actions.some((a) => a.type === "archive"))
      ? await client.ensureMailbox("archive", "Archive").then(async (id) => { await p.onBoxes(); return id }) : undefined)
    const box = (id?: string) => { const b = primaryBoxes.find((x) => x.id === id); return id ? { id, name: b?.name ?? "Archive" } : undefined }
    const script = compileSieve(next, { archive: box(archiveId), trash: box(primaryRole("trash")), junk: box(primaryRole("junk")) })
    await installSieve(client, script)
    await syncedPrefs.save(RULES_PREF, next)
  }
  const rootOf = (msgs: Email[]) => threadRoot(msgs as unknown as { messageId?: string[]; references?: string[] }[])
  const muteRuleFor = (msgs: Email[] | null) => { const root = msgs && rootOf(msgs); return root ? rules.find((r) => r.kind === "mute" && r.conditions[0]?.value === root) : undefined }
  const senderOf = (msgs: Email[] | null) => (msgs ? counterpart(msgs, p.me)?.email.toLowerCase() : undefined)
  const blockRuleFor = (msgs: Email[] | null) => { const s = senderOf(msgs); return s ? rules.find((r) => r.kind === "block" && r.conditions[0]?.value === s) : undefined }
  const toggleMute = async () => {
    if (!thread) return
    const existing = muteRuleFor(thread)
    try {
      if (existing) { await saveRules(rules.filter((r) => r.id !== existing.id)); p.notify("Conversation unmuted"); return }
      const root = rootOf(thread)
      if (!root) { p.notify("This conversation can’t be muted"); return }
      await saveRules([...rules, muteRule(root, thread[0]?.subject ?? "")])
      if (openId) await act("archive", [openId])
      p.notify("Muted. New replies skip your Inbox.")
    } catch (e) { p.notify(msg(e)) }
  }
  const toggleBlock = async () => {
    const existing = blockRuleFor(thread)
    const sender = senderOf(thread)
    if (!sender) return
    try {
      if (existing) { await saveRules(rules.filter((r) => r.id !== existing.id)); p.notify(`Unblocked ${sender}`); return }
      await saveRules([...rules, blockRule(sender)])
      p.notify(`Blocked ${sender}. Their mail now goes to Spam.`)
    } catch (e) { p.notify(msg(e)) }
  }

  const openEmail = useCallback(async (e: Email | string) => {
    const id = typeof e === "string" ? e : e.id
    setOpenId(id); setCursorId(id); setReadState("loading")
    try {
      const row = typeof e === "string" ? emailsRef.current?.find((m) => m.id === id) : e
      const threadId = row?.threadId ?? (await ac.read(id)).threadId
      const msgs = threadId ? await ac.thread(threadId) : [await ac.read(id)]
      setOpenId((cur) => { if (cur === id) { setThread(msgs); setReadState("idle") } return cur })
      if (sharedId && threadId) void loadSharedThread(sharedId, threadId)
      // A fired "Remind me if no reply" has done its job once the conversation is opened.
      const nudged = sharedId ? [] : msgs.filter((m) => m.keywords?.$reminder).map((m) => m.id)
      if (nudged.length) void ac.patchMany(Object.fromEntries(nudged.map((m) => [m, { "keywords/$reminder": null }]))).catch(() => undefined)
      const unseen = msgs.filter((m) => !m.keywords?.$seen).map((m) => m.id)
      if (unseen.length) {
        await ac.markSeenMany(unseen)
        setEmails((l) => l?.map((m) => (m.threadId === threadId ? { ...m, keywords: { ...m.keywords, $seen: true } } : m)) ?? l)
        void p.onBoxes()
      }
    } catch {
      setOpenId((cur) => { if (cur === id) setReadState("error"); return cur })
    }
  }, [ac, p, sharedId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (p.openReq) void openEmail(p.openReq.email) }, [p.openReq?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p.locReq) pick(p.locReq.loc) }, [p.locReq?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p.searchReq) { setScope("mail"); pick({ kind: "search", q: p.searchReq.q }) } }, [p.searchReq?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (p.navReq) setNavOpen(true) }, [p.navReq]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (p.rulesReq && p.rulesReq !== rulesReqSeen) { rulesReqSeen = p.rulesReq; setRuleDraft(null); setRulesOpen(true) }
  }, [p.rulesReq])
  useEffect(() => {
    if (p.splitReq && p.splitReq !== splitReqSeen) { splitReqSeen = p.splitReq; setSplitDialog(true) }
  }, [p.splitReq])

  // Files scope of the results page.
  useEffect(() => {
    if (!search || scope !== "files") return
    setFiles(null)
    const f = searchFilter(search.text, search.tokens, boxes)
    ac.query(AND([...(f ? [f] : []), { hasAttachment: true }]), { limit: 40, collapse: false, props: ["from", "receivedAt", "attachments", "threadId"] })
      .then((r) => setFiles(r.emails.flatMap((e) => (e.attachments ?? []).filter((a) => a.disposition !== "inline" || !a.cid)
        .map((a) => ({ key: `${e.id}-${a.blobId}`, name: a.name || "Attachment", type: a.type || "", size: a.size, when: e.receivedAt, from: e.from?.[0]?.name || e.from?.[0]?.email, emailId: e.id })))))
      .catch(() => setFiles([]))
  }, [loc, scope]) // eslint-disable-line react-hooks/exhaustive-deps

  function pick(l: Loc) {
    if (l.kind === "shared") setSharedTab("open")
    setLoc(l); closeReader(); setPhoneNav(false); setFilters(new Set())
    if (l.kind !== "search") setScope("mail")
  }

  /* ---------------- actions ---------------- */

  const ensureArchive = async () => roleOf("archive") ?? (await ac.ensureMailbox("archive", "Archive").then(async (id) => { await (sharedId ? loadSharedAccounts() : p.onBoxes()); return id }))

  /** Every email in the conversations behind these row ids. */
  const expand = async (rowIds: string[]) => {
    const rows = (emailsRef.current ?? []).filter((e) => rowIds.includes(e.id))
    const tids = [...new Set(rows.map((r) => r.threadId).filter(Boolean) as string[])]
    const extra = rowIds.filter((id) => !rows.some((r) => r.id === id))
    if (extra.length) { const got = await ac.getEmails(extra, ["threadId"]); tids.push(...got.map((g) => g.threadId!).filter(Boolean)) }
    return { tids, all: await ac.threadEmails([...new Set(tids)]) }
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

  const finish = (label: string, _tids: string[], undo: (() => Promise<void>) | null) => {
    if (undo) undoRef.current = { label, run: undo }
    p.notify(label, undo ? () => { undoRef.current = null; void undo().then(() => { p.notify("Undone"); void refreshAll() }) } : undefined)
    void refreshAll()
  }
  const refreshAll = async () => { await Promise.all([p.onBoxes(), sharedId ? loadSharedAccounts() : undefined, load(emailsRef.current?.length ?? PAGE), loadCounts()]).catch(() => undefined) }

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
    await ac.patchMany(patches)
    return { tids, undo: () => ac.patchMany(before) }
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
        await ac.patchMany(Object.fromEntries(rowIds.map((id) => [id, { "keywords/$flagged": on ? true : null }])))
        if (n > 1) finish(on ? `Starred ${what}` : `Unstarred ${what}`, [], () => ac.patchMany(Object.fromEntries(rowIds.map((id) => [id, { "keywords/$flagged": on ? null : true }]))))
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
        const ids = [...new Set([...rowIds, ...all.map((e) => e.id)])]
        const acct = sharedId ?? undefined
        // The gateway wakes them at `arg`, even if no Compact tab is open then.
        try { for (let i = 0; i < ids.length; i += 500) await mailApi.snooze(ids.slice(i, i + 500), arg, acct) }
        catch (e) { await r.undo().catch(() => undefined); throw e }
        if (!sharedId) snoozeStore.put(ids, arg)
        if (leavesView("snooze")) drop(rowIds)
        const when = arg.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false })
        finish(`Snoozed ${what} until ${when}`, r.tids, async () => {
          await r.undo()
          await Promise.all(ids.map((id) => mailApi.unsnooze(id, acct).catch(() => undefined)))
          if (!sharedId) snoozeStore.drop(ids)
        })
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
    try { setSelected(new Set(await ac.queryIds(f))) } catch (e) { p.notify(msg(e)) }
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
  const title = !loc ? "Mail" : loc.kind === "box" ? (curBox ? folderLabel(curBox) : "Mail") : loc.kind === "view" ? VIEW_LABEL[loc.id] : loc.kind === "saved" || loc.kind === "shared" ? loc.name : "Search"
  const boxT = curBox as (Mailbox & { totalThreads?: number; unreadThreads?: number }) | undefined
  // The header shows what needs attention ("27 unread"); the total is in the tooltip, so nothing truncates.
  const unreadN = boxT ? boxT.unreadThreads ?? boxT.unreadEmails : 0
  const totalN = boxT ? boxT.totalThreads ?? boxT.totalEmails : total
  const meta = boxT && unreadN ? `${unreadN.toLocaleString()} unread` : `${totalN.toLocaleString()}`
  const metaHint = `${totalN.toLocaleString()} conversation${totalN === 1 ? "" : "s"}${boxT ? ` · ${unreadN.toLocaleString()} unread` : ""}`
  const sentLike = curBox?.role === "sent" || curBox?.role === "drafts" || (loc?.kind === "view" && loc.id === "scheduled")
  const canArchive = !(curBox?.role === "archive")
  const sc = sharedId ? sharedCounts[sharedId] : undefined
  const sharedTabs = sharedId ? [
    { id: "open", name: "Open", count: sc?.open ?? 0 },
    { id: "mine", name: "Assigned to me", count: sc?.mine ?? 0 },
    { id: "done", name: "Done", count: sc?.done ?? 0 },
  ] : null
  const splitTabs = sharedTabs ?? (splitsOn ? [...activeSplits(splitP), OTHER_SPLIT].map((s) => ({ id: s.id, name: s.name, count: counts[s.id] ?? 0 })).filter((s) => s.count > 0 || s.id === activeSplit || s.id === "other") : null)
  const splitName = splitTabs?.find((s) => s.id === activeSplit)?.name
  const snoozedToday = Object.values(snoozes).filter((at) => new Date(at).toDateString() === new Date().toDateString())
  const emptyState = (() => {
    if (sharedId) return sharedTab === "open" ? { zero: true, title: "No open conversations", body: `New mail to ${shared[sharedId]?.email ?? "this inbox"} will appear here.` }
      : sharedTab === "mine" ? { title: "Nothing assigned to you", body: "Assign a conversation from the bar above it or the details panel (I)." }
      : { title: "Nothing done yet", body: "Mark a conversation Done when it’s handled. A new reply reopens it." }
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
      const url = await ac.blobUrl(a)
      const link = document.createElement("a")
      link.href = url; link.download = a.name || "attachment"
      document.body.appendChild(link); link.click(); link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (e) { p.notify(msg(e)) }
  }
  const showOriginal = async (e: Email) => {
    try {
      const full = await ac.getEmails([e.id], ["blobId"])
      const blobId = (full[0] as Email & { blobId?: string } | undefined)?.blobId
      if (!blobId) throw new Error("Original not available")
      const url = await ac.blobUrl({ blobId, name: "original.eml", type: "text/plain" })
      window.open(url, "_blank", "noopener")
    } catch (err) { p.notify(msg(err)) }
  }

  /** Replies in a shared inbox go out from its address, from its Sent folder. */
  const sendShared = async (o: Outgoing) => {
    const acct = sharedId ? shared[sharedId] : undefined
    const draftsId = roleOf("drafts"), sentId = roleOf("sent")
    if (!acct?.identity || !draftsId || !sentId) throw new Error("This shared inbox has no sending address or folders.")
    const holdFor = o.at ? Math.max(1, Math.round((o.at.getTime() - Date.now()) / 1000)) : 0
    const common = {
      identityId: acct.identity.id, from: { name: acct.identity.name || null, email: acct.identity.email },
      to: parseAddresses(o.to), cc: parseAddresses(o.cc), bcc: parseAddresses(o.bcc ?? ""), subject: o.subject,
      draftsId, sentId, inReplyTo: o.inReplyTo, references: o.references, attachments: o.attachments, holdFor,
    }
    if (o.html) await sendRich(ac, { ...common, text: o.body, html: o.html, inline: o.inline })
    else await ac.sendEx({ ...common, body: o.body })
    p.notify(`Sent from ${acct.identity.email}`)
    void refreshAll()
  }

  const sendFromThread = async (o: Outgoing) => {
    if (sharedId) await sendShared(o); else await p.onSend(o)
    if (o.archive && openId) void act("archive", [openId])
  }

  const sharedNav: SharedNavItem[] = sharedList.map((a) => ({ id: a.id, email: a.email, name: shared[a.id]?.name ?? a.email, open: sharedCounts[a.id]?.open, mine: sharedCounts[a.id]?.mine }))

  const nav = (
    <MailNav boxes={primaryBoxes} loc={loc ?? { kind: "box", id: primaryInbox }} counts={counts} savedViews={views} canSchedule={client.maxDelayedSend > 0}
      shared={sharedNav} onRules={() => { setRuleDraft(null); setRulesOpen(true) }} onLabelColor={(name, c) => labelColors.set(name, c)}
      onCompose={(o) => p.onCompose({ body: p.sig, window: o?.window, schedule: o?.schedule })}
      onPick={pick}
      onNewLabel={async (name) => { try { await client.createMailbox(name); await p.onBoxes(); p.notify(`Label “${name}” created`) } catch (e) { p.notify(msg(e)) } }}
      onNewView={(name, q) => setViews([...views, { id: Date.now().toString(36), name, q }])}
      onHelp={p.onHelp}
      onDropTo={(mid, ids) => { if (sharedId) { p.notify("Drag mail from your own inbox onto your folders"); return } const b = boxes.find((x) => x.id === mid); void act(b?.role ? "move" : "label", ids, mid) }}
    />
  )

  const listEl = (
    <MailList
      title={title} meta={meta} metaHint={metaHint} emails={emails} total={total} error={error} retryIn={retryIn} loadingMore={loadingMore} refreshing={refreshing}
      labels={labels} folders={folders} mode={mode} splits={splitTabs} split={sharedId ? sharedTab : activeSplit ?? ""}
      openId={openId} cursorId={mode === "full" || selected.size ? cursorId : null} selected={selected} sort={sort} filters={filters}
      sentLike={sentLike} quiet={activeSplit === "newsletters"} snoozes={loc?.kind === "view" && loc.id === "snoozed" ? snoozes : {}}
      phone={p.isPhone} compact={tablet} onCompose={() => p.onCompose({ body: p.sig })}
      canArchive={canArchive} scopeName={title} empty={emptyState} showMenu={p.isPhone || (narrow && !navOpen)} onMenu={() => (p.isPhone ? setPhoneNav(true) : setNavOpen(true))}
      search={search && loc?.kind === "search" ? {
        q: loc.q, text: search.text, tokens: search.tokens, scope, people: peopleHits, files,
        onScope: setScope,
        onTokens: (t: Token[]) => { const q = [...t.map(tokenText), search.text].filter(Boolean).join(" "); setLoc({ kind: "search", q }); p.onSearchUi(q) },
        onPerson: (email) => { const q = `from:${email}`; setScope("mail"); setLoc({ kind: "search", q }); p.onSearchUi(q) },
        onFile: (f) => { if (f.emailId) void openEmail(f.emailId); else p.onOpenFiles() },
      } : null}
      onMode={(m) => { setMode(m); prefs.set("layout", m); if (m === "full") setCursorId(openId) }}
      onSplit={(id) => { if (sharedId) { setSharedTab(id as SharedTab); closeReader(); return } setSplit(id); prefs.set("split", id); closeReader() }}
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

  const threadRules = !sharedId && showing && sieveSupported(client) ? {
    muted: Boolean(muteRuleFor(showing)), blocked: Boolean(blockRuleFor(showing)),
    onCreateFilter: () => { setRuleDraft(draftRuleFrom(showing[showing.length - 1] ?? {})); setRulesOpen(true) },
    onMute: () => void toggleMute(), onBlock: () => void toggleBlock(),
  } : null

  const display = (
    <div data-reading className="flex h-full min-w-0 flex-col">
      {sharedId && showing && (
        <div className="flex h-11 shrink-0 items-center gap-3 border-b px-4 text-[13px]" aria-label="Shared inbox">
          <span className="truncate font-mono text-xs text-muted-foreground">{shared[sharedId]?.email}</span>
          {sharedState ? (
            <>
              <label className="ms-auto flex items-center gap-1.5">
                <span className="text-muted-foreground">Assignee</span>
                <select value={sharedState.assignee ?? ""} onChange={(e) => void updateShared({ assignee: e.target.value || null })} aria-label="Assign conversation"
                  className="h-7 max-w-44 rounded-md border border-line-strong bg-card px-1.5 text-[13px]">
                  <option value="">Unassigned</option>
                  {(members[sharedId] ?? []).map((m) => <option key={m.email} value={m.email}>{m.email === me ? `${m.name} (you)` : m.name}</option>)}
                </select>
              </label>
              <button type="button" onClick={() => void updateShared({ status: sharedState.status === "done" ? "open" : "done" })}
                className="h-7 rounded-md border border-line-strong px-2.5 font-medium hover:bg-panel">{sharedState.status === "done" ? "Reopen" : "Mark done"}</button>
              <button type="button" onClick={() => { if (!ctxOpen) toggleCtx() }} className="h-7 rounded-md px-2 text-ink-2 hover:bg-panel">
                {sharedState.notes.length ? `${sharedState.notes.length} note${sharedState.notes.length > 1 ? "s" : ""}` : "Add note"}</button>
            </>
          ) : sharedErr ? (
            <span className="ms-auto text-muted-foreground">{sharedErr} <button type="button" className="font-medium text-brand hover:underline" onClick={() => thread?.[0]?.threadId && void loadSharedThread(sharedId, thread[0].threadId)}>Try again</button></span>
          ) : <span className="ms-auto text-muted-foreground">Loading…</span>}
        </div>
      )}
      <div className="min-h-0 flex-1">
      <Suspense fallback={<div role="status" className="flex h-full items-center justify-center text-[13px] text-muted-foreground">Opening conversation…</div>}>
      <MailDisplay
        phone={p.isPhone} compact={tablet}
        messages={showing} loading={readState === "loading"} error={readState === "error"} me={p.me} sig={p.sig}
        labels={labels} folders={folders} position={openIdx >= 0 ? { index: openIdx + 1, total } : null}
        starred={Boolean(list[openIdx]?.keywords?.$flagged ?? latest?.keywords?.$flagged)}
        showBack={p.isPhone || mode === "full"} contextOpen={ctxOpen} canArchive={canArchive} canSchedule={canSchedule} maxDelay={client.maxDelayedSend}
        contacts={p.contacts} reply={reply} rules={threadRules}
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
        // Spread so a popped-out reply keeps its rich body (html) and folded quote (see ReplyBox).
        onPopOut={(o) => p.onCompose({ ...o })}
        onDownload={download} thumb={(a) => ac.blobUrl(a)} onOriginal={(e) => void showOriginal(e)}
        onCopyLink={() => { void navigator.clipboard?.writeText(`${location.origin}/#/mail`); p.notify("Link copied") }}
        snoozeOpen={snoozeOpen} onSnoozeOpen={setSnoozeOpen}
      />
      </Suspense>
      </div>
    </div>
  )

  const sharedCtx: SharedCtx | null = sharedId ? {
    me, members: members[sharedId] ?? [], state: sharedState, error: sharedErr,
    onRetry: () => { const t = thread?.[0]?.threadId; if (t) void loadSharedThread(sharedId, t) },
    onAssign: (email) => void updateShared({ assignee: email }),
    onStatus: (st) => void updateShared({ status: st }),
    onAddNote: async (body) => {
      const st = sharedState
      if (!st) return false
      try { const n = await sharedApi.addNote(sharedId, st.threadId, body); setSharedState((cur) => (cur && cur.threadId === st.threadId ? { ...cur, notes: [...cur.notes, n] } : cur)); return true }
      catch (e) { p.notify(msg(e)); return false }
    },
    onDeleteNote: (id) => {
      const st = sharedState
      if (!st) return
      sharedApi.deleteNote(sharedId, st.threadId, id)
        .then(() => setSharedState((cur) => (cur && cur.threadId === st.threadId ? { ...cur, notes: cur.notes.filter((x) => x.id !== id) } : cur)))
        .catch((e: unknown) => p.notify(msg(e)))
    },
  } : null

  const ctx = (
    <ContextPanel client={client} thread={showing} person={person} me={p.me} inboxId={primaryInbox} labels={labels} people={p.contacts} vips={ctxVips} overlay={narrow} phone={p.isPhone}
      shared={sharedCtx}
      rules={threadRules}
      onClose={() => setCtxOpen(false)} onCompose={(to) => p.onCompose({ to, body: p.sig })} onOpenEmail={(e) => void openEmail(e)}
      onSearchPerson={(email) => { const q = `from:${email}`; pick({ kind: "search", q }); p.onSearchUi(q) }}
      onLabel={(id, on) => openId && void act(on ? "label" : "unlabel", [openId], id)}
      onVip={setVip} onDownload={download} notify={(t) => p.notify(t)} />
  )

  const splitDlg = (
    <>
      <Suspense fallback={null}>
        {splitDialog && <SplitSettings open={splitDialog} onOpenChange={setSplitDialog} prefs={splitP} labels={primaryLabels}
          onChange={(np) => setSplitP(np)} />}
        {rulesOpen && <RulesDialog open={rulesOpen} onOpenChange={setRulesOpen} rules={rules} boxes={primaryBoxes} draft={ruleDraft} onSave={saveRules} />}
      </Suspense>
    </>
  )

  if (p.isPhone) {
    return (
      <div className="h-full">
        <Sheet open={phoneNav} onOpenChange={setPhoneNav}>
          <SheetContent side="left" className="w-[300px] max-w-[85vw] gap-0 border-e p-0">
            <SheetTitle className="sr-only">Folders</SheetTitle>
            {nav}
          </SheetContent>
        </Sheet>
        {openId ? display : listEl}
        {openId && ctxOpen && <Suspense fallback={null}>{ctx}</Suspense>}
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
          <div className="relative shrink-0" style={{ width: tablet ? Math.min(listW, 340) : listW }}>
            {listEl}
            <Resizer width={listW} onWidth={(w) => { setListW(w); prefs.set("listW", w) }} />
          </div>
          <div className={cn("flex-1 border-s", tablet ? "min-w-0" : "min-w-[560px]")}>{display}</div>
        </>
      ) : (
        <div className="min-w-0 flex-1">{fullOpen ? display : listEl}</div>
      )}
      {ctxOpen && narrow && <div className="fixed inset-0 top-12 z-30 bg-[#111]/12" onClick={() => setCtxOpen(false)} aria-hidden="true" />}
      {ctxOpen && <Suspense fallback={null}>{ctx}</Suspense>}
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
