import { useState } from 'react';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api } from '@/lib/api/endpoints';
import { qk, useAction } from '@/lib/api/hooks';
import type { WorkspaceDetail } from '@/lib/api/types';
import { formatDate } from '@/lib/format';

export type OrgDialog = 'suspend' | 'restore' | 'reset' | 'extend' | 'undelete' | 'transfer' | 'delete';

/** Every action on an organization, with its confirmation dialog. Delete and transfer never run directly: they are requests a second Owner approves. */
export function useOrgActions(ws: WorkspaceDetail) {
  const id = ws.id;
  const [dlg, setDlg] = useState<OrgDialog | null>(null);
  const [days, setDays] = useState('7'); const [newOwner, setNewOwner] = useState(''); const [resetTwoFactor, setResetTwoFactor] = useState(false);
  const o = { invalidate: [qk.workspace(id), qk.timeline(id), ['workspaces'], qk.overview, ['audit'], ['v2', 'approvals']], toastError: false };
  const suspend = useAction((reason: string) => api.workspaces.suspend(id, reason), { ...o, success: (r) => `Organization suspended. ${r.sessionsEnded} session${r.sessionsEnded === 1 ? '' : 's'} ended.` });
  const restore = useAction(() => api.workspaces.restore(id), { ...o, success: 'Organization restored.' });
  const reset = useAction(() => api.workspaces.resetOwnerAccess(id, resetTwoFactor), { ...o, success: (r) => r.delivery === 'sent' ? `Recovery link emailed to ${r.sentTo}.` : `Recovery link created for ${r.sentTo}, but only logged: this environment does not send mail.` });
  const undel = useAction(() => api.workspaces.undelete(id), { ...o, success: 'Organization restored from deletion.' });
  const extend = useAction((n: number) => api.workspaces.extendClaim(id, n), { ...o, success: (r) => `Domain claim extended to ${formatDate(r.claimExpiresAt)}.` });
  const requestTransfer = useAction((v: { email: string; reason: string }) => api.workspaces.transferOwnership(id, v.email, v.reason), { ...o, success: 'Request sent. A second Owner has to approve it before anything changes.' });
  const requestDelete = useAction((reason: string) => api.workspaces.softDelete(id, ws.name, reason), { ...o, success: 'Request sent. A second Owner has to approve it before anything changes.' });

  const open = (d: OrgDialog) => { if (d === 'extend') setDays('7'); if (d === 'reset') setResetTwoFactor(false); if (d === 'transfer') setNewOwner(''); setDlg(d); };
  const candidates = ws.people.filter((p) => !p.suspended && p.role !== 'owner');
  let spec: ConfirmSpec | null = null;
  if (dlg === 'suspend') spec = { title: `Suspend ${ws.name}?`, description: <>Every session ends and sign-in is refused until you restore it. Mail keeps arriving. {ws.users} {ws.users === 1 ? 'person' : 'people'} will be locked out.</>, confirmLabel: 'Suspend organization', destructive: true, typedConfirmation: ws.name, reason: { label: 'Reason (kept on the organization and in the audit log)', required: true, placeholder: 'e.g. Outbound spam complaints above threshold' }, onConfirm: ({ reason }) => suspend.mutateAsync(reason) };
  else if (dlg === 'restore') spec = { title: `Restore ${ws.name}?`, description: 'People can sign in again straight away.', confirmLabel: 'Restore organization', onConfirm: () => restore.mutateAsync() };
  else if (dlg === 'reset') spec = { title: 'Reset owner access?', description: <>Ends the owner&apos;s sessions and emails a 7-day link to choose a new password to <strong>{ws.contact ?? ws.owner}</strong>. Use it only after verifying the request.</>, confirmLabel: 'Send recovery link', destructive: true, typedConfirmation: ws.name,
    children: <div className="flex items-start gap-2"><Checkbox id="reset-2fa" checked={resetTwoFactor} onCheckedChange={(c) => setResetTwoFactor(c === true)} className="mt-0.5" /><Label htmlFor="reset-2fa" className="font-normal">Also turn off the owner&apos;s two-step sign-in (use when they lost their authenticator)</Label></div>, onConfirm: () => reset.mutateAsync() };
  else if (dlg === 'undelete') spec = { title: `Restore ${ws.name} from deletion?`, description: 'The organization returns as active with all data intact.', confirmLabel: 'Restore organization', onConfirm: () => undel.mutateAsync() };
  else if (dlg === 'extend') { const n = Number(days); spec = { title: 'Extend the domain claim', description: <>Gives the owner more time to prove <strong>{ws.primaryDomain}</strong>. If the expiry job already closed the organization, this reopens it.</>, confirmLabel: 'Extend claim', canSubmit: Number.isInteger(n) && n >= 1 && n <= 60, onConfirm: () => extend.mutateAsync(n),
    children: <div className="grid gap-1.5"><Label htmlFor="days">Extend by (days, 1 to 60)</Label><Input id="days" type="number" min={1} max={60} value={days} onChange={(e) => setDays(e.target.value)} className="w-28" /></div> }; }
  else if (dlg === 'transfer') spec = { title: 'Request an ownership transfer', description: <>The current owner ({ws.owner}) becomes an admin and the new owner gets full control. <strong>A second Owner has to approve this</strong> before it happens; nothing changes until they do.</>, confirmLabel: 'Request transfer', destructive: true, typedConfirmation: ws.name, canSubmit: !!newOwner, reason: { label: 'Reason', required: true, placeholder: 'Why is the ownership changing, and who asked?' },
    onConfirm: ({ reason }) => requestTransfer.mutateAsync({ email: newOwner, reason }),
    children: <div className="grid gap-1.5"><Label htmlFor="new-owner">New owner</Label>
      <Select value={newOwner} onValueChange={setNewOwner}><SelectTrigger id="new-owner" className="w-full"><SelectValue placeholder="Choose a person in this organization" /></SelectTrigger><SelectContent>{candidates.map((p) => <SelectItem key={p.email} value={p.email}>{p.name ? `${p.name} (${p.email})` : p.email}</SelectItem>)}</SelectContent></Select></div> };
  else if (dlg === 'delete') spec = { title: `Request deletion of ${ws.name}?`, description: <>Sign-in would stop and the organization would be hidden. Mail is kept for 30 days and can be restored; after that it is purged for good. <strong>A second Owner has to approve this</strong> before anything is deleted.</>, confirmLabel: 'Request deletion', destructive: true, typedConfirmation: ws.name, reason: { label: 'Reason', required: true, placeholder: 'Why is this organization being deleted?' },
    onConfirm: ({ reason }) => requestDelete.mutateAsync(reason) };

  const dialog = spec ? <ConfirmDialog open={dlg !== null} onOpenChange={(v) => !v && setDlg(null)} spec={spec} /> : null;
  return { open, dialog };
}
export type OrgActions = ReturnType<typeof useOrgActions>;
