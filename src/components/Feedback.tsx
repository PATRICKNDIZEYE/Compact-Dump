import { AlertTriangle, Inbox, Loader2, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api/client';
import { errorMessage } from '@/lib/api/hooks';
import { cn } from '@/lib/utils';

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return <Loader2 className={cn('size-4 animate-spin', className)} aria-hidden={label ? undefined : true} aria-label={label} />;
}

export function ErrorState({ error, onRetry, retrying, className, title }: { error: unknown; onRetry?: () => void; retrying?: boolean; className?: string; title?: string }) {
  const net = error instanceof ApiError && error.isNetwork;
  const Icon = net ? WifiOff : AlertTriangle;
  return (
    <div role="alert" data-state="error" className={cn('flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-line-strong px-6 py-12 text-center', className)}>
      <Icon className="size-5 text-bad" aria-hidden />
      <div>
        <p className="font-medium">{title ?? (net ? 'Cannot reach the Operator API' : 'This could not be loaded')}</p>
        <p className="mt-1 max-w-md text-sm text-muted-foreground">{errorMessage(error)}</p>
      </div>
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry} disabled={retrying}>{retrying ? <Spinner /> : <RefreshCw />}Try again</Button>}
    </div>
  );
}

export function EmptyState({ title, body, action, className }: { title: string; body?: string; action?: React.ReactNode; className?: string }) {
  return (
    <div data-state="empty" className={cn('flex flex-col items-center justify-center gap-2 px-6 py-14 text-center', className)}>
      <Inbox className="size-5 text-ink-4" aria-hidden />
      <p className="font-medium">{title}</p>
      {body && <p className="max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function TableSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" aria-label="Loading" data-state="loading" className="divide-y">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-3 py-3">
          {Array.from({ length: cols }, (_, j) => <Skeleton key={j} className={cn('h-4', j === 0 ? 'w-48' : 'w-24')} />)}
        </div>
      ))}
    </div>
  );
}

export function CardSkeleton({ className }: { className?: string }) {
  return <div role="status" aria-label="Loading" data-state="loading" className={cn('rounded-lg border bg-card p-4', className)}><Skeleton className="h-3 w-24" /><Skeleton className="mt-4 h-7 w-20" /><Skeleton className="mt-4 h-8 w-full" /></div>;
}
