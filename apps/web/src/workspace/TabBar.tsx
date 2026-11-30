// Phone bottom tab bar: the five apps, 56px tall plus the safe-area inset, replacing the rail below 768px.
import { cn } from "@/lib/utils"
import { CountBadge } from "@/frame/bits"
import { APPS, type AppId } from "@/workspace/AppRail"

export function TabBar({ app, unread, onApp }: { app: AppId; unread: number; onApp: (a: AppId) => void }) {
  return (
    <nav aria-label="Apps" data-tabbar className="flex shrink-0 border-t bg-background pb-[env(safe-area-inset-bottom)]">
      {APPS.map((a) => {
        const active = app === a.id
        return (
          <button key={a.id} type="button" aria-label={a.id === "mail" && unread > 0 ? `${a.label}, ${unread} unread` : a.label} aria-current={active ? "page" : undefined} onClick={() => onApp(a.id)}
            className="group flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 outline-none focus-visible:[&>span:first-child]:ring-2 focus-visible:[&>span:first-child]:ring-ring">
            <span className={cn("relative flex h-7 w-14 items-center justify-center rounded-full transition-colors duration-[120ms]", active ? "bg-brand-tint text-brand" : "text-ink-2")}>
              <a.icon className="size-[22px] stroke-[1.5]" aria-hidden="true" />
              {a.id === "mail" && unread > 0 && <CountBadge n={unread} className="absolute -top-1 left-[calc(50%+6px)] ring-2 ring-background" />}
            </span>
            <span className={cn("text-[11px] leading-3", active ? "font-semibold text-brand" : "text-muted-foreground")} aria-hidden="true">{a.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
