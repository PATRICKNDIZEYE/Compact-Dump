// Help: getting-started checklist, every keyboard shortcut, and how to reach support. Opens from the rail and the top bar (?).
import { Check, ChevronRight, LifeBuoy, MessageCircleQuestion, Sparkles } from "lucide-react"
import { askAssistant } from "@/support/Assistant"
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { Eyebrow, Keys } from "@/frame/bits"
import { SHORTCUTS } from "@/frame/shortcuts"
import type { JmapClient, Mailbox } from "@/jmap"
import { useClient } from "@/mail/editor/client"
import { loadIdentities } from "@/mail/editor/signatures"
import { getPref, setPref } from "@/mail/editor/templatesStore"

const SignatureDialog = lazy(() => import("@/mail/editor/SignatureDialog").then((m) => ({ default: m.SignatureDialog })))

export const SUPPORT_EMAIL = "support@runcompact.com"
const VISITED_KEY = "help.visited"

interface Props {
  open: boolean
  onOpenChange: (o: boolean) => void
  client: JmapClient
  boxes: Mailbox[]
  isAdmin: boolean
  /** Create a label (mailbox) and refresh the folder list. */
  onCreateLabel: (name: string) => Promise<void>
  onOpenAdmin: () => void
  /** Open the rule editor. Hidden until the app has one. */
  onCreateRule?: () => void
  onWhatsNew: () => void
  /** The sending address, to pick the right signature. */
  email: string
}

interface Item { id: string; title: string; hint: string; done: boolean; run: () => void }

export function HelpSheet(p: Props) {
  const client = useClient() ?? p.client
  const [visited, setVisited] = useState<string[]>([])
  const [hasSig, setHasSig] = useState(false)
  const [sigOpen, setSigOpen] = useState(false)
  const [labelOpen, setLabelOpen] = useState(false)
  const [labelName, setLabelName] = useState("")
  const [labelErr, setLabelErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { void getPref<string[]>(VISITED_KEY, []).then((v) => setVisited(Array.isArray(v) ? v : [])) }, [])
  useEffect(() => {
    if (!p.open && !sigOpen) return
    loadIdentities(client).then((l) => setHasSig(l.some((i) => i.htmlSignature.trim() || i.textSignature.trim()))).catch(() => undefined)
  }, [p.open, sigOpen, client])

  const visit = (id: string) => { if (!visited.includes(id)) { const n = [...visited, id]; setVisited(n); void setPref(VISITED_KEY, n).catch(() => undefined) } }
  const hasLabel = p.boxes.some((b) => !b.role)

  const items: Item[] = useMemo(() => [
    { id: "signature", title: "Set your signature", hint: "Added to every message you write.", done: hasSig, run: () => { p.onOpenChange(false); setSigOpen(true) } },
    { id: "label", title: "Add a label", hint: "Group conversations your own way.", done: hasLabel, run: () => { p.onOpenChange(false); setLabelOpen(true) } },
    ...(p.onCreateRule ? [{ id: "rule", title: "Create a rule", hint: "Sort incoming mail automatically.", done: visited.includes("rule"), run: () => { visit("rule"); p.onOpenChange(false); p.onCreateRule!() } }] : []),
    ...(p.isAdmin ? [{ id: "invite", title: "Invite a teammate", hint: "Add people from the admin console.", done: visited.includes("invite"), run: () => { visit("invite"); p.onOpenChange(false); p.onOpenAdmin() } }] : []),
  ], [hasSig, hasLabel, visited, p.isAdmin, p.onCreateRule]) // eslint-disable-line react-hooks/exhaustive-deps
  const doneN = items.filter((i) => i.done).length

  const createLabel = async () => {
    const name = labelName.trim()
    if (!name) return
    setBusy(true); setLabelErr(null)
    try { await p.onCreateLabel(name); setLabelOpen(false); setLabelName("") } catch (e) { setLabelErr(e instanceof Error ? e.message : "Couldn’t create the label.") } finally { setBusy(false) }
  }

  return (
    <>
      <Sheet open={p.open} onOpenChange={p.onOpenChange}>
        <SheetContent side="right" className="w-full gap-0 sm:max-w-[440px]" aria-describedby="help-desc">
          <div className="border-b px-5 py-4">
            <SheetTitle className="text-[15px] font-semibold">Help</SheetTitle>
            <SheetDescription id="help-desc" className="text-[13px] text-muted-foreground">Shortcuts, first steps and how to reach us.</SheetDescription>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <section aria-label="Getting started" className="mb-6">
              <div className="mb-2 flex items-center justify-between"><Eyebrow>Getting started</Eyebrow><span className="font-mono text-xs text-muted-foreground">{doneN} of {items.length}</span></div>
              <ul className="overflow-hidden rounded-lg border">
                {items.map((i) => (
                  <li key={i.id} className="border-b last:border-b-0">
                    <button type="button" onClick={i.run} data-help-item={i.id} className="flex w-full items-center gap-3 px-3 py-2.5 text-start outline-none hover:bg-panel focus-visible:bg-panel focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                      <span aria-hidden="true" className={`flex size-5 shrink-0 items-center justify-center rounded-full border ${i.done ? "border-brand bg-brand text-brand-foreground" : "border-border"}`}>{i.done && <Check className="size-3 stroke-[2]" />}</span>
                      <span className="grid min-w-0 flex-1">
                        <span className={`text-[13px] font-medium ${i.done ? "text-muted-foreground line-through" : ""}`}>{i.title}<span className="sr-only">{i.done ? " (done)" : ""}</span></span>
                        <span className="text-xs text-muted-foreground">{i.hint}</span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section aria-label="Keyboard shortcuts" className="mb-6">
              <Eyebrow className="mb-2 block">Keyboard shortcuts</Eyebrow>
              <div className="flex flex-col gap-4">
                {SHORTCUTS.map((g) => (
                  <div key={g.group}>
                    <h3 className="mb-1 text-xs font-semibold text-foreground">{g.group}</h3>
                    {g.items.map(([k, label]) => (
                      <div key={label + k} className="flex min-h-7 items-center justify-between gap-3 border-b border-border/60 py-0.5 text-[13px] text-ink-2 last:border-0"><span>{label}</span><Keys keys={k} /></div>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          </div>
          <div className="flex shrink-0 flex-col gap-1 border-t px-3 py-3">
            <Row icon={<MessageCircleQuestion />} label="Need a hand? Ask the Compact assistant" onClick={() => { p.onOpenChange(false); askAssistant({ surface: "help" }) }} />
            <Row icon={<Sparkles />} label="What’s new" onClick={() => { p.onOpenChange(false); p.onWhatsNew() }} />
            <Row icon={<LifeBuoy />} label={`Contact support · ${SUPPORT_EMAIL}`} href={`mailto:${SUPPORT_EMAIL}`} />
          </div>
        </SheetContent>
      </Sheet>
      {sigOpen && <Suspense fallback={null}><SignatureDialog open={sigOpen} onOpenChange={setSigOpen} email={p.email} /></Suspense>}
      <Dialog open={labelOpen} onOpenChange={setLabelOpen}>
        <DialogContent className="max-w-sm gap-3 rounded-lg" aria-describedby="label-desc">
          <DialogTitle className="text-[15px] font-semibold">New label</DialogTitle>
          <DialogDescription id="label-desc" className="text-[13px] text-muted-foreground">Labels show in the mail nav. Apply one with L.</DialogDescription>
          <form onSubmit={(e) => { e.preventDefault(); void createLabel() }} className="grid gap-3">
            <Input value={labelName} onChange={(e) => setLabelName(e.target.value)} placeholder="Label name" aria-label="Label name" autoFocus />
            {labelErr && <p role="alert" className="text-xs text-destructive">{labelErr}</p>}
            <DialogFooter><Button type="button" variant="ghost" onClick={() => setLabelOpen(false)}>Cancel</Button><Button type="submit" disabled={busy || !labelName.trim()}>Create label</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Row({ icon, label, onClick, href }: { icon: ReactNode; label: string; onClick?: () => void; href?: string }) {
  const cls = "flex h-9 items-center gap-2.5 rounded-md px-2 text-[13px] text-ink-2 outline-none hover:bg-panel hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:stroke-[1.5]"
  return href ? <a href={href} className={cls}>{icon}{label}</a> : <button type="button" onClick={onClick} className={cls}>{icon}{label}</button>
}
