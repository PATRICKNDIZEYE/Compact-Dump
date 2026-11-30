// "Save to Files": a FileNode in the root pointing at the attachment's blob. A name clash gets " (2)", " (3)"…
import { CORE, getResponse, JmapError, type Attachment, type JmapClient } from "@/jmap"

const FILENODE = "urn:ietf:params:jmap:filenode"

export function numberedName(name: string, n: number): string {
  const dot = name.lastIndexOf(".")
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`
}

export async function saveToFiles(client: JmapClient, a: Attachment): Promise<string> {
  const base = a.name || "attachment"
  for (let i = 1; i <= 50; i++) {
    const name = i === 1 ? base : numberedName(base, i)
    const r = await client.call([["FileNode/set", { accountId: client.accountId, create: { f: { "@type": "File", name, parentId: null, blobId: a.blobId, mediaType: a.type || "application/octet-stream" } } }, "s"]], [CORE, FILENODE])
    const res = getResponse<{ created?: Record<string, { id: string }>; notCreated?: Record<string, { type: string; description?: string }> }>(r, "s")
    const bad = res.notCreated?.f
    if (!bad) return name
    if (bad.type !== "alreadyExists") throw new JmapError(bad.type === "overQuota" ? "You’re out of storage." : bad.description || bad.type)
  }
  throw new JmapError(`Too many files named “${base}”.`)
}
