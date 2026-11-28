import {
  Archive, Ban, Building2, CalendarDays, ChevronsUpDown, FileText, Folder, Inbox, LogOut, Moon, PenSquare, Send, Settings, Sun, Trash2,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@/lib/utils"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Separator } from "@/components/ui/separator"
import type { Mailbox } from "@/jmap"
import { folderLabel, initials } from "@/util"
import { Wordmark } from "@/Wordmark"

const ROLE_ICON: Record<string, LucideIcon> = { inbox: Inbox, drafts: FileText, sent: Send, archive: Archive, junk: Ban, trash: Trash2 }

export type View = "mail" | "calendar" | "admin"

interface NavItemProps { icon: LucideIcon; label: string; count?: number; active?: boolean; muted?: boolean; onClick: () => void }

function NavItem({ icon: Icon, label, count, active, muted, onClick }: NavItemProps) {
  return (
    <Button
      variant={active ? "secondary" : "ghost"}
      size="sm"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn("nav-item h-8 w-full justify-start gap-2.5 px-2.5 font-normal", active && "font-medium")}
    >
      <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="truncate">{label}</span>
      {count ? <span className={cn("ms-auto text-xs tabular-nums", muted ? "text-muted-foreground" : "font-medium text-foreground")}>{count}</span> : null}
    </Button>
  )
}

interface Props {
  boxes: Mailbox[]
  boxId: string | null
  view: View
  searching: boolean
  isAdmin: boolean
  name: string
  email: string
  dark: boolean
  onCompose: () => void
  onPickBox: (id: string) => void
  onView: (v: View) => void
  onSettings: () => void
  onToggleTheme: () => void
  onLogout: () => void
}

export function MailNav(p: Props) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[52px] items-center px-4"><Wordmark height={20} /></div>
      <Separator />
      <div className="p-2">
        <Button className="nav-compose w-full justify-start gap-2" onClick={p.onCompose}>
          <PenSquare aria-hidden="true" /> Compose
        </Button>
      </div>
      <nav className="flex flex-col gap-0.5 px-2" aria-label="Folders">
        {p.boxes.map((b) => (
          <NavItem
            key={b.id}
            icon={(b.role && ROLE_ICON[b.role]) || Folder}
            label={folderLabel(b)}
            count={b.role === "sent" || b.role === "trash" ? 0 : b.unreadEmails}
            muted={b.role === "junk"}
            active={p.view === "mail" && !p.searching && b.id === p.boxId}
            onClick={() => p.onPickBox(b.id)}
          />
        ))}
      </nav>
      <Separator className="my-2" />
      <nav className="flex flex-col gap-0.5 px-2" aria-label="Workplace">
        <NavItem icon={CalendarDays} label="Calendar" active={p.view === "calendar"} onClick={() => p.onView("calendar")} />
        {p.isAdmin && <NavItem icon={Building2} label="Workspace" active={p.view === "admin"} onClick={() => p.onView("admin")} />}
      </nav>
      <div className="mt-auto p-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="nav-account h-auto w-full justify-start gap-2.5 px-2 py-1.5">
              <Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg text-xs">{initials(p.name)}</AvatarFallback></Avatar>
              <span className="grid min-w-0 flex-1 text-start leading-tight">
                <span className="truncate text-sm font-medium">{p.name}</span>
                <span className="truncate text-xs text-muted-foreground">{p.email}</span>
              </span>
              <ChevronsUpDown className="size-4 text-muted-foreground" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
            <DropdownMenuLabel className="truncate font-normal text-muted-foreground">{p.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={p.onSettings}><Settings /> Settings</DropdownMenuItem>
            <DropdownMenuItem onSelect={p.onToggleTheme}>{p.dark ? <Sun /> : <Moon />} {p.dark ? "Light theme" : "Dark theme"}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={p.onLogout}><LogOut /> Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
