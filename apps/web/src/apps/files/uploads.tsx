// Upload queue (spec §8): progress per file, cancel, retry, folders recreated from dropped or picked trees,
// and the tray that shows it all. At most three transfers run at once.
import { Check, ChevronDown, ChevronUp, RotateCw, X } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import { IconBtn } from "@/frame/bits"
import type { JmapClient } from "@/jmap"
import { createFolder, createFromBlob, uploadBlob, type FileNode, type Quota } from "./api"
import { formatBytes } from "./model"

export interface Queued { file: File; path: string[] }
export interface UploadItem {
  key: string
  name: string
  size: number
  parentId: string | null
  /** Folder names below `parentId` the file belongs in. */
  path: string[]
  file: File
  status: "queued" | "uploading" | "done" | "failed" | "cancelled"
  progress: number
  error?: string
  nodeId?: string
}

const readAll = (r: FileSystemDirectoryReader) => new Promise<FileSystemEntry[]>((res, rej) => {
  const out: FileSystemEntry[] = []
  const next = () => r.readEntries((es) => { if (!es.length) res(out); else { out.push(...es); next() } }, rej)
  next()
})
const fileOf = (e: FileSystemFileEntry) => new Promise<File>((res, rej) => e.file(res, rej))

/** Files and whole folders from a drop. Falls back to the plain file list where entries aren't available. */
export async function collectDropped(dt: DataTransfer): Promise<Queued[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e)
  if (!entries.length) return [...dt.files].map((file) => ({ file, path: [] }))
  const out: Queued[] = []
  const walk = async (e: FileSystemEntry, path: string[]) => {
    if (e.isFile) { try { out.push({ file: await fileOf(e as FileSystemFileEntry), path }) } catch { /* unreadable, skip */ } }
    else if (e.isDirectory) for (const c of await readAll((e as FileSystemDirectoryEntry).createReader())) await walk(c, [...path, e.name])
  }
  for (const e of entries) await walk(e, [])
  return out
}

/** Files chosen with the folder picker carry their relative path. */
export const fromPicker = (list: FileList): Queued[] => [...list].map((file) => {
  const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath
  return { file, path: rel ? rel.split("/").slice(0, -1) : [] }
})

export function useUploads(client: JmapClient, getNodes: () => FileNode[], quota: Quota | null, hooks: { onNode: (n: FileNode) => void; onDone: (count: number) => void }) {
  const [items, setItems] = useState<UploadItem[]>([])
  const ctl = useRef(new Map<string, AbortController>())
  const running = useRef(0)
  const itemsRef = useRef<UploadItem[]>([])
  const folderCache = useRef(new Map<string, string>())
  const batch = useRef({ ok: 0, total: 0 })
  const used = useRef(quota?.used ?? 0)
  useEffect(() => { used.current = quota?.used ?? 0 }, [quota])
  const set = useCallback((key: string, patch: Partial<UploadItem>) => {
    itemsRef.current = itemsRef.current.map((i) => (i.key === key ? { ...i, ...patch } : i))
    setItems(itemsRef.current)
  }, [])

  const ensurePath = useCallback(async (parentId: string | null, path: string[]): Promise<string | null> => {
    let cur = parentId
    for (const name of path) {
      const ck = `${cur ?? "root"}/${name}`
      let id = folderCache.current.get(ck)
      if (!id) {
        const hit = getNodes().find((n) => n.parentId === cur && n["@type"] === "Directory" && n.name === name)
        if (hit) id = hit.id
        else {
          id = await createFolder(client, cur, name)
          hooks.onNode({ id, parentId: cur, "@type": "Directory", name })
        }
        folderCache.current.set(ck, id)
      }
      cur = id
    }
    return cur
  }, [client, getNodes, hooks])

  const pump = useCallback(() => {
    while (running.current < 3) {
      const next = itemsRef.current.find((i) => i.status === "queued")
      if (!next) break
      running.current++
      const ac = new AbortController()
      ctl.current.set(next.key, ac)
      set(next.key, { status: "uploading", progress: 0 })
      void (async () => {
        try {
          if (quota?.limit && used.current + next.size > quota.limit) throw new Error("Storage is full. Free some space and try again.")
          const dest = await ensurePath(next.parentId, next.path)
          const blob = await uploadBlob(client, next.file, (f) => set(next.key, { progress: f }), ac.signal)
          const node = await createFromBlob(client, dest, next.name, blob)
          used.current += next.size
          hooks.onNode(node)
          batch.current.ok++
          set(next.key, { status: "done", progress: 1, nodeId: node.id })
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") set(next.key, { status: "cancelled" })
          else set(next.key, { status: "failed", error: e instanceof Error ? e.message : "Upload failed." })
        } finally {
          ctl.current.delete(next.key)
          running.current--
          pump()
          if (!running.current && !itemsRef.current.some((i) => i.status === "queued")) { if (batch.current.ok) hooks.onDone(batch.current.ok); batch.current = { ok: 0, total: 0 } }
        }
      })()
    }
  }, [client, ensurePath, hooks, quota, set])

  const add = useCallback((files: Queued[], parentId: string | null) => {
    const stamp = Date.now()
    const fresh: UploadItem[] = files.map((q, i) => ({ key: `${stamp}-${i}-${q.file.name}`, name: q.file.name, size: q.file.size, parentId, path: q.path, file: q.file, status: "queued", progress: 0 }))
    itemsRef.current = [...itemsRef.current.filter((i) => i.status === "queued" || i.status === "uploading" || i.status === "failed"), ...fresh]
    setItems(itemsRef.current)
    batch.current.total += fresh.length
    pump()
  }, [pump])

  const cancel = (key: string) => { const c = ctl.current.get(key); if (c) c.abort(); else set(key, { status: "cancelled" }) }
  const retry = (key: string) => { set(key, { status: "queued", progress: 0, error: undefined }); pump() }
  const clear = () => { itemsRef.current = itemsRef.current.filter((i) => i.status === "queued" || i.status === "uploading"); setItems(itemsRef.current) }
  return { items, add, cancel, retry, clear }
}

export function UploadTray({ items, onCancel, onRetry, onClear, onShow }: { items: UploadItem[]; onCancel: (k: string) => void; onRetry: (k: string) => void; onClear: () => void; onShow: (n: UploadItem) => void }) {
  const [open, setOpen] = useState(true)
  if (!items.length) return null
  const active = items.filter((i) => i.status === "uploading" || i.status === "queued").length
  const failed = items.filter((i) => i.status === "failed").length
  const title = active ? `Uploading ${active} ${active === 1 ? "item" : "items"}` : failed ? `${failed} ${failed === 1 ? "upload" : "uploads"} failed` : `${items.filter((i) => i.status === "done").length} uploaded`
  return (
    <section aria-label="Uploads" data-upload-tray className="absolute inset-x-3 bottom-3 z-30 overflow-hidden md:inset-x-auto md:end-4 md:bottom-4 md:w-[360px] rounded-lg border bg-popover text-popover-foreground">
      <header className="flex h-10 items-center gap-1 border-b ps-3 pe-1 pointer-coarse:h-12">
        <h2 className="flex-1 text-[13px] font-semibold" aria-live="polite">{title}</h2>
        <IconBtn label={open ? "Collapse uploads" : "Expand uploads"} onClick={() => setOpen(!open)}>{open ? <ChevronDown /> : <ChevronUp />}</IconBtn>
        {!active && <IconBtn label="Close uploads" onClick={onClear}><X /></IconBtn>}
      </header>
      {open && (
        <ul className="max-h-[216px] overflow-y-auto">
          {items.map((i) => (
            <li key={i.key} data-upload={i.status} className="relative flex h-9 items-center gap-2 px-3 text-[13px] pointer-coarse:h-12">
              <span className={cn("min-w-0 flex-1 truncate", i.status === "failed" && "text-destructive", i.status === "cancelled" && "text-muted-foreground")} title={i.error}>{i.name}</span>
              <span className="shrink-0 font-mono text-xs text-muted-foreground">
                {i.status === "uploading" ? `${Math.round(i.progress * 100)}%` : i.status === "queued" ? "Waiting" : i.status === "failed" ? "Failed" : i.status === "cancelled" ? "Cancelled" : formatBytes(i.size)}
              </span>
              {i.status === "done" && <button type="button" aria-label={`Uploaded ${i.name}. Show in folder`} onClick={() => onShow(i)} className="inline-flex size-6 items-center justify-center rounded text-brand hover:bg-panel-2 pointer-coarse:size-11"><Check className="size-4" /></button>}
              {(i.status === "uploading" || i.status === "queued") && <IconBtn label={`Cancel ${i.name}`} onClick={() => onCancel(i.key)}><X /></IconBtn>}
              {i.status === "failed" && <IconBtn label={`Retry ${i.name}`} onClick={() => onRetry(i.key)}><RotateCw /></IconBtn>}
              {i.status === "uploading" && <span className="absolute inset-x-3 bottom-0 h-[3px] bg-panel-2"><span className="block h-full bg-brand" style={{ width: `${i.progress * 100}%` }} /></span>}
            </li>
          ))}
          {items.some((i) => i.status === "failed") && <li className="px-3 pb-2 text-xs text-destructive">{items.find((i) => i.status === "failed")?.error}</li>}
        </ul>
      )}
    </section>
  )
}
