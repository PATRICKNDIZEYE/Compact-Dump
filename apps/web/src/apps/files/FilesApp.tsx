// Files (UI v2, phase 4). Spec: Fllare_Design/research_v2/files/SPEC.md.
// JMAP FileNode over Stalwart 1.2.1. What is real here, and what is left out on purpose:
// - Sharing: FileNode has `shareWith`, but Stalwart does not let a user look up another principal
//   ("directory queries disabled"), so a share can't be addressed and there is no web link template
//   (webUrlTemplate is null). So there is no share dialog and no "Copy link"; "Send by email" attaches the file.
// - Trash: the server has no trash (webTrashUrl is null). Delete is delayed 6 s with Undo, then permanent.
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Download, FolderInput, FolderPlus, Info, LayoutGrid, List, Mail, Search, Star, Trash2, Upload, X } from "lucide-react"
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react"

import { cn } from "@/lib/utils"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { IconBtn } from "@/frame/bits"
import type { Attachment, JmapClient } from "@/jmap"
import { syncedPrefs, usePref } from "@/mail/model"
import { copyNode, deleteNodes, downloadNode, getQuota, listAll, moveNodes, renameNode, validateName, createFolder, type FileNode, type Quota } from "./api"
import { FileGrid, FileList, KindIcon, type NodeAction } from "./FileViews"
import { NewMenu, PhoneRows, useIsCompact, useIsPhone } from "./PhoneFiles"
import { DetailsPanel, FilesNav, MovePicker, NameDialog, type Place } from "./FilesPanels"
import { FILTER_KINDS, formatBytes, folderStats, inModified, isInside, KIND_LABEL, kindOf, MODIFIED_LABEL, pathTo, sortNodes, type Kind, type Modified, type Sort, type SortKey } from "./model"
import { collectDropped, fromPicker, UploadTray, useUploads } from "./uploads"

const AttachmentViewer = lazy(() => import("@/mail/viewer/AttachmentViewer"))

export interface AppProps {
  client: JmapClient
  showMenu?: boolean
  onMenu?: () => void
  onCompose?: (to: string) => void
  notify?: (text: string, undo?: () => void) => void
  /** Open the composer with a subject and attachments (Send by email). */
  onComposeWith?: (init: { subject?: string; attachments?: { blobId: string; name: string; type: string; size: number }[] }) => void
}

type Loc = { place: Place; folder: string | null }
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))
const PLACE_TITLE: Record<Place, string> = { files: "My files", recent: "Recent", starred: "Starred" }
const UNDO_MS = 6000

export function FilesApp({ client, notify: toast, onComposeWith }: AppProps) {
  const phone = useIsPhone()
  const compact = useIsCompact()
  const notify = useCallback((t: string, undo?: () => void) => toast?.(t, undo), [toast])
  const me = client.session.username
  const [nodes, setNodes] = useState<FileNode[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [quota, setQuota] = useState<Quota | null>(null)
  const [hist, setHist] = useState<{ stack: Loc[]; i: number }>({ stack: [{ place: "files", folder: null }], i: 0 })
  const loc = hist.stack[hist.i]!
  const [q, setQ] = useState("")
  const [kinds, setKinds] = useState<Kind[]>([])
  const [mod, setMod] = useState<Modified>("any")
  const [view, setView] = usePref<"list" | "grid">("files.view", "list")
  const [sort, setSort] = usePref<Sort>("files.sort", { key: "name", dir: "asc" })
  const [detailsOpen, setDetailsOpen] = usePref<boolean>("files.details", false)
  const [starList, setStarList] = usePref<string[]>("files.starred", [])
  const starred = useMemo(() => new Set(starList), [starList])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [cursor, setCursor] = useState<string | null>(null)
  const anchor = useRef<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [rootOver, setRootOver] = useState(false)
  const [windowDrag, setWindowDrag] = useState(false)
  const [newFolder, setNewFolder] = useState(false)
  const [moving, setMoving] = useState<FileNode[] | null>(null)
  const [viewer, setViewer] = useState<{ files: Attachment[]; index: number } | null>(null)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [confirm, setConfirm] = useState<FileNode[] | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const dirInput = useRef<HTMLInputElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const nodesRef = useRef<FileNode[]>([])
  nodesRef.current = nodes ?? []
  const pendingDeletes = useRef(new Map<string, { timer: ReturnType<typeof setTimeout>; nodes: FileNode[] }>())

  useEffect(() => { void syncedPrefs.load().catch(() => undefined) }, []) // view, sort and stars come from the account
  const load = useCallback(async () => {
    setError(null)
    try { setNodes(await listAll(client)) } catch (e) { setError(msg(e)) }
    void getQuota(client).then(setQuota)
  }, [client])
  useEffect(() => { void load() }, [load])

  const addNode = useCallback((n: FileNode) => setNodes((l) => (l && !l.some((x) => x.id === n.id) ? [...l, n] : l)), [])
  const uploadHooks = useMemo(() => ({ onNode: addNode, onDone: (c: number) => { notify(`${c} ${c === 1 ? "file" : "files"} uploaded`); void getQuota(client).then(setQuota) } }), [addNode, notify, client])
  const uploads = useUploads(client, () => nodesRef.current, quota, uploadHooks)

  // Leaving the app commits deletes that are still waiting out their undo window.
  useEffect(() => () => { for (const p of pendingDeletes.current.values()) { clearTimeout(p.timer); void deleteNodes(client, p.nodes) } }, [client])

  const live = useMemo(() => (nodes ?? []).filter((n) => !hidden.has(n.id)), [nodes, hidden])
  const byId = useMemo(() => new Map(live.map((n) => [n.id, n])), [live])
  const info = useMemo(() => folderStats(live), [live])
  const folder = loc.folder ? byId.get(loc.folder) ?? null : null
  const searching = q.trim() !== "" || kinds.length > 0 || mod !== "any"
  const filtersOn = kinds.length > 0 || mod !== "any"

  const shown = useMemo(() => {
    let l: FileNode[]
    if (searching) l = live
    else if (loc.place === "recent") l = live.filter((n) => n["@type"] === "File")
    else if (loc.place === "starred") l = live.filter((n) => starred.has(n.id))
    else l = live.filter((n) => n.parentId === loc.folder)
    const needle = q.trim().toLowerCase()
    l = l.filter((n) => (!needle || n.name.toLowerCase().includes(needle)) && (!kinds.length || kinds.includes(kindOf(n))) && inModified(n.modified, mod))
    if (!searching && loc.place === "recent") return sortNodes(l, { key: "modified", dir: "desc" }).sort((a, b) => (b.modified ?? "").localeCompare(a.modified ?? "")).slice(0, 60)
    return sortNodes(l, sort)
  }, [live, searching, loc, q, kinds, mod, starred, sort])
  const showLocation = searching || loc.place !== "files"
  const locationOf = (n: FileNode) => ["My files", ...pathTo(byId, n.parentId).map((f) => f.name)].join(" / ")
  const selNodes = shown.filter((n) => selected.has(n.id))
  const loading = nodes === null && !error

  /* ---------------- navigation ---------------- */

  const go = useCallback((next: Loc) => {
    setHist((h) => { const same = JSON.stringify(h.stack[h.i]) === JSON.stringify(next); return same ? h : { stack: [...h.stack.slice(0, h.i + 1), next], i: h.i + 1 } })
    setSelected(new Set()); setCursor(null); setRenaming(null); setQ(""); setKinds([]); setMod("any")
  }, [])
  const openFolder = (id: string | null) => go({ place: "files", folder: id })
  const goPlace = (p: Place) => go({ place: p, folder: null })

  /* ---------------- actions ---------------- */

  const star = (n: FileNode) => setStarList(starred.has(n.id) ? starList.filter((x) => x !== n.id) : [...starList, n.id])

  const preview = (n: FileNode) => {
    const files = shown.filter((x) => x["@type"] === "File" && x.blobId)
    const list: Attachment[] = files.map((x) => ({ blobId: x.blobId!, name: x.name, type: x.mediaType, size: x.size }))
    const index = files.findIndex((x) => x.id === n.id)
    if (index >= 0) setViewer({ files: list, index })
  }
  const open = (n: FileNode) => (n["@type"] === "Directory" ? openFolder(n.id) : preview(n))

  const download = (n: FileNode) => { downloadNode(client, n).catch((e) => notify(`Couldn’t download: ${msg(e)}`)) }
  const email = (n: FileNode) => {
    if (!onComposeWith || !n.blobId) return
    onComposeWith({ subject: n.name, attachments: [{ blobId: n.blobId, name: n.name, type: n.mediaType ?? "application/octet-stream", size: n.size ?? 0 }] })
  }

  const rename = async (n: FileNode, name: string): Promise<string | null> => {
    const bad = validateName(name)
    if (bad) return bad
    if (nodesRef.current.some((x) => x.parentId === n.parentId && x.id !== n.id && x.name === name)) return `“${name}” already exists in this folder.`
    try {
      await renameNode(client, n.id, name)
      setNodes((l) => l?.map((x) => (x.id === n.id ? { ...x, name } : x)) ?? l)
      setRenaming(null)
      notify(`Renamed to “${name}”`, () => { void renameNode(client, n.id, n.name).then(() => setNodes((l) => l?.map((x) => (x.id === n.id ? { ...x, name: n.name } : x)) ?? l)) })
      return null
    } catch (e) { return msg(e) }
  }

  const doMove = async (items: FileNode[], parentId: string | null) => {
    const movable = items.filter((n) => n.parentId !== parentId && !(n["@type"] === "Directory" && isInside(byId, parentId, n.id)))
    if (!movable.length) return
    const before = new Map(movable.map((n) => [n.id, n.parentId]))
    const failed = await moveNodes(client, movable.map((n) => n.id), parentId)
    const ok = movable.filter((n) => !failed[n.id])
    setNodes((l) => l?.map((x) => (ok.some((n) => n.id === x.id) ? { ...x, parentId } : x)) ?? l)
    setSelected(new Set())
    const dest = parentId ? byId.get(parentId)?.name ?? "folder" : "My files"
    const bad = Object.values(failed)[0]
    if (bad) notify(`Couldn’t move everything: ${bad}`)
    if (ok.length) {
      notify(ok.length === 1 ? `Moved “${ok[0]!.name}” to ${dest}` : `Moved ${ok.length} items to ${dest}`, () => {
        const groups = new Map<string | null, string[]>()
        for (const n of ok) groups.set(before.get(n.id) ?? null, [...(groups.get(before.get(n.id) ?? null) ?? []), n.id])
        void Promise.all([...groups].map(([p, ids]) => moveNodes(client, ids, p))).then(() => load())
      })
    }
  }

  const doDelete = (items: FileNode[]) => {
    const ids = new Set<string>()
    const collect = (n: FileNode) => { ids.add(n.id); for (const c of nodesRef.current.filter((x) => x.parentId === n.id)) collect(c) }
    items.forEach(collect)
    setHidden((h) => new Set([...h, ...ids])); setSelected(new Set()); setCursor(null)
    const key = `${Date.now()}`
    const timer = setTimeout(() => {
      pendingDeletes.current.delete(key)
      deleteNodes(client, items).then(() => { setNodes((l) => l?.filter((x) => !ids.has(x.id)) ?? l); setHidden((h) => { const n = new Set(h); ids.forEach((i) => n.delete(i)); return n }); void getQuota(client).then(setQuota) })
        .catch((e) => { setHidden((h) => { const n = new Set(h); ids.forEach((i) => n.delete(i)); return n }); notify(`Couldn’t delete: ${msg(e)}`) })
    }, UNDO_MS + 500)
    pendingDeletes.current.set(key, { timer, nodes: items })
    notify(items.length === 1 ? `Deleted “${items[0]!.name}”` : `Deleted ${items.length} items`, () => {
      clearTimeout(timer); pendingDeletes.current.delete(key)
      setHidden((h) => { const n = new Set(h); ids.forEach((i) => n.delete(i)); return n })
    })
  }

  const act = (a: NodeAction, n: FileNode) => {
    const targets = selected.has(n.id) && selNodes.length > 1 ? selNodes : [n]
    if (a === "open" || a === "preview") open(n)
    else if (a === "download") targets.filter((x) => x["@type"] === "File").forEach(download)
    else if (a === "email") email(n)
    else if (a === "star") targets.forEach(star)
    else if (a === "rename") { setSelected(new Set([n.id])); setRenaming(n.id) }
    else if (a === "move") setMoving(targets)
    else if (a === "copy") copyNode(client, n).then((c) => { addNode(c); notify(`Copied as “${c.name}”`) }).catch((e) => notify(`Couldn’t copy: ${msg(e)}`))
    else if (a === "details") { setSelected(new Set([n.id])); setDetailsOpen(true) }
    else if (a === "delete") doDelete(targets)
  }

  const createNewFolder = async (name: string) => {
    const id = await createFolder(client, loc.place === "files" ? loc.folder : null, name)
    addNode({ id, parentId: loc.place === "files" ? loc.folder : null, "@type": "Directory", name, modified: new Date().toISOString() })
    setNewFolder(false); setSelected(new Set([id])); setCursor(id)
    notify(`Folder “${name}” created`)
  }

  /* ---------------- selection ---------------- */

  const select = (n: FileNode, m: { shift: boolean; meta: boolean }) => {
    setCursor(n.id)
    setSelected((cur) => {
      if (m.shift && anchor.current) {
        const ids = shown.map((x) => x.id)
        const [a, b] = [ids.indexOf(anchor.current), ids.indexOf(n.id)].sort((x, y) => x - y) as [number, number]
        return new Set(a < 0 ? [n.id] : ids.slice(a, b + 1))
      }
      if (m.meta) { const next = new Set(cur); if (next.has(n.id)) next.delete(n.id); else next.add(n.id); return next }
      return new Set([n.id])
    })
    if (!m.shift) anchor.current = n.id
  }

  /* ---------------- drag and drop ---------------- */

  const dragStart = (n: FileNode, e: DragEvent) => {
    const ids = selected.has(n.id) ? [...selected] : [n.id]
    if (!selected.has(n.id)) setSelected(new Set([n.id]))
    e.dataTransfer.setData("application/x-fllare-files", ids.join(","))
    e.dataTransfer.effectAllowed = "move"
    const ghost = document.createElement("div")
    ghost.textContent = ids.length === 1 ? n.name : `${ids.length} files`
    ghost.className = "fixed -top-20 rounded-md bg-panel-2 px-2.5 py-1 text-[13px] text-foreground border"
    document.body.appendChild(ghost); e.dataTransfer.setDragImage(ghost, 10, 10); setTimeout(() => ghost.remove(), 0)
  }
  const dropOnFolder = (id: string | null, e: DragEvent) => {
    setDropTarget(null); setRootOver(false)
    const ids = e.dataTransfer.getData("application/x-fllare-files").split(",").filter(Boolean)
    const items = ids.map((i) => byId.get(i)).filter((x): x is FileNode => !!x)
    if (items.length) void doMove(items, id).catch((err) => notify(`Couldn’t move: ${msg(err)}`))
  }
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files")
  const uploadParent = loc.place === "files" ? loc.folder : null
  const uploadDest = uploadParent ? byId.get(uploadParent)?.name ?? "this folder" : "My files"

  const onDragEnter = (e: DragEvent) => { if (hasFiles(e)) { dragDepth.current++; setWindowDrag(true) } }
  const onDragLeave = (e: DragEvent) => { if (hasFiles(e) && --dragDepth.current <= 0) { dragDepth.current = 0; setWindowDrag(false) } }
  const onDrop = async (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault(); dragDepth.current = 0; setWindowDrag(false)
    const items = await collectDropped(e.dataTransfer)
    if (items.length) uploads.add(items, uploadParent)
  }

  /* ---------------- keyboard ---------------- */

  useEffect(() => {
    if (newFolder || moving || viewer || confirm) return
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.matches("input, textarea, select, [contenteditable=true]") || document.querySelector("[role=dialog], [role=alertdialog], [role=menu]") || e.altKey) return
      const ids = shown.map((n) => n.id)
      const i = cursor ? ids.indexOf(cursor) : -1
      const step = (d: number) => { e.preventDefault(); const id = ids[Math.max(0, Math.min(ids.length - 1, i + d))]; if (id) { setCursor(id); setSelected(new Set([id])); anchor.current = id } }
      const cols = (() => { if (view !== "grid") return 1; const tiles = [...document.querySelectorAll<HTMLElement>("[data-files-grid] [data-file-row]")]; const top = tiles[0]?.offsetTop; return Math.max(1, tiles.filter((x) => x.offsetTop === top).length) })()
      const cur = cursor ? byId.get(cursor) : undefined
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") { e.preventDefault(); setSelected(new Set(ids)) }
      else if (e.metaKey || e.ctrlKey) return
      else if (e.key === "ArrowDown") step(cols)
      else if (e.key === "ArrowUp") step(-cols)
      else if (e.key === "ArrowRight" && view === "grid") step(1)
      else if (e.key === "ArrowLeft" && view === "grid") step(-1)
      else if (e.key === "Enter" && cur && !t.closest("button, a")) open(cur)
      else if (e.key === " " && cur && cur["@type"] === "File" && !t.closest("button, a")) { e.preventDefault(); preview(cur) }
      else if (e.key === "F2" && cur) { e.preventDefault(); setRenaming(cur.id) }
      else if ((e.key === "Delete" || e.key === "Backspace") && selNodes.length) { e.preventDefault(); doDelete(selNodes) }
      else if (e.key.toLowerCase() === "m" && selNodes.length) setMoving(selNodes)
      else if (e.key.toLowerCase() === "i") setDetailsOpen(!detailsOpen)
      else if (e.key.toLowerCase() === "v") setView(view === "list" ? "grid" : "list")
      else if (e.key === "Escape") { if (selected.size) setSelected(new Set()) }
      else if (e.key === "Backspace" && loc.folder) openFolder(folder?.parentId ?? null)
    }
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  })

  /* ---------------- render ---------------- */

  const trail = pathTo(byId, loc.place === "files" ? loc.folder : null)
  const crumbDrop = (id: string | null) => ({
    onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes("application/x-fllare-files")) { e.preventDefault(); setDropTarget(id ?? "root") } },
    onDragLeave: () => setDropTarget(null),
    onDrop: (e: DragEvent) => { if (e.dataTransfer.types.includes("application/x-fllare-files")) { e.preventDefault(); dropOnFolder(id, e) } },
  })
  const crumbCls = (id: string | null) => cn("h-7 max-w-[200px] truncate rounded-md px-2 text-[13px] outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring", dropTarget === (id ?? "root") && "bg-brand-tint outline-1 outline-dashed outline-brand")
  const segs = loc.place === "files" ? [{ id: null as string | null, name: "My files" }, ...trail.map((f) => ({ id: f.id as string | null, name: f.name }))] : [{ id: null as string | null, name: PLACE_TITLE[loc.place] }]
  const collapsedSegs = segs.length > 4 ? [segs[0]!, null, ...segs.slice(-2)] : segs
  const usedFallback = live.reduce((s, n) => s + (n.size ?? 0), 0)
  const canUp = loc.place !== "files" || loc.folder !== null
  const goUp = () => { if (loc.place !== "files") goPlace("files"); else openFolder(folder?.parentId ?? null) }
  const phoneTitle = loc.place === "files" ? (folder?.name ?? "Files") : PLACE_TITLE[loc.place]
  const folderEmpty = !loading && !error && !searching && shown.length === 0

  const viewProps = {
    client, nodes: shown, ownerName: client.session.username.split("@")[0] ?? me, ownerEmail: me, selected, cursor, renaming, starred, folderInfo: info,
    locationOf: showLocation ? locationOf : undefined, dropTarget, sort, pending: new Set<string>(),
    onSort: (k: SortKey) => setSort(sort.key === k ? { key: k, dir: sort.dir === "asc" ? "desc" : "asc" } : { key: k, dir: k === "modified" ? "desc" : "asc" }),
    onSelect: select, onSelectAll: (on: boolean) => setSelected(on ? new Set(shown.map((n) => n.id)) : new Set()), onOpen: open, onCursor: setCursor, onAction: act,
    onRename: rename, onCancelRename: () => setRenaming(null), onStar: star, onDragStart: dragStart, onDragOverFolder: setDropTarget, onDropOnFolder: (id: string, e: DragEvent) => dropOnFolder(id, e),
  }

  return (
    <div className="relative flex h-full min-h-0 bg-background" aria-label="Files" data-files onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={(e) => { if (hasFiles(e)) e.preventDefault() }} onDrop={(e) => void onDrop(e)}>
      {!compact && (
        <FilesNav place={loc.place} quota={quota} fallbackUsed={usedFallback} rootOver={rootOver} onPlace={goPlace}
          onNewFolder={() => setNewFolder(true)} onUploadFiles={() => fileInput.current?.click()} onUploadFolder={() => dirInput.current?.click()}
          onDragRoot={setRootOver} onDropRoot={(e) => { e.preventDefault(); dropOnFolder(null, e) }} />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className={cn("flex shrink-0 items-center gap-1 border-b px-3", phone ? "h-[52px]" : "h-12")}>
          {phone ? (
            canUp && <IconBtn size={32} label="Up one level" onClick={goUp} className="pointer-coarse:size-11"><ChevronLeft /></IconBtn>
          ) : (
            <>
              <IconBtn label="Back" disabled={hist.i === 0} onClick={() => setHist((h) => ({ ...h, i: h.i - 1 }))}><ChevronLeft /></IconBtn>
              <IconBtn label="Forward" disabled={hist.i >= hist.stack.length - 1} onClick={() => setHist((h) => ({ ...h, i: h.i + 1 }))}><ChevronRight /></IconBtn>
            </>
          )}
          {phone && <h1 className="ms-1 min-w-0 flex-1 truncate text-xl font-medium tracking-[-0.02em]" data-files-title>{phoneTitle}</h1>}
          <nav aria-label="Breadcrumb" className={cn("ms-1 flex min-w-0 items-center", phone && "hidden")}>
            {!phone && <h1 className="sr-only">Files</h1>}
            <ol className="flex min-w-0 items-center">
              {collapsedSegs.map((s, i) => (
                <li key={s ? (s.id ?? "root") : "gap"} className="flex min-w-0 items-center">
                  {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                  {s === null ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><button type="button" aria-label="Show hidden folders" className={crumbCls(null)}>…</button></DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-48 rounded-lg [&_[role=menuitem]]:h-8 [&_[role=menuitem]]:text-[13px]">{segs.slice(1, -2).map((x) => <DropdownMenuItem key={x.id} onSelect={() => openFolder(x.id)}>{x.name}</DropdownMenuItem>)}</DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <button type="button" data-crumb={s.id ?? "root"} aria-current={i === collapsedSegs.length - 1 ? "page" : undefined} onClick={() => (loc.place === "files" ? openFolder(s.id) : undefined)} {...(loc.place === "files" ? crumbDrop(s.id) : {})}
                      className={cn(crumbCls(s.id), i === collapsedSegs.length - 1 && "font-semibold")}>{s.name}</button>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <span className={cn("flex items-center gap-1", phone ? "" : "ms-auto")}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-7 gap-1 px-2 text-[13px] font-normal text-ink-2 pointer-coarse:h-11 pointer-coarse:min-w-11" aria-label={`Sort: ${sort.key}, ${sort.dir === "asc" ? "ascending" : "descending"}`}>{sort.dir === "asc" ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />}<span className={cn("capitalize", phone && "sr-only")}>{sort.key}</span><ChevronsUpDown className={cn("size-3 text-muted-foreground", phone && "hidden")} /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44 rounded-lg [&_[role=menuitemradio]]:h-8 [&_[role=menuitemradio]]:text-[13px]">
                <DropdownMenuRadioGroup value={sort.key} onValueChange={(v) => setSort({ ...sort, key: v as SortKey })}>{(["name", "modified", "size"] as const).map((k) => <DropdownMenuRadioItem key={k} value={k} className="capitalize">{k}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <DropdownMenuRadioGroup value={sort.dir} onValueChange={(v) => setSort({ ...sort, dir: v as "asc" | "desc" })}><DropdownMenuRadioItem value="asc">Ascending</DropdownMenuRadioItem><DropdownMenuRadioItem value="desc">Descending</DropdownMenuRadioItem></DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {!phone && <span className="mx-1 flex rounded-md bg-panel p-0.5" role="group" aria-label="View">
              <IconBtn label="List view" keys="V" active={view === "list"} aria-pressed={view === "list"} onClick={() => setView("list")}><List /></IconBtn>
              <IconBtn label="Grid view" keys="V" active={view === "grid"} aria-pressed={view === "grid"} onClick={() => setView("grid")}><LayoutGrid /></IconBtn>
            </span>}
            {!phone && <IconBtn label="Details" keys="I" active={detailsOpen} aria-pressed={detailsOpen} onClick={() => setDetailsOpen(!detailsOpen)}><Info /></IconBtn>}
            {compact && <NewMenu onFolder={() => setNewFolder(true)} onUpload={() => fileInput.current?.click()} onUploadFolder={() => dirInput.current?.click()} />}
          </span>
        </header>
        {selected.size > 0 ? (
          <div className="flex h-10 shrink-0 items-center gap-1 border-b bg-brand-tint px-3" role="toolbar" aria-label="Bulk actions">
            <span className="me-2 text-[13px] font-semibold text-brand" aria-live="polite">{selected.size} selected</span>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px]" onClick={() => setMoving(selNodes)}><FolderInput />Move</Button>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px]" disabled={!selNodes.some((n) => n["@type"] === "File")} onClick={() => selNodes.filter((n) => n["@type"] === "File").forEach(download)}><Download />Download</Button>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px]" onClick={() => selNodes.forEach(star)}><Star />Star</Button>
            {selNodes.length === 1 && selNodes[0]!["@type"] === "File" && onComposeWith && <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px]" onClick={() => email(selNodes[0]!)}><Mail />Send by email</Button>}
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-[13px] text-destructive hover:text-destructive" onClick={() => (selNodes.length > 5 ? setConfirm(selNodes) : doDelete(selNodes))}><Trash2 />Delete</Button>
            <IconBtn label="Clear selection" keys="Esc" className="ms-auto" onClick={() => setSelected(new Set())}><X /></IconBtn>
          </div>
        ) : (
          <div className={cn("flex shrink-0 gap-2 border-b px-3", phone ? "flex-col items-stretch py-2" : "h-10 items-center")} role="toolbar" aria-label="Search and filters">
            {phone && <div className="relative" role="search">
              <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files" aria-label="Search files"
                className="h-11 w-full rounded-md border bg-card ps-9 pe-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30" />
            </div>}
            <div className={cn("flex min-w-0 items-center gap-2", phone && "overflow-x-auto")}>
            {compact && (
              <span className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Places">
                {(["files", "recent", "starred"] as const).map((pl) => (
                  <button key={pl} type="button" aria-pressed={loc.place === pl} onClick={() => goPlace(pl)}
                    className={cn("h-7 shrink-0 rounded-full border px-3 text-[13px] pointer-coarse:h-11", loc.place === pl ? "border-brand bg-brand-tint font-medium text-brand" : "text-ink-2")}>{PLACE_TITLE[pl]}</button>
                ))}
              </span>
            )}
            {!phone && <div className="relative w-64 max-w-[40%]" role="search">
              <Search className="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files" aria-label="Search files"
                className="h-7 w-full rounded-md border bg-card ps-7 pe-2 text-[13px] outline-none pointer-coarse:h-11 pointer-coarse:text-base placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30" />
            </div>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className={cn("h-7 shrink-0 rounded-full px-3 text-[13px] font-normal pointer-coarse:h-11", kinds.length ? "border-brand bg-brand-tint text-brand" : "text-ink-2")}>{kinds.length ? `Type: ${kinds.length === 1 ? KIND_LABEL[kinds[0]!] : `${kinds.length} types`}` : "Type"}</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-48 rounded-lg">
                {FILTER_KINDS.map((k) => <DropdownMenuCheckboxItem key={k} checked={kinds.includes(k)} onSelect={(e) => e.preventDefault()} onCheckedChange={(on) => setKinds(on ? [...kinds, k] : kinds.filter((x) => x !== k))} className="h-8 text-[13px]">{KIND_LABEL[k]}</DropdownMenuCheckboxItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className={cn("h-7 shrink-0 rounded-full px-3 text-[13px] font-normal pointer-coarse:h-11", mod !== "any" ? "border-brand bg-brand-tint text-brand" : "text-ink-2")}>{mod === "any" ? "Modified" : `Modified: ${MODIFIED_LABEL[mod]}`}</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-44 rounded-lg">
                <DropdownMenuLabel className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Modified</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={mod} onValueChange={(v) => setMod(v as Modified)}>{(Object.keys(MODIFIED_LABEL) as Modified[]).map((m) => <DropdownMenuRadioItem key={m} value={m} className="h-8 text-[13px]">{MODIFIED_LABEL[m]}</DropdownMenuRadioItem>)}</DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            {(filtersOn || q) && <Button variant="ghost" size="sm" className="h-7 px-2 text-[13px] text-muted-foreground" onClick={() => { setQ(""); setKinds([]); setMod("any") }}>Clear</Button>}
            {searching && !loading && <span className="font-mono text-xs text-muted-foreground" aria-live="polite">{shown.length} {shown.length === 1 ? "result" : "results"}</span>}
            </div>
          </div>
        )}
        {error && <div role="alert" className="flex shrink-0 items-center gap-3 border-b bg-panel px-4 py-2 text-[13px]">Couldn’t load your files. {error}<Button size="sm" variant="outline" className="ms-auto" onClick={() => void load()}>Try again</Button></div>}
        <div className="relative flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col" onClick={(e) => { if (e.target === e.currentTarget) setSelected(new Set()) }}>
            {loading ? (
              view === "list"
                ? <div aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <div key={i} className="flex h-10 items-center gap-3 border-b border-border/70 ps-12"><span className="size-5 animate-[pulse_1.2s_ease-in-out_infinite] rounded-[4px] bg-panel-2" /><span className="h-2.5 w-48 animate-[pulse_1.2s_ease-in-out_infinite] rounded-[4px] bg-panel-2" /></div>)}</div>
                : <div className="grid grid-cols-[repeat(auto-fill,minmax(188px,1fr))] gap-3 p-6" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <span key={i} className="h-[168px] animate-[pulse_1.2s_ease-in-out_infinite] rounded-md bg-panel-2" />)}</div>
            ) : shown.length === 0 ? (
              <div className="mx-auto flex max-w-[340px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center" data-empty>
                <KindIcon kind="folder" size={28} />
                {searching ? <><p className="text-[13px] font-medium">{q ? `No results for “${q}”` : "No files match"}</p><Button size="sm" variant="outline" onClick={() => { setQ(""); setKinds([]); setMod("any") }}>Clear filters</Button></>
                  : loc.place === "starred" ? <><p className="text-[13px] font-medium">Nothing starred yet</p><p className="text-[13px] text-muted-foreground">Star files and folders to find them here.</p></>
                  : loc.place === "recent" ? <p className="text-[13px] font-medium">No files yet</p>
                  : <><p className="text-[13px] font-medium">This folder is empty</p><p className="text-[13px] text-muted-foreground">Drop files here or use New.</p>
                    <div className="flex gap-2"><Button size={phone ? "lg" : "sm"} onClick={() => fileInput.current?.click()}><Upload />Upload</Button><Button size={phone ? "lg" : "sm"} variant="outline" onClick={() => setNewFolder(true)}><FolderPlus />New folder</Button></div></>}
              </div>
            ) : phone ? <PhoneRows {...viewProps} /> : view === "list" ? <FileList {...viewProps} /> : <FileGrid {...viewProps} />}
            {!loading && !folderEmpty && (
              <footer className="flex h-8 shrink-0 items-center border-t px-4 font-mono text-xs text-muted-foreground" aria-label="Summary">
                {shown.length} {shown.length === 1 ? "item" : "items"}{!searching && loc.place === "files" && ` · ${formatBytes(shown.reduce((t, n) => t + (n.size ?? info.get(n.id)?.bytes ?? 0), 0))}`}
              </footer>
            )}
          </div>
          {detailsOpen && <div className={cn(compact && "absolute inset-y-0 end-0 z-30 flex w-full max-w-[360px] bg-panel md:border-s", phone && "fixed inset-0 z-50 max-w-none")}><DetailsPanel client={client} nodes={selNodes} folder={folder} byId={byId} ownerName={viewProps.ownerName} ownerEmail={me} starred={selNodes.length === 1 && starred.has(selNodes[0]!.id)} folderInfo={info}
            onClose={() => setDetailsOpen(false)} onGoto={openFolder} onAction={(a, n) => act(a, n)} /></div>}
          <UploadTray items={uploads.items} onCancel={uploads.cancel} onRetry={uploads.retry} onClear={uploads.clear}
            onShow={(i) => { const n = i.nodeId ? byId.get(i.nodeId) : undefined; if (n) { go({ place: "files", folder: n.parentId }); setSelected(new Set([n.id])); setCursor(n.id) } }} />
        </div>
      </div>
      {windowDrag && (
        <div className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-lg border-2 border-dashed border-brand bg-brand-tint/80" data-drop-overlay>
          <p className="text-[15px] font-medium text-brand">Drop to upload to {uploadDest}</p>
        </div>
      )}
      <input ref={fileInput} type="file" multiple hidden aria-label="Upload files" data-upload-files onChange={(e) => { if (e.target.files?.length) uploads.add([...e.target.files].map((file) => ({ file, path: [] })), uploadParent); e.target.value = "" }} />
      <input ref={dirInput} type="file" hidden aria-label="Upload folder" data-upload-folder {...({ webkitdirectory: "", directory: "" } as object)} onChange={(e) => { if (e.target.files?.length) uploads.add(fromPicker(e.target.files), uploadParent); e.target.value = "" }} />
      {newFolder && <NameDialog title="New folder" label="Folder name" initial="Untitled folder" action="Create" siblings={live.filter((n) => n.parentId === uploadParent).map((n) => n.name)} onSubmit={createNewFolder} onClose={() => setNewFolder(false)} />}
      {moving && <MovePicker nodes={live} moving={moving} onClose={() => setMoving(null)} onPick={(id) => { const items = moving; setMoving(null); void doMove(items, id).catch((e) => notify(`Couldn’t move: ${msg(e)}`)) }} />}
      {viewer && <Suspense fallback={null}><AttachmentViewer fromFiles files={viewer.files} index={viewer.index} onIndex={(i) => setViewer({ ...viewer, index: i })} onClose={() => setViewer(null)}
        onDownload={async (a) => { const n = live.find((x) => x.blobId === a.blobId); if (n) await downloadNode(client, n) }} /></Suspense>}
      <AlertDialog open={!!confirm} onOpenChange={(o) => { if (!o) setConfirm(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete {confirm?.length} items?</AlertDialogTitle><AlertDialogDescription>Folders are deleted with everything inside them. You can undo for a few seconds afterwards.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => { if (confirm) doDelete(confirm); setConfirm(null) }}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

