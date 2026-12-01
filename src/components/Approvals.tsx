import { useState } from 'react';
import { Link } from 'react-router';
import { Check, X } from 'lucide-react';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { GatedButton } from '@/components/Gate';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { qk, useAction } from '@/lib/api/hooks';
import { APPROVAL_LABEL, v2, type Approval } from '@/lib/api/v2';
import { useOperator } from '@/lib/auth';
import { formatDateTime, formatRelative } from '@/lib/format';

const TONE: Record<Approval['status'], Tone> = { pending: 'warn', executed: 'ok', rejected: 'neutral', cancelled: 'neutral', expired: 'neutral' };
const STATUS_LABEL: Record<Approval['status'], string> = { pending: 'Awaiting approval', executed: 'Approved and done', rejected: 'Rejected', cancelled: 'Cancelled', expired: 'Expired' };

export function useDecideApproval() {
  const inv = [['v2', 'approvals'], ['workspaces'], ['workspace'], qk.overview, ['audit']] as const;
  return useAction(({ id, decision, note }: { id: string; decision: 'approve' | 'reject' | 'cancel'; note?: string }) => v2.decideApproval(id, decision, note), {
    success: (_r, v) => (v.decision === 'approve' ? 'Approved. The change has been made.' : v.decision === 'reject' ? 'Request rejected.' : 'Request cancelled.'),
    invalidate: inv.map((k) => [...k]), toastError: false,
  });
}

/** One request waiting for a second staff member. The requester can cancel; anyone else with the right role can approve or reject. */
export function ApprovalRow({ a, showOrg = true }: { a: Approval; showOrg?: boolean }) {
  const me = useOperator(); const decide = useDecideApproval();
  const [dlg, setDlg] = useState<'approve' | 'reject' | null>(null);
  const mine = a.requestedBy === me.email; const pending = a.status === 'pending';
  const what = a.action === 'workspace.delete' ? `Delete ${a.workspaceName}` : `Transfer ${a.workspaceName} to ${a.params.email}`;
  const spec: ConfirmSpec = dlg === 'approve'
    ? { title: `${what}?`, description: <>{a.requestedBy} asked for this: “{a.reason}”. Approving makes the change straight away and records both of you in the audit log.{a.action === 'workspace.delete' && ' The organization can be restored for 30 days.'}</>, confirmLabel: a.action === 'workspace.delete' ? 'Approve and delete' : 'Approve and transfer', destructive: true, onConfirm: () => decide.mutateAsync({ id: a.id, decision: 'approve' }) }
    : { title: 'Reject this request?', description: `${a.requestedBy} is told it was rejected. Nothing changes.`, confirmLabel: 'Reject request', reason: { label: 'Note to the requester' }, onConfirm: ({ reason }) => decide.mutateAsync({ id: a.id, decision: 'reject', note: reason }) };
  return (
    <li data-approval={a.id} className="grid gap-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{APPROVAL_LABEL[a.action]}</span>
        {showOrg && <Link to={`/organizations/${a.workspaceId}`} className="text-sm text-brand hover:underline">{a.workspaceName}</Link>}
        <Pill tone={TONE[a.status]}>{STATUS_LABEL[a.status]}</Pill>
      </div>
      <p className="text-sm text-muted-foreground">{a.action === 'workspace.transfer_ownership' && <>New owner <span className="font-mono text-xs text-foreground">{a.params.email}</span>. </>}Reason: {a.reason}</p>
      <p className="text-xs text-ink-4">Requested by {mine ? 'you' : a.requestedBy} <span title={formatDateTime(a.requestedAt)}>{formatRelative(a.requestedAt)}</span>{pending && <> · expires <span title={formatDateTime(a.expiresAt)}>{formatRelative(a.expiresAt)}</span></>}{a.decidedBy && <> · {a.status === 'executed' ? 'approved' : a.status} by {a.decidedBy}</>}</p>
      {pending && (
        <div className="flex flex-wrap gap-2">
          {mine
            ? <Button size="sm" variant="outline" onClick={() => decide.mutate({ id: a.id, decision: 'cancel' })} disabled={decide.isPending}><X />Cancel request</Button>
            : <>
              <GatedButton perm="approval.decide" size="sm" onClick={() => setDlg('approve')}><Check />Approve</GatedButton>
              <GatedButton perm="approval.decide" size="sm" variant="outline" onClick={() => setDlg('reject')}><X />Reject</GatedButton>
            </>}
          {mine && <span className="self-center text-xs text-ink-4">A second staff member has to approve this. You cannot approve your own request.</span>}
        </div>
      )}
      {dlg && <ConfirmDialog open onOpenChange={(o) => !o && setDlg(null)} spec={spec} />}
    </li>
  );
}
