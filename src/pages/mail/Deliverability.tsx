import { useState } from 'react';
import { Link } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { RateChart } from '@/components/charts/RateChart';
import { EmptyState, Spinner } from '@/components/Feedback';
import { Pill, type Tone } from '@/components/Pill';
import { V2State } from '@/components/V2State';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { complaintTone, sharePct, useDeliverability, type Deliverability as D } from '@/lib/api/v2/mail';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { cn } from '@/lib/utils';

const TONE_TEXT = { ok: 'text-foreground', warn: 'text-warn', bad: 'text-bad' } as const;
const TONE_PILL: Record<'ok' | 'warn' | 'bad', [Tone, string]> = { ok: ['ok', 'Healthy'], warn: ['warn', 'Above warning level'], bad: ['bad', 'Critical'] };

function Tile({ id, label, value, tone, pill, sub }: { id: string; label: string; value: string; tone: 'ok' | 'warn' | 'bad'; pill: string; sub: string }) {
  return (
    <div data-tile={id} className="rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-muted-foreground">{label}</p><Pill tone={tone}>{pill}</Pill></div>
      <p className={cn('tnum mt-2 text-[26px] font-semibold leading-none tracking-tight', TONE_TEXT[tone])}>{value}</p>
      <p className="mt-3 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

function Body({ d }: { d: D }) {
  const [days, setDays] = useState<14 | 30>(30);
  const trend = d.trend.slice(-days);
  const ct = complaintTone(d.complaintRate, d.thresholds);
  const authPct = sharePct(d.authentication.passing, d.authentication.total);
  const authTone = authPct >= 95 ? 'ok' : authPct >= 85 ? 'warn' : 'bad';
  const bounceTone = d.hardBounceRate >= 5 ? 'bad' : d.hardBounceRate >= 2.5 ? 'warn' : 'ok';
  const blTone = d.blocklist.listed > 0 ? 'bad' : 'ok';
  const classTotal = d.bounceClasses.reduce((a, c) => a + c.count, 0);
  const failing = d.atRisk.filter((a) => a.regression);
  return (
    <div className="grid gap-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile id="complaints" label="Spam complaint rate" value={`${d.complaintRate.toFixed(2)}%`} tone={ct} pill={TONE_PILL[ct][1]} sub={`Warning at ${d.thresholds.complaintWarn.toFixed(2)}%, critical at ${d.thresholds.complaintCritical.toFixed(2)}%`} />
        <Tile id="bounces" label="Hard bounce rate" value={`${d.hardBounceRate.toFixed(1)}%`} tone={bounceTone} pill={bounceTone === 'ok' ? 'Healthy' : bounceTone === 'warn' ? 'Elevated' : 'High'} sub="Share of outbound mail to addresses that do not exist" />
        <Tile id="blocklists" label="Blocklists" value={d.blocklist.listed === 0 ? 'Clean' : `${d.blocklist.listed} listed`} tone={blTone} pill={blTone === 'ok' ? 'Not listed' : 'Listed'} sub={`${d.blocklist.monitored} sending addresses and domains monitored`} />
        <Tile id="auth" label="Authentication" value={`${authPct}%`} tone={authTone} pill={authTone === 'ok' ? 'Healthy' : 'Needs attention'} sub={`${d.authentication.passing} of ${d.authentication.total} active domains pass SPF, DKIM and DMARC`} />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Spam complaint rate" description="Share of delivered mail reported as spam, by day" id="trend-complaints"
          actions={<div role="group" aria-label="Period" className="flex gap-1">{([14, 30] as const).map((n) => <Button key={n} size="xs" variant={days === n ? 'default' : 'outline'} aria-pressed={days === n} onClick={() => setDays(n)}>{n} days</Button>)}</div>}>
          <div className="p-4"><RateChart label="Spam complaint rate" points={trend.map((t) => ({ date: t.day, value: t.complaintRate }))} thresholds={[{ value: d.thresholds.complaintWarn, label: 'Warning', tone: 'warn' }, { value: d.thresholds.complaintCritical, label: 'Critical', tone: 'bad' }]} /></div>
        </Section>
        <Section title="Hard bounce rate" description="Share of outbound mail refused because the address does not exist" id="trend-bounces">
          <div className="p-4"><RateChart label="Hard bounce rate" digits={1} points={trend.map((t) => ({ date: t.day, value: t.hardBounceRate }))} thresholds={[{ value: 5, label: 'Needs action', tone: 'bad' }]} /></div>
        </Section>
      </div>

      <Section title="Organizations at risk" description="Highest complaint and bounce rates over the last 7 days, with enough volume to matter" id="at-risk">
        {d.atRisk.length === 0 ? <EmptyState title="No sending problems detected" body="No organization is above the warning thresholds." /> : (
          <Table>
            <caption className="sr-only">Organizations at risk</caption>
            <TableHeader><TableRow><TableHead>Organization</TableHead><TableHead className="text-end">Sent, 7 days</TableHead><TableHead className="text-end">Complaints</TableHead><TableHead className="text-end">Bounces</TableHead><TableHead>Domain records</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>
              {d.atRisk.map((a) => (
                <TableRow key={a.workspaceId} data-at-risk={a.workspaceId}>
                  <TableCell><Link to={`/organizations/${a.workspaceId}`} className="font-medium hover:underline">{a.name}</Link><span className="block font-mono text-xs text-ink-4">{a.domain}</span></TableCell>
                  <TableCell className="tnum text-end">{formatNumber(a.sent7d)}</TableCell>
                  <TableCell className={cn('tnum text-end', TONE_TEXT[complaintTone(a.complaintRate, d.thresholds)])}>{a.complaintRate.toFixed(2)}%</TableCell>
                  <TableCell className="tnum text-end">{a.bounceRate.toFixed(1)}%</TableCell>
                  <TableCell className="whitespace-normal">{a.regression ? <Pill tone="bad">{a.regression}</Pill> : <span className="text-ink-4">No problems</span>}</TableCell>
                  <TableCell className="text-end"><div className="flex justify-end gap-1.5"><Button asChild size="sm" variant="outline"><Link to={`/organizations/${a.workspaceId}`} aria-label={`Open organization ${a.name}`}>Open organization</Link></Button><Button asChild size="sm" variant="outline"><Link to={`/safety/limits?org=${a.workspaceId}`} aria-label={`Restrict sending for ${a.name}`}>Restrict sending</Link></Button></div></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>

      <div className="grid gap-5 xl:grid-cols-[3fr_2fr]">
        <Section title="Bounce classes" description="Why mail was refused, and what to do about it" id="bounce-classes">
          <Table>
            <caption className="sr-only">Bounce classes</caption>
            <TableHeader><TableRow><TableHead>Class</TableHead><TableHead className="text-end">Last 7 days</TableHead><TableHead>What to do</TableHead></TableRow></TableHeader>
            <TableBody>{d.bounceClasses.map((c) => (
              <TableRow key={c.id}><TableCell className="font-medium">{c.label}</TableCell><TableCell className="tnum text-end">{formatNumber(c.count)}<span className="ms-1 text-xs text-ink-4">{sharePct(c.count, classTotal)}%</span></TableCell><TableCell className="max-w-md whitespace-normal text-ink-2">{c.suggestedAction}</TableCell></TableRow>
            ))}</TableBody>
          </Table>
        </Section>
        <div className="grid content-start gap-5">
          <Section title="Authentication and DMARC" description="Active domains that fail SPF, DKIM or DMARC checks" id="auth-dmarc">
            <div className="p-4 text-sm">
              <p><b className="tnum font-semibold">{d.authentication.passing}</b> of <b className="tnum font-semibold">{d.authentication.total}</b> active domains pass all three.</p>
              {failing.length > 0 ? <ul className="mt-3 grid gap-2" aria-label="Domains with authentication problems">{failing.map((f) => <li key={f.workspaceId} className="flex flex-wrap items-center gap-2"><Link to={`/organizations/${f.workspaceId}/domains`} className="inline-flex min-h-6 items-center font-mono text-xs hover:underline">{f.domain}</Link><span className="text-xs text-bad">{f.regression}</span></li>)}</ul> : <p className="mt-2 text-muted-foreground">No authentication regressions.</p>}
            </div>
          </Section>
          <Section title="Blocklist checks" description="Whether our sending addresses appear on public blocklists" id="rbl">
            <ul className="divide-y">{d.rbl.map((r) => (
              <li key={r.target} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span><span className="font-mono text-xs">{r.target}</span><span className="ms-2 text-xs text-ink-4">{r.kind === 'ip' ? 'Sending address' : 'Domain'}</span></span>
                <span className="flex items-center gap-3"><span className="text-xs text-ink-4" title={formatDateTime(r.checkedAt)}>{formatRelative(r.checkedAt)}</span><Pill tone={r.listed ? 'bad' : 'ok'}>{r.listed ? 'Listed' : 'Not listed'}</Pill></span>
              </li>))}</ul>
          </Section>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Thresholds follow Google’s published sender guidance. Checked <span title={formatDateTime(d.checkedAt)}>{formatRelative(d.checkedAt)}</span>.</p>
    </div>
  );
}

export default function Deliverability() {
  const q = useDeliverability();
  return (
    <>
      <PageHeader title="Deliverability" description="Reputation, bounces, complaints and authentication across the platform."
        actions={<Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button>} />
      <V2State q={q} what="Deliverability reporting" skeleton="cards">{(d) => <Body d={d} />}</V2State>
    </>
  );
}
