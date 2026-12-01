import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Pencil, Search } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { V2State } from '@/components/V2State';
import { EmptyState, Spinner } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Kpi } from '@/components/Kpi';
import { Pill } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorMessage, useAction } from '@/lib/api/hooks';
import { parseLimit, setSendingLimit, useSendingLimits, type LimitRow } from '@/lib/api/v2/safety';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';

function UsageBar({ pct }: { pct: number }) {
  const tone = pct >= 90 ? 'bg-bad' : pct >= 70 ? 'bg-warn' : 'bg-brand';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 rounded-full bg-muted" role="progressbar" aria-label="Share of the daily limit used" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><div className={cn('h-full rounded-full', tone)} style={{ width: `${Math.min(100, pct)}%` }} /></div>
      <span className="tnum w-12 text-end text-xs text-ink-2">{pct}%</span>
    </div>
  );
}

export default function Limits() {
  const q = useSendingLimits();
  const [term, setTerm] = useState(''); const [only, setOnly] = useState(false); const [edit, setEdit] = useState<LimitRow | null>(null);
  return (
    <>
      <PageHeader title="Sending limits" description="How many messages each organization may send per day. Custom limits override the defaults." />
      <V2State q={q} what="Sending limits" skeleton="cards">
        {(d) => {
          const rows = d.organizations.filter((o) => (!only || o.dailyLimit !== null) && (!term.trim() || o.name.toLowerCase().includes(term.trim().toLowerCase())));
          const restricted = d.organizations.filter((o) => o.dailyLimit !== null).length;
          return (
            <div className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <Kpi id="limit-unverified" label="Default, domain not proven" value={formatNumber(d.defaults.unverifiedDaily)} sub="messages per day" />
                <Kpi id="limit-verified" label="Default, domain proven" value={formatNumber(d.defaults.verifiedDaily)} sub="messages per day" />
                <Kpi id="limit-restricted" label="Organizations with a custom limit" value={formatNumber(restricted)} sub={`of ${formatNumber(d.organizations.length)} organizations`} />
              </div>
              <Section title="Organizations" description="Highest use of the daily limit first." id="limits">
                <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter organizations">
                  <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search organization" aria-label="Search organizations" className="h-8 ps-8" /></div>
                  <Button size="sm" variant={only ? 'default' : 'outline'} aria-pressed={only} onClick={() => setOnly(!only)}>Custom limits only</Button>
                </div>
                {rows.length === 0 ? <EmptyState title="No organizations match" /> : (
                  <Table>
                    <caption className="sr-only">Sending limits by organization</caption>
                    <TableHeader><TableRow><TableHead>Organization</TableHead><TableHead className="text-end">Sent, 24 h</TableHead><TableHead className="text-end">Daily limit</TableHead><TableHead>Used</TableHead><TableHead>Why</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                    <TableBody>
                      {rows.map((o) => (
                        <TableRow key={o.workspaceId} data-row={o.workspaceId}>
                          <TableCell><Link to={`/organizations/${o.workspaceId}`} className="font-medium hover:underline">{o.name}</Link></TableCell>
                          <TableCell className="tnum text-end">{formatNumber(o.sent24h)}</TableCell>
                          <TableCell className="tnum whitespace-nowrap text-end">{formatNumber(o.effectiveLimit)} {o.dailyLimit !== null ? <Pill tone="warn" dot={false} className="ms-1">Restricted</Pill> : <span className="ms-1 text-xs text-ink-4">default</span>}</TableCell>
                          <TableCell><UsageBar pct={o.usedPercent} /></TableCell>
                          <TableCell className="max-w-64 whitespace-normal text-xs text-ink-2">{o.reason ? <>{o.reason}<span className="block text-ink-4" title={o.updatedAt ? formatDateTime(o.updatedAt) : undefined}>{o.setBy} · {formatRelative(o.updatedAt)}</span></> : <span className="text-ink-4">—</span>}</TableCell>
                          <TableCell className="text-end"><GatedButton perm="limits.edit" variant="ghost" size="sm" onClick={() => setEdit(o)} aria-label={`Change the sending limit for ${o.name}`}><Pencil />Change</GatedButton></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Section>
            </div>
          );
        }}
      </V2State>
      <EditLimit row={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function EditLimit({ row, onClose }: { row: LimitRow | null; onClose: () => void }) {
  const [value, setValue] = useState(''); const [reason, setReason] = useState(''); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (row) { setValue(row.dailyLimit === null ? '' : String(row.dailyLimit)); setReason(''); setErr(null); } }, [row]);
  const save = useAction((v: { dailyLimit: number | null; reason: string }) => setSendingLimit(row!.workspaceId, v), { success: (r) => (r.dailyLimit === null ? `${r.name} is back on the default limit.` : `${r.name} is limited to ${formatNumber(r.dailyLimit)} messages a day.`), invalidate: [['v2'], ['audit']], toastError: false });
  const parsed = useMemo(() => parseLimit(value), [value]);
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        {row && (
          <form className="contents" onSubmit={(e) => { e.preventDefault(); if (!parsed.ok) return; setErr(null); save.mutate({ dailyLimit: parsed.value, reason: reason.trim() }, { onSuccess: onClose, onError: (x) => setErr(errorMessage(x)) }); }}>
            <DialogHeader><DialogTitle>Sending limit for {row.name}</DialogTitle><DialogDescription>Messages per day. Leave empty to use the default ({formatNumber(row.effectiveLimit)} now). Takes effect straight away and is recorded in the audit log.</DialogDescription></DialogHeader>
            <div className="grid gap-1.5"><Label htmlFor="lim-value">Daily limit</Label><Input id="lim-value" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Default" className="w-40" aria-invalid={!parsed.ok} aria-describedby={parsed.ok ? undefined : 'lim-err'} />{!parsed.ok && <p id="lim-err" className="text-xs text-bad">Enter a whole number from 0 to 1,000,000, or leave empty.</p>}</div>
            <div className="grid gap-1.5"><Label htmlFor="lim-reason">Reason</Label><Textarea id="lim-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="e.g. Complaint rate above 0.3% on Friday" /></div>
            {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
            <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!parsed.ok || !reason.trim() || save.isPending}>{save.isPending && <Spinner />}Save limit</Button></DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
