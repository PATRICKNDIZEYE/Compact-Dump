// Deciding that someone seems stuck, without React: the pure core of useStuckDetector (unit-tested in
// stuck.test.ts). Signals:
// - idle: no progress on this step for `idleMs` of *visible* time (hidden tabs don't count), and no typing or
//   clicking for `quietMs`, so the prompt never interrupts someone who is busy filling the form;
// - repeated-error: the same field failed validation `errorThreshold` times since the last progress
//   (a wrong code, a rejected password, a refused domain…);
// - back-and-forth: the person keeps reversing between steps (A → B → A → B) within `bounceWindowMs`.
// Each signal fires once per step until there is progress, so the prompt doesn't nag.

export type StuckReason = "idle" | "repeated-error" | "back-and-forth"
export interface StuckSignal { reason: StuckReason; field?: string; count?: number; at: number }

export interface StuckOptions {
  /** Visible time without progress before "idle" (default 50 s). */
  idleMs?: number
  /** Time since the last keystroke or click required before "idle" (default 8 s). */
  quietMs?: number
  /** Failures on one field before "repeated-error" (default 2). */
  errorThreshold?: number
  /** Direction reversals between steps before "back-and-forth" (default 3). */
  bounceThreshold?: number
  bounceWindowMs?: number
}

export const STUCK_DEFAULTS: Required<StuckOptions> = { idleMs: 50_000, quietMs: 8_000, errorThreshold: 2, bounceThreshold: 3, bounceWindowMs: 120_000 }

export class StuckTracker {
  readonly opts: Required<StuckOptions>
  private idle = 0
  private lastTick: number
  private lastActivity: number
  private errors = new Map<string, number>()
  private fired = new Set<string>()
  private visits: { step: string; at: number }[] = []

  constructor(opts: StuckOptions = {}, now: number) {
    this.opts = { ...STUCK_DEFAULTS, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => v !== undefined)) }
    this.lastTick = now
    this.lastActivity = -Infinity
  }

  /** Visible time without progress so far (ms). */
  get idleFor() { return this.idle }

  /** Call about once a second. Only visible time counts toward "idle". */
  tick(now: number, visible: boolean): StuckSignal | null {
    const dt = Math.max(0, now - this.lastTick)
    this.lastTick = now
    if (!visible) return null
    this.idle += dt
    if (this.idle >= this.opts.idleMs && now - this.lastActivity >= this.opts.quietMs) return this.fire("idle", now)
    return null
  }

  /** Typing or clicking on the page: not progress, but it delays "idle". */
  activity(now: number) { this.lastActivity = now }

  /** The step moved forward (a field saved, a code sent, a check passed): start over. */
  progress(now: number) {
    this.idle = 0
    this.lastTick = now
    this.errors.clear()
    this.fired.clear()
  }

  /** A failed attempt on `field`. */
  error(field: string, now: number): StuckSignal | null {
    const n = (this.errors.get(field) ?? 0) + 1
    this.errors.set(field, n)
    this.lastActivity = now
    if (n >= this.opts.errorThreshold) return this.fire("repeated-error", now, field, n)
    return null
  }

  /** The person arrived on `step` (forward or back). Also counts as progress on the new step. */
  navigate(step: string, now: number): StuckSignal | null {
    const last = this.visits[this.visits.length - 1]
    if (last?.step === step) return null
    this.visits.push({ step, at: now })
    this.visits = this.visits.filter((v) => now - v.at <= this.opts.bounceWindowMs)
    this.progress(now)
    // A reversal is a return to the step visited two moves ago: A → B → A.
    let reversals = 0
    for (let i = 2; i < this.visits.length; i++) if (this.visits[i]!.step === this.visits[i - 2]!.step) reversals++
    if (reversals >= this.opts.bounceThreshold) {
      this.visits = [{ step, at: now }]
      return { reason: "back-and-forth", at: now, count: reversals }
    }
    return null
  }

  private fire(reason: StuckReason, now: number, field?: string, count?: number): StuckSignal | null {
    const key = `${reason}:${field ?? ""}`
    if (this.fired.has(key)) return null
    this.fired.add(key)
    return { reason, field, count, at: now }
  }
}

/* ---- "Don't show again for this step" ---- */

export const MUTED_KEY = "fllare.help.muted"

export function mutedSteps(store: Pick<Storage, "getItem"> | null = safeStorage()): string[] {
  try { const v = JSON.parse(store?.getItem(MUTED_KEY) ?? "[]") as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [] } catch { return [] }
}

export function muteStep(stepId: string, store: Pick<Storage, "getItem" | "setItem"> | null = safeStorage()) {
  const next = [...new Set([...mutedSteps(store), stepId])]
  try { store?.setItem(MUTED_KEY, JSON.stringify(next)) } catch { /* storage blocked: muted for this visit only */ }
  sessionMuted.add(stepId)
}

/** Muted in this visit even when storage is blocked or Preferences is off (the key is cleared on tab close). */
const sessionMuted = new Set<string>()
export const isMuted = (stepId: string) => sessionMuted.has(stepId) || mutedSteps().includes(stepId)

function safeStorage(): Storage | null { try { return window.localStorage } catch { return null } }
