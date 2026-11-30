// "Needs review": groups of contacts that look like the same person (spec §6).
import { GitMerge } from "lucide-react"

import { Button } from "@/components/ui/button"
import { PersonAvatar } from "@/frame/bits"
import type { Contact } from "./model"
import { lc, norm } from "./model"
import { Bar } from "./ui"

const reason = (g: Contact[]) => {
  const emails = new Map<string, number>()
  for (const c of g) for (const e of new Set(c.emails.map(lc))) emails.set(e, (emails.get(e) ?? 0) + 1)
  const shared = [...emails.entries()].find(([, n]) => n > 1)?.[0]
  if (shared) return `Share the email ${shared}`
  const names = new Map<string, number>()
  for (const c of g) names.set(norm(c.name), (names.get(norm(c.name)) ?? 0) + 1)
  return [...names.values()].some((n) => n > 1) ? "Have the same name" : "Linked through shared details"
}

export function ReviewView({ groups, loading, onReview, onDismiss }: { groups: Contact[][]; loading: boolean; onReview: (g: Contact[]) => void; onDismiss: (g: Contact[]) => void }) {
  if (loading) return <div className="p-4" aria-hidden="true">{Array.from({ length: 4 }, (_, i) => <div key={i} className="mb-3 flex h-16 items-center gap-3 rounded-lg border px-4"><Bar className="size-8 rounded-full" /><Bar className="h-2.5 w-48" /></div>)}</div>
  if (!groups.length) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center" data-review-empty>
        <GitMerge className="size-6 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
        <p className="text-[13px] font-medium">No duplicates found</p>
        <p className="max-w-[320px] text-[13px] text-muted-foreground">Contacts that share an email address or a name show up here so you can merge them.</p>
      </div>
    )
  }
  return (
    <ul className="min-h-0 flex-1 overflow-y-auto p-4" aria-label="Possible duplicates">
      {groups.map((g) => (
        <li key={g.map((c) => c.id).join()} data-review-group className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border px-4 py-3">
          <span className="flex -space-x-2">{g.slice(0, 3).map((c) => <span key={c.id} className="rounded-full ring-2 ring-background"><PersonAvatar name={c.name} email={c.emails[0]} size={32} /></span>)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{g.map((c) => c.name).join(" · ")}</span>
            <span className="block truncate text-xs text-muted-foreground">{g.length} contacts · {reason(g)}</span>
          </span>
          <Button variant="ghost" size="sm" className="pointer-coarse:h-11 text-muted-foreground" onClick={() => onDismiss(g)}>Not duplicates</Button>
          <Button size="sm" onClick={() => onReview(g)} className="pointer-coarse:h-11">Review and merge</Button>
        </li>
      ))}
    </ul>
  )
}
