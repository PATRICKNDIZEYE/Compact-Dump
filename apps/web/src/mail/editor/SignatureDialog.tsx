// "Edit signature": per-identity rich signature stored on the JMAP Identity (htmlSignature + textSignature).
import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog"
import { Eyebrow } from "@/frame/bits"
import { useClient } from "@/mail/editor/client"
import { RichEditor, type RichEditorHandle } from "@/mail/editor/RichEditor"
import { loadIdentities, saveSignature, signatureHtml, type SigIdentity } from "@/mail/editor/signatures"

export function SignatureDialog({ open, onOpenChange, email, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; email?: string; onSaved?: () => void }) {
  const client = useClient()
  const [list, setList] = useState<SigIdentity[] | null>(null)
  const [id, setId] = useState<string>("")
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const ed = useRef<RichEditorHandle>(null)

  useEffect(() => {
    if (!open || !client) return
    setList(null); setErr(null)
    loadIdentities(client).then((l) => { setList(l); setId((l.find((i) => i.email.toLowerCase() === email?.toLowerCase()) ?? l[0])?.id ?? "") }).catch(() => { setList([]); setErr("Couldn’t load your sending addresses.") })
  }, [open, client, email])

  const cur = list?.find((i) => i.id === id)
  const save = async () => {
    if (!client || !cur) return
    setBusy(true); setErr(null)
    try { await saveSignature(client, cur.id, ed.current?.getHtml() ?? ""); onSaved?.(); onOpenChange(false) }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn’t save the signature.") }
    finally { setBusy(false) }
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[560px] gap-0 rounded-lg p-0 sm:max-w-[560px]" aria-describedby="sig-desc">
        <div className="border-b px-5 py-4">
          <DialogTitle className="text-[15px] font-semibold">Signature</DialogTitle>
          <DialogDescription id="sig-desc" className="text-[13px] text-muted-foreground">Added to new messages, replies and forwards from this address.</DialogDescription>
        </div>
        <div className="flex flex-col gap-3 p-5">
          {list && list.length > 1 && (
            <label className="grid gap-1"><Eyebrow>Address</Eyebrow>
              <select value={id} onChange={(e) => setId(e.target.value)} aria-label="Address" className="h-9 rounded-md border bg-background px-2 text-[13px]">
                {list.map((i) => <option key={i.id} value={i.id}>{i.name ? `${i.name} <${i.email}>` : i.email}</option>)}
              </select>
            </label>
          )}
          {list && list.length === 1 && <p className="text-[13px] text-muted-foreground">{cur?.email}</p>}
          {cur ? (
            <div className="flex h-48 flex-col overflow-hidden rounded-md border bg-card" key={cur.id}>
              <RichEditor ref={ed} minimal initialHtml={signatureHtml(cur)} placeholder="Your name, role, links…" ariaLabel="Signature" uploadImage={() => Promise.reject(new Error("Images aren’t supported in signatures."))} vars={() => ({})} />
            </div>
          ) : list === null ? <p className="text-[13px] text-muted-foreground">Loading…</p> : <p className="text-[13px] text-muted-foreground">No sending address found.</p>}
          {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
        </div>
        <DialogFooter className="border-t px-5 py-3">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" onClick={() => void save()} disabled={busy || !cur}>Save signature</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
