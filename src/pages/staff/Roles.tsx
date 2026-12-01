import { Check, Minus } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { V2State } from '@/components/V2State';
import { RolePill } from '@/components/Pill';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useRoles, useStaff } from '@/lib/api/v2';
import { useOperator } from '@/lib/auth';
import { ROLE_LABEL, isRole } from '@/lib/permissions';
import { cn } from '@/lib/utils';

export default function Roles() {
  const q = useRoles(); const staff = useStaff(); const me = useOperator();
  const count = (role: string) => staff.data?.available ? staff.data.data.staff.filter((s) => s.role === role && s.status === 'active').length : null;
  return (
    <>
      <PageHeader title="Roles & permissions" description="What each staff role can do. The server enforces this on every request; denied attempts are recorded in the audit log." />
      <V2State q={q} what="Roles and permissions" skeleton="cards">{(d) => {
        const roles = d.roles.filter((r) => isRole(r.id));
        return (
        <div className="grid gap-5">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {roles.map((r) => (
              <article key={r.id} data-role-card={r.id} className={cn('rounded-lg border bg-card p-4', r.id === me.role && 'border-brand')}>
                <header className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold">{r.label}</h2>{r.id === me.role && <span className="text-xs font-medium text-brand">Your role</span>}</header>
                <p className="mt-2 text-sm text-muted-foreground">{r.description}</p>
                {count(r.id) !== null && <p className="tnum mt-3 border-t pt-2 text-xs text-ink-4">{count(r.id)} active staff</p>}
              </article>
            ))}
          </div>
          <Section title="Permissions" description="A check means the role can do it." id="matrix">
            <Table>
              <caption className="sr-only">Permissions by role</caption>
              <TableHeader><TableRow><TableHead>Action</TableHead>{roles.map((r) => <TableHead key={r.id} className={cn('w-28 text-center', r.id === me.role && 'text-brand')}><RolePill role={r.id} /></TableHead>)}</TableRow></TableHeader>
              <TableBody>
                {d.permissions.map((p) => (
                  <TableRow key={p.id} data-perm={p.id}>
                    <TableCell>{p.label}</TableCell>
                    {roles.map((r) => { const yes = (r.permissions as string[]).includes(p.id); return (
                      <TableCell key={r.id} className={cn('text-center', r.id === me.role && 'bg-brand-tint/50')}>
                        {yes ? <Check className="mx-auto size-4 text-ok" aria-hidden /> : <Minus className="mx-auto size-4 text-ink-4" aria-hidden />}
                        <span className="sr-only">{yes ? `${ROLE_LABEL[r.id]} can` : `${ROLE_LABEL[r.id]} cannot`}</span>
                      </TableCell>); })}
                  </TableRow>))}
              </TableBody>
            </Table>
          </Section>
          {d.fourEyes.length > 0 && (
            <Section title="Two people needed" description="These actions only happen after a second staff member approves." id="four-eyes">
              <ul className="divide-y">{d.fourEyes.map((f) => <li key={f.kind} className="px-4 py-3"><p className="text-sm font-medium">{f.label}</p><p className="text-sm text-muted-foreground">{f.rule}</p></li>)}</ul>
            </Section>
          )}
        </div>); }}</V2State>
    </>
  );
}
