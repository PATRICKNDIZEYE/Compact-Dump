import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { LEGAL_VERSIONS, TERMS_VERSION } from "./versions"

describe("legal versions", () => {
  it("matches the version the gateway accepts and records at signup", () => {
    const rust = readFileSync(path.resolve(__dirname, "../../../../services/gateway/src/signup.rs"), "utf8")
    const m = /pub const TERMS_VERSION: &str = "([^"]+)";/.exec(rust)
    expect(m?.[1]).toBe(TERMS_VERSION)
  })
  it("keeps Terms and Privacy on the same version (they are accepted together)", () => {
    expect(LEGAL_VERSIONS.terms).toBe(LEGAL_VERSIONS.privacy)
  })
})
