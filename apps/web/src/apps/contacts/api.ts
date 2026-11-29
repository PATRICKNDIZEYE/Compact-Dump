// Contacts API: JSContact (RFC 9553) cards over JMAP, plus the organisation directory.
//
// Shape verified against Stalwart 1.2.1 on 29 Nov 2026:
//   create { "@type": "Card", version: "1.0", addressBookIds: { <bookId>: true }, name: { full },
//            emails: { e1: { address } }, phones: { p1: { number } }, organizations: { o1: { name } },
//            titles: { t1: { name } }, notes: { n1: { note } } }
//   The server echoes titles with an added `kind: "title"`. Patching a top-level map to null removes it.

import { authHeaders, getResponse, JmapError, type JmapClient, type Json } from "@/jmap"

export const CONTACTS = "urn:ietf:params:jmap:contacts"
const USING = ["urn:ietf:params:jmap:core", CONTACTS]

export interface Contact {
  id: string
  name: string
  emails: string[]
  phones: string[]
  company: string
  title: string
  notes: string
  source: "book" | "directory"
}

export interface ContactInput {
  name: string
  email: string
  phone: string
  company: string
  title: string
  notes: string
}

type Entry = Record<string, unknown>
interface Card {
  id: string
  name?: { full?: string; components?: { kind?: string; value?: string }[] }
  emails?: Record<string, { address?: string }>
  phones?: Record<string, { number?: string }>
  organizations?: Record<string, { name?: string }>
  titles?: Record<string, { name?: string; kind?: string }>
  notes?: Record<string, { note?: string }>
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
  return {
    id: c.id,
    name,
    emails,
    phones: vals(c.phones).map((p) => p.number ?? "").filter(Boolean),
    company: vals(c.organizations).map((o) => o.name ?? "").find(Boolean) ?? "",
    title: vals(c.titles).filter((t) => !t.kind || t.kind === "title").map((t) => t.name ?? "").find(Boolean) ?? "",
    notes: vals(c.notes).map((n) => n.note ?? "").filter(Boolean).join("\n\n"),
    source: "book",
  }
}

function firstSetError(r: SetResult): string | null {
  const e = vals(r.notCreated)[0] ?? vals(r.notUpdated)[0] ?? vals(r.notDestroyed)[0]
  return e ? e.description || e.type : null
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
  return {
    name: { full: input.name.trim() },
    emails: patchMap(prev?.emails, "e1", "address", input.email),
    phones: patchMap(prev?.phones, "p1", "number", input.phone),
    organizations: patchMap(prev?.organizations, "o1", "name", input.company),
    titles: patchMap(prev?.titles, "t1", "name", input.title),
    notes: patchMap(prev?.notes, "n1", "note", input.notes),
  }
}

async function defaultBookId(client: JmapClient): Promise<string> {
  const r = await client.call([["AddressBook/get", { accountId: client.accountId }, "a"]], USING)
  const list = getResponse<{ list: { id: string; isDefault?: boolean }[] }>(r, "a").list
  const book = list.find((b) => b.isDefault) ?? list[0]
  if (!book) throw new JmapError("No address book found.")
  return book.id
}

export async function listContacts(client: JmapClient): Promise<Contact[]> {
  const r = await client.call(
    [
      ["ContactCard/query", { accountId: client.accountId, limit: 1000 }, "q"],
      ["ContactCard/get", { accountId: client.accountId, "#ids": { resultOf: "q", name: "ContactCard/query", path: "/ids" } }, "g"],
    ],
    USING,
  )
  return getResponse<{ list: Card[] }>(r, "g").list.map(fromCard)
}

export async function createContact(client: JmapClient, input: ContactInput): Promise<string> {
  const bookId = await defaultBookId(client)
  const card: Record<string, Json> = { "@type": "Card", version: "1.0", addressBookIds: { [bookId]: true } }
  for (const [k, v] of Object.entries(cardFields(input))) if (v !== null) card[k] = v
  const r = await client.call([["ContactCard/set", { accountId: client.accountId, create: { new: card } }, "c"]], USING)
  const res = getResponse<SetResult>(r, "c")
  const err = firstSetError(res)
  if (err || !res.created?.new) throw new JmapError(err ?? "The contact wasn’t saved.")
  return res.created.new.id
}

export async function updateContact(client: JmapClient, id: string, input: ContactInput): Promise<void> {
  const g = await client.call([["ContactCard/get", { accountId: client.accountId, ids: [id] }, "g"]], USING)
  const prev = getResponse<{ list: Card[] }>(g, "g").list[0]
  if (!prev) throw new JmapError("This contact no longer exists.")
  const r = await client.call([["ContactCard/set", { accountId: client.accountId, update: { [id]: cardFields(input, prev) } }, "u"]], USING)
  const err = firstSetError(getResponse<SetResult>(r, "u"))
  if (err) throw new JmapError(err)
}

export async function deleteContact(client: JmapClient, id: string): Promise<void> {
  const r = await client.call([["ContactCard/set", { accountId: client.accountId, destroy: [id] }, "d"]], USING)
  const err = firstSetError(getResponse<SetResult>(r, "d"))
  if (err) throw new JmapError(err)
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
      phones: [],
      company: "",
      title: "",
      notes: "",
      source: "directory" as const,
    }))
}

/** Address book first; directory people whose email is already in the book are dropped. */
export function mergeContacts(book: Contact[], directory: Contact[]): Contact[] {
  const seen = new Set(book.flatMap((c) => c.emails.map((e) => e.toLowerCase())))
  return [...book, ...directory.filter((d) => !d.emails.some((e) => seen.has(e.toLowerCase())))]
}
