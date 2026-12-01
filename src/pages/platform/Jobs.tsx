import { Fragment, useState } from 'react';
import { ChevronRight, Play, RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { Spinner } from '@/components/Feedback';
import { GatedButton } from '@/components/Gate';
import { Pill, type Tone } from '@/components/Pill';
import { V2State } from '@/components/V2State';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorMessage, useAction } from '@/lib/api/hooks';
import { runJob, useJobs, type JobDetail } from '@/lib/api/v2/platform';
import { formatDateTime, formatDuration, formatNumber, formatRelative } from '@/lib/format';
import { JOB_STATUS_LABEL } from '@/lib/labels';
import { useToast } from '@/lib/toast';
import { cn } from '@/lib/utils';

const TONE: Record<string, Tone> = { ok: 'ok', failing: 'bad', stale: 'warn', not_run: 'neutral', not_configured: 'neutral' };
const every = (s: number) => `Every ${formatDuration(s * 1000)}`;

function Row({ j, open, onToggle }: { j: JobDetail; open: boolean; onToggle: () => void }) {
  const toast = useToast();
  const run = useAction(() => runJob(j.id), { success: (r) => `${j.label}: ${r.outcome}`, invalidate: [['v2', 'jobs'], ['health'], ['audit']], toastError: false });
  return (
    <Fragment>
      <TableRow data-job={j.id}>
        <TableCell className="font-medium"><button type="button" onClick={onToggle} aria-expanded={open} className="inline-flex items-center gap-1 text-start hover:underline" aria-label={`${open ? 'Hide' : 'Show'} recent runs of ${j.label}`}><ChevronRight className={cn('size-3.5 text-ink-4 transition-transform', open && 'rotate-90')} aria-hidden />{j.label}</button></TableCell>
        <TableCell className="whitespace-nowrap text-ink-2">{every(j.everySeconds)}</TableCell>
        <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(j.lastRunAt)}>{formatRelative(j.lastRunAt)}</TableCell>
        <TableCell className="whitespace-normal"><Pill tone={TONE[j.status] ?? 'neutral'}>{JOB_STATUS_LABEL[j.status] ?? j.status}</Pill>{j.lastError && <p className="mt-1 max-w-80 break-words text-xs text-bad">{j.lastError}</p>}{j.failures24h > 0 && <p className="mt-1 text-xs text-ink-4">{j.failures24h} failures in 24 h</p>}</TableCell>
        <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(j.lastOkAt)}>{formatRelative(j.lastOkAt)}</TableCell>
        <TableCell className="tnum text-end">{formatNumber(j.runs)}</TableCell>
        <TableCell className="text-end">{j.runnable ? <GatedButton perm="jobs.run" size="sm" variant="outline" disabled={run.isPending} onClick={() => run.mutate(undefined, { onError: (e) => toast.error(errorMessage(e)) })} aria-label={`Run now: ${j.label}`}>{run.isPending ? <Spinner /> : <Play />}Run now</GatedButton> : <span className="text-xs text-ink-4" title={j.notRunnableReason ?? undefined}>Scheduled only</span>}</TableCell>
      </TableRow>
      {open && <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={7} className="whitespace-normal py-3">
        <p className="mb-2 text-xs font-medium text-muted-foreground">Last runs</p>
        <ul className="grid gap-1 text-xs" aria-label={`Recent runs of ${j.label}`}>{j.history.map((h, i) => <li key={i} className="flex flex-wrap gap-x-3"><span className="w-36 text-ink-2" title={formatDateTime(h.at)}>{formatRelative(h.at)}</span><span className={h.ok ? 'text-ok' : 'text-bad'}>{h.ok ? 'Succeeded' : 'Failed'}</span><span className="text-ink-4">{h.trigger === 'manual' ? `Run by ${h.by}` : 'Scheduled'}{h.seconds ? ` · ${h.seconds} s` : ''}</span>{h.error && <span className="text-bad">{h.error}</span>}</li>)}</ul>
      </TableCell></TableRow>}
    </Fragment>
  );
}

export default function Jobs() {
  const q = useJobs(); const [openId, setOpenId] = useState<string | null>(null);
  const jobs = q.data?.available ? q.data.data.jobs : [];
  const bad = jobs.filter((j) => j.status === 'failing' || j.status === 'stale').length;
  return (
    <>
      <PageHeader title="Background jobs" description="Scheduled platform work: domain checks, deliverability, blocklists, the queue sampler, retention and purges."
        actions={<><span className="text-xs text-muted-foreground">{jobs.length ? (bad ? `${bad} of ${jobs.length} need attention` : `All ${jobs.length} healthy`) : ''}</span><Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button></>} />
      <V2State q={q} what="Background jobs">{(d) => (
        <Section title="Jobs" description={`${d.historyKept} Jobs that close or delete organizations only run on their schedule.`} id="jobs">
          <Table>
            <caption className="sr-only">Background jobs</caption>
            <TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Schedule</TableHead><TableHead>Last run</TableHead><TableHead>Result</TableHead><TableHead>Last success</TableHead><TableHead className="text-end">Runs</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{d.jobs.map((j) => <Row key={j.id} j={j} open={openId === j.id} onToggle={() => setOpenId(openId === j.id ? null : j.id)} />)}</TableBody>
          </Table>
        </Section>)}</V2State>
    </>
  );
}
