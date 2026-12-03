// The assistant's hook points, kept apart from the panel so screens outside it (the stuck helper on sign-in, for
// example) can use them without pulling the panel's code into their bundle.
import { createContext, useContext } from "react"

import type { Who } from "./api"

export const ASK_EVENT = "fllare:ask"
export const SHARE_EVENT = "fllare:share-with-support"
export const OPEN_SETTINGS_EVENT = "fllare:open-settings"

export interface AskDetail { surface?: string; step?: string; errorCode?: string; question?: string }

export interface Ctx { open: (d?: AskDetail) => void; unread: number; who: Who }
export const AssistantCtx = createContext<Ctx | null>(null)

/** Open the assistant from anywhere inside an AssistantRoot; null outside one. */
export function useAssistant() {
  return useContext(AssistantCtx)
}

/** Ask from anywhere, even outside the provider (the event is picked up by the mounted root). */
export function askAssistant(d: AskDetail = {}) {
  window.dispatchEvent(new CustomEvent<AskDetail>(ASK_EVENT, { detail: d }))
}
