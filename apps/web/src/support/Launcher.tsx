// The "Need a hand?" launcher: a quiet text button in the top bar (an icon on phones), with a badge for
// unseen replies from the team. Never a floating bubble over the message list.
import { LifeBuoy } from "lucide-react"

import { cn } from "@/lib/utils"
import { CountBadge, IconBtn } from "@/frame/bits"
import { useAssistant, type AskDetail } from "./Assistant"

export function AssistantLauncher({ compact, detail, className }: { compact?: boolean; detail?: AskDetail; className?: string }) {
  const a = useAssistant()
  if (!a) return null
  const label = a.unread > 0 ? `Need a hand? ${a.unread} new ${a.unread === 1 ? "reply" : "replies"} from Compact support` : "Need a hand?"
  if (compact) {
    return (
      <span className={cn("relative inline-flex", className)}>
        <IconBtn size={32} label={label} onClick={() => a.open(detail)} data-assistant-launcher><LifeBuoy /></IconBtn>
        {a.unread > 0 && <CountBadge n={a.unread} className="pointer-events-none absolute -end-0.5 -top-0.5" />}
      </span>
    )
  }
  return (
    <button type="button" onClick={() => a.open(detail)} aria-label={label} data-assistant-launcher
      className={cn("inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-ink-2 outline-none hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:stroke-[1.5]", className)}>
      <LifeBuoy aria-hidden="true" />
      <span>Need a hand?</span>
      {a.unread > 0 && <CountBadge n={a.unread} />}
    </button>
  )
}
