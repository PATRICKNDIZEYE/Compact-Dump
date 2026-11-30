// Pure parts of the first-run welcome flow.
export const ONBOARDING_PREF = "onboarding"
export type OnboardingState = "pending" | "done" | "skipped"

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Plain signature text as the HTML the editor stores: one paragraph per line, markup escaped. */
export const signatureToHtml = (t: string) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => `<p>${esc(l)}</p>`).join("")

/** Should the flow open? Only for a person the admin just added, and only until they finish or skip it. */
export const shouldWelcome = (pref: unknown): boolean => typeof pref === "object" && pref !== null && (pref as { state?: unknown }).state === "pending"
