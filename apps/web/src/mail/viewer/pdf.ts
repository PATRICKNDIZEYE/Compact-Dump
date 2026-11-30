// pdf.js, loaded on first use (the library and its worker are separate chunks).
let lib: Promise<typeof import("pdfjs-dist")> | null = null

export function pdfjs() {
  lib ??= (async () => {
    const m = await import("pdfjs-dist")
    m.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default
    return m
  })()
  return lib
}
