// "Send these steps to my IT person": a real email from the admin's own address with every record.
import { Mail } from "lucide-react"
import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { errText } from "../ui"
import { domains } from "./api"

export function SendStepsDialog({ domain, me, onClose, onSent }: { domain: string; me: string; onClose: () => void; onSent: (to: string[]) => void }) {
  const [to, setTo] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const list = to.split(/[,\s;]+/).map((s) => s.trim()).filter(Boolean)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError(null)
    try { const r = await domains.sendSteps(domain, list, note.trim()); onSent(r.sentTo) } catch (x) { setError(errText(x)); setBusy(false) }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg" data-send-steps>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Send these steps to your IT person</DialogTitle>
            <DialogDescription>An email from {me} with every DNS record for {domain}, the order to do things in, and what not to touch yet. You keep a copy in Sent.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="ss-to">Their email address</FieldLabel>
            <Input id="ss-to" type="text" inputMode="email" autoFocus autoComplete="off" value={to} onChange={(e) => setTo(e.target.value)} placeholder="it@yourcompany.com" required />
            <FieldDescription>Up to three addresses, separated by commas.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="ss-note">Note (optional)</FieldLabel>
            <Textarea id="ss-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} placeholder="Please add these before Friday." />
          </Field>
          {error && <FieldError role="alert">{error}</FieldError>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || list.length === 0}><Mail /> {busy ? "Sending…" : "Send email"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
