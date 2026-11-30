// The two ways to see a folder: a 40px-row list and a thumbnail grid (spec §4, §5).
import {
  Archive, ArrowDown, ArrowUp, AudioLines, Download, FileCode2, FileImage, FileSpreadsheet, FileText, File as FileIcon, Film, FolderInput, Folder as FolderGlyph,
  Info, Mail, MoreHorizontal, Pencil, Presentation, Copy, Star, Trash2, Eye, type LucideIcon,
} from "lucide-react"
import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import { Checkbox } from "@/components/ui/checkbox"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Key, PersonAvatar } from "@/frame/bits"
import type { JmapClient } from "@/jmap"
import { thumbnail } from "@/mail/viewer/thumbs"
import type { FileNode } from "./api"
import { textKind, textPreview } from "./textThumb"
import { formatBytes, formatModified, KIND_LABEL, kindOf, relative, type Kind, type Sort, type SortKey } from "./model"

export type NodeAction = "open" | "preview" | "move" | "star" | "rename" | "copy" | "download" | "email" | "details" | "delete"

const ICON: Record<Kind, LucideIcon> = { folder: FolderGlyph, doc: FileText, sheet: FileSpreadsheet, slide: Presentation, pdf: FileText, image: FileImage, video: Film, audio: AudioLines, archive: Archive, code: FileCode2, other: FileIcon }

/** Flat monochrome glyph, with a 3px tint square per kind (spec §4). Folders are filled. */
export function KindIcon({ kind, size = 20, className }: { kind: Kind; size?: number; className?: string }) {
  const Icon = ICON[kind]
  const tint = kind === "pdf" ? "#B3261E" : kind === "sheet" ? "#1F7A3D" : kind === "doc" ? "#2B5EA8" : kind === "slide" ? "#9A6700" : kind === "image" ? "#7A5C8C" : undefined
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center text-ink-2", className)} style={{ width: size, height: size }} aria-hidden="true">
      <Icon style={{ width: size, height: size }} className={cn("stroke-[1.5]", kind === "folder" && "fill-[#8A8479] stroke-[#8A8479]")} />
      {tint && <span className="absolute -end-0.5 -bottom-0.5 size-[5px] rounded-[1px]" style={{ background: tint }} />}
    </span>
  )
}

/** Real thumbnail (image, or first page of a PDF), loaded when scrolled into view. Falls back to the glyph. */
export function Thumb({ node, client, size, className, eager }: { node: FileNode; client: JmapClient; size: number; className?: string; eager?: boolean }) {
  const kind = kindOf(node)
  const ref = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<string | null | undefined>(undefined)
  const [text, setText] = useState<string | null>(null)
  const tk = textKind(node)
  useEffect(() => {
    setSrc(undefined); setText(null)
    if (tk && node.blobId) {
      let live = true
      const goText = () => { void textPreview(client, node).then((t) => { if (live) { setText(t); setSrc(null) } }) }
      if (eager || typeof IntersectionObserver === "undefined") { goText(); return () => { live = false } }
      const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) { io.disconnect(); goText() } }, { rootMargin: "200px" })
      if (ref.current) io.observe(ref.current)
      return () => { live = false; io.disconnect() }
    }
    if ((kind !== "image" && kind !== "pdf") || !node.blobId) { setSrc(null); return }
    let live = true
    const go = () => { void thumbnail({ blobId: node.blobId!, name: node.name, type: node.mediaType, size: node.size }, client, size).then((u) => { if (live) setSrc(u) }) }
    if (eager || typeof IntersectionObserver === "undefined") { go(); return () => { live = false } }
    const io = new IntersectionObserver((e) => { if (e[0]?.isIntersecting) { io.disconnect(); go() } }, { rootMargin: "200px" })
    if (ref.current) io.observe(ref.current)
    return () => { live = false; io.disconnect() }
  }, [node.blobId, node.name, node.mediaType, node.size, client, kind, size, eager, tk]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div ref={ref} className={cn("flex items-center justify-center overflow-hidden bg-panel", className)} data-thumb={src || text ? "ready" : src === null ? "none" : "loading"}>
      {text ? <pre data-text-thumb className="size-full overflow-hidden bg-card px-2.5 py-2 font-mono text-[8px] leading-[11px] whitespace-pre-wrap break-words text-ink-2">{text}</pre>
        : src ? <img src={src} alt="" draggable={false} className="size-full object-cover object-top" />
        : src === undefined && (kind === "image" || kind === "pdf" || tk) ? <span className="size-full animate-[pulse_1.2s_ease-in-out_infinite] bg-panel-2" aria-hidden="true" />
        : <KindIcon kind={kind} size={Math.min(40, Math.round(size / 4))} />}
    </div>
  )
}

type MenuKit = { Item: typeof DropdownMenuItem; Sep: typeof DropdownMenuSeparator }
const CKit = { Item: ContextMenuItem, Sep: ContextMenuSeparator } as unknown as MenuKit
const DKit = { Item: DropdownMenuItem, Sep: DropdownMenuSeparator } as unknown as MenuKit

function Items({ n, starred, onAction, kit }: { n: FileNode; starred: boolean; onAction: (a: NodeAction, n: FileNode) => void; kit: MenuKit }) {
  const { Item, Sep } = kit
  const folder = n["@type"] === "Directory"
  const i = (a: NodeAction, icon: ReactNode, label: string, keys?: string, variant?: "destructive") => (
    <Item key={a} variant={variant} onSelect={() => onAction(a, n)}>{icon}{label}{keys && <span className="ms-auto"><Key>{keys}</Key></span>}</Item>
  )
  return (
    <>
      {i("open", folder ? <FolderGlyph /> : <Eye />, folder ? "Open" : "Preview", folder ? "↵" : "Space")}
      {!folder && i("download", <Download />, "Download")}
      {!folder && i("email", <Mail />, "Send by email")}
      <Sep />
      {i("star", <Star />, starred ? "Remove star" : "Add star")}
      {i("rename", <Pencil />, "Rename", "F2")}
      {i("move", <FolderInput />, "Move to…", "M")}
      {!folder && i("copy", <Copy />, "Make a copy")}
      {i("details", <Info />, "Details", "I")}
      <Sep />
      {i("delete", <Trash2 />, "Delete", "⌫", "destructive")}
    </>
  )
}

export function NodeMenu({ n, starred, onAction, children }: { n: FileNode; starred: boolean; onAction: (a: NodeAction, n: FileNode) => void; children: ReactNode }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent><Items n={n} starred={starred} onAction={onAction} kit={CKit} /></ContextMenuContent>
    </ContextMenu>
  )
}

function MoreButton({ n, starred, onAction, className }: { n: FileNode; starred: boolean; onAction: (a: NodeAction, n: FileNode) => void; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`More actions for ${n.name}`} onClick={(e) => e.stopPropagation()}
          className={cn("inline-flex size-7 items-center justify-center rounded-md text-ink-2 outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-panel-2 [&_svg]:size-4 [&_svg]:stroke-[1.5]", className)}><MoreHorizontal /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 rounded-lg [&_[role=menuitem]]:h-8 [&_[role=menuitem]]:text-[13px]"><Items n={n} starred={starred} onAction={onAction} kit={DKit} /></DropdownMenuContent>
    </DropdownMenu>
  )
}

export interface ViewProps {
  client: JmapClient
  nodes: FileNode[]
  ownerName: string
  ownerEmail: string
  selected: Set<string>
  cursor: string | null
  renaming: string | null
  starred: Set<string>
  folderInfo: Map<string, { items: number; bytes: number }>
  /** Path text shown in the Location column (search and Recent). */
  locationOf?: (n: FileNode) => string
  dropTarget: string | null
  sort: Sort
  onSort: (k: SortKey) => void
  onSelect: (n: FileNode, mod: { shift: boolean; meta: boolean }) => void
  onSelectAll: (on: boolean) => void
  onOpen: (n: FileNode) => void
  onCursor: (id: string) => void
  onAction: (a: NodeAction, n: FileNode) => void
  onRename: (n: FileNode, name: string) => Promise<string | null>
  onCancelRename: () => void
  onStar: (n: FileNode) => void
  onDragStart: (n: FileNode, e: DragEvent) => void
  onDragOverFolder: (id: string | null) => void
  onDropOnFolder: (id: string, e: DragEvent) => void
  pending: Set<string>
}

export function RenameInput({ n, onRename, onCancel, className }: { n: FileNode; onRename: ViewProps["onRename"]; onCancel: () => void; className?: string }) {
  const [v, setV] = useState(n.name)
  const [err, setErr] = useState<string | null>(null)
  const done = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { const el = ref.current; if (!el) return; el.focus(); const dot = n["@type"] === "File" ? n.name.lastIndexOf(".") : -1; el.setSelectionRange(0, dot > 0 ? dot : n.name.length) }, [n])
  const commit = async () => {
    if (done.current) return
    const name = v.trim()
    if (name === n.name) { done.current = true; onCancel(); return }
    const bad = await onRename(n, name)
    if (bad) { setErr(bad); return }
    done.current = true
  }
  return (
    <span className="relative min-w-0 flex-1">
      <input ref={ref} value={v} aria-label={`Rename ${n.name}`} aria-invalid={err ? true : undefined} onChange={(e) => { setV(e.target.value); setErr(null) }} onBlur={() => void commit()}
        onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") void commit(); else if (e.key === "Escape") { done.current = true; onCancel() } }}
        className={cn("h-7 w-full rounded-md border border-brand bg-card px-1.5 text-[13px] font-medium outline-none ring-2 ring-ring/30", className)} />
      {err && <span role="alert" className="absolute start-0 top-full z-30 mt-0.5 rounded-md border bg-popover px-2 py-1 text-xs text-destructive">{err}</span>}
    </span>
  )
}

const modOf = (e: MouseEvent) => ({ shift: e.shiftKey, meta: e.metaKey || e.ctrlKey })

export function FileList(p: ViewProps) {
  const folders = p.nodes.filter((n) => n["@type"] === "Directory")
  const allOn = p.nodes.length > 0 && p.nodes.every((n) => p.selected.has(n.id))
  const someOn = p.nodes.some((n) => p.selected.has(n.id))
  const head = (k: SortKey, label: string, cls?: string) => (
    <button type="button" onClick={() => p.onSort(k)} aria-label={`Sort by ${label}`}
      className={cn("flex h-full items-center gap-1 text-[11px] font-semibold tracking-[0.06em] uppercase outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", p.sort.key === k ? "text-foreground" : "text-muted-foreground", cls)}>
      {label}{p.sort.key === k && (p.sort.dir === "asc" ? <ArrowUp className="size-3" aria-hidden="true" /> : <ArrowDown className="size-3" aria-hidden="true" />)}
    </button>
  )
  const cols = cn("grid items-center", p.locationOf ? "grid-cols-[32px_minmax(200px,1fr)_160px_150px_110px_90px_36px]" : "grid-cols-[32px_minmax(200px,1fr)_160px_110px_90px_36px]")
  void folders
  return (
    <div role="grid" aria-label="Files" className="min-h-0 flex-1 overflow-auto" data-files-list>
      <div role="row" className={cn(cols, "sticky top-0 z-20 h-8 border-b bg-background ps-4 pe-2")}>
        <span role="columnheader" className="flex items-center"><Checkbox checked={allOn ? true : someOn ? "indeterminate" : false} onCheckedChange={(v) => p.onSelectAll(v === true)} aria-label="Select all" className="size-4 rounded-[4px] border-line-strong bg-card" /></span>
        <span role="columnheader" aria-sort={p.sort.key === "name" ? (p.sort.dir === "asc" ? "ascending" : "descending") : undefined}>{head("name", "Name")}</span>
        <span role="columnheader" className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Owner</span>
        {p.locationOf && <span role="columnheader" className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Location</span>}
        <span role="columnheader" aria-sort={p.sort.key === "modified" ? (p.sort.dir === "asc" ? "ascending" : "descending") : undefined}>{head("modified", "Modified")}</span>
        <span role="columnheader" aria-sort={p.sort.key === "size" ? (p.sort.dir === "asc" ? "ascending" : "descending") : undefined}>{head("size", "Size", "justify-end")}</span>
        <span role="columnheader"><span className="sr-only">Actions</span></span>
      </div>
      {p.nodes.map((n) => {
        const folder = n["@type"] === "Directory"
        const checked = p.selected.has(n.id)
        const isCursor = p.cursor === n.id
        const over = p.dropTarget === n.id
        const starred = p.starred.has(n.id)
        const info = p.folderInfo.get(n.id)
        const busy = p.pending.has(n.id)
        return (
          <NodeMenu key={n.id} n={n} starred={starred} onAction={p.onAction}>
            <div role="row" aria-selected={checked} data-file-row data-node-id={n.id} data-kind={folder ? "folder" : "file"} draggable={p.renaming !== n.id} onDragStart={(e) => p.onDragStart(n, e)}
              onDragOver={folder ? (e) => { if (e.dataTransfer.types.includes("application/x-fllare-files")) { e.preventDefault(); e.stopPropagation(); p.onDragOverFolder(n.id) } } : undefined}
              onDragLeave={folder ? () => p.onDragOverFolder(null) : undefined}
              onDrop={folder ? (e) => { if (e.dataTransfer.types.includes("application/x-fllare-files")) { e.preventDefault(); e.stopPropagation(); p.onDropOnFolder(n.id, e) } } : undefined}
              onMouseDown={() => p.onCursor(n.id)} onClick={(e) => { if (p.renaming === n.id) return; p.onSelect(n, modOf(e)) }} onDoubleClick={() => p.onOpen(n)}
              className={cn(cols, "group/row relative h-10 cursor-default border-b border-border/70 ps-4 pe-2 select-none", checked ? "bg-brand-tint" : "hover:bg-panel", over && "outline-1 -outline-offset-1 outline-dashed outline-brand bg-brand-tint", busy && "opacity-50")}>
              {(checked || isCursor) && <span className={cn("pointer-events-none absolute inset-y-0 start-0 w-[3px]", checked ? "bg-brand" : "bg-brand/60")} aria-hidden="true" />}
              <span role="gridcell" className="flex items-center" onClick={(e) => e.stopPropagation()}>
                <Checkbox checked={checked} onClick={(e) => { e.stopPropagation(); p.onSelect(n, { shift: e.shiftKey, meta: true }) }} aria-label={`Select ${n.name}`} className={cn("size-4 rounded-[4px] border-line-strong bg-card", checked || p.selected.size ? "" : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100")} />
              </span>
              <span role="gridcell" className="flex min-w-0 items-center gap-2.5">
                <KindIcon kind={kindOf(n)} />
                {p.renaming === n.id ? <RenameInput n={n} onRename={p.onRename} onCancel={p.onCancelRename} /> : (
                  <>
                    <span className="files-name min-w-0 truncate text-[13px] font-medium">{n.name}</span>
                    {starred && <Star className="size-3.5 shrink-0 fill-current stroke-[1.5] text-ink-2" aria-label="Starred" />}
                  </>
                )}
              </span>
              <span role="gridcell" className="flex min-w-0 items-center gap-2 text-xs text-ink-2"><PersonAvatar name={p.ownerName} email={p.ownerEmail} size={20} /><span className="truncate">Me</span></span>
              {p.locationOf && <span role="gridcell" className="truncate pe-3 text-xs text-ink-2">{p.locationOf(n)}</span>}
              <span role="gridcell" className="font-mono text-xs text-ink-2" title={n.modified ? new Date(n.modified).toLocaleString() : undefined}>{formatModified(n.modified)}</span>
              <span role="gridcell" className="text-end font-mono text-xs text-ink-2">{folder ? (info ? `${info.items} ${info.items === 1 ? "item" : "items"}` : "—") : formatBytes(n.size)}</span>
              <span role="gridcell" className="flex justify-end"><MoreButton n={n} starred={starred} onAction={p.onAction} className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100" /></span>
            </div>
          </NodeMenu>
        )
      })}
    </div>
  )
}

export function FileGrid(p: ViewProps) {
  return (
    <div role="grid" aria-label="Files" className="min-h-0 flex-1 overflow-auto p-6" data-files-grid>
      <div role="row" className="grid grid-cols-[repeat(auto-fill,minmax(188px,1fr))] gap-3">
        {p.nodes.map((n) => {
          const folder = n["@type"] === "Directory"
          const checked = p.selected.has(n.id)
          const over = p.dropTarget === n.id
          const starred = p.starred.has(n.id)
          const info = p.folderInfo.get(n.id)
          return (
            <NodeMenu key={n.id} n={n} starred={starred} onAction={p.onAction}>
              <div role="gridcell" aria-selected={checked} data-file-row data-node-id={n.id} data-kind={folder ? "folder" : "file"} draggable={p.renaming !== n.id} onDragStart={(e) => p.onDragStart(n, e)}
                onDragOver={folder ? (e) => { if (e.dataTransfer.types.includes("application/x-fllare-files")) { e.preventDefault(); e.stopPropagation(); p.onDragOverFolder(n.id) } } : undefined}
                onDragLeave={folder ? () => p.onDragOverFolder(null) : undefined}
                onDrop={folder ? (e) => { if (e.dataTransfer.types.includes("application/x-fllare-files")) { e.preventDefault(); e.stopPropagation(); p.onDropOnFolder(n.id, e) } } : undefined}
                onMouseDown={() => p.onCursor(n.id)} onClick={(e) => { if (p.renaming !== n.id) p.onSelect(n, modOf(e)) }} onDoubleClick={() => p.onOpen(n)}
                className={cn("group/tile relative flex h-[168px] cursor-default flex-col overflow-hidden rounded-md border bg-background select-none", checked ? "border-brand bg-brand-tint" : "hover:bg-panel", over && "border-dashed border-brand bg-brand-tint", p.cursor === n.id && !checked && "ring-2 ring-brand/50", p.pending.has(n.id) && "opacity-50")}>
                {folder ? (
                  <div className="flex h-[120px] flex-col items-center justify-center gap-1 bg-panel"><KindIcon kind="folder" size={44} /><span className="font-mono text-[11px] text-muted-foreground">{info ? `${info.items} ${info.items === 1 ? "item" : "items"}` : ""}</span></div>
                ) : <Thumb node={n} client={p.client} size={400} className="h-[120px] border-b" />}
                <span className="absolute start-2 top-2" onClick={(e) => e.stopPropagation()}>
                  <Checkbox checked={checked} onClick={(e) => { e.stopPropagation(); p.onSelect(n, { shift: e.shiftKey, meta: true }) }} aria-label={`Select ${n.name}`} className={cn("size-[18px] rounded-[4px] border-line-strong bg-card", checked || p.selected.size ? "" : "opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100")} />
                </span>
                <span className="absolute end-1.5 top-1.5"><MoreButton n={n} starred={starred} onAction={p.onAction} className="bg-background/90 opacity-0 group-hover/tile:opacity-100 focus-visible:opacity-100" /></span>
                <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <KindIcon kind={kindOf(n)} size={16} />
                    {p.renaming === n.id ? <RenameInput n={n} onRename={p.onRename} onCancel={p.onCancelRename} /> : <span className="files-name min-w-0 flex-1 truncate text-[13px] font-medium">{n.name}</span>}
                    {starred && <Star className="size-3 shrink-0 fill-current stroke-[1.5] text-ink-2" aria-label="Starred" />}
                  </span>
                  <span className="truncate ps-[22px] text-[11px] text-muted-foreground">{folder ? "Folder" : `${KIND_LABEL[kindOf(n)]} · ${formatBytes(n.size)}`} · {relative(n.modified)}</span>
                </div>
              </div>
            </NodeMenu>
          )
        })}
      </div>
    </div>
  )
}
