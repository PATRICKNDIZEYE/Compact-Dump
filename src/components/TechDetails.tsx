import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Technical detail (image names, digests, file names, ids) lives behind a disclosure, never in headline copy. */
export function TechDetails({ summary = 'Details', items, className, children }: { summary?: string; items?: { label: string; value: React.ReactNode }[]; className?: string; children?: React.ReactNode }) {
  return (
    <details className={cn('group text-xs', className)}>
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 text-ink-2 hover:text-foreground [&::-webkit-details-marker]:hidden"><ChevronRight className="size-3 transition-transform group-open:rotate-90" aria-hidden />{summary}</summary>
      <div className="mt-2 rounded-md bg-muted px-3 py-2">
        {items && <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">{items.map((i) => <div key={i.label} className="contents"><dt className="text-muted-foreground">{i.label}</dt><dd className="min-w-0 break-all font-mono text-[11px]">{i.value}</dd></div>)}</dl>}
        {children}
      </div>
    </details>
  );
}
