// The cookie choice: a flat card in the bottom-left on desktop and a bottom sheet on phones, never a wall.
// "Necessary only", "Accept all" and "Customise" carry equal weight (no dark patterns). It opens by itself on
// the first visit to a public page, and again from any "Cookie settings" link.
import { useEffect, useId, useRef, useState } from "react"
import { ChevronDown, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { CONSENT_CHANGED, OPEN_COOKIE_SETTINGS, STORAGE_INVENTORY, pushConsent, readConsent, saveConsent } from "./consent"

export function CookieConsent({ autoOpen, signedIn }: { autoOpen: boolean; signedIn: boolean }) {
  const [open, setOpen] = useState(() => autoOpen && !readConsent())
  const [view, setView] = useState<"banner" | "customise">("banner")
  const [prefs, setPrefs] = useState(() => readConsent()?.preferences ?? false)
  const [details, setDetails] = useState(false)
  const [fromLink, setFromLink] = useState(false)
  const ref = useRef<HTMLElement>(null)
  const fromLinkRef = useRef(false)
  fromLinkRef.current = fromLink
  const titleId = useId()

  // Opens by itself on public pages; signing in without answering puts it away until the next public visit.
  useEffect(() => {
    if (autoOpen && !readConsent()) setOpen(true)
    if (!autoOpen) setOpen((o) => (o && !fromLinkRef.current ? false : o))
  }, [autoOpen])
  useEffect(() => {
    const show = () => { const c = readConsent(); setPrefs(c?.preferences ?? false); setView("customise"); setFromLink(true); setOpen(true) }
    const changed = () => { if (readConsent()) setOpen(false) }
    window.addEventListener(OPEN_COOKIE_SETTINGS, show)
    window.addEventListener(CONSENT_CHANGED, changed)
    return () => { window.removeEventListener(OPEN_COOKIE_SETTINGS, show); window.removeEventListener(CONSENT_CHANGED, changed) }
  }, [])
  // Opened on purpose (a "Cookie settings" link): take the person there. Opened on arrival: leave focus alone.
  useEffect(() => { if (open && fromLink) ref.current?.focus() }, [open, fromLink])
  useEffect(() => {
    const el = document.documentElement
    if (open) el.dataset.consentOpen = "1"; else delete el.dataset.consentOpen
    return () => { delete el.dataset.consentOpen }
  }, [open])

  if (!open) return null
  const choose = (preferences: boolean) => {
    const c = saveConsent(preferences)
    if (signedIn) void pushConsent(c)
    setOpen(false); setFromLink(false); setView("banner")
  }
  const canClose = Boolean(readConsent())

  return (
    <section ref={ref} tabIndex={-1} aria-labelledby={titleId} data-cookie-consent={view}
      onKeyDown={(e) => { if (e.key === "Escape" && canClose) { setOpen(false); setFromLink(false) } }}
      className={cn(
        "fixed inset-x-0 bottom-0 z-[70] flex max-h-[85svh] flex-col overflow-y-auto border-t bg-card text-card-foreground outline-none",
        "lg:inset-x-auto lg:start-5 lg:bottom-5 lg:w-[420px] lg:rounded-lg lg:border",
        "animate-in fade-in slide-in-from-bottom-3 duration-300 motion-reduce:animate-none print:hidden")}>
      <div className="flex flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <div className="flex flex-1 flex-col gap-1">
            <p className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">Cookies</p>
            <h2 id={titleId} className="text-[15px] font-medium tracking-[-0.01em]">{view === "banner" ? "Your choice, kept simple" : "Cookie settings"}</h2>
          </div>
          {canClose && (
            <Button variant="ghost" size="icon-sm" className="-me-1.5 -mt-1 text-muted-foreground" aria-label="Close cookie settings" onClick={() => { setOpen(false); setFromLink(false) }}><X /></Button>
          )}
        </div>

        {view === "banner" ? (
          <p className="text-[13px] leading-5 text-muted-foreground">
            Compact uses a few strictly necessary cookies to keep you signed in and secure. With your OK, we also remember choices like light or dark mode on this device. No analytics, no ads, no third-party trackers. <a href="/legal/cookies" className="text-brand underline underline-offset-4">Cookie Policy</a>
          </p>
        ) : (
          <div className="flex flex-col divide-y rounded-md border" data-consent-categories>
            <Category id="necessary" title="Strictly necessary" status="Always on" checked disabled
              text="Keep you signed in (fllare_session), protect single sign-on (fllare_sso, only while signing in), let you resume signup, and remember this choice. Compact can’t work without them." />
            <Category id="preferences" title="Preferences" checked={prefs} onChange={setPrefs}
              text="Remember light or dark mode, layout, calendar view and help prompts you closed on this device. Off: everything still works, and Compact forgets these when you close the tab." />
            <Category id="analytics" title="Analytics" status="Not used" checked={false} disabled
              text="We don’t use analytics cookies today, and no advertising or third-party trackers. If that ever changes, we’ll ask you first." />
            <div className="px-3 py-2.5">
              <button type="button" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" aria-expanded={details} onClick={() => setDetails((d) => !d)} data-consent-details-toggle>
                <ChevronDown className={cn("size-3.5 transition-transform", details && "rotate-180")} aria-hidden="true" />{details ? "Hide" : "Show"} every cookie and storage item
              </button>
              {details && (
                <ul className="mt-2 flex flex-col gap-2 text-xs" data-consent-inventory>
                  {STORAGE_INVENTORY.map((s) => (
                    <li key={s.name} className="flex flex-col gap-0.5">
                      <span className="font-mono break-all">{s.name}</span>
                      <span className="text-muted-foreground">{s.kind} · {s.category === "necessary" ? "Strictly necessary" : "Preferences"} · {s.lifetime}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        <div className={cn("grid gap-2", view === "banner" ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 sm:grid-cols-2")}>
          {view === "banner" ? (
            <>
              <Button variant="outline" className="h-9" onClick={() => choose(false)} data-consent="necessary">Necessary only</Button>
              <Button variant="outline" className="h-9" onClick={() => choose(true)} data-consent="all">Accept all</Button>
              <Button variant="outline" className="h-9" onClick={() => setView("customise")} data-consent="customise">Customise</Button>
            </>
          ) : (
            <>
              <Button variant="outline" className="h-9" onClick={() => choose(prefs)} data-consent="save">Save choices</Button>
              <Button variant="outline" className="h-9" onClick={() => choose(true)} data-consent="all">Accept all</Button>
            </>
          )}
        </div>
      </div>
    </section>
  )
}

function Category({ id, title, text, status, checked, disabled, onChange }: {
  id: string; title: string; text: string; status?: string; checked: boolean; disabled?: boolean; onChange?: (v: boolean) => void
}) {
  const label = `consent-${id}`
  return (
    <div className="flex items-start gap-3 px-3 py-3" data-consent-category={id}>
      <div className="flex flex-1 flex-col gap-1">
        <label htmlFor={label} className="flex items-center gap-2 text-[13px] font-medium">
          {title}{status && <span className="rounded-sm border px-1.5 py-px font-mono text-[10px] tracking-[0.06em] text-muted-foreground uppercase">{status}</span>}
        </label>
        <p className="text-xs leading-[1.125rem] text-muted-foreground" id={`${label}-text`}>{text}</p>
      </div>
      <Switch id={label} checked={checked} disabled={disabled} onCheckedChange={onChange} aria-describedby={`${label}-text`} className="mt-0.5" />
    </div>
  )
}
