// React wrapper around StuckTracker: ticks once a second while mounted, counts only visible time, treats typing
// and clicks as activity, and follows the current step. Screens report failures and progress; the returned
// `signal` drives <StuckHelper/>.
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { StuckTracker, type StuckOptions, type StuckSignal } from "./stuck"

export interface StuckDetector {
  stepId: string
  /** The current reason to offer help, or null. */
  signal: StuckSignal | null
  /** A failed attempt on a field (validation error, wrong code, rejected password). */
  reportError: (field: string) => void
  /** The step moved forward without changing step (e.g. a code was resent). Clears the signal. */
  reportProgress: () => void
  /** Hide the current signal (the person dismissed the prompt); it can fire again after progress. */
  clear: () => void
}

const TICK_MS = 1000

export function useStuckDetector(stepId: string, options: StuckOptions & { enabled?: boolean } = {}): StuckDetector {
  const { enabled = true, idleMs, quietMs, errorThreshold, bounceThreshold, bounceWindowMs } = options
  const tracker = useMemo(() => new StuckTracker({ idleMs, quietMs, errorThreshold, bounceThreshold, bounceWindowMs }, Date.now()),
    [idleMs, quietMs, errorThreshold, bounceThreshold, bounceWindowMs])
  const [signal, setSignal] = useState<StuckSignal | null>(null)
  const ref = useRef(tracker)
  ref.current = tracker

  // Follow the step: arriving on a step is progress there; reversing back and forth is a signal of its own.
  useEffect(() => {
    const s = tracker.navigate(stepId, Date.now())
    setSignal(s)
  }, [stepId, tracker])

  useEffect(() => {
    if (!enabled) return
    const visible = () => typeof document === "undefined" || document.visibilityState === "visible"
    const t = setInterval(() => { const s = ref.current.tick(Date.now(), visible()); if (s) setSignal(s) }, TICK_MS)
    let last = 0
    const act = () => { const now = Date.now(); if (now - last > 500) { last = now; ref.current.activity(now) } }
    // Coming back to the tab: don't count the hidden time.
    const vis = () => { ref.current.tick(Date.now(), false) }
    document.addEventListener("keydown", act, true)
    document.addEventListener("pointerdown", act, true)
    document.addEventListener("visibilitychange", vis)
    return () => {
      clearInterval(t)
      document.removeEventListener("keydown", act, true)
      document.removeEventListener("pointerdown", act, true)
      document.removeEventListener("visibilitychange", vis)
    }
  }, [enabled])

  const reportError = useCallback((field: string) => { const s = ref.current.error(field, Date.now()); if (s) setSignal(s) }, [])
  const reportProgress = useCallback(() => { ref.current.progress(Date.now()); setSignal(null) }, [])
  const clear = useCallback(() => setSignal(null), [])
  return { stepId, signal: enabled ? signal : null, reportError, reportProgress, clear }
}
