// Appearance preferences that change how dates and times are drawn (Settings › Appearance). They live on this
// device in localStorage and follow the account through the `appearance` pref (applied at startup, see settings/appearance.ts).

export const TIME_FORMAT_KEY = "fllare.timeFormat" // "24h" | "12h"
export const WEEK_START_KEY = "fllare.weekStart" // "1" Monday | "0" Sunday | "6" Saturday

const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }

/** True when the person chose a 12-hour clock. */
export const hour12 = () => read(TIME_FORMAT_KEY) === "12h"

/** First day of the week: 1 Monday (default), 0 Sunday, 6 Saturday. */
export function weekStart(): 0 | 1 | 6 {
  const v = read(WEEK_START_KEY)
  return v === "0" ? 0 : v === "6" ? 6 : 1
}

/** "14:05" or "2:05 PM". */
export function fmtHM(d: Date): string {
  if (!hour12()) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
  const h = d.getHours() % 12 || 12
  return `${h}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() < 12 ? "AM" : "PM"}`
}

/** Hour label for a time grid: "09:00" or "9 AM". */
export function fmtHour(h: number): string {
  if (!hour12()) return `${String(h).padStart(2, "0")}:00`
  return `${h % 12 || 12} ${h < 12 || h === 24 ? "AM" : "PM"}`
}

/** Weekday names in display order for the chosen week start. */
export function weekdayNames(style: "short" | "narrow2"): string[] {
  const base = style === "short" ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]
  const s = weekStart()
  return Array.from({ length: 7 }, (_, i) => base[(s + i) % 7]!)
}
