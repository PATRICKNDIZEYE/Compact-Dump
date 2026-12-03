// Mounted by the workspace shell: loads the workspace's first-run state, opens the owner's setup flow until it
// is finished, and shows a dismissible banner while the domain is not connected. Admin › Overview reopens the
// flow with the `fllare:open-setup` event.
import { Globe, X } from "lucide-react"
import { lazy, Suspense, useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { onboarding, type Onboarding } from "@/signup/api"

const Setup = lazy(() => import("./Setup").then((m) => ({ default: m.Setup })))
export const OPEN_SETUP_EVENT = "fllare:open-setup"

export function useSetupState() {
  const [state, setState] = useState<Onboarding | null>(null)
  const reload = useCallback(() => onboarding.get().then(setState).catch(() => undefined), [])
  useEffect(() => { void reload() }, [reload])
  return { state, setState, reload }
}

export function SetupHost({ me, onOpen }: { me: string; onOpen: (hash: string) => void }) {
  const { state, setState, reload } = useSetupState()
  const [open, setOpen] = useState(false)
  const signupWs = Boolean(state?.isAdmin && state.workspace?.source === "signup")
  useEffect(() => { if (signupWs && state && !state.complete) setOpen(true) }, [signupWs]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const on = () => { void reload().then(() => setOpen(true)) }
    window.addEventListener(OPEN_SETUP_EVENT, on)
    return () => window.removeEventListener(OPEN_SETUP_EVENT, on)
  }, [reload])

  if (!state || !state.isAdmin || !state.workspace) return null
  if (open) {
    return (
      <Suspense fallback={null}>
        <Setup state={state} me={me} onState={setState} onClose={() => { setOpen(false); void reload() }} onOpen={(h) => { setOpen(false); onOpen(h) }} />
      </Suspense>
    )
  }
  const showBanner = signupWs && !state.domain?.recordsReady && !state.bannerDismissed
  if (!showBanner) return null
  return (
    <div className="flex items-center gap-3 border-b bg-brand-tint px-4 py-2 text-[13px]" role="region" aria-label="Domain setup" data-domain-banner>
      <Globe className="size-4 shrink-0 text-brand" aria-hidden="true" />
      {state.claim?.pending ? (
        <span className="min-w-0 flex-1" data-claim-banner><b className="font-medium">Prove {state.workspace.primaryDomain} is yours</b><span className="text-ink-2"> to invite your team and send mail outside Compact. {state.claim.daysLeft === 1 ? "1 day left." : `${state.claim.daysLeft} days left.`}</span></span>
      ) : (
        <span className="min-w-0 flex-1"><b className="font-medium">Connect {state.workspace.primaryDomain}</b><span className="text-ink-2"> to send and receive as your company. Your current email keeps working until you switch.</span></span>
      )}
      <Button size="sm" onClick={() => setOpen(true)} data-banner-continue>Continue setup</Button>
      <Button variant="ghost" size="icon" className="size-7" aria-label="Dismiss" onClick={() => { onboarding.put({ bannerDismissed: true }).then(setState).catch(() => undefined) }}><X className="size-4" /></Button>
    </div>
  )
}
