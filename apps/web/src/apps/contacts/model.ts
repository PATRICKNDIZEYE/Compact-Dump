// Contacts: pure helpers (no network, no React). Duplicate detection, CSV and vCard in and out,
// filtering and sorting for saved views, and relative times. Covered by model.test.ts.

export interface Note { id: string; text: string; created?: string }

export interface Contact {
  id: string
  name: string
  emails: string[]
  phones: string[]
  company: string
  title: string
  /** All notes joined (kept for the mail context panel). */
  notes: string
  noteList: Note[]
  /** Groups, stored as JSContact keywords. */
  groups: string[]
  address: string
  website: string
  source: "book" | "directory"
  /** The card as the server returned it (book contacts only), used for undo and merge. */
  raw?: Record<string, unknown>
}

export interface ContactInput {
  name: string
  email: string
  phone: string
  company: string
  title: string
  notes: string
  /** When set, replaces the single `email`/`phone` fields. */
  emails?: string[]
  phones?: string[]
  groups?: string[]
  address?: string
  website?: string
}

export const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

export const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim()
export const lc = (s: string) => s.trim().toLowerCase()
export const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? ""

const FREE_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail|aol|gmx|msn)\./
export const isFreeMail = (domain: string) => FREE_MAIL.test(domain)

export function inputOf(c: Contact): ContactInput {
  return { name: c.name, email: c.emails[0] ?? "", phone: c.phones[0] ?? "", company: c.company, title: c.title, notes: c.notes, emails: c.emails, phones: c.phones, groups: c.groups, address: c.address, website: c.website }
}

/* ---------------- duplicates ---------------- */

/** Groups of book contacts that look like the same person: a shared email address or the same full name. */
export function findDuplicates(list: Contact[]): Contact[][] {
  const book = list.filter((c) => c.source === "book")
  const parent = new Map<string, string>()
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r }
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb) }
  const seen = new Map<string, string>()
  const link = (key: string, id: string) => { const o = seen.get(key); if (o) union(o, id); else seen.set(key, id) }
  for (const c of book) parent.set(c.id, c.id)
  for (const c of book) {
    for (const e of c.emails) link(`e:${lc(e)}`, c.id)
    const n = norm(c.name)
    if (n.includes(" ") || (n.length > 5 && !n.includes("@"))) link(`n:${n}`, c.id)
  }
  const groups = new Map<string, Contact[]>()
  for (const c of book) { const r = find(c.id); groups.set(r, [...(groups.get(r) ?? []), c]) }
  return [...groups.values()].filter((g) => g.length > 1).sort((a, b) => a[0]!.name.localeCompare(b[0]!.name))
}

/** The merged card for a group: the primary's name and role, with every email, phone, group and note kept. */
export function mergedInput(primary: Contact, others: Contact[]): ContactInput {
  const all = [primary, ...others]
  const uniq = (xs: string[], key: (s: string) => string = lc) => { const s = new Set<string>(); return xs.filter((x) => { const k = key(x); if (!k || s.has(k)) return false; s.add(k); return true }) }
  const first = (f: (c: Contact) => string) => all.map(f).find((v) => v.trim()) ?? ""
  const emails = uniq(all.flatMap((c) => c.emails))
  const phones = uniq(all.flatMap((c) => c.phones), (s) => s.replace(/\D/g, ""))
  return {
    name: first((c) => c.name), email: emails[0] ?? "", phone: phones[0] ?? "", emails, phones,
    company: first((c) => c.company), title: first((c) => c.title), address: first((c) => c.address), website: first((c) => c.website),
    groups: uniq(all.flatMap((c) => c.groups)),
    // Notes of the primary stay as they are; the others' notes are added as separate notes by the caller.
    notes: primary.notes,
  }
}

/* ---------------- filters, sort ---------------- */

export type FilterField = "name" | "company" | "email" | "title" | "phone" | "group" | "source" | "lastContacted"
export type FilterOp = "contains" | "is" | "isNot" | "empty" | "notEmpty" | "olderThan" | "within"
export interface Filter { field: FilterField; op: FilterOp; value: string }
export interface Stat { last?: string; count: number }
export type SortKey = "name" | "company" | "email" | "title" | "last" | "count"
export interface SortSpec { key: SortKey; dir: "asc" | "desc" }
export interface SavedView { id: string; name: string; filters: Filter[]; sort?: SortSpec; groupBy?: "company" | null }

export const FIELD_LABEL: Record<FilterField, string> = { name: "Name", company: "Company", email: "Email", title: "Job title", phone: "Phone", group: "Group", source: "Source", lastContacted: "Last contacted" }
export const OPS_FOR: Record<FilterField, FilterOp[]> = {
  name: ["contains", "is", "isNot"], company: ["contains", "is", "empty", "notEmpty"], email: ["contains", "is"], title: ["contains", "is", "empty", "notEmpty"],
  phone: ["contains", "empty", "notEmpty"], group: ["is", "isNot", "empty", "notEmpty"], source: ["is"], lastContacted: ["within", "olderThan", "empty", "notEmpty"],
}
export const OP_LABEL: Record<FilterOp, string> = { contains: "contains", is: "is", isNot: "is not", empty: "is empty", notEmpty: "is not empty", olderThan: "is older than (days)", within: "is within (days)" }
export const needsValue = (op: FilterOp) => op !== "empty" && op !== "notEmpty"

export function matchFilter(c: Contact, f: Filter, stat: Stat | undefined, now = Date.now()): boolean {
  const v = norm(f.value)
  const vals: string[] = f.field === "name" ? [c.name] : f.field === "company" ? [c.company] : f.field === "email" ? c.emails : f.field === "title" ? [c.title]
    : f.field === "phone" ? c.phones : f.field === "group" ? c.groups : f.field === "source" ? [c.source === "book" ? "contact" : "colleague"] : [stat?.last ?? ""]
  const has = vals.some((x) => x.trim())
  switch (f.op) {
    case "empty": return !has
    case "notEmpty": return has
    case "contains": return vals.some((x) => norm(x).includes(v))
    case "is": return vals.some((x) => norm(x) === v)
    case "isNot": return !vals.some((x) => norm(x) === v)
    case "within": case "olderThan": {
      const days = Number(f.value)
      if (!Number.isFinite(days)) return true
      if (!stat?.last) return f.op === "olderThan"
      const age = (now - new Date(stat.last).getTime()) / 86400000
      return f.op === "within" ? age <= days : age > days
    }
  }
}

export const validFilter = (f: Filter) => !needsValue(f.op) || f.value.trim() !== ""

/** Mail facts for a contact: the newest contact and the message count across all of their addresses. */
export function statFor(c: Contact, stats: Map<string, Stat>): Stat {
  let out: Stat = { count: 0 }
  for (const e of c.emails) {
    const s = stats.get(lc(e))
    if (s) out = { count: out.count + s.count, last: !out.last || (s.last && s.last > out.last) ? s.last : out.last }
  }
  return out
}

export function compareBy(sort: SortSpec, stats: Map<string, Stat>) {
  const s = sort.dir === "asc" ? 1 : -1
  const statOf = (c: Contact) => statFor(c, stats)
  const text = (a: string, b: string) => (!a ? (b ? 1 : 0) : !b ? -1 : a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) * s)
  return (a: Contact, b: Contact): number => {
    let r = 0
    if (sort.key === "name") r = a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) * s
    else if (sort.key === "company") r = text(a.company, b.company)
    else if (sort.key === "email") r = text(a.emails[0] ?? "", b.emails[0] ?? "")
    else if (sort.key === "title") r = text(a.title, b.title)
    else if (sort.key === "count") r = (statOf(a).count - statOf(b).count) * s
    else { const x = statOf(a).last ?? "", y = statOf(b).last ?? ""; r = !x ? (y ? 1 : 0) : !y ? -1 : x.localeCompare(y) * s }
    return r || a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
  }
}

/* ---------------- times ---------------- */

export function relTime(iso?: string, now = new Date()): string {
  if (!iso) return ""
  const t = new Date(iso).getTime()
  const s = Math.round((now.getTime() - t) / 1000)
  if (s < 0) { const d = Math.ceil(-s / 86400); return d <= 1 ? "Tomorrow" : d < 14 ? `In ${d}d` : `In ${Math.round(d / 7)}w` }
  if (s < 60) return "Just now"
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  const d = Math.floor(s / 86400)
  if (d === 1) return "Yesterday"
  if (d < 14) return `${d}d ago`
  if (d < 60) return `${Math.floor(d / 7)}w ago`
  if (d < 365) return `${Math.floor(d / 30)}mo ago`
  return `${Math.floor(d / 365)}y ago`
}

export const monthKey = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "long", year: "numeric" })

/* ---------------- CSV ---------------- */

/** RFC 4180 parser: quoted fields, doubled quotes, CRLF, and a delimiter guessed from the header (comma, semicolon or tab). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "")
  const head = src.split(/\r?\n/, 1)[0] ?? ""
  const delim = [",", ";", "\t"].map((d) => [d, head.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0]
  const rows: string[][] = []
  let row: string[] = [], cur = "", q = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cur += '"'; i++ } else q = false } else cur += ch
    } else if (ch === '"') q = true
    else if (ch === delim) { row.push(cur); cur = "" }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cur); cur = ""; rows.push(row); row = [] }
    else cur += ch
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row) }
  return rows.filter((r) => r.some((x) => x.trim() !== ""))
}

export type ImportField = "skip" | "name" | "firstName" | "lastName" | "email" | "email2" | "phone" | "phone2" | "company" | "title" | "notes" | "groups" | "address" | "website"
export const IMPORT_FIELDS: { id: ImportField; label: string }[] = [
  { id: "skip", label: "Don’t import" }, { id: "name", label: "Full name" }, { id: "firstName", label: "First name" }, { id: "lastName", label: "Last name" },
  { id: "email", label: "Email" }, { id: "email2", label: "Second email" }, { id: "phone", label: "Phone" }, { id: "phone2", label: "Second phone" },
  { id: "company", label: "Company" }, { id: "title", label: "Job title" }, { id: "groups", label: "Groups" }, { id: "address", label: "Address" },
  { id: "website", label: "Website" }, { id: "notes", label: "Notes" },
]

/** A first guess at which field each CSV column holds (Google, Outlook and Apple exports, plain headers). */
export function guessMapping(headers: string[]): ImportField[] {
  const used = new Set<ImportField>()
  return headers.map((h): ImportField => {
    const k = norm(h).replace(/[^a-z0-9]/g, "")
    const pick = (f: ImportField): ImportField => { if (used.has(f)) return "skip"; used.add(f); return f }
    if (/^(name|fullname|displayname|contactname)$/.test(k)) return pick("name")
    if (/^(firstname|givenname|first|forename)$/.test(k)) return pick("firstName")
    if (/^(lastname|surname|familyname|last)$/.test(k)) return pick("lastName")
    if (/^(email|emailaddress|email1value|email1|primaryemail|mail)$/.test(k)) return pick("email")
    if (/^(email2value|email2|secondaryemail|email2address|otheremail)$/.test(k)) return pick("email2")
    if (/^(phone|phonenumber|mobile|mobilephone|phone1value|phone1|telephone|tel|cell)$/.test(k)) return pick("phone")
    if (/^(phone2value|phone2|homephone|businessphone|workphone)$/.test(k)) return pick("phone2")
    if (/^(company|organization|organisation|org|organization1name|employer)$/.test(k)) return pick("company")
    if (/^(jobtitle|title|position|role|organization1title)$/.test(k)) return pick("title")
    if (/^(notes|note|comments|description)$/.test(k)) return pick("notes")
    if (/^(labels|groups|group|categories|tags)$/.test(k)) return pick("groups")
    if (/^(address|streetaddress|businessaddress|homeaddress|location)$/.test(k)) return pick("address")
    if (/^(website|url|web|homepage)$/.test(k)) return pick("website")
    return "skip"
  })
}

export interface ImportRow { input: ContactInput; error?: string; row: number }

export function rowsToInputs(rows: string[][], mapping: ImportField[]): ImportRow[] {
  return rows.map((r, i) => {
    const get = (f: ImportField) => { const j = mapping.indexOf(f); return j >= 0 ? (r[j] ?? "").trim() : "" }
    const name = get("name") || [get("firstName"), get("lastName")].filter(Boolean).join(" ")
    const emails = [get("email"), get("email2")].flatMap((v) => v.split(/\s*[;,]\s*|\s+/)).map((v) => v.trim()).filter(Boolean)
    const phones = [get("phone"), get("phone2")].filter(Boolean)
    const groups = get("groups").split(/\s*(?:::|;|,)\s*/).map((g) => g.trim()).filter((g) => g && !/[/~]/.test(g))
    const input: ContactInput = { name: name || emails[0] || "", email: emails[0] ?? "", phone: phones[0] ?? "", emails, phones, company: get("company"), title: get("title"), notes: get("notes"), groups, address: get("address"), website: get("website") }
    const bad = emails.find((e) => !EMAIL_RE.test(e))
    const error = !input.name && !phones.length ? "No name, email or phone" : bad ? `“${bad}” isn’t a valid email` : undefined
    return { input, error, row: i + 2 }
  })
}

const csvCell = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
export function toCsv(list: Contact[]): string {
  const head = ["Name", "Email", "Second email", "Phone", "Second phone", "Company", "Job title", "Groups", "Address", "Website", "Notes"]
  const rows = list.map((c) => [c.name, c.emails[0] ?? "", c.emails[1] ?? "", c.phones[0] ?? "", c.phones[1] ?? "", c.company, c.title, c.groups.join("; "), c.address, c.website, c.notes.replace(/\n+/g, " ")])
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n"
}

/* ---------------- vCard ---------------- */

const vEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;")
const vUnesc = (s: string) => s.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1")

/** Fold at 75 octets as RFC 6350 asks (counting characters is close enough for the Latin text we write). */
function fold(line: string): string {
  if (line.length <= 75) return line
  const parts = [line.slice(0, 75)]
  for (let i = 75; i < line.length; i += 74) parts.push(" " + line.slice(i, i + 74))
  return parts.join("\r\n")
}

export function toVcf(list: Contact[]): string {
  return list.map((c) => {
    const [given, ...rest] = c.name.split(" ")
    const lines = ["BEGIN:VCARD", "VERSION:3.0", `FN:${vEsc(c.name)}`, `N:${vEsc(rest.join(" "))};${vEsc(given ?? "")};;;`]
    for (const e of c.emails) lines.push(`EMAIL;TYPE=INTERNET:${vEsc(e)}`)
    for (const p of c.phones) lines.push(`TEL:${vEsc(p)}`)
    if (c.company) lines.push(`ORG:${vEsc(c.company)}`)
    if (c.title) lines.push(`TITLE:${vEsc(c.title)}`)
    if (c.address) lines.push(`ADR:;;${vEsc(c.address)};;;;`)
    if (c.website) lines.push(`URL:${vEsc(c.website)}`)
    if (c.groups.length) lines.push(`CATEGORIES:${c.groups.map(vEsc).join(",")}`)
    if (c.notes) lines.push(`NOTE:${vEsc(c.notes)}`)
    lines.push("END:VCARD")
    return lines.map(fold).join("\r\n")
  }).join("\r\n") + "\r\n"
}

export function parseVcf(text: string): ImportRow[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, "")
  const out: ImportRow[] = []
  let cur: ContactInput | null = null
  let fn = "", n = ""
  let idx = 0
  const split = (v: string) => v.split(/(?<!\\);/).map(vUnesc)
  for (const raw of unfolded.split(/\r?\n/)) {
    const i = raw.indexOf(":")
    if (i < 0) continue
    const key = raw.slice(0, i).split(";")[0]!.toUpperCase().replace(/^.*\./, "")
    const val = raw.slice(i + 1)
    if (key === "BEGIN" && /vcard/i.test(val)) { cur = { name: "", email: "", phone: "", company: "", title: "", notes: "", emails: [], phones: [], groups: [], address: "", website: "" }; fn = ""; n = ""; idx++; continue }
    if (!cur) continue
    if (key === "END") {
      cur.name = fn || n || cur.emails![0] || ""
      cur.email = cur.emails![0] ?? ""; cur.phone = cur.phones![0] ?? ""
      const bad = cur.emails!.find((e) => !EMAIL_RE.test(e))
      out.push({ input: cur, row: idx, error: !cur.name && !cur.phones!.length ? "No name, email or phone" : bad ? `“${bad}” isn’t a valid email` : undefined })
      cur = null; continue
    }
    if (key === "FN") fn = vUnesc(val).trim()
    else if (key === "N") { const [fam = "", giv = ""] = split(val); n = [giv, fam].filter(Boolean).join(" ").trim() }
    else if (key === "EMAIL") { const v = vUnesc(val).trim(); if (v) cur.emails!.push(v) }
    else if (key === "TEL") { const v = vUnesc(val).trim(); if (v) cur.phones!.push(v) }
    else if (key === "ORG") cur.company = split(val).filter(Boolean).join(", ").trim()
    else if (key === "TITLE") cur.title = vUnesc(val).trim()
    else if (key === "NOTE") cur.notes = vUnesc(val).trim()
    else if (key === "URL") cur.website = vUnesc(val).trim()
    else if (key === "ADR") cur.address = split(val).filter(Boolean).join(", ").trim()
    else if (key === "CATEGORIES") cur.groups!.push(...val.split(/(?<!\\),/).map((g) => vUnesc(g).trim()).filter((g) => g && !/[/~]/.test(g)))
  }
  return out
}
