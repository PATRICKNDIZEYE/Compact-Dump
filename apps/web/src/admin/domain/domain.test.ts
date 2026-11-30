import { describe, expect, it } from "vitest"
import { cleanDomain } from "./AddDomain"
import { relativeHost, sortRecords, ttlWords, type DomainRecord } from "./api"

const rec = (id: string, group: string, required: boolean): DomainRecord => ({ id, group, type: "TXT", name: "x", value: "y", purpose: "", required, status: "ok", detail: "", found: [] })

describe("domain helpers", () => {
  it("cleans what people paste", () => {
    expect(cleanDomain(" https://WWW.Acme.com/about?x=1 ")).toBe("acme.com")
    expect(cleanDomain("ada@Acme.com")).toBe("acme.com")
    expect(cleanDomain("acme.com.")).toBe("acme.com")
    expect(cleanDomain("mail.acme.co.uk")).toBe("mail.acme.co.uk")
  })
  it("shows the host relative to the zone for registrars that want it", () => {
    expect(relativeHost("acme.com", "acme.com")).toBe("@")
    expect(relativeHost("_dmarc.acme.com", "acme.com")).toBe("_dmarc")
    expect(relativeHost("v1-rsa._domainkey.acme.com", "acme.com")).toBe("v1-rsa._domainkey")
    expect(relativeHost("other.test", "acme.com")).toBe("other.test")
  })
  it("orders required before recommended, in setup order", () => {
    const ids = sortRecords([rec("a", "autoconfig", false), rec("b", "dmarc", true), rec("c", "verify", true), rec("d", "mx", true), rec("e", "srv", false), rec("f", "dkim", true)]).map((r) => r.id)
    expect(ids).toEqual(["c", "d", "f", "b", "a", "e"])
  })
  it("says TTLs in words", () => {
    expect(ttlWords(null)).toBe("—")
    expect(ttlWords(300)).toBe("5 min")
    expect(ttlWords(60)).toBe("60 s")
    expect(ttlWords(3600)).toBe("1 h")
    expect(ttlWords(86400)).toBe("1 day")
    expect(ttlWords(172800)).toBe("2 days")
  })
})
