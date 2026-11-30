import { describe, expect, it } from "vitest"

import {
  blockRule, compileSieve, draftRuleFrom, forwardRule, muteRule, normalizeActions, parseSieve, ruleProblem, sieveString, threadRoot,
  type Rule, type Targets,
} from "./rules"

const T: Targets = { archive: { id: "h", name: "Archive" }, trash: { id: "b", name: "Deleted Items" }, junk: { id: "c", name: "Junk Mail" } }

const rule = (over: Partial<Rule>): Rule => ({ id: "r1", name: "Rule", kind: "filter", enabled: true, match: "all", conditions: [], actions: [], ...over })

describe("compileSieve", () => {
  it("files into a label by mailbox id and keeps the message in the Inbox", () => {
    const s = compileSieve([rule({ conditions: [{ field: "from", op: "contains", value: "billing@acme.com" }], actions: [{ type: "label", mailboxId: "w", name: "Finance" }] })], T)
    expect(s).toContain('require ["include", "fileinto", "mailboxid", "copy"];')
    expect(s).toContain('include :personal :optional "managed";')
    expect(s).toContain('if address :contains "from" "billing@acme.com" {\n  fileinto :copy :mailboxid "w" "Finance";\n}')
  })

  it("sets flags before filing, forwards with :copy, and uses one final action", () => {
    const s = compileSieve([rule({
      match: "any",
      conditions: [{ field: "subject", op: "is", value: "Invoice" }, { field: "list-id", op: "not-contains", value: "news" }],
      actions: [{ type: "archive" }, { type: "read" }, { type: "forward", to: "ap@acme.com" }, { type: "star" }, { type: "delete" }],
    })], T)
    expect(s).toContain('if anyof (header :is "subject" "Invoice", not header :contains "list-id" "news") {')
    const body = s.slice(s.indexOf("{"))
    expect(body.indexOf('addflag "\\\\Seen";')).toBeLessThan(body.indexOf("fileinto"))
    expect(body).toContain('addflag "\\\\Flagged";')
    expect(body).toContain('redirect :copy "ap@acme.com";')
    expect(body).toContain('fileinto :mailboxid "h" "Archive";')
    expect(body).not.toContain("Deleted Items")
    expect(s).toContain('"imap4flags"')
  })

  it("escapes quotes and backslashes", () => {
    expect(sieveString('a "b" \\c')).toBe('"a \\"b\\" \\\\c"')
    const s = compileSieve([rule({ name: 'Say "hi"\nnow', conditions: [{ field: "subject", op: "contains", value: 'he said "x"' }], actions: [{ type: "read" }] })], T)
    expect(s).toContain('header :contains "subject" "he said \\"x\\""')
    expect(s).toContain('# rule r1 filter "Say \\"hi\\" now"')
  })

  it("skips disabled and incomplete rules", () => {
    const s = compileSieve([
      rule({ enabled: false, conditions: [{ field: "from", op: "contains", value: "x" }], actions: [{ type: "read" }] }),
      rule({ id: "r2", conditions: [{ field: "from", op: "contains", value: "" }], actions: [{ type: "read" }] }),
    ], T)
    expect(s).not.toContain("if ")
    expect(s).toContain('require "include";')
    expect(s).toContain('include :personal :optional "managed";')
  })

  it("needs the folders it files into", () => {
    expect(() => compileSieve([blockRule("spam@x.com")], {})).toThrow(/Spam/)
  })

  it("compiles mute and block", () => {
    const m = compileSieve([muteRule("<abc@mail.x>", "Lunch")], T)
    expect(m).toContain('header :contains ["in-reply-to", "references"] "abc@mail.x"')
    expect(m).toContain('fileinto :mailboxid "h" "Archive";')
    const b = compileSieve([blockRule("Spam@X.com ")], T)
    expect(b).toContain('address :is "from" "spam@x.com"')
    expect(b).toContain('fileinto :mailboxid "c" "Junk Mail";\n  stop;')
  })

  it("matches attachments with the mime extension", () => {
    const s = compileSieve([rule({ conditions: [{ field: "has-attachment", op: "contains", value: "" }], actions: [{ type: "star" }] })], T)
    expect(s).toContain('"mime"')
    expect(s).toContain('header :mime :anychild :contains "content-disposition" "attachment"')
  })
})

describe("parseSieve", () => {
  it("round-trips every condition and action", () => {
    const rules: Rule[] = [
      rule({ id: "a1", name: "Finance", conditions: [{ field: "from", op: "contains", value: "billing@acme.com" }, { field: "has-attachment", op: "contains", value: "" }],
        actions: [{ type: "read" }, { type: "star" }, { type: "forward", to: "ap@acme.com" }, { type: "label", mailboxId: "w", name: "Finance" }, { type: "move", mailboxId: "x", name: "Legal" }] }),
      rule({ id: "a2", name: 'Quotes "and" \\ slashes', match: "any", conditions: [{ field: "to", op: "is", value: "sales@fllare.test" }, { field: "subject", op: "not-contains", value: "re:" }, { field: "list-id", op: "contains", value: "dev.lists" }], actions: [{ type: "archive" }] }),
      rule({ id: "a3", name: "Trash it", conditions: [{ field: "subject", op: "contains", value: "lottery" }], actions: [{ type: "delete" }] }),
      { ...muteRule("root@x", "Lunch"), id: "m1" },
      { ...blockRule("bad@x.com"), id: "b1" },
    ]
    const back = parseSieve(compileSieve(rules, T), T)
    expect(back).toEqual(rules.map((r) => ({ ...r, actions: normalizeActions(r.actions) })))
  })

  it("rejects what it does not understand", () => {
    expect(() => parseSieve('if exists "x" { keep; }', T)).toThrow()
    expect(() => parseSieve('if header :contains "subject" "x" { vacation "away"; }', T)).toThrow()
    expect(() => parseSieve('if header :contains "subject" "x {', T)).toThrow()
  })

  it("ignores block comments and names rules it has no header for", () => {
    const r = parseSieve('/* hand written */ if header :contains "subject" "x" { addflag "\\\\Seen"; }', T)
    expect(r).toEqual([rule({ id: "r1", name: "Rule 1", conditions: [{ field: "subject", op: "contains", value: "x" }], actions: [{ type: "read" }] })])
  })
})

describe("helpers", () => {
  it("normalizes actions to one final action in a fixed order", () => {
    expect(normalizeActions([{ type: "junk" }, { type: "read" }, { type: "archive" }, { type: "read" }]).map((a) => a.type)).toEqual(["read", "archive"])
  })

  it("explains why a rule can't be saved", () => {
    expect(ruleProblem(rule({}))).toMatch(/condition/)
    expect(ruleProblem(rule({ conditions: [{ field: "from", op: "contains", value: "x" }] }))).toMatch(/action/)
    expect(ruleProblem(rule({ conditions: [{ field: "from", op: "contains", value: "x" }], actions: [{ type: "forward", to: "nope" }] }))).toMatch(/forwarding/)
    expect(ruleProblem(rule({ conditions: [{ field: "has-attachment", op: "contains", value: "" }], actions: [{ type: "read" }] }))).toBeNull()
  })

  it("finds a conversation's root Message-ID", () => {
    expect(threadRoot([{ messageId: ["<b@x>"], references: ["<a@x>", "<b@x>"] }])).toBe("a@x")
    expect(threadRoot([{ messageId: ["a@x"], references: null }, { messageId: ["b@x"], references: ["a@x"] }])).toBe("a@x")
    expect(threadRoot([])).toBeNull()
  })

  it("drafts a rule from a message", () => {
    const r = draftRuleFrom({ from: [{ email: "news@acme.com" }], subject: "Weekly" })
    expect(r.conditions).toEqual([{ field: "from", op: "contains", value: "news@acme.com" }])
    expect(r.actions).toEqual([])
  })
})

describe("forwarding", () => {
  it("forwards every message with a copy kept and round-trips", () => {
    const r = forwardRule("me@elsewhere.io", "rfwd")
    expect(ruleProblem(r)).toBeNull()
    const script = compileSieve([r], {})
    expect(script).toContain('if true {\n  redirect :copy "me@elsewhere.io";\n}')
    expect(script).toContain('# rule rfwd forward')
    expect(parseSieve(script, {})).toEqual([{ ...r }])
  })
})
