import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from "react"
import {
  CircleAlert, CircleCheck, Clock, CloudUpload, Download, File as FileIcon, FileArchive, FileImage, FileText, FileType,
  Folder, FolderOpen, FolderPlus, Loader2, Menu, MoreHorizontal, Pencil, RotateCw, Search, Trash2, Upload, X,
} from "lucide-react"

import { cn } from "@/lib/utils"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  Breadcrumb, BreadcrumbEllipsis, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { JmapClient } from "@/jmap"
import {
  createFolder, deleteNode, downloadNode, isFolder, listChildren, renameNode, sortNodes, uploadFile, validateName,
  type FileNode,
} from "./api"

export interface AppProps {
  client: JmapClient
  showMenu?: boolean
  onMenu?: () => void
  onCompose?: (to: string) => void
  notify?: (text: string) => void
}

type Crumb = { id: string; name: string }
type UploadStatus = "queued" | "uploading" | "done" | "failed"
interface UploadItem { key: string; file: File; parentId: string | null; status: UploadStatus; error?: string }

/* ---------- formatting ---------- */

export function formatBytes(n?: number): string {
  if (n === undefined || n === null) return "—"
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

function formatModified(iso?: string, now = new Date()): string {
  if (!iso) return "—"
  const d = new Date(iso)
  const mins = Math.round((now.getTime() - d.getTime()) / 60000)
  if (mins < 1) return "Just now"
  if (mins < 60) return `${mins} min ago`
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (d.getTime() >= startOfDay) return `Today, ${time}`
  if (d.getTime() >= startOfDay - 86400000) return `Yesterday, ${time}`
  return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear()
    ? { day: "numeric", month: "short" }
    : { day: "numeric", month: "short", year: "numeric" })
}

const fullDate = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : undefined)

type Kind = "folder" | "image" | "pdf" | "text" | "archive" | "file"

function kindOf(n: { name: string; mediaType?: string; folder?: boolean }): Kind {
  if (n.folder) return "folder"
  const t = (n.mediaType ?? "").toLowerCase()
  const ext = n.name.toLowerCase().split(".").pop() ?? ""
  if (t.startsWith("image/") || ["png", "jpg", "jpeg", "gif", "webp", "svg", "heic", "avif", "bmp"].includes(ext)) return "image"
  if (t === "application/pdf" || ext === "pdf") return "pdf"
  if (t.includes("zip") || t.includes("compressed") || t.includes("tar") || ["zip", "rar", "7z", "gz", "tgz", "tar", "bz2", "xz"].includes(ext)) return "archive"
  if (t.startsWith("text/") || t.includes("json") || t.includes("xml") || t.includes("document") || ["txt", "md", "csv", "json", "doc", "docx", "rtf", "odt", "log", "xml", "yaml", "yml"].includes(ext)) return "text"
  return "file"
}

const KIND_LABEL: Record<Kind, string> = { folder: "Folder", image: "Image", pdf: "PDF", text: "Document", archive: "Archive", file: "File" }

function NodeIcon({ kind, open }: { kind: Kind; open?: boolean }) {
  const Icon = kind === "folder" ? (open ? FolderOpen : Folder)
    : kind === "image" ? FileImage
    : kind === "pdf" ? FileType
    : kind === "text" ? FileText
    : kind === "archive" ? FileArchive
    : FileIcon
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md border",
        kind === "folder" ? "bg-muted text-foreground" : "bg-background text-muted-foreground",
      )}
      aria-hidden="true"
    >
      <Icon className={cn("size-4", kind === "folder" && "fill-foreground/10")} />
    </span>
  )
}

/* ---------- name dialog (new folder + rename) ---------- */

function NameDialog(props: {
  open: boolean
  title: string
  description: string
  label: string
  initial: string
  submitLabel: string
  selectStem?: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (name: string) => Promise<void>
}) {
  const [value, setValue] = useState(props.initial)
  const [error, setError] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!props.open) return
    setValue(props.initial); setError(null); setTouched(false); setSaving(false)
  }, [props.open, props.initial])

  const localError = validateName(value)
  const shown = error ?? (touched ? localError : null)
  const unchanged = value.trim() === props.initial.trim() && props.initial !== ""

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (localError || saving) return
    if (unchanged) { props.onOpenChange(false); return }
    setSaving(true); setError(null)
    try {
      await props.onSubmit(value.trim())
      props.onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSaving(false)
      inputRef.current?.focus()
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={(o) => !saving && props.onOpenChange(o)}>
      <DialogContent
        className="sm:max-w-md"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          const el = inputRef.current
          if (!el) return
          el.focus()
          const dot = props.selectStem ? el.value.lastIndexOf(".") : -1
          el.setSelectionRange(0, dot > 0 ? dot : el.value.length)
        }}
      >
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{props.title}</DialogTitle>
            <DialogDescription>{props.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <label htmlFor="files-name-input" className="text-sm font-medium">{props.label}</label>
            <Input
              id="files-name-input"
              ref={inputRef}
              value={value}
              autoComplete="off"
              spellCheck={false}
              maxLength={255}
              aria-invalid={shown ? true : undefined}
              aria-describedby={shown ? "files-name-error" : undefined}
              onChange={(e) => { setValue(e.target.value); setError(null); if (e.target.value.includes("/")) setTouched(true) }}
              onBlur={() => value && setTouched(true)}
            />
            <p id="files-name-error" role={shown ? "alert" : undefined} className={cn("min-h-4 text-xs", shown ? "text-destructive" : "text-muted-foreground")}>
              {shown ?? "Names can’t be empty or contain “/”."}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => props.onOpenChange(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving || (touched && !!localError)}>
              {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
              {props.submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/* ---------- small pieces ---------- */

function UploadStatusLabel({ item }: { item: UploadItem }) {
  if (item.status === "queued") return <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Clock className="size-3.5" aria-hidden="true" />Queued</span>
  if (item.status === "uploading") return <span className="inline-flex items-center gap-1.5 text-foreground"><Loader2 className="size-3.5 animate-spin" aria-hidden="true" />Uploading…</span>
  if (item.status === "done") return <span className="inline-flex items-center gap-1.5 text-foreground"><CircleCheck className="size-3.5" aria-hidden="true" />Uploaded</span>
  return <span className="flex min-w-0 max-w-full items-center gap-1.5 text-destructive" title={item.error}><CircleAlert className="size-3.5 shrink-0" aria-hidden="true" /><span className="truncate">Failed{item.error ? ` · ${item.error}` : ""}</span></span>
}

function StateBlock({ icon, title, children, actions }: { icon: ReactNode; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <div className="flex size-12 items-center justify-center rounded-xl border bg-muted/40 text-muted-foreground [&_svg]:size-5" aria-hidden="true">{icon}</div>
      <div className="grid gap-1">
        <p className="text-sm font-medium">{title}</p>
        {children && <p className="max-w-sm text-sm text-muted-foreground">{children}</p>}
      </div>
      {actions && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  )
}

/* ---------- app ---------- */

export function FilesApp({ client, showMenu, onMenu, notify }: AppProps) {
  const [path, setPath] = useState<Crumb[]>([])
  const current = path.length ? path[path.length - 1] : null
  const currentId = current?.id ?? null

  const [items, setItems] = useState<FileNode[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [uploads, setUploads] = useState<UploadItem[]>([])
  const [recent, setRecent] = useState<Set<string>>(new Set())
  const [dragging, setDragging] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const [folderOpen, setFolderOpen] = useState(false)
  const [renaming, setRenaming] = useState<FileNode | null>(null)
  const [deleting, setDeleting] = useState<FileNode | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)

  const fileInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const loadSeq = useRef(0)
  const currentRef = useRef<string | null>(currentId)
  currentRef.current = currentId

  const load = useCallback(async (opts?: { quiet?: boolean }) => {
    const seq = ++loadSeq.current
    if (!opts?.quiet) { setItems(null); setError(null) }
    try {
      const list = await listChildren(client, currentId)
      if (seq === loadSeq.current) { setItems(list); setError(null) }
    } catch (e) {
      if (seq === loadSeq.current) { setError(e instanceof Error ? e.message : String(e)); setItems(null) }
    }
  }, [client, currentId])

  useEffect(() => { void load() }, [load])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (items ?? []).filter((n) => !q || n.name.toLowerCase().includes(q))
  }, [items, query])

  const pending = uploads.filter((u) => u.parentId === currentId && u.status !== "done")
  const stats = useMemo(() => {
    const list = items ?? []
    return { count: list.length, bytes: list.reduce((s, n) => s + (isFolder(n) ? 0 : n.size ?? 0), 0) }
  }, [items])

  /* navigation */
  const openFolder = (n: FileNode) => { setQuery(""); setPath((p) => [...p, { id: n.id, name: n.name }]) }
  const goTo = (depth: number) => { setQuery(""); setPath((p) => p.slice(0, depth)) }

  /* actions */
  const fail = (e: unknown) => notify?.(e instanceof Error ? e.message : String(e))

  async function download(n: FileNode) {
    setBusyId(n.id)
    try { await downloadNode(client, n) } catch (e) { fail(e) } finally { setBusyId(null) }
  }

  const activate = (n: FileNode) => (isFolder(n) ? openFolder(n) : void download(n))

  async function onCreateFolder(name: string) {
    const id = await createFolder(client, currentId, name)
    flash(id)
    notify?.(`Folder “${name}” created`)
    await load({ quiet: true })
  }

  async function onRename(name: string) {
    if (!renaming) return
    await renameNode(client, renaming.id, name)
    setItems((list) => list && sortNodes(list.map((x) => (x.id === renaming.id ? { ...x, name } : x))))
    notify?.(`Renamed to “${name}”`)
  }

  async function onDelete() {
    if (!deleting) return
    setDeleteBusy(true)
    try {
      await deleteNode(client, deleting)
      const gone = deleting
      setItems((list) => list && list.filter((x) => x.id !== gone.id))
      notify?.(`Deleted “${gone.name}”`)
      setDeleting(null)
    } catch (e) {
      fail(e)
    } finally {
      setDeleteBusy(false)
    }
  }

  function flash(id: string) {
    if (!id) return
    setRecent((s) => new Set(s).add(id))
    setTimeout(() => setRecent((s) => { const n = new Set(s); n.delete(id); return n }), 4000)
  }

  /* uploads */
  const patchUpload = (key: string, patch: Partial<UploadItem>) =>
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...patch } : u)))

  async function runUpload(u: UploadItem): Promise<boolean> {
    patchUpload(u.key, { status: "uploading", error: undefined })
    try {
      const node = await uploadFile(client, u.parentId, u.file)
      patchUpload(u.key, { status: "done" })
      if (currentRef.current === u.parentId) {
        setItems((list) => list && sortNodes([...list.filter((x) => x.id !== node.id), node]))
        flash(node.id)
      }
      setTimeout(() => setUploads((list) => list.filter((x) => x.key !== u.key)), 400)
      return true
    } catch (e) {
      patchUpload(u.key, { status: "failed", error: e instanceof Error ? e.message : String(e) })
      return false
    }
  }

  async function enqueue(files: File[]) {
    if (!files.length) return
    const batch: UploadItem[] = files.map((file, i) => ({
      key: `${Date.now()}-${i}-${file.name}`, file, parentId: currentId, status: "queued",
    }))
    setUploads((list) => [...list, ...batch])
    const queue = [...batch]
    let ok = 0
    const worker = async () => { for (let u = queue.shift(); u; u = queue.shift()) if (await runUpload(u)) ok++ }
    await Promise.all(Array.from({ length: Math.min(3, batch.length) }, worker))
    if (ok) notify?.(ok === 1 ? (batch.length === 1 ? `Uploaded “${batch[0]?.file.name}”` : "Uploaded 1 file") : `Uploaded ${ok} files`)
    else if (batch.length > 1) notify?.(`${batch.length} uploads failed`)
  }

  const retry = (u: UploadItem) => void runUpload(u)
  const dismiss = (u: UploadItem) => setUploads((list) => list.filter((x) => x.key !== u.key))

  /* drag and drop */
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files")
  const onDragEnter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth.current++; setDragging(true) }
  const onDragOver = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy" }
  const onDragLeave = (e: DragEvent) => { if (!hasFiles(e)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false) }
  const onDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return
    e.preventDefault(); dragDepth.current = 0; setDragging(false)
    void enqueue(Array.from(e.dataTransfer.files))
  }

  const pickFiles = () => fileInput.current?.click()
  const folderLabel = current?.name ?? "My files"

  /* ---------- render ---------- */

  const crumbs = (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap gap-1 sm:gap-1.5">
        {path.length === 0 ? (
          <BreadcrumbItem><BreadcrumbPage className="font-medium">My files</BreadcrumbPage></BreadcrumbItem>
        ) : (
          <>
            <BreadcrumbItem className="shrink-0">
              <BreadcrumbLink asChild><button type="button" onClick={() => goTo(0)} className="rounded-sm">My files</button></BreadcrumbLink>
            </BreadcrumbItem>
            {path.length > 2 && (
              <>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <DropdownMenu>
                    <DropdownMenuTrigger className="flex items-center rounded-sm hover:text-foreground" aria-label="Show hidden folders">
                      <BreadcrumbEllipsis />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-48 shadow-none">
                      {path.slice(0, -2).map((c, i) => (
                        <DropdownMenuItem key={c.id} onSelect={() => goTo(i + 1)}><Folder aria-hidden="true" /><span className="truncate">{c.name}</span></DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </BreadcrumbItem>
              </>
            )}
            {path.slice(-2).map((c, i, tail) => {
              const depth = path.length - tail.length + i + 1
              const last = depth === path.length
              return (
                <span key={c.id} className="contents">
                  <BreadcrumbSeparator />
                  <BreadcrumbItem className="min-w-0">
                    {last ? (
                      <BreadcrumbPage className="truncate font-medium" title={c.name}>{c.name}</BreadcrumbPage>
                    ) : (
                      <BreadcrumbLink asChild><button type="button" onClick={() => goTo(depth)} className="max-w-[10rem] truncate rounded-sm" title={c.name}>{c.name}</button></BreadcrumbLink>
                    )}
                  </BreadcrumbItem>
                </span>
              )
            })}
          </>
        )}
      </BreadcrumbList>
    </Breadcrumb>
  )

  const search = (className?: string, placeholder = `Search ${folderLabel}`) => (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape") setQuery("") }}
        placeholder={placeholder}
        aria-label="Search this folder"
        className="h-8 ps-8 pe-8 [&::-webkit-search-cancel-button]:hidden"
      />
      {query && (
        <Button type="button" variant="ghost" size="icon-xs" className="absolute end-1 top-1/2 -translate-y-1/2" onClick={() => setQuery("")} aria-label="Clear search"><X /></Button>
      )}
    </div>
  )

  const actionsFor = (n: FileNode) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Actions for ${n.name}`}
          className="text-muted-foreground md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 md:aria-expanded:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          {busyId === n.id ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 shadow-none" onClick={(e) => e.stopPropagation()}>
        {isFolder(n) ? (
          <DropdownMenuItem onSelect={() => openFolder(n)}><FolderOpen aria-hidden="true" />Open</DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => void download(n)}><Download aria-hidden="true" />Download</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => setRenaming(n)}><Pencil aria-hidden="true" />Rename</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(n)}><Trash2 aria-hidden="true" />Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const loading = items === null && !error
  const empty = items !== null && items.length === 0 && pending.length === 0
  const noMatches = items !== null && items.length > 0 && visible.length === 0 && pending.length === 0

  return (
    <section
      className="relative flex h-full min-h-0 flex-col bg-background"
      aria-label="Files"
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* header */}
      <div className="files-head flex h-[52px] shrink-0 items-center gap-2 px-4">
        {showMenu && (
          <Button variant="ghost" size="icon" className="-ms-2" onClick={onMenu} aria-label="Open menu"><Menu /></Button>
        )}
        <h1 className="shrink-0 text-xl font-medium tracking-[-0.02em]">Files</h1>
        <span className="mx-1 hidden h-5 w-px shrink-0 bg-border md:block" aria-hidden="true" />
        <div className="hidden min-w-0 flex-1 md:block">{crumbs}</div>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          {search("hidden w-48 md:block lg:w-64")}
          <Button variant="outline" size="sm" onClick={() => setFolderOpen(true)} aria-label="New folder" className="h-8">
            <FolderPlus aria-hidden="true" /><span className="hidden sm:inline">New folder</span>
          </Button>
          <Button size="sm" onClick={pickFiles} aria-label="Upload" className="h-8">
            <Upload aria-hidden="true" /><span className="hidden sm:inline">Upload</span>
          </Button>
        </div>
        <input
          ref={fileInput}
          id="files-upload-input"
          data-testid="files-upload-input"
          type="file"
          multiple
          hidden
          tabIndex={-1}
          aria-label="Choose files to upload"
          onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; void enqueue(files) }}
        />
      </div>
      <Separator />

      {/* phone: path + search */}
      <div className="flex h-11 shrink-0 items-center gap-2 border-b px-4 md:hidden">
        <div className="min-w-0 flex-1">{crumbs}</div>
        {search("w-36 shrink-0", "Search")}
      </div>

      {/* body */}
      <div className="min-h-0 flex-1 overflow-y-auto [&>[data-slot=table-container]]:overflow-visible">
        {error ? (
          <StateBlock
            icon={<CircleAlert />}
            title="Couldn’t load this folder"
            actions={<Button variant="outline" size="sm" onClick={() => void load()}><RotateCw aria-hidden="true" />Try again</Button>}
          >
            {error}
          </StateBlock>
        ) : empty ? (
          <StateBlock
            icon={<CloudUpload />}
            title={path.length ? "This folder is empty" : "No files yet"}
            actions={<>
              <Button size="sm" onClick={pickFiles}><Upload aria-hidden="true" />Upload files</Button>
              <Button size="sm" variant="outline" onClick={() => setFolderOpen(true)}><FolderPlus aria-hidden="true" />New folder</Button>
            </>}
          >
            Drag files here, or upload from your device.
          </StateBlock>
        ) : (
          <Table className="table-fixed" aria-label={`Contents of ${folderLabel}`} aria-busy={loading || undefined}>
            <TableHeader className="sticky top-0 z-10 bg-background [&_tr]:hover:bg-transparent">
              <TableRow>
                <TableHead className="ps-4 text-xs text-muted-foreground">Name</TableHead>
                <TableHead className="hidden w-44 text-xs text-muted-foreground md:table-cell">Modified</TableHead>
                <TableHead className="hidden w-28 pe-4 text-end text-xs text-muted-foreground md:table-cell">Size</TableHead>
                <TableHead className="w-20 pe-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && Array.from({ length: 7 }, (_, i) => (
                <TableRow key={i} className="hover:bg-transparent" aria-hidden="true">
                  <TableCell className="ps-4">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-8 rounded-md" />
                      <Skeleton className="h-3.5" style={{ width: `${[42, 28, 55, 36, 48, 24, 40][i]}%` }} />
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell"><Skeleton className="h-3.5 w-24" /></TableCell>
                  <TableCell className="hidden pe-4 md:table-cell"><Skeleton className="ms-auto h-3.5 w-12" /></TableCell>
                  <TableCell />
                </TableRow>
              ))}

              {pending.map((u) => (
                <TableRow key={u.key} className="files-upload-row hover:bg-transparent" data-status={u.status}>
                  <TableCell className="ps-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={cn(u.status !== "failed" && "opacity-60")}><NodeIcon kind={kindOf({ name: u.file.name, mediaType: u.file.type })} /></span>
                      <div className="grid min-w-0 gap-0.5">
                        <span className="truncate font-medium text-muted-foreground">{u.file.name}</span>
                        <span className="text-xs md:hidden"><UploadStatusLabel item={u} /></span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden overflow-hidden text-xs md:table-cell"><UploadStatusLabel item={u} /></TableCell>
                  <TableCell className="hidden pe-4 text-end text-xs text-muted-foreground tabular-nums md:table-cell">{formatBytes(u.file.size)}</TableCell>
                  <TableCell className="pe-4 text-end">
                    {u.status === "failed" && (
                      <div className="flex justify-end gap-0.5">
                        <Button variant="ghost" size="icon-sm" onClick={() => retry(u)} aria-label={`Retry ${u.file.name}`}><RotateCw /></Button>
                        <Button variant="ghost" size="icon-sm" onClick={() => dismiss(u)} aria-label={`Dismiss ${u.file.name}`}><X /></Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}

              {visible.map((n) => {
                const folder = isFolder(n)
                const kind = kindOf({ name: n.name, mediaType: n.mediaType, folder })
                const meta = folder ? formatModified(n.modified) : `${formatBytes(n.size)} · ${formatModified(n.modified)}`
                return (
                  <TableRow
                    key={n.id}
                    data-node-id={n.id}
                    data-kind={kind}
                    className="files-row group cursor-pointer"
                    onClick={() => activate(n)}
                  >
                    <TableCell className="ps-4">
                      <div className="flex min-w-0 items-center gap-3">
                        <NodeIcon kind={kind} />
                        <div className="grid min-w-0 gap-0.5">
                          <button
                            type="button"
                            className="files-name truncate rounded-sm text-start font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                            onClick={(e) => { e.stopPropagation(); activate(n) }}
                            title={n.name}
                            aria-label={`${n.name}, ${KIND_LABEL[kind]}${folder ? "" : `, ${formatBytes(n.size)}`}. ${folder ? "Open" : "Download"}`}
                          >
                            {n.name}
                          </button>
                          <span className="truncate text-xs text-muted-foreground md:hidden">{meta}</span>
                        </div>
                        {recent.has(n.id) && (
                          <span className="ms-1 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            <CircleCheck className="size-3" aria-hidden="true" />{folder ? "Created" : "Uploaded"}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell" title={fullDate(n.modified)}>
                      {formatModified(n.modified)}
                    </TableCell>
                    <TableCell className="files-size hidden pe-4 text-end text-muted-foreground tabular-nums md:table-cell">
                      {folder ? "—" : formatBytes(n.size)}
                    </TableCell>
                    <TableCell className="pe-4 text-end" onClick={(e) => e.stopPropagation()}>
                      {actionsFor(n)}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}

        {noMatches && (
          <StateBlock
            icon={<Search />}
            title="No matches"
            actions={<Button variant="outline" size="sm" onClick={() => setQuery("")}>Clear search</Button>}
          >
            Nothing in {folderLabel} matches “{query.trim()}”.
          </StateBlock>
        )}
      </div>

      {/* footer */}
      <div className="files-foot flex h-9 shrink-0 items-center gap-2 border-t px-4 text-xs text-muted-foreground" aria-live="polite">
        {items === null ? (
          error ? <span>—</span> : <Skeleton className="h-3 w-40" />
        ) : (
          <span className="tabular-nums">
            {stats.count} {stats.count === 1 ? "item" : "items"} · {formatBytes(stats.bytes)} in this folder
          </span>
        )}
        {uploads.some((u) => u.status === "queued" || u.status === "uploading") && (
          <span className="ms-auto inline-flex items-center gap-1.5 text-foreground">
            <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            Uploading {uploads.filter((u) => u.status === "queued" || u.status === "uploading").length}
          </span>
        )}
      </div>

      {/* drop overlay */}
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-30 flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-foreground/30 bg-background/95">
          <div className="flex size-12 items-center justify-center rounded-xl border bg-muted text-foreground" aria-hidden="true"><CloudUpload className="size-5" /></div>
          <div className="grid gap-1 text-center">
            <p className="text-sm font-medium">Drop to upload</p>
            <p className="text-sm text-muted-foreground">Files will be added to {folderLabel}</p>
          </div>
        </div>
      )}

      <NameDialog
        open={folderOpen}
        onOpenChange={setFolderOpen}
        title="New folder"
        description={`Create a folder in ${folderLabel}.`}
        label="Folder name"
        initial=""
        submitLabel="Create"
        onSubmit={onCreateFolder}
      />
      <NameDialog
        open={!!renaming}
        onOpenChange={(o) => !o && setRenaming(null)}
        title={renaming && isFolder(renaming) ? "Rename folder" : "Rename file"}
        description={renaming ? `Choose a new name for “${renaming.name}”.` : ""}
        label="Name"
        initial={renaming?.name ?? ""}
        submitLabel="Rename"
        selectStem={!!renaming && !isFolder(renaming)}
        onSubmit={onRename}
      />

      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && !deleteBusy && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">Delete “{deleting?.name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && isFolder(deleting)
                ? "This folder and everything in it will be permanently deleted. You can’t undo this."
                : "This file will be permanently deleted. You can’t undo this."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteBusy}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleteBusy}
              onClick={(e) => { e.preventDefault(); void onDelete() }}
            >
              {deleteBusy && <Loader2 className="animate-spin" aria-hidden="true" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}

export default FilesApp
