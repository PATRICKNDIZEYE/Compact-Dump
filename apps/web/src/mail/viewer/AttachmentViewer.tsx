// In-app attachment viewer: near full-screen dialog, flat. Images (zoom), PDF (pages, zoom), DOCX, XLSX/CSV, text and markdown.
// This file is loaded lazily; the heavy libraries (pdf.js, mammoth, SheetJS, marked) are loaded again lazily per file type.
import { ChevronLeft, ChevronRight, Download, FolderInput, Loader2, Minus, Plus, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"

import { cn } from "@/lib/utils"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { IconBtn } from "@/frame/bits"
import type { Attachment } from "@/jmap"
import { useClient } from "@/mail/editor/client"
import { sanitizeOutgoing } from "@/mail/editor/sanitize"
import { fileSize } from "@/mail/model"
import { fetchBlob } from "@/mail/viewer/blob"
import { kindOf } from "@/mail/viewer/kinds"
import { pdfjs } from "@/mail/viewer/pdf"
import { saveToFiles } from "@/mail/viewer/saveToFiles"

export interface ViewerProps {
  files: Attachment[]
  index: number
  onIndex: (i: number) => void
  onClose: () => void
  onDownload: (a: Attachment) => Promise<void>
  /** Called after Save to Files, to offer opening the Files app. */
  onOpenFiles?: () => void
  /** Files app: the file is already in Files, so hide "Save to Files", and call the counter "File" instead of "Attachment". */
  fromFiles?: boolean
}

type Blobish = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; url: string; buffer: () => Promise<ArrayBuffer> }

function useBlob(a: Attachment): Blobish {
  const client = useClient()
  const [s, setS] = useState<Blobish>({ state: "loading" })
  useEffect(() => {
    if (!client) { setS({ state: "error", message: "Not signed in." }); return }
    let live = true
    let url = ""
    setS({ state: "loading" })
    fetchBlob(client, a).then((blob) => {
      if (!live) return
      url = URL.createObjectURL(blob)
      setS({ state: "ready", url, buffer: () => blob.arrayBuffer() })
    }).catch((e) => { if (live) setS({ state: "error", message: e instanceof Error ? e.message : "Couldn’t load this file." }) })
    return () => { live = false; if (url) URL.revokeObjectURL(url) }
  }, [a.blobId, client]) // eslint-disable-line react-hooks/exhaustive-deps
  return s
}

const Bar = ({ children }: { children: React.ReactNode }) => <div className="flex h-10 shrink-0 items-center justify-center gap-1 border-b bg-background px-3 text-[13px] text-ink-2">{children}</div>
const Center = ({ children, role }: { children: React.ReactNode; role?: string }) => <div role={role} className="flex h-full items-center justify-center gap-2 p-6 text-center text-[13px] text-muted-foreground">{children}</div>

function Zoom({ z, set, min = 0.25, max = 4 }: { z: number; set: (z: number) => void; min?: number; max?: number }) {
  return (
    <span className="inline-flex items-center gap-1">
      <IconBtn label="Zoom out" keys="-" disabled={z <= min} onClick={() => set(Math.max(min, +(z - 0.25).toFixed(2)))}><Minus /></IconBtn>
      <button type="button" aria-label="Reset zoom" onClick={() => set(1)} className="h-7 min-w-12 rounded-md px-1 font-mono text-xs hover:bg-panel-2">{Math.round(z * 100)}%</button>
      <IconBtn label="Zoom in" keys="+" disabled={z >= max} onClick={() => set(Math.min(max, +(z + 0.25).toFixed(2)))}><Plus /></IconBtn>
    </span>
  )
}

function ImageView({ a, url }: { a: Attachment; url: string }) {
  const [z, setZ] = useState(1)
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Bar><Zoom z={z} set={setZ} /></Bar>
      <div tabIndex={0} aria-label="Image" className="min-h-0 flex-1 overflow-auto bg-panel-2 p-6 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setZ((v) => Math.min(4, Math.max(0.25, +(v - Math.sign(e.deltaY) * 0.25).toFixed(2)))) } }}>
        <img src={url} alt={a.name ?? "Image"} draggable={false} className={cn("mx-auto block border bg-card", z === 1 ? "max-h-full max-w-full object-contain" : "max-w-none")} style={z === 1 ? undefined : { width: `${z * 100}%` }} />
      </div>
    </div>
  )
}

function PdfView({ buffer }: { buffer: () => Promise<ArrayBuffer> }) {
  const [doc, setDoc] = useState<import("pdfjs-dist").PDFDocumentProxy | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [z, setZ] = useState(1)
  const canvas = useRef<HTMLCanvasElement>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    let loading: import("pdfjs-dist").PDFDocumentLoadingTask | null = null
    void (async () => {
      try {
        const [lib, buf] = await Promise.all([pdfjs(), buffer()])
        loading = lib.getDocument({ data: new Uint8Array(buf) })
        const d = await loading.promise
        if (live) setDoc(d)
      } catch { if (live) setErr("This PDF couldn’t be opened. Download it to view it.") }
    })()
    return () => { live = false; void loading?.destroy() }
  }, [buffer])

  // One canvas, so renders run one after another: a new render waits for the cancelled one to finish
  // (pdf.js refuses a second render on a canvas that is still being drawn, which left the page blank).
  const last = useRef<Promise<unknown>>(Promise.resolve())
  const [painted, setPainted] = useState<string | null>(null)
  useEffect(() => {
    if (!doc || !canvas.current || !box.current) return
    let task: { cancel: () => void; promise: Promise<unknown> } | null = null
    let live = true
    const prev = last.current
    last.current = (async () => {
      await prev
      if (!live) return
      const pg = await doc.getPage(page)
      if (!live) return
      // Wait for layout: inside a dialog that is still opening the box can measure 0.
      const b = box.current!
      for (let i = 0; i < 20 && b.clientWidth < 100 && live; i++) await new Promise((r) => requestAnimationFrame(r))
      if (!live) return
      const width = b.clientWidth - 48
      const base = pg.getViewport({ scale: 1 })
      const cssScale = Math.max(0.2, (width / base.width) * z)
      const dpr = window.devicePixelRatio || 1
      const vp = pg.getViewport({ scale: cssScale * dpr })
      const c = canvas.current!
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height)
      c.style.width = `${Math.floor(vp.width / dpr)}px`; c.style.height = `${Math.floor(vp.height / dpr)}px`
      const ctx = c.getContext("2d")!
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height)
      task = pg.render({ canvas: c, canvasContext: ctx, viewport: vp })
      const ok = await task.promise.then(() => true, () => false)
      if (ok && live) setPainted(`${page}`)
    })().catch(() => undefined)
    return () => { live = false; task?.cancel() }
  }, [doc, page, z])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === "INPUT") return
      if (e.key === "ArrowRight" || e.key === "PageDown") setPage((p) => Math.min(doc?.numPages ?? 1, p + 1))
      else if (e.key === "ArrowLeft" || e.key === "PageUp") setPage((p) => Math.max(1, p - 1))
      else if (e.key === "+" || e.key === "=") setZ((v) => Math.min(4, v + 0.25))
      else if (e.key === "-") setZ((v) => Math.max(0.5, v - 0.25))
    }
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  }, [doc])

  if (err) return <Center role="alert">{err}</Center>
  if (!doc) return <Center><Loader2 className="size-4 animate-spin" aria-hidden="true" />Opening PDF…</Center>
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Bar>
        <IconBtn label="Previous page" keys="←" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}><ChevronLeft /></IconBtn>
        <span className="inline-flex items-center gap-1.5">
          <input aria-label="Page number" inputMode="numeric" className="h-7 w-10 rounded-md border bg-background text-center font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring" value={page}
            onChange={(e) => { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= doc.numPages) setPage(n) }} />
          <span className="font-mono text-xs">of {doc.numPages}</span>
        </span>
        <IconBtn label="Next page" keys="→" disabled={page >= doc.numPages} onClick={() => setPage((p) => p + 1)}><ChevronRight /></IconBtn>
        <span className="mx-3 h-4 w-px bg-border" aria-hidden="true" />
        <Zoom z={z} set={setZ} min={0.5} />
      </Bar>
      <div ref={box} tabIndex={0} aria-label="PDF pages" className="min-h-0 flex-1 overflow-auto bg-panel-2 p-6 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" data-pdf-ready={doc ? "1" : undefined}>
        <canvas ref={canvas} aria-label={`Page ${page} of ${doc.numPages}`} data-painted={painted === `${page}` ? "1" : undefined} className="mx-auto block border" />
      </div>
    </div>
  )
}

function DocxView({ buffer }: { buffer: () => Promise<ArrayBuffer> }) {
  const [html, setHtml] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const [m, buf] = await Promise.all([import("mammoth/mammoth.browser"), buffer()])
        const r = await m.convertToHtml({ arrayBuffer: buf })
        if (live) setHtml(sanitizeOutgoing(r.value))
      } catch { if (live) setErr("This document couldn’t be opened. Download it to view it.") }
    })()
    return () => { live = false }
  }, [buffer])
  if (err) return <Center role="alert">{err}</Center>
  if (html === null) return <Center><Loader2 className="size-4 animate-spin" aria-hidden="true" />Opening document…</Center>
  return (
    <div tabIndex={0} aria-label="Document" className="h-full overflow-auto bg-panel-2 p-6 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
      <article className="docx-view mx-auto max-w-[800px] border bg-card px-12 py-10 text-[14px] leading-6 text-foreground [&_a]:text-brand [&_a]:underline [&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-medium [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-medium [&_h3]:mb-2 [&_h3]:text-base [&_h3]:font-medium [&_img]:max-w-full [&_li]:my-0.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:ps-6 [&_p]:my-2 [&_table]:my-3 [&_table]:border-collapse [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-6" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  )
}

const MAX_ROWS = 2000
const colName = (i: number) => { let s = ""; for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s; return s }

function SheetView({ buffer }: { buffer: () => Promise<ArrayBuffer> }) {
  const [book, setBook] = useState<{ names: string[]; rows: Record<string, string[][]> } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [tab, setTab] = useState(0)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const [X, buf] = await Promise.all([import("xlsx"), buffer()])
        const wb = X.read(new Uint8Array(buf), { type: "array", dense: true })
        const rows: Record<string, string[][]> = {}
        for (const n of wb.SheetNames) rows[n] = (X.utils.sheet_to_json(wb.Sheets[n]!, { header: 1, defval: "", raw: false }) as unknown[][]).map((r) => r.map((c) => String(c ?? "")))
        if (live) setBook({ names: wb.SheetNames, rows })
      } catch { if (live) setErr("This spreadsheet couldn’t be opened. Download it to view it.") }
    })()
    return () => { live = false }
  }, [buffer])
  if (err) return <Center role="alert">{err}</Center>
  if (!book) return <Center><Loader2 className="size-4 animate-spin" aria-hidden="true" />Opening spreadsheet…</Center>
  const name = book.names[tab] ?? book.names[0]!
  const all = book.rows[name] ?? []
  const rows = all.slice(0, MAX_ROWS)
  const cols = Math.min(60, Math.max(1, ...rows.map((r) => r.length)))
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div tabIndex={0} aria-label="Spreadsheet" className="min-h-0 flex-1 overflow-auto bg-card outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <table className="sheet-view border-collapse text-[13px]">
          <thead className="sticky top-0 bg-panel">
            <tr><th className="w-10 border-b border-e px-2 py-1 text-center font-mono text-[11px] font-normal text-muted-foreground" aria-label="Row" />
              {Array.from({ length: cols }, (_, i) => <th key={i} scope="col" className="min-w-24 border-b border-e px-2 py-1 text-start font-mono text-[11px] font-normal text-muted-foreground">{colName(i)}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={ri}>
                <th scope="row" className="sticky start-0 border-b border-e bg-panel px-2 py-1 text-center font-mono text-[11px] font-normal text-muted-foreground">{ri + 1}</th>
                {Array.from({ length: cols }, (_, ci) => <td key={ci} className="max-w-80 truncate border-b border-e px-2 py-1 whitespace-nowrap text-foreground">{r[ci] ?? ""}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Center>This sheet is empty.</Center>}
      </div>
      <div className="flex h-9 shrink-0 items-center gap-1 border-t bg-panel px-2" role="tablist" aria-label="Sheets">
        {book.names.map((n, i) => (
          <button key={n} type="button" role="tab" aria-selected={i === tab} onClick={() => setTab(i)}
            className={cn("h-7 max-w-48 truncate rounded-md px-2.5 text-[13px]", i === tab ? "bg-brand-tint font-semibold text-brand" : "text-ink-2 hover:bg-panel-2")}>{n}</button>
        ))}
        {all.length > MAX_ROWS && <span className="ms-auto text-xs text-muted-foreground">Showing the first {MAX_ROWS.toLocaleString()} of {all.length.toLocaleString()} rows. Download for the rest.</span>}
      </div>
    </div>
  )
}

function TextView({ buffer, markdown }: { buffer: () => Promise<ArrayBuffer>; markdown: boolean }) {
  const [out, setOut] = useState<{ text: string; html?: string; cut: boolean } | null>(null)
  useEffect(() => {
    let live = true
    void (async () => {
      const buf = await buffer()
      const cut = buf.byteLength > 2_000_000
      const text = new TextDecoder().decode(cut ? buf.slice(0, 2_000_000) : buf)
      let html: string | undefined
      if (markdown) { const { marked } = await import("marked"); html = sanitizeOutgoing(await marked.parse(text)) }
      if (live) setOut({ text, html, cut })
    })().catch(() => { if (live) setOut({ text: "This file couldn’t be read.", cut: false }) })
    return () => { live = false }
  }, [buffer, markdown])
  if (!out) return <Center><Loader2 className="size-4 animate-spin" aria-hidden="true" />Opening…</Center>
  return (
    <div tabIndex={0} aria-label="Document" className="h-full overflow-auto bg-panel-2 p-6 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
      <div className="mx-auto max-w-[860px] border bg-card px-8 py-6">
        {out.html !== undefined
          ? <article className="text-[14px] leading-6 [&_a]:text-brand [&_a]:underline [&_code]:rounded [&_code]:bg-panel [&_code]:px-1 [&_code]:font-mono [&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-medium [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:text-xl [&_h2]:font-medium [&_h3]:mt-3 [&_h3]:font-medium [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:ps-6 [&_p]:my-2 [&_pre]:overflow-auto [&_pre]:bg-panel [&_pre]:p-3 [&_ul]:list-disc [&_ul]:ps-6" dangerouslySetInnerHTML={{ __html: out.html }} />
          : <pre className="font-mono text-[13px] leading-5 break-words whitespace-pre-wrap">{out.text}</pre>}
        {out.cut && <p className="mt-4 text-xs text-muted-foreground">Showing the first 2 MB. Download for the rest.</p>}
      </div>
    </div>
  )
}

export default function AttachmentViewer(p: ViewerProps) {
  const client = useClient()
  const a = p.files[p.index]!
  const blob = useBlob(a)
  const kind = kindOf(a)
  const [busy, setBusy] = useState(false)
  const buffer = useMemo(() => (blob.state === "ready" ? blob.buffer : null), [blob.state === "ready" ? blob.url : ""]) // eslint-disable-line react-hooks/exhaustive-deps
  const many = p.files.length > 1

  const go = useCallback((d: number) => p.onIndex((p.index + d + p.files.length) % p.files.length), [p.index, p.files.length, p.onIndex]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!many) return
    const on = (e: KeyboardEvent) => {
      if (e.shiftKey && e.key === "ArrowRight") go(1)
      else if (e.shiftKey && e.key === "ArrowLeft") go(-1)
    }
    window.addEventListener("keydown", on)
    return () => window.removeEventListener("keydown", on)
  }, [go, many])

  const save = async () => {
    if (!client) return
    setBusy(true)
    try {
      const name = await saveToFiles(client, a)
      toast(`Saved to Files as “${name}”`, p.onOpenFiles ? { action: { label: "Open Files", onClick: p.onOpenFiles } } : undefined)
    } catch (e) { toast(e instanceof Error ? e.message : "Couldn’t save to Files.") } finally { setBusy(false) }
  }

  return (
    // Closing is deferred a tick so the same Esc keypress doesn't also reach the mail shortcuts and close the thread.
    <Dialog open onOpenChange={(o) => { if (!o) setTimeout(p.onClose, 0) }}>
      <DialogContent showCloseButton={false} aria-describedby="viewer-desc" data-viewer onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus() }} /* focus the dialog, not a toolbar button whose tooltip would then swallow Esc */
        className="flex h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-none flex-col gap-0 overflow-hidden rounded-lg p-0 max-sm:h-dvh max-sm:w-screen max-sm:rounded-none max-sm:pt-[env(safe-area-inset-top)] max-sm:pb-[env(safe-area-inset-bottom)] sm:max-w-none">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b ps-4 pe-2">
          <DialogTitle className="min-w-0 truncate text-[13px] font-semibold">{a.name || "Untitled"}</DialogTitle>
          <DialogDescription id="viewer-desc" className="shrink-0 font-mono text-xs text-muted-foreground">{fileSize(a.size)}</DialogDescription>
          {many && (
            <span className="ms-3 inline-flex items-center gap-0.5">
              <IconBtn label="Previous file" keys="⇧ ←" onClick={() => go(-1)}><ChevronLeft /></IconBtn>
              <span className="font-mono text-xs text-muted-foreground">{p.fromFiles ? "File" : "Attachment"} {p.index + 1} of {p.files.length}</span>
              <IconBtn label="Next file" keys="⇧ →" onClick={() => go(1)}><ChevronRight /></IconBtn>
            </span>
          )}
          <span className="ms-auto inline-flex items-center gap-1">
            {client && !p.fromFiles && <Button type="button" variant="ghost" size="sm" className="gap-1.5 text-[13px]" onClick={() => void save()} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <FolderInput />}Save to Files</Button>}
            <Button type="button" variant="ghost" size="sm" className="gap-1.5 text-[13px]" onClick={() => void p.onDownload(a)}><Download />Download</Button>
            <IconBtn label="Close" keys="Esc" size={32} onClick={p.onClose}><X /></IconBtn>
          </span>
        </header>
        <div className="min-h-0 flex-1" key={a.blobId}>
          {blob.state === "loading" && <Center><Loader2 className="size-4 animate-spin" aria-hidden="true" />Loading…</Center>}
          {blob.state === "error" && <Center role="alert">{blob.message}</Center>}
          {blob.state === "ready" && buffer && (
            kind === "image" ? <ImageView a={a} url={blob.url} />
            : kind === "pdf" ? <PdfView buffer={buffer} />
            : kind === "docx" ? <DocxView buffer={buffer} />
            : kind === "sheet" ? <SheetView buffer={buffer} />
            : kind === "markdown" || kind === "text" ? <TextView buffer={buffer} markdown={kind === "markdown"} />
            : <Center>No preview for this file type. Use Download.</Center>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
