// The "Need a hand?" prompt: a calm, flat card that slides up in the bottom corner when useStuckDetector thinks
// someone is stuck. It says something specific to the step and the problem, offers 1–3 concrete actions, never
// blocks input or takes focus (it's announced politely), and can be closed or muted for the step.
// Inside an AssistantRoot it also offers "Ask Compact", which opens the support assistant with the step's context
// (through the `fllare:ask` event the assistant listens to).
import { useEffect, useId, useState } from "react"
import { ArrowUpRight, MessageCircleQuestion, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { askAssistant, useAssistant } from "@/support/events"
import { pickHint, type HelpHint } from "./content"
import { isMuted, muteStep } from "./stuck"
import type { StuckDetector } from "./useStuckDetector"

export function StuckHelper({ detector, hints, className, surface }: {
  detector: StuckDetector; hints: HelpHint[]; className?: string
  /** The assistant surface to open with "Ask Compact"; defaults to the surrounding AssistantRoot's. */
  surface?: string
}) {
  const { stepId, signal } = detector
  const assistant = useAssistant()
  const [muted, setMuted] = useState(() => isMuted(stepId))
  useEffect(() => setMuted(isMuted(stepId)), [stepId])
  const hint = signal && !muted ? pickHint(hints, signal.reason, signal.field) : null
  const titleId = useId()
  // The live region stays mounted so screen readers hear the prompt appear without moving focus.
  const [announce, setAnnounce] = useState("")
  useEffect(() => { setAnnounce(hint ? `Help available: ${hint.title}` : "") }, [hint?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true">{announce}</div>
      {hint && (
        <section aria-labelledby={titleId} data-stuck-helper={hint.id} data-stuck-reason={signal?.reason} data-step={stepId}
          className={cn(
            "fixed inset-x-3 bottom-3 z-40 flex flex-col gap-3 rounded-lg border bg-card p-4 text-card-foreground sm:inset-x-auto sm:end-5 sm:bottom-5 sm:w-[380px]",
            "animate-in fade-in slide-in-from-bottom-3 duration-300 motion-reduce:animate-none in-data-[consent-open]:max-lg:hidden print:hidden",
            className)}>
          <div className="flex items-start gap-3">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">Need a hand?</p>
              <h2 id={titleId} className="text-[15px] font-medium tracking-[-0.01em]">{hint.title}</h2>
            </div>
            <Button variant="ghost" size="icon-sm" className="-me-1.5 -mt-1 text-muted-foreground" aria-label="Close help" onClick={detector.clear} data-stuck-close>
              <X />
            </Button>
          </div>
          <p className="text-[13px] leading-5 text-muted-foreground">{hint.body}</p>
          {hint.steps && hint.steps.length > 0 && (
            <ol className="flex flex-col gap-1.5 border-s ps-3 text-[13px] leading-5" data-stuck-steps>
              {hint.steps.map((s, i) => <li key={i} className="flex gap-2"><span className="font-mono text-muted-foreground tabular-nums">{i + 1}</span><span>{s}</span></li>)}
            </ol>
          )}
          {hint.actions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {hint.actions.map((a, i) => a.href ? (
                <Button key={a.id} asChild size="sm" variant={i === 0 ? "default" : "outline"} data-stuck-action={a.id}>
                  <a href={a.href} {...(a.external ? { target: "_blank", rel: "noreferrer" } : {})}>
                    {a.label}{a.external && <><ArrowUpRight aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span></>}
                  </a>
                </Button>
              ) : (
                <Button key={a.id} type="button" size="sm" variant={i === 0 ? "default" : "outline"} disabled={a.disabled}
                  onClick={() => { a.onSelect?.(); detector.clear() }} data-stuck-action={a.id}>{a.label}</Button>
              ))}
            </div>
          )}
          {assistant && (
            <Button type="button" size="sm" variant="ghost" className="-ms-2 self-start text-brand hover:text-brand" data-stuck-ask
              onClick={() => { askAssistant({ surface, errorCode: signal ? `stuck-${signal.reason}` : undefined }); detector.clear() }}>
              <MessageCircleQuestion aria-hidden="true" /> Ask Compact
            </Button>
          )}
          <button type="button" className="self-start rounded-sm text-xs text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => { muteStep(stepId); setMuted(true); detector.clear() }} data-stuck-mute>
            Don’t show again for this step
          </button>
        </section>
      )}
    </>
  )
}
