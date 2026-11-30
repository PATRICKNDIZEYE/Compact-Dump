// Step one of the wizard: type the domain. The server creates it in Stalwart, makes the DKIM keys and picks the records.
import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { errText } from "../ui"
import { domains } from "./api"

/** What people paste: a URL, an address, capitals, a trailing dot. */
export function cleanDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/^.*@/, "").split(/[/?#\s]/)[0]!.replace(/\.$/, "")
}

export function AddDomainDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (domain: string) => void }) {
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const domain = cleanDomain(value)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try { const r = await domains.add(domain); onAdded(r.domain) } catch (x) { setError(errText(x)); setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md" data-add-domain>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Add a domain</DialogTitle>
            <DialogDescription>Use your own domain for email addresses. We set up the mail server side now, then show you the DNS records to publish and check them for you.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="ad-domain">Domain name</FieldLabel>
            <Input id="ad-domain" autoFocus spellCheck={false} autoComplete="off" autoCapitalize="off" value={value} onChange={(e) => setValue(e.target.value)} placeholder="yourcompany.com" required />
            {domain && domain !== value.trim() && <FieldDescription>We’ll use <b className="font-medium">{domain}</b>.</FieldDescription>}
          </Field>
          {error && <FieldError role="alert">{error}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !domain.includes(".")}>{busy ? "Setting up…" : "Add domain"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
