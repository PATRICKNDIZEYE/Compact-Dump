// What the in-app viewer can show, decided from the media type and the file extension.
import type { Attachment } from "@/jmap"

export type Kind = "image" | "pdf" | "docx" | "sheet" | "markdown" | "text" | null

const ext = (n?: string | null) => (n?.split(".").pop() ?? "").toLowerCase()

export function kindOf(a: Pick<Attachment, "name" | "type">): Kind {
  const t = (a.type ?? "").toLowerCase(), e = ext(a.name)
  if (/^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(t) || /^(png|jpe?g|gif|webp|avif|bmp)$/.test(e)) return "image"
  if (t === "application/pdf" || e === "pdf") return "pdf"
  if (t.includes("wordprocessingml") || e === "docx") return "docx"
  if (t.includes("spreadsheetml") || t === "application/vnd.ms-excel" || t === "text/csv" || /^(xlsx|xls|csv)$/.test(e)) return "sheet"
  if (t === "text/markdown" || e === "md" || e === "markdown") return "markdown"
  if (t.startsWith("text/") || /^(txt|log|json|xml|ics|yml|yaml|ini|conf)$/.test(e) || t === "application/json") return "text"
  return null
}
export const previewable = (a: Pick<Attachment, "name" | "type">) => kindOf(a) !== null
