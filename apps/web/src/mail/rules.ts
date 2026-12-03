// Mail rules: a structured rule list (stored in the `mail.rules` preference) compiled to one Sieve
// script that Stalwart runs at delivery, managed over JMAP for Sieve (RFC 9661) through /jmap/.
// `parseSieve` reads back the subset `compileSieve` writes, so the server copy can be checked.
//
// Semantics, per matching rule, in this order:
//   mark read / star (imap4flags, set first: flags only affect actions that follow),
//   forward (redirect :copy; Stalwart allows one redirect per message),
//   label (fileinto :copy, so the message also stays where it was going),
//   then at most one of move / archive / delete (Trash) / junk, which take it out of the Inbox.
// Archive and "skip the inbox" are the same thing in Compact: the message goes to Archive.
//
// Stalwart keeps out-of-office (JMAP VacationResponse) in its own Sieve script named "managed", and
// only one script can be active: turning auto-reply on activates "managed" and deactivates ours.
// So our script always includes "managed" (when auto-reply is off its body is `if false`), and the
// gateway and the mail app re-activate ours when they find it switched off.
import type { JmapClient, Json } from "@/jmap"

export type Field = "from" | "to" | "subject" | "list-id" | "has-attachment" | "thread"
export type Op = "contains" | "is" | "not-contains"
export interface Condition { field: Field; op: Op; value: string }

export type Action =
  | { type: "read" }
  | { type: "star" }
  | { type: "forward"; to: string }
  | { type: "label"; mailboxId: string; name: string }
  | { type: "move"; mailboxId: string; name: string }
  | { type: "archive" }
  | { type: "delete" }
  | { type: "junk" }

/** "forward" is Settings › Mail › Forwarding: every message, redirected with a copy kept (no conditions). */
export type RuleKind = "filter" | "mute" | "block" | "forward"
export interface Rule {
  id: string
  name: string
  kind: RuleKind
  enabled: boolean
  match: "all" | "any"
  conditions: Condition[]
  actions: Action[]
}

export interface Box { id: string; name: string }
/** Mailboxes the compiler needs for archive, delete and junk. */
export interface Targets { archive?: Box; trash?: Box; junk?: Box }

export const SCRIPT_NAME = "fllare"
/** Stalwart's out-of-office script. */
export const VACATION_SCRIPT = "managed"
export const RULES_PREF = "mail.rules"

export const FIELD_LABEL: Record<Field, string> = {
  from: "From", to: "To or Cc", subject: "Subject", "list-id": "Mailing list (List-Id)", "has-attachment": "Has attachment", thread: "In conversation",
}
export const OP_LABEL: Record<Op, string> = { contains: "contains", is: "is exactly", "not-contains": "does not contain" }

const ORDER: Action["type"][] = ["read", "star", "forward", "label", "move", "archive", "delete", "junk"]
const FINAL = new Set<Action["type"]>(["move", "archive", "delete", "junk"])

/** Actions in canonical order, with at most one final (move/archive/delete/junk) action. */
export function normalizeActions(actions: Action[]): Action[] {
  const sorted = [...actions].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type))
  const out: Action[] = []
  let final = false
  for (const a of sorted) {
    if (FINAL.has(a.type)) { if (final) continue; final = true }
    if ((a.type === "read" || a.type === "star" || a.type === "forward") && out.some((x) => x.type === a.type)) continue
    if (a.type === "label" && out.some((x) => x.type === "label" && x.mailboxId === a.mailboxId)) continue
    out.push(a)
  }
  return out
}

/** Why a rule can't be saved, or null. */
export function ruleProblem(r: Rule): string | null {
  if (!r.conditions.length && r.kind !== "forward") return "Add at least one condition."
  if (r.conditions.some((c) => c.field !== "has-attachment" && !c.value.trim())) return "Fill in every condition."
  if (!r.actions.length) return "Choose at least one action."
  const fwd = r.actions.find((a) => a.type === "forward")
  if (fwd && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fwd.to.trim())) return "Enter a valid forwarding address."
  return null
}

/* ---------------- compile ---------------- */

export const sieveString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
const list = (xs: string[]) => (xs.length === 1 ? sieveString(xs[0]!) : `[${xs.map(sieveString).join(", ")}]`)

function testFor(c: Condition, need: Set<string>): string {
  const match = c.op === "is" ? ":is" : ":contains"
  const neg = c.op === "not-contains" ? "not " : ""
  const v = c.value.trim()
  switch (c.field) {
    case "from": return `${neg}address ${match} "from" ${sieveString(v)}`
    case "to": return `${neg}address ${match} ["to", "cc"] ${sieveString(v)}`
    case "subject": return `${neg}header ${match} "subject" ${sieveString(v)}`
    case "list-id": return `${neg}header ${match} "list-id" ${sieveString(v)}`
    case "thread": return `${neg}header :contains ["in-reply-to", "references"] ${sieveString(v.replace(/^<|>$/g, ""))}`
    case "has-attachment":
      need.add("mime")
      return `${c.op === "not-contains" ? "not " : ""}header :mime :anychild :contains "content-disposition" "attachment"`
  }
}

function fileinto(box: Box, copy: boolean, need: Set<string>): string {
  need.add("fileinto"); need.add("mailboxid")
  if (copy) need.add("copy")
  return `fileinto ${copy ? ":copy " : ""}:mailboxid ${sieveString(box.id)} ${sieveString(box.name)};`
}

function target(t: Targets, k: keyof Targets, label: string): Box {
  const b = t[k]
  if (!b) throw new Error(`Your account has no ${label} folder.`)
  return b
}

/** Compile the enabled rules to one Sieve script. Throws if a rule needs a folder the account lacks. */
export function compileSieve(rules: Rule[], t: Targets): string {
  const need = new Set<string>()
  const blocks: string[] = []
  for (const r of rules) {
    if (!r.enabled || ruleProblem(r)) continue
    const tests = r.conditions.map((c) => testFor(c, need))
    const cond = tests.length === 0 ? "true" : tests.length === 1 ? tests[0]! : `${r.match === "any" ? "anyof" : "allof"} (${tests.join(", ")})`
    const body: string[] = []
    for (const a of normalizeActions(r.actions)) {
      switch (a.type) {
        case "read": need.add("imap4flags"); body.push(`addflag "\\\\Seen";`); break
        case "star": need.add("imap4flags"); body.push(`addflag "\\\\Flagged";`); break
        case "forward": need.add("copy"); body.push(`redirect :copy ${sieveString(a.to.trim())};`); break
        case "label": body.push(fileinto({ id: a.mailboxId, name: a.name }, true, need)); break
        case "move": body.push(fileinto({ id: a.mailboxId, name: a.name }, false, need)); break
        case "archive": body.push(fileinto(target(t, "archive", "Archive"), false, need)); break
        case "delete": body.push(fileinto(target(t, "trash", "Trash"), false, need), "stop;"); break
        case "junk": body.push(fileinto(target(t, "junk", "Spam"), false, need), "stop;"); break
      }
    }
    const name = r.name.replace(/[\r\n]+/g, " ").trim()
    blocks.push(`# rule ${r.id.replace(/\s/g, "")} ${r.kind} ${sieveString(name)}\nif ${cond} {\n${body.map((l) => `  ${l}`).join("\n")}\n}`)
  }
  const order = ["fileinto", "mailboxid", "copy", "imap4flags", "mime"]
  const req = ["include", ...order.filter((x) => need.has(x))]
  return [
    "# Compact mail rules. Generated by Compact from your saved rules; edits made here are replaced on the next save.",
    `require ${list(req)};`,
    `# Out-of-office replies (Stalwart's own script) keep working while these rules are active.\ninclude :personal :optional ${sieveString(VACATION_SCRIPT)};`,
    ...blocks,
  ].join("\n\n") + "\n"
}

/* ---------------- parse (the subset compileSieve writes) ---------------- */

type Tok = { t: "str" | "tag" | "id" | "punct" | "comment"; v: string }

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (/\s/.test(c)) { i++; continue }
    if (c === "#") { const e = src.indexOf("\n", i); const end = e < 0 ? src.length : e; out.push({ t: "comment", v: src.slice(i + 1, end).trim() }); i = end; continue }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); if (e < 0) throw new Error("Unterminated comment"); i = e + 2; continue }
    if (c === '"') {
      let v = ""; i++
      while (i < src.length && src[i] !== '"') { if (src[i] === "\\") i++; v += src[i] ?? ""; i++ }
      if (src[i] !== '"') throw new Error("Unterminated string")
      i++; out.push({ t: "str", v }); continue
    }
    if (c === ":") { const m = /^:[A-Za-z_][A-Za-z0-9_-]*/.exec(src.slice(i)); if (!m) throw new Error(`Bad tag at ${i}`); out.push({ t: "tag", v: m[0].slice(1).toLowerCase() }); i += m[0].length; continue }
    if ("[](){},;".includes(c)) { out.push({ t: "punct", v: c }); i++; continue }
    const m = /^[A-Za-z_][A-Za-z0-9_.-]*/.exec(src.slice(i))
    if (!m) throw new Error(`Unexpected "${c}" at ${i}`)
    out.push({ t: "id", v: m[0].toLowerCase() }); i += m[0].length
  }
  return out
}

/** Parse a script written by `compileSieve` back to rules. Unknown constructs throw. */
export function parseSieve(src: string, t: Targets): Rule[] {
  const toks = tokenize(src)
  let i = 0
  const peek = () => toks[i]
  const next = () => { const x = toks[i++]; if (!x) throw new Error("Unexpected end of script"); return x }
  const expect = (v: string) => { const x = next(); if (x.v !== v || x.t === "str") throw new Error(`Expected ${v}, got ${x.v}`) }
  const strings = (): string[] => {
    const x = next()
    if (x.t === "str") return [x.v]
    if (x.v !== "[") throw new Error("Expected a string or string list")
    const out: string[] = []
    for (;;) { const s = next(); if (s.t !== "str") throw new Error("Expected a string"); out.push(s.v); const d = next(); if (d.v === "]") break; if (d.v !== ",") throw new Error("Expected , or ]") }
    return out
  }
  const tags = () => { const out: string[] = []; while (peek()?.t === "tag") out.push(next().v); return out }

  const test = (): { conds: Condition[]; match: "all" | "any" } => {
    const x = next()
    if (x.v === "true") return { conds: [], match: "all" }
    if (x.v === "allof" || x.v === "anyof") {
      expect("(")
      const conds: Condition[] = []
      for (;;) { conds.push(single(next())); const d = next(); if (d.v === ")") break; if (d.v !== ",") throw new Error("Expected , or )") }
      return { conds, match: x.v === "anyof" ? "any" : "all" }
    }
    return { conds: [single(x)], match: "all" }
  }
  const single = (x: Tok): Condition => {
    let neg = false
    if (x.v === "not") { neg = true; x = next() }
    const tg = tags()
    const op: Op = neg ? "not-contains" : tg.includes("is") ? "is" : "contains"
    if (x.v === "address") {
      const hs = strings(), v = strings()[0] ?? ""
      return { field: hs.includes("from") ? "from" : "to", op, value: v }
    }
    if (x.v === "header") {
      const hs = strings().map((h) => h.toLowerCase()), v = strings()[0] ?? ""
      if (tg.includes("mime") && hs.includes("content-disposition")) return { field: "has-attachment", op: neg ? "not-contains" : "contains", value: "" }
      if (hs.includes("in-reply-to") || hs.includes("references")) return { field: "thread", op, value: v }
      if (hs.includes("list-id")) return { field: "list-id", op, value: v }
      if (hs.includes("subject")) return { field: "subject", op, value: v }
    }
    throw new Error(`Unsupported test "${x.v}"`)
  }
  const box = (id: string, key: keyof Targets) => Boolean(id) && t[key]?.id === id
  const action = (cmd: Tok, out: Action[]) => {
    if (cmd.v === "stop") { expect(";"); return }
    if (cmd.v === "addflag") {
      const f = strings()[0] ?? ""; expect(";")
      if (f === "\\Seen") out.push({ type: "read" }); else if (f === "\\Flagged") out.push({ type: "star" }); else throw new Error(`Unsupported flag ${f}`)
      return
    }
    if (cmd.v === "redirect") { tags(); const to = strings()[0] ?? ""; expect(";"); out.push({ type: "forward", to }); return }
    if (cmd.v === "fileinto") {
      const tg: string[] = []
      let id = ""
      while (peek()?.t === "tag") { const g = next().v; tg.push(g); if (g === "mailboxid") id = strings()[0] ?? "" }
      const name = strings()[0] ?? ""; expect(";")
      if (tg.includes("copy")) out.push({ type: "label", mailboxId: id, name })
      else if (box(id, "trash")) out.push({ type: "delete" })
      else if (box(id, "junk")) out.push({ type: "junk" })
      else if (box(id, "archive")) out.push({ type: "archive" })
      else out.push({ type: "move", mailboxId: id, name })
      return
    }
    throw new Error(`Unsupported command "${cmd.v}"`)
  }

  const rules: Rule[] = []
  let header: { id: string; kind: RuleKind; name: string } | null = null
  while (i < toks.length) {
    const x = next()
    if (x.t === "comment") {
      const m = /^rule (\S+) (filter|mute|block|forward) "((?:[^"\\]|\\.)*)"$/.exec(x.v)
      if (m) header = { id: m[1]!, kind: m[2] as RuleKind, name: m[3]!.replace(/\\(.)/g, "$1") }
      continue
    }
    if (x.v === "require") { strings(); expect(";"); continue }
    if (x.v === "include") { tags(); strings(); expect(";"); continue }
    if (x.v !== "if") throw new Error(`Unsupported statement "${x.v}"`)
    const { conds, match } = test()
    expect("{")
    const actions: Action[] = []
    while (peek() && peek()!.v !== "}") { const c = next(); if (c.t === "comment") continue; action(c, actions) }
    expect("}")
    const h = header ?? { id: `r${rules.length + 1}`, kind: "filter" as RuleKind, name: `Rule ${rules.length + 1}` }
    rules.push({ id: h.id, name: h.name, kind: h.kind, enabled: true, match, conditions: conds, actions })
    header = null
  }
  return rules
}

/* ---------------- forwarding (Settings › Mail) ---------------- */

/** Forward every incoming message to `to`, keeping a copy (Stalwart allows one redirect per message). */
export function forwardRule(to: string, id = newRuleId()): Rule {
  return { id, name: `Forward all mail to ${to}`, kind: "forward", enabled: true, match: "all", conditions: [], actions: [{ type: "forward", to }] }
}

/* ---------------- shortcuts used by the thread menus ---------------- */

export const newRuleId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Mute: later replies in this conversation skip the Inbox and are marked read. */
export function muteRule(rootMessageId: string, subject: string): Rule {
  const id = rootMessageId.replace(/^<|>$/g, "")
  return { id: newRuleId(), name: `Muted: ${subject || "(no subject)"}`, kind: "mute", enabled: true, match: "all",
    conditions: [{ field: "thread", op: "contains", value: id }], actions: [{ type: "read" }, { type: "archive" }] }
}

/** Block: everything from this address goes to Spam. */
export function blockRule(address: string): Rule {
  return { id: newRuleId(), name: `Blocked: ${address}`, kind: "block", enabled: true, match: "all",
    conditions: [{ field: "from", op: "is", value: address.trim().toLowerCase() }], actions: [{ type: "junk" }] }
}

/** A starting point for "Create filter…" from a message. */
export function draftRuleFrom(e: { from?: { email: string }[] | null; subject?: string | null }): Rule {
  const from = e.from?.[0]?.email ?? ""
  return { id: newRuleId(), name: from ? `From ${from}` : "New rule", kind: "filter", enabled: true, match: "all",
    conditions: from ? [{ field: "from", op: "contains", value: from }] : [{ field: "subject", op: "contains", value: e.subject ?? "" }], actions: [] }
}

/** The root Message-ID of a conversation: the first References entry, else the oldest message's id. */
export function threadRoot(msgs: { messageId?: string[] | null; references?: string[] | null }[]): string | null {
  for (const m of msgs) { const r = m.references?.[0]; if (r) return r.replace(/^<|>$/g, "") }
  const id = msgs[0]?.messageId?.[0]
  return id ? id.replace(/^<|>$/g, "") : null
}

/* ---------------- server (JMAP for Sieve) ---------------- */

const SIEVE_USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:sieve"]
type R = { methodResponses: [string, Record<string, unknown>, string][] }
const resp = (r: unknown, tag: string) => (r as R).methodResponses.find((m) => m[2] === tag)?.[1] ?? {}

/** True if the server advertises JMAP for Sieve for this account. */
export function sieveSupported(client: JmapClient): boolean {
  const s = client.session as unknown as { capabilities?: Record<string, unknown> }
  return Boolean(s.capabilities?.["urn:ietf:params:jmap:sieve"])
}

/** Upload, validate and activate the compiled script as the account's only active script. */
export async function installSieve(client: JmapClient, script: string): Promise<void> {
  const up = await client.upload(new File([script], `${SCRIPT_NAME}.sieve`, { type: "application/sieve" }))
  const a = client.accountId
  const pre = await client.call([
    ["SieveScript/validate", { accountId: a, blobId: up.blobId }, "v"],
    ["SieveScript/get", { accountId: a, properties: ["name", "isActive"] }, "g"],
  ], SIEVE_USING)
  const err = resp(pre, "v").error as { description?: string } | null | undefined
  if (err) throw new Error(`The server rejected the rules: ${err.description ?? "invalid script"}`)
  const existing = ((resp(pre, "g").list ?? []) as { id: string; name: string }[]).find((s) => s.name === SCRIPT_NAME)
  const set: Record<string, Json> = existing
    ? { accountId: a, update: { [existing.id]: { blobId: up.blobId } }, onSuccessActivateScript: existing.id }
    : { accountId: a, create: { s: { name: SCRIPT_NAME, blobId: up.blobId } }, onSuccessActivateScript: "#s" }
  const r = await client.call([["SieveScript/set", set, "s"]], SIEVE_USING)
  const res = resp(r, "s") as { notCreated?: Record<string, { description?: string; type: string }>; notUpdated?: Record<string, { description?: string; type: string }> }
  const bad = Object.values(res.notCreated ?? {})[0] ?? Object.values(res.notUpdated ?? {})[0]
  if (bad) throw new Error(`The server rejected the rules: ${bad.description ?? bad.type}`)
}

/** Re-activate the Compact script if something (turning auto-reply on or off) switched it off. */
export async function ensureSieveActive(client: JmapClient): Promise<boolean> {
  const a = client.accountId
  const r = await client.call([["SieveScript/get", { accountId: a, properties: ["name", "isActive"] }, "g"]], SIEVE_USING)
  const s = ((resp(r, "g").list ?? []) as { id: string; name: string; isActive: boolean }[]).find((x) => x.name === SCRIPT_NAME)
  if (!s || s.isActive) return false
  await client.call([["SieveScript/set", { accountId: a, onSuccessActivateScript: s.id }, "s"]], SIEVE_USING)
  return true
}

/** The active Compact script as text, or null. */
export async function fetchSieve(client: JmapClient): Promise<string | null> {
  const a = client.accountId
  const r = await client.call([["SieveScript/get", { accountId: a, properties: ["name", "blobId", "isActive"] }, "g"]], SIEVE_USING)
  const s = ((resp(r, "g").list ?? []) as { name: string; blobId: string }[]).find((x) => x.name === SCRIPT_NAME)
  if (!s) return null
  const url = await client.blobUrl({ blobId: s.blobId, name: `${SCRIPT_NAME}.sieve`, type: "application/sieve" } as never)
  try { return await (await fetch(url)).text() } finally { URL.revokeObjectURL(url) }
}
