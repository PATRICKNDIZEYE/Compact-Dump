// Contacts (UI v2, phase 3). Spec: Fllare_Design/research_v2/contacts/SPEC.md.
// Address book (JMAP ContactCard) plus company-directory colleagues, with last-contacted from mail,
// a record per person and company, duplicate review, CSV/vCard import and export.
import { Download, GitMerge, Mail, Plus, Search, Trash2, UserPlus, Users, X } from "lucide-react"
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { IconBtn, Key, PersonAvatar } from "@/frame/bits"
import type { Attachment, JmapClient } from "@/jmap"
import { syncedPrefs, usePref } from "@/mail/model"
import {
  createContact, createContacts, deleteContacts, listContacts, listDirectory, mailStats, mergeCards, mergeContacts, restoreContacts, setGroup, updateContact,
  type Card,
} from "./api"
import { ColumnsButton, FilterButton, filterText, SortButton } from "./FilterBar"
import { ContactDrawer } from "./ContactDrawer"
import { ContactsNav, type NavId } from "./ContactsNav"
import { ContactsTable, DEFAULT_COLS, type ColId, type Row } from "./ContactsTable"
import { ImportDialog } from "./ImportDialog"
import { MergeDialog } from "./MergeDialog"
import {
  compareBy, EMAIL_RE, findDuplicates, inputOf, lc, matchFilter, relTime, statFor, toCsv, toVcf, validFilter,
  type Contact, type ContactInput, type Filter, type SavedView, type SortKey, type SortSpec, type Stat,
} from "./model"
import { CompanyRecord, ContactRecord, type RecordHandlers } from "./RecordView"
import { ReviewView } from "./ReviewView"
import { sharedMeetings, forgetMeetings, useActivity } from "./Timeline"
import { Bar, downloadAttachment, message, mq, useIsCompact, useIsPhone } from "./ui"
import { PhoneContactList } from "./PhoneContacts"

const MeetDialog = lazy(() => import("./MeetDialog"))
const AttachmentViewer = lazy(() => import("@/mail/viewer/AttachmentViewer"))

export interface AppProps {
  client: JmapClient
  showMenu?: boolean
  onMenu?: () => void
  onCompose?: (to: string) => void
  notify?: (text: string, undo?: () => void) => void
  /** Open the Mail app on one message (the timeline links to it). */
  onOpenEmail?: (id: string) => void
}

const useWide = mq("(min-width: 1280px)")

type Route = { kind: "list" } | { kind: "record"; id: string } | { kind: "company"; name: string } | { kind: "review" }

const NAV_TITLE: Record<string, string> = { all: "All contacts", frequent: "Frequent", colleagues: "Colleagues" }
const save = (name: string, text: string, type: string) => {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function ContactsApp({ client, onCompose, notify: toast, onOpenEmail }: AppProps) {
  const me = client.session.username
  const notify = useCallback((t: string, undo?: () => void) => toast?.(t, undo), [toast])
  const isPhone = useIsPhone()
  const compact = useIsCompact()
  const wide = useWide()
  const [book, setBook] = useState<Contact[] | null>(null)
  const [directory, setDirectory] = useState<Contact[]>([])
  const [stats, setStats] = useState<Map<string, Stat>>(new Map())
  const [statsReady, setStatsReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [route, setRoute] = useState<Route>({ kind: "list" })
  const [nav, setNav] = useState<NavId>("all")
  const [q, setQ] = useState("")
  const [filters, setFilters] = useState<Filter[]>([])
  const [sort, setSort] = usePref<SortSpec>("contacts.sort", { key: "name", dir: "asc" })
  const [sortOverride, setSortOverride] = useState<SortSpec | null>(null)
  const [layout, setLayout] = usePref<{ cols: ColId[]; widths: Record<string, number> }>("contacts.cols", { cols: DEFAULT_COLS, widths: {} })
  const [groupPref, setGroupPref] = usePref<"company" | "none">("contacts.groupBy", "none") // the server refuses a bare null, so "none" is stored
  const groupBy = groupPref === "company" ? "company" : null
  const setGroupBy = (g: "company" | null) => setGroupPref(g ?? "none")
  const [views, setViews] = usePref<SavedView[]>("contacts.views", [])
  const [emptyGroups, setEmptyGroups] = usePref<string[]>("contacts.groups", [])
  const [notDup, setNotDup] = usePref<string[]>("contacts.notdup", [])
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [cursor, setCursor] = useState<string | null>(null)
  const lastClicked = useRef<string | null>(null)
  const [quick, setQuick] = useState<string | null>(null)
  const [drawer, setDrawer] = useState<{ contact: Contact | null } | null>(null)
  const [importing, setImporting] = useState(false)
  const [merging, setMerging] = useState<Contact[] | null>(null)
  const [meet, setMeet] = useState<Contact | null>(null)
  const [viewer, setViewer] = useState<{ files: Attachment[]; index: number } | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; body: string; yes: string; run: () => void } | null>(null)
  const [savingView, setSavingView] = useState(false)
  const [viewName, setViewName] = useState("")
  const searchRef = useRef<HTMLInputElement>(null)

  const effectiveSort = sortOverride ?? sort

  /* ---------------- data ---------------- */

  useEffect(() => { void syncedPrefs.load().catch(() => undefined) }, []) // saved views, columns and groups come from the account

  const load = useCallback(async () => {
    setError(null)
    const [b, d] = await Promise.allSettled([listContacts(client), listDirectory()])
    if (b.status === "rejected") { setError(message(b.reason)); setBook((x) => x); return }
    setBook(b.value)
    setDirectory(d.status === "fulfilled" ? d.value : [])
  }, [client])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    let live = true
    mailStats(client, me).then((s) => { if (live) { setStats(s); setStatsReady(true) } }).catch(() => { if (live) setStatsReady(true) })
    return () => { live = false }
  }, [client, me])

  const all = useMemo(() => mergeContacts(book ?? [], directory.filter((d) => lc(d.emails[0] ?? "") !== lc(me))), [book, directory, me])
  const byId = useMemo(() => new Map(all.map((c) => [c.id, c])), [all])
  const groupNames = useMemo(() => [...new Set([...(book ?? []).flatMap((c) => c.groups), ...emptyGroups])].sort((a, b) => a.localeCompare(b)), [book, emptyGroups])
  const groupCounts = useMemo(() => { const m = new Map<string, number>(); for (const c of book ?? []) for (const g of c.groups) m.set(g, (m.get(g) ?? 0) + 1); return m }, [book])
  const companies = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of all) if (c.company) m.set(c.company, (m.get(c.company) ?? 0) + 1)
    return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  }, [all])
  const dupGroups = useMemo(() => findDuplicates(book ?? []).filter((g) => !notDup.includes(g.map((c) => c.id).sort().join("+"))), [book, notDup])

  const frequentIds = useMemo(() => new Set(all.filter((c) => statFor(c, stats).count > 0).sort((a, b) => statFor(b, stats).count - statFor(a, stats).count).slice(0, 30).map((c) => c.id)), [all, stats])
  const activeView = nav.startsWith("view:") ? views.find((v) => v.id === nav.slice(5)) : undefined

  const inNav = useCallback((c: Contact, n: NavId) =>
    n === "all" || (n === "frequent" && frequentIds.has(c.id)) || (n === "colleagues" && c.source === "directory") || (n.startsWith("group:") && c.groups.includes(n.slice(6))) || n.startsWith("view:"), [frequentIds])
  const viewCount = (v: SavedView) => all.filter((c) => v.filters.filter(validFilter).every((f) => matchFilter(c, f, statFor(c, stats)))).length

  const list = useMemo(() => {
    const needle = lc(q)
    const active = filters.filter(validFilter)
    const out = all.filter((c) => inNav(c, nav)
      && (!needle || [c.name, c.company, c.title, ...c.emails, ...c.phones, ...c.groups].some((v) => v.toLowerCase().includes(needle)))
      && active.every((f) => matchFilter(c, f, statFor(c, stats))))
    return out.sort(compareBy(effectiveSort, stats))
  }, [all, nav, q, filters, effectiveSort, stats, inNav])

  const rows: Row[] = useMemo(() => {
    if (groupBy !== "company") return list.map((c) => ({ t: "contact", c }))
    const m = new Map<string, Contact[]>()
    for (const c of list) { const k = c.company || ""; m.set(k, [...(m.get(k) ?? []), c]) }
    const keys = [...m.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : a.localeCompare(b)))
    return keys.flatMap((k): Row[] => [{ t: "group", key: k || "__none", label: k || "No company", count: m.get(k)!.length, collapsed: collapsed.has(k || "__none") }, ...(collapsed.has(k || "__none") ? [] : m.get(k)!.map((c): Row => ({ t: "contact", c })))])
  }, [list, groupBy, collapsed])

  /* ---------------- navigation ---------------- */

  const pick = (n: NavId) => {
    setRoute({ kind: "list" }); setNav(n); setSelected(new Set()); setQuick(null); setQ("")
    setSortOverride(n === "frequent" ? { key: "count", dir: "desc" } : null)
    const v = n.startsWith("view:") ? views.find((x) => x.id === n.slice(5)) : undefined
    setFilters(v?.filters ?? [])
    if (v?.sort) setSortOverride(v.sort)
    if (v && v.groupBy !== undefined && v.groupBy !== groupBy) setGroupBy(v.groupBy)
  }
  const openRecord = (c: Contact) => { setQuick(null); setRoute({ kind: "record", id: c.id }) }
  const back = () => setRoute({ kind: "list" })

  // Deep link from Mail: #/contacts?email=person@company.com opens that person (or offers to add them).
  const deepLink = useRef<string | null>(null)
  useEffect(() => {
    if (!book) return
    const m = /[?&]email=([^&]+)/.exec(window.location.hash)
    const email = m ? decodeURIComponent(m[1]!) : null
    if (!email || deepLink.current === email) return
    deepLink.current = email
    const c = all.find((x) => x.emails.some((e) => lc(e) === lc(email)))
    if (c) setRoute({ kind: "record", id: c.id })
    else setDrawer({ contact: { id: "", name: "", emails: [email], phones: [], company: "", title: "", notes: "", noteList: [], groups: [], address: "", website: "", source: "book" } })
    window.history.replaceState(null, "", "#/contacts")
  }, [book, all])

  /* ---------------- mutations ---------------- */

  const saveContact = async (c: Contact, input: ContactInput) => {
    await updateContact(client, c.id, input, c.raw as Card | undefined)
    await load()
  }
  const submitDrawer = async (input: ContactInput, id: string | null) => {
    if (id) { await updateContact(client, id, input, byId.get(id)?.raw as Card | undefined); await load(); notify("Contact updated"); setDrawer(null) }
    else {
      const nid = await createContact(client, input)
      await load(); notify(`${input.name} added`)
      if (!drawerAnother.current) { setDrawer(null); if (route.kind === "list") setCursor(nid) }
    }
  }
  const drawerAnother = useRef(false)

  const inlineEdit = async (c: Contact, col: "company" | "email" | "phone" | "title", value: string) => {
    const input = inputOf(c)
    if (col === "company") input.company = value
    else if (col === "title") input.title = value
    else if (col === "email") {
      if (value && !EMAIL_RE.test(value)) { notify("That isn’t a valid email address."); return }
      input.emails = [value, ...c.emails.slice(1)].filter(Boolean); input.email = input.emails[0] ?? ""
    } else { input.phones = [value, ...c.phones.slice(1)].filter(Boolean); input.phone = input.phones[0] ?? "" }
    try { await updateContact(client, c.id, input, c.raw as Card | undefined); await load() } catch (e) { notify(`Couldn’t save: ${message(e)}`) }
  }

  const remove = async (list: Contact[]) => {
    const cards = list.filter((c) => c.source === "book")
    if (!cards.length) return
    try {
      await deleteContacts(client, cards.map((c) => c.id))
      setSelected(new Set()); setQuick(null)
      if (route.kind === "record") setRoute({ kind: "list" })
      await load()
      notify(cards.length === 1 ? `${cards[0]!.name} deleted` : `${cards.length} contacts deleted`, () => {
        restoreContacts(client, cards.map((c) => c.raw!)).then(() => load()).then(() => notify("Restored")).catch((e) => notify(`Couldn’t restore: ${message(e)}`))
      })
    } catch (e) { notify(`Couldn’t delete: ${message(e)}`) }
  }

  const changeGroups = async (c: Contact, groups: string[]) => {
    await updateContact(client, c.id, { ...inputOf(c), groups }, c.raw as Card | undefined)
    await load()
  }
  const bulkGroup = async (ids: string[], g: string, on: boolean) => {
    try { await setGroup(client, ids.map((i) => byId.get(i)!).filter(Boolean), g, on); await load(); notify(`${on ? "Added" : "Removed"} ${ids.length} ${ids.length === 1 ? "contact" : "contacts"} ${on ? "to" : "from"} “${g}”`) } catch (e) { notify(`Couldn’t update: ${message(e)}`) }
  }
  const newGroup = (name: string): string | null => {
    const g = name.trim().replace(/\s+/g, " ")
    if (!g) return "Enter a name."
    if (/[/~]/.test(g)) return "Names can’t contain / or ~."
    if (groupNames.some((x) => lc(x) === lc(g))) return "That group already exists."
    setEmptyGroups([...emptyGroups, g]); notify(`Group “${g}” created`)
    return null
  }
  const deleteGroup = (g: string) => setConfirm({
    title: `Delete the group “${g}”?`, body: "The contacts in it stay in your address book. Only the group goes.", yes: "Delete group",
    run: async () => {
      const ids = (book ?? []).filter((c) => c.groups.includes(g))
      try {
        if (ids.length) await setGroup(client, ids, g, false)
        setEmptyGroups(emptyGroups.filter((x) => x !== g)); if (nav === `group:${g}`) pick("all")
        await load(); notify(`Group “${g}” deleted`)
      } catch (e) { notify(`Couldn’t delete the group: ${message(e)}`) }
    },
  })

  const merge = async (primary: Contact, others: Contact[], input: ContactInput) => {
    const before = { primary: primary.raw, others: others.map((o) => o.raw!) }
    await mergeCards(client, primary, others, input)
    setMerging(null); setSelected(new Set()); await load()
    notify(`Merged ${others.length + 1} contacts into ${primary.name}`, () => {
      void (async () => {
        try {
          // Undo: put the primary back as it was and recreate the others.
          await restoreContacts(client, [...before.others]); await deleteContacts(client, [primary.id]); await restoreContacts(client, [before.primary!]); await load(); notify("Merge undone")
        } catch (e) { notify(`Couldn’t undo the merge: ${message(e)}`) }
      })()
    })
  }

  const doImport = async (inputs: ContactInput[], onProgress: (n: number) => void) => {
    const r = await createContacts(client, inputs, onProgress)
    await load()
    notify(`Imported ${r.created.length} ${r.created.length === 1 ? "contact" : "contacts"}`)
    return { created: r.created.length, errors: r.errors }
  }

  const exportList = (kind: "vcf" | "csv", items: Contact[]) => {
    const list = items.filter((c) => c.source === "book").length ? items : items
    if (!list.length) { notify("There’s nobody to export."); return }
    if (kind === "vcf") save(list.length === 1 ? `${list[0]!.name}.vcf` : "contacts.vcf", toVcf(list), "text/vcard")
    else save("contacts.csv", toCsv(list), "text/csv")
    notify(`Exported ${list.length} ${list.length === 1 ? "contact" : "contacts"}`)
  }

  const saveColleague = async (c: Contact) => {
    try { const id = await createContact(client, { ...inputOf(c) }); await load(); setRoute({ kind: "record", id }); notify(`${c.name} saved to your contacts`) } catch (e) { notify(`Couldn’t save: ${message(e)}`) }
  }

  const handlers: RecordHandlers = {
    onBack: back,
    onCompany: (name) => setRoute({ kind: "company", name }),
    onOpenContact: openRecord,
    onEmail: (to) => onCompose?.(to),
    onMeet: (c) => setMeet(c),
    onSave: saveContact,
    onGroups: changeGroups,
    onDelete: (c) => setConfirm({ title: `Delete ${c.name}?`, body: "You can undo this for a few seconds afterwards.", yes: "Delete contact", run: () => void remove([c]) }),
    onSaveColleague: saveColleague,
    onEditDrawer: (c) => setDrawer({ contact: c }),
    onExport: (c) => exportList("vcf", [c]),
    onOpenEmail: (id) => (onOpenEmail ? onOpenEmail(id) : undefined),
    onOpenCalendar: () => { window.location.hash = "/calendar" },
    onViewFiles: (files, index) => setViewer({ files, index }),
    onNotesChanged: () => void load(),
    notify: (t) => notify(t),
  }

  /* ---------------- selection and keys ---------------- */

  const select = (c: Contact, shift: boolean) => {
    setSelected((cur) => {
      const next = new Set(cur)
      const ids = rows.filter((r): r is Extract<Row, { t: "contact" }> => r.t === "contact").map((r) => r.c.id)
      if (shift && lastClicked.current && ids.includes(lastClicked.current)) {
        const [a, b] = [ids.indexOf(lastClicked.current), ids.indexOf(c.id)].sort((x, y) => x - y) as [number, number]
        for (const id of ids.slice(a, b + 1)) next.add(id)
      } else if (next.has(c.id)) next.delete(c.id)
      else next.add(c.id)
      return next
    })
    lastClicked.current = c.id
  }
  const selectAll = (on: boolean) => setSelected(on ? new Set(list.map((c) => c.id)) : new Set())

  useEffect(() => {
    if (route.kind !== "list" || drawer || importing || merging || meet || viewer || confirm) return
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (t.matches("input, textarea, select, [contenteditable=true]") || document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) return
      const ids = rows.filter((r): r is Extract<Row, { t: "contact" }> => r.t === "contact").map((r) => r.c.id)
      const i = cursor ? ids.indexOf(cursor) : -1
      if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); setCursor(ids[Math.min(ids.length - 1, i + 1)] ?? null) }
      else if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); setCursor(ids[Math.max(0, i - 1)] ?? null) }
      else if (e.key === "Enter" && cursor && !t.closest("button, a")) { const c = byId.get(cursor); if (c) openRecord(c) }
      else if (e.key === " " && cursor && !t.closest("button, a")) { e.preventDefault(); setQuick((x) => (x === cursor ? null : cursor)) }
      else if (e.key === "x" && cursor) { const c = byId.get(cursor); if (c) select(c, false) }
      else if (e.key === "c") { e.preventDefault(); drawerAnother.current = false; setDrawer({ contact: null }) }
      else if (e.key === "Escape") { if (quick) setQuick(null); else if (selected.size) setSelected(new Set()) }
    }
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  }) // re-bound every render so it always sees the latest list and cursor

  /* ---------------- render ---------------- */

  const loading = book === null && !error
  const selList = list.filter((c) => selected.has(c.id))
  const title = route.kind === "review" ? "Needs review" : activeView?.name ?? (nav.startsWith("group:") ? nav.slice(6) : NAV_TITLE[nav] ?? "All contacts")
  const noContacts = !!book && all.length === 0
  const hasFilters = filters.length > 0 || q.trim() !== ""
  const changedView = activeView && JSON.stringify(activeView.filters) !== JSON.stringify(filters)

  const navEl = (
    <ContactsNav
      nav={route.kind === "review" ? "review" : nav} company={route.kind === "company" ? route.name : null} loading={loading}
      counts={{ all: all.length, frequent: frequentIds.size, colleagues: directory.filter((d) => !(book ?? []).some((b) => b.emails.some((e) => lc(e) === lc(d.emails[0] ?? "")))).length, review: dupGroups.length }}
      groups={groupNames.map((name) => ({ name, count: groupCounts.get(name) ?? 0 }))} companies={companies} views={views.map((v) => ({ id: v.id, name: v.name, count: viewCount(v) }))}
      onPick={pick} onCompany={(name) => setRoute({ kind: "company", name })} onNew={() => { drawerAnother.current = false; setDrawer({ contact: null }) }}
      onNewGroup={newGroup} onDeleteGroup={deleteGroup} onDeleteView={(id) => { setViews(views.filter((v) => v.id !== id)); if (nav === `view:${id}`) pick("all") }}
      onImport={() => setImporting(true)} onExport={(k) => exportList(k, (nav === "all" ? all : list).filter((c) => c.source === "book"))} onReview={() => { setRoute({ kind: "review" }); setNav("all") }}
    />
  )

  /** Phones and small tablets: the list picker as a row of chips instead of the left nav. */
  const chip = (on: boolean) => cn("inline-flex h-7 shrink-0 items-center rounded-full border px-3 text-[13px] pointer-coarse:h-11", on ? "border-brand bg-brand-tint font-medium text-brand" : "text-ink-2")
  const navChips = compact && (
    <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b px-3 py-1.5" role="group" aria-label="Lists" data-contact-chips>
      {["all", "frequent", "colleagues"].map((n) => <button key={n} type="button" aria-pressed={route.kind === "list" && nav === n} className={chip(route.kind === "list" && nav === n)} onClick={() => { setRoute({ kind: "list" }); pick(n) }}>{NAV_TITLE[n]}</button>)}
      <button type="button" aria-pressed={route.kind === "review"} className={chip(route.kind === "review")} onClick={() => setRoute({ kind: "review" })}>Needs review{dupGroups.length ? ` (${dupGroups.length})` : ""}</button>
      {groupNames.map((g) => <button key={g} type="button" aria-pressed={route.kind === "list" && nav === `group:${g}`} className={chip(route.kind === "list" && nav === `group:${g}`)} onClick={() => { setRoute({ kind: "list" }); pick(`group:${g}`) }}>{g}</button>)}
    </div>
  )

  const quickC = quick ? byId.get(quick) : undefined

  let main
  if (route.kind === "record" && byId.get(route.id)) {
    main = <ContactRecord key={route.id} client={client} me={me} c={byId.get(route.id)!} all={all} stats={stats} wide={wide} noteReq={0} h={handlers} />
  } else if (route.kind === "company") {
    main = <CompanyRecord key={route.name} client={client} me={me} name={route.name} people={all.filter((c) => lc(c.company) === lc(route.name))} stats={stats} wide={wide} h={handlers} />
  } else if (route.kind === "review") {
    main = (
      <div className="flex h-full min-h-0 flex-col">
        <header className={cn("flex shrink-0 items-center gap-2 border-b px-4", isPhone ? "h-[52px]" : "h-12")}>
          <h1 className={isPhone ? "text-xl font-medium tracking-[-0.02em]" : "text-[15px] font-semibold"}>Needs review</h1>
          {!loading && <span className="font-mono text-xs text-muted-foreground">{dupGroups.length}</span>}
        </header>
        {navChips}
        <ReviewView groups={dupGroups} loading={loading} onReview={setMerging} onDismiss={(g) => { setNotDup([...notDup, g.map((c) => c.id).sort().join("+")]); notify("Marked as not duplicates") }} />
      </div>
    )
  } else {
    main = (
      <div className="flex h-full min-h-0 flex-col" aria-label="Contact list">
        <header className={cn("flex shrink-0 items-center gap-2 border-b px-4", isPhone ? "h-[52px]" : "h-12")}>
          <h1 className={isPhone ? "text-xl font-medium tracking-[-0.02em]" : "text-[15px] font-semibold tracking-[-0.01em]"}>{isPhone ? "Contacts" : title}</h1>
          {!loading && <span className="font-mono text-xs text-muted-foreground tabular-nums" aria-label={`${list.length} contacts`}>{list.length.toLocaleString()}</span>}
          <span className="ms-auto flex items-center gap-1.5">
            {!isPhone && <ColumnsButton cols={layout.cols} onChange={(cols) => setLayout({ ...layout, cols })} onReset={() => setLayout({ cols: DEFAULT_COLS, widths: {} })} />}
            {isPhone ? <IconBtn size={32} className="size-11" label="New contact" keys="C" onClick={() => { drawerAnother.current = false; setDrawer({ contact: null }) }}><Plus /></IconBtn>
              : <Button size="sm" className="h-7 gap-1.5" onClick={() => { drawerAnother.current = false; setDrawer({ contact: null }) }}><Plus />New contact</Button>}
          </span>
        </header>
        {selected.size > 0 ? (
          <div className="flex h-10 shrink-0 items-center gap-1 border-b bg-brand-tint px-3" role="toolbar" aria-label="Bulk actions">
            <span className="me-2 text-[13px] font-semibold text-brand" aria-live="polite">{selected.size} selected</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px]"><Users />Add to group</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52 rounded-lg">
                {groupNames.map((g) => <DropdownMenuItem key={g} className="h-8 text-[13px]" onSelect={() => void bulkGroup(selList.filter((c) => c.source === "book").map((c) => c.id), g, true)}>{g}</DropdownMenuItem>)}
                {!groupNames.length && <p className="px-2 py-1.5 text-[13px] text-muted-foreground">Create a group in the sidebar first.</p>}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px]" onClick={() => onCompose?.(selList.flatMap((c) => c.emails.slice(0, 1)).join(", "))}><Mail />Email</Button>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px]" disabled={selList.filter((c) => c.source === "book").length < 2} onClick={() => setMerging(selList.filter((c) => c.source === "book"))}><GitMerge />Merge</Button>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px]" onClick={() => exportList("vcf", selList)}><Download />Export</Button>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px] text-destructive hover:text-destructive" disabled={!selList.some((c) => c.source === "book")} onClick={() => setConfirm({ title: `Delete ${selList.filter((c) => c.source === "book").length} contacts?`, body: "You can undo this for a few seconds afterwards.", yes: "Delete", run: () => void remove(selList) })}><Trash2 />Delete</Button>
            <IconBtn label="Clear selection" keys="Esc" className="ms-auto" onClick={() => setSelected(new Set())}><X /></IconBtn>
          </div>
        ) : (
          <>
          {navChips}
          <div className={cn("flex shrink-0 items-center gap-2 border-b px-3", isPhone ? "h-14 overflow-x-auto" : "h-10")} role="toolbar" aria-label="List tools">
            <div className={cn("relative w-60 max-w-[45%]", isPhone && "w-44 max-w-none shrink-0")} role="search">
              <Search className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search contacts" aria-label="Search contacts"
                className="h-7 w-full rounded-md border bg-card ps-7 pe-2 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 pointer-coarse:h-11 pointer-coarse:text-base" />
            </div>
            <SortButton sort={effectiveSort} onChange={(s) => { setSortOverride(null); setSort(s) }} />
            <FilterButton filters={filters} groups={groupNames} onChange={setFilters} />
            {!isPhone && <Button variant="outline" size="sm" aria-pressed={groupBy === "company"} onClick={() => setGroupBy(groupBy === "company" ? null : "company")}
              className={cn("h-7 gap-1.5 border-dashed px-2.5 text-[13px] font-normal", groupBy === "company" ? "border-solid border-brand bg-brand-tint text-brand" : "text-ink-2")}>Group by company</Button>}
            {filters.length > 0 && !activeView && (
              <Popover open={savingView} onOpenChange={setSavingView}>
                <PopoverTrigger asChild><Button variant="ghost" size="sm" className="h-7 text-[13px] text-brand">Save view</Button></PopoverTrigger>
                <PopoverContent align="start" className="w-64 gap-2 rounded-lg p-3">
                  <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); if (!viewName.trim()) return; const v: SavedView = { id: Date.now().toString(36), name: viewName.trim(), filters: filters.filter(validFilter), sort: effectiveSort, groupBy }; setViews([...views, v]); setSavingView(false); setViewName(""); setNav(`view:${v.id}`); notify(`View “${v.name}” saved`) }}>
                    <label htmlFor="view-name" className="text-[13px] font-medium">View name</label>
                    <input id="view-name" autoFocus value={viewName} onChange={(e) => setViewName(e.target.value)} className="h-8 rounded-md border bg-card px-2 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30" />
                    <Button type="submit" size="sm" disabled={!viewName.trim()}>Save</Button>
                  </form>
                </PopoverContent>
              </Popover>
            )}
            {changedView && <Button variant="ghost" size="sm" className="h-7 text-[13px] text-brand" onClick={() => { setViews(views.map((v) => (v.id === activeView!.id ? { ...v, filters: filters.filter(validFilter), sort: effectiveSort, groupBy } : v))); notify("View updated") }}>Update view</Button>}
            {filters.map((f, i) => (
              <span key={i} className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border bg-card ps-2 pe-1 text-xs" data-filter-chip>
                {filterText(f)}<button type="button" aria-label={`Remove filter ${filterText(f)}`} onClick={() => setFilters(filters.filter((_, j) => j !== i))} className="inline-flex size-4 items-center justify-center rounded text-muted-foreground hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="size-3" /></button>
              </span>
            ))}
          </div>
          </>
        )}
        {error && (
          <div role="alert" className="flex shrink-0 items-center gap-3 border-b bg-panel px-4 py-2 text-[13px]">Couldn’t load contacts. {error}<Button size="sm" variant="outline" className="ms-auto" onClick={() => void load()}>Try again</Button></div>
        )}
        {isPhone ? <PhoneContactList rows={rows} loading={loading} stats={stats} onOpen={openRecord} onToggleGroup={(k) => setCollapsed((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })}
          empty={<div className="mx-auto flex max-w-[320px] flex-col items-center gap-3 px-4 py-16 text-center" data-empty>
            <Users className="size-6 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
            {noContacts ? <><p className="text-sm font-medium">No contacts yet</p><p className="text-sm text-muted-foreground">Import a CSV or vCard file, or add someone by hand.</p>
              <div className="flex gap-2"><Button variant="outline" className="h-11" onClick={() => setImporting(true)}>Import</Button><Button className="h-11" onClick={() => setDrawer({ contact: null })}><UserPlus />New contact</Button></div></>
              : <><p className="text-sm font-medium">{hasFilters ? "No contacts match" : nav.startsWith("group:") ? "Nobody is in this group yet" : "Nothing here yet"}</p>
                {hasFilters && <Button variant="outline" className="h-11" onClick={() => { setQ(""); setFilters([]) }}>Clear filters</Button>}</>}
          </div>} /> : <ContactsTable
          rows={rows} loading={loading} stats={stats} statsReady={statsReady} cols={layout.cols} widths={layout.widths} sort={effectiveSort} selected={selected} cursor={cursor}
          onSort={(k: SortKey) => { const s: SortSpec = effectiveSort.key === k ? { key: k, dir: effectiveSort.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "last" || k === "count" ? "desc" : "asc" }; setSortOverride(null); setSort(s) }}
          onResize={(id, w) => setLayout({ ...layout, widths: { ...layout.widths, [id]: w } })} onSelect={select} onSelectAll={selectAll} onCursor={setCursor}
          onOpen={openRecord} onCompany={(name) => setRoute({ kind: "company", name })} onToggleGroup={(k) => setCollapsed((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })}
          onEdit={inlineEdit} onQuick={(c) => setQuick(c.id)}
          empty={
            <div className="mx-auto flex max-w-[320px] flex-col items-center gap-3 px-4 py-16 text-center" data-empty>
              <Users className="size-6 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
              {noContacts ? <>
                <p className="text-[13px] font-medium">No contacts yet</p>
                <p className="text-[13px] text-muted-foreground">Import a CSV or vCard file, or add someone by hand.</p>
                <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setImporting(true)}>Import</Button><Button size="sm" onClick={() => setDrawer({ contact: null })}><UserPlus />New contact</Button></div>
              </> : <>
                <p className="text-[13px] font-medium">{hasFilters ? "No contacts match" : nav.startsWith("group:") ? "Nobody is in this group yet" : "Nothing here yet"}</p>
                {hasFilters && <Button size="sm" variant="outline" onClick={() => { setQ(""); setFilters([]) }}>Clear filters</Button>}
              </>}
            </div>
          }
        />}
        <footer className="flex h-8 shrink-0 items-center gap-4 border-t bg-background px-4 font-mono text-xs text-muted-foreground" aria-label="Summary">
          {loading ? <Bar className="h-2.5 w-24" /> : <span>{list.length.toLocaleString()} {list.length === 1 ? "contact" : "contacts"}</span>}
          {!statsReady && !loading && <span>Reading mail…</span>}
        </footer>
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 bg-background" aria-label="Contacts" data-contacts>
      {!compact && route.kind !== "record" && route.kind !== "company" && navEl}
      <div className="min-w-0 flex-1">{main}</div>
      {quickC && route.kind === "list" && !isPhone && (
        <QuickLook client={client} me={me} c={quickC} stats={stats} onClose={() => setQuick(null)} onOpen={() => openRecord(quickC)} onEmail={() => onCompose?.(quickC.emails.join(", "))} />
      )}
      {drawer && <ContactDrawer key={drawer.contact?.id ?? "new"} contact={drawer.contact?.id ? drawer.contact : null} seed={drawer.contact && !drawer.contact.id ? drawer.contact : null} all={all} groups={groupNames} companies={companies.map((c) => c.name)}
        onSave={async (input, id) => { await submitDrawer(input, id) }} onAnother={(v) => { drawerAnother.current = v }} onOpenExisting={(c) => { setDrawer(null); openRecord(c) }} onClose={() => setDrawer(null)} />}
      {importing && <ImportDialog existing={all} onImport={doImport} onClose={() => setImporting(false)} />}
      {merging && <MergeDialog group={merging} onMerge={merge} onClose={() => setMerging(null)} onKeepSeparate={route.kind === "review" ? () => { setNotDup([...notDup, merging.map((c) => c.id).sort().join("+")]); setMerging(null); notify("Marked as not duplicates") } : undefined} />}
      {meet && <Suspense fallback={null}><MeetDialog client={client} contact={meet} onClose={() => setMeet(null)} onDone={(t) => { forgetMeetings(); void sharedMeetings(client).catch(() => undefined); setMeet(null); notify(t) }} /></Suspense>}
      {viewer && <Suspense fallback={null}><AttachmentViewer files={viewer.files} index={viewer.index} onIndex={(i) => setViewer({ ...viewer, index: i })} onClose={() => setViewer(null)} onDownload={(a) => downloadAttachment(client, a)} /></Suspense>}
      <AlertDialog open={!!confirm} onOpenChange={(o) => { if (!o) setConfirm(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>{confirm?.title}</AlertDialogTitle><AlertDialogDescription>{confirm?.body}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { confirm?.run(); setConfirm(null) }}>{confirm?.yes}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/** Quick look (spec §5): the person at a glance without leaving the list. */
function QuickLook({ client, me, c, stats, onClose, onOpen, onEmail }: { client: JmapClient; me: string; c: Contact; stats: Map<string, Stat>; onClose: () => void; onOpen: () => void; onEmail: () => void }) {
  const { data, error } = useActivity(client, c.emails, me)
  const last = statFor(c, stats).last ?? data?.mail[0]?.at
  return (
    <aside aria-label={`Quick look: ${c.name}`} className="flex w-[420px] shrink-0 flex-col border-s bg-panel" data-quicklook>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b ps-4 pe-2">
        <span className="text-[13px] font-semibold">Quick look</span>
        <IconBtn label="Close" keys="Esc" className="ms-auto" onClick={onClose}><X /></IconBtn>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <PersonAvatar name={c.name} email={c.emails[0]} size={48} />
          <div className="min-w-0"><h2 className="truncate text-base font-semibold">{c.name}</h2><p className="truncate text-[13px] text-ink-2">{[c.title, c.company].filter(Boolean).join(" · ") || "—"}</p></div>
        </div>
        <dl className="mt-4 text-[13px]">
          {c.emails.map((e) => <div key={e} className="flex h-8 items-center gap-3"><dt className="w-16 text-muted-foreground">Email</dt><dd className="truncate font-mono text-xs">{e}</dd></div>)}
          {c.phones.map((p) => <div key={p} className="flex h-8 items-center gap-3"><dt className="w-16 text-muted-foreground">Phone</dt><dd className="truncate font-mono text-xs">{p}</dd></div>)}
          <div className="flex h-8 items-center gap-3"><dt className="w-16 text-muted-foreground">Last email</dt><dd>{last ? relTime(last) : "—"}</dd></div>
        </dl>
        <h3 className="mt-4 mb-1 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Recent conversations</h3>
        {error ? <p className="text-[13px] text-destructive" role="alert">{error}</p> : !data ? <div className="flex flex-col gap-3 py-1" aria-hidden="true"><Bar className="h-2.5 w-3/4" /><Bar className="h-2.5 w-2/3" /></div>
          : !data.mail.length ? <p className="text-[13px] text-muted-foreground">No emails yet.</p>
          : <ul>{data.mail.slice(0, 5).map((m) => <li key={m.id} className="flex h-9 items-center gap-2 text-[13px]"><Mail className="size-3.5 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{m.subject}</span><span className="font-mono text-xs text-muted-foreground">{relTime(m.at)}</span></li>)}</ul>}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t p-3">
        <Button size="sm" onClick={onOpen}>Open record<Key tone="onBrand">↵</Key></Button>
        <Button size="sm" variant="outline" onClick={onEmail} disabled={!c.emails.length}><Mail />Email</Button>
      </div>
    </aside>
  )
}
