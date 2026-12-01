import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Pencil, Search } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { V2State } from '@/components/V2State';
import { EmptyState, Spinner } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Pill } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorMessage, useAction } from '@/lib/api/hooks';
import { TIER_LABEL, limitsApi, parseLimit, useLimits, type LimitDefaults, type LimitsResponse, type Tier } from '@/lib/api/v2/safety';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';

type Row = LimitsResponse['organizations'][number];
const TIERS: Tier[] = ['unverified', 'new', 'established'];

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
  const q = useLimits();
  const [term, setTerm] = useState(''); const [only, setOnly] = useState(false); const [edit, setEdit] = useState<Row | null>(null); const [editDefaults, setEditDefaults] = useState(false);
  return (
    <>
      <PageHeader title="Sending limits" description="How many messages each organization may send per hour and per day. Every organization is in a tier; staff can override one."
        actions={<GatedButton perm="limits.manage" size="sm" variant="outline" onClick={() => setEditDefaults(true)}>Change defaults</GatedButton>} />
      <V2State q={q} what="Sending limits" skeleton="cards">
        {(d) => {
          const pct = (o: Row) => (o.limits.daily ? Math.round((o.limits.usage.last24h / o.limits.daily) * 100) : 0);
          const rows = d.organizations.filter((o) => (!only || o.limits.override) && (!term.trim() || o.name.toLowerCase().includes(term.trim().toLowerCase())));
          return (
            <div className="grid gap-5">
              <div className="grid gap-4 sm:grid-cols-3" data-defaults>
                {TIERS.map((t) => (
                  <div key={t} data-kpi={`tier-${t}`} className="rounded-lg border bg-card p-4"><p className="text-xs font-medium text-muted-foreground">{TIER_LABEL[t]}{t === 'new' ? ` (first ${d.defaults.newDays} days)` : ''}</p>
                    <p className="tnum mt-2 text-[26px] font-semibold leading-none tracking-tight">{formatNumber(d.defaults[t].daily)}<span className="ms-1 text-sm font-normal text-muted-foreground">a day</span></p><p className="mt-3 text-xs text-muted-foreground">{formatNumber(d.defaults[t].hourly)} an hour</p></div>))}
              </div>
              <Section title="Organizations" description="Highest use of the daily limit first." id="limits">
                <div className="flex flex-wrap items-center gap-2 border-b p-3" role="search" aria-label="Filter organizations">
                  <div className="relative w-72"><Search className="pointer-events-none absolute start-2.5 top-2 size-3.5 text-muted-foreground" aria-hidden /><Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search organizations" aria-label="Search organizations" className="h-8 ps-8" /></div>
                  <Button size="sm" variant={only ? 'default' : 'outline'} aria-pressed={only} onClick={() => setOnly(!only)}>Overrides only<span className="tnum opacity-70">{d.organizations.filter((o) => o.limits.override).length}</span></Button>
                </div>
                {rows.length === 0 ? <EmptyState title="No organizations match" /> : (
                  <Table>
                    <caption className="sr-only">Sending limits by organization</caption>
                    <TableHeader><TableRow><TableHead>Organization</TableHead><TableHead>Tier</TableHead><TableHead className="text-end">Sent, 24 h</TableHead><TableHead className="text-end">Daily limit</TableHead><TableHead>Used</TableHead><TableHead>Why</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
                    <TableBody>
                      {rows.map((o) => (
                        <TableRow key={o.id} data-row={o.id}>
                          <TableCell><Link to={`/organizations/${o.id}`} className="font-medium hover:underline">{o.name}</Link></TableCell>
                          <TableCell className="text-ink-2">{TIER_LABEL[o.limits.tier]}</TableCell>
                          <TableCell className="tnum text-end">{formatNumber(o.limits.usage.last24h)}</TableCell>
                          <TableCell className="tnum whitespace-nowrap text-end">{formatNumber(o.limits.daily)}{o.limits.override ? <Pill tone="warn" dot={false} className="ms-2">Override</Pill> : null}<span className="block text-xs text-ink-4">{formatNumber(o.limits.hourly)} an hour</span></TableCell>
                          <TableCell><UsageBar pct={pct(o)} /></TableCell>
                          <TableCell className="max-w-64 whitespace-normal text-xs text-ink-2">{o.limits.override ? <>{o.limits.override.reason}<span className="block text-ink-4" title={formatDateTime(o.limits.override.setAt)}>{o.limits.override.setBy} · {formatRelative(o.limits.override.setAt)}</span></> : <span className="text-ink-4">Tier default</span>}</TableCell>
                          <TableCell className="text-end"><GatedButton perm="limits.manage" variant="ghost" size="sm" onClick={() => setEdit(o)} aria-label={`Change the sending limit for ${o.name}`}><Pencil />Change</GatedButton></TableCell>
                        </TableRow>))}
                    </TableBody>
                  </Table>)}
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">{d.enforcement}</p>
              </Section>
              <EditDefaults open={editDefaults} onClose={() => setEditDefaults(false)} d={d.defaults} />
            </div>
          );
        }}
      </V2State>
      <EditLimit row={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function EditLimit({ row, onClose }: { row: Row | null; onClose: () => void }) {
  const [daily, setDaily] = useState(''); const [hourly, setHourly] = useState(''); const [reason, setReason] = useState(''); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (row) { setDaily(row.limits.override?.daily == null ? '' : String(row.limits.override.daily)); setHourly(row.limits.override?.hourly == null ? '' : String(row.limits.override.hourly)); setReason(''); setErr(null); } }, [row]);
  const inv = [['v2', 'limits'], ['v2', 'restrictions'], ['audit']];
  const save = useAction((v: { daily: number | null; hourly: number | null; reason: string }) => limitsApi.setOrg(row!.id, v), { success: 'Sending limit saved.', invalidate: inv, toastError: false });
  const reset = useAction((r: string) => limitsApi.resetOrg(row!.id, r), { success: 'Back on the tier default.', invalidate: inv, toastError: false });
  const pd = useMemo(() => parseLimit(daily), [daily]); const ph = useMemo(() => parseLimit(hourly), [hourly]);
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        {row && (
          <form className="contents" onSubmit={(e) => { e.preventDefault(); if (!pd.ok || !ph.ok) return; setErr(null); save.mutate({ daily: pd.value, hourly: ph.value, reason: reason.trim() }, { onSuccess: onClose, onError: (x) => setErr(errorMessage(x)) }); }}>
            <DialogHeader><DialogTitle>Sending limit for {row.name}</DialogTitle><DialogDescription>Tier default: {formatNumber(row.limits.tierDefault.daily)} a day, {formatNumber(row.limits.tierDefault.hourly)} an hour. Leave a field empty to keep the default. Takes effect straight away and is recorded in the audit log.</DialogDescription></DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5"><Label htmlFor="lim-daily">Per day</Label><Input id="lim-daily" inputMode="numeric" value={daily} onChange={(e) => setDaily(e.target.value)} placeholder="Default" aria-invalid={!pd.ok} /></div>
              <div className="grid gap-1.5"><Label htmlFor="lim-hourly">Per hour</Label><Input id="lim-hourly" inputMode="numeric" value={hourly} onChange={(e) => setHourly(e.target.value)} placeholder="Default" aria-invalid={!ph.ok} /></div>
            </div>
            {(!pd.ok || !ph.ok) && <p role="alert" className="text-xs text-bad">Use whole numbers from 0 to 1,000,000.</p>}
            <div className="grid gap-1.5"><Label htmlFor="lim-reason">Reason</Label><Textarea id="lim-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} placeholder="e.g. Complaint rate above 0.3% on Friday" /></div>
            {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
            <DialogFooter>{row.limits.override && <Button type="button" variant="ghost" className="me-auto" disabled={!reason.trim() || reset.isPending} onClick={() => reset.mutate(reason.trim(), { onSuccess: onClose, onError: (x) => setErr(errorMessage(x)) })}>Remove override</Button>}<Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!pd.ok || !ph.ok || !reason.trim() || save.isPending}>{save.isPending && <Spinner />}Save limit</Button></DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditDefaults({ open, onClose, d }: { open: boolean; onClose: () => void; d: LimitDefaults }) {
  const [v, setV] = useState<Record<string, string>>({}); const [reason, setReason] = useState(''); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setV(Object.fromEntries(TIERS.flatMap((t) => [[`${t}.daily`, String(d[t].daily)], [`${t}.hourly`, String(d[t].hourly)]]).concat([['newDays', String(d.newDays)]]))); setReason(''); setErr(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = useAction((b: Parameters<typeof limitsApi.setDefaults>[0]) => limitsApi.setDefaults(b), { success: 'Default limits saved.', invalidate: [['v2', 'limits'], ['audit']], toastError: false });
  const num = (k: string) => (/^\d+$/.test(v[k] ?? '') ? Number(v[k]) : NaN); const ok = Object.keys(v).every((k) => Number.isFinite(num(k))) && !!reason.trim();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form className="contents" onSubmit={(e) => { e.preventDefault(); setErr(null); save.mutate({ unverified: { daily: num('unverified.daily'), hourly: num('unverified.hourly') }, new: { daily: num('new.daily'), hourly: num('new.hourly') }, established: { daily: num('established.daily'), hourly: num('established.hourly') }, newDays: num('newDays'), reason: reason.trim() }, { onSuccess: onClose, onError: (x) => setErr(errorMessage(x)) }); }}>
          <DialogHeader><DialogTitle>Default limits</DialogTitle><DialogDescription>Applies to every organization in the tier that has no override.</DialogDescription></DialogHeader>
          {TIERS.map((t) => <div key={t} className="grid grid-cols-[8rem_1fr_1fr] items-end gap-3"><span className="pb-2 text-sm">{TIER_LABEL[t]}</span>
            <div className="grid gap-1"><Label htmlFor={`d-${t}-d`} className="text-xs">Per day</Label><Input id={`d-${t}-d`} inputMode="numeric" value={v[`${t}.daily`] ?? ''} onChange={(e) => setV({ ...v, [`${t}.daily`]: e.target.value })} /></div>
            <div className="grid gap-1"><Label htmlFor={`d-${t}-h`} className="text-xs">Per hour</Label><Input id={`d-${t}-h`} inputMode="numeric" value={v[`${t}.hourly`] ?? ''} onChange={(e) => setV({ ...v, [`${t}.hourly`]: e.target.value })} /></div></div>)}
          <div className="grid gap-1.5"><Label htmlFor="d-days">Days an organization counts as new</Label><Input id="d-days" inputMode="numeric" value={v.newDays ?? ''} onChange={(e) => setV({ ...v, newDays: e.target.value })} className="w-28" /></div>
          <div className="grid gap-1.5"><Label htmlFor="d-reason">Reason</Label><Textarea id="d-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          {err && <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{err}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ok || save.isPending}>{save.isPending && <Spinner />}Save defaults</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
