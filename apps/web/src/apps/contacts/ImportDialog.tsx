// Import wizard (spec §8): choose a file, map columns (CSV), review, import. CSV and vCard.
import { FileUp, Loader2 } from "lucide-react"
import { useMemo, useRef, useState, type DragEvent } from "react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { EMAIL_RE, guessMapping, IMPORT_FIELDS, lc, parseCsv, parseVcf, rowsToInputs, type Contact, type ContactInput, type ImportField, type ImportRow } from "./model"
import { message } from "./ui"

interface Props {
  existing: Contact[]
  onImport: (inputs: ContactInput[], onProgress: (n: number) => void) => Promise<{ created: number; errors: string[] }>
  onClose: () => void
}

type Step = "pick" | "map" | "review" | "done"
const MAX_BYTES = 10_000_000

export function ImportDialog({ existing, onImport, onClose }: Props) {
  const [step, setStep] = useState<Step>("pick")
  const [fileName, setFileName] = useState("")
  const [table, setTable] = useState<string[][]>([])
  const [vcf, setVcf] = useState<ImportRow[] | null>(null)
  const [mapping, setMapping] = useState<ImportField[]>([])
  const [error, setError] = useState<string | null>(null)
  const [skipDups, setSkipDups] = useState(true)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{ created: number; errors: string[] } | null>(null)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const known = useMemo(() => new Set(existing.filter((c) => c.source === "book").flatMap((c) => c.emails.map(lc))), [existing])
  const parsed: ImportRow[] = useMemo(() => vcf ?? (table.length > 1 ? rowsToInputs(table.slice(1), mapping) : []), [vcf, table, mapping])
  const valid = parsed.filter((r) => !r.error)
  const isDup = (r: ImportRow) => (r.input.emails ?? []).some((e) => known.has(lc(e)))
  const dups = valid.filter(isDup)
  const toImport = valid.filter((r) => !(skipDups && isDup(r)))
  const invalid = parsed.filter((r) => r.error)

  const load = async (f: File | undefined) => {
    if (!f) return
    setError(null)
    if (f.size > MAX_BYTES) { setError("That file is over 10 MB. Split it and import the parts."); return }
    const text = await f.text()
    setFileName(f.name)
    if (/\.vcf$/i.test(f.name) || /^BEGIN:VCARD/im.test(text.slice(0, 2000))) {
      const rows = parseVcf(text)
      if (!rows.length) { setError("No contacts found in that vCard file."); return }
      setVcf(rows); setTable([]); setStep("review")
    } else {
      const rows = parseCsv(text)
      if (rows.length < 2) { setError("That file has no rows. A CSV needs a header row and at least one contact."); return }
      setVcf(null); setTable(rows); setMapping(guessMapping(rows[0]!)); setStep("map")
    }
  }
  const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void load(e.dataTransfer.files[0]) }
  const hasKey = mapping.some((m) => m === "name" || m === "firstName" || m === "lastName" || m === "email")

  const run = async () => {
    setBusy(true); setProgress(0)
    try {
      const r = await onImport(toImport.map((x) => x.input), setProgress)
      setResult(r); setStep("done")
    } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
      <DialogContent className="flex max-h-[min(720px,calc(100dvh-48px))] w-[720px] max-w-[calc(100vw-32px)] flex-col gap-0 p-0 sm:max-w-[720px]" data-import>
        <DialogHeader className="shrink-0 border-b px-5 py-4">
          <DialogTitle className="text-[15px] font-semibold">Import contacts</DialogTitle>
          <DialogDescription className="text-[13px]">
            {step === "pick" ? "Choose a CSV or vCard file." : step === "map" ? `Match the columns in ${fileName} to contact fields.` : step === "review" ? `Review ${fileName} before importing.` : "Import finished."}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {step === "pick" && (
            <div onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}
              className={cn("flex h-48 flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed text-center", over ? "border-brand bg-brand-tint" : "bg-panel")}>
              <FileUp className="size-6 stroke-[1.5] text-muted-foreground" aria-hidden="true" />
              <p className="text-[13px] text-ink-2">Drop a .csv or .vcf file here</p>
              <Button variant="outline" size="sm" onClick={() => input.current?.click()} className="pointer-coarse:h-11">Choose file</Button>
              <input ref={input} type="file" accept=".csv,.vcf,.txt,text/csv,text/vcard,text/x-vcard" hidden aria-label="Contacts file" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = "" }} />
            </div>
          )}
          {step === "map" && (
            <>
              <table className="w-full text-[13px]" aria-label="Column mapping">
                <thead><tr className="h-8 border-b text-start text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"><th className="text-start">Column in file</th><th className="text-start">Example</th><th className="w-[200px] text-start">Import as</th></tr></thead>
                <tbody>
                  {table[0]!.map((h, i) => (
                    <tr key={i} className="h-10 border-b border-border/60">
                      <td className="max-w-[200px] truncate pe-3 font-medium">{h || `Column ${i + 1}`}</td>
                      <td className="max-w-[240px] truncate pe-3 text-muted-foreground">{table.slice(1, 4).map((r) => r[i]).filter(Boolean).join(", ") || "—"}</td>
                      <td>
                        <Select value={mapping[i] ?? "skip"} onValueChange={(v) => setMapping(mapping.map((m, j) => (j === i ? (v as ImportField) : v !== "skip" && m === v ? "skip" : m)))}>
                          <SelectTrigger size="sm" aria-label={`Import ${h || `column ${i + 1}`} as`} className="h-7 w-[180px] text-[13px]"><SelectValue /></SelectTrigger>
                          <SelectContent>{IMPORT_FIELDS.map((f) => <SelectItem key={f.id} value={f.id}>{f.label}</SelectItem>)}</SelectContent>
                        </Select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!hasKey && <p role="alert" className="mt-3 text-[13px] text-destructive">Map at least a name or an email column.</p>}
            </>
          )}
          {step === "review" && (
            <div className="flex flex-col gap-4">
              <dl className="grid grid-cols-3 gap-3 text-[13px]" aria-label="Import summary">
                <div className="rounded-md border p-3"><dt className="text-muted-foreground">Ready to import</dt><dd className="mt-1 font-mono text-xl" data-import-ready>{toImport.length}</dd></div>
                <div className="rounded-md border p-3"><dt className="text-muted-foreground">Already in your contacts</dt><dd className="mt-1 font-mono text-xl">{dups.length}</dd></div>
                <div className="rounded-md border p-3"><dt className="text-muted-foreground">Rows with problems</dt><dd className="mt-1 font-mono text-xl">{invalid.length}</dd></div>
              </dl>
              {dups.length > 0 && (
                <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={skipDups} onChange={(e) => setSkipDups(e.target.checked)} className="size-4 accent-[var(--brand)]" />Skip the {dups.length} that share an email with an existing contact</label>
              )}
              <table className="w-full text-[13px]" aria-label="Preview">
                <thead><tr className="h-8 border-b text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase"><th className="text-start">Name</th><th className="text-start">Email</th><th className="text-start">Company</th><th className="text-start">Phone</th></tr></thead>
                <tbody>
                  {toImport.slice(0, 5).map((r) => (
                    <tr key={r.row} className="h-9 border-b border-border/60"><td className="max-w-[180px] truncate pe-2 font-medium">{r.input.name}</td><td className="max-w-[200px] truncate pe-2 font-mono text-xs">{r.input.email}</td><td className="max-w-[140px] truncate pe-2">{r.input.company}</td><td className="font-mono text-xs">{r.input.phone}</td></tr>
                  ))}
                </tbody>
              </table>
              {toImport.length > 5 && <p className="-mt-2 text-xs text-muted-foreground">and {toImport.length - 5} more</p>}
              {invalid.length > 0 && (
                <div className="rounded-md border bg-panel p-3 text-[13px]">
                  <p className="font-medium">These rows will be skipped</p>
                  <ul className="mt-1 text-muted-foreground">{invalid.slice(0, 5).map((r) => <li key={r.row}>Row {r.row}: {r.error}</li>)}{invalid.length > 5 && <li>and {invalid.length - 5} more</li>}</ul>
                </div>
              )}
            </div>
          )}
          {step === "done" && result && (
            <div className="flex flex-col gap-2 py-6 text-center" role="status">
              <p className="text-lg font-medium" data-import-done>Imported {result.created} {result.created === 1 ? "contact" : "contacts"}</p>
              <p className="text-[13px] text-muted-foreground">{dups.length && skipDups ? `${dups.length} skipped as already in your contacts. ` : ""}{invalid.length ? `${invalid.length} rows had problems. ` : ""}{result.errors.length ? `${result.errors.length} couldn’t be saved.` : ""}</p>
              {result.errors.slice(0, 3).map((e, i) => <p key={i} className="text-xs text-destructive">{e}</p>)}
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-[13px] text-destructive">{error}</p>}
        </div>
        <DialogFooter className="shrink-0 border-t px-5 py-3 sm:justify-between">
          <span className="self-center text-xs text-muted-foreground">{busy ? `Importing ${progress} of ${toImport.length}…` : ""}</span>
          <div className="flex gap-2">
            {step === "done" ? <Button onClick={onClose} className="pointer-coarse:h-11">Done</Button> : <>
              <Button variant="ghost" onClick={onClose} disabled={busy} className="pointer-coarse:h-11">Cancel</Button>
              {step === "review" && !vcf && <Button variant="outline" onClick={() => setStep("map")} disabled={busy} className="pointer-coarse:h-11">Back</Button>}
              {step === "map" && <Button onClick={() => setStep("review")} disabled={!hasKey} className="pointer-coarse:h-11">Review</Button>}
              {step === "review" && <Button onClick={() => void run()} disabled={busy || !toImport.length} className="pointer-coarse:h-11">{busy && <Loader2 className="animate-spin" />}Import {toImport.length} {toImport.length === 1 ? "contact" : "contacts"}</Button>}
            </>}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
export { EMAIL_RE }
