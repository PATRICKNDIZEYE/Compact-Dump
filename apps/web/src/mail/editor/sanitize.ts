// Outgoing HTML: sanitising, quoting and the generated plain-text alternative.
import DOMPurify from "dompurify"

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/** Tags the editor can produce (plus a few common ones from pasted signatures). */
const ALLOWED_TAGS = ["p", "br", "b", "strong", "i", "em", "u", "s", "strike", "del", "a", "ul", "ol", "li", "blockquote", "h1", "h2", "h3", "hr", "img", "code", "pre", "div", "span", "table", "thead", "tbody", "tr", "td", "th"]
const ALLOWED_ATTR = ["href", "src", "alt", "title", "target", "rel", "width", "height", "colspan", "rowspan"]

let hookInstalled = false
function installHook() {
  if (hookInstalled) return
  hookInstalled = true
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") { node.setAttribute("target", "_blank"); node.setAttribute("rel", "noopener noreferrer") }
  })
}

/** Sanitise the HTML we are about to send. Scripts, handlers, styles and unknown tags are dropped. */
export function sanitizeOutgoing(html: string): string {
  installHook()
  return DOMPurify.sanitize(html, { ALLOWED_TAGS, ALLOWED_ATTR, KEEP_CONTENT: true })
}

/** Sanitise quoted history from a received message: like outgoing, and no images at all (no tracking pixels, no broken cid:). */
export function sanitizeQuote(html: string): string {
  installHook()
  return DOMPurify.sanitize(html, { ALLOWED_TAGS: ALLOWED_TAGS.filter((t) => t !== "img"), ALLOWED_ATTR: ALLOWED_ATTR.filter((a) => a !== "src"), KEEP_CONTENT: true })
}

/** Plain text to HTML paragraphs (escaped). */
export function textToHtml(text: string): string {
  const t = text.replace(/\r\n/g, "\n").trim()
  if (!t) return ""
  return t.split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`).join("")
}

/** Rich HTML to a readable plain-text alternative: lists as "- " / "1. ", quotes as "> ", links as "text (url)". */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html")
  const out: string[] = []
  const quote = (s: string) => s.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n")
  const walk = (node: Node, listIdx?: { n: number; ordered: boolean }): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/\s+/g, " ")
    if (node.nodeType !== Node.ELEMENT_NODE) return ""
    const el = node as HTMLElement
    const tag = el.tagName.toLowerCase()
    const kids = () => Array.from(el.childNodes).map((c) => walk(c)).join("")
    switch (tag) {
      case "br": return "\n"
      case "hr": return "\n---\n"
      case "img": return el.getAttribute("alt") ? `[${el.getAttribute("alt")}]` : ""
      case "a": {
        const href = el.getAttribute("href") ?? ""
        const text = kids().trim()
        return !href || href === text || href === `mailto:${text}` ? text : `${text} (${href})`
      }
      case "ul": case "ol": {
        const idx = { n: 0, ordered: tag === "ol" }
        return "\n" + Array.from(el.children).map((c) => walk(c, idx)).join("\n") + "\n"
      }
      case "li": {
        if (listIdx) listIdx.n++
        return `${listIdx?.ordered ? `${listIdx.n}. ` : "- "}${kids().trim()}`
      }
      case "blockquote": return "\n" + quote(blocks(el)) + "\n"
      case "p": case "div": case "h1": case "h2": case "h3": case "pre": case "tr": return "\n" + kids().trim() + "\n"
      case "td": case "th": return kids().trim() + "\t"
      default: return kids()
    }
  }
  const blocks = (el: Element) => Array.from(el.childNodes).map((c) => walk(c)).join("").replace(/\n{3,}/g, "\n\n").trim()
  out.push(blocks(doc.body))
  // A lone "--" line is the signature delimiter, which must keep its trailing space ("-- ").
  return out.join("").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/(^|\n)--(?=\n|$)/g, "$1-- ").trim()
}

export interface Quote { html: string; text: string }

/** Plain-text quote with "> " prefixes (matches the reader's quote folding). */
export function quoteText(text: string): string {
  return text.trimEnd().split("\n").map((l) => `> ${l}`).join("\n")
}

/** Build the quote for a reply: attribution line plus the original in a blockquote. */
export function replyQuote(who: string, when: string, origHtml: string | null, origText: string): Quote {
  const inner = origHtml ? sanitizeQuote(origHtml) : textToHtml(origText)
  return {
    html: `<p>On ${esc(when)}, ${esc(who)} wrote:</p><blockquote>${inner}</blockquote>`,
    text: `On ${when}, ${who} wrote:\n${quoteText(origHtml ? htmlToText(inner) : origText)}`,
  }
}

/** Build the quote for a forward: the standard header block plus the original body. */
export function forwardQuote(headerLines: string[], origHtml: string | null, origText: string): Quote {
  const inner = origHtml ? sanitizeQuote(origHtml) : textToHtml(origText)
  return {
    html: `<p>${headerLines.map(esc).join("<br>")}</p>${inner}`,
    text: `${headerLines.join("\n")}\n\n${origHtml ? htmlToText(inner) : origText}`,
  }
}

export interface InlineImage { blobId: string; cid: string; type: string; name: string }

/**
 * Turn editor HTML into what goes on the wire: images the editor uploaded (data-blob-id) become
 * `cid:` references with matching inline parts, then the whole thing is sanitised.
 */
export function prepareHtml(editorHtml: string): { html: string; inline: InlineImage[] } {
  const doc = new DOMParser().parseFromString(editorHtml, "text/html")
  const inline: InlineImage[] = []
  doc.querySelectorAll("img").forEach((img) => {
    const blobId = img.getAttribute("data-blob-id")
    const cid = img.getAttribute("data-cid")
    if (blobId && cid) {
      if (!inline.some((i) => i.cid === cid)) inline.push({ blobId, cid, type: img.getAttribute("data-type") || "image/png", name: img.getAttribute("data-name") || "image" })
      img.setAttribute("src", `cid:${cid}`)
      for (const a of ["data-blob-id", "data-cid", "data-type", "data-name"]) img.removeAttribute(a)
    } else if (!/^(https?:|cid:)/i.test(img.getAttribute("src") ?? "")) img.remove() // never leak local blob: or data: URLs
  })
  return { html: sanitizeOutgoing(doc.body.innerHTML), inline }
}

/** True when the editor has no real content (only empty paragraphs). */
export function isBlank(html: string): boolean {
  return !/<img\b/i.test(html) && !html.replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").trim()
}

/** Everything a send needs from the editor: sanitised HTML + generated plain text, quote appended to both. */
export function composeBody(editorHtml: string, quote?: Quote | null): { html: string; text: string; inline: InlineImage[] } {
  const { html, inline } = prepareHtml(editorHtml)
  const text = htmlToText(html)
  return {
    html: quote ? `${html}<div class="fllare_quote">${quote.html}</div>` : html,
    text: quote ? `${text}\n\n${quote.text}`.trim() : text,
    inline,
  }
}
