// Quick create (spec §6): after a drag-select on the grid, a small popover with title, time,
// guests and calendar. "More options" opens the full editor with what was typed.
import { X } from "lucide-react"
import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PersonAvatar } from "@/frame/bits"
import type { Person } from "./api"
import { calLabel, draftError, whenText, type Cal, type Draft } from "./model"
import { GuestInput } from "./GuestInput"

interface Props {
  draft: Draft
  start: Date
  end: Date
  cals: Cal[]
  colorOf: (c: Cal) => string
  people: Person[]
  me: string[]
  onSave: (d: Draft) => Promise<void>
  onMore: (d: Draft) => void
  onClose: () => void
}

export function QuickCreate({ draft, start, end, cals, colorOf, people, me, onSave, onMore, onClose }: Props) {
  const [d, setD] = useState(draft)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const bad = draftError(d)
    if (bad) { setError(bad); return }
    setBusy(true); setError(null)
    try { await onSave(d) } catch (x) { setError(x instanceof Error ? x.message : "Couldn’t save the event."); setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" data-cal="quick-create">
      <div className="flex items-start gap-2">
        <input autoFocus value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder="Add a title" aria-label="Title" data-cal="quick-title"
          className="h-9 min-w-0 flex-1 border-b border-border bg-transparent text-base font-medium outline-none placeholder:text-muted-foreground focus:border-brand" />
        <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Close" onClick={onClose}><X aria-hidden="true" /></Button>
      </div>
      <p className="font-mono text-xs text-ink-2 tabular-nums" data-cal="quick-when">{whenText({ key: "", ev: { id: "", calendarIds: {}, start: "" }, title: "", start, end, allDay: d.allDay, calId: "" })}</p>
      <GuestInput people={people} exclude={[...me, ...d.guests.map((g) => g.email)]} onAdd={(g) => setD({ ...d, guests: [...d.guests, g] })} />
      {d.guests.length > 0 && (
        <ul className="-mt-1 flex flex-wrap gap-1">
          {d.guests.map((g) => (
            <li key={g.email} className="flex h-6 items-center gap-1 rounded-full border ps-0.5 pe-1 text-xs">
              <PersonAvatar name={g.name || g.email} email={g.email} size={20} />
              <span className="max-w-[160px] truncate">{g.name || g.email}</span>
              <button type="button" aria-label={`Remove ${g.name || g.email}`} onClick={() => setD({ ...d, guests: d.guests.filter((x) => x.email !== g.email) })}
                className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"><X className="size-3" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      )}
      {cals.length > 1 && (
        <Select value={d.calId} onValueChange={(v) => setD({ ...d, calId: v })}>
          <SelectTrigger aria-label="Calendar" className="h-8 w-full text-[13px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            {cals.map((c) => <SelectItem key={c.id} value={c.id}><span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: colorOf(c) }} />{calLabel(c)}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" className="px-2 text-[13px]" onClick={() => onMore(d)} data-cal="more-options">More options</Button>
        <Button type="submit" size="sm" disabled={busy} data-cal="quick-save">{busy ? "Saving…" : d.guests.length ? "Send invitations" : "Save"}</Button>
      </div>
      {d.guests.length > 0 && <p className="-mt-1 text-[11px] text-muted-foreground">Guests get an email invitation they can accept from any calendar.</p>}
    </form>
  )
}
