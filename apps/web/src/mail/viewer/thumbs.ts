// Attachment thumbnails: images downscaled, PDFs rendered from page one. Cached per blob for the session.
import type { Attachment, JmapClient } from "@/jmap"
import { fetchBlob } from "@/mail/viewer/blob"
import { kindOf } from "@/mail/viewer/kinds"
import { pdfjs } from "@/mail/viewer/pdf"

const SIZE = 80 // CSS px; drawn at 2x
const cache = new Map<string, Promise<string | null>>()

async function fromImage(blob: Blob): Promise<string> {
  const url = URL.createObjectURL(blob)
  try {
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("decode")); i.src = url })
  const k = Math.min(1, (SIZE * 2) / Math.min(img.naturalWidth, img.naturalHeight))
  const c = document.createElement("canvas")
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k))
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height) // JPEG has no alpha
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL("image/jpeg", 0.8)
  } finally { URL.revokeObjectURL(url) }
}

async function fromPdf(blob: Blob): Promise<string> {
  const lib = await pdfjs()
  const loading = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) })
  const doc = await loading.promise
  try {
    const page = await doc.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const vp = page.getViewport({ scale: (SIZE * 2) / base.width })
    const c = document.createElement("canvas")
    c.width = Math.round(vp.width); c.height = Math.round(vp.height)
    const ctx = c.getContext("2d")!
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height)
    await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise
    return c.toDataURL("image/jpeg", 0.8)
  } finally { void loading.destroy() }
}

/** A small data URL for the attachment, or null when it has no thumbnail. */
export function thumbnail(a: Attachment, client: JmapClient): Promise<string | null> {
  const kind = kindOf(a)
  if ((kind !== "image" && kind !== "pdf") || (a.size ?? 0) > 12_000_000) return Promise.resolve(null)
  let p = cache.get(a.blobId)
  if (!p) {
    p = (async () => {
      const blob = await fetchBlob(client, a)
      return kind === "image" ? await fromImage(blob) : await fromPdf(blob)
    })().catch(() => null)
    cache.set(a.blobId, p)
  }
  return p
}
