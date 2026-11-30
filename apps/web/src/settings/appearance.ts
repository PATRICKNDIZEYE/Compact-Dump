// Appearance preferences (Settings › Appearance). Stored on the account in the `appearance` pref and mirrored into the
// device keys the apps already read at start-up (fllare.layout, fllare.cal.*, fllare.timeFormat, fllare.weekStart).
import { useEffect, useRef } from "react"

import { getPref, setPref } from "@/mail/editor/templatesStore"
import { TIME_FORMAT_KEY, WEEK_START_KEY } from "@/lib/timeFormat"

export const APPEARANCE_KEY = "appearance"

export interface Appearance {
  /** App theme class; the App keeps the live value, this is the account's copy. */
  theme?: "t-light" | "t-dark"
  timeFormat: "24h" | "12h"
  weekStart: "1" | "0" | "6"
  mailLayout: "split" | "full"
  calView: "day" | "3day" | "week" | "month" | "agenda"
  calDensity: "compact" | "default" | "roomy"
}

const json = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v === null ? d : (JSON.parse(v) as T) } catch { return d } }
const raw = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }

/** What this device shows now. */
export function currentAppearance(): Appearance {
  return {
    timeFormat: raw(TIME_FORMAT_KEY) === "12h" ? "12h" : "24h",
    weekStart: (["0", "6"].includes(raw(WEEK_START_KEY) ?? "") ? raw(WEEK_START_KEY) : "1") as Appearance["weekStart"],
    mailLayout: json<string>("fllare.layout", "split") === "full" ? "full" : "split",
    calView: json<Appearance["calView"]>("fllare.cal.view", "week"),
    calDensity: json<Appearance["calDensity"]>("fllare.cal.density", "default"),
  }
}

export function applyAppearance(a: Partial<Appearance>) {
  try {
    if (a.timeFormat) localStorage.setItem(TIME_FORMAT_KEY, a.timeFormat)
    if (a.weekStart) localStorage.setItem(WEEK_START_KEY, a.weekStart)
    if (a.mailLayout) localStorage.setItem("fllare.layout", JSON.stringify(a.mailLayout))
    if (a.calView) localStorage.setItem("fllare.cal.view", JSON.stringify(a.calView))
    if (a.calDensity) localStorage.setItem("fllare.cal.density", JSON.stringify(a.calDensity))
  } catch { /* storage blocked: the account copy still applies on other devices */ }
}

let lastTheme: Appearance["theme"]

/** Save one change to the account and this device. */
export async function saveAppearance(patch: Partial<Appearance>): Promise<Appearance> {
  const next = { ...currentAppearance(), theme: lastTheme, ...patch }
  applyAppearance(next)
  await setPref(APPEARANCE_KEY, next)
  return next
}


/**
 * Shell hook: at start-up apply the account's appearance (including the theme) to this device; afterwards save
 * theme changes made anywhere (the account menu, ⌘K, Settings) back to the account.
 */
export function useAppearanceSync(theme: string, toggleTheme: () => void) {
  const ready = useRef(false)
  const toggle = useRef(toggleTheme)
  toggle.current = toggleTheme
  useEffect(() => {
    let live = true
    void getPref<Partial<Appearance> | null>(APPEARANCE_KEY, null).catch(() => null).then((a) => {
      if (!live) return
      if (a && typeof a === "object") {
        applyAppearance(a)
        if ((a.theme === "t-light" || a.theme === "t-dark") && a.theme !== theme) { lastTheme = a.theme; toggle.current() }
      }
      ready.current = true
    })
    return () => { live = false }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = theme === "t-light" ? "t-light" : "t-dark"
    if (!ready.current || lastTheme === t) { lastTheme = t; return }
    lastTheme = t
    void saveAppearance({ theme: t }).catch(() => undefined)
  }, [theme])
}
