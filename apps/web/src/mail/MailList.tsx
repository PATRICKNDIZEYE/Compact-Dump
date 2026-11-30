// List pane (spec §7, §10.3, §11): header or bulk bar, split tabs or search chips, sticky date
// groups, virtualised rows in two densities, and every empty / loading / error state.
import { useVirtualizer } from "@tanstack/react-virtual"
import {
  AlarmClock, Archive, Check, ChevronDown, ChevronRight, Columns2, FolderInput, ListFilter, Mail, MailOpen, Menu,
  ArrowUpDown, MoreHorizontal, PenSquare, Plus, Rows3, RotateCw, Tag, Trash2, TriangleAlert, Users, X, type LucideIcon,
} from "lucide-react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Eyebrow, Hint, IconBtn, Key, LabelDot, PersonAvatar } from "@/frame/bits"
import type { FoundFile } from "@/frame/GlobalSearch"
import type { Email, Mailbox } from "@/jmap"
import { dateGroup, fileSize, highlight, rowTime, type Token, type TokenKey } from "@/mail/model"
import { MailRow, SkeletonRow, type RowAction } from "@/mail/MailRow"
import { MobileRow } from "@/mail/MobileRow"
import { SnoozeMenu } from "@/mail/SnoozeMenu"
import { folderLabel } from "@/util"

export type QuickFilter = "unread" | "attachment" | "vip" | "needs-reply"
export type BulkAction = "archive" | "trash" | "read" | "unread" | "spam" | "star"
export type Scope = "mail" | "people" | "files"

export interface SplitTab { id: string; name: string; count: number }

interface Props {
  title: string
  meta: string
  metaHint: string
  emails: Email[] | null
  total: number
  error: string | null
  retryIn: number | null
  loadingMore: boolean
  refreshing: boolean
  labels: Mailbox[]
  folders: Mailbox[]
  mode: "split" | "full"
  splits: SplitTab[] | null
  split: string
  openId: string | null
  cursorId: string | null
  selected: Set<string>
  sort: "newest" | "oldest"
  filters: Set<QuickFilter>
  sentLike: boolean
  quiet: boolean
  snoozes: Record<string, string>
  canArchive: boolean
  scopeName: string
  empty: { title: string; body?: string; action?: { label: string; run: () => void }; link?: { label: string; run: () => void }; zero?: boolean }
  showMenu?: boolean
  /** Phone layout: 72px rows with swipe actions and a compact header. */
  phone?: boolean
  /** Tablet: the phone's compact header (icons only) because the list pane is narrow. */
  compact?: boolean
  onCompose?: () => void
  search: null | {
    q: string
    text: string
    tokens: Token[]
    scope: Scope
    people: { name: string; email: string }[]
    files: FoundFile[] | null
    onScope: (s: Scope) => void
    onTokens: (t: Token[]) => void
    onPerson: (email: string) => void
    onFile: (f: FoundFile) => void
  }
  onMenu?: () => void
  onMode: (m: "split" | "full") => void
  onSplit: (id: string) => void
  onSplitSettings: () => void
  onSort: (s: "newest" | "oldest") => void
  onFilters: (f: Set<QuickFilter>) => void
  onOpen: (e: Email) => void
  onCheck: (e: Email, ev: { shift: boolean }) => void
  onSelectPage: (all: boolean) => void
  onSelectEverything: () => void
  onRowAction: (a: RowAction, e: Email) => void
  onSnooze: (ids: string[] | null, until: Date, e?: Email) => void
  onBulk: (a: BulkAction) => void
  onMoveTo: (mailboxId: string) => void
  onLabel: (labelId: string, on: boolean) => void
  onDragIds: (e: Email) => string[]
  onLoadMore: () => void
  onRefresh: () => void
}

type Item = { type: "group"; label: string; key: string; collapsible?: boolean; collapsed?: boolean } | { type: "row"; email: Email; key: string }

const FILTERS: { id: QuickFilter; label: string }[] = [
  { id: "unread", label: "Unread" }, { id: "attachment", label: "Has attachment" }, { id: "vip", label: "From VIP" }, { id: "needs-reply", label: "Needs reply" },
]

function relevance(e: Email, q: string): number {
  const terms = q.toLowerCase().split(/\s+/).filter((t) => t.length > 1)
  const subj = (e.subject ?? "").toLowerCase()
  const from = `${e.from?.[0]?.name ?? ""} ${e.from?.[0]?.email ?? ""}`.toLowerCase()
  return terms.reduce((s, t) => s + (subj.includes(t) ? 3 : 0) + (from.includes(t) ? 2 : 0) + ((e.preview ?? "").toLowerCase().includes(t) ? 1 : 0), 0)
}

export function MailList(p: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const rowH = p.phone ? 72 : p.mode === "full" ? 40 : 60
  const searchText = p.search?.text ?? ""

  const items = useMemo<Item[]>(() => {
    const list = p.emails ?? []
    const out: Item[] = []
    if (p.search && p.search.scope === "mail" && searchText) {
      const scored = list.map((e) => ({ e, s: relevance(e, searchText) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3)
      const best = new Set(scored.map((x) => x.e.id))
      if (best.size && list.length > 3) {
        out.push({ type: "group", label: "Best matches", key: "g-best", collapsible: true, collapsed: collapsed.has("best") })
        if (!collapsed.has("best")) for (const x of scored) out.push({ type: "row", email: x.e, key: `b-${x.e.id}` })
        out.push({ type: "group", label: "All results", key: "g-all", collapsible: true, collapsed: collapsed.has("all") })
        if (!collapsed.has("all")) for (const e of list) if (!best.has(e.id)) out.push({ type: "row", email: e, key: e.id })
        return out
      }
    }
    let last = ""
    for (const e of list) {
      const g = dateGroup(e.receivedAt)
      if (g !== last && p.sort === "newest") { out.push({ type: "group", label: g, key: `g-${g}` }); last = g }
      out.push({ type: "row", email: e, key: e.id })
    }
    return out
  }, [p.emails, p.search, p.sort, searchText, collapsed])

  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (items[i]?.type === "group" ? 28 : rowH),
    overscan: 12,
    getItemKey: (i) => items[i]?.key ?? i,
    scrollPaddingStart: 28,
  })
  useEffect(() => { v.measure() }, [rowH]) // eslint-disable-line react-hooks/exhaustive-deps

  const vItems = v.getVirtualItems()
  const lastIndex = vItems[vItems.length - 1]?.index ?? 0
  const hasMore = Boolean(p.emails && p.emails.length < p.total)
  useEffect(() => {
    if (hasMore && !p.loadingMore && lastIndex >= items.length - 12) p.onLoadMore()
  }, [lastIndex, hasMore, p.loadingMore, items.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the keyboard cursor in view.
  useEffect(() => {
    const id = p.cursorId ?? p.openId
    if (!id) return
    const i = items.findIndex((x) => x.type === "row" && x.email.id === id)
    if (i >= 0) v.scrollToIndex(i, { align: "auto" })
  }, [p.cursorId, p.openId]) // eslint-disable-line react-hooks/exhaustive-deps

  // The sticky header shows the group of the first visible row.
  const first = vItems[0]?.index ?? 0
  let sticky: Item | null = null
  for (let i = Math.min(first, items.length - 1); i >= 0; i--) { const it = items[i]; if (it?.type === "group") { sticky = it; break } }
  const scrolled = (v.scrollOffset ?? 0) > 0

  const selecting = p.selected.size > 0
  const pageIds = (p.emails ?? []).map((e) => e.id)
  const allOnPage = selecting && pageIds.every((id) => p.selected.has(id))
  const head = selecting ? (
    <BulkBar {...p} allOnPage={allOnPage} />
  ) : p.search ? (
    <SearchHead {...p} />
  ) : p.phone || p.compact ? (
    <div className="mail-list-head flex h-[52px] shrink-0 items-center gap-0.5 border-b bg-background ps-1 pe-1">
      <IconBtn label="Open folders" onClick={p.onMenu}><Menu /></IconBtn>
      <div className="flex min-w-0 flex-1 flex-col justify-center ps-1">
        <h1 className="truncate text-[17px] leading-5 font-semibold tracking-[-0.01em] text-foreground">{p.title}</h1>
        <span className="truncate font-mono text-[11px] leading-4 text-muted-foreground" aria-label={p.metaHint}>{p.meta}</span>
      </div>
      <FilterMenu filters={p.filters} onFilters={p.onFilters} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild><IconBtn label={`Sort and refresh. ${p.sort === "newest" ? "Newest" : "Oldest"} first`}><ArrowUpDown /></IconBtn></DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48 rounded-lg">
          <DropdownMenuCheckboxItem className="h-8 text-[13px]" checked={p.sort === "newest"} onCheckedChange={() => p.onSort("newest")}>Newest first</DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem className="h-8 text-[13px]" checked={p.sort === "oldest"} onCheckedChange={() => p.onSort("oldest")}>Oldest first</DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={p.onRefresh}><RotateCw /> Refresh</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <IconBtn label="Compose" onClick={p.onCompose}><PenSquare /></IconBtn>
    </div>
  ) : (
    <div className="mail-list-head flex h-11 shrink-0 items-center gap-2 border-b bg-background ps-4 pe-2">
      {p.showMenu && <IconBtn label="Open folders" onClick={p.onMenu} className="-ms-2"><Menu /></IconBtn>}
      <h1 className="max-w-[60%] shrink-0 truncate text-[15px] leading-5 font-semibold text-foreground">{p.title}</h1>
      <Hint label={p.metaHint}>
        <span tabIndex={0} aria-label={p.metaHint} className="shrink-0 rounded font-mono text-xs whitespace-nowrap text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">{p.meta}</span>
      </Hint>
      <div className="ms-auto flex shrink-0 items-center gap-0.5">
        <FilterMenu filters={p.filters} onFilters={p.onFilters} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex h-7 items-center gap-1 rounded-md px-2 text-[13px] text-ink-2 outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-panel-2" aria-label={`Sort: ${p.sort === "newest" ? "Newest" : "Oldest"} first`}>
              {p.sort === "newest" ? "Newest" : "Oldest"}<ChevronDown className="size-3.5 stroke-[1.5]" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-40 rounded-lg">
            <DropdownMenuCheckboxItem className="h-8 text-[13px]" checked={p.sort === "newest"} onCheckedChange={() => p.onSort("newest")}>Newest first</DropdownMenuCheckboxItem>
            <DropdownMenuCheckboxItem className="h-8 text-[13px]" checked={p.sort === "oldest"} onCheckedChange={() => p.onSort("oldest")}>Oldest first</DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <IconBtn label="Refresh" onClick={p.onRefresh}><RotateCw className={cn(p.refreshing && "animate-spin")} /></IconBtn>
        <div className="ms-1 flex h-7 items-center rounded-md border bg-panel p-px" role="group" aria-label="Layout">
          <IconBtn label="Split view" active={p.mode === "split"} aria-pressed={p.mode === "split"} onClick={() => p.onMode("split")} className="size-6 rounded-[5px]"><Columns2 /></IconBtn>
          <IconBtn label="Full list" active={p.mode === "full"} aria-pressed={p.mode === "full"} onClick={() => p.onMode("full")} className="size-6 rounded-[5px]"><Rows3 /></IconBtn>
        </div>
      </div>
    </div>
  )

  const people = p.search?.scope === "people"
  const files = p.search?.scope === "files"

  return (
    <div className="relative flex h-full min-w-0 flex-col bg-background" aria-label={p.title}>
      {head}
      {p.search ? <SearchChips {...p} /> : p.splits && <SplitTabs tabs={p.splits} active={p.split} onSplit={p.onSplit} onSettings={p.onSplitSettings} />}
      {p.retryIn !== null && (
        <div role="status" className="flex h-8 shrink-0 items-center gap-2 border-b bg-panel px-4 text-xs text-ink-2">
          <TriangleAlert className="size-3.5 stroke-[1.5] text-[#9A6700] dark:text-[#E3B341]" aria-hidden="true" />
          <span className="flex-1 truncate">Can’t reach the server. Retrying in {p.retryIn} s</span>
          <button type="button" onClick={p.onRefresh} className="font-medium text-brand hover:underline">Retry</button>
        </div>
      )}

      {people ? <PeopleResults {...p} /> : files ? <FileResults {...p} /> : (
        <div ref={scroller} className="mail-scroll relative min-h-0 flex-1 overflow-y-auto" data-loaded={p.emails?.length ?? 0} data-total={p.total}>
          {p.error && !p.emails?.length ? (
            <State icon={TriangleAlert} title="Couldn’t load messages" body={p.error} action={{ label: "Try again", run: p.onRefresh }} />
          ) : p.emails === null ? (
            <div aria-label="Loading" role="status">{Array.from({ length: 12 }, (_, i) => <SkeletonRow key={i} mode={p.mode} phone={p.phone} />)}</div>
          ) : p.emails.length === 0 ? (
            p.search ? <NoResults {...p} /> : <State icon={p.empty.zero ? Check : Mail} title={p.empty.title} body={p.empty.body} action={p.empty.action} link={p.empty.link} />
          ) : (
            <>
              {sticky && scrolled && (
                <div className="sticky top-0 z-30 -mb-7 h-7"><GroupHeader item={sticky} onToggle={(k) => setCollapsed((s) => toggle(s, k))} /></div>
              )}
              <div role="list" aria-label={`${p.title} conversations`} className="relative w-full" style={{ height: v.getTotalSize() }}>
                {vItems.map((vi) => {
                  const it = items[vi.index]!
                  return (
                    <div key={vi.key} className="absolute inset-x-0" style={{ top: vi.start, height: vi.size }} role={it.type === "group" ? "listitem" : "none"}>
                      {it.type === "group" ? <GroupHeader item={it} onToggle={(k) => setCollapsed((s) => toggle(s, k))} /> : (
                        p.phone ? (
                          <MobileRow
                            email={it.email} labels={p.labels} sentLike={p.sentLike} quiet={p.quiet} checked={p.selected.has(it.email.id)} selecting={selecting}
                            snoozedUntil={p.snoozes[it.email.id]} canArchive={p.canArchive} onOpen={p.onOpen} onCheck={p.onCheck}
                            onArchive={(e) => p.onRowAction("archive", e)} onSnooze={(e, d) => p.onSnooze(null, d, e)}
                          />
                        ) : <MailRow
                          email={it.email} mode={p.mode} labels={p.labels} sentLike={p.sentLike} quiet={p.quiet}
                          open={it.email.id === p.openId && p.mode === "split"} cursor={it.email.id === p.cursorId}
                          checked={p.selected.has(it.email.id)} selecting={selecting} snoozedUntil={p.snoozes[it.email.id]}
                          query={searchText || undefined} canArchive={p.canArchive}
                          onOpen={p.onOpen} onCheck={p.onCheck} onAction={p.onRowAction}
                          onSnooze={(e, d) => p.onSnooze(null, d, e)} onDragIds={p.onDragIds}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
              {hasMore ? (
                <div className="flex h-10 items-center justify-center text-xs text-muted-foreground">{p.loadingMore ? "Loading more…" : <button type="button" className="text-brand hover:underline" onClick={p.onLoadMore}>Load more</button>}</div>
              ) : (p.emails.length > 20 && <div className="flex h-10 items-center justify-center font-mono text-xs text-muted-foreground">That’s everything</div>)}
            </>
          )}
        </div>
      )}
    </div>
  )
}

const toggle = (s: Set<string>, k: string) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n }

function GroupHeader({ item, onToggle }: { item: Extract<Item, { type: "group" }>; onToggle: (k: string) => void }) {
  const k = item.key === "g-best" ? "best" : "all"
  const inner = (
    <>
      {item.collapsible && (item.collapsed ? <ChevronRight className="size-3" aria-hidden="true" /> : <ChevronDown className="size-3" aria-hidden="true" />)}
      {item.label}
    </>
  )
  const cls = "flex h-7 w-full items-center gap-1 border-b bg-panel px-4 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"
  return item.collapsible
    ? <button type="button" aria-expanded={!item.collapsed} className={cn(cls, "hover:text-foreground")} onClick={() => onToggle(k)}>{inner}</button>
    : <div className={cls} role="heading" aria-level={2}>{inner}</div>
}

function State({ icon: Icon, title, body, action, link }: { icon: LucideIcon; title: string; body?: string; action?: { label: string; run: () => void }; link?: { label: string; run: () => void } }) {
  return (
    <div className="flex h-full min-h-60 flex-col items-center justify-center gap-1.5 px-8 text-center">
      <Icon className="mb-1 size-5 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
      <p className="text-[15px] leading-5 font-semibold text-foreground">{title}</p>
      {body && <p className="max-w-72 text-[13px] text-muted-foreground">{body}</p>}
      {link && <button type="button" onClick={link.run} className="text-[13px] font-medium text-brand hover:underline">{link.label}</button>}
      {action && <button type="button" onClick={action.run} className="mt-2 h-8 rounded-md border border-line-strong px-3 text-[13px] font-medium text-foreground hover:bg-panel">{action.label}</button>}
    </div>
  )
}

function FilterMenu({ filters, onFilters }: { filters: Set<QuickFilter>; onFilters: (f: Set<QuickFilter>) => void }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <IconBtn label={filters.size ? `Filters (${filters.size} on)` : "Filter"} active={filters.size > 0} className="relative">
          <ListFilter />
        </IconBtn>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-2 rounded-lg p-3">
        <Eyebrow>Show only</Eyebrow>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const on = filters.has(f.id)
            return (
              <button key={f.id} type="button" aria-pressed={on} onClick={() => onFilters(toggle(filters, f.id) as Set<QuickFilter>)}
                className={cn("flex h-7 items-center gap-1 rounded-md border px-2.5 text-[13px]", on ? "border-brand bg-brand-tint text-brand" : "border-line-strong text-ink-2 hover:bg-panel")}>
                {on && <Check className="size-3.5" aria-hidden="true" />}{f.label}
              </button>
            )
          })}
        </div>
        {filters.size > 0 && <button type="button" onClick={() => onFilters(new Set())} className="self-start text-xs font-medium text-brand hover:underline">Clear filters</button>}
      </PopoverContent>
    </Popover>
  )
}

function BulkBar(p: Props & { allOnPage: boolean }) {
  const n = p.selected.size
  const state = p.allOnPage ? true : n ? "indeterminate" : false
  return (
    <>
    <div className={cn("mail-list-head flex shrink-0 items-center gap-0.5 overflow-hidden border-b bg-background ps-[15px] pe-2", p.phone ? "h-[52px]" : "h-11")} role="toolbar" aria-label="Selected conversations">
      <h1 className="sr-only">{p.title}</h1>
      <Checkbox checked={state} onCheckedChange={() => p.onSelectPage(!p.allOnPage)} aria-label={p.allOnPage ? "Clear selection" : "Select all on this page"} className="ms-1 size-4 rounded-[4px] border-line-strong bg-card" />
      <span className="ms-2.5 me-auto text-[13px] font-semibold whitespace-nowrap">{n.toLocaleString()}<span className={p.phone ? "sr-only" : undefined}> selected</span></span>
      {p.canArchive && <IconBtn label="Archive" keys="E" onClick={() => p.onBulk("archive")}><Archive /></IconBtn>}
      <IconBtn label="Delete" keys="#" onClick={() => p.onBulk("trash")}><Trash2 /></IconBtn>
      {!p.phone && <IconBtn label="Mark as read" keys="⇧ I" onClick={() => p.onBulk("read")}><MailOpen /></IconBtn>}
      {!p.phone && <IconBtn label="Mark as unread" keys="⇧ U" onClick={() => p.onBulk("unread")}><Mail /></IconBtn>}
      <SnoozeMenu onPick={(d) => p.onSnooze([...p.selected], d)}><IconBtn label="Snooze" keys="H"><AlarmClock /></IconBtn></SnoozeMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><IconBtn label="Move to" keys="V"><FolderInput /></IconBtn></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52 rounded-lg">
          <DropdownMenuLabel className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Move to</DropdownMenuLabel>
          {p.folders.map((b) => <DropdownMenuItem key={b.id} className="h-8 text-[13px]" onSelect={() => p.onMoveTo(b.id)}>{folderLabel(b)}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><IconBtn label="Label" keys="L"><Tag /></IconBtn></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52 rounded-lg">
          <DropdownMenuLabel className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Add label</DropdownMenuLabel>
          {p.labels.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">No labels yet.</p>}
          {p.labels.map((l) => <DropdownMenuItem key={l.id} className="h-8 gap-2.5 text-[13px]" onSelect={() => p.onLabel(l.id, true)}><LabelDot name={l.name} />{l.name}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><IconBtn label="More actions"><MoreHorizontal /></IconBtn></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52 rounded-lg">
          {p.phone && <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onBulk("read")}><MailOpen /> Mark as read</DropdownMenuItem>}
          {p.phone && <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onBulk("unread")}><Mail /> Mark as unread</DropdownMenuItem>}
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onBulk("star")}>Star<Key className="ms-auto">S</Key></DropdownMenuItem>
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onBulk("spam")}>Report spam</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => p.onSelectPage(false)}>Clear selection<Key className="ms-auto">Esc</Key></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    {p.allOnPage && p.total > n && (
      <div className="flex h-8 shrink-0 items-center justify-center gap-1.5 border-b bg-brand-tint-2 px-3 text-xs text-ink-2">
        All {n} loaded are selected.
        <button type="button" onClick={p.onSelectEverything} className="font-medium text-brand hover:underline">Select all {p.total.toLocaleString()} in {p.scopeName}</button>
      </div>
    )}
    </>
  )
}

function SearchHead(p: Props) {
  const s = p.search!
  return (
    <div className="mail-list-head flex h-11 shrink-0 items-center gap-2 border-b bg-background ps-4 pe-2">
      {p.showMenu && <IconBtn label="Open folders" onClick={p.onMenu} className="-ms-2"><Menu /></IconBtn>}
      <h1 className="min-w-0 truncate text-[15px] leading-5 font-semibold">Results for ‘{s.q}’</h1>
      <span className="shrink-0 font-mono text-xs text-muted-foreground">{s.scope === "mail" ? p.total : s.scope === "people" ? s.people.length : s.files?.length ?? 0}</span>
      <div className="ms-auto flex h-7 shrink-0 items-center rounded-md border bg-panel p-px" role="tablist" aria-label="Search scope">
        {(["mail", "people", "files"] as Scope[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={s.scope === k} onClick={() => s.onScope(k)}
            className={cn("h-6 rounded-[5px] px-2 text-xs font-medium capitalize outline-none focus-visible:ring-2 focus-visible:ring-ring", s.scope === k ? "bg-brand-tint text-brand" : "text-ink-2 hover:text-foreground")}>
            {k}
          </button>
        ))}
      </div>
    </div>
  )
}

function Chip({ on, children, onClick, onClear, menu }: { on: boolean; children: ReactNode; onClick?: () => void; onClear?: () => void; menu?: boolean }) {
  return (
    <span className={cn("flex h-7 shrink-0 items-center rounded-md border text-[13px] whitespace-nowrap", on ? "border-brand bg-brand-tint text-brand" : "border-line-strong text-ink-2")}>
      <button type="button" onClick={onClick} aria-pressed={menu ? undefined : on} className="flex h-full items-center gap-1 rounded-md px-2.5 outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring">
        {children}{menu && <ChevronDown className="size-3.5 stroke-[1.5]" aria-hidden="true" />}
      </button>
      {on && onClear && (
        <button type="button" onClick={onClear} aria-label="Remove filter" className="-ms-1 me-1 inline-flex size-5 items-center justify-center rounded hover:bg-background"><X className="size-3" aria-hidden="true" /></button>
      )}
    </span>
  )
}

function SearchChips(p: Props) {
  const s = p.search!
  const get = (k: TokenKey, v?: string) => s.tokens.find((t) => t.key === k && (v === undefined || t.value === v))
  const without = (k: TokenKey, v?: string) => s.tokens.filter((t) => !(t.key === k && (v === undefined || t.value === v)))
  const setTok = (k: TokenKey, value: string | null) => s.onTokens([...without(k), ...(value ? [{ key: k, value }] : [])])
  const flag = (k: TokenKey, v: string) => (get(k, v) ? s.onTokens(without(k, v)) : s.onTokens([...s.tokens, { key: k, value: v }]))
  const daysAgo = (n: number) => { const d = new Date(Date.now() - n * 86400000); return d.toISOString().slice(0, 10) }
  const after = get("after")
  const textMenu = (k: "from" | "to", label: string) => (
    <Popover>
      <PopoverTrigger asChild><span><Chip on={Boolean(get(k))} menu onClear={() => setTok(k, null)}>{get(k) ? `${label}: ${get(k)!.value}` : label}</Chip></span></PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1.5 rounded-lg p-2">
        <form onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("v") ?? "").trim(); setTok(k, v || null) }}>
          <input name="v" autoFocus defaultValue={get(k)?.value ?? ""} placeholder="Name or email" aria-label={label}
            className="h-8 w-full rounded-md border border-line-strong bg-card px-2 text-[13px] outline-none focus:border-ring py-0" />
        </form>
        {s.people.slice(0, 5).map((c) => (
          <button key={c.email} type="button" onClick={() => setTok(k, c.email)} className="flex h-8 items-center gap-2 rounded-md px-1.5 text-start text-[13px] hover:bg-panel">
            <PersonAvatar name={c.name || c.email} email={c.email} size={20} /><span className="truncate">{c.name || c.email}</span>
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
  return (
    <div className="flex h-9 shrink-0 items-center gap-1.5 overflow-x-auto border-b px-3 [scrollbar-width:none]" role="toolbar" aria-label="Search filters">
      {textMenu("from", "From")}
      {textMenu("to", "To")}
      <DropdownMenu>
        <DropdownMenuTrigger asChild><span><Chip on={Boolean(after)} menu onClear={() => setTok("after", null)}>{after ? `After ${after.value}` : "Any time"}</Chip></span></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44 rounded-lg">
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => setTok("after", null)}>Any time</DropdownMenuItem>
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => setTok("after", daysAgo(7))}>Last 7 days</DropdownMenuItem>
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => setTok("after", daysAgo(30))}>Last 30 days</DropdownMenuItem>
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => setTok("after", daysAgo(365))}>Last year</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Chip on={Boolean(get("has", "attachment"))} onClick={() => flag("has", "attachment")}>Has attachment</Chip>
      <Chip on={Boolean(get("is", "unread"))} onClick={() => flag("is", "unread")}>Is unread</Chip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><span><Chip on={Boolean(get("label"))} menu onClear={() => setTok("label", null)}>{get("label") ? `Label: ${get("label")!.value}` : "Label"}</Chip></span></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48 rounded-lg">
          {p.labels.map((l) => <DropdownMenuItem key={l.id} className="h-8 gap-2.5 text-[13px]" onSelect={() => setTok("label", l.name)}><LabelDot name={l.name} />{l.name}</DropdownMenuItem>)}
          {!p.labels.length && <p className="px-2 py-1.5 text-xs text-muted-foreground">No labels yet.</p>}
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><span><Chip on={Boolean(get("in"))} menu onClear={() => setTok("in", null)}>{get("in") ? `In: ${get("in")!.value}` : "In: all mail"}</Chip></span></DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48 rounded-lg">
          <DropdownMenuItem className="h-8 text-[13px]" onSelect={() => setTok("in", null)}>All mail</DropdownMenuItem>
          <DropdownMenuSeparator />
          {p.folders.map((b) => <DropdownMenuItem key={b.id} className="h-8 text-[13px]" onSelect={() => setTok("in", b.role ?? b.name)}>{folderLabel(b)}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

function NoResults(p: Props) {
  const s = p.search!
  return (
    <div className="flex h-full min-h-60 flex-col items-center justify-center gap-2 px-8 text-center">
      <p className="text-[15px] font-semibold">No results for ‘{s.q}’</p>
      {s.tokens.length > 0 ? (
        <>
          <p className="text-[13px] text-muted-foreground">Try removing filters:</p>
          <div className="flex flex-wrap justify-center gap-1.5">
            {s.tokens.map((t, i) => (
              <Chip key={i} on onClear={() => s.onTokens(s.tokens.filter((_, j) => j !== i))}>{t.key}: {t.value}</Chip>
            ))}
          </div>
          {s.tokens.some((t) => t.key === "in") && <button type="button" onClick={() => s.onTokens(s.tokens.filter((t) => t.key !== "in"))} className="text-[13px] font-medium text-brand hover:underline">Search all folders</button>}
        </>
      ) : <p className="text-[13px] text-muted-foreground">Check the spelling, or try <span className="font-mono">from:</span> or <span className="font-mono">has:attachment</span>.</p>}
    </div>
  )
}

function PeopleResults(p: Props) {
  const s = p.search!
  if (!s.people.length) return <State icon={Users} title={`No people match ‘${s.text || s.q}’`} />
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="People">
      {s.people.map((c) => (
        <li key={c.email} className="relative">
          <button type="button" onClick={() => s.onPerson(c.email)} className="flex h-12 w-full items-center gap-2.5 ps-[15px] pe-4 text-start hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none">
            <PersonAvatar name={c.name || c.email} email={c.email} size={24} />
            <span className="grid min-w-0"><span className="truncate text-[13px] font-medium"><Hl text={c.name || c.email} q={s.text} /></span><span className="truncate text-xs text-muted-foreground">{c.email}</span></span>
          </button>
          <span className="pointer-events-none absolute inset-x-0 start-4 bottom-0 h-px bg-border" />
        </li>
      ))}
    </ul>
  )
}

function FileResults(p: Props) {
  const s = p.search!
  if (!s.files) return <div role="status" aria-label="Loading">{Array.from({ length: 8 }, (_, i) => <SkeletonRow key={i} mode="full" />)}</div>
  if (!s.files.length) return <State icon={Users} title={`No files match ‘${s.text || s.q}’`} />
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto" aria-label="Files">
      {s.files.map((f) => (
        <li key={f.key} className="relative">
          <button type="button" onClick={() => s.onFile(f)} className="flex h-12 w-full items-center gap-2.5 ps-[15px] pe-4 text-start hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none">
            <span className="flex size-6 items-center justify-center rounded bg-panel font-mono text-[9px] font-semibold text-muted-foreground uppercase">{(f.name.split(".").pop() ?? "").slice(0, 4)}</span>
            <span className="grid min-w-0 flex-1"><span className="truncate text-[13px] font-medium"><Hl text={f.name} q={s.text} /></span><span className="truncate text-xs text-muted-foreground">{[f.from ?? "Files", fileSize(f.size)].filter(Boolean).join(" · ")}</span></span>
            {f.when && <span className="font-mono text-xs text-muted-foreground">{rowTime(f.when)}</span>}
          </button>
          <span className="pointer-events-none absolute inset-x-0 start-4 bottom-0 h-px bg-border" />
        </li>
      ))}
    </ul>
  )
}

function Hl({ text, q }: { text: string; q: string }) {
  return <>{highlight(text, q).map((x, i) => (x.hit ? <mark key={i} className="rounded-[2px] bg-highlight font-semibold text-inherit">{x.t}</mark> : x.t))}</>
}

/**
 * Split tabs (spec §7.2). Only whole tabs are shown: whatever doesn't fit moves into "More ▾",
 * and the active tab always stays visible. Widths come from an invisible measuring row.
 */
function SplitTabs({ tabs, active, onSplit, onSettings }: { tabs: SplitTab[]; active: string; onSplit: (id: string) => void; onSettings: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const measure = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(tabs.length)
  useLayoutEffect(() => {
    const el = box.current, m = measure.current
    if (!el || !m) return
    const calc = () => {
      const widths = [...m.children].map((c) => (c as HTMLElement).offsetWidth)
      const room = el.clientWidth - 16 - 28 // side padding, settings "+"
      const total = widths.reduce((a, b) => a + b, 0)
      if (total <= room) { setFit(tabs.length); return }
      const more = 72 // "More ▾" with its count
      let used = 0, n = 0
      for (const w of widths) { if (used + w > room - more) break; used += w; n++ }
      setFit(Math.max(1, n))
    }
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(el)
    return () => ro.disconnect()
  }, [tabs])
  let shown = tabs.slice(0, fit)
  if (!shown.some((t) => t.id === active)) {
    const a = tabs.find((t) => t.id === active)
    if (a) shown = [...shown.slice(0, Math.max(0, fit - 1)), a]
  }
  const hidden = tabs.filter((t) => !shown.includes(t))
  const tab = (s: SplitTab, on: boolean, measuring = false) => (
    <button key={s.id} type="button" role={measuring ? undefined : "tab"} aria-selected={measuring ? undefined : on} tabIndex={measuring ? -1 : undefined} onClick={() => onSplit(s.id)}
      className={cn("relative flex shrink-0 items-center gap-1.5 px-2.5 text-[13px] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        on ? "font-semibold text-foreground" : "font-medium text-ink-2 hover:text-foreground")}>
      {s.name}
      <span className={cn("font-mono text-xs font-normal tabular-nums", on ? "text-brand" : "text-muted-foreground")}>{s.count}</span>
      {on && <span className="absolute inset-x-2 -bottom-px h-0.5 bg-brand" aria-hidden="true" />}
    </button>
  )
  return (
    <div ref={box} className="relative flex h-9 shrink-0 items-stretch overflow-hidden border-b bg-background px-2">
      <div ref={measure} className="pointer-events-none invisible absolute flex h-9 items-stretch" aria-hidden="true">{tabs.map((t) => tab(t, t.id === active, true))}</div>
      <div className="flex min-w-0 items-stretch" role="tablist" aria-label="Split inbox">
        {shown.map((t) => tab(t, t.id === active))}
      </div>
      {hidden.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex shrink-0 items-center gap-1 px-2.5 text-[13px] font-medium text-ink-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:text-foreground">
              More<span className="font-mono text-xs font-normal text-muted-foreground">{hidden.reduce((a, t) => a + t.count, 0)}</span><ChevronDown className="size-3.5 stroke-[1.5]" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52 rounded-lg">
            {hidden.map((t) => (
              <DropdownMenuItem key={t.id} className="h-8 text-[13px]" onSelect={() => onSplit(t.id)}>
                {t.name}<span className="ms-auto font-mono text-xs text-muted-foreground">{t.count}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Hint label="Split inbox settings">
        <button type="button" aria-label="Split inbox settings" onClick={onSettings} className="my-auto ms-auto inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <Plus className="size-3.5" aria-hidden="true" />
        </button>
      </Hint>
    </div>
  )
}
