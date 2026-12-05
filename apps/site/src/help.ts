// The help center: markdown articles in src/content/help, with {{brand}} tokens resolved at build time.
import { tokens } from "./lib/text.ts"

export interface HelpMeta { id: string; title: string; summary: string; keywords: string; category: string; order: number; updated: string }
interface MdModule { frontmatter: HelpMeta; compiledContent: () => string | Promise<string> }
const mods = import.meta.glob<MdModule>("./content/help/*.md", { eager: true })

export const CATEGORIES = ["Getting started", "Your domain", "DNS by registrar", "Mail apps", "Moving in", "Mail and calendar", "Security and sign-in", "Admin", "Delivery", "Assistant"] as const
export const CATEGORY_NOTE: Record<string, string> = {
  "Getting started": "Create a workspace, prove your domain, invite your team.",
  "Your domain": "The records, what they do, and switching MX.",
  "DNS by registrar": "Where to add the records at your DNS host.",
  "Mail apps": "Apple Mail, Outlook, Thunderbird and phones.",
  "Moving in": "Importing mail, contacts and calendars.",
  "Mail and calendar": "Split inbox, snooze, rules, shared inboxes, shortcuts.",
  "Security and sign-in": "Two-step, SSO, SCIM and sign-in trouble.",
  "Admin": "Roles, suspension, storage and the audit log.",
  "Delivery": "Bounces, spam folders and deliverability.",
  "Assistant": "How the in-product assistant answers from our docs, checks DNS and keeps your mail private.",
}
export const slugOf = (c: string) => c.toLowerCase().replace(/[^a-z]+/g, "-").replace(/(^-|-$)/g, "")

export const articles = Object.values(mods)
  .map((m) => ({ ...m.frontmatter, title: tokens(m.frontmatter.title), summary: tokens(m.frontmatter.summary), mod: m }))
  .sort((a, b) => CATEGORIES.indexOf(a.category as never) - CATEGORIES.indexOf(b.category as never) || a.order - b.order || a.title.localeCompare(b.title))

export const byCategory = CATEGORIES.map((c) => ({ category: c, slug: slugOf(c), items: articles.filter((a) => a.category === c) })).filter((g) => g.items.length)

export async function html(a: (typeof articles)[number]) {
  // Wide tables scroll on phones: make the scroller reachable by keyboard and named.
  return tokens(await a.mod.compiledContent()).replace(/<table>/g, '<div class="table-wrap" role="region" aria-label="Table" tabindex="0"><table>').replace(/<\/table>/g, "</table></div>")
}
