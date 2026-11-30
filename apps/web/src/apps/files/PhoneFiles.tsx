// Files on phones and small tablets: media-query hooks, the "+" New menu, 64px rows and the action sheet.
import { Copy, Download, Eye, FolderInput, FolderPlus, FolderUp, Info, Mail, MoreHorizontal, Pencil, Plus, Star, Trash2, Upload, type LucideIcon } from "lucide-react"
import { useState, useSyncExternalStore } from "react"

import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Thumb, KindIcon, RenameInput, type NodeAction, type ViewProps } from "./FileViews"
import { formatBytes, formatModified, kindOf, KIND_LABEL } from "./model"
import type { FileNode } from "./api"

const mq = (q: string) => () => useSyncExternalStore(
  (cb) => { const m = window.matchMedia(q); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb) },
  () => window.matchMedia(q).matches, () => false,
)
export const useIsPhone = mq("(max-width: 767px)")
/** Phones and small tablets: the left nav collapses into chips and a "+" menu. */
export const useIsCompact = mq("(max-width: 1023px)")

/** The "+" button in the header: upload from this device, upload a folder, new folder. */
export function NewMenu({ onFolder, onUpload, onUploadFolder }: { onFolder: () => void; onUpload: () => void; onUploadFolder: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="New" data-files-new className="inline-flex size-9 shrink-0 items-center justify-center rounded-md text-foreground outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-panel-2 pointer-coarse:size-11 [&_svg]:size-5 [&_svg]:stroke-[1.5]"><Plus /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-lg [&_[role=menuitem]]:h-10 [&_[role=menuitem]]:text-sm pointer-coarse:[&_[role=menuitem]]:h-11">
        <DropdownMenuItem onSelect={onUpload}><Upload />Upload from device</DropdownMenuItem>
        <DropdownMenuItem onSelect={onUploadFolder}><FolderUp />Upload folder</DropdownMenuItem>
        <DropdownMenuItem onSelect={onFolder}><FolderPlus />New folder</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const ACTIONS: { a: NodeAction; label: string; icon: LucideIcon; file?: boolean; danger?: boolean }[] = [
  { a: "open", label: "Open", icon: Eye },
  { a: "download", label: "Download", icon: Download, file: true },
  { a: "email", label: "Send by email", icon: Mail, file: true },
  { a: "star", label: "Star", icon: Star },
  { a: "rename", label: "Rename", icon: Pencil },
  { a: "move", label: "Move to…", icon: FolderInput },
  { a: "copy", label: "Make a copy", icon: Copy, file: true },
  { a: "details", label: "Details", icon: Info },
  { a: "delete", label: "Delete", icon: Trash2, danger: true },
]

/** Bottom sheet of actions for one file or folder; 44px items. */
function ActionSheet({ n, starred, onClose, onAction }: { n: FileNode | null; starred: boolean; onClose: () => void; onAction: (a: NodeAction, n: FileNode) => void }) {
  const folder = n?.["@type"] === "Directory"
  return (
    <Sheet open={!!n} onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent side="bottom" className="max-h-[85svh] gap-0 rounded-t-xl p-0 pb-[env(safe-area-inset-bottom)]" data-files-sheet>
        <div className="border-b px-4 py-3 pe-12">
          <SheetTitle className="truncate text-[15px] font-medium">{n?.name}</SheetTitle>
          <SheetDescription className="font-mono text-xs">{n && (folder ? "Folder" : `${KIND_LABEL[kindOf(n)]} · ${formatBytes(n.size)}`)}</SheetDescription>
        </div>
        <div className="overflow-y-auto py-1">
          {n && ACTIONS.filter((x) => !x.file || !folder).map((x) => {
            const label = x.a === "open" ? (folder ? "Open" : "Preview") : x.a === "star" ? (starred ? "Remove star" : "Add star") : x.label
            return (
              <button key={x.a} type="button" onClick={() => { onClose(); onAction(x.a, n) }}
                className={cn("flex h-12 w-full items-center gap-3 px-4 text-start text-[15px] outline-none hover:bg-panel focus-visible:bg-panel [&_svg]:size-5 [&_svg]:stroke-[1.5]", x.danger ? "text-destructive" : "text-foreground")}>
                <x.icon aria-hidden="true" />{label}
              </button>
            )
          })}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** 64px rows: thumbnail or glyph, name, size and date; tap opens, the 44px button opens the action sheet. */
export function PhoneRows(p: ViewProps) {
  const [sheet, setSheet] = useState<FileNode | null>(null)
  return (
    <div role="list" aria-label="Files" className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-files-list data-files-phone>
      {p.nodes.map((n) => {
        const folder = n["@type"] === "Directory"
        const starred = p.starred.has(n.id)
        const info = p.folderInfo.get(n.id)
        const meta = folder ? (info ? `${info.items} ${info.items === 1 ? "item" : "items"}` : "Folder") : formatBytes(n.size)
        return (
          <div key={n.id} role="listitem" data-file-row data-node-id={n.id} data-kind={folder ? "folder" : "file"} className="relative flex h-16 items-center border-b border-border/70">
            {p.renaming === n.id ? (
              <div className="flex min-w-0 flex-1 items-center gap-3 ps-4 pe-3">
                <KindIcon kind={kindOf(n)} size={24} />
                <RenameInput n={n} onRename={p.onRename} onCancel={p.onCancelRename} className="h-11 text-base" />
              </div>
            ) : (
              <button type="button" onClick={() => p.onOpen(n)} aria-label={`${folder ? "Open folder" : "Preview"} ${n.name}`}
                className="flex h-full min-w-0 flex-1 items-center gap-3 ps-4 text-start outline-none focus-visible:bg-panel active:bg-panel">
                {folder || kindOf(n) !== "image" ? <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-panel"><KindIcon kind={kindOf(n)} size={22} /></span>
                  : <Thumb node={n} client={p.client} size={80} className="size-10 shrink-0 rounded-md" />}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="files-name flex min-w-0 items-center gap-1.5 text-[15px] font-medium"><span className="truncate">{n.name}</span>{starred && <Star className="size-3.5 shrink-0 fill-current stroke-[1.5] text-ink-2" aria-label="Starred" />}</span>
                  <span className="truncate font-mono text-xs text-muted-foreground">{meta} · {formatModified(n.modified)}{p.locationOf ? ` · ${p.locationOf(n)}` : ""}</span>
                </span>
              </button>
            )}
            <button type="button" aria-label={`More actions for ${n.name}`} onClick={() => setSheet(n)}
              className="me-1 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-ink-2 outline-none hover:bg-panel-2 focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-5 [&_svg]:stroke-[1.5]"><MoreHorizontal /></button>
          </div>
        )
      })}
      <ActionSheet n={sheet} starred={sheet ? p.starred.has(sheet.id) : false} onClose={() => setSheet(null)} onAction={p.onAction} />
    </div>
  )
}
