// Admin console (Phase 5, spec research_v2/admin/SPEC.md): 232px left nav + full-width content.
// Sub-routes live in the hash: #/admin/<section>[/<id>].
import {
  Activity, ArrowLeft, BarChart3, Building2, CreditCard, Download, Globe, Inbox, LayoutDashboard, Menu, PanelLeftClose, PanelLeftOpen, ScrollText, ShieldCheck, Users, UsersRound, type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { cn } from '@/lib/utils';
import { Hint } from '@/frame/bits';
import { OverviewPage } from '@/admin/Overview';
import { PeoplePage } from '@/admin/People';
import { UserPage } from '@/admin/UserDetail';
import { GroupsPage } from '@/admin/Groups';
import { SharedInboxesPage } from '@/admin/SharedInboxes';
import { DomainsPage } from '@/admin/Domains';
import { ImportPage } from '@/admin/import/ImportPage';
import { SecurityPage } from '@/admin/Security';
import { AuditPage } from '@/admin/Audit';
import { ReportsPage } from '@/admin/Reports';
import { BillingPage } from '@/admin/Billing';
import { SystemPage } from '@/admin/System';
import { WorkspacePage } from '@/admin/Workspace';

export type AdminSection = 'overview' | 'workspace' | 'people' | 'groups' | 'shared' | 'domains' | 'import' | 'security' | 'audit' | 'reports' | 'billing' | 'system';

const NAV: { group?: string; items: { id: AdminSection; label: string; icon: LucideIcon }[] }[] = [
  { items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }] },
  { group: 'People', items: [
    { id: 'people', label: 'People', icon: Users },
    { id: 'groups', label: 'Groups', icon: UsersRound },
    { id: 'shared', label: 'Shared inboxes', icon: Inbox },
  ] },
  { group: 'Setup', items: [
    { id: 'workspace', label: 'Workspace', icon: Building2 },
    { id: 'domains', label: 'Domains', icon: Globe },
    { id: 'import', label: 'Import', icon: Download },
    { id: 'security', label: 'Security', icon: ShieldCheck },
  ] },
  { group: 'Insights', items: [
    { id: 'audit', label: 'Audit log', icon: ScrollText },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'billing', label: 'Billing', icon: CreditCard },
  ] },
  { group: 'System', items: [
    { id: 'system', label: 'System health', icon: Activity },
  ] },
];
const ALL_IDS = NAV.flatMap((g) => g.items.map((i) => i.id));

function readRoute(): { section: AdminSection; id: string | null } {
  const parts = window.location.hash.replace(/^#\/?/, '').split('?')[0]!.split('/');
  const s = parts[1] as AdminSection;
  return { section: ALL_IDS.includes(s) ? s : 'overview', id: parts[2] ? decodeURIComponent(parts[2]) : null };
}

export interface AdminNav {
  go: (section: AdminSection, id?: string | null) => void;
  me: string;
  domain: string;
  notify: (text: string) => void;
}

/** System health is about the whole server: shown only to its operators and the server's own workspace. */
interface Props { me: string; domain: string; serverAdmin?: boolean; onBack: () => void; onOpenNav: () => void; notify?: (text: string) => void }

export function Admin({ me, domain, serverAdmin = true, onBack, onOpenNav, notify }: Props) {
  const nav_ = NAV.map((g) => ({ ...g, items: g.items.filter((i) => serverAdmin || i.id !== 'system') })).filter((g) => g.items.length);
  const [route, setRoute] = useState(readRoute);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('fllare.admin.nav') === 'collapsed');
  useEffect(() => {
    const on = () => setRoute(readRoute());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = useCallback((section: AdminSection, id?: string | null) => {
    window.location.hash = `/admin/${section}${id ? `/${encodeURIComponent(id)}` : ''}`;
    setRoute({ section, id: id ?? null });
    document.querySelector('[data-admin-main]')?.scrollTo({ top: 0 });
  }, []);
  const nav: AdminNav = { go, me, domain, notify: notify ?? (() => undefined) };
  const toggle = () => { const c = !collapsed; setCollapsed(c); localStorage.setItem('fllare.admin.nav', c ? 'collapsed' : 'open'); };

  const page = (() => {
    switch (route.section) {
      case 'people': return route.id ? <UserPage key={route.id} nav={nav} id={route.id} /> : <PeoplePage nav={nav} />;
      case 'groups': return <GroupsPage nav={nav} openId={route.id} />;
      case 'shared': return <SharedInboxesPage nav={nav} />;
      case 'domains': return <DomainsPage nav={nav} openId={route.id} />;
      case 'import': return <ImportPage nav={nav} />;
      case 'security': return <SecurityPage nav={nav} />;
      case 'audit': return <AuditPage nav={nav} />;
      case 'reports': return <ReportsPage nav={nav} />;
      case 'billing': return <BillingPage nav={nav} />;
      case 'workspace': return <WorkspacePage nav={nav} />;
      case 'system': return serverAdmin ? <SystemPage nav={nav} /> : <OverviewPage nav={nav} />;
      default: return <OverviewPage nav={nav} />;
    }
  })();

  return (
    <section className="flex h-full bg-background" data-admin aria-label="Admin console">
      <nav aria-label="Admin sections" data-admin-nav
        className={cn('flex shrink-0 flex-col border-e bg-panel max-md:hidden', collapsed ? 'w-14' : 'w-[232px]')}>
        <div className={cn('flex h-12 items-center gap-2 border-b', collapsed ? 'justify-center' : 'px-4')}>
          <Building2 className="size-4 shrink-0 stroke-[1.5] text-ink-2" aria-hidden="true" />
          {!collapsed && <span className="min-w-0"><span className="block text-[13px] leading-4 font-semibold">Admin console</span><span className="block truncate font-mono text-[11px] leading-4 text-muted-foreground">{domain}</span></span>}
        </div>
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto py-3">
          {nav_.map((g, gi) => (
            <div key={gi} className="flex flex-col">
              {g.group && !collapsed && <span className="px-4 pb-1 text-[11px] leading-4 font-semibold tracking-[0.06em] text-muted-foreground uppercase">{g.group}</span>}
              {g.items.map((it) => {
                const active = route.section === it.id;
                const btn = (
                  <button key={it.id} type="button" onClick={() => go(it.id)} aria-current={active ? 'page' : undefined} aria-label={collapsed ? it.label : undefined}
                    className={cn('relative flex h-8 items-center gap-2.5 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                      collapsed ? 'justify-center' : 'px-4',
                      active ? 'bg-background text-foreground' : 'text-ink-2 hover:bg-panel-2 hover:text-foreground')}>
                    {active && <span className="absolute inset-y-0 start-0 w-0.5 bg-brand" aria-hidden="true" />}
                    <it.icon className={cn('size-4 shrink-0 stroke-[1.5]', active && 'text-brand')} aria-hidden="true" />
                    {!collapsed && it.label}
                  </button>
                );
                return collapsed ? <Hint key={it.id} label={it.label} side="right">{btn}</Hint> : btn;
              })}
            </div>
          ))}
        </div>
        <div className={cn('flex border-t py-2', collapsed ? 'flex-col items-center gap-1' : 'items-center gap-1 px-2')}>
          <button type="button" onClick={onBack} className={cn('flex h-8 items-center gap-2 rounded-md text-[13px] text-ink-2 outline-none hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', collapsed ? 'w-10 justify-center' : 'flex-1 px-2')} aria-label="Back to mail">
            <ArrowLeft className="size-4 stroke-[1.5]" aria-hidden="true" />{!collapsed && 'Back to mail'}
          </button>
          <Hint label={collapsed ? 'Expand navigation' : 'Collapse navigation'} side="right">
            <button type="button" onClick={toggle} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
              className="inline-flex size-8 items-center justify-center rounded-md text-ink-2 outline-none hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              {collapsed ? <PanelLeftOpen className="size-4 stroke-[1.5]" /> : <PanelLeftClose className="size-4 stroke-[1.5]" />}
            </button>
          </Hint>
        </div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b px-2 md:hidden">
          <button type="button" onClick={onOpenNav} aria-label="Open navigation" className="inline-flex size-8 items-center justify-center rounded-md hover:bg-panel-2"><Menu className="size-4" /></button>
          <select aria-label="Admin section" value={route.section} onChange={(e) => go(e.target.value as AdminSection)} className="h-8 flex-1 rounded-md border bg-background px-2 text-[13px]">
            {nav_.flatMap((g) => g.items).map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
          </select>
        </div>
        <main data-admin-main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1200px] pb-10">{page}</div>
        </main>
      </div>
    </section>
  );
}
