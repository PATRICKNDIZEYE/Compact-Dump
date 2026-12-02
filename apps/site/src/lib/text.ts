// Content strings → safe HTML. Tokens: {{brand}}, {{key}}, {{domain}}, {{securityEmail}}, {{salesEmail}},
// {{supportEmail}}. Inline markup: **bold**, `code`, [label](href). Everything else is escaped.
import { brand } from "../brand.ts"
import { rebrandText } from "../site.ts"

export const tokens = (s: string) =>
  rebrandText(s)
    .replace(/\{\{brand\}\}/g, brand.name)
    .replace(/\{\{key\}\}/g, brand.key)
    .replace(/\{\{domain\}\}/g, brand.domain)
    .replace(/\{\{securityEmail\}\}/g, brand.email.security)
    .replace(/\{\{salesEmail\}\}/g, brand.email.sales)
    .replace(/\{\{supportEmail\}\}/g, brand.email.support)

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export function rich(s: string): string {
  const t = tokens(s)
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g
  let out = "", last = 0, m: RegExpExecArray | null
  while ((m = re.exec(t))) {
    out += esc(t.slice(last, m.index))
    if (m[1]) out += `<b class="font-medium text-foreground">${esc(m[1])}</b>`
    else if (m[2]) out += `<code class="rounded-sm border bg-muted px-1 py-px font-mono text-[0.85em]">${esc(m[2])}</code>`
    else out += `<a class="link" href="${esc(m[4])}">${esc(m[3])}</a>`
    last = m.index + m[0].length
  }
  return out + esc(t.slice(last))
}

/** Plain text (for meta tags and structured data). */
export const plain = (s: string) => tokens(s).replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
