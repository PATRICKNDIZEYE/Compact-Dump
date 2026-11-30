// Download a blob with the session. The page's CSP only allows fetch to our own origin, so blobs are
// fetched from the JMAP download URL, never from blob: object URLs.
import { authHeaders, fillTemplate, JmapError, requestQueue, type JmapClient } from "@/jmap"

export async function fetchBlob(client: JmapClient, a: { blobId: string; name?: string | null; type?: string }): Promise<Blob> {
  const url = fillTemplate(client.session.downloadUrl, { accountId: client.accountId, blobId: a.blobId, name: a.name ?? "attachment", type: a.type ?? "application/octet-stream" })
  return requestQueue(async () => {
    const res = await fetch(url, { headers: authHeaders() })
    if (!res.ok) throw new JmapError(`Download failed (${res.status}).`, res.status)
    return res.blob()
  })
}
