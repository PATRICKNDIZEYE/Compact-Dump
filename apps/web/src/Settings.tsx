// Settings (Phase 6, spec research_v2/settings/SPEC.md): a full page over the workspace with a 240px grouped nav,
// a 720px form column and a 300px right rail. Toggles save instantly (toast with Undo); text forms use a Save bar.
import { openCookieSettings } from '@/consent/consent';
import { ArrowLeft, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/utils';
import { Key } from '@/frame/bits';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Confirm } from '@/admin/ui';
import { AppearancePage, ProfilePage } from '@/settings/Account';
import { AutoReplyPage, ForwardingPage, MailPrefsPage, SignaturesPage } from '@/settings/Mail';
import { NotificationsPage, ShortcutsPage } from '@/settings/Notifications';
import { AppPasswordsPage, SecurityPage, SessionsPage } from '@/settings/Security';
import { SelfImportPage } from '@/admin/import/SelfImport';
import { dirtyForms, type SettingsCtx } from '@/settings/ui';
import type { Identity, JmapClient } from './jmap';
import { useFocusTrap } from './useFocusTrap';

export type SettingsSection = 'profile' | 'appearance' | 'mail' | 'signatures' | 'auto-reply' | 'forwarding' | 'notifications' | 'shortcuts' | 'security' | 'sessions' | 'app-passwords' | 'import';

const NAV: { group: string; items: [SettingsSection, string, string][] }[] = [
  { group: 'Account', items: [['profile', 'Profile', 'name display language time zone photo'], ['appearance', 'Appearance', 'theme dark light layout time format week start density calendar'], ['import', 'Import mail and contacts', 'import migrate gmail outlook imap vcard ics calendar contacts']] },
  { group: 'Mail', items: [['mail', 'Mail', 'reminder remind no reply split inbox tabs'], ['signatures', 'Signatures', 'signature'], ['auto-reply', 'Auto-reply', 'out of office vacation away'], ['forwarding', 'Forwarding and rules', 'forward filters rules redirect']] },
  { group: 'Workspace', items: [['notifications', 'Notifications', 'desktop bell alerts'], ['shortcuts', 'Keyboard shortcuts', 'keys']] },
  { group: 'Security', items: [['security', 'Password and two-step', 'password 2fa two-factor totp authenticator recovery codes'], ['sessions', 'Sessions and activity', 'devices sign out sign-in history login'], ['app-passwords', 'App passwords', 'imap smtp thunderbird outlook apple mail']] },
];

interface Props {
  client: JmapClient;
  identity: Identity | null;
  theme: string;
  onToggleTheme: () => void;
  onIdentity: (i: Identity) => void;
  onClose: () => void;
  isAdmin?: boolean;
  initial?: SettingsSection;
  notify?: (text: string, undo?: () => void) => void;
  onOpenAdmin?: () => void;
  onOpenRules?: () => void;
  onOpenSplits?: () => void;
}

export function Settings(p: Props) {
  const trap = useFocusTrap<HTMLDivElement>();
  const [section, setSection] = useState<SettingsSection>(p.initial ?? 'profile');
  const [q, setQ] = useState('');
  const [leave, setLeave] = useState<null | (() => void)>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const ctx: SettingsCtx = { notify: p.notify ?? (() => undefined) };

  const guarded = (fn: () => void) => { if (dirtyForms.size) setLeave(() => fn); else fn(); };
  const close = () => guarded(p.onClose);
  const go = (s: SettingsSection) => { if (s !== section) guarded(() => { setSection(s); document.querySelector('[data-settings-pane]')?.scrollTo({ top: 0 }); }); };
  const leaveTo = (fn?: () => void) => () => guarded(() => { p.onClose(); fn?.(); });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('[role=dialog][data-state=open]:not([data-settings]), [role=alertdialog][data-state=open]')) return; // an open dialog on top handles Escape itself
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || (e.target as HTMLElement).isContentEditable)) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const nav = useMemo(() => {
    const s = q.trim().toLowerCase();
    return NAV.map((g) => ({ ...g, items: g.items.filter(([, label, kw]) => !s || label.toLowerCase().includes(s) || kw.includes(s)) })).filter((g) => g.items.length);
  }, [q]);

  const page = (() => {
    switch (section) {
      case 'appearance': return <AppearancePage theme={p.theme} onToggleTheme={p.onToggleTheme} ctx={ctx} />;
      case 'mail': return <MailPrefsPage ctx={ctx} onOpenSplits={p.onOpenSplits && leaveTo(p.onOpenSplits)} />;
      case 'signatures': return <SignaturesPage client={p.client} ctx={ctx} />;
      case 'auto-reply': return <AutoReplyPage client={p.client} ctx={ctx} />;
      case 'forwarding': return <ForwardingPage client={p.client} ctx={ctx} onOpenRules={p.onOpenRules && leaveTo(p.onOpenRules)} />;
      case 'notifications': return <NotificationsPage ctx={ctx} />;
      case 'import': return <SelfImportPage ctx={ctx} />;
      case 'shortcuts': return <ShortcutsPage />;
      case 'security': return <SecurityPage ctx={ctx} />;
      case 'sessions': return <SessionsPage ctx={ctx} />;
      case 'app-passwords': return <AppPasswordsPage ctx={ctx} />;
      default: return <ProfilePage client={p.client} identity={p.identity} isAdmin={Boolean(p.isAdmin)} onIdentity={p.onIdentity} onOpenAdmin={p.onOpenAdmin && leaveTo(p.onOpenAdmin)} ctx={ctx} />;
    }
  })();

  return (
    <div className="fixed inset-0 z-50 bg-background">
      <div ref={trap} data-settings className="flex h-full text-foreground max-md:flex-col" role="dialog" aria-modal="true" aria-label="Settings">
        <nav data-settings-nav aria-label="Settings sections" className="flex shrink-0 flex-col border-e bg-panel md:w-[240px] max-md:max-h-[40vh] max-md:border-b">
          <div className="flex h-12 items-center gap-2 border-b px-3">
            <button type="button" onClick={close} aria-label="Close settings" className="inline-flex size-8 items-center justify-center rounded-md text-ink-2 outline-none hover:bg-panel-2 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              <ArrowLeft className="size-4 stroke-[1.5]" />
            </button>
            <span className="text-[13px] font-semibold">Settings</span>
          </div>
          <div className="px-3 pt-3">
            <InputGroup className="h-8 bg-background">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput ref={searchRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings" aria-label="Search settings" className="text-[13px]" />
              {!q && <InputGroupAddon align="inline-end"><Key>/</Key></InputGroupAddon>}
            </InputGroup>
          </div>
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto py-3">
            {nav.length === 0 && <p className="px-4 text-xs text-muted-foreground">No setting matches “{q}”.</p>}
            {nav.map((g) => (
              <div key={g.group} className="flex flex-col">
                <span className="px-4 pb-1 text-[11px] leading-4 font-semibold tracking-[0.06em] text-muted-foreground uppercase">{g.group}</span>
                {g.items.map(([id, label]) => (
                  <button key={id} type="button" onClick={() => go(id)} aria-current={section === id ? 'page' : undefined}
                    className={cn('relative flex h-8 items-center px-4 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                      section === id ? 'bg-background text-foreground' : 'text-ink-2 hover:bg-panel-2 hover:text-foreground')}>
                    {section === id && <span className="absolute inset-y-0 start-0 w-0.5 bg-brand" aria-hidden="true" />}{label}
                  </button>
                ))}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 border-t px-4 py-3 text-[11px] text-muted-foreground" data-settings-legal>
            <a href="/legal" target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">Legal</a>
            <a href="/legal/privacy" target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">Privacy</a>
            <a href="/legal/security" target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">Security</a>
            <button type="button" onClick={openCookieSettings} className="hover:text-foreground hover:underline" data-cookie-settings-link>Cookie settings</button>
          </div>
        </nav>
        <div data-settings-pane className="min-h-0 min-w-0 flex-1 overflow-y-auto">{page}</div>
      </div>
      {leave && <Confirm title="Discard unsaved changes?" action="Discard" destructive onClose={() => setLeave(null)}
        description="You have changes on this page that aren’t saved."
        onConfirm={async () => { dirtyForms.clear(); const fn = leave; setLeave(null); fn(); }} />}
    </div>
  );
}
