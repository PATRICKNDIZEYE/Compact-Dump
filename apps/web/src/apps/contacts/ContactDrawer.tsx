// New / edit contact: a 440px drawer (spec §8). Email first, then name, phone, company, job title and groups.
// A duplicate email warns with a link to the existing contact.
import { Plus, X } from "lucide-react"
import { useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { LabelChip } from "@/frame/bits"
import { groupNameError } from "./api"
import { EMAIL_RE, inputOf, lc, type Contact, type ContactInput } from "./model"

interface Props {
  contact: Contact | null
  /** Prefill for a new contact (e.g. opened from a mail sender). */
  seed?: Contact | null
  onAnother?: (another: boolean) => void
  all: Contact[]
  groups: string[]
  companies: string[]
  /** Throws a message to show on the form. */
  onSave: (input: ContactInput, id: string | null) => Promise<void>
  onOpenExisting: (c: Contact) => void
  onClose: () => void
}

const label = "text-[13px] font-medium"
const field = "h-8 pointer-coarse:h-11 pointer-coarse:text-base w-full rounded-md border bg-card px-2.5 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 aria-invalid:border-destructive"

export function ContactDrawer({ contact, seed, onAnother, all, groups, companies, onSave, onOpenExisting, onClose }: Props) {
  const base = contact || seed ? inputOf((contact ?? seed)!) : null
  const [first = "", ...rest] = (base?.name ?? "").split(" ")
  const [email, setEmail] = useState(base?.email ?? "")
  const [given, setGiven] = useState(first)
  const [family, setFamily] = useState(rest.join(" "))
  const [phone, setPhone] = useState(base?.phone ?? "")
  const [company, setCompany] = useState(base?.company ?? "")
  const [title, setTitle] = useState(base?.title ?? "")
  const [picked, setPicked] = useState<string[]>(base?.groups ?? [])
  const [newGroup, setNewGroup] = useState("")
  const [errors, setErrors] = useState<{ email?: string; name?: string; group?: string; form?: string }>({})
  const [busy, setBusy] = useState(false)
  const dup = email.trim() && EMAIL_RE.test(email.trim()) ? all.find((c) => c.id !== contact?.id && c.source === "book" && c.emails.some((e) => lc(e) === lc(email))) : undefined

  const submit = async (e: FormEvent, another = false) => {
    e.preventDefault()
    const errs: typeof errors = {}
    const mail = email.trim()
    if (mail && !EMAIL_RE.test(mail)) errs.email = "Enter a valid email address."
    const name = [given.trim(), family.trim()].filter(Boolean).join(" ")
    if (!name && !mail) errs.name = "Enter a name or an email address."
    setErrors(errs)
    if (Object.keys(errs).length) return
    setBusy(true)
    try {
      const extraEmails = (base?.emails ?? []).slice(1).filter((x) => lc(x) !== lc(mail))
      const extraPhones = (base?.phones ?? []).slice(1)
      const input: ContactInput = {
        name: name || mail, email: mail, phone: phone.trim(), company: company.trim(), title: title.trim(), notes: base?.notes ?? "",
        emails: [mail, ...extraEmails].filter(Boolean), phones: [phone.trim(), ...extraPhones].filter(Boolean), groups: picked, address: base?.address, website: base?.website,
      }
      onAnother?.(another)
      await onSave(input, contact?.id ?? null)
      if (another) { setEmail(""); setGiven(""); setFamily(""); setPhone(""); setCompany(""); setTitle(""); setPicked([]); document.getElementById("cf-email")?.focus() }
    } catch (x) { setErrors({ form: x instanceof Error ? x.message : "The contact wasn’t saved." }) } finally { setBusy(false) }
  }
  const addGroup = () => {
    const g = newGroup.trim().replace(/\s+/g, " ")
    if (!g) return
    const bad = groupNameError(g)
    if (bad) { setErrors((x) => ({ ...x, group: bad })); return }
    if (!picked.includes(g)) setPicked([...picked, g])
    setNewGroup(""); setErrors((x) => ({ ...x, group: undefined }))
  }

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:max-w-none data-[side=right]:sm:w-[440px] data-[side=right]:sm:max-w-[440px]" aria-describedby="cf-desc" data-contact-drawer>
        <SheetHeader className="h-[52px] shrink-0 justify-center border-b px-4 py-0">
          <SheetTitle className="text-[15px] font-semibold">{contact ? "Edit contact" : "New contact"}</SheetTitle>
          <SheetDescription id="cf-desc" className="sr-only">Contact details. Email, name, phone, company, job title and groups.</SheetDescription>
        </SheetHeader>
        <form className="contact-form flex min-h-0 flex-1 flex-col" onSubmit={(e) => void submit(e)} noValidate>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="cf-email" className={label}>Email</label>
              <input id="cf-email" type="email" autoFocus value={email} onChange={(e) => { setEmail(e.target.value); setErrors((x) => ({ ...x, email: undefined })) }} aria-invalid={errors.email ? true : undefined} aria-describedby="cf-email-error" placeholder="name@company.com" className={`${field} font-mono text-xs`} autoComplete="off" />
              {errors.email && <p id="cf-email-error" role="alert" className="text-xs text-destructive">{errors.email}</p>}
              {dup && <p role="status" className="text-xs text-ink-2">This email already belongs to <button type="button" className="font-medium text-brand underline" onClick={() => onOpenExisting(dup)}>{dup.name}</button>.</p>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cf-first" className={label}>First name</label>
                <input id="cf-first" value={given} onChange={(e) => { setGiven(e.target.value); setErrors((x) => ({ ...x, name: undefined })) }} aria-invalid={errors.name ? true : undefined} aria-describedby="cf-name-error" className={field} autoComplete="off" />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cf-last" className={label}>Last name</label>
                <input id="cf-last" value={family} onChange={(e) => setFamily(e.target.value)} className={field} autoComplete="off" />
              </div>
              {errors.name && <p id="cf-name-error" role="alert" className="col-span-2 -mt-1.5 text-xs text-destructive">{errors.name}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="cf-phone" className={label}>Phone</label>
              <input id="cf-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={`${field} font-mono text-xs`} autoComplete="off" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cf-company" className={label}>Company</label>
                <input id="cf-company" list="cf-companies" value={company} onChange={(e) => setCompany(e.target.value)} className={field} autoComplete="off" />
                <datalist id="cf-companies">{companies.map((c) => <option key={c} value={c} />)}</datalist>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="cf-title" className={label}>Job title</label>
                <input id="cf-title" value={title} onChange={(e) => setTitle(e.target.value)} className={field} autoComplete="off" />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className={label} id="cf-groups-l">Groups</span>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-labelledby="cf-groups-l">
                {[...new Set([...groups, ...picked])].map((g) => {
                  const on = picked.includes(g)
                  return (
                    <button key={g} type="button" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== g) : [...picked, g])}
                      className={`inline-flex h-6 items-center gap-1 rounded-md border px-1.5 text-xs pointer-coarse:h-11 pointer-coarse:px-3 pointer-coarse:text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "border-brand bg-brand-tint text-brand" : "bg-panel text-ink-2 hover:bg-panel-2"}`}>
                      {on ? <X className="size-3" aria-hidden="true" /> : <Plus className="size-3" aria-hidden="true" />}{g}
                    </button>
                  )
                })}
                <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} aria-label="New group" placeholder="New group" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addGroup() } }} onBlur={addGroup}
                  className="h-6 w-24 pointer-coarse:h-11 pointer-coarse:w-32 pointer-coarse:text-base rounded-md border border-dashed bg-transparent px-1.5 text-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30" />
              </div>
              {errors.group && <p role="alert" className="text-xs text-destructive">{errors.group}</p>}
              {picked.length > 0 && <div className="sr-only">{picked.map((g) => <LabelChip key={g} name={g} />)}</div>}
            </div>
            {errors.form && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">{errors.form}</p>}
          </div>
          <SheetFooter className="shrink-0 flex-row flex-wrap items-center gap-2 border-t p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button type="submit" disabled={busy} className="pointer-coarse:h-11 pointer-coarse:px-5">{contact ? "Save" : "Create"}</Button>
            {!contact && <Button type="button" variant="outline" disabled={busy} className="pointer-coarse:h-11" onClick={(e) => void submit(e as unknown as FormEvent, true)}>Create and add another</Button>}
            <Button type="button" variant="ghost" className="ms-auto pointer-coarse:h-11" onClick={onClose}>Cancel</Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
