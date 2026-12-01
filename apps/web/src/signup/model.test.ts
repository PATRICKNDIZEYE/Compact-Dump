import { describe, expect, it } from "vitest"

import { fromE164, nameFromDomain, nextSetupStep, parseTeam, passwordStrength, toE164 } from "./model"

describe("password strength", () => {
  it("refuses short passwords and the email address", () => {
    expect(passwordStrength("short").ok).toBe(false)
    expect(passwordStrength("grace-is-great-99", "grace@acme.com").ok).toBe(false)
    expect(passwordStrength("aaaaaaaaaaaa").ok).toBe(false)
  })
  it("rates long, varied passwords higher", () => {
    const weak = passwordStrength("password12")
    const strong = passwordStrength("Blue-harbour-lantern-42")
    expect(weak.ok).toBe(true)
    expect(strong.score).toBeGreaterThan(weak.score)
    expect(strong.label).toBe("Strong")
  })
})

describe("phone numbers", () => {
  it("builds E.164 and drops a trunk zero", () => {
    expect(toE164("44", "020 7946 0958")).toBe("+442079460958")
    expect(toE164("1", "")).toBe("")
  })
  it("splits by the longest calling code", () => {
    expect(fromE164("+250788123456")).toEqual({ code: "250", number: "788123456" })
    expect(fromE164("+442079460958")).toEqual({ code: "44", number: "2079460958" })
  })
})

describe("team step", () => {
  it("accepts names and addresses, one per line or comma", () => {
    expect(parseTeam("ada, Ben@acme.co\nada\n bad@@x", "acme.co")).toEqual({ emails: ["ada@acme.co", "ben@acme.co"], invalid: ["bad@@x"] })
  })
})

describe("setup", () => {
  it("resumes at the first open step", () => {
    expect(nextSetupStep(undefined)).toBe("domain")
    expect(nextSetupStep({ domain: "later" })).toBe("import")
    expect(nextSetupStep({ domain: "done", import: "skipped", team: "done" })).toBe("done")
  })
  it("names workspaces from domains", () => {
    expect(nameFromDomain("acme-tools.co.uk")).toBe("Acme Tools")
  })
})

describe("domain answers", () => {
  it("cleans typed domains and suggests a mailbox name", async () => {
    const { cleanDomainInput, localFromName, barStep } = await import("./model")
    expect(cleanDomainInput(" https://www.Acme-Tools.co.uk/about ")).toBe("acme-tools.co.uk")
    expect(cleanDomainInput("acme.com.")).toBe("acme.com")
    expect(localFromName("Grace Uwase")).toBe("grace")
    expect(localFromName("  ")).toBe("owner")
    expect(barStep("no_domain")).toBe("company")
    expect(barStep("prove")).toBe("verify")
    expect(barStep("secure")).toBe("secure")
  })
})
