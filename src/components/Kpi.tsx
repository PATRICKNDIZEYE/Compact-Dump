import { Link } from 'react-router';
import { Sparkline } from '@/components/charts/Charts';
import { cn } from '@/lib/utils';

export type KpiProps = { id: string; label: string; value: React.ReactNode; sub?: React.ReactNode; series?: number[]; href?: string; className?: string };

/** One number, one label, one line of context. Links to the page behind it when `href` is set. */
export function Kpi({ id, label, value, sub, series, href, className }: KpiProps) {
  const body = (
    <>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-2 flex items-end justify-between gap-3">
        <p className="tnum text-[26px] font-semibold leading-none tracking-tight">{value}</p>
        {series && <Sparkline values={series} className="h-8 w-24 shrink-0" />}
      </div>
      {sub && <p className="mt-3 text-xs text-muted-foreground">{sub}</p>}
    </>
  );
  const cls = cn('block rounded-lg border bg-card p-4', href && 'hover:border-line-strong focus-visible:border-line-strong', className);
  return href ? <Link to={href} data-kpi={id} className={cls}>{body}</Link> : <div data-kpi={id} className={cls}>{body}</div>;
}
