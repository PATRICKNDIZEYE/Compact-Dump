// Every content page, keyed by its path.
import type { ContentPageData } from "./types.ts"
const mods = import.meta.glob<{ default: ContentPageData }>(["./*.ts", "!./types.ts", "!./index.ts"], { eager: true })
export const contentPages: ContentPageData[] = Object.values(mods).map((m) => m.default)
export const pageByPath = (p: string) => contentPages.find((c) => c.path === p)
