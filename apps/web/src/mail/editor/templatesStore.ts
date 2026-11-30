// Templates (snippets) and a tiny prefs client. Prefs live on the gateway (`/api/v1/prefs`, cookie session,
// CSRF header on writes). Until that endpoint exists (404) we keep an in-memory copy so nothing breaks.

const BASE = "/api/v1/prefs"

type Prefs = Record<string, unknown>
let memory: Prefs = {}
let cache: Prefs | null = null
let inflight: Promise<Prefs> | null = null
/** False when the backend has no prefs endpoint yet: values then live only for this session. */
export let prefsPersisted = true

function normalise(j: unknown): Prefs {
  if (Array.isArray(j)) return Object.fromEntries(j.filter((x) => x && typeof x === "object" && "key" in x).map((x: { key: string; value: unknown }) => [x.key, x.value]))
  if (j && typeof j === "object") {
    const o = j as Record<string, unknown>
    return o.prefs && typeof o.prefs === "object" ? (o.prefs as Prefs) : o
  }
  return {}
}

export async function loadPrefs(force = false): Promise<Prefs> {
  if (cache && !force) return cache
  inflight ??= fetch(BASE, { credentials: "include" })
    .then(async (r) => {
      if (r.status === 404 || r.status === 405) { prefsPersisted = false; return { ...memory } }
      if (!r.ok) throw new Error(`prefs ${r.status}`)
      prefsPersisted = true
      return { ...memory, ...normalise(await r.json()) }
    })
    .catch(() => ({ ...memory }))
    .then((p) => { cache = p; return p })
    .finally(() => { inflight = null })
  return inflight
}

export async function getPref<T>(key: string, fallback: T): Promise<T> {
  const p = await loadPrefs()
  return (key in p ? (p[key] as T) : fallback) ?? fallback
}

export async function setPref(key: string, value: unknown): Promise<void> {
  memory[key] = value
  cache = { ...(cache ?? {}), [key]: value }
  if (!prefsPersisted) return
  try {
    const r = await fetch(`${BASE}/${encodeURIComponent(key)}`, {
      method: "PUT", credentials: "include", headers: { "content-type": "application/json", "x-fllare-request": "1" }, body: JSON.stringify(value),
    })
    if (r.status === 404 || r.status === 405) prefsPersisted = false
    else if (!r.ok) throw new Error(`prefs ${r.status}`)
  } catch (e) {
    if (e instanceof TypeError) return // offline: the in-memory copy stays
    throw e
  }
}

/* ---------------- templates ---------------- */

export interface Template { id: string; name: string; body: string }
export const TEMPLATES_KEY = "mail.templates"

export async function loadTemplates(): Promise<Template[]> {
  const v = await getPref<unknown>(TEMPLATES_KEY, [])
  return Array.isArray(v) ? v.filter((t): t is Template => Boolean(t) && typeof (t as Template).id === "string") : []
}
export const saveTemplates = (list: Template[]) => setPref(TEMPLATES_KEY, list)

export const newTemplateId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export const VARIABLES = ["first_name", "last_name", "company", "my_name"] as const

/** Replace {variables}; unknown ones stay visible so the writer notices. */
export function fillVars(body: string, vars: Partial<Record<string, string>>): string {
  return body.replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] ? vars[k]! : m))
}

/** Variables from the first recipient ("Ana Diaz <ana@acme.com>" or a bare address) and the sender's identity. */
export function templateVars(firstRecipient: string, contactName: string | undefined, myName: string): Record<string, string> {
  const email = firstRecipient.replace(/^.*<|>.*$/g, "").trim()
  const name = (contactName || (firstRecipient.includes("<") ? firstRecipient.split("<")[0]!.replace(/["']/g, "").trim() : "")).trim()
  const local = email.split("@")[0] ?? ""
  const guess = name || local.split(/[._-]+/).filter(Boolean).map((s) => s.replace(/^./, (c) => c.toUpperCase())).join(" ")
  const parts = guess.split(/\s+/).filter(Boolean)
  const domain = email.split("@")[1]?.split(".")[0] ?? ""
  const generic = /^(gmail|yahoo|outlook|hotmail|icloud|proton|protonmail|live|aol|me)$/i.test(domain)
  return {
    first_name: parts[0] ?? "",
    last_name: parts.length > 1 ? parts[parts.length - 1]! : "",
    company: generic || !domain ? "" : domain.replace(/^./, (c) => c.toUpperCase()),
    my_name: myName,
  }
}
