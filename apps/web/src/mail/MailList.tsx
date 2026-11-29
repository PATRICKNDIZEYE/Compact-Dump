import { forwardRef, type RefObject } from "react"
import { Flag, Menu, Paperclip, RotateCw, Search, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Email } from "@/jmap"
import { displayName, shortTime } from "@/util"

interface Props {
  title: string
  emails: Email[] | null
  error: string | null
  selectedId: string | null
  sentLike: boolean
  live: boolean
  refreshing: boolean
  filter: "all" | "unread"
  query: string
  activeQuery: string
  total: number
  loadingMore: boolean
  emptyHint: string
  searchRef: RefObject<HTMLInputElement | null>
  showMenu?: boolean
  onMenu?: () => void
  onFilter: (f: "all" | "unread") => void
  onQuery: (q: string) => void
  onSearch: (q: string) => void
  onRefresh: () => void
  onOpen: (id: string) => void
  onLoadMore: () => void
}

export const MailList = forwardRef<HTMLDivElement, Props>(function MailList(p, sentinel) {
  const items = (p.emails ?? []).filter((m) => p.filter === "all" || (!m.keywords?.$seen && !m.keywords?.$draft))
  return (
    <div className="flex h-full flex-col" aria-label={p.title}>
      <div className="mail-list-head flex h-[52px] items-center gap-2 px-4">
        {p.showMenu && (
          <Button variant="ghost" size="icon" className="-ms-2" onClick={p.onMenu} aria-label="Open folders"><Menu /></Button>
        )}
        <h1 className="text-xl font-medium tracking-[-0.02em]">{p.title}</h1>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="ms-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className={cn("size-1.5 rounded-full", p.live ? "bg-emerald-500" : "bg-muted-foreground")} aria-hidden="true" />
              {p.live ? "Live" : "Polling"}
            </span>
          </TooltipTrigger>
          <TooltipContent>{p.live ? "New mail appears instantly" : "Checking for mail every 15 seconds"}</TooltipContent>
        </Tooltip>
        <div className="ms-auto flex items-center gap-1">
          <ToggleGroup type="single" variant="outline" size="sm" value={p.filter} onValueChange={(v) => v && p.onFilter(v as "all" | "unread")} aria-label="Show">
            <ToggleGroupItem value="all" className="px-3">All</ToggleGroupItem>
            <ToggleGroupItem value="unread" className="px-3">Unread</ToggleGroupItem>
          </ToggleGroup>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" onClick={p.onRefresh} aria-label="Refresh">
                <RotateCw className={cn(p.refreshing && "animate-spin")} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Refresh</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <Separator />
      <form role="search" className="p-4" onSubmit={(e) => { e.preventDefault(); p.onSearch(p.query) }}>
        <div className="relative">
          <Search className="absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input ref={p.searchRef} type="search" placeholder="Search mail" value={p.query} onChange={(e) => p.onQuery(e.target.value)} aria-label="Search mail" className="ps-8 pe-9 [&::-webkit-search-cancel-button]:hidden" />
          {p.activeQuery ? (
            <Button type="button" variant="ghost" size="icon-xs" className="absolute end-1.5 top-1/2 -translate-y-1/2" onClick={() => { p.onQuery(""); p.onSearch("") }} aria-label="Clear search"><X /></Button>
          ) : (
            <Kbd className="absolute end-2 top-1/2 -translate-y-1/2">/</Kbd>
          )}
        </div>
      </form>
      <div className="mail-scroll min-h-0 flex-1 overflow-y-auto">
        {p.error && (
          <div className="flex flex-col items-center gap-2 p-10 text-center text-sm">
            <p className="font-medium">Couldn’t load messages</p>
            <p className="text-muted-foreground">{p.error}</p>
            <Button variant="outline" size="sm" onClick={p.onRefresh}>Try again</Button>
          </div>
        )}
        {!p.error && p.emails === null && (
          <div className="flex flex-col gap-2 px-4" aria-label="Loading">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex flex-col gap-2 rounded-lg border p-3"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-3 w-2/3" /><Skeleton className="h-3 w-full" /></div>
            ))}
          </div>
        )}
        {!p.error && p.emails && items.length === 0 && (
          <div className="flex flex-col items-center gap-1 p-10 text-center text-sm">
            <p className="font-medium">{p.activeQuery ? "No results" : p.filter === "unread" ? "You’re all caught up" : `${p.title} is empty`}</p>
            <p className="text-muted-foreground">{p.activeQuery ? `Nothing matches “${p.activeQuery}”.` : p.filter === "unread" ? "No unread conversations." : p.emptyHint}</p>
          </div>
        )}
        {items.length > 0 && (
          <div role="list" aria-label={`${p.title} conversations`} className="flex flex-col gap-2 px-4 pb-4">
            {items.map((m) => {
              const unread = !m.keywords?.$seen && !m.keywords?.$draft
              const selected = m.id === p.selectedId
              return (
                <button
                  key={m.id}
                  role="listitem"
                  aria-current={selected ? "true" : undefined}
                  onClick={() => p.onOpen(m.id)}
                  data-unread={unread ? "true" : undefined}
                  className={cn(
                    "mail-item flex flex-col items-start gap-2 rounded-lg border p-3 text-start text-sm transition-colors hover:bg-accent",
                    selected && "bg-muted",
                  )}
                >
                  <div className="flex w-full flex-col gap-1">
                    <div className="flex items-center">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className={cn("truncate", unread ? "font-semibold" : "font-medium")}>
                          {p.sentLike ? `To: ${displayName(m.to)}` : displayName(m.from)}
                        </span>
                        {unread && <span className="flex size-2 shrink-0 rounded-full bg-foreground" aria-hidden="true" />}
                        {unread && <span className="sr-only">Unread.</span>}
                      </div>
                      <time className={cn("ms-auto shrink-0 ps-2 text-xs", selected ? "text-foreground" : "text-muted-foreground")}>
                        {shortTime(m.receivedAt)}
                      </time>
                    </div>
                    <div className={cn("truncate text-xs", unread ? "font-semibold" : "font-medium")}>{m.subject || "(no subject)"}</div>
                  </div>
                  <div className="line-clamp-2 text-xs text-muted-foreground">{m.preview}</div>
                  {(m.keywords?.$flagged || m.hasAttachment || (m.threadSize ?? 1) > 1) && (
                    <div className="flex items-center gap-1.5">
                      {m.keywords?.$flagged && <Badge variant="outline" className="mail-flag gap-1"><Flag className="size-3 fill-foreground text-foreground" aria-hidden="true" />Flagged</Badge>}
                      {m.hasAttachment && <Badge variant="secondary" className="gap-1"><Paperclip className="size-3" aria-hidden="true" />Attachment</Badge>}
                      {(m.threadSize ?? 1) > 1 && <Badge variant="secondary">{m.threadSize} messages</Badge>}
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        )}
        {p.emails && p.emails.length > 0 && p.emails.length < p.total && (
          <div ref={sentinel} className="flex justify-center p-4 text-xs text-muted-foreground">
            {p.loadingMore ? "Loading more…" : <Button variant="ghost" size="sm" onClick={p.onLoadMore}>Load more</Button>}
          </div>
        )}
      </div>
    </div>
  )
})
