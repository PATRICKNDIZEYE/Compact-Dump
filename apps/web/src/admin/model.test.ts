import { describe, expect, it } from "vitest"
import { parseCsv, splitCsvLine } from "./People"

describe("CSV import", () => {
  it("splits quoted cells", () => {
    expect(splitCsvLine('"Uwase, Grace",grace@x.io')).toEqual(["Uwase, Grace", "grace@x.io"])
    expect(splitCsvLine('a,"say ""hi""",c')).toEqual(["a", 'say "hi"', "c"])
  })
  it("reads name,email with validation", () => {
    const rows = parseCsv("name,email\nGrace Uwase,Grace@x.io\nBob,bob@other.io\nBad,b ad@x.io\nDup,grace@x.io\nAmara,amara@x.io", "x.io", new Set(["amara@x.io"]))
    expect(rows.map((r) => [r.localPart, r.name, r.problem])).toEqual([
      ["grace", "Grace Uwase", null], ["bob", "Bob", "Not on x.io"], ["b ad", "Bad", "Invalid address"], ["grace", "Dup", "Duplicate row"], ["amara", "Amara", "Already exists"],
    ])
  })
  it("reads first/last/username columns and headerless rows", () => {
    expect(parseCsv("First name,Last name,Username\nAna,Diaz,ana.diaz", "x.io", new Set())[0]).toMatchObject({ localPart: "ana.diaz", name: "Ana Diaz", problem: null })
    expect(parseCsv("tom@x.io,Tom B", "x.io", new Set())[0]).toMatchObject({ localPart: "tom", name: "Tom B" })
  })
})
