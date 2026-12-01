// Top bar (spec §4): workspace switcher aligned with rail + nav, centred global search, right cluster.
import { Building2, Check, ChevronDown, CircleHelp, LogOut, Moon, Settings, Sparkles, Sun } from "lucide-react"
import { forwardRef, type ReactNode } from "react"

import { cn } from "@/lib/utils"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Eyebrow, IconBtn, Keys, PersonAvatar } from "@/frame/bits"
import { SHORTCUTS } from "@/frame/shortcuts"

interface Props {
  workspace: string
  dark: boolean
  name: string
  email: string
  isAdmin: boolean
  search: ReactNode
  /** The notification centre. */
  bell: ReactNode
  compact?: boolean
  menuButton?: ReactNode
  /** The "Need a hand?" launcher. */
  assist?: ReactNode
  onHelp: () => void
  onSettings: () => void
  onAdmin: () => void
  onToggleTheme: () => void
  onLogout: () => void
  onWhatsNew?: () => void
}

const menuItem = "h-8 gap-2.5 pointer-coarse:h-11 text-[13px] [&_svg]:size-4 [&_svg]:stroke-[1.5]"

/** The account avatar with presence dot; the trigger for the account menu. */
export const AccountButton = forwardRef<HTMLButtonElement, { name: string; email: string; className?: string } & React.ComponentProps<"button">>(
  function AccountButton({ name, email, className, ...rest }, ref) {
    return (
      <button ref={ref} type="button" aria-label="Account" className={cn("relative inline-flex size-8 pointer-coarse:size-11 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring", className)} {...rest}>
        <PersonAvatar name={name} email={email} size={28} />
        <span className="absolute end-0 bottom-0 size-2 rounded-full bg-[#1F7A3D] ring-2 ring-background" aria-hidden="true" />
      </button>
    )
  },
)

export function AccountMenu({ name, email, dark, trigger, onSettings, onToggleTheme, onLogout, onHelp, onWhatsNew, onAdmin, side = "bottom" }: { name: string; email: string; dark: boolean; trigger: ReactNode; onSettings: () => void; onToggleTheme: () => void; onLogout: () => void; /** Phone: the rail is gone, so these live in the account menu. */ onHelp?: () => void; onWhatsNew?: () => void; onAdmin?: () => void; side?: "bottom" | "right" }) {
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
        {onAdmin && <DropdownMenuItem className={menuItem} onSelect={onAdmin}><Building2 /> Admin console</DropdownMenuItem>}
        {onHelp && <DropdownMenuItem className={menuItem} onSelect={onHelp}><CircleHelp /> Help and shortcuts</DropdownMenuItem>}
        {onWhatsNew && <DropdownMenuItem className={menuItem} onSelect={onWhatsNew}><Sparkles /> What’s new</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem className={menuItem} onSelect={onLogout}><LogOut /> Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function TopBar(p: Props) {
  return (
    <header className={cn("flex shrink-0 items-center border-b bg-background", p.compact ? "h-[52px] ps-4" : "h-12")}>
      {p.menuButton}
      {p.compact && (
        <span className="flex min-w-0 items-center gap-2">
          <img src={p.dark ? "/fllare_mark_dark.svg" : "/fllare_mark_light.svg"} alt="" className="size-5" />
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">{p.workspace}</span>
        </span>
      )}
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
      {p.compact ? <div className="flex-1" /> : <div className="flex min-w-0 flex-1 justify-center px-3">{p.search}</div>}
      <div className={cn("flex shrink-0 items-center gap-1", p.compact ? "pe-2" : "pe-3")}>
        {p.compact && p.search}
        {p.assist}
        {!p.compact && <IconBtn size={32} label="Help" keys="?" onClick={p.onHelp}><CircleHelp /></IconBtn>}
        {p.bell}
        {!p.compact && <IconBtn size={32} label="Settings" onClick={p.onSettings}><Settings /></IconBtn>}
        <AccountMenu name={p.name} email={p.email} dark={p.dark} onSettings={p.onSettings} onToggleTheme={p.onToggleTheme} onLogout={p.onLogout}
          onHelp={p.compact ? p.onHelp : undefined} onWhatsNew={p.compact ? p.onWhatsNew : undefined} onAdmin={p.compact && p.isAdmin ? p.onAdmin : undefined}
          trigger={<AccountButton name={p.name} email={p.email} className="nav-account ms-1" />} />
      </div>
    </header>
  )
}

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
