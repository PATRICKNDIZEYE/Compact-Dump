import { useId, useState } from 'react';
import { formatDate, formatNumber } from '@/lib/format';
import type { FunnelStep } from '@/lib/api/types';

export type TrendPoint = { date: string; value: number };

// Flat SVG charts: one series, brand colour, 2px line, no gradients. Axis text lives in HTML so it stays crisp and themeable.

export function Sparkline({ values, className }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const W = 120, H = 32, min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * W, H - 3 - ((v - min) / span) * (H - 6)] as const);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} preserveAspectRatio="none" aria-hidden focusable="false">
      <polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')} fill="none" stroke="var(--brand)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={pts.at(-1)![0]} cy={pts.at(-1)![1]} r="2.25" fill="var(--brand)" />
    </svg>
  );
}

/** Line chart with a crosshair and tooltip. Also exposes a visually hidden data table for screen readers. */
export function TrendChart({ label, points, height = 150 }: { label: string; points: TrendPoint[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const tid = useId();
  if (!points.length) return null;
  const W = 600, H = height, padT = 10, padB = 4;
  const max = Math.max(...points.map((p) => p.value), 1);
  const x = (i: number) => (i / Math.max(1, points.length - 1)) * W;
  const y = (v: number) => padT + (1 - v / (max * 1.1)) * (H - padT - padB);
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const area = `0,${H} ${line} ${W},${H}`;
  const i = hover;
  return (
    <figure className="m-0">
      <div className="relative" onPointerLeave={() => setHover(null)}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))))); }}>
        <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{ height }} preserveAspectRatio="none" role="img" aria-label={`${label}, ${points.length} days, latest ${points.at(-1)!.value}, peak ${max}`} aria-describedby={tid} focusable="false">
          {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={padT + f * (H - padT - padB)} y2={padT + f * (H - padT - padB)} stroke="var(--border)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
          <polygon points={area} fill="var(--brand-tint)" opacity="0.7" />
          <polyline points={line} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {i !== null && <line x1={x(i)} x2={x(i)} y1="0" y2={H} stroke="var(--line-strong)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
        </svg>
        {i !== null && (
          <>
            <span aria-hidden className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-brand" style={{ left: `${(x(i) / W) * 100}%`, top: y(points[i]!.value) * (height / H) }} />
            <div role="status" className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground" style={{ left: `${Math.min(88, Math.max(12, (x(i) / W) * 100))}%` }}>
              <span className="text-muted-foreground">{formatDate(points[i]!.date)}</span> <span className="tnum font-medium">{formatNumber(points[i]!.value)}</span>
            </div>
          </>
        )}
      </div>
      <div className="mt-1 flex justify-between text-xs text-ink-4"><span>{formatDate(points[0]!.date)}</span><span>{formatDate(points.at(-1)!.date)}</span></div>
      <table id={tid} className="sr-only"><caption>{label}</caption><thead><tr><th>Date</th><th>Value</th></tr></thead><tbody>{points.map((p) => <tr key={p.date}><td>{p.date}</td><td>{p.value}</td></tr>)}</tbody></table>
    </figure>
  );
}

/** Horizontal funnel: bar length is the count, direct labels carry count and conversion from the first step. */
export function FunnelChart({ steps }: { steps: FunnelStep[] }) {
  const top = steps[0]?.count || 1;
  return (
    <ol className="grid gap-2.5" aria-label="Signup funnel">
      {steps.map((s, i) => {
        const prev = i === 0 ? null : steps[i - 1]!.count;
        const drop = prev ? Math.round(((prev - s.count) / prev) * 100) : null;
        return (
          <li key={s.id} className="grid grid-cols-[8.5rem_1fr_7rem] items-center gap-3 text-sm" data-funnel-step={s.id}>
            <span className="truncate text-ink-2">{s.label}</span>
            <span className="h-5 rounded-sm bg-muted" aria-hidden><span className="block h-full rounded-sm bg-brand" style={{ width: `${Math.max(1.5, (s.count / top) * 100)}%` }} /></span>
            <span className="tnum text-end"><span className="font-medium">{formatNumber(s.count)}</span> <span className="text-xs text-ink-4">{drop !== null && drop > 0 ? `−${drop}%` : i === 0 ? '100%' : '0%'}</span></span>
          </li>
        );
      })}
    </ol>
  );
}
