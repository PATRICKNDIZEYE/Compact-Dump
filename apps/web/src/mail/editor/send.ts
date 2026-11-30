// Rich send: multipart/alternative (plain text + HTML) with inline cid: images, via JMAP Email/set.
import { buildSendCalls, getResponse, JmapError, type EmailAddress, type Invocation, type Json, type JmapClient, type SendParams } from "@/jmap"
import type { InlineImage } from "@/mail/editor/sanitize"

export interface RichSendParams extends Omit<SendParams, "accountId" | "body"> {
  /** Plain-text alternative. */
  text: string
  /** Sanitised HTML body with cid: image references. */
  html: string
  inline?: InlineImage[]
  bcc?: EmailAddress[]
  holdFor?: number
  keywords?: Record<string, boolean>
}

/** The Email/set + EmailSubmission/set request for a rich message (exported for tests). */
export function buildRichCalls(accountId: string, p: RichSendParams): Invocation[] {
  const calls = buildSendCalls({ ...p, accountId, body: p.text })
  const draft = (calls[0]![1].create as Record<string, Record<string, Json>>).draft!
  if (p.bcc?.length) draft.bcc = p.bcc as unknown as Json
  draft.textBody = [{ partId: "text", type: "text/plain" }]
  draft.htmlBody = [{ partId: "html", type: "text/html" }]
  draft.bodyValues = { text: { value: p.text }, html: { value: p.html } }
  const parts = [
    ...(p.attachments ?? []).map((a) => ({ blobId: a.blobId, type: a.type, name: a.name, disposition: "attachment" })),
    ...(p.inline ?? []).map((i) => ({ blobId: i.blobId, type: i.type, name: i.name, disposition: "inline", cid: i.cid })),
  ]
  if (parts.length) draft.attachments = parts as unknown as Json
  const sub = calls[1]![1] as Record<string, Json>
  if (p.holdFor && p.holdFor > 0) {
    const rcpt = [...p.to, ...(p.cc ?? []), ...(p.bcc ?? [])].map((a) => ({ email: a.email }))
    ;(sub.create as Record<string, Record<string, Json>>).sub!.envelope = { mailFrom: { email: p.from.email, parameters: { HOLDFOR: String(Math.round(p.holdFor)) } }, rcptTo: rcpt }
  }
  const upd = (sub.onSuccessUpdateEmail as Record<string, Record<string, Json>>)["#sub"]!
  for (const [k, v] of Object.entries(p.keywords ?? {})) upd[`keywords/${k}`] = v
  return calls
}

export async function sendRich(client: JmapClient, p: RichSendParams): Promise<void> {
  const r = await client.call(buildRichCalls(client.accountId, p))
  for (const id of ["d", "s"]) {
    const res = getResponse<{ notCreated?: Record<string, { type: string; description?: string }> }>(r, id)
    const nc = res.notCreated && Object.values(res.notCreated)[0]
    if (nc) throw new JmapError(`${nc.type}${nc.description ? `: ${nc.description}` : ""}`)
  }
}
