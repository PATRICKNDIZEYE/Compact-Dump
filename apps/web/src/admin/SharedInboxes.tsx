// Admin › Shared inboxes: UI over the existing /admin/shared-inboxes API (Stalwart group principals).
import { Inbox, MoreHorizontal, Plus, Trash2 } from "lucide-react"
import { useCallback, useEffect, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { PersonAvatar } from "@/frame/bits"
import { admin, LOCAL_PART, type AdminUser, type SharedInbox } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { MemberPicker } from "./Groups"
import { ConfirmTyped, Empty, ErrorBox, Mono, PageHeader, SkeletonRows, errText } from "./ui"

export function SharedInboxesPage({ nav }: { nav: AdminNav }) {
  const [list, setList] = useState<SharedInbox[] | null>(null)
  const [people, setPeople] = useState<AdminUser[]>([])
  const [error, setError] = useState<string | null>(null)
  const [edit, setEdit] = useState<SharedInbox | "new" | null>(null)
  const [deleting, setDeleting] = useState<SharedInbox | null>(null)
  const load = useCallback(() => { setError(null); admin.sharedInboxes().then(setList).catch((e) => setError(errText(e))) }, [])
  useEffect(() => { load(); admin.users().then(setPeople).catch(() => undefined) }, [load])
  const nameOf = (e: string) => people.find((p) => p.email === e)?.name ?? e

  return (
    <div data-admin-page="shared">
      <PageHeader title="Shared inboxes" subtitle="A mailbox the team works from together, like support@: members read, assign, add notes and reply as the shared address."
        actions={<Button onClick={() => setEdit("new")}><Plus /> Create shared inbox</Button>} />
      <div className="flex flex-col gap-3 px-6 pt-4">
        {error && <ErrorBox message={error} onRetry={load} />}
        <div className="overflow-hidden rounded-lg border bg-card">
          <table className="w-full text-[13px]">
            <thead className="border-b bg-panel/60 text-xs text-muted-foreground"><tr className="h-9 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Inbox</th><th>Members</th><th className="w-12"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {list === null ? <tr><td colSpan={3}><SkeletonRows n={2} /></td></tr> : list.length === 0 ? (
                <tr><td colSpan={3}><Empty action={<Button onClick={() => setEdit("new")}><Plus /> Create shared inbox</Button>}>No shared inboxes yet.</Empty></td></tr>
              ) : list.map((s) => (
                <tr key={s.id} className="h-12 border-b last:border-b-0 hover:bg-panel/60 [&>td]:px-4" data-shared={s.email}>
                  <td><button type="button" onClick={() => setEdit(s)} className="flex items-center gap-2.5 text-start">
                    <span className="flex size-8 items-center justify-center rounded-md bg-panel text-ink-2"><Inbox className="size-4 stroke-[1.5]" aria-hidden="true" /></span>
                    <span><span className="block font-semibold">{s.name}</span><Mono className="text-muted-foreground">{s.email}</Mono></span>
                  </button></td>
                  <td>
                    <span className="flex items-center gap-2">
                      <span className="flex -space-x-1">{s.members.slice(0, 5).map((m) => <PersonAvatar key={m} name={nameOf(m)} email={m} size={22} className="ring-2 ring-card" />)}</span>
                      <span className="text-muted-foreground">{s.members.length === 0 ? "No members" : s.members.length === 1 ? nameOf(s.members[0]!) : `${s.members.length} members`}</span>
                    </span>
                  </td>
                  <td>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${s.email}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => setEdit(s)}>Edit members</DropdownMenuItem><DropdownMenuItem variant="destructive" onSelect={() => setDeleting(s)}><Trash2 /> Delete</DropdownMenuItem></DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Members see the inbox in Mail right away; removing someone takes it away from them at once. Only people in this workspace can be members.</p>
      </div>
      {edit && <SharedSheet nav={nav} people={people} inbox={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={(m) => { setEdit(null); nav.notify(m); load() }} />}
      {deleting && <ConfirmTyped title={`Delete ${deleting.email}?`} value={deleting.email} action="Delete inbox and its mail" onClose={() => setDeleting(null)}
        description="The shared inbox, all of its mail, assignments and notes are permanently deleted."
        onConfirm={async () => { await admin.deleteSharedInbox(deleting.id, deleting.email); setDeleting(null); nav.notify("Shared inbox deleted"); load() }} />}
    </div>
  )
}

function SharedSheet({ nav, people, inbox, onClose, onSaved }: { nav: AdminNav; people: AdminUser[]; inbox?: SharedInbox; onClose: () => void; onSaved: (msg: string) => void }) {
  const [name, setName] = useState("")
  const [local, setLocal] = useState("")
  const [members, setMembers] = useState<string[]>(inbox?.members ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const outside = members.filter((m) => !people.some((p) => p.email === m))
    if (outside.length) { setError(`${outside.join(", ")} ${outside.length === 1 ? "isn’t" : "aren’t"} in this workspace.`); return }
    if (!inbox && !LOCAL_PART.test(local)) { setError("Use letters, numbers, dots, dashes or underscores."); return }
    setBusy(true); setError(null)
    try {
      if (inbox) { await admin.setSharedMembers(inbox.id, members); onSaved("Members saved") }
      else { const s = await admin.createSharedInbox(local, name.trim(), members); onSaved(`${s.email} created`) }
    } catch (x) { setError(errText(x)); setBusy(false) }
  }
  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent className="w-[480px] gap-0 p-0 sm:max-w-[480px]">
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader className="border-b px-5 py-4">
            <SheetTitle>{inbox ? inbox.name : "Create a shared inbox"}</SheetTitle>
            <SheetDescription>{inbox ? <Mono>{inbox.email}</Mono> : "Members read and reply from it in Mail."}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
            {!inbox && <>
              <Field><FieldLabel htmlFor="s-name">Name</FieldLabel><Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Support" autoFocus /></Field>
              <Field><FieldLabel htmlFor="s-local">Address</FieldLabel>
                <InputGroup><InputGroupInput id="s-local" value={local} onChange={(e) => setLocal(e.target.value.toLowerCase().replace(/\s/g, ""))} placeholder="support" spellCheck={false} />
                  <InputGroupAddon align="inline-end"><InputGroupText>@{nav.domain}</InputGroupText></InputGroupAddon></InputGroup>
              </Field>
            </>}
            <Field><FieldLabel htmlFor="s-add">Members</FieldLabel><MemberPicker id="s-add" members={members} onChange={setMembers} people={people} /></Field>
            {error && <FieldError role="alert">{error}</FieldError>}
          </div>
          <SheetFooter className="flex-row justify-end gap-2 border-t px-5 py-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || (!inbox && (!local || !name.trim()))}>{busy ? "Saving…" : inbox ? "Save members" : "Create"}</Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
