// FileNode helpers for the Files app (Stalwart 1.2.1, urn:ietf:params:jmap:filenode).
//
// Server quirks verified against the live server on 29 Nov 2026:
// - FileNode/query rejects `filter: { parentId: null }` ("expected a borrowed string"), and
//   `hasParentId` is unsupported. Top-level nodes are listed with FileNode/get ids:null and
//   filtered client-side on parentId === null.
// - The MIME type property is `mediaType`, not `type`; sending `type` fails with invalidProperties.
// - Creating a file copies the blob, so the node's blobId differs from the upload's blobId.
// - Sibling names must be unique (case-sensitive): a clash returns notCreated `alreadyExists`.
// - Directories have no `size`; renaming does not bump `modified`.
// - Destroying a non-empty folder without onDestroyRemoveChildren fails with `nodeHasChildren`.
import { CORE, JmapError, getResponse, type JmapClient, type Json } from "@/jmap"

export const FILENODE = "urn:ietf:params:jmap:filenode"
const USING = [CORE, FILENODE]
const PROPS = ["id", "parentId", "@type", "name", "modified", "size", "blobId", "mediaType"]

export interface FileNode {
  id: string
  parentId: string | null
  "@type": "Directory" | "File" | "SymLink"
  name: string
  modified?: string
  size?: number
  blobId?: string
  mediaType?: string
}

type SetError = { type: string; description?: string; properties?: string[] }
type SetResult = {
  created?: Record<string, { id: string; size?: number; modified?: string }>
  notCreated?: Record<string, SetError>
  notUpdated?: Record<string, SetError>
  notDestroyed?: Record<string, SetError>
}

export const isFolder = (n: FileNode) => n["@type"] === "Directory"

function message(e: SetError, name?: string): string {
  if (e.type === "alreadyExists") return name ? `“${name}” already exists in this folder.` : "An item with that name already exists here."
  if (e.type === "nodeHasChildren") return "This folder isn’t empty."
  if (e.type === "invalidProperties") return e.description && e.description !== "Invalid property." ? e.description : "That name isn’t allowed."
  if (e.type === "overQuota") return "You’re out of storage."
  return e.description || e.type
}

async function set(client: JmapClient, args: Record<string, Json>): Promise<SetResult> {
  const r = await client.call([["FileNode/set", { accountId: client.accountId, ...args }, "s"]], USING)
  return getResponse<SetResult>(r, "s")
}

/** Folders first, then by name (natural, case-insensitive). */
export function sortNodes(list: FileNode[]): FileNode[] {
  return [...list].sort((a, b) => {
    const f = Number(isFolder(b)) - Number(isFolder(a))
    return f || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
  })
}

/** Direct children of a folder, or of the root when parentId is null. */
export async function listChildren(client: JmapClient, parentId: string | null): Promise<FileNode[]> {
  const accountId = client.accountId
  if (parentId === null) {
    const r = await client.call([["FileNode/get", { accountId, ids: null, properties: PROPS }, "g"]], USING)
    return sortNodes(getResponse<{ list: FileNode[] }>(r, "g").list.filter((n) => n.parentId === null))
  }
  const r = await client.call([
    ["FileNode/query", { accountId, filter: { parentId } }, "q"],
    ["FileNode/get", { accountId, "#ids": { resultOf: "q", name: "FileNode/query", path: "/ids" }, properties: PROPS }, "g"],
  ], USING)
  return sortNodes(getResponse<{ list: FileNode[] }>(r, "g").list.filter((n) => n.parentId === parentId))
}

/** Validate a node name the way the server will. Returns an error message or null. */
export function validateName(raw: string): string | null {
  const name = raw.trim()
  if (!name) return "Enter a name."
  if (name.includes("/")) return "Names can’t contain “/”."
  if (/[<>:"\\|?*]/.test(name)) return "Names can’t contain < > : \" \\ | ? or *."
  if (name === "." || name === "..") return "That name isn’t allowed."
  if (name.length > 255) return "Keep names under 255 characters."
  return null
}

export async function createFolder(client: JmapClient, parentId: string | null, name: string): Promise<string> {
  const res = await set(client, { create: { n: { "@type": "Directory", name: name.trim(), parentId } } })
  const bad = res.notCreated?.n
  if (bad) throw new JmapError(message(bad, name.trim()))
  return res.created?.n?.id ?? ""
}

/** "report.pdf" -> "report (2).pdf" */
function numbered(name: string, n: number): string {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
}

/** Upload a blob, then create the File node. Name clashes get a " (n)" suffix like Drive does. */
export async function uploadFile(client: JmapClient, parentId: string | null, file: File): Promise<FileNode> {
  const blob = await client.upload(file)
  const mediaType = file.type || blob.type || "application/octet-stream"
  for (let i = 1; i <= 50; i++) {
    const name = i === 1 ? file.name : numbered(file.name, i)
    // Read the node back in the same request: the server stores its own copy of the blob.
    const r = await client.call([
      ["FileNode/set", { accountId: client.accountId, create: { f: { "@type": "File", name, parentId, blobId: blob.blobId, mediaType } } }, "s"],
      ["FileNode/get", { accountId: client.accountId, ids: ["#f"], properties: PROPS }, "g"],
    ], USING)
    const res = getResponse<SetResult>(r, "s")
    const bad = res.notCreated?.f
    if (bad?.type === "alreadyExists") continue
    if (bad) throw new JmapError(message(bad, name))
    const c = res.created?.f
    const node = getResponse<{ list: FileNode[] }>(r, "g").list[0]
    return node ?? { id: c?.id ?? "", parentId, "@type": "File", name, size: c?.size ?? blob.size, modified: c?.modified, blobId: blob.blobId, mediaType }
  }
  throw new JmapError(`Too many files named “${file.name}”.`)
}

export async function renameNode(client: JmapClient, id: string, name: string): Promise<void> {
  const res = await set(client, { update: { [id]: { name: name.trim() } } })
  const bad = res.notUpdated?.[id]
  if (bad) throw new JmapError(message(bad, name.trim()))
}

export async function deleteNode(client: JmapClient, node: FileNode): Promise<void> {
  const res = await set(client, { destroy: [node.id], ...(isFolder(node) ? { onDestroyRemoveChildren: true } : {}) })
  const bad = res.notDestroyed?.[node.id]
  if (bad) throw new JmapError(message(bad))
}

/** Fetch the file with credentials and save it through a temporary link. */
export async function downloadNode(client: JmapClient, node: FileNode): Promise<void> {
  if (!node.blobId) throw new JmapError("This file has no content.")
  const url = await client.blobUrl({ blobId: node.blobId, name: node.name, type: node.mediaType ?? "application/octet-stream" })
  const a = document.createElement("a")
  a.href = url
  a.download = node.name
  a.rel = "noopener"
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
