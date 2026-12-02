// The bridge to the product's legal documents (apps/web/src/legal): one source, two renderers. The product
// renders them in React at app/legal/*; the site renders the same blocks as static HTML at /legal/*.
import { LEGAL_DOCS, legalDoc, type Block, type LegalDoc } from "@web/legal/documents"
import { LEGAL_UPDATED, LEGAL_VERSIONS } from "@web/legal/versions"
import { rebrandText } from "./site.ts"

export { LEGAL_DOCS, legalDoc, LEGAL_UPDATED, LEGAL_VERSIONS }
export type { Block, LegalDoc }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** The product's inline markup (**bold** and [label](href)) as safe HTML, with the brand applied. */
export function inline(text: string): string {
  const t = rebrandText(text)
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let out = "", last = 0, m: RegExpExecArray | null
  while ((m = re.exec(t))) {
    out += esc(t.slice(last, m.index))
    if (m[1]) out += `<b class="font-medium text-foreground">${esc(m[1])}</b>`
    else out += `<a class="link" href="${esc(m[3])}">${esc(m[2])}</a>`
    last = m.index + m[0].length
  }
  return out + esc(t.slice(last))
}
