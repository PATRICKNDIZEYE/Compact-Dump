import { useState } from "react"
import { Building2, CalendarPlus, LogOut, Mail, Moon, PenSquare, Search, Settings, Sun, Upload, UserPlus } from "lucide-react"

import {
  Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut,
} from "@/components/ui/command"
import { APPS, type AppId } from "@/workspace/AppRail"

export type Action = "compose" | "new-event" | "upload" | "new-contact" | "settings" | "theme" | "logout"

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  people: { name: string; email: string }[]
  dark: boolean
  isAdmin: boolean
  onApp: (a: AppId) => void
  onAction: (a: Action) => void
  onEmail: (to: string) => void
  onSearchMail: (q: string) => void
}

/** ⌘K: one place to go anywhere, do anything, find anyone. */
export function CommandPalette(p: Props) {
  const [q, setQ] = useState("")
  const run = (fn: () => void) => { p.onOpenChange(false); setQ(""); fn() }
  const apps = p.isAdmin ? [...APPS, { id: "admin" as const, label: "Workspace admin", icon: Building2 }] : APPS

  return (
    <CommandDialog open={p.open} onOpenChange={(o) => { p.onOpenChange(o); if (!o) setQ("") }} title="Search and commands" description="Go to an app, run an action or find a person">
      <Command>
      <CommandInput placeholder="Search Fllare or type a command…" value={q} onValueChange={setQ} />
      <CommandList>
        <CommandEmpty>No matches.</CommandEmpty>
        {q.trim().length > 1 && (
          <CommandGroup heading="Search">
            <CommandItem value={`search mail ${q}`} onSelect={() => run(() => p.onSearchMail(q.trim()))}>
              <Search /> Search mail for “{q.trim()}”
            </CommandItem>
          </CommandGroup>
        )}
        <CommandGroup heading="Actions">
          <CommandItem value="new email compose message" onSelect={() => run(() => p.onAction("compose"))}><PenSquare /> New email<CommandShortcut>C</CommandShortcut></CommandItem>
          <CommandItem value="new event meeting calendar" onSelect={() => run(() => p.onAction("new-event"))}><CalendarPlus /> New event</CommandItem>
          <CommandItem value="upload file" onSelect={() => run(() => p.onAction("upload"))}><Upload /> Upload a file</CommandItem>
          <CommandItem value="new contact person" onSelect={() => run(() => p.onAction("new-contact"))}><UserPlus /> New contact</CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Go to">
          {apps.map((a) => (
            <CommandItem key={a.id} value={`go ${a.label}`} onSelect={() => run(() => p.onApp(a.id))}><a.icon /> {a.label}</CommandItem>
          ))}
        </CommandGroup>
        {p.people.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="People">
              {p.people.slice(0, 50).map((c) => (
                <CommandItem key={c.email} value={`person ${c.name} ${c.email}`} onSelect={() => run(() => p.onEmail(c.email))}>
                  <Mail /> <span className="truncate">{c.name || c.email}</span>
                  {c.name && <span className="ms-auto truncate text-xs text-muted-foreground">{c.email}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        <CommandSeparator />
        <CommandGroup heading="Preferences">
          <CommandItem value="settings preferences" onSelect={() => run(() => p.onAction("settings"))}><Settings /> Settings</CommandItem>
          <CommandItem value="toggle theme dark light" onSelect={() => run(() => p.onAction("theme"))}>{p.dark ? <Sun /> : <Moon />} Switch to {p.dark ? "light" : "dark"} theme</CommandItem>
          <CommandItem value="sign out log out" onSelect={() => run(() => p.onAction("logout"))}><LogOut /> Sign out</CommandItem>
        </CommandGroup>
      </CommandList>
      </Command>
    </CommandDialog>
  )
}
