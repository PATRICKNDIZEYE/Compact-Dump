// Files: pure helpers (kinds, filters, sorting, paths, sizes). Covered by model.test.ts.
import type { FileNode } from "./api"

export type Kind = "folder" | "doc" | "sheet" | "slide" | "pdf" | "image" | "video" | "audio" | "archive" | "code" | "other"
export const KIND_LABEL: Record<Kind, string> = { folder: "Folder", doc: "Document", sheet: "Spreadsheet", slide: "Presentation", pdf: "PDF", image: "Image", video: "Video", audio: "Audio", archive: "Archive", code: "Text and code", other: "Other" }
export const FILTER_KINDS: Kind[] = ["folder", "doc", "sheet", "slide", "pdf", "image", "video", "audio", "archive"]

const ext = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase() : "")

export function kindOf(n: Pick<FileNode, "@type" | "name" | "mediaType">): Kind {
  if (n["@type"] === "Directory") return "folder"
  const t = (n.mediaType ?? "").toLowerCase(), e = ext(n.name)
  if (t === "application/pdf" || e === "pdf") return "pdf"
  if (t.startsWith("image/") || /^(png|jpe?g|gif|webp|avif|bmp|svg|heic)$/.test(e)) return "image"
  if (t.startsWith("video/") || /^(mp4|mov|mkv|webm|avi)$/.test(e)) return "video"
  if (t.startsWith("audio/") || /^(mp3|wav|m4a|flac|ogg)$/.test(e)) return "audio"
  if (t.includes("spreadsheet") || t.includes("ms-excel") || t === "text/csv" || /^(xlsx?|csv|ods|numbers)$/.test(e)) return "sheet"
  if (t.includes("presentation") || t.includes("powerpoint") || /^(pptx?|odp|key)$/.test(e)) return "slide"
  if (t.includes("wordprocessing") || t === "application/msword" || /^(docx?|odt|rtf|pages)$/.test(e)) return "doc"
  if (t.includes("zip") || t.includes("compressed") || t.includes("tar") || /^(zip|gz|tar|7z|rar)$/.test(e)) return "archive"
  if (t.startsWith("text/") || /^(txt|md|json|xml|ya?ml|log|ics|html|css|js|ts)$/.test(e)) return "code"
  return "other"
}

export function formatBytes(n?: number): string {
  if (n === undefined || n === null) return "—"
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`
  return `${(n / 1024 ** 3).toFixed(2)} GB`
}

export function formatModified(iso?: string, now = new Date()): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) })
}

export function relative(iso?: string, now = new Date()): string {
  if (!iso) return ""
  const s = Math.round((now.getTime() - new Date(iso).getTime()) / 1000)
  if (s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  const d = Math.floor(s / 86400)
  return d < 30 ? `${d}d ago` : formatModified(iso, now)
}

export type Modified = "any" | "today" | "week" | "month" | "year"
export const MODIFIED_LABEL: Record<Modified, string> = { any: "Any time", today: "Today", week: "Last 7 days", month: "Last 30 days", year: "This year" }
export function inModified(iso: string | undefined, m: Modified, now = new Date()): boolean {
  if (m === "any") return true
  if (!iso) return false
  const t = new Date(iso).getTime()
  if (m === "today") return t >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  if (m === "year") return t >= new Date(now.getFullYear(), 0, 1).getTime()
  return now.getTime() - t <= (m === "week" ? 7 : 30) * 86400000
}

export type SortKey = "name" | "modified" | "size"
export interface Sort { key: SortKey; dir: "asc" | "desc" }
export function sortNodes(list: FileNode[], s: Sort): FileNode[] {
  const k = s.dir === "asc" ? 1 : -1
  return [...list].sort((a, b) => {
    const f = Number(a["@type"] === "Directory") - Number(b["@type"] === "Directory")
    if (f) return -f
    let r = 0
    if (s.key === "modified") r = (a.modified ?? "").localeCompare(b.modified ?? "")
    else if (s.key === "size") r = (a.size ?? 0) - (b.size ?? 0)
    else r = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    return r * k || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
  })
}

/** Chain of folders from the root down to (and including) `id`. */
export function pathTo(byId: Map<string, FileNode>, id: string | null): FileNode[] {
  const out: FileNode[] = []
  let cur = id ? byId.get(id) : undefined
  while (cur && out.length < 64) { out.unshift(cur); cur = cur.parentId ? byId.get(cur.parentId) : undefined }
  return out
}

/** True when `id` is `ancestor` or sits anywhere below it (a folder can't move into itself). */
export function isInside(byId: Map<string, FileNode>, id: string | null, ancestor: string): boolean {
  return pathTo(byId, id).some((n) => n.id === ancestor)
}

/** Number of files and folders directly or indirectly under each folder, and total bytes. */
export function folderStats(nodes: FileNode[]): Map<string, { items: number; bytes: number }> {
  const kids = new Map<string | null, FileNode[]>()
  for (const n of nodes) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n])
  const out = new Map<string, { items: number; bytes: number }>()
  const walk = (id: string): { items: number; bytes: number } => {
    const hit = out.get(id); if (hit) return hit
    let items = 0, bytes = 0
    for (const c of kids.get(id) ?? []) { items++; if (c["@type"] === "Directory") { const s = walk(c.id); items += s.items; bytes += s.bytes } else bytes += c.size ?? 0 }
    const r = { items, bytes }; out.set(id, r); return r
  }
  for (const n of nodes) if (n["@type"] === "Directory") walk(n.id)
  return out
}
