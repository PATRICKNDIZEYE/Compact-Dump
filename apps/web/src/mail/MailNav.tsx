import { Archive, Ban, FileText, Folder, Inbox, PenSquare, Send, Trash2, type LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import type { Mailbox } from "@/jmap"
import { folderLabel } from "@/util"

const ROLE_ICON: Record<string, LucideIcon> = { inbox: Inbox, drafts: FileText, sent: Send, archive: Archive, junk: Ban, trash: Trash2 }

interface Props {
  boxes: Mailbox[]
  boxId: string | null
  searching: boolean
  onCompose: () => void
  onPickBox: (id: string) => void
}

/** Mail's own sidebar: compose and folders. Apps and account live in the workspace rail. */
export function MailNav({ boxes, boxId, searching, onCompose, onPickBox }: Props) {
  return (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-[52px] items-center px-4">
        <h2 className="text-base font-semibold tracking-tight">Mail</h2>
      </div>
      <Separator />
      <div className="p-2">
        <Button className="nav-compose w-full justify-start gap-2" onClick={onCompose}>
          <PenSquare aria-hidden="true" /> Compose <Kbd className="ms-auto bg-primary-foreground/15 text-primary-foreground">C</Kbd>
        </Button>
      </div>
      <nav className="flex flex-col gap-0.5 px-2" aria-label="Folders">
        {boxes.map((b) => {
          const Icon = (b.role && ROLE_ICON[b.role]) || Folder
          const active = !searching && b.id === boxId
          const count = b.role === "sent" || b.role === "trash" ? 0 : b.unreadEmails
          return (
            <Button
              key={b.id}
              variant={active ? "secondary" : "ghost"}
              size="sm"
              onClick={() => onPickBox(b.id)}
              aria-current={active ? "page" : undefined}
              className={cn("nav-item h-8 w-full justify-start gap-2.5 px-2.5 font-normal", active && "font-medium")}
            >
              <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{folderLabel(b)}</span>
              {count ? <span className={cn("ms-auto text-xs tabular-nums", b.role === "junk" ? "text-muted-foreground" : "font-medium")}>{count}</span> : null}
            </Button>
          )
        })}
      </nav>
    </div>
  )
}
