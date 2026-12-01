import { describe, expect, it } from "vitest"
import { CONSENT_KEY, CONSENT_VERSION, PREFERENCE_KEYS, STORAGE_INVENTORY, applyConsent, makeConsent, preferencesAllowed, readConsent, saveConsent } from "./consent"
import { LEGAL_VERSIONS } from "@/legal/versions"

function memory(init: Record<string, string> = {}) {
  const m = new Map(Object.entries(init))
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}

describe("cookie consent storage", () => {
  it("has no choice until one is saved", () => {
    expect(readConsent(memory())).toBeNull()
  })
  it("saves a versioned choice with the policy version and time", () => {
    const s = memory()
    const c = saveConsent(true, s, new Date("2026-12-01T10:00:00Z"))
    expect(c).toEqual({ v: CONSENT_VERSION, necessary: true, preferences: true, analytics: false, at: "2026-12-01T10:00:00.000Z", policy: LEGAL_VERSIONS.cookies })
    expect(readConsent(s)).toEqual(c)
    expect(preferencesAllowed(s)).toBe(true)
  })
  it("asks again when the consent version changes", () => {
    const old = { ...makeConsent(true), v: CONSENT_VERSION - 1 }
    expect(readConsent(memory({ [CONSENT_KEY]: JSON.stringify(old) }))).toBeNull()
  })
  it("ignores unreadable or tampered records", () => {
    expect(readConsent(memory({ [CONSENT_KEY]: "{not json" }))).toBeNull()
    expect(readConsent(memory({ [CONSENT_KEY]: JSON.stringify({ v: CONSENT_VERSION, preferences: "yes" }) }))).toBeNull()
  })
  it("never records analytics as allowed", () => {
    const forged = { ...makeConsent(true), analytics: true }
    expect(readConsent(memory({ [CONSENT_KEY]: JSON.stringify(forged) }))?.analytics).toBe(false)
  })
  it("necessary only: forgets preference keys and keeps the necessary ones", () => {
    const s = memory({ "fllare.theme": "t-light", "fllare.layout": "\"full\"", "fllare.signedin": "1", "fllare.signup": "tok" })
    saveConsent(false, s)
    for (const k of PREFERENCE_KEYS) expect(s.getItem(k)).toBeNull()
    expect(s.getItem("fllare.signedin")).toBe("1")
    expect(s.getItem("fllare.signup")).toBe("tok")
    expect(preferencesAllowed(s)).toBe(false)
  })
  it("accept all keeps preference keys", () => {
    const s = memory({ "fllare.theme": "t-light" })
    applyConsent(makeConsent(true), s)
    expect(s.getItem("fllare.theme")).toBe("t-light")
  })
  it("lists only necessary and preference storage (no analytics exists)", () => {
    expect(new Set(STORAGE_INVENTORY.map((s) => s.category))).toEqual(new Set(["necessary", "preferences"]))
    expect(STORAGE_INVENTORY.map((s) => s.name)).toContain("fllare_session")
  })
})
