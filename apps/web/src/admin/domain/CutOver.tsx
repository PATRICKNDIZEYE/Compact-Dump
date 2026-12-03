// Cut-over guidance: lower the MX TTL, copy the old mail, switch MX, catch up, verify. Every step is tied to a live check.
import { ArrowRight, Check, CircleDashed, Loader2, Minus } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import type { AdminNav } from "@/Admin"
import { ErrorBox, Mono, Panel, SkeletonRows, ago, errText } from "../ui"
import { domains, ttlWords, type Cutover, type CutoverStep } from "./api"

const HOW: Record<string, string> = {
  ttl: "At your DNS host, edit the MX record and set its TTL (cache time) to 300 seconds. Then wait as long as the old TTL, so every mail server forgets the old address before you switch.",
  mx: "Replace the MX records with the one below (or use Cloudflare one-click with “switch MX” ticked). New mail arrives at Compact within minutes at a 300 second TTL.",
  catchup: "Mail that arrived at the old provider just before the switch is still there. Press Sync again on each import to copy it.",
}

function Icon({ s }: { s: CutoverStep["status"] }) {
  const cls = "size-5 shrink-0"
  if (s === "done") return <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-foreground bg-foreground text-background"><Check className="size-3" aria-hidden="true" /></span>
  if (s === "doing") return <Loader2 className={cn(cls, "animate-spin text-ink-2")} aria-hidden="true" />
  if (s === "skipped") return <Minus className={cn(cls, "text-muted-foreground")} aria-hidden="true" />
  return <CircleDashed className={cn(cls, s === "todo" ? "text-foreground" : "text-muted-foreground")} aria-hidden="true" />
}

export function CutOverPanel({ domain, nav, refreshKey, onSwitchWithCloudflare }: { domain: string; nav: AdminNav; refreshKey: number; onSwitchWithCloudflare?: () => void }) {
  const [data, setData] = useState<Cutover | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => { domains.cutover(domain).then((d) => { setData(d); setError(null) }).catch((e) => setError(errText(e))) }, [domain])
  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => { const t = setInterval(load, 20000); return () => clearInterval(t) }, [load])
  return (
    <div data-cutover>
      <Panel title="Cut-over: move your mail without losing any">
        {error && <div className="p-4"><ErrorBox message={error} onRetry={load} /></div>}
        {!data && !error && <SkeletonRows n={4} />}
        {data && (
          <>
            <p className="border-b bg-panel px-4 py-3 text-[13px] text-ink-2">
              Keep receiving mail at your old provider until the switch. Copy the old mail in first, then switch the MX record, then copy what arrived in between. Each step is checked live.
            </p>
            <ol>
              {data.steps.map((s, i) => (
                <li key={s.id} className="flex gap-3 border-b px-4 py-3 text-[13px] last:border-b-0" data-cutover-step={s.id} data-status={s.status} aria-current={data.current === s.id ? "step" : undefined}>
                  <Icon s={s.status} />
                  <div className="min-w-0 flex-1">
                    <p className={cn("font-medium", s.status === "done" && "text-muted-foreground")}>{i + 1}. {s.title}<span className="sr-only"> ({s.status})</span></p>
                    <p className="text-muted-foreground">{s.detail}</p>
                    {data.current === s.id && HOW[s.id] && <p className="mt-1.5 text-ink-2">{HOW[s.id]}</p>}
                    {s.id === "mx" && s.status !== "done" && <p className="mt-1.5"><span className="text-xs text-muted-foreground">Set MX to </span><Mono>10 {data.mailHost}</Mono></p>}
                    {s.id === "ttl" && data.mx.ttl !== null && <p className="mt-1 text-xs text-muted-foreground">Current MX TTL: {ttlWords(data.mx.ttl)}</p>}
                    {s.id === "catchup" && data.imports.lastSyncAt && <p className="mt-1 text-xs text-muted-foreground">Last import pass: {ago(data.imports.lastSyncAt)}</p>}
                  </div>
                  <div className="flex shrink-0 items-start gap-2">
                    {s.id === "import" && s.status !== "done" && s.status !== "skipped" && <Button variant="outline" size="sm" onClick={() => nav.go("import")}>Open Import <ArrowRight /></Button>}
                    {s.id === "catchup" && s.status === "todo" && <Button variant="outline" size="sm" onClick={() => nav.go("import")}>Sync again <ArrowRight /></Button>}
                    {s.id === "mx" && s.status === "todo" && onSwitchWithCloudflare && <Button variant="outline" size="sm" onClick={onSwitchWithCloudflare}>Switch with Cloudflare</Button>}
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </Panel>
    </div>
  )
}
