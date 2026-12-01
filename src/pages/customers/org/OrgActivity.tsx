import { useState } from 'react';
import { Section } from '@/components/PageHeader';
import { Timeline } from '@/components/Timeline';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ErrorState } from '@/components/Feedback';
import { useTimeline } from '@/lib/api/hooks';
import { actionLabel } from '@/lib/labels';

const KINDS = [['all', 'All activity'], ['signup', 'Signup'], ['domain', 'Domain'], ['workspace', 'Organization'], ['operator', 'Staff actions']] as const;

export function OrgActivity({ id }: { id: string }) {
  const q = useTimeline(id); const [kind, setKind] = useState('all');
  return (
    <Section title="Activity" description="Signup, domain, organization and staff events, newest first" id="activity"
      actions={<Select value={kind} onValueChange={setKind}><SelectTrigger size="sm" className="w-44" aria-label="Kind of activity"><SelectValue /></SelectTrigger><SelectContent>{KINDS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>}>
      {q.isPending ? <div className="grid gap-3 p-4" role="status" aria-label="Loading"><Skeleton className="h-4 w-64" /><Skeleton className="h-4 w-48" /><Skeleton className="h-4 w-56" /></div>
        : q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} title="The activity could not be loaded" className="m-4" />
        : <Timeline empty="No events match." events={q.data.events.filter((e) => kind === 'all' || e.kind === kind).map((e, i) => ({ id: `${i}`, at: e.at, title: actionLabel(e.action), detail: [e.target, e.detail, e.result && e.result !== 'ok' ? e.result : ''].filter(Boolean).join(' · ') || null, actor: e.actor || null, kind: e.kind === 'operator' ? 'operator' : e.kind === 'signup' ? 'step' : 'system' }))} />}
    </Section>
  );
}
