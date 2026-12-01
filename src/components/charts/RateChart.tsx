import { useId, useState } from 'react';
import { formatDate } from '@/lib/format';

export type RatePoint = { date: string; value: number };
export type Threshold = { value: number; label: string; tone: 'warn' | 'bad' };

/** One series as a flat line with labelled y-axis values and optional threshold lines. No fills, no gradients. */
export function RateChart({ label, points, thresholds = [], unit = '%', digits = 2, height = 170 }: { label: string; points: RatePoint[]; thresholds?: Threshold[]; unit?: string; digits?: number; height?: number }) {
  const [hover, setHover] = useState<number | null>(null); const tid = useId();
  if (!points.length) return null;
  const W = 600, H = height, padT = 8, padB = 4;
  const max = Math.max(...points.map((p) => p.value), ...thresholds.map((t) => t.value * 1.15)) * 1.1 || 1;
  const x = (i: number) => (i / Math.max(1, points.length - 1)) * W;
  const y = (v: number) => padT + (1 - v / max) * (H - padT - padB);
  const line = points.map((p, i) => `${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  const fmt = (v: number) => `${v.toFixed(digits)}${unit}`;
  const i = hover;
  return (
    <figure className="m-0">
      <div className="grid grid-cols-[3rem_1fr] gap-2">
        <div className="relative text-end text-[11px] text-ink-4" aria-hidden style={{ height }}>
          <span className="tnum absolute end-0 top-0">{fmt(max)}</span>
          {thresholds.map((t) => <span key={t.label} className="tnum absolute end-0 -translate-y-1/2" style={{ top: y(t.value) * (height / H) }}>{fmt(t.value)}</span>)}
          <span className="tnum absolute bottom-0 end-0">{fmt(0)}</span>
        </div>
        <div className="relative" onPointerLeave={() => setHover(null)}
          onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(points.length - 1, Math.round(((e.clientX - r.left) / r.width) * (points.length - 1))))); }}>
          <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" style={{ height }} preserveAspectRatio="none" role="img" aria-label={`${label}, ${points.length} days, latest ${fmt(points.at(-1)!.value)}`} aria-describedby={tid} focusable="false">
            <line x1="0" x2={W} y1={H - padB} y2={H - padB} stroke="var(--border)" vectorEffect="non-scaling-stroke" />
            {thresholds.map((t) => <line key={t.label} x1="0" x2={W} y1={y(t.value)} y2={y(t.value)} stroke={t.tone === 'bad' ? 'var(--bad)' : 'var(--warn)'} strokeWidth="1" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />)}
            <polyline points={line} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {i !== null && <line x1={x(i)} x2={x(i)} y1="0" y2={H} stroke="var(--line-strong)" vectorEffect="non-scaling-stroke" />}
          </svg>
          {i !== null && <div role="status" className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground" style={{ left: `${Math.min(88, Math.max(12, (x(i) / W) * 100))}%` }}><span className="text-muted-foreground">{formatDate(points[i]!.date)}</span> <span className="tnum font-medium">{fmt(points[i]!.value)}</span></div>}
        </div>
      </div>
      <div className="ms-14 mt-1 flex justify-between text-xs text-ink-4"><span>{formatDate(points[0]!.date)}</span><span>{formatDate(points.at(-1)!.date)}</span></div>
      {thresholds.length > 0 && <ul className="ms-14 mt-2 flex flex-wrap gap-x-4 text-xs text-ink-2">{thresholds.map((t) => <li key={t.label}><span className={t.tone === 'bad' ? 'text-bad' : 'text-warn'}>- - </span>{t.label} ({fmt(t.value)})</li>)}</ul>}
      <table id={tid} className="sr-only"><caption>{label}</caption><thead><tr><th>Date</th><th>Value</th></tr></thead><tbody>{points.map((p) => <tr key={p.date}><td>{p.date}</td><td>{fmt(p.value)}</td></tr>)}</tbody></table>
    </figure>
  );
}
