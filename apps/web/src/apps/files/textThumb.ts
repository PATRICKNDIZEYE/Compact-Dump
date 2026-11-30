// Small text thumbnails for text, markdown and DOCX files: the first few lines of the file.
// Fetches go through the shared request queue (four at a time) so a folder full of notes never bursts the server.
import { authHeaders, fillTemplate, requestQueue, type JmapClient } from "@/jmap"
import type { FileNode } from "./api"

const MAX_TEXT = 64 * 1024
const MAX_DOCX = 2 * 1024 * 1024
const LINES = 8
const cache = new Map<string, Promise<string | null>>()

const ext = (n: string) => (n.includes(".") ? n.split(".").pop()!.toLowerCase() : "")
export type TextKind = "text" | "docx" | null
export function textKind(n: Pick<FileNode, "@type" | "name" | "mediaType" | "size">): TextKind {
  if (n["@type"] === "Directory") return null
  const t = (n.mediaType ?? "").toLowerCase(), e = ext(n.name)
  if (e === "docx" || t === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") return (n.size ?? 0) > MAX_DOCX ? null : "docx"
  if (t === "text/plain" || t === "text/markdown" || /^(txt|md|markdown)$/.test(e)) return "text"
  return null
}

// Fetches go through the shared request queue (four at a time) so a folder full of notes never bursts the server.
const queued = requestQueue

async function open(client: JmapClient, n: FileNode): Promise<Response> {
  const url = fillTemplate(client.session.downloadUrl, { accountId: client.accountId, blobId: n.blobId!, name: n.name, type: n.mediaType ?? "application/octet-stream" })
  const res = await fetch(url, { headers: authHeaders() })
  if (!res.ok) throw new Error(String(res.status))
  return res
}

async function head(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return (await res.text()).slice(0, MAX_TEXT)
  const parts: Uint8Array[] = []
  let got = 0
  while (got < MAX_TEXT) {
    const { done, value } = await reader.read()
    if (done || !value) break
    parts.push(value); got += value.length
  }
  void reader.cancel().catch(() => undefined)
  const all = new Uint8Array(got)
  let o = 0
  for (const p of parts) { all.set(p, o); o += p.length }
  return new TextDecoder().decode(all)
}

const clean = (raw: string) => raw
  .replace(/^---\n[\s\S]*?\n---\n/, "")
  .split(/\r?\n/).map((l) => l.replace(/^#{1,6}\s+/, "").replace(/[*_`>]/g, "").trimEnd()).filter((l) => l.trim()).slice(0, LINES).map((l) => l.slice(0, 80)).join("\n")

/** The first lines of the file, or null when it can't be read (callers fall back to the icon). */
export function textPreview(client: JmapClient, n: FileNode): Promise<string | null> {
  const kind = textKind(n)
  if (!kind || !n.blobId) return Promise.resolve(null)
  const key = `${n.blobId}`
  let p = cache.get(key)
  if (!p) {
    p = queued(async () => {
      const res = await open(client, n)
      if (kind === "text") return clean(await head(res)) || null
      const m = (await import("mammoth/mammoth.browser")) as unknown as { extractRawText: (i: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> }
      const r = await m.extractRawText({ arrayBuffer: await res.arrayBuffer() })
      return clean(r.value) || null
    }).catch(() => null)
    cache.set(key, p)
  }
  return p
}
