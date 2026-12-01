import { useState } from 'react';
import { Section } from '@/components/PageHeader';
import { GatedButton } from '@/components/Gate';
import { Spinner } from '@/components/Feedback';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api/endpoints';
import { qk, useAction, useNotes } from '@/lib/api/hooks';
import { useCan } from '@/components/Gate';
import { formatDateTime, formatRelative } from '@/lib/format';

export function OrgNotes({ id }: { id: string }) {
  const [text, setText] = useState('');
  const notes = useNotes(id); const can = useCan('notes.write');
  const add = useAction((t: string) => api.workspaces.addNote(id, t), { success: 'Note added.', invalidate: [qk.notes(id), qk.workspace(id)] });
  return (
    <Section title="Internal notes" description="Visible to staff only. Never shown to the customer." id="notes">
      <form className="grid gap-2 border-b p-4" onSubmit={(e) => { e.preventDefault(); if (text.trim() && can.allowed) add.mutate(text.trim(), { onSuccess: () => setText('') }); }}>
        <Label htmlFor="note" className="sr-only">New note</Label>
        <Textarea id="note" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add context for the next person who looks at this organization…" rows={3} maxLength={4000} disabled={add.isPending || !can.allowed} />
        <div className="flex justify-end"><GatedButton perm="notes.write" type="submit" size="sm" disabled={!text.trim() || add.isPending}>{add.isPending && <Spinner />}Add note</GatedButton></div>
      </form>
      {notes.isPending ? <p className="px-4 py-5 text-sm text-muted-foreground" role="status">Loading notes…</p> : notes.isError ? <p role="alert" className="px-4 py-5 text-sm text-bad">Notes could not be loaded. <button type="button" className="underline" onClick={() => void notes.refetch()}>Try again</button></p>
        : notes.data.notes.length === 0 ? <p className="px-4 py-5 text-sm text-muted-foreground">No notes yet. Notes are internal and never shown to the customer.</p> : (
          <ul className="divide-y">{notes.data.notes.map((n) => <li key={n.id} className="px-4 py-3"><p className="whitespace-pre-wrap text-sm">{n.text}</p><p className="mt-1 text-xs text-ink-4">{n.author} · <span title={formatDateTime(n.createdAt)}>{formatRelative(n.createdAt)}</span></p></li>)}</ul>
        )}
    </Section>
  );
}
