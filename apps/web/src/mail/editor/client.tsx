// The JMAP client for editor and viewer components, provided once by the Shell so deep components
// (compose, attachment viewer, notification centre) don't need it threaded through every prop.
import { createContext, useContext, type ReactNode } from "react"

import type { JmapClient } from "@/jmap"

const Ctx = createContext<JmapClient | null>(null)

export function ClientProvider({ client, children }: { client: JmapClient; children: ReactNode }) {
  return <Ctx.Provider value={client}>{children}</Ctx.Provider>
}

/** The signed-in client, or null outside the Shell (tests, storybook-style previews). */
export function useClient(): JmapClient | null {
  return useContext(Ctx)
}
