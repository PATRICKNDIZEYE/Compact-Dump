import { Building2, CalendarDays, FolderClosed, House, Inbox, LogOut, Moon, Search, Settings, Sun, Users, type LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { initials } from "@/util"

export type AppId = "home" | "mail" | "calendar" | "contacts" | "files" | "admin"

export const APPS: { id: AppId; label: string; icon: LucideIcon }[] = [
  { id: "home", label: "Home", icon: House },
  { id: "mail", label: "Mail", icon: Inbox },
  { id: "calendar", label: "Calendar", icon: CalendarDays },
  { id: "contacts", label: "Contacts", icon: Users },
  { id: "files", label: "Files", icon: FolderClosed },
]

function RailButton({ label, icon: Icon, active, badge, onClick, hint }: { label: string; icon: LucideIcon; active?: boolean; badge?: number; onClick: () => void; hint?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={active ? "secondary" : "ghost"}
          size="icon-lg"
          aria-label={label}
          aria-current={active ? "page" : undefined}
          onClick={onClick}
          className={cn("relative", !active && "text-muted-foreground")}
        >
          <Icon className="size-5" aria-hidden="true" />
          {badge ? (
            <span className="absolute end-1.5 top-1.5 flex size-2 rounded-full bg-[#FF5A1F]" aria-hidden="true" />
          ) : null}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}{hint && <Kbd className="ms-2">{hint}</Kbd>}</TooltipContent>
    </Tooltip>
  )
}

interface Props {
  app: AppId
  unread: number
  isAdmin: boolean
  name: string
  email: string
  dark: boolean
  onApp: (a: AppId) => void
  onSearch: () => void
  onSettings: () => void
  onToggleTheme: () => void
  onLogout: () => void
}

/** Workspace app rail: the product's spine. Flat, icon-first, with tooltips. */
export function AppRail(p: Props) {
  return (
    <nav aria-label="Apps" className="flex h-full w-[60px] flex-col items-center gap-1 border-e bg-muted/30 py-2">
      <div className="mb-2 flex h-9 items-center justify-center">
        <img src={p.dark ? "/fllare_mark_dark.svg" : "/fllare_mark_light.svg"} alt="Fllare" className="size-7" />
      </div>
      {APPS.map((a) => (
        <RailButton key={a.id} label={a.label} icon={a.icon} active={p.app === a.id} badge={a.id === "mail" ? p.unread : 0} onClick={() => p.onApp(a.id)} />
      ))}
      <div className="mt-auto flex flex-col items-center gap-1">
        <RailButton label="Search and commands" icon={Search} onClick={p.onSearch} hint="⌘K" />
        {p.isAdmin && <RailButton label="Workspace admin" icon={Building2} active={p.app === "admin"} onClick={() => p.onApp("admin")} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-lg" aria-label="Account" className="nav-account mt-1 rounded-full">
              <Avatar className="size-8"><AvatarFallback className="text-xs">{initials(p.name)}</AvatarFallback></Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="end" className="w-60">
            <DropdownMenuLabel className="grid font-normal">
              <span className="truncate font-medium">{p.name}</span>
              <span className="truncate text-xs text-muted-foreground">{p.email}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={p.onSettings}><Settings /> Settings</DropdownMenuItem>
            <DropdownMenuItem onSelect={p.onToggleTheme}>{p.dark ? <Sun /> : <Moon />} {p.dark ? "Light theme" : "Dark theme"}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={p.onLogout}><LogOut /> Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  )
}
