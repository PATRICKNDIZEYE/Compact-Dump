import { useState } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { ApprovalRow } from '@/components/Approvals';
import { ConfirmDialog, type ConfirmSpec } from '@/components/ConfirmDialog';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/Feedback';
import { GatedButton, GatedMenuItem } from '@/components/Gate';
import { Pill, RolePill } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAction, useSettings } from '@/lib/api/hooks';
import { useApprovals, useStaff, v2Send, type StaffMember } from '@/lib/api/v2';
import { useOperator } from '@/lib/auth';
import { formatDateTime, formatRelative } from '@/lib/format';
import { ROLES, ROLE_LABEL, isRole, type Role } from '@/lib/permissions';

type Row = { email: string; role: Role | null; twoFactor: boolean; active: boolean; lastSignInAt: string | null; member?: StaffMember };

export default function Staff() {
  const me = useOperator();
  const staff = useStaff();
  const v1 = useSettings();
  const [dlg, setDlg] = useState<{ kind: 'add' } | { kind: 'role' | 'remove'; m: StaffMember } | null>(null);
  const [email, setEmail] = useState(''); const [role, setRole] = useState<Role>('support');
  const inv = [['v2', 'staff'], ['audit'], ['settings']];
  const add = useAction((v: { email: string; role: Role }) => v2Send('POST', '/staff', v), { success: 'Staff member added.', invalidate: inv, toastError: false });
  const change = useAction((v: { email: string; role: Role; reason: string }) => v2Send('PUT', `/staff/${encodeURIComponent(v.email)}`, { role: v.role, reason: v.reason || undefined }), { success: 'Role changed. It applies to their next request.', invalidate: inv, toastError: false });
  const remove = useAction((v: { email: string; reason: string }) => v2Send('DELETE', `/staff/${encodeURIComponent(v.email)}`, { reason: v.reason || undefined }), { success: 'Staff member removed. Their sessions ended.', invalidate: inv, toastError: false });

  const v2Missing = staff.data && !staff.data.available;
  const rows: Row[] | null = staff.data?.available
    ? staff.data.data.staff.filter((s) => s.status === 'active').map((s) => ({ email: s.email, role: isRole(s.role) ? s.role : null, twoFactor: s.twoFactor, active: true, lastSignInAt: s.lastSignInAt, member: s }))
    : v2Missing && v1.data ? v1.data.operators.map((o) => ({ email: o.email, role: isRole(o.role) ? o.role : null, twoFactor: o.twoFactor, active: o.twoFactor, lastSignInAt: null })) : null;
  const pending = staff.isPending || (v2Missing && v1.isPending);
  const error = staff.isError ? staff.error : v2Missing && v1.isError ? v1.error : null;
  const canManage = !!staff.data?.available;

  let spec: ConfirmSpec | null = null;
  if (dlg?.kind === 'add') spec = { title: 'Add a staff member', description: 'They must already have a Compact mailbox with two-step sign-in turned on. They can sign in to this console straight away.', confirmLabel: 'Add staff member', canSubmit: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), onConfirm: () => add.mutateAsync({ email: email.trim(), role }),
    children: <div className="grid gap-3"><div className="grid gap-1.5"><Label htmlFor="st-email">Compact mailbox</Label><Input id="st-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@yourcompany.example" /></div><RolePick id="st-role" value={role} onChange={setRole} /></div> };
  else if (dlg?.kind === 'role') { const m = dlg.m; spec = { title: `Change the role of ${m.email}`, description: 'It applies to their next request. Their current role is ' + ROLE_LABEL[m.role as Role] + '.', confirmLabel: 'Change role', canSubmit: role !== m.role, reason: { label: 'Reason' }, onConfirm: ({ reason }) => change.mutateAsync({ email: m.email, role, reason }), children: <RolePick id="st-role2" value={role} onChange={setRole} /> }; }
  else if (dlg?.kind === 'remove') { const m = dlg.m; spec = { title: `Remove ${m.email}?`, description: 'Their sessions end at once and they can no longer sign in. This is recorded in the audit log.', confirmLabel: 'Remove staff member', destructive: true, typedConfirmation: m.email, reason: { label: 'Reason' }, onConfirm: ({ reason }) => remove.mutateAsync({ email: m.email, reason }) }; }

  return (
    <>
      <PageHeader title="Staff" description="Everyone who can sign in to Compact Admin, and the role they hold."
        actions={canManage ? <GatedButton perm="staff.manage" size="sm" onClick={() => { setEmail(''); setRole('support'); setDlg({ kind: 'add' }); }}><Plus />Add staff member</GatedButton> : undefined} />
      <div className="grid gap-5">
        <Section title="Staff" description={canManage ? 'Staff are Compact mailboxes with two-step sign-in. Changes take effect on their next request and are recorded in the audit log.' : 'Staff accounts are managed outside the console on this server.'} id="staff">
          {pending ? <TableSkeleton rows={4} cols={5} /> : error ? <ErrorState error={error} onRetry={() => { void staff.refetch(); void v1.refetch(); }} className="m-4" /> : !rows || rows.length === 0 ? <EmptyState title="No staff accounts" /> : (
            <Table><caption className="sr-only">Staff</caption>
              <TableHeader><TableRow><TableHead>Staff member</TableHead><TableHead>Role</TableHead><TableHead>Two-step sign-in</TableHead><TableHead>Status</TableHead><TableHead>Last sign-in</TableHead>{canManage && <TableHead><span className="sr-only">Actions</span></TableHead>}</TableRow></TableHeader>
              <TableBody>{rows.map((r) => (
                <TableRow key={r.email} data-staff={r.email}>
                  <TableCell className="font-medium">{r.email}{r.email === me.email && <span className="ms-2 text-xs font-normal text-ink-4">You</span>}</TableCell>
                  <TableCell>{r.role ? <RolePill role={r.role} /> : <span className="text-ink-4">Not reported</span>}</TableCell>
                  <TableCell><Pill tone={r.twoFactor ? 'ok' : 'bad'}>{r.twoFactor ? 'On' : 'Off'}</Pill></TableCell>
                  <TableCell><Pill tone={r.active ? 'ok' : 'neutral'}>{r.active ? 'Active' : 'Cannot sign in'}</Pill></TableCell>
                  <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(r.lastSignInAt)}>{r.lastSignInAt ? formatRelative(r.lastSignInAt) : 'Never'}</TableCell>
                  {canManage && <TableCell className="text-end">{r.member && (
                    <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${r.email}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <GatedMenuItem perm="staff.manage" extraReason={r.email === me.email ? 'Another Owner changes your role.' : null} onSelect={() => { setRole(r.member!.role as Role); setDlg({ kind: 'role', m: r.member! }); }}>Change role…</GatedMenuItem>
                        <GatedMenuItem perm="staff.manage" variant="destructive" extraReason={r.email === me.email ? 'You cannot remove yourself.' : null} onSelect={() => setDlg({ kind: 'remove', m: r.member! })}>Remove…</GatedMenuItem>
                      </DropdownMenuContent></DropdownMenu>)}</TableCell>}
                </TableRow>))}</TableBody>
            </Table>
          )}
        </Section>
        <Approvals />
      </div>
      {spec && <ConfirmDialog open onOpenChange={(o) => !o && setDlg(null)} spec={spec} />}
    </>
  );
}

function RolePick({ id, value, onChange }: { id: string; value: Role; onChange: (r: Role) => void }) {
  return <div className="grid gap-1.5"><Label htmlFor={id}>Role</Label><Select value={value} onValueChange={(v) => onChange(v as Role)}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger><SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r}>{ROLE_LABEL[r]}</SelectItem>)}</SelectContent></Select></div>;
}

function Approvals() {
  const q = useApprovals('all');
  if (!q.data || !q.data.available) return null;
  const all = q.data.data.approvals;
  const pending = all.filter((a) => a.status === 'pending'); const decided = all.filter((a) => a.status !== 'pending').slice(0, 5);
  return (
    <Section title="Requests awaiting approval" description="Deleting an organization or transferring its ownership needs a second Owner to approve within 24 hours." id="approvals">
      {pending.length === 0 ? <EmptyState title="No requests waiting" body="When someone asks to delete or transfer an organization, it shows up here for a second Owner to approve." className="py-8" /> : <ul className="divide-y" aria-label="Pending requests">{pending.map((a) => <ApprovalRow key={a.id} a={a} />)}</ul>}
      {decided.length > 0 && <div className="border-t"><p className="px-4 pt-3 text-xs font-medium text-muted-foreground">Recently decided</p><ul className="divide-y" aria-label="Recently decided requests">{decided.map((a) => <ApprovalRow key={a.id} a={a} />)}</ul></div>}
    </Section>
  );
}
