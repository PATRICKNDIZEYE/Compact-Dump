// Global search (spec §10): one field in the top bar, a grouped typeahead, operator tokens,
// and the ⌘K command palette, which is the same dropdown with Actions first.
import { Command as Cmdk } from "cmdk"
import { FileText, History, Image as ImageIcon, Paperclip, Search, X, type LucideIcon } from "lucide-react"
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { CORE, getResponse, type Email, type JmapClient, type Mailbox } from "@/jmap"
import { Eyebrow, Key, Keys, LabelDot, PersonAvatar } from "@/frame/bits"
import { highlight, OPERATORS, parseQuery, recentSearches, rowTime, searchFilter, tokenText, VIEW_LABEL, fileSize, type Token, type TokenKey, type ViewId } from "@/mail/model"
import { displayName } from "@/util"

export interface PaletteAction { id: string; label: string; icon: LucideIcon; keys?: string; words?: string; run: () => void }

export interface SearchHandle { focus: (mode?: "search" | "command") => void }

interface Props {
  client: JmapClient
  people: { name: string; email: string }[]
  boxes: Mailbox[]
  actions: PaletteAction[]
  onSearch: (q: string) => void
  onOpenEmail: (e: Email) => void
  onPerson: (email: string) => void
  onFile: (f: FoundFile) => void
  onLabel: (id: string) => void
  onView: (id: ViewId) => void
  className?: string
  /** Phone: a full-screen search page instead of the top-bar field and dropdown. */
  phone?: boolean
}

export interface FoundFile { key: string; name: string; type: string; size?: number; when?: string; from?: string; emailId?: string; nodeId?: string }

const TRY: { text: string; token?: Token }[] = [
  { text: "from:" }, { text: "has:attachment", token: { key: "has", value: "attachment" } },
  { text: "is:unread", token: { key: "is", value: "unread" } }, { text: "label:" }, { text: "after:" },
]
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? "⌘" : "Ctrl"

const fileIcon = (t: string): LucideIcon => (t.startsWith("image/") ? ImageIcon : t === "application/pdf" || t.startsWith("text/") ? FileText : Paperclip)

function Mark({ text, q }: { text: string; q: string }) {
  return <>{highlight(text, q).map((p, i) => (p.hit ? <mark key={i} className="rounded-[2px] bg-highlight font-semibold text-foreground">{p.t}</mark> : <span key={i}>{p.t}</span>))}</>
}

function Group({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <Cmdk.Group heading={heading} className="px-1.5 pb-1 [&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:h-7 [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:uppercase">
      {children}
    </Cmdk.Group>
  )
}

const itemCls = "flex cursor-default items-center gap-2.5 rounded-md px-2 text-[13px] text-foreground outline-none select-none data-[selected=true]:bg-panel [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.5] [&_svg]:text-muted-foreground"

export const GlobalSearch = forwardRef<SearchHandle, Props>(function GlobalSearch(p, ref) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<"search" | "command">("search")
  const [text, setText] = useState("")
  const [tokens, setTokens] = useState<Token[]>([])
  const [msgs, setMsgs] = useState<Email[] | null>(null)
  const [files, setFiles] = useState<FoundFile[]>([])
  const [nodes, setNodes] = useState<FoundFile[] | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const wrap = useRef<HTMLDivElement>(null)

  useImperativeHandle(ref, () => ({
    focus: (m = "search") => { if (m === "command") { setText(""); setTokens([]) } setMode(m); setOpen(true); input.current?.focus() },
  }))
  // The phone page mounts its field when it opens, so focus once it exists.
  useEffect(() => { if (open && p.phone) input.current?.focus() }, [open, p.phone])
  useEffect(() => {
    if (!(open && p.phone)) return
    document.body.style.overflow = "hidden"
    return () => { document.body.style.overflow = "" }
  }, [open, p.phone])

  const q = text.trim()
  const full = [...tokens.map(tokenText), q].filter(Boolean).join(" ")
  const hasQuery = Boolean(full)

  // Messages and email attachments: debounced server search.
  useEffect(() => {
    if (!open || !hasQuery || mode === "command" && !q) { setMsgs(null); setFiles([]); return }
    const t = setTimeout(() => {
      const { tokens: tk, text: tx } = parseQuery(full)
      const filter = searchFilter(tx, tk, p.boxes)
      p.client.query(filter, { limit: 4, props: ["from", "subject", "receivedAt", "threadId", "mailboxIds", "keywords", "preview"] }).then((r) => setMsgs(r.emails)).catch(() => setMsgs([]))
      if (tx) {
        p.client.query({ operator: "AND", conditions: [{ text: tx }, { hasAttachment: true }] }, { limit: 8, collapse: false, props: ["from", "receivedAt", "attachments"] })
          .then((r) => {
            const out: FoundFile[] = []
            for (const e of r.emails) for (const a of e.attachments ?? []) {
              if (a.disposition === "inline" && a.cid) continue
              out.push({ key: `${e.id}-${a.blobId}`, name: a.name || "Attachment", type: a.type || "", size: a.size, when: e.receivedAt, from: displayName(e.from), emailId: e.id })
            }
            const low = tx.toLowerCase()
            setFiles(out.sort((a, b) => Number(b.name.toLowerCase().includes(low)) - Number(a.name.toLowerCase().includes(low))))
          }).catch(() => setFiles([]))
      } else setFiles([])
    }, 160)
    return () => clearTimeout(t)
  }, [full, open, mode]) // eslint-disable-line react-hooks/exhaustive-deps

  // Files app nodes: fetched once per open, matched by name on the client.
  useEffect(() => {
    if (!open || nodes) return
    p.client.call([["FileNode/get", { accountId: p.client.accountId, ids: null, properties: ["name", "@type", "size", "modified", "mediaType"] }, "f"]], [CORE, "urn:ietf:params:jmap:filenode"])
      .then((r) => setNodes(getResponse<{ list: { id: string; name: string; "@type": string; size?: number; modified?: string; mediaType?: string }[] }>(r, "f").list
        .filter((n) => n["@type"] === "File").map((n) => ({ key: `n-${n.id}`, name: n.name, type: n.mediaType || "", size: n.size, when: n.modified, nodeId: n.id }))))
      .catch(() => setNodes([]))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const low = q.toLowerCase()
  const people = useMemo(() => (q ? p.people.filter((c) => c.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(low)) || c.name.toLowerCase().startsWith(low) || c.email.toLowerCase().startsWith(low)) : []), [p.people, q, low])
  const actions = useMemo(() => {
    if (mode === "command") return q ? p.actions.filter((a) => `${a.label} ${a.words ?? ""}`.toLowerCase().includes(low)) : p.actions
    return q.length > 1 ? p.actions.filter((a) => a.label.toLowerCase().split(/\s+/).some((w) => w.startsWith(low))) : []
  }, [mode, q, low, p.actions])
  const labelHits = q ? p.boxes.filter((b) => !b.role && b.name.toLowerCase().includes(low)) : []
  const viewHits = q ? (Object.keys(VIEW_LABEL) as ViewId[]).filter((v) => VIEW_LABEL[v].toLowerCase().includes(low)) : []
  const nodeHits = q && nodes ? nodes.filter((n) => n.name.toLowerCase().includes(low)) : []
  const allFiles = [...nodeHits, ...files]

  const close = () => { setOpen(false); setMode("search"); input.current?.blur(); if (p.phone) { setText(""); setTokens([]) } }
  const reset = () => { setText(""); setTokens([]) }
  const run = (fn: () => void) => { close(); fn() }
  const submit = (query = full) => {
    if (!query.trim()) return
    recentSearches.add(query.trim())
    run(() => p.onSearch(query.trim()))
  }

  const onChange = (v: string) => {
    // "from:megan " → token chip as soon as the value is complete.
    const m = v.match(/(?:^|\s)(\w+):("[^"]+"|\S+)\s$/)
    if (m && OPERATORS.includes(m[1]!.toLowerCase() as TokenKey)) {
      setTokens((t) => [...t, { key: m[1]!.toLowerCase() as TokenKey, value: m[2]!.replace(/"/g, "") }])
      setText(v.slice(0, m.index).trimEnd() ? `${v.slice(0, m.index).trim()} ` : "")
      return
    }
    setText(v)
    if (!open) setOpen(true)
  }

  const recent = recentSearches.get()
  const empty = !hasQuery && mode === "search"
  const tokenLabel = (t: Token) => {
    if (t.key === "from" || t.key === "to") { const c = p.people.find((x) => x.email.toLowerCase() === t.value.toLowerCase()); return `${t.key === "from" ? "From" : "To"}: ${c?.name || t.value}` }
    return `${t.key[0]!.toUpperCase()}${t.key.slice(1)}: ${t.value}`
  }

  return (
    <div ref={wrap} className={cn("relative", p.className, p.phone && (open ? "fixed inset-0 z-[60] flex flex-col bg-background pt-[env(safe-area-inset-top)]" : "hidden"))}
      role={p.phone ? "search" : undefined} aria-label={p.phone ? "Search" : undefined}
      onBlur={(e) => { if (!p.phone && !wrap.current?.contains(e.relatedTarget as Node)) { setOpen(false); setMode("search") } }}>
      <Cmdk shouldFilter={false} loop label="Search and commands" className={p.phone ? "flex min-h-0 flex-1 flex-col" : undefined}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (hasQuery) reset(); else close() }
          else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit() }
          else if (e.key === "Backspace" && !text && tokens.length) { e.preventDefault(); setTokens((t) => t.slice(0, -1)) }
        }}>
        <div className={cn(
          "flex items-center gap-2 bg-panel px-2.5 transition-[width,background-color] duration-[160ms] ease-out",
          p.phone ? "m-2 h-11 min-w-0 rounded-lg bg-card ring-2 ring-ring" : "h-8 rounded-md",
          !p.phone && (open ? "w-[640px] max-w-full bg-card ring-2 ring-ring" : "w-[560px] max-w-full"),
        )} onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); input.current?.focus() } }}>
          <Search className="size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
          {tokens.map((t, i) => (
            <span key={i} className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-[4px] bg-panel-2 ps-1.5 pe-0.5 text-xs text-foreground">
              {tokenLabel(t)}
              <button type="button" aria-label={`Remove ${tokenLabel(t)}`} className="inline-flex size-4 items-center justify-center rounded-[3px] text-muted-foreground hover:bg-background hover:text-foreground"
                onMouseDown={(e) => e.preventDefault()} onClick={() => setTokens((x) => x.filter((_, j) => j !== i))}><X className="size-3" aria-hidden="true" /></button>
            </span>
          ))}
          <Cmdk.Input
            ref={input}
            value={text}
            onValueChange={onChange}
            onFocus={() => setOpen(true)}
            placeholder={mode === "command" ? "Type a command or search…" : tokens.length ? "" : "Search mail, people, files…"}
            aria-label="Search mail, people and files"
            className={cn("h-full min-w-0 flex-1 rounded-none border-0 bg-transparent p-0 text-[13px] text-foreground outline-none placeholder:text-muted-foreground", p.phone && "text-base")}
          />
          {hasQuery ? (
            <button type="button" aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={reset} className="inline-flex size-5 pointer-coarse:size-11 items-center justify-center rounded text-muted-foreground hover:bg-panel-2 hover:text-foreground"><X className="size-3.5" aria-hidden="true" /></button>
          ) : !p.phone && <Key>{MOD}K</Key>}
          {p.phone && <button type="button" onClick={close} className="-me-1 h-11 shrink-0 rounded-md px-2 text-[15px] font-medium text-brand outline-none focus-visible:ring-2 focus-visible:ring-ring">Cancel</button>}
        </div>

        {(
          <div className={cn(p.phone ? "flex min-h-0 flex-1 flex-col border-t bg-background pb-[env(safe-area-inset-bottom)] text-foreground" : "absolute top-[calc(100%+6px)] left-1/2 z-50 flex max-h-[520px] w-[640px] max-w-[calc(100vw-24px)] -translate-x-1/2 flex-col overflow-hidden rounded-lg border bg-card text-foreground", !open && "hidden")}
            data-open={open || undefined}
            onMouseDown={(e) => { if (!(e.target as HTMLElement).closest("input")) e.preventDefault() }}>
            {empty && (
              <div className="px-3.5 pt-1 pb-2">
                    <Eyebrow>Try</Eyebrow>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {TRY.map((t) => (
                        <button key={t.text} type="button" className="h-6 pointer-coarse:h-11 pointer-coarse:px-3 rounded-[4px] border bg-background px-2 font-mono text-xs text-ink-2 hover:bg-panel"
                          onClick={() => { if (t.token) setTokens((x) => [...x, t.token!]); else setText((s) => `${s}${s && !s.endsWith(" ") ? " " : ""}${t.text}`); input.current?.focus() }}>
                          {t.text}
                        </button>
                      ))}
                    </div>
                  </div>
            )}
            <Cmdk.List className="min-h-0 flex-1 overflow-y-auto py-1.5 pointer-coarse:[&_[cmdk-item]]:min-h-11 pointer-coarse:[&_button]:min-h-11 [&_[cmdk-list-sizer]]:flex [&_[cmdk-list-sizer]]:flex-col">
              {empty && (
                <>
                  {recent.length > 0 && (
                    <Group heading="Recent">
                      {recent.map((r) => (
                        <Cmdk.Item key={r} value={`recent ${r}`} onSelect={() => submit(r)} className={cn(itemCls, "h-9")}>
                          <History aria-hidden="true" /><span className="truncate">{r}</span>
                        </Cmdk.Item>
                      ))}
                    </Group>
                  )}
                </>
              )}

              {hasQuery && mode === "search" && (
                <Group heading="Search">
                  <Cmdk.Item value="search-all" onSelect={() => submit()} className={cn(itemCls, "h-9")}>
                    <Search aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">Search all mail for <span className="font-semibold">“{full}”</span></span>
                    <Key>↵</Key>
                  </Cmdk.Item>
                </Group>
              )}

              {actions.length > 0 && (
                <Group heading="Actions">
                  {(mode === "command" ? actions : actions.slice(0, 4)).map((a) => (
                    <Cmdk.Item key={a.id} value={`action ${a.id}`} onSelect={() => run(a.run)} className={cn(itemCls, "h-9")}>
                      <a.icon aria-hidden="true" /><span className="min-w-0 flex-1 truncate">{a.label}</span>
                      {a.keys && <Keys keys={a.keys} />}
                    </Cmdk.Item>
                  ))}
                </Group>
              )}

              {people.length > 0 && (
                <Group heading="People">
                  {people.slice(0, 4).map((c) => (
                    <Cmdk.Item key={c.email} value={`person ${c.email}`} onSelect={() => run(() => p.onPerson(c.email))} className={cn(itemCls, "h-10")}>
                      <PersonAvatar name={c.name || c.email} email={c.email} size={24} />
                      <span className="truncate font-medium"><Mark text={c.name || c.email} q={q} /></span>
                      {c.name && <span className="truncate text-xs text-muted-foreground">{c.email}</span>}
                    </Cmdk.Item>
                  ))}
                  {people.length > 4 && <SeeAll id="people" inset="avatar" n={people.length} onSelect={() => submit()} />}
                </Group>
              )}

              {msgs && msgs.length > 0 && (
                <Group heading="Messages">
                  {msgs.map((m) => (
                    <Cmdk.Item key={m.id} value={`msg ${m.id}`} onSelect={() => run(() => p.onOpenEmail(m))} className={cn(itemCls, "h-12 flex-col items-start justify-center gap-0.5")}>
                      <span className="w-full truncate font-medium"><Mark text={m.subject || "(no subject)"} q={q} /></span>
                      <span className="w-full truncate text-xs text-muted-foreground">{displayName(m.from)} · <span className="font-mono">{rowTime(m.receivedAt)}</span></span>
                    </Cmdk.Item>
                  ))}
                  {msgs.length >= 4 && <SeeAll id="msgs" inset="none" onSelect={() => submit()} />}
                </Group>
              )}

              {allFiles.length > 0 && (
                <Group heading="Files">
                  {allFiles.slice(0, 4).map((f) => {
                    const Icon = fileIcon(f.type)
                    return (
                      <Cmdk.Item key={f.key} value={`file ${f.key}`} onSelect={() => run(() => p.onFile(f))} className={cn(itemCls, "h-10")}>
                        <Icon aria-hidden="true" />
                        <span className="min-w-0 truncate"><Mark text={f.name} q={q} /></span>
                        <span className="ms-auto shrink-0 truncate text-xs text-muted-foreground">
                          {[fileSize(f.size), f.from ?? (f.nodeId ? "Files" : ""), f.when ? rowTime(f.when) : ""].filter(Boolean).join(" · ")}
                        </span>
                      </Cmdk.Item>
                    )
                  })}
                  {allFiles.length > 4 && <SeeAll id="files" inset="icon" n={allFiles.length} onSelect={() => submit()} />}
                </Group>
              )}

              {(labelHits.length > 0 || viewHits.length > 0) && (
                <Group heading="Labels and views">
                  {labelHits.slice(0, 4).map((b) => (
                    <Cmdk.Item key={b.id} value={`label ${b.id}`} onSelect={() => run(() => p.onLabel(b.id))} className={cn(itemCls, "h-9")}>
                      <span className="flex size-4 items-center justify-center"><LabelDot name={b.name} /></span><Mark text={b.name} q={q} />
                    </Cmdk.Item>
                  ))}
                  {viewHits.slice(0, 4).map((v) => (
                    <Cmdk.Item key={v} value={`view ${v}`} onSelect={() => run(() => p.onView(v))} className={cn(itemCls, "h-9")}>
                      <Search aria-hidden="true" /><Mark text={VIEW_LABEL[v]} q={q} />
                    </Cmdk.Item>
                  ))}
                </Group>
              )}

              {hasQuery && mode === "command" && (
                <Group heading="Search">
                  <Cmdk.Item value="search-all" onSelect={() => submit()} className={cn(itemCls, "h-9")}>
                    <Search aria-hidden="true" /><span className="truncate">Search all mail for “{full}”</span>
                  </Cmdk.Item>
                </Group>
              )}
            </Cmdk.List>
            <div className="flex h-8 shrink-0 items-center gap-4 border-t bg-panel px-3 text-xs text-muted-foreground pointer-coarse:hidden">
              <span className="flex items-center gap-1"><Key>↑</Key><Key>↓</Key> navigate</span>
              <span className="flex items-center gap-1"><Key>↵</Key> open</span>
              <span className="flex items-center gap-1"><Key>{MOD}↵</Key> see all results</span>
              <span className="ms-auto flex items-center gap-1"><Key>esc</Key> close</span>
            </div>
          </div>
        )}
      </Cmdk>
    </div>
  )
})

/** "See all" aligned with the text column of its group: after a 24px avatar, a 16px icon, or flush. */
function SeeAll({ id, n, onSelect, inset }: { id: string; n?: number; onSelect: () => void; inset: "avatar" | "icon" | "none" }) {
  return (
    <Cmdk.Item value={`see-all-${id}`} onSelect={onSelect} className={cn(itemCls, "h-8 text-xs font-medium text-brand data-[selected=true]:bg-panel", inset === "avatar" ? "ps-[42px]" : inset === "icon" ? "ps-[34px]" : "ps-2")}>
      See all{n ? ` ${n}` : ""}
    </Cmdk.Item>
  )
}
