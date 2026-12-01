import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { EmptyState } from '@/components/Feedback';
import { Pill } from '@/components/Pill';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { WorkspaceDetail } from '@/lib/api/types';
import { roleLabel } from '@/lib/labels';
import { formatBytes, formatDate } from '@/lib/format';

export function OrgPeople({ ws }: { ws: WorkspaceDetail }) {
  const [term, setTerm] = useState(''); const [twoFactor, setTwoFactor] = useState('any'); const [status, setStatus] = useState('any');
  const rows = useMemo(() => ws.people.filter((p) => (!term || `${p.name ?? ''} ${p.email}`.toLowerCase().includes(term.toLowerCase())) && (twoFactor === 'any' || (twoFactor === 'on') === p.twoFactor) && (status === 'any' || (status === 'suspended') === p.suspended)), [ws.people, term, twoFactor, status]);
  return (
    <div className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter people">
        <div className="relative w-64"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search name or email" aria-label="Search people" className="h-8 ps-8" /></div>
        <Select value={twoFactor} onValueChange={setTwoFactor}><SelectTrigger size="sm" className="w-44" aria-label="Two-step sign-in"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="any">Any two-step state</SelectItem><SelectItem value="on">Two-step on</SelectItem><SelectItem value="off">Two-step off</SelectItem></SelectContent></Select>
        <Select value={status} onValueChange={setStatus}><SelectTrigger size="sm" className="w-40" aria-label="Status"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="any">Any status</SelectItem><SelectItem value="active">Active</SelectItem><SelectItem value="suspended">Suspended</SelectItem></SelectContent></Select>
        <p className="ms-auto text-xs text-muted-foreground">Read-only. People manage themselves in the customer app.</p>
      </div>
      {rows.length === 0 ? <EmptyState title="No people match" body="Clear a filter to see everyone." /> : (
        <Table>
          <caption className="sr-only">People in {ws.name}, {rows.length} shown</caption>
          <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead>Two-step</TableHead><TableHead className="text-end">Storage</TableHead><TableHead>Joined</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((p) => (
            <TableRow key={p.email}>
              <TableCell className="max-w-64"><span className="block truncate font-medium">{p.name ?? p.email}</span>{p.name && <span className="block truncate text-xs text-ink-4">{p.email}</span>}</TableCell>
              <TableCell>{roleLabel(p.role)}</TableCell>
              <TableCell><Pill tone={p.suspended ? 'warn' : 'ok'}>{p.suspended ? 'Suspended' : 'Active'}</Pill></TableCell>
              <TableCell>{p.twoFactor ? 'On' : <span className="text-warn">Off</span>}</TableCell>
              <TableCell className="tnum text-end text-ink-2">{p.usedBytes === null ? '—' : formatBytes(p.usedBytes)}</TableCell>
              <TableCell className="text-ink-2">{p.createdAt ? formatDate(p.createdAt) : '—'}</TableCell>
            </TableRow>))}</TableBody>
        </Table>
      )}
    </div>
  );
}
