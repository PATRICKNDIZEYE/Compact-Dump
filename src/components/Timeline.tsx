import { Cog, Mail, Shield, CircleDot } from 'lucide-react';
import { formatDateTime, formatRelative } from '@/lib/format';
export type TimelineItem = { id: string; at: string; title: string; detail: string | null; actor: string | null; kind?: 'step' | 'system' | 'operator' | 'email' };

const ICON = { step: CircleDot, system: Cog, operator: Shield, email: Mail } as const;

export function Timeline({ events, empty = 'Nothing recorded yet.' }: { events: TimelineItem[]; empty?: string }) {
  if (!events.length) return <p className="px-4 py-6 text-sm text-muted-foreground">{empty}</p>;
  return (
    <ol className="relative px-4 py-3" aria-label="Timeline">
      {events.map((e, i) => {
        const Icon = ICON[e.kind ?? 'step'];
        return (
          <li key={e.id} className="relative flex gap-3 pb-4 last:pb-0">
            {i < events.length - 1 && <span aria-hidden className="absolute start-[9px] top-5 bottom-0 w-px bg-border" />}
            <span className="relative z-10 mt-0.5 flex size-[19px] shrink-0 items-center justify-center rounded-full border bg-card"><Icon className="size-2.5 text-ink-2" aria-hidden /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium leading-5">{e.title}</p>
              {e.detail && <p className="text-sm text-muted-foreground">{e.detail}</p>}
              <p className="mt-0.5 text-xs text-ink-4"><time dateTime={e.at} title={formatDateTime(e.at)}>{formatDateTime(e.at)}</time> · {formatRelative(e.at)}{e.actor ? ` · ${e.actor}` : ''}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
