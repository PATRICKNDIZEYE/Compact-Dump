// @vitest-environment jsdom
import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useStuckDetector, type StuckDetector } from "./useStuckDetector"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement
let latest: StuckDetector
let visibility: DocumentVisibilityState = "visible"

function Probe({ step, idleMs }: { step: string; idleMs?: number }) {
  latest = useStuckDetector(step, { idleMs, quietMs: 0 })
  return null
}
const render = (step: string, idleMs = 10_000) => act(() => root.render(<Probe step={step} idleMs={idleMs} />))
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-12-01T09:00:00Z"))
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility })
  visibility = "visible"
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers() })

describe("useStuckDetector", () => {
  it("signals idle after the visible idle time", () => {
    render("signup-verify")
    advance(9000)
    expect(latest.signal).toBeNull()
    advance(2000)
    expect(latest.signal?.reason).toBe("idle")
  })

  it("pauses while the tab is hidden", () => {
    render("signup-verify")
    advance(5000)
    visibility = "hidden"; act(() => { document.dispatchEvent(new Event("visibilitychange")) })
    advance(60_000)
    expect(latest.signal).toBeNull()
    visibility = "visible"; act(() => { document.dispatchEvent(new Event("visibilitychange")) })
    advance(4000)
    expect(latest.signal).toBeNull()
    advance(2000)
    expect(latest.signal?.reason).toBe("idle")
  })

  it("signals repeated errors on one field and clears on progress", () => {
    render("signin-password")
    act(() => latest.reportError("password"))
    expect(latest.signal).toBeNull()
    act(() => latest.reportError("password"))
    expect(latest.signal).toMatchObject({ reason: "repeated-error", field: "password" })
    act(() => latest.reportProgress())
    expect(latest.signal).toBeNull()
  })

  it("dismissing hides the signal; a new step starts fresh", () => {
    render("signup-about")
    advance(11_000)
    expect(latest.signal?.reason).toBe("idle")
    act(() => latest.clear())
    expect(latest.signal).toBeNull()
    render("signup-company")
    expect(latest.stepId).toBe("signup-company")
    advance(5000)
    expect(latest.signal).toBeNull()
  })

  it("notices back-and-forth between steps", () => {
    for (const s of ["a", "b", "a", "b"]) { render(s); advance(500) }
    expect(latest.signal).toBeNull()
    render("a")
    expect(latest.signal?.reason).toBe("back-and-forth")
  })
})
