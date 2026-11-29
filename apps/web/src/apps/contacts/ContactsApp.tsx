import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react"
import { ArrowLeft, Building2, Check, Copy, Loader2, Mail, Menu, Pencil, Phone, Plus, Search, Trash2, UserRound, Users, X } from "lucide-react"

import { cn } from "@/lib/utils"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { JmapClient } from "@/jmap"
import { initials } from "@/util"
import {
  createContact, deleteContact, listContacts, listDirectory, mergeContacts, updateContact,
  type Contact, type ContactInput,
} from "./api"

export interface AppProps {
  client: JmapClient
  showMenu?: boolean
  onMenu?: () => void
  onCompose?: (to: string) => void
  notify?: (text: string) => void
}

type Filter = "all" | "book" | "directory"

const PHONE_QUERY = "(max-width: 767px)"
function useIsPhone() {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(PHONE_QUERY); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb) },
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  )
}

const letterOf = (name: string) => {
  const c = name.normalize("NFD").replace(/[̀-ͯ]/g, "").charAt(0).toUpperCase()
  return /[A-Z]/.test(c) ? c : "#"
}
const subtitle = (c: Contact) => c.emails[0] || c.company || c.phones[0] || ""
const roleLine = (c: Contact) => [c.title, c.company].filter(Boolean).join(" · ")
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function ContactsApp({ client, showMenu, onMenu, onCompose, notify }: AppProps) {
  const [book, setBook] = useState<Contact[] | null>(null)
  const [directory, setDirectory] = useState<Contact[]>([])
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter>("all")
  const [query, setQuery] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState<Contact | "new" | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<Contact | null>(null)
  const [deleting, setDeleting] = useState(false)
  const isPhone = useIsPhone()
  const searchRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setError(null)
    const [b, d] = await Promise.allSettled([listContacts(client), listDirectory()])
    if (b.status === "rejected") { setError(message(b.reason)); setBook(null); return }
    setBook(b.value)
    setDirectory(d.status === "fulfilled" ? d.value : [])
  }, [client])

  useEffect(() => { void load() }, [load])

  const all = useMemo(
    () => mergeContacts(book ?? [], directory).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" })),
    [book, directory],
  )
  const inSegment = useMemo(() => all.filter((c) => filter === "all" || c.source === filter), [all, filter])
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return inSegment
    return inSegment.filter((c) => [c.name, c.company, ...c.emails].some((v) => v.toLowerCase().includes(q)))
  }, [inSegment, query])
  const groups = useMemo(() => {
    const out: { letter: string; items: Contact[] }[] = []
    for (const c of visible) {
      const l = letterOf(c.name)
      const last = out[out.length - 1]
      if (last?.letter === l) last.items.push(c)
      else out.push({ letter: l, items: [c] })
    }
    return out.sort((a, b) => (a.letter === "#" ? 1 : b.letter === "#" ? -1 : 0))
  }, [visible])

  const selected = all.find((c) => c.id === selectedId) ?? null
  useEffect(() => { if (book && selectedId && !selected) setSelectedId(null) }, [book, selectedId, selected])

  const save = async (input: ContactInput) => {
    if (editing === "new") {
      const id = await createContact(client, input)
      await load()
      setSelectedId(id)
      notify?.(`${input.name.trim()} added`)
    } else if (editing) {
      await updateContact(client, editing.id, input)
      await load()
      notify?.("Contact updated")
    }
    setEditing(null)
  }

  const remove = async () => {
    if (!confirmDelete) return
    setDeleting(true)
    try {
      await deleteContact(client, confirmDelete.id)
      notify?.(`${confirmDelete.name} deleted`)
      setSelectedId(null)
      setConfirmDelete(null)
      await load()
    } catch (e) {
      notify?.(`Couldn’t delete: ${message(e)}`)
    } finally {
      setDeleting(false)
    }
  }

  const showList = !isPhone || !selected
  const showDetail = !isPhone || !!selected
  const emptyBook = !!book && all.length === 0

  return (
    <div className="flex h-full min-h-0" aria-label="Contacts">
      {showList && (
        <section className={cn("flex h-full min-h-0 flex-col", isPhone ? "w-full" : "w-[360px] shrink-0 border-e")} aria-label="Contact list">
          <div className="flex h-[52px] items-center gap-2 px-4">
            {showMenu && <Button variant="ghost" size="icon" className="-ms-2" onClick={onMenu} aria-label="Open menu"><Menu /></Button>}
            <h1 className="text-xl font-medium tracking-[-0.02em]">Contacts</h1>
            {book && <span className="text-sm text-muted-foreground tabular-nums" aria-label={`${inSegment.length} contacts`}>{inSegment.length}</span>}
            <Button size="sm" className="ms-auto" onClick={() => setEditing("new")}><Plus />New contact</Button>
          </div>
          <Separator />
          <div className="flex flex-col gap-3 p-4">
            <div className="relative" role="search">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery("") } }}
                placeholder="Search name, email or company"
                aria-label="Search contacts"
                className="ps-8 pe-9 [&::-webkit-search-cancel-button]:hidden"
              />
              {query && (
                <Button variant="ghost" size="icon-xs" className="absolute end-1.5 top-1/2 -translate-y-1/2" onClick={() => { setQuery(""); searchRef.current?.focus() }} aria-label="Clear search"><X /></Button>
              )}
            </div>
            <ToggleGroup type="single" variant="outline" size="sm" spacing={0} className="w-full" value={filter} onValueChange={(v) => v && setFilter(v as Filter)} aria-label="Show contacts from">
              <ToggleGroupItem value="all" className="flex-1">All</ToggleGroupItem>
              <ToggleGroupItem value="book" className="flex-1">My contacts</ToggleGroupItem>
              <ToggleGroupItem value="directory" className="flex-1">Organisation</ToggleGroupItem>
            </ToggleGroup>
          </div>
          <Separator />
          <div className="min-h-0 flex-1 overflow-y-auto">
            {error && (
              <div className="flex flex-col items-center gap-2 p-10 text-center text-sm">
                <p className="font-medium">Couldn’t load contacts</p>
                <p className="text-muted-foreground">{error}</p>
                <Button variant="outline" size="sm" onClick={() => { setBook(null); void load() }}>Try again</Button>
              </div>
            )}
            {!error && !book && <ListSkeleton />}
            {!error && book && emptyBook && (
              <div className="flex flex-col items-center gap-3 px-8 py-14 text-center text-sm">
                <div className="flex size-10 items-center justify-center rounded-full border"><Users className="size-4 text-muted-foreground" aria-hidden="true" /></div>
                <div className="grid gap-1">
                  <p className="font-medium">No contacts yet</p>
                  <p className="text-muted-foreground">Save the people you work with to reach them in one click.</p>
                </div>
                <Button size="sm" onClick={() => setEditing("new")}><Plus />New contact</Button>
              </div>
            )}
            {!error && book && !emptyBook && visible.length === 0 && (
              <div className="flex flex-col items-center gap-3 px-8 py-14 text-center text-sm">
                <div className="grid gap-1">
                  <p className="font-medium">{query ? "No results" : filter === "book" ? "No saved contacts" : "No one here yet"}</p>
                  <p className="text-muted-foreground">
                    {query ? `Nothing matches “${query.trim()}”.` : filter === "book" ? "People you save appear here." : "Colleagues on your domain appear here."}
                  </p>
                </div>
                {query ? (
                  <Button variant="outline" size="sm" onClick={() => setQuery("")}>Clear search</Button>
                ) : filter === "book" && (
                  <Button size="sm" onClick={() => setEditing("new")}><Plus />New contact</Button>
                )}
              </div>
            )}
            {!error && groups.map((g) => (
              <section key={g.letter} aria-labelledby={`contacts-letter-${g.letter}`}>
                <h2 id={`contacts-letter-${g.letter}`} className="sticky top-0 z-10 bg-background px-4 py-1.5 text-xs font-medium text-muted-foreground">
                  {g.letter}
                </h2>
                <ul className="flex flex-col p-1.5">
                  {g.items.map((c) => {
                    const active = c.id === selectedId
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          data-contact-row={c.id}
                          aria-current={active ? "true" : undefined}
                          onClick={() => setSelectedId(c.id)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-start transition-colors outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50",
                            active && "bg-muted hover:bg-muted",
                          )}
                        >
                          <Avatar><AvatarFallback className="text-xs font-medium">{initials(c.name)}</AvatarFallback></Avatar>
                          <span className="grid min-w-0 flex-1 leading-tight">
                            <span className="truncate text-sm font-medium">{c.name}</span>
                            {subtitle(c) && <span className="truncate text-xs text-muted-foreground">{subtitle(c)}</span>}
                          </span>
                          {c.source === "directory" && (
                            <>
                              <Building2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                              <span className="sr-only">From your organisation</span>
                            </>
                          )}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        </section>
      )}
      {showDetail && (
        <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col" aria-label="Contact details">
          <div className="flex h-[52px] items-center gap-2 px-4">
            {isPhone && selected && (
              <Button variant="ghost" size="icon" className="-ms-2" onClick={() => setSelectedId(null)} aria-label="Back to contacts"><ArrowLeft /></Button>
            )}
            {selected && (
              <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                {selected.source === "book" ? <UserRound className="size-4" aria-hidden="true" /> : <Building2 className="size-4" aria-hidden="true" />}
                {selected.source === "book" ? "My contacts" : "Organisation"}
              </span>
            )}
          </div>
          <Separator />
          {selected ? (
            <ContactDetail
              key={selected.id}
              contact={selected}
              onEmail={onCompose ? (e) => onCompose(e) : undefined}
              onCopied={() => notify?.("Email copied")}
              onEdit={() => setEditing(selected)}
              onDelete={() => setConfirmDelete(selected)}
            />
          ) : !book && !error ? (
            <DetailSkeleton />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
              <div className="flex size-10 items-center justify-center rounded-full border"><UserRound className="size-4 text-muted-foreground" aria-hidden="true" /></div>
              <p className="text-sm font-medium">No contact selected</p>
              <p className="text-sm text-muted-foreground">Choose someone from the list to see their details.</p>
            </div>
          )}
        </section>
      )}

      <ContactDialog
        open={editing !== null}
        contact={editing === "new" ? null : editing}
        onOpenChange={(o) => { if (!o) setEditing(null) }}
        onSave={save}
      />

      <AlertDialog open={confirmDelete !== null} onOpenChange={(o) => { if (!o && !deleting) setConfirmDelete(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {confirmDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>This removes the contact from your address book. Mail you’ve exchanged isn’t affected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={deleting} onClick={(e) => { e.preventDefault(); void remove() }}>
              {deleting && <Loader2 className="animate-spin" />}Delete contact
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-1 p-1.5" aria-label="Loading contacts">
      <Skeleton className="mx-2.5 my-2 h-3 w-4" />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <div key={i} className="flex items-center gap-3 px-2.5 py-2">
          <Skeleton className="size-8 rounded-full" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-3.5" style={{ width: `${40 + ((i * 17) % 35)}%` }} />
            <Skeleton className="h-3" style={{ width: `${55 + ((i * 11) % 30)}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

function DetailSkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-8" aria-hidden="true">
      <div className="flex items-center gap-4">
        <Skeleton className="size-16 rounded-full" />
        <div className="grid flex-1 gap-2"><Skeleton className="h-6 w-48" /><Skeleton className="h-4 w-32" /></div>
      </div>
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-40 w-full rounded-lg" />
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 px-4 py-3 sm:grid-cols-[8rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  )
}

function ContactDetail({ contact: c, onEmail, onCopied, onEdit, onDelete }: {
  contact: Contact
  onEmail?: (email: string) => void
  onCopied: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const [copied, setCopied] = useState(false)
  const email = c.emails[0]
  const editable = c.source === "book"
  const role = roleLine(c)
  const hasDetails = c.emails.length > 0 || c.phones.length > 0 || !!c.company || !!c.title

  const copy = async () => {
    if (!email) return
    try { await navigator.clipboard.writeText(email) } catch { return }
    setCopied(true)
    onCopied()
    window.setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-6 py-8">
        <header className="flex flex-col gap-5">
          <div className="flex items-center gap-4">
            <Avatar className="size-16"><AvatarFallback className="text-xl font-medium">{initials(c.name)}</AvatarFallback></Avatar>
            <div className="grid min-w-0 gap-1">
              <h2 className="contact-name truncate text-2xl font-semibold tracking-tight">{c.name}</h2>
              {role && <p className="contact-role truncate text-sm text-muted-foreground">{role}</p>}
              {!editable && (
                <Badge variant="outline" className="mt-1 w-fit gap-1 text-muted-foreground"><Building2 className="size-3" aria-hidden="true" />From your organisation</Badge>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {email && onEmail && <Button size="sm" onClick={() => onEmail(email)}><Mail />Email</Button>}
            {email && (
              <Button variant="outline" size="sm" onClick={() => void copy()}>
                {copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy email"}
              </Button>
            )}
            {editable && (
              <>
                <Button variant="outline" size="sm" onClick={onEdit}><Pencil />Edit</Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" onClick={onDelete} aria-label="Delete contact"><Trash2 /></Button>
                  </TooltipTrigger>
                  <TooltipContent>Delete contact</TooltipContent>
                </Tooltip>
              </>
            )}
          </div>
        </header>

        <section className="flex flex-col gap-2" aria-labelledby="contact-details-heading">
          <h3 id="contact-details-heading" className="text-sm font-medium">Details</h3>
          {hasDetails ? (
            <dl className="divide-y rounded-lg border">
              {c.emails.length > 0 && (
                <Row label={c.emails.length > 1 ? "Emails" : "Email"}>
                  <ul className="grid gap-1">
                    {c.emails.map((e) => (
                      <li key={e} className="truncate">
                        {onEmail ? (
                          <button type="button" className="truncate underline-offset-4 hover:underline" onClick={() => onEmail(e)} aria-label={`Email ${e}`}>{e}</button>
                        ) : e}
                      </li>
                    ))}
                  </ul>
                </Row>
              )}
              {c.phones.length > 0 && (
                <Row label={c.phones.length > 1 ? "Phones" : "Phone"}>
                  <ul className="grid gap-1">
                    {c.phones.map((p) => (
                      <li key={p}>
                        <a href={`tel:${p.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1.5 tabular-nums underline-offset-4 hover:underline">
                          <Phone className="size-3.5 text-muted-foreground" aria-hidden="true" />{p}
                        </a>
                      </li>
                    ))}
                  </ul>
                </Row>
              )}
              {c.company && <Row label="Company"><span className="contact-company">{c.company}</span></Row>}
              {c.title && <Row label="Title">{c.title}</Row>}
            </dl>
          ) : (
            <div className="flex items-center justify-between gap-4 rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
              No email, phone or company yet.
              {editable && <Button variant="outline" size="sm" onClick={onEdit}>Add details</Button>}
            </div>
          )}
        </section>

        {c.notes && (
          <section className="flex flex-col gap-2" aria-labelledby="contact-notes-heading">
            <h3 id="contact-notes-heading" className="text-sm font-medium">Notes</h3>
            <p className="rounded-lg border bg-muted/40 px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">{c.notes}</p>
          </section>
        )}
      </div>
    </div>
  )
}

const EMPTY: ContactInput = { name: "", email: "", phone: "", company: "", title: "", notes: "" }
type Errors = Partial<Record<keyof ContactInput | "form", string>>

function validate(v: ContactInput): Errors {
  const e: Errors = {}
  if (!v.name.trim()) e.name = "Enter a name."
  else if (v.name.trim().length > 200) e.name = "Keep the name under 200 characters."
  if (v.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) e.email = "Enter a valid email, like name@company.com."
  if (v.phone.trim() && !/^[+()\d\s.-]{3,}$/.test(v.phone.trim())) e.phone = "Use digits, spaces and + ( ) - only."
  return e
}

function ContactDialog({ open, contact, onOpenChange, onSave }: {
  open: boolean
  contact: Contact | null
  onOpenChange: (open: boolean) => void
  onSave: (v: ContactInput) => Promise<void>
}) {
  const [v, setV] = useState<ContactInput>(EMPTY)
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (!open) return
    setErrors({})
    setSaving(false)
    setV(contact
      ? { name: contact.name, email: contact.emails[0] ?? "", phone: contact.phones[0] ?? "", company: contact.company, title: contact.title, notes: contact.notes }
      : EMPTY)
  }, [open, contact])

  const set = (k: keyof ContactInput) => (e: { target: { value: string } }) => {
    const value = e.target.value
    setV((s) => ({ ...s, [k]: value }))
    if (errors[k]) setErrors((s) => ({ ...s, [k]: undefined }))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const errs = validate(v)
    setErrors(errs)
    const first = (Object.keys(errs) as (keyof Errors)[])[0]
    if (first) { formRef.current?.querySelector<HTMLElement>(`#cf-${first}`)?.focus(); return }
    setSaving(true)
    try { await onSave(v) } catch (err) { setErrors({ form: message(err) }); setSaving(false) }
  }

  const field = (k: keyof ContactInput, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <Field data-invalid={errors[k] ? true : undefined}>
      <FieldLabel htmlFor={`cf-${k}`}>{label}</FieldLabel>
      <Input id={`cf-${k}`} value={v[k]} onChange={set(k)} aria-invalid={errors[k] ? true : undefined} aria-describedby={errors[k] ? `cf-${k}-error` : undefined} {...props} />
      {errors[k] && <FieldError id={`cf-${k}-error`}>{errors[k]}</FieldError>}
    </Field>
  )

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o) }}>
      <DialogContent className="sm:max-w-lg">
        <form ref={formRef} onSubmit={submit} noValidate className="contact-form grid gap-6">
          <DialogHeader>
            <DialogTitle>{contact ? "Edit contact" : "New contact"}</DialogTitle>
            <DialogDescription>{contact ? `Update ${contact.name}’s details.` : "Saved to your address book."}</DialogDescription>
          </DialogHeader>
          <FieldGroup className="gap-4">
            {field("name", "Name", { autoFocus: true, autoComplete: "off", placeholder: "Full name", "aria-required": true })}
            <div className="grid gap-4 sm:grid-cols-2">
              {field("email", "Email", { type: "email", autoComplete: "off", placeholder: "name@company.com" })}
              {field("phone", "Phone", { type: "tel", autoComplete: "off", placeholder: "+1 555 0100" })}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {field("company", "Company", { autoComplete: "off" })}
              {field("title", "Title", { autoComplete: "off" })}
            </div>
            <Field>
              <FieldLabel htmlFor="cf-notes">Notes</FieldLabel>
              <Textarea id="cf-notes" value={v.notes} onChange={set("notes")} className="min-h-20 resize-none" />
            </Field>
            {errors.form && <FieldError>Couldn’t save: {errors.form}</FieldError>}
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />}{contact ? "Save changes" : "Create contact"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
