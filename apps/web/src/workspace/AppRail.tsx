import { Building2, CalendarDays, CircleHelp, FolderClosed, House, Inbox, Sparkles, Users, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"
import { CountBadge, Hint } from "@/frame/bits"

export type AppId = "home" | "mail" | "calendar" | "contacts" | "files" | "admin"

export const APPS: { id: AppId; label: string; icon: LucideIcon; keys?: string }[] = [
  { id: "home", label: "Home", icon: House },
  { id: "mail", label: "Mail", icon: Inbox, keys: "G I" },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "contacts", label: "Contacts", icon: Users },
  { id: "files", label: "Files", icon: FolderClosed },
]

/** 56×52 rail item: 20px icon over a 10px label; the active item gets an accent-tint pill (spec §5). */
function RailItem({ label, short, icon: Icon, active, badge, onClick, keys }: { label: string; short?: string; icon: LucideIcon; active?: boolean; badge?: number; onClick: () => void; keys?: string }) {
  return (
    <Hint label={label} keys={keys} side="right">
      <button
        type="button"
        aria-label={label}
        aria-current={active ? "page" : undefined}
        onClick={onClick}
        className="group flex h-[52px] w-14 flex-col items-center justify-center gap-0.5 outline-none focus-visible:[&>span:first-child]:ring-2 focus-visible:[&>span:first-child]:ring-ring"
      >
        <span className={cn(
          "relative flex h-8 w-10 items-center justify-center rounded-lg transition-colors duration-[120ms] ease-out",
          active ? "bg-brand-tint text-brand" : "text-ink-2 group-hover:bg-panel-2 group-hover:text-foreground",
        )}>
          <Icon className="size-5 stroke-[1.5]" aria-hidden="true" />
          {badge ? <CountBadge n={badge} className="absolute -top-1 left-[calc(50%+4px)] ring-2 ring-panel" /> : null}
        </span>
        <span className={cn("text-[10px] leading-3", active ? "font-semibold text-brand" : "text-muted-foreground")} aria-hidden="true">{short ?? label}</span>
      </button>
    </Hint>
  )
}

interface Props {
  app: AppId
  unread: number
  isAdmin: boolean
  avatar: ReactNode
  onApp: (a: AppId) => void
  onHelp: () => void
  onWhatsNew: () => void
}

/** Workspace app rail (56px): apps with labels, unread badge on Mail, help and account at the bottom. */
export function AppRail(p: Props) {
  return (
    <nav aria-label="Apps" className="flex h-full w-14 shrink-0 flex-col items-center border-e bg-panel pt-1.5 pb-2">
      {APPS.map((a) => (
        <RailItem key={a.id} label={a.label} icon={a.icon} keys={a.keys} active={p.app === a.id} badge={a.id === "mail" ? p.unread : 0} onClick={() => p.onApp(a.id)} />
      ))}
      <div className="mt-auto flex flex-col items-center">
        {p.isAdmin && <RailItem label="Workspace admin" short="Admin" icon={Building2} active={p.app === "admin"} onClick={() => p.onApp("admin")} />}
        <RailItem label="What’s new" short="New" icon={Sparkles} onClick={p.onWhatsNew} />
        <RailItem label="Help" icon={CircleHelp} keys="?" onClick={p.onHelp} />
        <div className="mt-1.5">{p.avatar}</div>
      </div>
    </nav>
  )
}
