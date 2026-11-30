// Admin › Groups (spec §3.4): distribution lists (Stalwart mailing lists). Mail to the group goes to every member's inbox.
import { MoreHorizontal, Plus, Search, Trash2, UsersRound, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { PersonAvatar } from "@/frame/bits"
import { admin, LOCAL_PART, type AdminUser, type Group } from "@/adminApi"
import type { AdminNav } from "@/Admin"
import { Chip, ConfirmTyped, CopyButton, Empty, ErrorBox, Mono, PageHeader, SkeletonRows, errText } from "./ui"

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Member editor: workspace people by name, or any address. */
export function MemberPicker({ members, onChange, people, id }: { members: string[]; onChange: (m: string[]) => void; people: AdminUser[]; id: string }) {
  const [q, setQ] = useState("")
  const [error, setError] = useState<string | null>(null)
  const byEmail = new Map(people.map((p) => [p.email, p]))
  const add = (raw: string) => {
    const e = raw.trim().toLowerCase()
    const hit = byEmail.get(e) ?? people.find((p) => p.name.toLowerCase() === e)
    const addr = hit?.email ?? e
    if (!EMAIL.test(addr)) { setError("Pick a person or type a full email address."); return }
    if (!members.includes(addr)) onChange([...members, addr].sort())
    setQ(""); setError(null)
  }
  const suggestions = q ? people.filter((p) => !members.includes(p.email) && (p.name.toLowerCase().includes(q.toLowerCase()) || p.email.includes(q.toLowerCase()))).slice(0, 6) : []
  return (
    <div className="flex flex-col gap-2">
      <div className="relative" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (q.trim()) add(suggestions[0]?.email ?? q) } }}>
        <InputGroup>
          <InputGroupAddon><Search /></InputGroupAddon>
          <InputGroupInput id={id} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a person or an email address" autoComplete="off" />
        </InputGroup>
        {suggestions.length > 0 && (
          <ul className="absolute inset-x-0 top-full z-20 mt-1 rounded-md border bg-popover py-1" role="listbox" aria-label="Suggestions">
            {suggestions.map((p) => (
              <li key={p.email}><button type="button" role="option" aria-selected="false" onClick={() => add(p.email)} className="flex h-8 w-full items-center gap-2 px-2 text-start text-[13px] hover:bg-panel">
                <PersonAvatar name={p.name} email={p.email} size={20} />{p.name}<span className="text-xs text-muted-foreground">{p.email}</span></button></li>
            ))}
          </ul>
        )}
      </div>
      {error && <FieldError role="alert">{error}</FieldError>}
      <ul className="max-h-64 overflow-y-auto rounded-md border" aria-label="Members">
        {members.length === 0 ? <li className="px-3 py-3 text-[13px] text-muted-foreground">No members yet.</li> : members.map((m) => {
          const p = byEmail.get(m)
          return (
            <li key={m} className="flex h-10 items-center gap-2 border-b px-3 text-[13px] last:border-b-0">
              <PersonAvatar name={p?.name ?? m} email={m} size={22} />
              <span className="min-w-0 flex-1 truncate">{p?.name ?? m}{p && <span className="ms-2 text-xs text-muted-foreground">{m}</span>}</span>
              {!p && <Chip>External</Chip>}
              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove ${m}`} onClick={() => onChange(members.filter((x) => x !== m))}><X /></Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function GroupsPage({ nav, openId }: { nav: AdminNav; openId: string | null }) {
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [people, setPeople] = useState<AdminUser[]>([])
  const [error, setError] = useState<string | null>(null)
  const [q, setQ] = useState("")
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<Group | null>(null)
  const load = useCallback(() => { setError(null); admin.groups().then(setGroups).catch((e) => setError(errText(e))) }, [])
  useEffect(() => { load(); admin.users().then(setPeople).catch(() => undefined) }, [load])
  const open = groups?.find((g) => g.id === openId) ?? null
  const shown = useMemo(() => (groups ?? []).filter((g) => !q || g.name.toLowerCase().includes(q.toLowerCase()) || g.email.includes(q.toLowerCase())), [groups, q])

  return (
    <div data-admin-page="groups">
      <PageHeader title="Groups" subtitle="Distribution lists: one address that delivers to every member’s own inbox. For a mailbox the team works from together, use a shared inbox."
        actions={<Button onClick={() => setCreating(true)} data-create-group><Plus /> Create group</Button>} />
      <div className="flex flex-col gap-3 px-6 pt-4">
        <div className="flex h-9 items-center gap-2">
          <InputGroup className="h-8 w-72"><InputGroupAddon><Search /></InputGroupAddon><InputGroupInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search groups" aria-label="Search groups" /></InputGroup>
          <span className="ms-auto text-xs text-muted-foreground tabular-nums">Total {groups?.length ?? 0}</span>
        </div>
        {error && <ErrorBox message={error} onRetry={load} />}
        <div className="overflow-hidden rounded-lg border bg-card">
          <table className="groups w-full text-[13px]">
            <thead className="border-b bg-panel/60 text-xs text-muted-foreground"><tr className="h-9 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Group</th><th className="w-40">Type</th><th className="w-32">Members</th><th className="w-40">Who can send</th><th className="w-12"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {groups === null ? <tr><td colSpan={5}><SkeletonRows n={3} /></td></tr> : shown.length === 0 ? (
                <tr><td colSpan={5}><Empty action={!groups.length ? <Button onClick={() => setCreating(true)}><Plus /> Create group</Button> : undefined}>{groups.length ? "No group matches." : "No groups yet. A group like team@ reaches everyone on it at once."}</Empty></td></tr>
              ) : shown.map((g) => (
                <tr key={g.id} className="h-12 border-b last:border-b-0 hover:bg-panel/60 [&>td]:px-4" data-group={g.email}>
                  <td><button type="button" onClick={() => nav.go("groups", g.id)} className="flex items-center gap-2.5 text-start">
                    <span className="flex size-8 items-center justify-center rounded-md bg-panel text-ink-2"><UsersRound className="size-4 stroke-[1.5]" aria-hidden="true" /></span>
                    <span><span className="block font-semibold">{g.name}</span><span className="block font-mono text-xs text-muted-foreground">{g.email}</span></span>
                  </button></td>
                  <td>Distribution list</td>
                  <td className="tabular-nums">{g.members.length}</td>
                  <td className="text-muted-foreground">Anyone</td>
                  <td>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${g.email}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => nav.go("groups", g.id)}>Edit</DropdownMenuItem><DropdownMenuItem variant="destructive" onSelect={() => setDeleting(g)}><Trash2 /> Delete</DropdownMenuItem></DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">Anyone, inside or outside the workspace, can write to a group address. Sender restrictions and moderation aren’t available yet.</p>
      </div>
      {creating && <GroupSheet nav={nav} people={people} onClose={() => setCreating(false)} onSaved={(g) => { setCreating(false); nav.notify(`${g.email} created`); load() }} />}
      {open && <GroupSheet key={open.id} nav={nav} people={people} group={open} onClose={() => nav.go("groups")} onSaved={() => { nav.notify("Group saved"); nav.go("groups"); load() }} onDelete={() => setDeleting(open)} />}
      {deleting && <ConfirmTyped title={`Delete ${deleting.email}?`} value={deleting.email} action="Delete group" onClose={() => setDeleting(null)}
        description="Mail to this address will bounce. Members keep the mail they already received."
        onConfirm={async () => { await admin.deleteGroup(deleting.id, deleting.email); setDeleting(null); nav.notify("Group deleted"); nav.go("groups"); load() }} />}
    </div>
  )
}

function GroupSheet({ nav, people, group, onClose, onSaved, onDelete }: { nav: AdminNav; people: AdminUser[]; group?: Group; onClose: () => void; onSaved: (g: Group) => void; onDelete?: () => void }) {
  const [name, setName] = useState(group?.name ?? "")
  const [local, setLocal] = useState("")
  const [members, setMembers] = useState<string[]>(group?.members ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = !group || name !== group.name || members.join() !== group.members.join()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!group && !LOCAL_PART.test(local)) { setError("Use letters, numbers, dots, dashes or underscores."); return }
    setBusy(true); setError(null)
    try { onSaved(group ? await admin.updateGroup(group.id, { name: name.trim(), members }) : await admin.createGroup(local, name.trim(), members)) }
    catch (x) { setError(errText(x)); setBusy(false) }
  }
  return (
    <Sheet open onOpenChange={(o) => !o && !busy && onClose()}>
      <SheetContent className="w-[480px] gap-0 p-0 sm:max-w-[480px]">
        <form onSubmit={submit} className="flex h-full flex-col">
          <SheetHeader className="border-b px-5 py-4">
            <SheetTitle>{group ? group.name : "Create a group"}</SheetTitle>
            <SheetDescription>{group ? <span className="inline-flex items-center gap-1"><Mono>{group.email}</Mono><CopyButton text={group.email} label="Copy address" /></span> : "One address that reaches everyone on it."}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-5">
            <Field><FieldLabel htmlFor="g-name">Name</FieldLabel><Input id="g-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Everyone" maxLength={128} autoFocus={!group} /></Field>
            {!group && (
              <Field><FieldLabel htmlFor="g-local">Address</FieldLabel>
                <InputGroup><InputGroupInput id="g-local" value={local} onChange={(e) => setLocal(e.target.value.toLowerCase().replace(/\s/g, ""))} placeholder="team" spellCheck={false} />
                  <InputGroupAddon align="inline-end"><InputGroupText>@{nav.domain}</InputGroupText></InputGroupAddon></InputGroup>
              </Field>
            )}
            <Field><FieldLabel htmlFor="g-add">Members <span className="font-normal text-muted-foreground">({members.length})</span></FieldLabel><MemberPicker id="g-add" members={members} onChange={setMembers} people={people} /></Field>
            {error && <FieldError role="alert">{error}</FieldError>}
          </div>
          <SheetFooter className="flex-row items-center gap-2 border-t px-5 py-3">
            {group && onDelete && <Button type="button" variant="ghost" className="me-auto text-destructive" onClick={onDelete}><Trash2 /> Delete</Button>}
            {group && dirty && <span className="me-auto text-xs text-muted-foreground">Unsaved changes</span>}
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" disabled={busy || !dirty || (!group && !local)}>{busy ? "Saving…" : group ? "Save" : "Create group"}</Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
