import { describe, expect, it } from "vitest"

import { compareBy, findDuplicates, guessMapping, matchFilter, mergedInput, parseCsv, parseVcf, relTime, rowsToInputs, toCsv, toVcf, type Contact } from "./model"

const c = (id: string, name: string, emails: string[] = [], extra: Partial<Contact> = {}): Contact => ({
  id, name, emails, phones: [], company: "", title: "", notes: "", noteList: [], groups: [], address: "", website: "", source: "book", ...extra,
})

describe("duplicates", () => {
  it("links contacts by shared email or identical name, transitively", () => {
    const g = findDuplicates([
      c("1", "Hannah Cole", ["h@a.test"]), c("2", "H. Cole", ["h@a.test", "hc@b.test"]), c("3", "Hannah  Cole", []),
      c("4", "Mei Lin", ["mei@c.test"]), c("5", "Unrelated", ["x@y.test"]),
    ])
    expect(g).toHaveLength(1)
    expect(g[0]!.map((x) => x.id).sort()).toEqual(["1", "2", "3"])
  })
  it("ignores directory colleagues", () => {
    expect(findDuplicates([c("1", "A B", ["a@x.test"]), c("dir:a", "A B", ["a@x.test"], { source: "directory" })])).toHaveLength(0)
  })
  it("merges every email, phone and group into the primary", () => {
    const m = mergedInput(c("1", "Hannah Cole", ["h@a.test"], { phones: ["+1 415 555 0100"], groups: ["Board"] }), [c("2", "H", ["H@a.test", "hc@b.test"], { phones: ["+14155550100", "+49 30 1"], groups: ["Board", "VIP"], company: "Northwind" })])
    expect(m.emails).toEqual(["h@a.test", "hc@b.test"])
    expect(m.phones).toHaveLength(2)
    expect(m.groups).toEqual(["Board", "VIP"])
    expect(m.company).toBe("Northwind")
    expect(m.name).toBe("Hannah Cole")
  })
})

describe("csv", () => {
  it("parses quotes, doubled quotes, embedded newlines and semicolon delimiters", () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n"l1\nl2",z\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["l1\nl2", "z"]])
    expect(parseCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]])
  })
  it("guesses a Google-style header and builds inputs", () => {
    const rows = parseCsv("First Name,Last Name,E-mail 1 - Value,Phone 1 - Value,Organization 1 - Name\nAda,Lovelace,ada@x.test,+44 1,Analytical\nBad,Email,nope,,\n,,,,")
    const map = guessMapping(rows[0]!)
    expect(map).toEqual(["firstName", "lastName", "email", "phone", "company"])
    const out = rowsToInputs(rows.slice(1), map)
    expect(out[0]!.input).toMatchObject({ name: "Ada Lovelace", email: "ada@x.test", company: "Analytical" })
    expect(out[1]!.error).toMatch(/valid email/)
  })
  it("round-trips through export", () => {
    const text = toCsv([c("1", 'Ann "A" Lee', ["a@x.test"], { company: "Co, Inc" })])
    const [head, row] = parseCsv(text)
    expect(head![0]).toBe("Name")
    expect(row![0]).toBe('Ann "A" Lee')
    expect(row![5]).toBe("Co, Inc")
  })
})

describe("vcard", () => {
  it("parses folded lines, escapes and several cards", () => {
    const rows = parseVcf("BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ada Love\r\n lace\r\nN:Lovelace;Ada;;;\r\nEMAIL;TYPE=WORK:ada@x.test\r\nTEL;TYPE=CELL:+44 1\r\nORG:Analytical\\, Ltd;R&D\r\nNOTE:line1\\nline2\r\nCATEGORIES:Board,VIP\r\nEND:VCARD\r\nBEGIN:VCARD\r\nFN:\r\nEND:VCARD\r\n")
    expect(rows).toHaveLength(2)
    expect(rows[0]!.input).toMatchObject({ name: "Ada Lovelace", email: "ada@x.test", phone: "+44 1", company: "Analytical, Ltd, R&D", notes: "line1\nline2", groups: ["Board", "VIP"] })
    expect(rows[1]!.error).toBeTruthy()
  })
  it("exports what it can read back", () => {
    const text = toVcf([c("1", "Ada Lovelace", ["ada@x.test"], { phones: ["+44 1"], company: "A; B", notes: "x,y\nz", groups: ["Board"] })])
    const [r] = parseVcf(text)
    expect(r!.input).toMatchObject({ name: "Ada Lovelace", email: "ada@x.test", phone: "+44 1", company: "A; B", notes: "x,y\nz", groups: ["Board"] })
  })
})

describe("filters and sort", () => {
  const ada = c("1", "Ada", ["ada@x.test"], { company: "Analytical", groups: ["Board"] })
  const now = Date.parse("2026-11-30T12:00:00Z")
  it("matches text, groups and last-contacted windows", () => {
    expect(matchFilter(ada, { field: "company", op: "contains", value: "analyt" }, undefined)).toBe(true)
    expect(matchFilter(ada, { field: "group", op: "is", value: "board" }, undefined)).toBe(true)
    expect(matchFilter(ada, { field: "title", op: "empty", value: "" }, undefined)).toBe(true)
    expect(matchFilter(ada, { field: "lastContacted", op: "within", value: "7" }, { last: "2026-11-27T12:00:00Z", count: 3 }, now)).toBe(true)
    expect(matchFilter(ada, { field: "lastContacted", op: "olderThan", value: "30" }, { last: "2026-11-27T12:00:00Z", count: 3 }, now)).toBe(false)
    expect(matchFilter(ada, { field: "lastContacted", op: "olderThan", value: "30" }, undefined, now)).toBe(true)
  })
  it("sorts missing values last in both directions", () => {
    const list = [c("a", "A", [], { company: "" }), c("b", "B", [], { company: "Zed" }), c("c", "C", [], { company: "Acme" })]
    expect([...list].sort(compareBy({ key: "company", dir: "asc" }, new Map())).map((x) => x.id)).toEqual(["c", "b", "a"])
    expect([...list].sort(compareBy({ key: "company", dir: "desc" }, new Map())).map((x) => x.id)).toEqual(["b", "c", "a"])
  })
})

describe("relTime", () => {
  const now = new Date("2026-11-30T12:00:00Z")
  it("reads naturally", () => {
    expect(relTime("2026-11-30T11:55:00Z", now)).toBe("5m ago")
    expect(relTime("2026-11-29T09:00:00Z", now)).toBe("Yesterday")
    expect(relTime("2026-11-20T09:00:00Z", now)).toBe("10d ago")
    expect(relTime("2026-12-02T12:00:00Z", now)).toBe("In 2d")
  })
})
