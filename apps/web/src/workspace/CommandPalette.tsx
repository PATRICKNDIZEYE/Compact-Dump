// ⌘K is the top-bar search in command mode (spec §10.1): the same dropdown, with Actions first.
// This module owns the action list so Home, the palette and the shortcuts sheet agree.
import {
  AlarmClock, Archive, LifeBuoy, Building2, CalendarPlus, FileText, Inbox, Keyboard, LogOut, Moon, PenLine, Reply, Send, Settings, Sun, Upload, UserPlus,
} from "lucide-react"

import type { PaletteAction } from "@/frame/GlobalSearch"
import { APPS, type AppId } from "@/workspace/AppRail"

export type Action = "compose" | "new-event" | "upload" | "new-contact" | "settings" | "theme" | "logout"

export interface ActionCtx {
  dark: boolean
  isAdmin: boolean
  threadOpen: boolean
  onAction: (a: Action) => void
  onApp: (a: AppId) => void
  onFolder: (role: "inbox" | "sent" | "drafts" | "snoozed") => void
  onKey: (key: string) => void
  onHelp: () => void
  /** Open the "Need a hand?" assistant. */
  onAsk?: () => void
}

export function buildActions(c: ActionCtx): PaletteAction[] {
  const list: PaletteAction[] = [
    { id: "compose", label: "Compose", icon: PenLine, keys: "C", words: "new email message write", run: () => c.onAction("compose") },
    ...(c.threadOpen ? [
      { id: "reply", label: "Reply", icon: Reply, keys: "R", run: () => c.onKey("r") },
      { id: "archive", label: "Archive", icon: Archive, keys: "E", run: () => c.onKey("e") },
      { id: "snooze", label: "Snooze…", icon: AlarmClock, keys: "H", run: () => c.onKey("h") },
    ] : []),
    { id: "go-inbox", label: "Go to Inbox", icon: Inbox, keys: "G I", run: () => c.onFolder("inbox") },
    { id: "go-snoozed", label: "Go to Snoozed", icon: AlarmClock, run: () => c.onFolder("snoozed") },
    { id: "go-sent", label: "Go to Sent", icon: Send, keys: "G S", run: () => c.onFolder("sent") },
    { id: "go-drafts", label: "Go to Drafts", icon: FileText, keys: "G D", run: () => c.onFolder("drafts") },
    ...APPS.filter((a) => a.id !== "mail").map((a) => ({ id: `app-${a.id}`, label: `Open ${a.label}`, icon: a.icon, keys: a.keys, words: "go app", run: () => c.onApp(a.id) })),
    ...(c.isAdmin ? [{ id: "app-admin", label: "Open Workspace admin", icon: Building2, words: "go admin console", run: () => c.onApp("admin") }] : []),
    { id: "new-event", label: "New event", icon: CalendarPlus, words: "meeting calendar", run: () => c.onAction("new-event") },
    { id: "upload", label: "Upload a file", icon: Upload, words: "files", run: () => c.onAction("upload") },
    { id: "new-contact", label: "New contact", icon: UserPlus, words: "person", run: () => c.onAction("new-contact") },
    ...(c.onAsk ? [{ id: "ask", label: "Ask Compact for help", icon: LifeBuoy, words: "help support assistant need a hand question person", run: c.onAsk }] : []),
    { id: "shortcuts", label: "Keyboard shortcuts", icon: Keyboard, keys: "?", words: "help keys", run: c.onHelp },
    { id: "settings", label: "Settings", icon: Settings, words: "preferences", run: () => c.onAction("settings") },
    { id: "theme", label: c.dark ? "Switch to light theme" : "Switch to dark theme", icon: c.dark ? Sun : Moon, words: "theme dark light", run: () => c.onAction("theme") },
    { id: "logout", label: "Sign out", icon: LogOut, words: "log out", run: () => c.onAction("logout") },
  ]
  return list
}
