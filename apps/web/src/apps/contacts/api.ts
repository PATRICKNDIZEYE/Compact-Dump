// Contacts API: JSContact (RFC 9553) cards over JMAP, the organisation directory, and the mail and
// calendar facts the list and the timeline are built from.
//
// Shape verified against Stalwart 1.2.1 (29 and 30 Nov 2026):
//   create { "@type": "Card", version: "1.0", addressBookIds: { <bookId>: true }, name: { full },
//            emails: { e1: { address } }, phones: { p1: { number } }, organizations: { o1: { name } },
//            titles: { t1: { name } }, notes: { n1: { note, created } }, keywords: { Board: true },
//            addresses: { a1: { full } }, onlineServices: { s1: { uri } } }
//   The server echoes titles with an added `kind: "title"`. Patching a top-level map to null removes it.
//   `keywords` (our groups) and `notes/<id>` patch cleanly with JSON-pointer paths.
//   ContactCard has no created/updated property, so there is no "recently added" ordering.

import { authHeaders, getResponse, JmapError, type Attachment, type Email, type JmapClient, type Json } from "@/jmap"
import { zonedToUtc } from "@/calendarTime"
import { lc, type Contact, type ContactInput, type Note, type Stat } from "./model"

export type { Contact, ContactInput, Note } from "./model"

export const CONTACTS = "urn:ietf:params:jmap:contacts"
const CALENDARS = "urn:ietf:params:jmap:calendars"
const USING = ["urn:ietf:params:jmap:core", CONTACTS]

type Entry = Record<string, unknown>
export interface Card {
  id: string
  name?: { full?: string; components?: { kind?: string; value?: string }[] }
  emails?: Record<string, { address?: string }>
  phones?: Record<string, { number?: string }>
  organizations?: Record<string, { name?: string }>
  titles?: Record<string, { name?: string; kind?: string }>
  notes?: Record<string, { note?: string; created?: string }>
  keywords?: Record<string, boolean>
  addresses?: Record<string, { full?: string; components?: { value?: string }[] }>
  onlineServices?: Record<string, { uri?: string }>
  links?: Record<string, { uri?: string }>
  [k: string]: unknown
}

type SetResult = {
  created?: Record<string, { id: string }>
  notCreated?: Record<string, { type: string; description?: string }>
  notUpdated?: Record<string, { type: string; description?: string }>
  notDestroyed?: Record<string, { type: string; description?: string }>
}

const vals = <T,>(m: Record<string, T> | undefined) => Object.values(m ?? {})

function cardName(c: Card): string {
  if (c.name?.full?.trim()) return c.name.full.trim()
  const parts = (c.name?.components ?? []).filter((p) => p.kind !== "separator").map((p) => p.value ?? "")
  return parts.join(" ").trim()
}

export function fromCard(c: Card): Contact {
  const emails = vals(c.emails).map((e) => e.address ?? "").filter(Boolean)
  const name = cardName(c) || emails[0] || "Unnamed contact"
  const noteList: Note[] = Object.entries(c.notes ?? {}).filter(([, n]) => n.note?.trim()).map(([id, n]) => ({ id, text: n.note!, created: n.created }))
    .sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
  const a = vals(c.addresses)[0]
  return {
    id: c.id,
    name,
    emails,
    phones: vals(c.phones).map((p) => p.number ?? "").filter(Boolean),
    company: vals(c.organizations).map((o) => o.name ?? "").find(Boolean) ?? "",
    title: vals(c.titles).filter((t) => !t.kind || t.kind === "title").map((t) => t.name ?? "").find(Boolean) ?? "",
    notes: noteList.map((n) => n.text).join("\n\n"),
    noteList,
    groups: Object.entries(c.keywords ?? {}).filter(([, on]) => on).map(([k]) => k).sort((x, y) => x.localeCompare(y)),
    address: a?.full?.trim() || (a?.components ?? []).map((p) => p.value ?? "").filter(Boolean).join(", "),
    website: vals(c.onlineServices).map((s) => s.uri ?? "").find(Boolean) || vals(c.links).map((s) => s.uri ?? "").find(Boolean) || "",
    source: "book",
    raw: c,
  }
}

function firstSetError(r: SetResult): string | null {
  const e = vals(r.notCreated)[0] ?? vals(r.notUpdated)[0] ?? vals(r.notDestroyed)[0]
  return e ? e.description || e.type : null
}

/** Rebuild a JSContact map from a list of values, keeping the entries (and their extra properties) that still match. */
function listMap(existing: Record<string, Entry> | undefined, values: string[], prefix: string, field: string): Json {
  const out: Record<string, Entry> = {}
  const pool = Object.entries(existing ?? {})
  const used = new Set<string>()
  let n = 0
  for (const v of values.map((x) => x.trim()).filter(Boolean)) {
    const hit = pool.find(([k, e]) => !used.has(k) && lc(String(e[field] ?? "")) === lc(v))
    if (hit) { used.add(hit[0]); out[hit[0]] = hit[1]; continue }
    let key = `${prefix}${++n}`
    while (existing?.[key] || out[key]) key = `${prefix}${++n}`
    out[key] = { [field]: v }
  }
  return Object.keys(out).length ? (out as unknown as Json) : null
}

/** Replace the first entry of a JSContact map (keeping any others), or drop it when the value is empty. */
function patchMap(existing: Record<string, Entry> | undefined, key: string, field: string, value: string, extra: Entry = {}): Json {
  const map: Record<string, Entry> = { ...(existing ?? {}) }
  const first = Object.keys(map)[0] ?? key
  if (value.trim()) map[first] = { ...(map[first] ?? {}), ...extra, [field]: value.trim() }
  else delete map[first]
  return Object.keys(map).length ? (map as unknown as Json) : null
}

function cardFields(input: ContactInput, prev?: Card): Record<string, Json> {
  const emails = input.emails ?? [input.email]
  const phones = input.phones ?? [input.phone]
  const out: Record<string, Json> = {
    name: { full: input.name.trim() },
    emails: input.emails ? listMap(prev?.emails, emails, "e", "address") : patchMap(prev?.emails, "e1", "address", input.email),
    phones: input.phones ? listMap(prev?.phones, phones, "p", "number") : patchMap(prev?.phones, "p1", "number", input.phone),
    organizations: patchMap(prev?.organizations, "o1", "name", input.company),
    titles: patchMap(prev?.titles, "t1", "name", input.title),
  }
  // Notes written through the form replace the first note; timeline notes (separate entries) are left alone.
  out.notes = patchMap(prev?.notes, "n1", "note", input.notes, prev?.notes ? {} : { created: new Date().toISOString().replace(/\.\d+Z$/, "Z") })
  if (input.groups) out.keywords = input.groups.length ? Object.fromEntries(input.groups.map((g) => [g, true])) : null
  if (input.address !== undefined) out.addresses = patchMap(prev?.addresses as Record<string, Entry> | undefined, "a1", "full", input.address)
  if (input.website !== undefined) out.onlineServices = patchMap(prev?.onlineServices as Record<string, Entry> | undefined, "s1", "uri", input.website, { service: "web" })
  return out
}

let bookId: Promise<string> | null = null
async function defaultBookId(client: JmapClient): Promise<string> {
  bookId ??= (async () => {
    const r = await client.call([["AddressBook/get", { accountId: client.accountId }, "a"]], USING)
    const list = getResponse<{ list: { id: string; isDefault?: boolean }[] }>(r, "a").list
    const book = list.find((b) => b.isDefault) ?? list[0]
    if (!book) throw new JmapError("No address book found.")
    return book.id
  })()
  try { return await bookId } catch (e) { bookId = null; throw e }
}

export async function listContacts(client: JmapClient): Promise<Contact[]> {
  const out: Contact[] = []
  for (let position = 0; position < 20000; position += 500) {
    const r = await client.call(
      [
        ["ContactCard/query", { accountId: client.accountId, position, limit: 500 }, "q"],
        ["ContactCard/get", { accountId: client.accountId, "#ids": { resultOf: "q", name: "ContactCard/query", path: "/ids" } }, "g"],
      ],
      USING,
    )
    const list = getResponse<{ list: Card[] }>(r, "g").list
    out.push(...list.map(fromCard))
    if (list.length < 500) break
  }
  return out
}

function newCard(input: ContactInput, book: string): Record<string, Json> {
  const card: Record<string, Json> = { "@type": "Card", version: "1.0", addressBookIds: { [book]: true } }
  for (const [k, v] of Object.entries(cardFields(input))) if (v !== null) card[k] = v
  return card
}

export async function createContact(client: JmapClient, input: ContactInput): Promise<string> {
  const bookId = await defaultBookId(client)
  const r = await client.call([["ContactCard/set", { accountId: client.accountId, create: { new: newCard(input, bookId) } }, "c"]], USING)
  const res = getResponse<SetResult>(r, "c")
  const err = firstSetError(res)
  if (err || !res.created?.new) throw new JmapError(err ?? "The contact wasn’t saved.")
  return res.created.new.id
}

/** Create many cards, 100 per request. Returns how many were saved and a message for each failure. */
export async function createContacts(client: JmapClient, inputs: ContactInput[], onProgress?: (done: number) => void): Promise<{ created: string[]; errors: string[] }> {
  const book = await defaultBookId(client)
  const created: string[] = [], errors: string[] = []
  for (let i = 0; i < inputs.length; i += 100) {
    const chunk = inputs.slice(i, i + 100)
    const create = Object.fromEntries(chunk.map((inp, j) => [`c${j}`, newCard(inp, book)]))
    const res = getResponse<SetResult>(await client.call([["ContactCard/set", { accountId: client.accountId, create }, "c"]], USING), "c")
    created.push(...vals(res.created).map((c) => c.id))
    errors.push(...Object.entries(res.notCreated ?? {}).map(([k, e]) => `${chunk[Number(k.slice(1))]?.name || "A contact"}: ${e.description || e.type}`))
    onProgress?.(Math.min(inputs.length, i + 100))
  }
  return { created, errors }
}

/** Recreate deleted cards from the copies we kept (undo). */
export async function restoreContacts(client: JmapClient, cards: Record<string, unknown>[]): Promise<string[]> {
  const create = Object.fromEntries(cards.map((c, i) => {
    const { id: _id, ...rest } = c // eslint-disable-line @typescript-eslint/no-unused-vars
    return [`r${i}`, rest as Json]
  }))
  const res = getResponse<SetResult>(await client.call([["ContactCard/set", { accountId: client.accountId, create }, "c"]], USING), "c")
  const err = firstSetError(res)
  if (err) throw new JmapError(err)
  return vals(res.created).map((c) => c.id)
}

export async function updateContact(client: JmapClient, id: string, input: ContactInput, known?: Card): Promise<void> {
  let prev = known
  if (!prev) {
    const g = await client.call([["ContactCard/get", { accountId: client.accountId, ids: [id] }, "g"]], USING)
    prev = getResponse<{ list: Card[] }>(g, "g").list[0]
  }
  if (!prev) throw new JmapError("This contact no longer exists.")
  const r = await client.call([["ContactCard/set", { accountId: client.accountId, update: { [id]: cardFields(input, prev) } }, "u"]], USING)
  const err = firstSetError(getResponse<SetResult>(r, "u"))
  if (err) throw new JmapError(err)
}

/** Apply a JMAP patch (JSON-pointer paths) to cards. */
export async function patchContacts(client: JmapClient, patches: Record<string, Record<string, Json>>): Promise<void> {
  const r = await client.call([["ContactCard/set", { accountId: client.accountId, update: patches }, "u"]], USING)
  const err = firstSetError(getResponse<SetResult>(r, "u"))
  if (err) throw new JmapError(err)
}

const keyOk = (g: string) => g.trim() && !/[/~]/.test(g)
export const groupName = (g: string) => g.trim().replace(/\s+/g, " ")
export const groupNameError = (g: string) => (!g.trim() ? "Enter a name." : !keyOk(g) ? "Names can’t contain / or ~." : g.length > 40 ? "Keep names under 40 characters." : null)

/** Patch one entry of a JSContact map. When the card has no such map yet the whole map is written (a path into a missing parent fails). */
function entryPatch(raw: Record<string, unknown> | undefined, prop: string, key: string, value: Json): Record<string, Json> {
  if (raw?.[prop]) return { [`${prop}/${key}`]: value }
  return value === null ? {} : { [prop]: { [key]: value } }
}

export function setGroup(client: JmapClient, cards: Contact[], group: string, on: boolean) {
  return patchContacts(client, Object.fromEntries(cards.map((c) => [c.id, entryPatch(c.raw, "keywords", group, on ? true : null)])))
}

export function addNote(client: JmapClient, c: Contact, text: string): Promise<{ id: string; created: string }> {
  const note = { id: `n${Date.now().toString(36)}`, created: new Date().toISOString().replace(/\.\d+Z$/, "Z") }
  return patchContacts(client, { [c.id]: entryPatch(c.raw, "notes", note.id, { note: text.trim(), created: note.created }) }).then(() => note)
}

export const removeNote = (client: JmapClient, id: string, noteId: string) => patchContacts(client, { [id]: { [`notes/${noteId}`]: null } })

export async function deleteContacts(client: JmapClient, ids: string[]): Promise<void> {
  const r = await client.call([["ContactCard/set", { accountId: client.accountId, destroy: ids }, "d"]], USING)
  const err = firstSetError(getResponse<SetResult>(r, "d"))
  if (err) throw new JmapError(err)
}
export const deleteContact = (client: JmapClient, id: string) => deleteContacts(client, [id])

/** Merge `others` into `primary`: update the primary with the combined card, then delete the others. */
export async function mergeCards(client: JmapClient, primary: Contact, others: Contact[], input: ContactInput): Promise<void> {
  const extra = others.flatMap((o) => o.noteList)
  await updateContact(client, primary.id, input, primary.raw as Card | undefined)
  if (extra.length) {
    const notes: Record<string, Json> = Object.fromEntries(Object.entries((primary.raw?.notes ?? {}) as Record<string, Json>))
    extra.forEach((n, i) => { notes[`m${Date.now().toString(36)}${i}`] = { note: n.text, ...(n.created ? { created: n.created } : {}) } })
    await patchContacts(client, { [primary.id]: { notes } })
  }
  await deleteContacts(client, others.map((o) => o.id))
}

export async function listDirectory(): Promise<Contact[]> {
  const res = await fetch("/api/v1/directory", { headers: authHeaders() })
  if (!res.ok) throw new JmapError(`Directory returned ${res.status}.`, res.status)
  const rows = (await res.json()) as { name?: string; email?: string }[]
  return rows
    .filter((p) => p.email)
    .map((p) => ({
      id: `dir:${p.email!.toLowerCase()}`,
      name: p.name?.trim() || p.email!,
      emails: [p.email!],
      phones: [], company: "", title: "", notes: "", noteList: [], groups: [], address: "", website: "",
      source: "directory" as const,
    }))
}

/** Address book first; directory people whose email is already in the book are dropped. */
export function mergeContacts(book: Contact[], directory: Contact[]): Contact[] {
  const seen = new Set(book.flatMap((c) => c.emails.map((e) => e.toLowerCase())))
  return [...book, ...directory.filter((d) => !d.emails.some((e) => seen.has(e.toLowerCase())))]
}

/* ---------------- mail and calendar facts ---------------- */

/** Last contact and message count per address, from the latest 1,500 messages (sent and received). */
export async function mailStats(client: JmapClient, me: string): Promise<Map<string, Stat>> {
  const out = new Map<string, Stat>()
  const mine = lc(me)
  for (let position = 0; position < 1500; position += 500) {
    const r = await client.call([
      ["Email/query", { accountId: client.accountId, position, limit: 500, sort: [{ property: "receivedAt", isAscending: false }] }, "q"],
      ["Email/get", { accountId: client.accountId, "#ids": { resultOf: "q", name: "Email/query", path: "/ids" }, properties: ["from", "to", "cc", "receivedAt"] }, "g"],
    ])
    const list = getResponse<{ list: Email[] }>(r, "g").list
    for (const e of list) {
      for (const a of [...(e.from ?? []), ...(e.to ?? []), ...(e.cc ?? [])]) {
        const k = lc(a.email)
        if (!k || k === mine) continue
        const s = out.get(k)
        if (!s) out.set(k, { last: e.receivedAt, count: 1 })
        else { s.count++; if (!s.last || e.receivedAt > s.last) s.last = e.receivedAt }
      }
    }
    if (list.length < 500) break
  }
  return out
}

export interface MailItem { id: string; threadId: string; subject: string; preview: string; at: string; out: boolean; count: number; attachments: Attachment[] }
export interface MeetingItem { id: string; title: string; start: string; end: string; allDay: boolean; guests: number }

/** Conversations with any of these addresses, newest first (one item per thread). */
export async function mailWith(client: JmapClient, emails: string[], me: string, limit = 60): Promise<{ items: MailItem[]; total: number }> {
  const addrs = emails.filter(Boolean).slice(0, 12)
  if (!addrs.length) return { items: [], total: 0 }
  const who: Json = { operator: "OR", conditions: addrs.flatMap((e): Json[] => [{ from: e }, { to: e }, { cc: e }]) }
  const r = await client.call([
    ["Email/query", { accountId: client.accountId, filter: who, sort: [{ property: "receivedAt", isAscending: false }], limit, calculateTotal: true }, "q"],
    ["Email/get", { accountId: client.accountId, "#ids": { resultOf: "q", name: "Email/query", path: "/ids" }, properties: ["from", "subject", "preview", "receivedAt", "threadId", "attachments"] }, "g"],
  ])
  const list = getResponse<{ list: Email[] }>(r, "g").list.sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
  const threads = new Map<string, MailItem>()
  for (const e of list) {
    const key = e.threadId ?? e.id
    const files = (e.attachments ?? []).filter((a) => a.disposition !== "inline" || !a.cid)
    const t = threads.get(key)
    if (t) { t.count++; t.attachments.push(...files); continue }
    threads.set(key, { id: e.id, threadId: key, subject: e.subject || "(no subject)", preview: e.preview ?? "", at: e.receivedAt, out: lc(e.from?.[0]?.email ?? "") === lc(me), count: 1, attachments: [...files] })
  }
  return { items: [...threads.values()], total: getResponse<{ total?: number }>(r, "q").total ?? list.length }
}

/** Every event within a year either side of today with its guests. */
export async function allMeetings(client: JmapClient): Promise<(MeetingItem & { emails: string[] })[]> {
  const now = Date.now(), iso = (t: number) => new Date(t).toISOString().replace(/\.\d+Z$/, "Z")
  const r = await client.call([
    ["CalendarEvent/query", { accountId: client.accountId, filter: { after: iso(now - 365 * 86400000), before: iso(now + 365 * 86400000) } }, "q"],
    ["CalendarEvent/get", { accountId: client.accountId, "#ids": { resultOf: "q", name: "CalendarEvent/query", path: "/ids" }, properties: ["title", "start", "timeZone", "duration", "showWithoutTime", "participants"] }, "g"],
  ], ["urn:ietf:params:jmap:core", CALENDARS])
  type Ev = { id: string; title?: string; start: string; timeZone?: string | null; duration?: string; showWithoutTime?: boolean; participants?: Record<string, { email?: string; calendarAddress?: string; sendTo?: Record<string, string> }> }
  return getResponse<{ list: Ev[] }>(r, "g").list.map((e) => {
    const startMs = (e.timeZone ? zonedToUtc(e.start, e.timeZone) : new Date(e.start)).getTime()
    const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(e.duration ?? "PT0S")
    const end = startMs + ((Number(m?.[1] ?? 0) * 24 + Number(m?.[2] ?? 0)) * 60 + Number(m?.[3] ?? 0)) * 60000
    const emails = Object.values(e.participants ?? {}).map((p) => lc((p.email ?? p.calendarAddress ?? Object.values(p.sendTo ?? {})[0] ?? "").replace(/^mailto:/i, ""))).filter(Boolean)
    return { id: e.id, title: e.title || "Untitled event", start: new Date(startMs).toISOString(), end: new Date(end).toISOString(), allDay: Boolean(e.showWithoutTime), guests: emails.length, emails }
  })
}
