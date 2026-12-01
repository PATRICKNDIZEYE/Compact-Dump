import { RefreshCw } from 'lucide-react';
import { DefList, PageHeader, Section } from '@/components/PageHeader';
import { CardSkeleton, EmptyState, ErrorState, Spinner } from '@/components/Feedback';
import { HealthPill } from '@/components/Pill';
import { TechDetails } from '@/components/TechDetails';
import { Button } from '@/components/ui/button';
import { useHealth } from '@/lib/api/hooks';
import { deriveChecks } from '@/lib/health';
import { formatBytes, formatDateTime, formatDuration, formatRelative } from '@/lib/format';

const yn = (v: boolean | null | undefined) => (v === null || v === undefined ? '—' : v ? 'Yes' : 'No');

export default function Backups() {
  const q = useHealth(); const h = q.data;
  const checks = h ? deriveChecks(h) : [];
  const backup = checks.find((c) => c.id === 'backup'); const restore = checks.find((c) => c.id === 'restore');
  const b = h?.backup; const r = h?.restoreTest;
  return (
    <>
      <PageHeader title="Backups" description="Evidence that the platform can be recovered: the latest backup and the latest restore test."
        actions={<Button variant="outline" size="sm" onClick={() => void q.refetch()} disabled={q.isFetching}>{q.isFetching ? <Spinner /> : <RefreshCw />}Refresh</Button>} />
      {q.isPending ? <div className="grid gap-4 md:grid-cols-2"><CardSkeleton /><CardSkeleton /></div>
        : q.isError && !h ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />
        : h && b && backup && restore && (
          <div className="grid gap-5 lg:grid-cols-2">
            <Section title="Latest backup" id="backup" actions={<HealthPill status={backup.status} />}>
              {!b.configured ? <EmptyState title="Backups are not configured" body="This gateway has no backup record to read, so there is nothing to show." /> : (
                <div className="grid gap-3 p-4">
                  <p className="text-sm">{backup.summary}</p>
                  {b.lastError ? <p role="alert" className="rounded-md bg-bad-tint px-3 py-2 text-sm text-bad">{String(b.lastError)}</p> : null}
                  <DefList className="grid-cols-[11rem_1fr]" items={[
                    { label: 'Taken', value: <span title={formatDateTime(b.at)}>{formatRelative(b.at)}</span> },
                    { label: 'Age', value: b.ageHours === null || b.ageHours === undefined ? '—' : `${Math.round(b.ageHours)} hours` },
                    { label: 'Size', value: b.bytes === null || b.bytes === undefined ? '—' : formatBytes(b.bytes) },
                    { label: 'Encrypted', value: yn(b.encrypted) }, { label: 'Verified', value: yn(b.verified) },
                    { label: 'Raises an alert', value: 'When older than 26 hours or failed' },
                  ]} />
                  {b.file ? <TechDetails items={[{ label: 'File', value: String(b.file) }]} /> : null}
                </div>
              )}
            </Section>
            <Section title="Restore test" description="Proof that a backup can actually be restored" id="restore" actions={<HealthPill status={restore.status} />}>
              {!r || r.available === false ? <EmptyState title="No restore test yet" body={r?.reason || 'A restore test has not been recorded.'} /> : (
                <div className="grid gap-3 p-4">
                  <p className="text-sm">{restore.summary}</p>
                  <DefList className="grid-cols-[11rem_1fr]" items={[
                    { label: 'Ran', value: <span title={formatDateTime(r.at)}>{formatRelative(r.at)}</span> },
                    { label: 'Result', value: r.ok ? 'Passed' : 'Failed' },
                    { label: 'Took', value: formatDuration((r.seconds ?? 0) * 1000) },
                  ]} />
                </div>
              )}
            </Section>
          </div>
        )}
    </>
  );
}
