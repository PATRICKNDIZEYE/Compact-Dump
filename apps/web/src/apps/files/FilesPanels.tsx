// Side pieces of the Files app: the left nav with New and the storage meter, the details panel,
// the folder picker for Move, and the name dialog for New folder.
import { ChevronRight, Clock, Download, Folder, FolderPlus, FolderUp, HardDrive, Mail, Star, Upload, X, type LucideIcon } from "lucide-react"
import { useMemo, useState, type DragEvent, type FormEvent } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Hint, IconBtn, Key, PersonAvatar } from "@/frame/bits"
import type { JmapClient } from "@/jmap"
import { navItem } from "@/apps/contacts/ContactsNav"
import { validateName, type FileNode, type Quota } from "./api"
import { KindIcon, Thumb } from "./FileViews"
import { formatBytes, formatModified, isInside, KIND_LABEL, kindOf, pathTo } from "./model"

export type Place = "files" | "recent" | "starred"

export function FilesNav({ place, quota, fallbackUsed, rootOver, onPlace, onNewFolder, onUploadFiles, onUploadFolder, onDropRoot, onDragRoot }: {
  place: Place; quota: Quota | null; fallbackUsed: number; rootOver: boolean
  onPlace: (p: Place) => void; onNewFolder: () => void; onUploadFiles: () => void; onUploadFolder: () => void
  onDropRoot: (e: DragEvent) => void; onDragRoot: (over: boolean) => void
}) {
  const item = (id: Place, icon: LucideIcon, label: string) => {
    const Icon = icon
    const on = place === id
    const drop = id === "files" ? {
      onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes("application/x-fllare-files")) { e.preventDefault(); onDragRoot(true) } },
      onDragLeave: () => onDragRoot(false), onDrop: onDropRoot,
    } : {}
    return (
      <button key={id} type="button" aria-current={on ? "page" : undefined} onClick={() => onPlace(id)} {...drop}
        className={cn(navItem, "h-8", on ? "bg-brand-tint font-semibold text-brand" : "text-ink-2 hover:bg-panel-2", id === "files" && rootOver && "bg-brand-tint outline-1 outline-dashed outline-brand")}>
        <Icon className={cn("size-4 shrink-0 stroke-[1.5]", on ? "text-brand" : "text-muted-foreground")} aria-hidden="true" />{label}
      </button>
    )
  }
  const used = quota?.used ?? fallbackUsed
  const pct = quota?.limit ? Math.min(100, Math.round((used / quota.limit) * 100)) : null
  return (
    <div className="flex h-full w-[240px] shrink-0 flex-col border-e bg-panel" data-files-nav>
      <div className="p-3">
        <DropdownMenu>
          <Hint label="New" side="right">
            <DropdownMenuTrigger asChild>
              <button type="button" className="flex h-9 w-full items-center gap-2 rounded-md bg-brand ps-3 pe-2 text-[13px] font-semibold text-brand-foreground outline-none hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-panel">
                <FolderPlus className="size-4 stroke-[1.75]" aria-hidden="true" /><span className="flex-1 text-start">New</span><ChevronRight className="size-4 rotate-90" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="start" className="w-56 rounded-lg [&_[role=menuitem]]:h-8 [&_[role=menuitem]]:text-[13px]">
            <DropdownMenuItem onSelect={onNewFolder}><FolderPlus />New folder</DropdownMenuItem>
            <DropdownMenuItem onSelect={onUploadFiles}><Upload />Upload files</DropdownMenuItem>
            <DropdownMenuItem onSelect={onUploadFolder}><FolderUp />Upload folder</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <nav aria-label="Files" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2">
        {item("files", HardDrive, "My files")}{item("recent", Clock, "Recent")}{item("starred", Star, "Starred")}
      </nav>
      <div className="border-t p-4" data-storage>
        <p className="text-xs font-medium">Storage</p>
        {pct !== null && <div className="mt-2 h-1 overflow-hidden rounded-full bg-border" role="progressbar" aria-label="Storage used" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className={cn("h-full", pct >= 90 ? "bg-destructive" : "bg-foreground")} style={{ width: `${pct}%` }} /></div>}
        <p className="mt-2 font-mono text-[11px] text-muted-foreground">{quota?.limit ? `${formatBytes(used)} of ${formatBytes(quota.limit)}` : quota ? `${formatBytes(used)} used` : `${formatBytes(used)} in files`}</p>
        {quota?.limit && pct !== null && pct >= 90 && <p role="alert" className="mt-1 text-xs text-destructive">{pct >= 100 ? "Storage is full. Uploads are paused." : "Storage is almost full."}</p>}
      </div>
    </div>
  )
}

export function DetailsPanel({ client, nodes, folder, byId, ownerName, ownerEmail, starred, folderInfo, onClose, onGoto, onAction }: {
  client: JmapClient; nodes: FileNode[]; folder: FileNode | null; byId: Map<string, FileNode>; ownerName: string; ownerEmail: string; starred: boolean
  folderInfo: Map<string, { items: number; bytes: number }>; onClose: () => void; onGoto: (id: string | null) => void
  onAction: (a: "open" | "download" | "email" | "star", n: FileNode) => void
}) {
  const n = nodes.length === 1 ? nodes[0]! : null
  const target = n ?? (nodes.length === 0 ? folder : null)
  const row = (k: string, v: React.ReactNode) => <div className="flex min-h-8 items-center gap-3 text-[13px]"><dt className="w-20 shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 flex-1 truncate">{v}</dd></div>
  const loc = target ? pathTo(byId, target.parentId) : []
  return (
    <aside aria-label="Details" data-files-details className="flex w-full shrink-0 flex-col border-s bg-panel md:w-[360px]">
      <div className="flex h-12 shrink-0 items-center border-b ps-4 pe-2"><span className="text-[13px] font-semibold">Details</span><IconBtn label="Close details" keys="I" className="ms-auto" onClick={onClose}><X /></IconBtn></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {nodes.length > 1 ? (
          <div className="p-4"><p className="text-[13px] font-semibold">{nodes.length} items selected</p><p className="mt-1 font-mono text-xs text-muted-foreground">{formatBytes(nodes.reduce((s, x) => s + (x.size ?? folderInfo.get(x.id)?.bytes ?? 0), 0))}</p></div>
        ) : !target ? (
          <div className="p-4 text-[13px] text-muted-foreground">Select a file to see its details.</div>
        ) : (
          <>
            {target["@type"] === "Directory" ? <div className="flex h-40 items-center justify-center border-b bg-background"><KindIcon kind="folder" size={56} /></div>
              : <Thumb node={target} client={client} size={360} eager className="h-48 border-b" />}
            <div className="p-4">
              <h2 className="break-words text-[15px] font-semibold">{target.name}</h2>
              <dl className="mt-3">
                {row("Type", KIND_LABEL[kindOf(target)])}
                {target["@type"] === "Directory" ? row("Contains", `${folderInfo.get(target.id)?.items ?? 0} items`) : row("Size", <span className="font-mono text-xs">{formatBytes(target.size)}</span>)}
                {target["@type"] === "Directory" && row("Total size", <span className="font-mono text-xs">{formatBytes(folderInfo.get(target.id)?.bytes ?? 0)}</span>)}
                {row("Owner", <span className="inline-flex items-center gap-2"><PersonAvatar name={ownerName} email={ownerEmail} size={20} />Me</span>)}
                {row("Modified", <span className="font-mono text-xs">{target.modified ? new Date(target.modified).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : formatModified(target.modified)}</span>)}
                {target.created && row("Created", <span className="font-mono text-xs">{new Date(target.created).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>)}
                {row("Location", <span className="inline-flex flex-wrap items-center gap-x-1">
                  <button type="button" className="text-brand hover:underline" onClick={() => onGoto(null)}>My files</button>
                  {loc.map((f) => <span key={f.id} className="inline-flex items-center gap-1"><span className="text-muted-foreground">/</span><button type="button" className="text-brand hover:underline" onClick={() => onGoto(f.id)}>{f.name}</button></span>)}
                </span>)}
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => onAction("open", target)} className="pointer-coarse:h-11">{target["@type"] === "Directory" ? "Open" : "Preview"}</Button>
                {target["@type"] === "File" && <Button size="sm" variant="outline" onClick={() => onAction("download", target)} className="pointer-coarse:h-11"><Download />Download</Button>}
                {target["@type"] === "File" && <Button size="sm" variant="outline" onClick={() => onAction("email", target)} className="pointer-coarse:h-11"><Mail />Send by email</Button>}
                <Button size="sm" variant="outline" onClick={() => onAction("star", target)} className="pointer-coarse:h-11"><Star className={cn(starred && "fill-current")} />{starred ? "Unstar" : "Star"}</Button>
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  )
}

export function MovePicker({ nodes, moving, onPick, onClose }: { nodes: FileNode[]; moving: FileNode[]; onPick: (id: string | null) => void; onClose: () => void }) {
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const folders = useMemo(() => nodes.filter((n) => n["@type"] === "Directory"), [nodes])
  const [choice, setChoice] = useState<string | null | undefined>(undefined)
  const rows = useMemo(() => {
    const out: { id: string | null; name: string; depth: number }[] = [{ id: null, name: "My files", depth: 0 }]
    const walk = (parent: string | null, depth: number) => {
      for (const f of folders.filter((x) => x.parentId === parent).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) { out.push({ id: f.id, name: f.name, depth }); walk(f.id, depth + 1) }
    }
    walk(null, 1)
    return out
  }, [folders])
  const blocked = (id: string | null) => moving.some((m) => (id !== null && (m.id === id || (m["@type"] === "Directory" && isInside(byId, id, m.id)))) || m.parentId === id)
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="flex max-h-[min(560px,calc(100dvh-48px))] w-[440px] flex-col gap-0 p-0" data-move-picker>
        <DialogHeader className="border-b px-4 py-3"><DialogTitle className="text-[15px] font-semibold">Move {moving.length === 1 ? `“${moving[0]!.name}”` : `${moving.length} items`}</DialogTitle><DialogDescription className="text-[13px]">Choose a destination folder.</DialogDescription></DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-2" role="radiogroup" aria-label="Destination">
          {rows.map((r) => (
            <button key={r.id ?? "root"} type="button" role="radio" aria-checked={choice === r.id} disabled={blocked(r.id)} onClick={() => setChoice(r.id)} style={{ paddingInlineStart: 8 + r.depth * 16 }}
              className={cn("flex h-8 w-full items-center gap-2 rounded-md pe-2 text-start text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40", choice === r.id ? "bg-brand-tint font-semibold text-brand" : "hover:bg-panel")}>
              <Folder className="size-4 shrink-0 stroke-[1.5]" aria-hidden="true" /><span className="truncate">{r.name}</span>
            </button>
          ))}
        </div>
        <DialogFooter className="border-t px-4 py-3"><Button variant="ghost" onClick={onClose} className="pointer-coarse:h-11">Cancel</Button><Button disabled={choice === undefined || blocked(choice)} onClick={() => onPick(choice ?? null)} className="pointer-coarse:h-11">Move here</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function NameDialog({ title, label, initial, action, siblings, onSubmit, onClose }: { title: string; label: string; initial: string; action: string; siblings: string[]; onSubmit: (name: string) => Promise<void>; onClose: () => void }) {
  const [v, setV] = useState(initial)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const check = (x: string) => validateName(x) ?? (siblings.includes(x.trim()) ? `“${x.trim()}” already exists here.` : null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const bad = check(v)
    if (bad) { setErr(bad); return }
    setBusy(true)
    try { await onSubmit(v.trim()) } catch (x) { setErr(x instanceof Error ? x.message : "Couldn’t save."); setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent className="w-[400px] gap-4" aria-describedby={undefined}>
        <DialogHeader><DialogTitle className="text-[15px] font-semibold">{title}</DialogTitle></DialogHeader>
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="files-name-input" className="text-[13px] font-medium">{label}</label>
            <input id="files-name-input" autoFocus value={v} onChange={(e) => { setV(e.target.value); setErr(v ? check(e.target.value) : null) }} aria-invalid={err ? true : undefined} aria-describedby="files-name-error" autoComplete="off"
              className="h-8 rounded-md border bg-card px-2.5 text-[13px] outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 aria-invalid:border-destructive" />
            {err && <p id="files-name-error" role="alert" className="text-xs text-destructive">{err}</p>}
          </div>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose} disabled={busy} className="pointer-coarse:h-11">Cancel</Button><Button type="submit" disabled={busy} className="pointer-coarse:h-11">{action}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export { Key }
