import { describe, expect, it } from "vitest"

import type { Mailbox } from "@/jmap"
import { BUILTIN_SPLITS, dateGroup, highlight, labelColor, LABEL_PALETTE, parseQuery, rowTime, searchFilter, splitFilters } from "./model"

const now = new Date(2026, 10, 30, 14, 0) // Mon 30 Nov 2026, 14:00 local

describe("rowTime", () => {
  it("formats by age", () => {
    expect(rowTime(new Date(2026, 10, 30, 11, 42).toISOString(), now)).toBe("11:42")
    expect(rowTime(new Date(2026, 10, 27, 9).toISOString(), now)).toBe("Fri")
    expect(rowTime(new Date(2026, 10, 8, 9).toISOString(), now)).toBe("Nov 8")
    expect(rowTime(new Date(2025, 10, 8, 9).toISOString(), now)).toBe("8 Nov 2025")
  })
})

describe("dateGroup", () => {
  it("groups into Today, Yesterday, This week, Last week, then months", () => {
    expect(dateGroup(new Date(2026, 10, 30, 8).toISOString(), now)).toBe("Today")
    expect(dateGroup(new Date(2026, 10, 29, 8).toISOString(), now)).toBe("Yesterday")
    expect(dateGroup(new Date(2026, 10, 25, 8).toISOString(), now)).toBe("Last week")
    expect(dateGroup(new Date(2026, 9, 3).toISOString(), now)).toBe("October")
    expect(dateGroup(new Date(2025, 9, 3).toISOString(), now)).toBe("October 2025")
  })
})

describe("search operators", () => {
  it("splits tokens from free text, with quoted values", () => {
    expect(parseQuery('from:megan invoice is:unread label:"Q1 plans"')).toEqual({
      tokens: [{ key: "from", value: "megan" }, { key: "is", value: "unread" }, { key: "label", value: "Q1 plans" }],
      text: "invoice",
    })
    expect(parseQuery("http://x.io note").tokens).toEqual([])
  })
  it("builds a JMAP filter, and unknown labels match nothing", () => {
    const boxes = [{ id: "f", name: "Finance", role: null }] as Mailbox[]
    expect(searchFilter("budget", [{ key: "label", value: "finance" }], boxes)).toEqual({ operator: "AND", conditions: [{ text: "budget" }, { inMailbox: "f" }] })
    expect(JSON.stringify(searchFilter("", [{ key: "label", value: "nope" }], boxes))).toContain("notKeyword")
    expect(searchFilter("", [], boxes)).toBeNull()
  })
  it("highlights every term", () => {
    expect(highlight("Pottery class and pottery", "pottery")).toEqual([
      { t: "Pottery", hit: true }, { t: " class and ", hit: false }, { t: "pottery", hit: true },
    ])
  })
})

describe("splits", () => {
  it("partition the inbox: each split excludes earlier ones, Calendar first, Other excludes all", () => {
    const f = splitFilters(BUILTIN_SPLITS, { inboxId: "a", domain: "acme.com", vips: ["vip@x.com"] }, []) as Record<string, { conditions: unknown[] }>
    expect(Object.keys(f)).toEqual(["calendar", "important", "team", "newsletters", "notifications", "other"])
    expect(f.calendar!.conditions).toHaveLength(2)
    expect(f.team!.conditions).toHaveLength(3)
    expect((f.other!.conditions[1] as { conditions: unknown[] }).conditions).toHaveLength(5)
  })
})

describe("labels", () => {
  it("get a stable colour from the muted palette", () => {
    expect(labelColor("Finance")).toBe(labelColor("finance"))
    expect(LABEL_PALETTE).toContain(labelColor("Clients"))
  })
})
