import { Lock } from 'lucide-react';
import type { UseQueryResult } from '@tanstack/react-query';
import { CardSkeleton, ErrorState, TableSkeleton } from '@/components/Feedback';
import type { V2 } from '@/lib/api/v2';
import { cn } from '@/lib/utils';

/** Shown when the server answers 404 for a v2 endpoint. Calm and honest: no placeholder numbers. */
export function Unavailable({ what, className }: { what?: string; className?: string }) {
  return (
    <div data-state="unavailable" className={cn('flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong px-6 py-16 text-center', className)}>
      <Lock className="size-5 text-ink-4" aria-hidden />
      <p className="font-medium">Not available on this server yet</p>
      <p className="max-w-md text-sm text-muted-foreground">{what ? `${what} needs a newer version of the Operator API than this server runs.` : 'This page needs a newer version of the Operator API than this server runs.'} Nothing is wrong; it will appear here once the server is updated.</p>
    </div>
  );
}

/** Renders the four honest states of a v2 query: loading, error with retry, not available on this server, and data. */
export function V2State<T>({ q, what, children, skeleton = 'table' }: { q: UseQueryResult<V2<T>>; what?: string; children: (data: T) => React.ReactNode; skeleton?: 'table' | 'cards' }) {
  if (q.isPending) return skeleton === 'cards' ? <div className="grid gap-4 md:grid-cols-3"><CardSkeleton /><CardSkeleton /><CardSkeleton /></div> : <TableSkeleton rows={6} cols={5} />;
  if (q.isError && !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} retrying={q.isFetching} />;
  if (!q.data || !q.data.available) return <Unavailable what={what} />;
  return <>{children(q.data.data)}</>;
}
