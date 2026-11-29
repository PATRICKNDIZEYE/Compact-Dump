import { useCallback, useEffect, useState } from "react"
import { ArrowRight, CalendarDays, CalendarPlus, FileText, FolderClosed, Inbox, Menu, PenSquare, Upload, UserPlus, Users } from "lucide-react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { durationMinutes, zonedToUtc } from "@/calendarTime"
import { authHeaders, roleId, type CalEvent, type Email, type JmapClient } from "@/jmap"
import { displayName, initials, shortTime } from "@/util"
import type { AppId } from "@/workspace/AppRail"
import type { Action } from "@/workspace/CommandPalette"

interface FileItem { id: string; name: string; modified: string; size?: number }
interface Data {
  events: { ev: CalEvent; start: Date; end: Date }[]
  attention: Email[]
  files: FileItem[]
  people: number
  storage: { used: number; limit: number } | null
}

const hm = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening" }
const mb = (n: number) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(1)} GB`)

async function load(client: JmapClient, me: string): Promise<Data> {
  const now = new Date()
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const dayEnd = new Date(dayStart.getTime() + 86400000)
  const iso = (d: Date) => d.toISOString().slice(0, 19) + "Z"
  const [events, boxes, files, dir, storage] = await Promise.all([
    client.events(iso(new Date(dayStart.getTime() - 86400000)), iso(dayEnd)).catch(() => [] as CalEvent[]),
    client.mailboxes().catch(() => []),
    client.call([["FileNode/get", { accountId: client.accountId, ids: null, properties: ["name", "modified", "@type", "size"] }, "f"]],
      ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:filenode"])
      .then((r) => (r.methodResponses[0]?.[1] as { list?: (FileItem & { "@type": string })[] }).list ?? [])
      .catch(() => []),
    fetch("/api/v1/directory", { headers: authHeaders() }).then((r) => (r.ok ? (r.json() as Promise<unknown[]>) : [])).catch(() => []),
    client.storage().catch(() => null),
  ])
  const inbox = roleId(boxes, "inbox")
  const recent = inbox ? (await client.page(inbox, 40).catch(() => ({ emails: [] as Email[], total: 0 }))).emails : []
  const placed = events
    .filter((e) => !e.showWithoutTime)
    .map((ev) => { const start = ev.timeZone ? zonedToUtc(ev.start, ev.timeZone) : new Date(ev.start); return { ev, start, end: new Date(start.getTime() + durationMinutes(ev.duration) * 60000) } })
    .filter((x) => x.end > dayStart && x.start < dayEnd)
    .sort((a, b) => a.start.getTime() - b.start.getTime())
  return {
    events: placed,
    attention: recent.filter((m) => !m.keywords?.$seen && m.from?.[0]?.email?.toLowerCase() !== me.toLowerCase()).slice(0, 6),
    files: files.filter((f) => f["@type"] === "File").sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 5),
    people: dir.length,
    storage,
  }
}

interface Props {
  client: JmapClient
  name: string
  email: string
  showMenu?: boolean
  onMenu?: () => void
  onApp: (a: AppId) => void
  onAction: (a: Action) => void
  onOpenMail: (id: string) => void
}

export function HomeApp({ client, name, email, showMenu, onMenu, onApp, onAction, onOpenMail }: Props) {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refresh = useCallback(() => {
    setError(null)
    load(client, email).then(setData).catch((e) => setError(e instanceof Error ? e.message : "Couldn’t load your day."))
  }, [client, email])
  useEffect(() => { refresh() }, [refresh])

  const first = name.split(/\s+/)[0] || name
  const now = new Date()
  const next = data?.events.find((e) => e.end > now)

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-[52px] items-center gap-2 px-4">
        {showMenu && <Button variant="ghost" size="icon" className="-ms-2" onClick={onMenu} aria-label="Open navigation"><Menu /></Button>}
        <h1 className="text-xl font-medium tracking-[-0.02em]">Home</h1>
      </div>
      <Separator />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 p-6 md:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-2">
              <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
                {now.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
              </p>
              <h2 className="text-4xl font-normal tracking-[-0.04em] md:text-5xl">{greeting()}, {first}</h2>
              <p className="text-muted-foreground">
                {data && <>{data.events.length ? `${data.events.length} event${data.events.length > 1 ? "s" : ""} today` : "No events today"} · {data.attention.length ? `${data.attention.length} unread from people` : "Inbox clear"}</>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => onAction("compose")}><PenSquare /> New email</Button>
              <Button variant="outline" onClick={() => onAction("new-event")}><CalendarPlus /> New event</Button>
              <Button variant="outline" onClick={() => onAction("upload")}><Upload /> Upload</Button>
              <Button variant="outline" onClick={() => onAction("new-contact")}><UserPlus /> New contact</Button>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-3 rounded-lg border p-4 text-sm">
              <span className="text-muted-foreground">{error}</span>
              <Button variant="outline" size="sm" className="ms-auto" onClick={refresh}>Try again</Button>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />Today</CardTitle>
                <CardDescription>{next ? `Next: ${next.ev.title || "(no title)"} at ${hm(next.start)}` : "Your schedule for the day"}</CardDescription>
                <CardAction><Button variant="ghost" size="sm" onClick={() => onApp("calendar")}>Calendar <ArrowRight /></Button></CardAction>
              </CardHeader>
              <CardContent>
                {!data ? <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
                  : data.events.length === 0 ? (
                    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-6">
                      <p className="text-sm text-muted-foreground">Nothing scheduled today.</p>
                      <Button variant="outline" size="sm" onClick={() => onAction("new-event")}><CalendarPlus /> New event</Button>
                    </div>
                  ) : (
                    <ol className="flex flex-col">
                      {data.events.map(({ ev, start, end }) => {
                        const past = end < now, live = start <= now && end > now
                        return (
                          <li key={ev.id} className="flex items-stretch gap-4 border-b py-3 last:border-b-0">
                            <span className={`w-24 shrink-0 font-mono text-xs tabular-nums ${past ? "text-muted-foreground" : ""}`}>{hm(start)}–{hm(end)}</span>
                            <span className={`w-0.5 shrink-0 rounded-full ${live ? "bg-foreground" : "bg-border"}`} aria-hidden="true" />
                            <span className="flex min-w-0 flex-col">
                              <span className={`truncate text-sm font-medium ${past ? "text-muted-foreground" : ""}`}>{ev.title || "(no title)"}</span>
                              {ev.location && <span className="truncate text-xs text-muted-foreground">{ev.location}</span>}
                            </span>
                            {live && <span className="ms-auto self-center text-xs font-medium">Now</span>}
                          </li>
                        )
                      })}
                    </ol>
                  )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Inbox className="size-4 text-muted-foreground" aria-hidden="true" />Needs your attention</CardTitle>
                <CardDescription>Unread from people</CardDescription>
                <CardAction><Button variant="ghost" size="sm" onClick={() => onApp("mail")}>Mail <ArrowRight /></Button></CardAction>
              </CardHeader>
              <CardContent>
                {!data ? <div className="flex flex-col gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
                  : data.attention.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">You’re all caught up.</p>
                  : (
                    <ul className="-mx-2 flex flex-col">
                      {data.attention.map((m) => (
                        <li key={m.id}>
                          <button onClick={() => onOpenMail(m.id)} className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-start hover:bg-accent">
                            <Avatar className="size-8"><AvatarFallback className="text-xs">{initials(displayName(m.from))}</AvatarFallback></Avatar>
                            <span className="grid min-w-0 flex-1">
                              <span className="flex items-center gap-2">
                                <span className="truncate text-sm font-medium">{displayName(m.from)}</span>
                                <span className="ms-auto shrink-0 text-xs text-muted-foreground">{shortTime(m.receivedAt)}</span>
                              </span>
                              <span className="truncate text-xs text-muted-foreground">{m.subject || "(no subject)"}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-3">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><FolderClosed className="size-4 text-muted-foreground" aria-hidden="true" />Recent files</CardTitle>
                <CardDescription>Last changed in your files</CardDescription>
                <CardAction><Button variant="ghost" size="sm" onClick={() => onApp("files")}>Files <ArrowRight /></Button></CardAction>
              </CardHeader>
              <CardContent>
                {!data ? <div className="flex flex-col gap-3">{[0, 1].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
                  : data.files.length === 0 ? (
                    <div className="flex flex-col items-start gap-3 rounded-lg border border-dashed p-6">
                      <p className="text-sm text-muted-foreground">No files yet. Keep contracts, decks and reports next to your mail.</p>
                      <Button variant="outline" size="sm" onClick={() => onAction("upload")}><Upload /> Upload a file</Button>
                    </div>
                  ) : (
                    <ul className="flex flex-col">
                      {data.files.map((f) => (
                        <li key={f.id} className="flex items-center gap-3 border-b py-2.5 text-sm last:border-b-0">
                          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate font-medium">{f.name}</span>
                          {f.size ? <span className="shrink-0 text-xs text-muted-foreground">{mb(f.size)}</span> : null}
                          <span className="w-16 shrink-0 text-end text-xs text-muted-foreground">{shortTime(f.modified)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Users className="size-4 text-muted-foreground" aria-hidden="true" />Your workspace</CardTitle>
                <CardDescription>{email.split("@")[1]}</CardDescription>
                <CardAction><Button variant="ghost" size="sm" onClick={() => onApp("contacts")}>People <ArrowRight /></Button></CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {!data ? <Skeleton className="h-16 w-full" /> : (
                  <>
                    <dl className="grid grid-cols-2 gap-4">
                      <div className="rounded-lg border p-3"><dt className="text-xs text-muted-foreground">People</dt><dd className="text-2xl font-semibold tabular-nums">{data.people || "—"}</dd></div>
                      <div className="rounded-lg border p-3"><dt className="text-xs text-muted-foreground">Your storage</dt><dd className="text-2xl font-semibold tabular-nums">{data.storage ? mb(data.storage.used) : "—"}</dd></div>
                    </dl>
                    {data.storage && data.storage.limit > 0 && (
                      <div className="flex flex-col gap-1.5">
                        <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full bg-foreground/70" style={{ width: `${Math.min(100, (data.storage.used / data.storage.limit) * 100)}%` }} /></div>
                        <span className="text-xs text-muted-foreground">{mb(data.storage.used)} of {mb(data.storage.limit)}</span>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}
