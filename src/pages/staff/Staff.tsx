import { PageHeader, Section } from '@/components/PageHeader';
import { ApprovalRow } from '@/components/Approvals';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/Feedback';
import { Pill, RolePill } from '@/components/Pill';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useSettings } from '@/lib/api/hooks';
import { useStaff, useV2, type Approval } from '@/lib/api/v2';
import { useOperator } from '@/lib/auth';
import { formatDateTime, formatRelative } from '@/lib/format';
import type { Role } from '@/lib/permissions';

type Row = { email: string; role: Role | null; twoFactor: boolean; active: boolean; lastSignInAt: string | null };

export default function Staff() {
  const me = useOperator();
  const staff = useStaff();
  const v1 = useSettings();
  const v2Missing = staff.data && !staff.data.available;
  const rows: Row[] | null = staff.data?.available
    ? staff.data.data.staff.map((s) => ({ email: s.email, role: s.role, twoFactor: s.twoFactor, active: s.status === 'active', lastSignInAt: s.lastSignInAt }))
    : v2Missing && v1.data ? v1.data.operators.map((o) => ({ email: o.email, role: null, twoFactor: o.twoFactor, active: o.twoFactor, lastSignInAt: null })) : null;
  const pending = staff.isPending || (v2Missing && v1.isPending);
  const error = staff.isError ? staff.error : v2Missing && v1.isError ? v1.error : null;
  return (
    <>
      <PageHeader title="Staff" description="Everyone who can sign in to Fllare Admin, and the role they hold." />
      <div className="grid gap-5">
        <Section title="Staff" description="Staff accounts are managed outside the console for now. Inviting people and changing roles will be added here." id="staff">
          {pending ? <TableSkeleton rows={4} cols={5} /> : error ? <ErrorState error={error} onRetry={() => { void staff.refetch(); void v1.refetch(); }} className="m-4" /> : !rows || rows.length === 0 ? <EmptyState title="No staff accounts" /> : (
            <Table><caption className="sr-only">Staff</caption>
              <TableHeader><TableRow><TableHead>Staff member</TableHead><TableHead>Role</TableHead><TableHead>Two-step sign-in</TableHead><TableHead>Status</TableHead><TableHead>Last sign-in</TableHead></TableRow></TableHeader>
              <TableBody>{rows.map((r) => (
                <TableRow key={r.email} data-staff={r.email}>
                  <TableCell className="font-medium">{r.email}{r.email === me.email && <span className="ms-2 text-xs font-normal text-ink-4">You</span>}</TableCell>
                  <TableCell>{r.role ? <RolePill role={r.role} /> : <span className="text-ink-4">Not reported</span>}</TableCell>
                  <TableCell><Pill tone={r.twoFactor ? 'ok' : 'bad'}>{r.twoFactor ? 'On' : 'Off'}</Pill></TableCell>
                  <TableCell><Pill tone={r.active ? 'ok' : 'neutral'}>{r.active ? 'Active' : r.twoFactor ? 'Disabled' : 'Cannot sign in'}</Pill></TableCell>
                  <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(r.lastSignInAt)}>{r.lastSignInAt ? formatRelative(r.lastSignInAt) : '—'}</TableCell>
                </TableRow>))}</TableBody>
            </Table>
          )}
        </Section>
        <Approvals />
      </div>
    </>
  );
}

function Approvals() {
  const q = useV2<{ approvals: Approval[] }>(['approvals', 'all'], '/approvals', undefined, { refetchMs: 30_000 });
  if (!q.data || !q.data.available) return null;
  const all = q.data.data.approvals;
  const pending = all.filter((a) => a.status === 'pending'); const decided = all.filter((a) => a.status !== 'pending').slice(0, 5);
  return (
    <Section title="Requests awaiting approval" description="Deleting an organization or transferring its ownership needs a second staff member to approve." id="approvals">
      {pending.length === 0 ? <EmptyState title="No requests waiting" body="When someone asks to delete or transfer an organization, it shows up here for a second person to approve." className="py-8" /> : <ul className="divide-y" aria-label="Pending requests">{pending.map((a) => <ApprovalRow key={a.id} a={a} />)}</ul>}
      {decided.length > 0 && <div className="border-t"><p className="px-4 pt-3 text-xs font-medium text-muted-foreground">Recently decided</p><ul className="divide-y" aria-label="Recently decided requests">{decided.map((a) => <ApprovalRow key={a.id} a={a} />)}</ul></div>}
    </Section>
  );
}
