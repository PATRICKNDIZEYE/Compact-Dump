// Guest typeahead: colleagues from the company directory and people from your contacts; any other
// address can be invited by typing it in full.
import { useId, useMemo, useState, type KeyboardEvent } from "react"

import { cn } from "@/lib/utils"
import { PersonAvatar } from "@/frame/bits"
import type { Person } from "./api"

const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/

export function matchPeople(people: Person[], q: string, exclude: string[], max = 6): Person[] {
  const t = q.trim().toLowerCase()
  if (!t) return []
  const ex = new Set(exclude.map((e) => e.toLowerCase()))
  const hit = (s: string) => s.toLowerCase().startsWith(t) || s.toLowerCase().split(/[\s.@_-]+/).some((w) => w.startsWith(t))
  return people.filter((p) => !ex.has(p.email.toLowerCase()) && (hit(p.name) || hit(p.email))).slice(0, max)
}

export function GuestInput({ people, exclude, onAdd, placeholder = "Add guests by name or email", id, autoFocus }: {
  people: Person[]; exclude: string[]; onAdd: (p: { name: string; email: string }) => void; placeholder?: string; id?: string; autoFocus?: boolean
}) {
  const [q, setQ] = useState("")
  const [active, setActive] = useState(0)
  const listId = useId()
  const matches = useMemo(() => matchPeople(people, q, exclude), [people, q, exclude])
  const raw = q.trim().replace(/[,;]$/, "")
  const canInvite = EMAIL.test(raw) && !matches.some((m) => m.email.toLowerCase() === raw.toLowerCase()) && !exclude.includes(raw.toLowerCase())
  const options = [...matches.map((m) => ({ name: m.name, email: m.email, source: m.source as string })), ...(canInvite ? [{ name: "", email: raw, source: "invite" }] : [])]
  const open = q.trim().length > 0 && options.length > 0
  const pick = (i: number) => {
    const o = options[i]
    if (!o) return
    onAdd({ name: o.name, email: o.email.toLowerCase() })
    setQ(""); setActive(0)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" && open) { e.preventDefault(); setActive((a) => Math.min(options.length - 1, a + 1)) }
    else if (e.key === "ArrowUp" && open) { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    else if ((e.key === "Enter" || e.key === "Tab" || e.key === "," || e.key === ";") && open) { e.preventDefault(); pick(active) }
    else if (e.key === "Escape" && q) { e.stopPropagation(); setQ("") }
  }
  return (
    <div className="relative">
      <input id={id} value={q} autoFocus={autoFocus} onChange={(e) => { setQ(e.target.value); setActive(0) }} onKeyDown={onKey} placeholder={placeholder}
        role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-label={placeholder} data-cal="guest-input"
        aria-activedescendant={open ? `${listId}-${active}` : undefined} autoComplete="off"
        className="h-8 w-full rounded-md border border-input bg-transparent px-2.5 text-[13px] pointer-coarse:h-11 pointer-coarse:text-base outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30" />
      {open && (
        <ul id={listId} role="listbox" aria-label="Suggestions" className="absolute inset-x-0 top-9 pointer-coarse:top-12 z-50 max-h-64 overflow-y-auto rounded-lg border bg-popover p-1">
          {options.map((o, i) => (
            <li key={o.email} id={`${listId}-${i}`} role="option" aria-selected={i === active} data-cal="guest-option"
              onMouseDown={(e) => { e.preventDefault(); pick(i) }} onMouseEnter={() => setActive(i)}
              className={cn("flex h-10 pointer-coarse:h-12 cursor-pointer items-center gap-2.5 rounded-md px-2", i === active && "bg-panel")}>
              <PersonAvatar name={o.name || o.email} email={o.email} size={24} />
              {o.source === "invite" ? (
                <span className="min-w-0 flex-1 truncate text-[13px]">Invite <span className="font-medium">{o.email}</span></span>
              ) : (
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-[13px] font-medium">{o.name || o.email}</span>
                  {o.name && <span className="block truncate text-xs text-muted-foreground">{o.email}</span>}
                </span>
              )}
              {o.source === "directory" && <span className="shrink-0 font-mono text-[10px] tracking-[0.04em] text-muted-foreground uppercase">Team</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
