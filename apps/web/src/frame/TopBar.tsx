// Top bar (spec §4): workspace switcher aligned with rail + nav, centred global search, right cluster.
import { Bell, Building2, Check, ChevronDown, CircleHelp, LogOut, Moon, Settings, Sun } from "lucide-react"
import { forwardRef, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { CountBadge, Eyebrow, IconBtn, Keys, PersonAvatar } from "@/frame/bits"
import type { Email } from "@/jmap"
import { rowTime } from "@/mail/model"
import { displayName } from "@/util"

interface Props {
  workspace: string
  dark: boolean
  name: string
  email: string
  isAdmin: boolean
  search: ReactNode
  bell: Email[]
  compact?: boolean
  menuButton?: ReactNode
  onHelp: () => void
  onSettings: () => void
  onAdmin: () => void
  onToggleTheme: () => void
  onLogout: () => void
  onOpenEmail: (e: Email) => void
}

const menuItem = "h-8 gap-2.5 text-[13px] [&_svg]:size-4 [&_svg]:stroke-[1.5]"

/** The account avatar with presence dot; the trigger for the account menu. */
export const AccountButton = forwardRef<HTMLButtonElement, { name: string; email: string; className?: string } & React.ComponentProps<"button">>(
  function AccountButton({ name, email, className, ...rest }, ref) {
    return (
      <button ref={ref} type="button" aria-label="Account" className={cn("relative inline-flex size-8 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring", className)} {...rest}>
        <PersonAvatar name={name} email={email} size={28} />
        <span className="absolute end-0 bottom-0 size-2 rounded-full bg-[#1F7A3D] ring-2 ring-background" aria-hidden="true" />
      </button>
    )
  },
)

export function AccountMenu({ name, email, dark, trigger, onSettings, onToggleTheme, onLogout, side = "bottom" }: { name: string; email: string; dark: boolean; trigger: ReactNode; onSettings: () => void; onToggleTheme: () => void; onLogout: () => void; side?: "bottom" | "right" }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="end" className="w-64 rounded-lg">
        <DropdownMenuLabel className="flex items-center gap-2.5 py-2 font-normal">
          <PersonAvatar name={name} email={email} size={32} />
          <span className="grid min-w-0">
            <span className="truncate text-[13px] font-semibold">{name}</span>
            <span className="truncate text-xs text-muted-foreground">{email}</span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem className={menuItem} onSelect={onSettings}><Settings /> Settings</DropdownMenuItem>
        <DropdownMenuItem className={menuItem} onSelect={onToggleTheme}>{dark ? <Sun /> : <Moon />} {dark ? "Light theme" : "Dark theme"}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className={menuItem} onSelect={onLogout}><LogOut /> Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function TopBar(p: Props) {
  return (
    <header className="flex h-12 shrink-0 items-center border-b bg-background">
      {p.menuButton}
      {!p.compact && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex h-12 w-[276px] shrink-0 items-center gap-2.5 ps-[18px] pe-3 text-start outline-none hover:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" aria-label={`Workspace ${p.workspace}`}>
              <img src={p.dark ? "/fllare_mark_dark.svg" : "/fllare_mark_light.svg"} alt="" className="size-5" />
              <span className="truncate text-[13px] font-semibold text-foreground">{p.workspace}</span>
              <ChevronDown className="size-3.5 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64 rounded-lg">
            <DropdownMenuLabel className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Workspaces</DropdownMenuLabel>
            <DropdownMenuItem className={menuItem}>
              <img src={p.dark ? "/fllare_mark_dark.svg" : "/fllare_mark_light.svg"} alt="" className="size-4" />
              <span className="flex-1 truncate">{p.workspace}</span><Check className="text-brand" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className={menuItem} onSelect={p.onSettings}><Settings /> Settings</DropdownMenuItem>
            {p.isAdmin && <DropdownMenuItem className={menuItem} onSelect={p.onAdmin}><Building2 /> Admin console</DropdownMenuItem>}
            <DropdownMenuSeparator />
            <DropdownMenuItem className={menuItem} onSelect={p.onLogout}><LogOut /> Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <div className="flex min-w-0 flex-1 justify-center px-3">{p.search}</div>
      <div className="flex shrink-0 items-center gap-1 pe-3">
        {!p.compact && <IconBtn size={32} label="Keyboard shortcuts" keys="?" onClick={p.onHelp}><CircleHelp /></IconBtn>}
        <Popover>
          <PopoverTrigger asChild>
            <IconBtn size={32} label={p.bell.length ? `Notifications, ${p.bell.length} new` : "Notifications"} className="relative">
              <Bell />
              {p.bell.length > 0 && <CountBadge n={p.bell.length} className="absolute -top-0.5 -end-0.5 ring-2 ring-background" />}
            </IconBtn>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 gap-0 rounded-lg p-0">
            <div className="flex h-10 items-center border-b px-3"><Eyebrow>New in the last day</Eyebrow></div>
            {p.bell.length === 0 ? (
              <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">Nothing new. You’re up to date.</p>
            ) : (
              <ul className="max-h-80 overflow-y-auto py-1">
                {p.bell.map((e) => (
                  <li key={e.id}>
                    <button type="button" onClick={() => p.onOpenEmail(e)} className="flex w-full items-center gap-2.5 px-3 py-2 text-start hover:bg-panel">
                      <PersonAvatar name={displayName(e.from)} email={e.from?.[0]?.email} size={24} />
                      <span className="grid min-w-0 flex-1">
                        <span className="truncate text-[13px] font-medium">{displayName(e.from)}</span>
                        <span className="truncate text-xs text-muted-foreground">{e.subject || "(no subject)"}</span>
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">{rowTime(e.receivedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </PopoverContent>
        </Popover>
        {!p.compact && <IconBtn size={32} label="Settings" onClick={p.onSettings}><Settings /></IconBtn>}
        <AccountMenu name={p.name} email={p.email} dark={p.dark} onSettings={p.onSettings} onToggleTheme={p.onToggleTheme} onLogout={p.onLogout}
          trigger={<AccountButton name={p.name} email={p.email} className="nav-account ms-1" />} />
      </div>
    </header>
  )
}

export const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  { group: "Navigate", items: [["J", "Next conversation"], ["K", "Previous conversation"], ["↵", "Open"], ["Esc", "Back / close"], ["G I", "Go to Inbox"], ["G S", "Go to Sent"], ["G D", "Go to Drafts"], ["[", "Show or hide the mail nav"], ["I", "Show or hide the context panel"]] },
  { group: "Act", items: [["E", "Archive"], ["#", "Delete"], ["H", "Snooze"], ["U", "Mark unread"], ["S", "Star"], ["L", "Label"], ["V", "Move to"], ["X", "Select"], ["Z", "Undo"]] },
  { group: "Write", items: [["C", "Compose"], ["⇧ C", "Compose in a window"], ["R", "Reply"], ["A", "Reply all"], ["F", "Forward"], ["⌘ ↵", "Send"]] },
  { group: "Find", items: [["/", "Search"], ["⌘ K", "Commands"], ["?", "Keyboard shortcuts"]] },
]

export function ShortcutList() {
  return (
    <div className="grid grid-cols-2 gap-x-8 gap-y-5">
      {SHORTCUTS.map((g) => (
        <section key={g.group} className="flex flex-col">
          <Eyebrow className="mb-1.5">{g.group}</Eyebrow>
          {g.items.map(([k, label]) => (
            <div key={label} className="flex h-7 items-center justify-between gap-3 border-b border-border/60 text-[13px] text-ink-2 last:border-0">
              <span>{label}</span><Keys keys={k} />
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}
