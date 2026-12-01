import { useState } from 'react';
import { Link } from 'react-router';
import { Check, X } from 'lucide-react';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { qk, useAction } from '@/lib/api/hooks';
import { APPROVAL_LABEL, APPROVAL_STATUS_LABEL, v2, type Approval } from '@/lib/api/v2';
import { useOperator } from '@/lib/auth';
import { formatDateTime, formatRelative } from '@/lib/format';

const TONE: Record<Approval['status'], Tone> = { pending: 'warn', approved: 'ok', rejected: 'neutral', cancelled: 'neutral', expired: 'neutral', failed: 'bad' };

export function useDecideApproval() {
  const inv = [['v2', 'approvals'], ['workspaces'], ['workspace'], qk.overview, ['audit']] as const;
  return useAction(({ id, decision, note }: { id: string; decision: 'approve' | 'reject' | 'cancel'; note?: string }) => v2.decideApproval(id, decision, note), {
    success: (r, v) => (v.decision === 'approve' ? (r.approval.status === 'failed' ? 'Approved, but it could not be carried out. See the request for why.' : 'Approved. The change has been made.') : v.decision === 'reject' ? 'Request rejected.' : 'Request cancelled.'),
    invalidate: inv.map((k) => [...k]), toastError: false,
  });
}

/** One request waiting for a second staff member. The requester can cancel; anyone else with the right role can approve or reject. */
export function ApprovalRow({ a, showOrg = true }: { a: Approval; showOrg?: boolean }) {
  const me = useOperator(); const decide = useDecideApproval();
  const [dlg, setDlg] = useState<'approve' | 'reject' | null>(null);
  const mine = a.youCanCancel; const pending = a.status === 'pending';
  const newOwner = String((a.params as { newOwner?: string }).newOwner ?? ''); const del = a.kind === 'workspace.delete'; const name = a.target.name;
  const what = del ? `Delete ${name}` : `Transfer ${name} to ${newOwner}`;
  const spec: ConfirmSpec = dlg === 'approve'
    ? { title: `${what}?`, description: <>{a.requestedBy} asked for this: “{a.reason}”. Approving makes the change straight away and records both of you in the audit log.{del && ' The organization can be restored for 30 days.'}</>, confirmLabel: del ? 'Approve and delete' : 'Approve and transfer', destructive: true, onConfirm: () => decide.mutateAsync({ id: a.id, decision: 'approve' }) }
    : { title: 'Reject this request?', description: `${a.requestedBy} is told it was rejected. Nothing changes.`, confirmLabel: 'Reject request', reason: { label: 'Note to the requester' }, onConfirm: ({ reason }) => decide.mutateAsync({ id: a.id, decision: 'reject', note: reason }) };
  return (
    <li data-approval={a.id} className="grid gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{APPROVAL_LABEL[a.kind]}</span>
        {showOrg && <Link to={`/organizations/${a.target.id}`} className="text-sm text-brand hover:underline">{a.target.name}</Link>}
        <Pill tone={TONE[a.status]}>{APPROVAL_STATUS_LABEL[a.status]}</Pill>
      </div>
      <p className="text-sm text-muted-foreground">{!del && <>New owner <span className="font-mono text-xs text-foreground">{newOwner}</span>. </>}Reason: {a.reason}</p>
      <p className="text-xs text-ink-4">Requested by {a.requestedBy === me.email ? 'you' : a.requestedBy} <span title={formatDateTime(a.requestedAt)}>{formatRelative(a.requestedAt)}</span>{pending && <> · expires <span title={formatDateTime(a.expiresAt)}>{formatRelative(a.expiresAt)}</span></>}{a.decidedBy && <> · {a.status === 'approved' ? 'approved' : a.status} by {a.decidedBy}</>}{a.status === 'failed' && <> · {(a.result as { error?: { message?: string } } | null)?.error?.message}</>}{pending && a.approversAvailable !== null && a.approversAvailable < 1 && <> · no other Owner can approve it yet</>}</p>
      {pending && (
        <div className="flex flex-wrap gap-2">
          {a.youCanCancel && <Button size="sm" variant="outline" onClick={() => decide.mutate({ id: a.id, decision: 'cancel' })} disabled={decide.isPending}><X />Cancel request</Button>}
          {a.youCanDecide && <><Button size="sm" onClick={() => setDlg('approve')}><Check />Approve</Button><Button size="sm" variant="outline" onClick={() => setDlg('reject')}><X />Reject</Button></>}
          {mine && <span className="self-center text-xs text-ink-4">A second staff member has to approve this. You cannot approve your own request.</span>}
          {!mine && !a.youCanDecide && <span className="self-center text-xs text-ink-4">Only an Owner other than the requester can decide this.</span>}
        </div>
      )}
      {dlg && <ConfirmDialog open onOpenChange={(o) => !o && setDlg(null)} spec={spec} />}
    </li>
  );
}
