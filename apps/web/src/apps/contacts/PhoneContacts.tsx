// Contacts on phones: a virtualised list of 64px rows (avatar, name, company and role, last contact).
import { useVirtualizer } from "@tanstack/react-virtual"
import { ChevronDown, ChevronRight } from "lucide-react"
import { useRef } from "react"

import { PersonAvatar } from "@/frame/bits"
import { relTime, statFor, type Contact, type Stat } from "./model"
import type { Row } from "./ContactsTable"
import { Bar } from "./ui"

export function PhoneContactList({ rows, loading, stats, empty, onOpen, onToggleGroup }: {
  rows: Row[]; loading: boolean; stats: Map<string, Stat>; empty: React.ReactNode
  onOpen: (c: Contact) => void; onToggleGroup: (key: string) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scroller.current, estimateSize: (i) => (rows[i]?.t === "group" ? 36 : 64), overscan: 10 })
  return (
    <div ref={scroller} role="list" aria-label="Contacts" className="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-contacts-phone>
      {loading ? (
        <div aria-hidden="true">{Array.from({ length: 9 }, (_, i) => (
          <div key={i} className="flex h-16 items-center gap-3 border-b border-border/70 px-4"><Bar className="size-10 rounded-full" /><span className="flex flex-col gap-2"><Bar className="h-2.5 w-36" /><Bar className="h-2.5 w-24" /></span></div>
        ))}</div>
      ) : !rows.length ? empty : (
        <div style={{ height: virt.getTotalSize(), position: "relative" }}>
          {virt.getVirtualItems().map((v) => {
            const r = rows[v.index]!
            return (
              <div key={v.key} role="listitem" style={{ position: "absolute", insetInline: 0, top: 0, transform: `translateY(${v.start}px)`, height: v.size }}>
                {r.t === "group" ? (
                  <button type="button" aria-expanded={!r.collapsed} onClick={() => onToggleGroup(r.key)} className="flex h-full w-full items-center gap-2 border-b bg-panel px-4 text-start text-[13px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                    {r.collapsed ? <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" /> : <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />}{r.label}<span className="font-mono text-xs font-normal text-muted-foreground">{r.count}</span>
                  </button>
                ) : (() => {
                  const c = r.c
                  const last = statFor(c, stats).last
                  const sub = [c.title, c.company].filter(Boolean).join(" · ") || c.emails[0] || ""
                  return (
                    <button type="button" data-contact-row data-contact-id={c.id} aria-label={`Open ${c.name}`} onClick={() => onOpen(c)}
                      className="flex h-full w-full items-center gap-3 border-b border-border/70 px-4 text-start outline-none active:bg-panel focus-visible:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                      <PersonAvatar name={c.name} email={c.emails[0]} size={40} />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex min-w-0 items-center gap-1.5 text-[15px] font-medium"><span className="truncate">{c.name}</span>
                          {c.source === "directory" && <span className="shrink-0 rounded-[4px] bg-panel-2 px-1 text-[10px] leading-4 font-medium text-ink-2">Colleague</span>}</span>
                        <span className="truncate text-[13px] text-ink-2">{sub}</span>
                      </span>
                      {last && <span className="shrink-0 font-mono text-xs text-muted-foreground">{relTime(last)}</span>}
                    </button>
                  )
                })()}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
