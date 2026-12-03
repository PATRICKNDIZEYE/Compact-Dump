import { describe, expect, it } from "vitest"
import { availability, liveText, maskEmail, parseSse, sharedRows, suggestions } from "./model"

describe("parseSse", () => {
  it("splits complete events and keeps the rest", () => {
    const { events, rest } = parseSse('event: delta\ndata: {"text":"Hel"}\n\nevent: delta\ndata: {"text":"lo"}\n\nevent: do')
    expect(events).toEqual([{ event: "delta", data: { text: "Hel" } }, { event: "delta", data: { text: "lo" } }])
    expect(rest).toBe("event: do")
  })
  it("ignores comments (keep-alive) and malformed data", () => {
    const { events } = parseSse(": ping\n\nevent: x\ndata: {nope\n\nevent: done\r\ndata: {}\r\n\r\n")
    expect(events).toEqual([{ event: "done", data: {} }])
  })
})

describe("liveText", () => {
  it("hides markers, complete or half-streamed", () => {
    expect(liveText("Add the TXT record. [[help:domain-verify]]")).toBe("Add the TXT record.")
    expect(liveText("Add it. [[help:dom")).toBe("Add it.")
    expect(liveText("Add it. [")).toBe("Add it.")
    expect(liveText("Use [brackets] normally")).toBe("Use [brackets] normally")
  })
})

describe("suggestions", () => {
  it("fits the surface and step", () => {
    expect(suggestions("signup", "verify")[0]!.label).toMatch(/code/)
    expect(suggestions("domain")[0]!.question).toMatch(/DNS/)
    expect(suggestions("anything")).toHaveLength(3)
  })
})

describe("availability", () => {
  it("promises business hours without a time zone or place", () => {
    expect(availability({ configured: false, open: null, nextOpenAt: null, replyWithinHours: 8 }).line).toBe("A person replies within 8 business hours.")
    const now = new Date("2026-12-01T18:00:00Z")
    const a = availability({ configured: true, open: false, nextOpenAt: "2026-12-02T09:00:00Z", replyWithinHours: 1 }, now, "en-GB")
    expect(a.away).toBe(true)
    expect(a.line).toMatch(/^The team is away\. Back (tomorrow|today) at .+; we reply within 1 business hour\.$/)
    expect(a.line).not.toMatch(/UTC|GMT|Europe|Africa|America/)
  })
})

describe("privacy helpers", () => {
  it("masks addresses and lists only allow-listed context", () => {
    expect(maskEmail("kwame@fllare.test")).toBe("k***@fllare.test")
    const rows = sharedRows({ surface: "domain", step: "records", workspace: { name: "Compact dev", primaryDomain: "fllare.test" }, domain: { domain: "fllare.test", status: "records_ready" }, secret: "x" })
    expect(rows.map((r) => r.label)).toEqual(["Where you were", "Workspace", "Domain status"])
    expect(rows[2]!.value).toBe("fllare.test: records ready")
  })
})
