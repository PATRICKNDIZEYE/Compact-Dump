// Duplicate review: the candidates side by side, pick the one to keep, see the merged result, merge.
import { Loader2 } from "lucide-react"
import { useMemo, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { LabelChip, PersonAvatar } from "@/frame/bits"
import { mergedInput, type Contact, type ContactInput } from "./model"
import { message } from "./ui"

interface Props {
  group: Contact[]
  onMerge: (primary: Contact, others: Contact[], input: ContactInput) => Promise<void>
  onKeepSeparate?: () => void
  onClose: () => void
}

const Line = ({ k, v }: { k: string; v?: string }) => (
  <div className="flex min-h-6 gap-2 text-[13px]"><dt className="w-[72px] shrink-0 text-muted-foreground">{k}</dt><dd className="min-w-0 flex-1 break-words">{v || <span className="text-muted-foreground/60">—</span>}</dd></div>
)

export function MergeDialog({ group, onMerge, onKeepSeparate, onClose }: Props) {
  const [primaryId, setPrimaryId] = useState(group[0]!.id)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const primary = group.find((c) => c.id === primaryId)!
  const others = group.filter((c) => c.id !== primaryId)
  const result = useMemo(() => mergedInput(primary, others), [primary, others])
  const run = async () => {
    setBusy(true); setError(null)
    try { await onMerge(primary, others, result) } catch (e) { setError(message(e)); setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent className="flex max-h-[min(760px,calc(100dvh-48px))] w-[860px] max-w-[calc(100vw-32px)] flex-col gap-0 p-0 sm:max-w-[860px]" data-merge>
        <DialogHeader className="shrink-0 border-b px-5 py-4">
          <DialogTitle className="text-[15px] font-semibold">Merge {group.length} contacts</DialogTitle>
          <DialogDescription className="text-[13px]">Choose the contact to keep. Its name and role stay; every email, phone, group and note from the others is added to it.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div role="radiogroup" aria-label="Contact to keep" className="grid grid-cols-1 gap-3 sm:[grid-template-columns:repeat(var(--n),minmax(0,1fr))]" style={{ "--n": Math.min(group.length, 3) } as React.CSSProperties}>
            {group.map((c) => (
              <label key={c.id} className={cn("flex cursor-pointer flex-col gap-3 rounded-lg border p-3", c.id === primaryId ? "border-brand bg-brand-tint-2" : "hover:bg-panel")}>
                <span className="flex items-center gap-2">
                  <input type="radio" name="keep" checked={c.id === primaryId} onChange={() => setPrimaryId(c.id)} className="size-4 accent-[var(--brand)]" aria-label={`Keep ${c.name}`} />
                  <PersonAvatar name={c.name} email={c.emails[0]} size={24} /><span className="min-w-0 truncate text-[13px] font-semibold">{c.name}</span>
                  {c.id === primaryId && <span className="ms-auto text-[11px] font-medium text-brand">Keep</span>}
                </span>
                <dl>
                  <Line k="Email" v={c.emails.join(", ")} /><Line k="Phone" v={c.phones.join(", ")} /><Line k="Company" v={c.company} /><Line k="Job title" v={c.title} />
                  <div className="flex min-h-6 gap-2 text-[13px]"><dt className="w-[72px] shrink-0 text-muted-foreground">Groups</dt><dd className="flex flex-1 flex-wrap gap-1">{c.groups.length ? c.groups.map((g) => <LabelChip key={g} name={g} />) : <span className="text-muted-foreground/60">—</span>}</dd></div>
                  <Line k="Notes" v={c.noteList.length ? `${c.noteList.length} ${c.noteList.length === 1 ? "note" : "notes"}` : ""} />
                </dl>
              </label>
            ))}
          </div>
          <div className="mt-4 rounded-lg border bg-panel p-3" aria-label="Merged contact">
            <p className="mb-2 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">After merging</p>
            <dl>
              <Line k="Name" v={result.name} /><Line k="Email" v={(result.emails ?? []).join(", ")} /><Line k="Phone" v={(result.phones ?? []).join(", ")} />
              <Line k="Company" v={result.company} /><Line k="Job title" v={result.title} /><Line k="Groups" v={(result.groups ?? []).join(", ")} />
            </dl>
          </div>
          {error && <p role="alert" className="mt-3 text-[13px] text-destructive">{error}</p>}
        </div>
        <DialogFooter className="shrink-0 border-t px-5 py-3">
          {onKeepSeparate && <Button variant="ghost" className="pointer-coarse:h-11 me-auto text-muted-foreground" onClick={onKeepSeparate} disabled={busy}>Not duplicates</Button>}
          <Button variant="ghost" onClick={onClose} disabled={busy} className="pointer-coarse:h-11">Cancel</Button>
          <Button onClick={() => void run()} disabled={busy} className="pointer-coarse:h-11">{busy && <Loader2 className="animate-spin" />}Merge {group.length} contacts</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
