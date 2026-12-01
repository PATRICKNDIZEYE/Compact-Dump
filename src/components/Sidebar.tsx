import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { ChevronDown } from 'lucide-react';
import { useHealth } from '@/lib/api/hooks';
import { overallStatus } from '@/lib/health';
import { isItemActive, sectionOf, visibleSections, type NavItem } from '@/lib/nav';
import { useNavBadges } from '@/lib/nav-badges';
import { cn } from '@/lib/utils';

const KEY = 'fllare-admin.nav-collapsed';
const load = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; } };

function HealthDot() {
  const h = useHealth();
  if (!h.data) return null;
  const s = overallStatus(h.data);
  const color = s === 'ok' ? 'bg-[#5CC785]' : s === 'degraded' ? 'bg-[#E8B04A]' : s === 'down' ? 'bg-[#F97066]' : 'bg-chrome-muted';
  const word = { ok: 'operational', degraded: 'degraded', down: 'down', unknown: 'unknown' }[s];
  return <span className="ms-auto flex items-center" data-health-dot={s}><span className={cn('size-2 rounded-full', color)} aria-hidden /><span className="sr-only">Status: {word}</span></span>;
}

/** Grouped, collapsible navigation. Up/Down move between entries, Home/End jump to the first/last, Left/Right collapse/expand a group. */
export function SideNav({ onNavigate }: { onNavigate?: () => void }) {
  const loc = useLocation(); const badges = useNavBadges();
  const [collapsed, setCollapsed] = useState<string[]>(load);
  const ref = useRef<HTMLElement>(null);
  const active = sectionOf(loc.pathname);
  // The section you are in is always open.
  useEffect(() => { if (active && collapsed.includes(active)) setCollapsed((c) => c.filter((x) => x !== active)); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = useCallback((id: string, open?: boolean) => setCollapsed((c) => {
    const next = (open ?? c.includes(id)) ? c.filter((x) => x !== id) : [...new Set([...c, id])];
    localStorage.setItem(KEY, JSON.stringify(next)); return next;
  }), []);

  function onKeyDown(e: React.KeyboardEvent) {
    const els = [...(ref.current?.querySelectorAll<HTMLElement>('[data-nav-focus]') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement); if (i < 0) return;
    const go = (n: number) => { e.preventDefault(); els[(n + els.length) % els.length]?.focus(); };
    if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i - 1); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(els.length - 1);
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && els[i]!.dataset.section) { e.preventDefault(); toggle(els[i]!.dataset.section!, e.key === 'ArrowRight'); }
  }

  return (
    <nav ref={ref} aria-label="Main" onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-3">
      {visibleSections().map((s) => {
        const open = !s.label || !collapsed.includes(s.id);
        return (
          <div key={s.id} data-section-id={s.id}>
            {s.label && (
              <button type="button" data-nav-focus data-section={s.id} aria-expanded={open} aria-controls={`nav-${s.id}`} onClick={() => toggle(s.id)}
                className="flex h-6 w-full items-center justify-between rounded px-2.5 text-start font-mono text-[10.5px] font-medium uppercase tracking-[0.12em] text-chrome-muted hover:text-chrome-fg">
                {s.label}<ChevronDown className={cn('size-3 transition-transform', !open && '-rotate-90')} aria-hidden />
              </button>
            )}
            {open && (
              <ul id={`nav-${s.id}`} className="mt-0.5 flex flex-col gap-0.5">
                {s.items.map((n) => <li key={n.to}><NavEntry n={n} count={n.badge ? badges[n.badge] : undefined} onNavigate={onNavigate} pathname={loc.pathname} /></li>)}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function NavEntry({ n, count, onNavigate, pathname }: { n: NavItem; count?: number; onNavigate?: () => void; pathname: string }) {
  const on = isItemActive(n, pathname);
  return (
    <NavLink to={n.to} end={n.end} data-nav-focus onClick={onNavigate} aria-current={on ? 'page' : undefined}
      className={cn('relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium text-chrome-muted transition-colors hover:bg-chrome-active hover:text-chrome-fg', on && 'bg-chrome-active text-chrome-fg')}>
      {on && <span aria-hidden className="absolute inset-y-1.5 start-0 w-0.5 rounded-full bg-[#8C91FF]" />}
      <n.icon className="size-4 shrink-0" aria-hidden /><span className="truncate">{n.label}</span>
      {n.dot === 'health' && <HealthDot />}
      {count !== undefined && count > 0 && <span className="tnum ms-auto rounded-full bg-chrome-line px-1.5 text-[11px] font-semibold leading-5 text-chrome-fg" data-badge={n.badge}>{count}<span className="sr-only"> needing action</span></span>}
    </NavLink>
  );
}
