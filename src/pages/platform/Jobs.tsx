import { RefreshCw } from 'lucide-react';
import { PageHeader, Section } from '@/components/PageHeader';
import { EmptyState, ErrorState, Spinner, TableSkeleton } from '@/components/Feedback';
import { Pill, type Tone } from '@/components/Pill';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useHealth } from '@/lib/api/hooks';
import { formatDateTime, formatDuration, formatNumber, formatRelative } from '@/lib/format';
import { JOB_STATUS_LABEL } from '@/lib/labels';

const TONE: Record<string, Tone> = { ok: 'ok', failing: 'bad', stale: 'warn', unknown: 'neutral' };
const every = (s: number) => `Every ${formatDuration(s * 1000)}`;

export default function Jobs() {
  const q = useHealth(); const jobs = q.data?.jobs ?? [];
  const bad = jobs.filter((j) => j.status === 'failing' || j.status === 'stale').length;
  return (
    <>
      <PageHeader title="Background jobs" description="Scheduled platform work: domain checks, deliverability checks, retention and purges."
        actions={<><span className="text-xs text-muted-foreground">{q.data ? (bad ? `${bad} of ${jobs.length} need attention` : `All ${jobs.length} healthy`) : ''}</span><Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button></>} />
      <Section title="Jobs" id="jobs">
        {q.isPending ? <TableSkeleton rows={7} cols={6} /> : q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} className="m-4" />
          : jobs.length === 0 ? <EmptyState title="No jobs reported" body="This server does not report its scheduled work." /> : (
            <Table>
              <caption className="sr-only">Background jobs</caption>
              <TableHeader><TableRow><TableHead>Job</TableHead><TableHead>Schedule</TableHead><TableHead>Last run</TableHead><TableHead>Result</TableHead><TableHead>Last success</TableHead><TableHead className="text-end">Runs</TableHead></TableRow></TableHeader>
              <TableBody>{jobs.map((j) => (
                <TableRow key={j.id} data-job={j.id}>
                  <TableCell className="font-medium" title={j.id}>{j.label}</TableCell>
                  <TableCell className="whitespace-nowrap text-ink-2">{every(j.everySeconds)}</TableCell>
                  <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(j.lastRunAt)}>{formatRelative(j.lastRunAt)}</TableCell>
                  <TableCell className="whitespace-normal"><Pill tone={TONE[j.status] ?? 'neutral'}>{JOB_STATUS_LABEL[j.status] ?? j.status}</Pill>{j.lastError && <p className="mt-1 max-w-80 break-words text-xs text-bad">{j.lastError}</p>}</TableCell>
                  <TableCell className="whitespace-nowrap text-ink-2" title={formatDateTime(j.lastOkAt)}>{formatRelative(j.lastOkAt)}</TableCell>
                  <TableCell className="tnum text-end">{formatNumber(j.runs)}</TableCell>
                </TableRow>))}</TableBody>
            </Table>
          )}
      </Section>
    </>
  );
}
