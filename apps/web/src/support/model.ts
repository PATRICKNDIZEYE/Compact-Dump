// Pure helpers for the "Need a hand?" panel (unit-tested in model.test.ts).
import type { Hours } from "./api"

export type StreamEvent = { event: string; data: Record<string, unknown> }

/** Split server-sent events out of a buffer; returns complete events and the unfinished rest. */
export function parseSse(buf: string): { events: StreamEvent[]; rest: string } {
  const events: StreamEvent[] = []
  const norm = buf.replace(/\r\n/g, "\n")
  const parts = norm.split("\n\n")
  const rest = parts.pop() ?? ""
  for (const part of parts) {
    let event = "message"
    const data: string[] = []
    for (const line of part.split("\n")) {
      if (line.startsWith(":")) continue
      if (line.startsWith("event:")) event = line.slice(6).trim()
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""))
    }
    if (!data.length) continue
    try { events.push({ event, data: JSON.parse(data.join("\n")) as Record<string, unknown> }) } catch { /* a malformed event is skipped */ }
  }
  return { events, rest }
}

/** Text as it streams: hide [[…]] markers (complete or still arriving); the server sends the cleaned text at the end. */
export function liveText(raw: string): string {
  let t = raw.replace(/\[\[[^\]]*\]\]/g, "")
  const open = t.lastIndexOf("[[")
  if (open >= 0) t = t.slice(0, open)
  if (t.endsWith("[")) t = t.slice(0, -1)
  return t.replace(/[ \t]+\n/g, "\n").trimEnd()
}

export interface Suggestion { label: string; question: string }

/** Three questions that fit where the person is. */
export function suggestions(surface: string, step?: string): Suggestion[] {
  const s = surface.toLowerCase()
  if (s === "signup") {
    if (step === "verify") return [
      { label: "My code didn’t arrive", question: "My confirmation code didn't arrive. What should I do?" },
      { label: "Can I use another address?", question: "Can I sign up with a different email address?" },
      { label: "How long does the code work?", question: "How long does the confirmation code work?" },
    ]
    return [
      { label: "I don’t have a domain yet", question: "I don't have a domain yet. Can I still sign up?" },
      { label: "My domain has no email", question: "My domain has no email yet. How does signup work?" },
      { label: "What happens after signup?", question: "What do I need to set up after creating the workspace?" },
    ]
  }
  if (s === "domain" || s === "onboarding" || s === "admin-domains") return [
    { label: "Check my DNS records", question: "Can you check my domain's DNS records and tell me what is missing?" },
    { label: "I added records but they show missing", question: "I added the DNS records but they still show as missing. Why?" },
    { label: "When do I switch MX?", question: "When should I switch my MX record to Compact?" },
  ]
  if (s === "mail") return [
    { label: "Set up my phone or mail app", question: "How do I use Compact in my phone's mail app or Outlook?" },
    { label: "Mail isn’t arriving", question: "Some mail isn't arriving. What should I check?" },
    { label: "Something isn’t working", question: "Something in the app isn't working for me. Can you look at recent errors?" },
  ]
  if (s === "calendar") return [
    { label: "Send an invitation", question: "How do I invite people from another company to a meeting?" },
    { label: "Invitations not received", question: "A guest says they never received my invitation. What should I check?" },
    { label: "Import a calendar", question: "How do I import my old calendar?" },
  ]
  return [
    { label: "Connect my domain", question: "How do I connect my domain to Compact?" },
    { label: "Use a mail app", question: "How do I use Compact in Apple Mail, Outlook or Thunderbird?" },
    { label: "Import my old mail", question: "How do I import my mail from my old provider?" },
  ]
}

/** "We reply within N business hours" plus, when the team is away, the next opening in the person's own time. */
export function availability(h: Hours | null | undefined, now = new Date(), locale?: string): { line: string; away: boolean } {
  if (!h) return { line: "", away: false }
  const within = h.replyWithinHours === 1 ? "1 business hour" : `${h.replyWithinHours} business hours`
  if (h.configured && h.open === false && h.nextOpenAt) {
    const at = new Date(h.nextOpenAt)
    const sameDay = at.toDateString() === now.toDateString()
    const tomorrow = new Date(now.getTime() + 86_400_000).toDateString() === at.toDateString()
    const time = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
    const day = sameDay ? "today" : tomorrow ? "tomorrow" : at.toLocaleDateString(locale, { weekday: "long" })
    return { line: `The team is away. Back ${day} at ${time}; we reply within ${within}.`, away: true }
  }
  return { line: `A person replies within ${within}.`, away: false }
}

/** Show an address without printing it in full on screen ("k***@fllare.test"). */
export function maskEmail(e: string | null | undefined): string {
  if (!e) return ""
  const [local, domain] = e.split("@")
  if (!domain || !local) return e
  return `${local.slice(0, 1)}***@${domain}`
}

/** "What did we share?": the snapshot as label/value rows, allow-listed fields only. */
export function sharedRows(ctx: Record<string, unknown> | null | undefined): { label: string; value: string }[] {
  if (!ctx) return []
  const rows: { label: string; value: string }[] = []
  const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "")
  const ws = ctx.workspace as Record<string, unknown> | null | undefined
  const dom = ctx.domain as Record<string, unknown> | null | undefined
  const signup = ctx.signup as Record<string, unknown> | null | undefined
  if (str(ctx.surface)) rows.push({ label: "Where you were", value: str(ctx.surface) + (str(ctx.step) ? ` › ${str(ctx.step)}` : "") })
  if (str(ctx.errorCode)) rows.push({ label: "Error code", value: str(ctx.errorCode) })
  if (ws && str(ws.name)) rows.push({ label: "Workspace", value: `${str(ws.name)} (${str(ws.primaryDomain)})` })
  if (str(ctx.role)) rows.push({ label: "Your role", value: str(ctx.role) })
  if (dom && str(dom.domain)) rows.push({ label: "Domain status", value: `${str(dom.domain)}: ${str(dom.status).replace(/_/g, " ")}` })
  if (signup && str(signup.step)) rows.push({ label: "Signup step", value: `${str(signup.step)}${signup.verified ? " (address confirmed)" : ""}` })
  return rows
}

/** Short relative time for message stamps. */
export function stamp(iso: string, now = new Date(), locale?: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const s = Math.max(0, (now.getTime() - d.getTime()) / 1000)
  if (s < 60) return "just now"
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })
  return d.toLocaleDateString(locale, { day: "numeric", month: "short" })
}
