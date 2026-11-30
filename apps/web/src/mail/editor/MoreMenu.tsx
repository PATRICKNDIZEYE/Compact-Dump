// The "⋯" menu in compose and reply footers: signature and template management.
import { FileText, MoreHorizontal, PenLine } from "lucide-react"
import { useState } from "react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { IconBtn } from "@/frame/bits"
import { SignatureDialog } from "@/mail/editor/SignatureDialog"
import { TemplateManager } from "@/mail/editor/Templates"

export function MoreMenu({ email, onSignatureSaved }: { email: string; onSignatureSaved?: () => void }) {
  const [sig, setSig] = useState(false)
  const [tpl, setTpl] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><IconBtn label="More options" side="top"><MoreHorizontal /></IconBtn></DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" className="w-52 rounded-lg">
          <DropdownMenuItem className="h-8 gap-2.5 text-[13px]" onSelect={() => setSig(true)}><PenLine />Edit signature</DropdownMenuItem>
          <DropdownMenuItem className="h-8 gap-2.5 text-[13px]" onSelect={() => setTpl(true)}><FileText />Manage templates</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SignatureDialog open={sig} onOpenChange={setSig} email={email} onSaved={onSignatureSaved} />
      <TemplateManager open={tpl} onOpenChange={setTpl} />
    </>
  )
}
