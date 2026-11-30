// Signatures per identity: JMAP Identity.htmlSignature / textSignature.
import { useEffect, useState } from "react"

import { getResponse, JmapError, type JmapClient } from "@/jmap"
import { useClient } from "@/mail/editor/client"
import { htmlToText, sanitizeOutgoing, textToHtml } from "@/mail/editor/sanitize"

export interface SigIdentity { id: string; name: string; email: string; htmlSignature: string; textSignature: string }

export async function loadIdentities(client: JmapClient): Promise<SigIdentity[]> {
  const r = await client.call([["Identity/get", { accountId: client.accountId, properties: ["id", "name", "email", "textSignature", "htmlSignature"] }, "i"]])
  const list = getResponse<{ list: Partial<SigIdentity>[] }>(r, "i").list
  return list.map((i) => ({ id: i.id!, name: i.name ?? "", email: i.email ?? "", htmlSignature: i.htmlSignature ?? "", textSignature: i.textSignature ?? "" }))
}

/** The signature as editor HTML: the HTML signature, else the text one as paragraphs. Empty when none. */
export function signatureHtml(i: Pick<SigIdentity, "htmlSignature" | "textSignature"> | undefined): string {
  if (!i) return ""
  if (i.htmlSignature.trim()) {
    const html = sanitizeOutgoing(i.htmlSignature)
    // Settings edits only the text signature. If the two disagree, the text was edited last and wins.
    const norm = (t: string) => t.replace(/\s+/g, " ").trim()
    return i.textSignature.trim() && norm(i.textSignature) !== norm(htmlToText(html)) ? textToHtml(i.textSignature) : html
  }
  return i.textSignature.trim() ? textToHtml(i.textSignature) : ""
}

/** Save both forms: HTML for rich clients, a generated text version for the plain alternative. */
export async function saveSignature(client: JmapClient, id: string, html: string): Promise<void> {
  const clean = sanitizeOutgoing(html)
  const empty = !clean.replace(/<[^>]*>/g, "").trim() && !/<img/i.test(clean)
  const patch = { htmlSignature: empty ? "" : clean, textSignature: empty ? "" : htmlToText(clean) }
  const r = await client.call([["Identity/set", { accountId: client.accountId, update: { [id]: patch } }, "u"]])
  const res = getResponse<{ notUpdated?: Record<string, { type: string; description?: string }> }>(r, "u")
  const nu = res.notUpdated && Object.values(res.notUpdated)[0]
  if (nu) throw new JmapError(nu.description || nu.type)
}

/** The identity (matched by address) and its signature, loaded when the composer opens. */
export function useSignature(email: string): { identity: SigIdentity | undefined; identities: SigIdentity[]; html: string; ready: boolean; reload: () => void } {
  const client = useClient()
  const [list, setList] = useState<SigIdentity[]>([])
  const [ready, setReady] = useState(!client)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!client) return
    let live = true
    loadIdentities(client).then((l) => { if (live) { setList(l); setReady(true) } }).catch(() => { if (live) setReady(true) })
    return () => { live = false }
  }, [client, n])
  const identity = list.find((i) => i.email.toLowerCase() === email.toLowerCase()) ?? list[0]
  return { identity, identities: list, html: signatureHtml(identity), ready, reload: () => setN((x) => x + 1) }
}
