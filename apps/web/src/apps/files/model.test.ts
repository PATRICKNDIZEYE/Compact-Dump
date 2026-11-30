import { describe, expect, it } from "vitest"
import type { FileNode } from "./api"
import { folderStats, formatBytes, inModified, isInside, kindOf, pathTo, sortNodes } from "./model"

const f = (id: string, name: string, parentId: string | null, extra: Partial<FileNode> = {}): FileNode => ({ id, name, parentId, "@type": "File", ...extra })
const d = (id: string, name: string, parentId: string | null): FileNode => ({ id, name, parentId, "@type": "Directory" })

describe("files model", () => {
  it("classifies by media type then extension", () => {
    expect(kindOf(f("1", "a.pdf", null))).toBe("pdf")
    expect(kindOf(f("1", "a", null, { mediaType: "image/png" }))).toBe("image")
    expect(kindOf(f("1", "Q3.xlsx", null))).toBe("sheet")
    expect(kindOf(f("1", "deck.pptx", null))).toBe("slide")
    expect(kindOf(f("1", "x.docx", null))).toBe("doc")
    expect(kindOf(d("1", "Board", null))).toBe("folder")
    expect(kindOf(f("1", "blob.bin", null))).toBe("other")
  })
  it("sorts folders first, then by key and direction", () => {
    const l = [f("1", "b.txt", null, { size: 5 }), d("2", "Zed", null), f("3", "a.txt", null, { size: 9 })]
    expect(sortNodes(l, { key: "name", dir: "asc" }).map((x) => x.id)).toEqual(["2", "3", "1"])
    expect(sortNodes(l, { key: "size", dir: "desc" }).map((x) => x.id)).toEqual(["2", "3", "1"])
    expect(sortNodes(l, { key: "size", dir: "asc" }).map((x) => x.id)).toEqual(["2", "1", "3"])
  })
  it("walks paths and refuses moving a folder into itself", () => {
    const nodes = [d("a", "A", null), d("b", "B", "a"), d("c", "C", "b")]
    const m = new Map(nodes.map((n) => [n.id, n]))
    expect(pathTo(m, "c").map((n) => n.name)).toEqual(["A", "B", "C"])
    expect(isInside(m, "c", "a")).toBe(true)
    expect(isInside(m, "a", "c")).toBe(false)
  })
  it("totals folder contents", () => {
    const s = folderStats([d("a", "A", null), d("b", "B", "a"), f("1", "x", "b", { size: 10 }), f("2", "y", "a", { size: 5 })])
    expect(s.get("a")).toEqual({ items: 3, bytes: 15 })
  })
  it("formats sizes and modified windows", () => {
    expect(formatBytes(1536)).toBe("1.5 KB")
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB")
    const now = new Date("2026-11-30T12:00:00")
    expect(inModified("2026-11-25T10:00:00", "week", now)).toBe(true)
    expect(inModified("2026-10-01T10:00:00", "month", now)).toBe(false)
    expect(inModified(undefined, "today", now)).toBe(false)
  })
})
