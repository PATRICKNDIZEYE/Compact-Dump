import { describe, expect, it } from "vitest"
import { StuckTracker, mutedSteps, muteStep } from "./stuck"
import { clock, pickHint, verifyHelp } from "./content"

const run = (t: StuckTracker, from: number, to: number, visible = true) => {
  let s = null
  for (let now = from; now <= to; now += 1000) s = t.tick(now, visible) ?? s
  return s
}

describe("StuckTracker: idle", () => {
  it("fires once after idleMs of visible time without progress", () => {
    const t = new StuckTracker({ idleMs: 10_000, quietMs: 0 }, 0)
    expect(run(t, 1000, 9000)).toBeNull()
    expect(run(t, 10_000, 10_000)?.reason).toBe("idle")
    expect(run(t, 11_000, 30_000)).toBeNull() // once per step
  })
  it("doesn't count time while the tab is hidden", () => {
    const t = new StuckTracker({ idleMs: 10_000, quietMs: 0 }, 0)
    run(t, 1000, 5000)
    expect(run(t, 6000, 60_000, false)).toBeNull()
    expect(t.idleFor).toBe(5000)
    expect(run(t, 61_000, 64_000)).toBeNull()
    expect(run(t, 65_000, 66_000)?.reason).toBe("idle")
  })
  it("waits while the person is typing", () => {
    const t = new StuckTracker({ idleMs: 5000, quietMs: 8000 }, 0)
    t.activity(4000)
    expect(run(t, 1000, 11_000)).toBeNull()
    expect(run(t, 12_000, 12_000)?.reason).toBe("idle")
  })
  it("starts over on progress, and can fire again", () => {
    const t = new StuckTracker({ idleMs: 5000, quietMs: 0 }, 0)
    expect(run(t, 1000, 5000)?.reason).toBe("idle")
    t.progress(5000)
    expect(run(t, 6000, 9000)).toBeNull()
    expect(run(t, 10_000, 10_000)?.reason).toBe("idle")
  })
})

describe("StuckTracker: repeated errors", () => {
  it("fires on the second failure of the same field, not across fields", () => {
    const t = new StuckTracker({ errorThreshold: 2 }, 0)
    expect(t.error("email", 1)).toBeNull()
    expect(t.error("password", 2)).toBeNull()
    const s = t.error("email", 3)
    expect(s).toMatchObject({ reason: "repeated-error", field: "email", count: 2 })
    expect(t.error("email", 4)).toBeNull() // not again until progress
    t.progress(5)
    expect(t.error("email", 6)).toBeNull()
    expect(t.error("email", 7)?.field).toBe("email")
  })
})

describe("StuckTracker: back and forth", () => {
  it("fires after repeated reversals between steps", () => {
    const t = new StuckTracker({ bounceThreshold: 3, bounceWindowMs: 60_000 }, 0)
    expect(t.navigate("a", 0)).toBeNull()
    expect(t.navigate("b", 1000)).toBeNull()
    expect(t.navigate("a", 2000)).toBeNull()
    expect(t.navigate("b", 3000)).toBeNull()
    expect(t.navigate("a", 4000)?.reason).toBe("back-and-forth")
  })
  it("ignores reversals spread over a long time", () => {
    const t = new StuckTracker({ bounceThreshold: 3, bounceWindowMs: 10_000 }, 0)
    let s = null
    for (let i = 0; i < 8; i++) s = t.navigate(i % 2 ? "b" : "a", i * 20_000) ?? s
    expect(s).toBeNull()
  })
  it("moving forward is progress on the new step", () => {
    const t = new StuckTracker({ idleMs: 5000, quietMs: 0 }, 0)
    run(t, 1000, 4000)
    t.navigate("next", 4000)
    expect(t.idleFor).toBe(0)
  })
})

describe("mute for a step", () => {
  it("stores muted steps without duplicates", () => {
    const mem = new Map<string, string>()
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
    muteStep("signup-verify", store); muteStep("signup-verify", store); muteStep("signin-email", store)
    expect(mutedSteps(store)).toEqual(["signup-verify", "signin-email"])
  })
})

describe("help content", () => {
  it("formats countdowns", () => { expect(clock(24)).toBe("0:24"); expect(clock(75)).toBe("1:15") })
  it("picks the hint for the field, then a general one", () => {
    const hints = verifyHelp({ to: "a@b.co", resendIn: 24, onResend: () => {} })
    expect(pickHint(hints, "repeated-error", "code")?.id).toBe("verify-wrong-code")
    expect(pickHint(hints, "idle")?.id).toBe("verify-no-code")
    expect(pickHint(hints, "idle")?.actions[0]).toMatchObject({ label: "Resend in 0:24", disabled: true })
  })
})
