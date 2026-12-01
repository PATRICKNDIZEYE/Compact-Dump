import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, Plus } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CodeReveal, type RevealedCode } from '@/components/CodeReveal';
import { GatedButton } from '@/components/Gate';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { api } from '@/lib/api/endpoints';
import { errorMessage, qk, useAction } from '@/lib/api/hooks';
import type { Invite } from '@/lib/api/types';
import { formatDate, formatDateTime, humanize } from '@/lib/format';

const TONE: Record<Invite['status'], Tone> = { active: 'ok', used: 'neutral', expired: 'neutral', revoked: 'bad' };

export default function Invites() {
  const q = useQuery({ queryKey: qk.invites, queryFn: api.settings.invites });
  const [creating, setCreating] = useState(false); const [reveal, setReveal] = useState<RevealedCode | null>(null); const [revoking, setRevoking] = useState<Invite | null>(null);
  const revoke = useAction((id: string) => api.settings.revokeInvite(id), { success: 'Invite code revoked.', invalidate: [qk.invites, ['audit']], toastError: false });
  return (
    <>
      <PageHeader title="Invite codes" description="One-time codes for signing up while the policy is invite only. Codes are stored hashed and shown once, when created."
        actions={<GatedButton perm="invites.manage" size="sm" onClick={() => setCreating(true)}><Plus />Create code</GatedButton>} />
      <Section title="All codes" description={q.data ? `Signup policy is currently ${humanize(q.data.signupMode)}.` : undefined} id="invites">
        {q.isPending ? <TableSkeleton rows={4} cols={5} /> : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" /> : q.data.invites.length === 0 ? <EmptyState title="No invite codes" body="Create one to let a specific person sign up." /> : (
          <Table><caption className="sr-only">Invite codes</caption>
            <TableHeader><TableRow><TableHead>Code</TableHead><TableHead>Note</TableHead><TableHead>Status</TableHead><TableHead>Created</TableHead><TableHead>Expires</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{q.data.invites.map((i) => (
              <TableRow key={i.id} data-invite={i.hint}><TableCell className="font-mono text-xs">…{i.hint}</TableCell><TableCell className="max-w-64 truncate">{i.note || '—'}{i.usedBy && <span className="block text-xs text-ink-4">Used by {i.usedBy}</span>}{i.sentTo && <span className="block text-xs text-ink-4">Sent to {i.sentTo}</span>}</TableCell>
                <TableCell><Pill tone={TONE[i.status]}>{humanize(i.status)}</Pill></TableCell><TableCell className="text-ink-2" title={formatDateTime(i.createdAt)}>{formatDate(i.createdAt)}<span className="block text-xs text-ink-4">{i.createdBy}</span></TableCell>
                <TableCell className="text-ink-2">{formatDate(i.expiresAt)}</TableCell>
                <TableCell className="text-end">{i.status === 'active' && <GatedButton perm="invites.manage" variant="ghost" size="sm" onClick={() => setRevoking(i)} aria-label={`Revoke invite code ending ${i.hint}`}><Ban />Revoke</GatedButton>}</TableCell></TableRow>))}</TableBody>
          </Table>
        )}
      </Section>
      <CreateInvite open={creating} onOpenChange={setCreating} onCreated={setReveal} />
      <CodeReveal reveal={reveal} onClose={() => setReveal(null)} />
      {revoking && <ConfirmDialog open onOpenChange={(o) => !o && setRevoking(null)} spec={{ title: `Revoke the code ending ${revoking.hint}?`, description: 'The code stops working immediately. This cannot be undone.', confirmLabel: 'Revoke code', destructive: true, onConfirm: () => revoke.mutateAsync(revoking.id) }} />}
    </>
  );
}

function CreateInvite({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (c: RevealedCode) => void }) {
  const [note, setNote] = useState(''); const [days, setDays] = useState('30'); const [email, setEmail] = useState(''); const [err, setErr] = useState<string | null>(null);
  const create = useAction(() => api.settings.createInvite({ note: note.trim() || undefined, days: Number(days), email: email.trim() || undefined }), { success: 'Invite code created.', invalidate: [qk.invites, ['audit']], toastError: false });
  useEffect(() => { if (open) { setNote(''); setDays('30'); setEmail(''); setErr(null); } }, [open]);
  const n = Number(days); const daysOk = Number.isInteger(n) && n >= 1 && n <= 365;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); setErr(null); create.mutate(undefined, { onSuccess: (c) => { onOpenChange(false); onCreated(c); }, onError: (x) => setErr(errorMessage(x)) }); }} className="contents">
          <DialogHeader><DialogTitle>Create invite code</DialogTitle><DialogDescription>Who is it for? The note helps the next person on the team understand why it exists.</DialogDescription></DialogHeader>
          <div className="grid gap-1.5"><Label htmlFor="inv-note">Note</Label><Input id="inv-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Partner batch, Founders Summit" /></div>
          <div className="grid gap-1.5"><Label htmlFor="inv-days">Valid for (days, 1 to 365)</Label><Input id="inv-days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} className="w-28" /></div>
          <div className="grid gap-1.5"><Label htmlFor="inv-email">Email the code to (optional)</Label><Input id="inv-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.example" /></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button><Button type="submit" disabled={create.isPending || !daysOk}>{create.isPending && <Spinner />}Create code</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
