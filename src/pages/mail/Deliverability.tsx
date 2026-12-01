import { useState } from 'react';
import { Link } from 'react-router';
import { RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { EmptyState, Spinner } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Pill, type Tone } from '@/components/Pill';
import { V2State } from '@/components/V2State';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorMessage, useAction } from '@/lib/api/hooks';
import { BOUNCE_LABEL, FEEDBACK_LABEL, LEVEL_LABEL, blocklistApi, formatRate, levelTone, sharePct, useBlocklists, useBounces, useComplaints, useDeliverability, type Deliverability as D, type Level } from '@/lib/api/v2/mail';
import { formatDateTime, formatNumber, formatRelative } from '@/lib/format';
import { useToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const TEXT: Record<Tone, string> = { ok: 'text-foreground', warn: 'text-warn', bad: 'text-bad', neutral: 'text-foreground', brand: 'text-foreground' };

function Tile({ id, label, value, level, sub }: { id: string; label: string; value: string; level?: Level; sub: string }) {
  const tone = levelTone(level);
  return (
    <div data-tile={id} className="rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-muted-foreground">{label}</p>{level && <Pill tone={tone}>{LEVEL_LABEL[level]}</Pill>}</div>
      <p className={cn('tnum mt-2 text-[26px] font-semibold leading-none tracking-tight', TEXT[tone])}>{value}</p>
      <p className="mt-3 text-xs text-muted-foreground">{sub}</p>
    </div>
  );
}

function Blocklists() {
  const q = useBlocklists(); const toast = useToast();
  const check = useAction(() => blocklistApi.check(), { success: 'Blocklists checked.', invalidate: [['v2', 'deliverability']], toastError: false });
  return (
    <Section title="Blocklist checks" description="Our sending IPs and domains against public DNS blocklists, every 6 hours." id="blocklists"
      actions={<GatedButton perm="jobs.run" size="sm" variant="outline" disabled={check.isPending} onClick={() => check.mutate(undefined, { onError: (e) => toast.error(errorMessage(e)) })}>{check.isPending ? <Spinner /> : <RefreshCw />}Check now</GatedButton>}>
      <V2State q={q} what="Blocklist checks">{(b) => (
        <>
          <Table><caption className="sr-only">Blocklist results</caption><TableHeader><TableRow><TableHead>Target</TableHead><TableHead>Result</TableHead><TableHead>Lists checked</TableHead></TableRow></TableHeader>
            <TableBody>{b.targets.map((t) => (
              <TableRow key={t.target}><TableCell className="font-mono text-xs font-medium">{t.target}<span className="ms-2 font-sans text-ink-4">{t.kind === 'ip' ? 'Sending IP' : 'Domain'}</span></TableCell>
                <TableCell><Pill tone={t.status === 'clean' ? 'ok' : t.status === 'listed' ? 'bad' : 'warn'}>{t.status === 'clean' ? 'Not listed' : t.status === 'listed' ? 'Listed' : 'Could not check every list'}</Pill></TableCell>
                <TableCell className="whitespace-normal text-xs text-ink-2">{t.results.map((r) => `${r.name}: ${r.status === 'clean' ? 'clean' : r.status === 'listed' ? 'listed' : 'no answer'}`).join(' · ')}</TableCell></TableRow>))}</TableBody></Table>
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">Last checked {b.lastCheckedAt ? <span title={formatDateTime(b.lastCheckedAt)}>{formatRelative(b.lastCheckedAt)}</span> : 'never'}. {b.notes[0]}</p>
        </>)}</V2State>
    </Section>
  );
}

function Recent() {
  const bounces = useBounces(); const complaints = useComplaints();
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Section title="Recent bounces" description="Newest first, from the mail engine" id="bounces">
        <V2State q={bounces} what="Delivery events">{(d) => d.events.length === 0 ? <EmptyState title="No bounces recorded" className="py-8" /> : (
          <Table><caption className="sr-only">Recent bounces</caption><TableHeader><TableRow><TableHead>Recipient</TableHead><TableHead>Kind</TableHead><TableHead>Reply</TableHead><TableHead>When</TableHead></TableRow></TableHeader>
            <TableBody>{d.events.map((e) => <TableRow key={e.id}><TableCell className="max-w-48"><span className="block truncate font-mono text-xs">{e.recipient}</span></TableCell><TableCell>{e.class ? BOUNCE_LABEL[e.class] : '—'}</TableCell><TableCell className="max-w-56 whitespace-normal text-xs text-ink-2">{e.remoteReply}</TableCell><TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(e.at)}>{formatRelative(e.at)}</TableCell></TableRow>)}</TableBody></Table>)}</V2State>
      </Section>
      <Section title="Spam complaints" description="Feedback-loop reports from providers that send them" id="complaints">
        <V2State q={complaints} what="Complaints">{(d) => d.complaints.length === 0 ? <EmptyState title="No complaints received" body="Only some providers send feedback-loop reports; Gmail sends none." className="py-8" /> : (
          <Table><caption className="sr-only">Recent complaints</caption><TableHeader><TableRow><TableHead>Report</TableHead><TableHead>Sender</TableHead><TableHead>Reported by</TableHead><TableHead>When</TableHead></TableRow></TableHeader>
            <TableBody>{d.complaints.map((c, i) => <TableRow key={i}><TableCell>{FEEDBACK_LABEL[c.feedbackType] ?? c.feedbackType}</TableCell><TableCell className="max-w-48"><span className="block truncate font-mono text-xs">{c.sender}</span></TableCell><TableCell className="max-w-40"><span className="block truncate text-xs text-ink-2">{c.reporter}</span></TableCell><TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(c.receivedAt)}>{formatRelative(c.receivedAt)}</TableCell></TableRow>)}</TableBody></Table>)}</V2State>
      </Section>
    </div>
  );
}

function Body({ d }: { d: D }) {
  const p = d.platform; const live = p.available !== false;
  const dm = d.dmarc.reduce((a, x) => ({ m: a.m + x.messages, p: a.p + x.passing }), { m: 0, p: 0 });
  const classTotal = d.bounceClasses.reduce((a, c) => a + c.count, 0);
  const risky = d.organizations.filter((o) => o.complaintLevel === 'warning' || o.complaintLevel === 'critical' || o.bounceLevel === 'warning' || o.bounceLevel === 'critical' || o.dnsRegressions > 0);
  return (
    <div className="grid gap-5">
      {!live && <p role="status" data-deliverability-unavailable className="rounded-md bg-warn-tint px-3 py-2 text-sm text-warn">Bounce and complaint rates are not available. {p.reason}</p>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile id="complaints" label="Spam complaint rate" value={live ? formatRate(p.complaintRate) : '—'} level={live ? p.complaintLevel : undefined} sub={live ? `Warning at ${d.thresholds.complaintWarning}%, critical at ${d.thresholds.complaintCritical}% (Google’s guidelines)` : 'Needs delivery events from the mail engine'} />
        <Tile id="bounces" label="Bounce rate" value={live ? formatRate(p.bounceRate, 1) : '—'} level={live ? p.bounceLevel : undefined} sub={live ? `${formatRate(p.hardBounceRate, 1)} hard bounces · warning at ${d.thresholds.bounceWarning}%` : 'Needs delivery events from the mail engine'} />
        <Tile id="blocklists" label="Blocklists" value={`${d.blocklists.listedTargets} listed`} level={d.blocklists.listedTargets > 0 ? 'critical' : d.blocklists.incompleteTargets > 0 ? 'low_volume' : 'ok'} sub={d.blocklists.incompleteTargets > 0 ? `${d.blocklists.incompleteTargets} target could not be fully checked` : 'No sending IP or domain is listed'} />
        <Tile id="dmarc" label="DMARC pass rate" value={dm.m ? `${sharePct(dm.p, dm.m)}%` : '—'} level={dm.m ? (sharePct(dm.p, dm.m) >= 95 ? 'ok' : 'warning') : 'no_data'} sub={`${formatNumber(dm.m)} messages in aggregate reports`} />
      </div>
      <div className="flex items-center justify-between text-xs text-muted-foreground"><span>Last {d.days} days{live ? `: ${formatNumber((p.delivered ?? 0) + (p.bounced ?? 0))} recipients, ${formatNumber(p.complaints)} complaints` : ''}. Generated <span title={formatDateTime(d.generatedAt)}>{formatRelative(d.generatedAt)}</span>.</span></div>
      <Section title="Organizations at risk" description="Riskiest first. Judged only above 100 recipients in the period." id="at-risk">
        {!live ? <EmptyState title="Not available yet" body="Per-organization rates need the mail engine’s delivery events." className="py-8" /> : risky.length === 0 ? <EmptyState title="No sending problems detected" body="No organization is above a warning level." className="py-8" /> : (
          <Table><caption className="sr-only">Organizations at risk</caption><TableHeader><TableRow><TableHead>Organization</TableHead><TableHead className="text-end">Recipients</TableHead><TableHead className="text-end">Complaints</TableHead><TableHead className="text-end">Bounces</TableHead><TableHead>DNS</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{risky.map((o) => (
              <TableRow key={o.organization.id} data-risk={o.organization.id}><TableCell><Link to={`/organizations/${o.organization.id}`} className="font-medium hover:underline">{o.organization.name}</Link></TableCell>
                <TableCell className="tnum text-end">{formatNumber((o.delivered ?? 0) + (o.bounced ?? 0))}</TableCell>
                <TableCell className="tnum text-end"><span className={TEXT[levelTone(o.complaintLevel)]}>{formatRate(o.complaintRate)}</span> <span className="text-xs text-ink-4">({o.complaints})</span></TableCell>
                <TableCell className="tnum text-end"><span className={TEXT[levelTone(o.bounceLevel)]}>{formatRate(o.bounceRate, 1)}</span></TableCell>
                <TableCell>{o.dnsRegressions > 0 ? <Pill tone="bad" dot={false}>{o.dnsRegressions} used to pass</Pill> : <span className="text-ink-4">OK</span>}</TableCell>
                <TableCell className="text-end"><Button variant="ghost" size="sm" asChild><Link to="/safety/limits">Sending limits</Link></Button></TableCell></TableRow>))}</TableBody></Table>)}
      </Section>
      <div className="grid gap-5 xl:grid-cols-2">
        <Section title="Bounce classes" description="What the bounces were, and what to do about each" id="classes">
          <Table><caption className="sr-only">Bounce classes</caption><TableHeader><TableRow><TableHead>Class</TableHead><TableHead className="text-end">Bounces</TableHead><TableHead>What to do</TableHead></TableRow></TableHeader>
            <TableBody>{d.bounceClasses.map((c) => <TableRow key={c.class}><TableCell className="font-medium">{BOUNCE_LABEL[c.class] ?? c.label}</TableCell><TableCell className="tnum text-end">{formatNumber(c.count)}{classTotal > 0 && <span className="ms-1 text-xs text-ink-4">{sharePct(c.count, classTotal)}%</span>}</TableCell><TableCell className="whitespace-normal text-ink-2">{c.action}</TableCell></TableRow>)}</TableBody></Table>
        </Section>
        <Section title="Authentication and DMARC" description="Aggregate reports received for sending domains" id="dmarc">
          {d.dmarc.length === 0 ? <EmptyState title="No DMARC reports yet" className="py-8" /> : (
            <Table><caption className="sr-only">DMARC by domain</caption><TableHeader><TableRow><TableHead>Domain</TableHead><TableHead className="text-end">Messages</TableHead><TableHead className="text-end">Passing</TableHead><TableHead>Last report</TableHead></TableRow></TableHeader>
              <TableBody>{d.dmarc.map((x) => <TableRow key={x.domain}><TableCell className="font-mono text-xs font-medium">{x.domain}</TableCell><TableCell className="tnum text-end">{formatNumber(x.messages)}</TableCell><TableCell className="tnum text-end">{x.passRate === null ? '—' : <span className={x.passRate < 90 ? 'text-warn' : undefined}>{formatRate(x.passRate, 1)}</span>}</TableCell><TableCell className="whitespace-nowrap text-ink-2" title={x.lastReportAt ? formatDateTime(x.lastReportAt) : undefined}>{x.lastReportAt ? formatRelative(x.lastReportAt) : '—'}</TableCell></TableRow>)}</TableBody></Table>)}
        </Section>
      </div>
      <Blocklists />
      <Recent />
    </div>
  );
}

export default function Deliverability() {
  const [days, setDays] = useState('30'); const q = useDeliverability(Number(days));
  return (
    <>
      <PageHeader title="Deliverability" description="Reputation, bounces, complaints and authentication across the platform."
        actions={<><Select value={days} onValueChange={setDays}><SelectTrigger size="sm" className="w-36" aria-label="Period"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="7">Last 7 days</SelectItem><SelectItem value="30">Last 30 days</SelectItem><SelectItem value="90">Last 90 days</SelectItem></SelectContent></Select>
          <Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button></>} />
      <V2State q={q} what="Deliverability" skeleton="cards">{(d) => <Body d={d} />}</V2State>
    </>
  );
}
