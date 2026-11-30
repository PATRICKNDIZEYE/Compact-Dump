// "Attach from Files": a picker over the same tree as the Files app (spec §11). Multi-select; returns the
// blobs so the composer can attach them (a file's blob works as an attachment in the same account).
import { ChevronRight, Loader2 } from "lucide-react"
import { useEffect, useMemo, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { JmapClient } from "@/jmap"
import { listAll, type FileNode } from "./api"
import { KindIcon } from "./FileViews"
import { formatBytes, formatModified, kindOf, pathTo, sortNodes } from "./model"

export interface Picked { blobId: string; name: string; type: string; size: number }

export default function FilePicker({ client, onPick, onClose }: { client: JmapClient; onPick: (files: Picked[]) => void; onClose: () => void }) {
  const [nodes, setNodes] = useState<FileNode[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [folder, setFolder] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  useEffect(() => { listAll(client).then(setNodes).catch((e) => setError(e instanceof Error ? e.message : "Couldn’t load your files.")) }, [client])
  const byId = useMemo(() => new Map((nodes ?? []).map((n) => [n.id, n])), [nodes])
  const list = useMemo(() => sortNodes((nodes ?? []).filter((n) => n.parentId === folder), { key: "name", dir: "asc" }), [nodes, folder])
  const trail = pathTo(byId, folder)
  const chosen = (nodes ?? []).filter((n) => sel.has(n.id) && n.blobId)
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="flex h-[480px] w-[720px] max-w-[calc(100vw-32px)] flex-col gap-0 p-0 sm:max-w-[720px]" data-file-picker>
        <DialogHeader className="shrink-0 border-b px-4 py-3">
          <DialogTitle className="text-[15px] font-semibold">Attach from Files</DialogTitle>
          <DialogDescription className="sr-only">Choose files from your storage to attach.</DialogDescription>
          <nav aria-label="Folder" className="flex flex-wrap items-center text-[13px]">
            {[{ id: null as string | null, name: "My files" }, ...trail.map((f) => ({ id: f.id as string | null, name: f.name }))].map((s, i) => (
              <span key={s.id ?? "root"} className="inline-flex items-center">{i > 0 && <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}
                <button type="button" onClick={() => setFolder(s.id)} className="h-6 rounded px-1.5 hover:bg-panel">{s.name}</button></span>
            ))}
          </nav>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {error ? <p role="alert" className="p-4 text-[13px] text-destructive">{error}</p> : !nodes ? <p className="flex items-center gap-2 p-4 text-[13px] text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading…</p>
            : !list.length ? <p className="p-4 text-[13px] text-muted-foreground">This folder is empty.</p>
            : list.map((n) => {
              const folderNode = n["@type"] === "Directory"
              return (
                <div key={n.id} data-picker-row className={cn("flex h-10 items-center gap-3 border-b border-border/70 px-4 text-[13px]", sel.has(n.id) ? "bg-brand-tint" : "hover:bg-panel")}>
                  {folderNode ? <span className="w-4" /> : <Checkbox checked={sel.has(n.id)} aria-label={`Select ${n.name}`} className="size-4 rounded-[4px] border-line-strong bg-card"
                    onCheckedChange={(v) => setSel((s) => { const x = new Set(s); if (v) x.add(n.id); else x.delete(n.id); return x })} />}
                  <button type="button" onClick={() => (folderNode ? setFolder(n.id) : setSel((s) => { const x = new Set(s); if (x.has(n.id)) x.delete(n.id); else x.add(n.id); return x }))} className="flex min-w-0 flex-1 items-center gap-2.5 text-start">
                    <KindIcon kind={kindOf(n)} /><span className="min-w-0 truncate font-medium">{n.name}</span>
                  </button>
                  <span className="font-mono text-xs text-muted-foreground">{folderNode ? "" : formatBytes(n.size)}</span>
                  <span className="w-16 text-end font-mono text-xs text-muted-foreground">{formatModified(n.modified)}</span>
                </div>
              )
            })}
        </div>
        <DialogFooter className="shrink-0 border-t px-4 py-3 sm:justify-between">
          <span className="self-center text-xs text-muted-foreground">{chosen.length ? `${chosen.length} selected · ${formatBytes(chosen.reduce((t, n) => t + (n.size ?? 0), 0))}` : ""}</span>
          <div className="flex gap-2"><Button variant="ghost" onClick={onClose} className="pointer-coarse:h-11">Cancel</Button>
            <Button disabled={!chosen.length} onClick={() => onPick(chosen.map((n) => ({ blobId: n.blobId!, name: n.name, type: n.mediaType ?? "application/octet-stream", size: n.size ?? 0 })))} className="pointer-coarse:h-11">Attach {chosen.length || ""}</Button></div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
