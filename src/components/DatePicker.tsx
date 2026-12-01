import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const p2 = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${p2(m + 1)}-${p2(d)}`;
const parse = (v: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); return m ? { y: +m[1]!, m: +m[2]! - 1, d: +m[3]! } : null; };
export const formatYmd = (v: string) => { const p = parse(v); return p ? `${p.d} ${MONTHS[p.m]!.slice(0, 3)} ${p.y}` : ''; };

/** A small, accessible date picker (replaces the browser's native dd/mm/yyyy inputs). Value is `YYYY-MM-DD` or an empty string. */
export function DatePicker({ value, onChange, label, min, max, placeholder = 'Any date', className }: { value: string; onChange: (v: string) => void; label: string; min?: string; max?: string; placeholder?: string; className?: string }) {
  const sel = parse(value); const today = new Date();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => ({ y: sel?.y ?? today.getUTCFullYear(), m: sel?.m ?? today.getUTCMonth() }));
  const cells = useMemo(() => {
    const first = (new Date(Date.UTC(view.y, view.m, 1)).getUTCDay() + 6) % 7; const days = new Date(Date.UTC(view.y, view.m + 1, 0)).getUTCDate();
    return [...Array.from({ length: first }, () => null), ...Array.from({ length: days }, (_, i) => i + 1)];
  }, [view]);
  const step = (n: number) => setView((v) => { const t = v.m + n; return { y: v.y + Math.floor(t / 12), m: ((t % 12) + 12) % 12 }; });
  const todayYmd = ymd(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o && sel) setView({ y: sel.y, m: sel.m }); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className={cn('h-8 justify-start gap-2 font-normal', !value && 'text-muted-foreground', className)} aria-label={value ? `${label}: ${formatYmd(value)}` : `${label}: ${placeholder}`}>
          <CalendarDays aria-hidden />{value ? formatYmd(value) : label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-3">
        <div className="mb-2 flex items-center justify-between">
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => step(-1)} aria-label="Previous month"><ChevronLeft /></Button>
          <p className="text-sm font-medium" aria-live="polite">{MONTHS[view.m]} {view.y}</p>
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => step(1)} aria-label="Next month"><ChevronRight /></Button>
        </div>
        <div role="grid" aria-label={`${label}, ${MONTHS[view.m]} ${view.y}`} className="grid grid-cols-7 gap-0.5 text-center text-xs">
          {DOW.map((d) => <span key={d} role="columnheader" className="py-1 text-ink-4">{d}</span>)}
          {cells.map((d, i) => {
            if (d === null) return <span key={`e${i}`} role="gridcell" />;
            const v = ymd(view.y, view.m, d); const off = (min && v < min) || (max && v > max); const on = v === value;
            return <button key={v} type="button" role="gridcell" aria-selected={on} disabled={!!off} onClick={() => { onChange(v); setOpen(false); }}
              className={cn('tnum h-8 rounded-md hover:bg-muted disabled:opacity-30', on && 'bg-primary text-primary-foreground hover:bg-primary', v === todayYmd && !on && 'font-semibold text-brand')} aria-label={formatYmd(v)}>{d}</button>;
          })}
        </div>
        <div className="mt-2 flex justify-between border-t pt-2">
          <Button type="button" variant="ghost" size="xs" onClick={() => { onChange(todayYmd); setOpen(false); }}>Today</Button>
          {value && <Button type="button" variant="ghost" size="xs" onClick={() => { onChange(''); setOpen(false); }}><X />Clear</Button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
