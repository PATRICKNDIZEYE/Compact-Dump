// The workspace frame (spec §3–§5): top bar with global search, app rail, and the active app.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast, Toaster } from 'sonner';
import { Search } from 'lucide-react';

import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { APPS, AppRail, type AppId } from '@/workspace/AppRail';
import { TabBar } from '@/workspace/TabBar';
import { buildActions, type Action } from '@/workspace/CommandPalette';
import { GlobalSearch, type SearchHandle } from '@/frame/GlobalSearch';
import { AccountButton, AccountMenu, TopBar } from '@/frame/TopBar';
import { NotificationCentre } from '@/frame/NotificationCentre';
import { IconBtn, Key } from '@/frame/bits';
import { MailApp } from '@/mail/MailApp';
import { vipStore, type Loc } from '@/mail/model';
import type { Outgoing } from '@/mail/ReplyBox';
import { admin } from './adminApi';
import { useAppearanceSync } from './settings/appearance';
import type { ComposeInit } from './Compose';
import { authHeaders, parseAddresses, roleId, type Email, type Identity, type JmapClient, type Mailbox } from './jmap';
import { ClientProvider } from '@/mail/editor/client';
import { sendRich } from '@/mail/editor/send';
import { AssistantRoot, OPEN_SETTINGS_EVENT, askAssistant } from '@/support/Assistant';
import { AssistantLauncher } from '@/support/Launcher';

/** Phone layout below 768px: one pane at a time. */
function useIsPhone() {
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

interface Props {
  client: JmapClient;
  theme: string;
  onToggleTheme: () => void;
  onLogout: () => void;
}

// The composer carries the rich-text editor (Tiptap), so it loads on first use.
const HomeApp = lazy(() => import('@/apps/home/HomeApp').then((m) => ({ default: m.HomeApp })));
const HelpSheet = lazy(() => import('@/frame/HelpSheet').then((m) => ({ default: m.HelpSheet })));
const Welcome = lazy(() => import('@/frame/Welcome').then((m) => ({ default: m.Welcome })));
const SetupHost = lazy(() => import('@/onboarding/SetupHost').then((m) => ({ default: m.SetupHost })));
const WhatsNew = lazy(() => import('@/frame/WhatsNew').then((m) => ({ default: m.WhatsNew })));
const Compose = lazy(() => import('./Compose').then((m) => ({ default: m.Compose })));
const Admin = lazy(() => import('./Admin').then((m) => ({ default: m.Admin })));
const Calendar = lazy(() => import('./Calendar').then((m) => ({ default: m.Calendar })));
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));
import type { SettingsSection } from './Settings';
import { SETTINGS_REOPEN_KEY } from './sso';
const ContactsApp = lazy(() => import('./apps/contacts/ContactsApp').then((m) => ({ default: m.ContactsApp })));
const FilesApp = lazy(() => import('./apps/files/FilesApp').then((m) => ({ default: m.FilesApp })));

const POLL_MS = 15000;
const POLL_WITH_PUSH_MS = 120000;
const UNDO_SEND_MS = 10000; // spec §12.10: undo send for 10 s
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
const APP_IDS: AppId[] = ['home', 'mail', 'calendar', 'contacts', 'files', 'admin'];

/** Flat dark status toast with an optional "Undo Z" (spec §7.9). */
function notify(text: string, undo?: () => void, id = 'fllare-status') {
  toast.custom((t) => (
    <div className="flex h-10 w-fit max-w-[440px] items-center gap-3 rounded-md bg-foreground ps-3.5 pe-1.5 text-[13px] text-background" role="status">
      <span className="truncate">{text}</span>
      {undo && (
        <button type="button" onClick={() => { toast.dismiss(t); undo(); }} className="flex h-7 items-center gap-1.5 rounded px-2 font-semibold text-background hover:bg-background/15">
          Undo <Key tone="onInk" className="pointer-coarse:hidden">Z</Key>
        </button>
      )}
      {!undo && <span className="w-1.5" />}
    </div>
  ), { id, duration: undo ? 6000 : 4000, toasterId: 'frame' });
}

export function Shell({ client, theme, onToggleTheme, onLogout }: Props) {
  const dark = theme === 't-dark';
  const isPhone = useIsPhone();
  const [boxes, setBoxes] = useState<Mailbox[]>([]);
  const [tick, setTick] = useState(0);
  const [live, setLive] = useState(false);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [org, setOrg] = useState<{ isAdmin: boolean; domain: string; workspace?: { name: string } | null } | null>(null);
  const [contacts, setContacts] = useState<{ name: string; email: string }[]>([]);
  const [vips, setVips] = useState<string[]>(() => vipStore.get() ?? []);
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  // After confirming identity with a sign-in provider (SSO), the browser comes back here: reopen the settings page it left.
  const [reopen] = useState<SettingsSection | null>(() => { const v = sessionStorage.getItem(SETTINGS_REOPEN_KEY) as SettingsSection | null; sessionStorage.removeItem(SETTINGS_REOPEN_KEY); return v; });
  const [settings, setSettings] = useState(() => reopen !== null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(reopen);
  const [help, setHelp] = useState(false);
  const [news, setNews] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [searchReq, setSearchReq] = useState<{ q: string; n: number } | null>(null);
  const [openReq, setOpenReq] = useState<{ email: Email; n: number } | null>(null);
  const [locReq, setLocReq] = useState<{ loc: Loc; n: number } | null>(null);
  const [navReq, setNavReq] = useState(0);
  const [rulesReq, setRulesReq] = useState(0);
  const [splitReq, setSplitReq] = useState(0); // Phase 6: Settings › Mail opens split-inbox settings
  const [threadOpen, setThreadOpen] = useState(false);
  const [phoneThread, setPhoneThread] = useState(false); // a phone thread is full screen: no top bar, no tab bar
  const mainRef = useRef<HTMLElement>(null);
  const pendingRef = useRef<{ timer: ReturnType<typeof setTimeout>; draft: ComposeInit } | null>(null);
  const searchRef = useRef<SearchHandle>(null);

  // Hash routing (#/mail, #/calendar …).
  const readHash = (): AppId => {
    // Phase 5: apps may keep sub-routes after the app id (#/admin/people/<id>), so only the first segment picks the app.
    const h = window.location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] as AppId;
    return APP_IDS.includes(h) ? h : 'home';
  };
  const [view, setViewState] = useState<AppId>(readHash);
  // Phase 5: keep an app's own sub-route (#/admin/people/…) when it is already the current app.
  const setView = useCallback((v: AppId) => { const cur = window.location.hash; if (cur !== `#/${v}` && !cur.startsWith(`#/${v}/`)) window.location.hash = `/${v}`; setViewState(v); }, []);
  useEffect(() => {
    const on = () => setViewState(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const me = identity?.email ?? client.session.username;
  const myName = identity?.name || me;
  const domain = org?.domain || me.split('@')[1] || '';
  const workspace = org?.workspace?.name || (domain ? domain.split('.')[0]!.replace(/^./, (c) => c.toUpperCase()) : 'Workspace');
  // Signatures are inserted by the editor itself (per identity, HTML + text), so the starting body is empty.
  const sig = '';

  const refreshBoxes = useCallback(async () => {
    const bs = await client.mailboxes();
    setBoxes(bs);
    // Desktop notifications and the bell are driven by the notification centre (src/frame/NotificationCentre.tsx).
  }, [client]);

  const refresh = useCallback(async () => {
    try { await refreshBoxes(); setTick((t) => t + 1); } catch { /* the list shows the error and retries */ }
  }, [refreshBoxes]);

  useEffect(() => { void refreshBoxes().catch(() => undefined); client.identities().then((l) => setIdentity(l[0] ?? null)).catch(() => undefined); }, [client, refreshBoxes]);
  useEffect(() => { admin.me().then(setOrg).catch(() => setOrg(null)); }, [client]);
  // Phase 6: Settings › Appearance is saved to the account; apply it here and keep the theme in sync.
  useAppearanceSync(theme, onToggleTheme);

  // Live updates via JMAP push, debounced; polling as the safety net.
  useEffect(() => {
    const ctl = new AbortController();
    let debounce: ReturnType<typeof setTimeout> | undefined;
    setLive(true);
    client.subscribe(() => { clearTimeout(debounce); debounce = setTimeout(() => void refresh(), 250); }, ctl.signal)
      .then((ok) => { if (!ok && !ctl.signal.aborted) setLive(false); })
      .catch(() => setLive(false));
    return () => { ctl.abort(); clearTimeout(debounce); };
  }, [client, refresh]);
  useEffect(() => {
    const t = setInterval(() => void refresh(), live ? POLL_WITH_PUSH_MS : POLL_MS);
    return () => clearInterval(t);
  }, [live, refresh]);
  useEffect(() => {
    const up = () => { setOnline(true); void refresh(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [refresh]);

  // Unread count in the tab title.
  const unreadInbox = boxes.find((b) => b.role === 'inbox')?.unreadEmails ?? 0;
  useEffect(() => {
    document.title = unreadInbox > 0 ? `Inbox (${unreadInbox}) · Compact` : 'Compact';
    return () => { document.title = 'Compact'; };
  }, [unreadInbox]);

  // People for search, compose and the context panel: frequent correspondents, then the company directory.
  const loadPeople = useCallback(() => {
    Promise.all([
      client.contacts().catch(() => []),
      fetch('/api/v1/directory', { headers: authHeaders() }).then((r) => (r.ok ? (r.json() as Promise<{ name: string; email: string }[]>) : [])).catch(() => []),
    ]).then(([recent, dir]) => {
      const mine = me.toLowerCase();
      const seen = new Set<string>();
      const merged = [...recent, ...dir].filter((c) => { const k = c.email.toLowerCase(); if (k === mine || seen.has(k)) return false; seen.add(k); return true; });
      setContacts(merged);
      // Until the user picks VIPs, the three people they correspond with most count as VIPs.
      if (vipStore.get() === null) setVips(recent.slice(0, 3).map((c) => c.email));
    });
  }, [client, me]);
  useEffect(() => { loadPeople(); }, [loadPeople]);
  useEffect(() => { if (compose) loadPeople(); }, [compose !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------------- sending ---------------- */

  const deliver = async (c: Outgoing) => {
    const draftsId = roleId(boxes, 'drafts');
    const sentId = roleId(boxes, 'sent');
    if (!draftsId || !sentId) throw new Error('Your Drafts or Sent folder is missing. Ask your admin to check the account.');
    if (!identity) throw new Error('No sending address is set up for this account.');
    const holdFor = c.at ? Math.max(1, Math.round((c.at.getTime() - Date.now()) / 1000)) : 0;
    const common = {
      identityId: identity.id,
      from: { name: identity.name || null, email: identity.email },
      to: parseAddresses(c.to), cc: parseAddresses(c.cc), bcc: parseAddresses(c.bcc ?? ''), subject: c.subject,
      draftsId, sentId, inReplyTo: c.inReplyTo, references: c.references, attachments: c.attachments,
      holdFor, keywords: { ...(c.remind ? { $remind: true } : {}), ...(holdFor ? { $scheduled: true } : {}) },
    };
    // Rich messages go out as multipart/alternative (HTML + generated plain text) with inline cid: images.
    if (c.html) await sendRich(client, { ...common, text: c.body, html: c.html, inline: c.inline });
    else await client.sendEx({ ...common, body: c.body });
  };

  const send = async (c: Outgoing) => {
    if (!roleId(boxes, 'drafts') || !roleId(boxes, 'sent')) throw new Error('Your Drafts or Sent folder is missing. Ask your admin to check the account.');
    if (!identity) throw new Error('No sending address is set up for this account.');
    const draft: ComposeInit = { ...(compose ?? {}), to: c.to, cc: c.cc, subject: c.subject, body: c.body, html: c.draft?.html, quote: c.draft?.quote, attachments: c.attachments, inReplyTo: c.inReplyTo, references: c.references };
    setCompose(null);
    if (c.at) {
      // Scheduled: the server holds it (FUTURERELEASE); cancel it from Scheduled.
      await deliver(c);
      const when = c.at.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
      notify(`Scheduled for ${when}`);
      void refresh();
      return;
    }
    const timer = setTimeout(() => {
      pendingRef.current = null;
      notify('Sending…');
      deliver(c)
        .then(() => { notify('Message sent'); void refresh(); })
        .catch((e) => { notify(`Not sent: ${msg(e)}`); setCompose(draft); });
    }, UNDO_SEND_MS);
    pendingRef.current = { timer, draft };
    notify('Sending in 10 seconds', () => {
      const p = pendingRef.current;
      if (!p) return;
      clearTimeout(p.timer);
      pendingRef.current = null;
      setCompose(p.draft);
    });
  };

  /* ---------------- navigation ---------------- */

  const go = (a: AppId) => {
    setDrawer(false);
    if (a === 'mail' && view === 'mail') setNavReq((n) => n + 1); // the rail's Mail icon reopens the nav
    setView(a);
  };
  const act = (a: Action) => {
    setDrawer(false);
    if (a === 'compose') setCompose({ body: sig });
    else if (a === 'new-event') setView('calendar');
    else if (a === 'upload') setView('files');
    else if (a === 'new-contact') setView('contacts');
    else if (a === 'settings') setSettings(true);
    else if (a === 'theme') onToggleTheme();
    else if (a === 'logout') onLogout();
  };
  const toMail = (l: Loc) => { setView('mail'); setLocReq({ loc: l, n: Date.now() }); };
  const actions = useMemo(() => buildActions({
    dark, isAdmin: Boolean(org?.isAdmin), threadOpen, onAction: act, onApp: go, onHelp: () => setHelp(true), onAsk: () => askAssistant({}),
    onKey: (key) => setTimeout(() => window.dispatchEvent(new KeyboardEvent('keydown', { key })), 0),
    onFolder: (r) => {
      if (r === 'snoozed') toMail({ kind: 'view', id: 'snoozed' });
      else { const id = roleId(boxes, r); if (id) toMail({ kind: 'box', id }); }
    },
  }), [dark, org, threadOpen, boxes, view, sig]); // eslint-disable-line react-hooks/exhaustive-deps

  // Global keys: ⌘K palette, / search, ? help.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); searchRef.current?.focus('command'); return; }
      if (compose || settings || ev.metaKey || ev.ctrlKey || ev.altKey || isTyping(ev.target)) return;
      if (document.querySelector('[role=dialog]')) return;
      if (ev.key === '/') { ev.preventDefault(); searchRef.current?.focus('search'); }
      else if (ev.key === '?') { ev.preventDefault(); setHelp(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compose, settings]);

  // The assistant can point to a Settings page (App passwords, Security).
  useEffect(() => {
    const on = (e: Event) => { const s = (e as CustomEvent<{ section?: SettingsSection }>).detail?.section; setSettingsSection(s ?? null); setSettings(true); };
    window.addEventListener(OPEN_SETTINGS_EVENT, on);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, on);
  }, []);

  // Track whether a thread is open (for palette actions) from the reading pane's presence.
  useEffect(() => {
    const t = setInterval(() => setThreadOpen(Boolean(document.querySelector('[data-reading] .mail-subject'))), 1000);
    return () => clearInterval(t);
  }, []);

  const search = (
    <GlobalSearch
      ref={searchRef} client={client} people={contacts} boxes={boxes} actions={actions}
      phone={isPhone}
      onSearch={(q) => { setView('mail'); setSearchReq({ q, n: Date.now() }); }}
      onOpenEmail={(e) => { setView('mail'); setOpenReq({ email: e, n: Date.now() }); }}
      onPerson={(email) => { setView('mail'); setSearchReq({ q: `from:${email}`, n: Date.now() }); }}
      onFile={(f) => { if (f.emailId) { setView('mail'); setOpenReq({ email: { id: f.emailId, receivedAt: f.when ?? '' }, n: Date.now() }); } else setView('files'); }}
      onLabel={(id) => toMail({ kind: 'box', id })}
      onView={(id) => toMail({ kind: 'view', id })}
    />
  );

  const avatarMenu = (side: 'bottom' | 'right') => (
    <AccountMenu name={myName} email={me} dark={dark} side={side} onSettings={() => setSettings(true)} onToggleTheme={onToggleTheme} onLogout={onLogout}
      trigger={<AccountButton name={myName} email={me} />} />
  );

  const placeholder = (label: string) => (
    <div className="flex h-full flex-col">
      <div className="flex h-[52px] items-center px-4"><h1 className="text-xl font-medium tracking-[-0.02em]">{label}</h1></div>
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Loading {label.toLowerCase()}…</div>
    </div>
  );

  const main =
    view === 'mail' ? (
      <MailApp
        client={client} boxes={boxes} tick={tick} me={me} domain={domain} sig={sig} contacts={contacts} vips={vips} isPhone={isPhone}
        blocked={Boolean(compose) || settings || help || news} live={live}
        searchReq={searchReq} openReq={openReq} locReq={locReq} navReq={navReq} rulesReq={rulesReq} splitReq={splitReq}
        onVip={(email, on) => { const next = on ? [...vips, email] : vips.filter((v) => v.toLowerCase() !== email.toLowerCase()); setVips(next); vipStore.set(next); }}
        onBoxes={async () => { await refreshBoxes().catch(() => undefined); }}
        onCompose={(init) => setCompose({ ...init, body: init.body ?? sig })}
        onSend={send}
        onUpload={(f) => client.upload(f)}
        notify={(t, undo) => notify(t, undo)}
        onHelp={() => setHelp(true)}
        onSearchUi={() => undefined}
        onOpenFiles={() => setView('files')}
        onPhoneThread={setPhoneThread}
      />
    ) : view === 'home' ? (
      <Suspense fallback={placeholder('Home')}><HomeApp client={client} name={myName} email={me} showMenu={false} onMenu={() => setDrawer(true)}
        onApp={go} onAction={act} onOpenMail={(id) => { setView('mail'); setOpenReq({ email: { id, receivedAt: '' }, n: Date.now() }); }} /></Suspense>
    ) : view === 'calendar' ? <Suspense fallback={null}><div className="h-full"><Calendar client={client} onOpenNav={() => setDrawer(true)} /></div></Suspense>
    : view === 'contacts' ? <Suspense fallback={placeholder('Contacts')}><ContactsApp client={client} showMenu={false} onMenu={() => setDrawer(true)} onCompose={(to) => setCompose({ to, body: sig })} notify={(text, undo) => notify(text, undo)} onOpenEmail={(id) => { setView('mail'); setOpenReq({ email: { id, receivedAt: '' }, n: Date.now() }); }} /></Suspense>
    : view === 'files' ? <Suspense fallback={placeholder('Files')}><FilesApp client={client} showMenu={false} onMenu={() => setDrawer(true)} onCompose={(to) => setCompose({ to, body: sig })} notify={(text, undo) => notify(text, undo)} onComposeWith={(init) => setCompose({ ...init, body: sig })} /></Suspense>
    : view === 'admin' && org ? <Suspense fallback={null}><div className="h-full"><Admin me={me} domain={org.domain} onBack={() => setView('mail')} onOpenNav={() => setDrawer(true)} notify={(t) => notify(t)} /></div></Suspense>
    : null;

  const immersive = isPhone && view === 'mail' && phoneThread;
  const phoneSearch = isPhone ? (
    <>
      <IconBtn size={32} label="Search" onClick={() => searchRef.current?.focus('search')}><Search /></IconBtn>
      {search}
    </>
  ) : search;

  return (
    <ClientProvider client={client}>
    <AssistantRoot who="member" surface={view === 'admin' && window.location.hash.startsWith('#/admin/domains') ? 'admin-domains' : view}>
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <a href="#main-content" className="sr-only z-[70] rounded-md bg-foreground px-3 py-2 text-[13px] font-medium text-background focus:not-sr-only focus:fixed focus:start-3 focus:top-3"
        onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>Skip to content</a>
      {!immersive && (
        <TopBar
          workspace={workspace} dark={dark} name={myName} email={me} isAdmin={Boolean(org?.isAdmin)} search={phoneSearch} compact={isPhone}
          bell={<NotificationCentre client={client} tick={tick} inboxId={roleId(boxes, 'inbox')} me={me}
            onOpenEmail={(e) => { setView('mail'); setOpenReq({ email: e, n: Date.now() }); }} onOpenCalendar={() => setView('calendar')} />}
          assist={<AssistantLauncher compact={isPhone} />}
          onHelp={() => setHelp(true)} onSettings={() => setSettings(true)} onAdmin={() => setView('admin')} onToggleTheme={onToggleTheme} onLogout={onLogout} onWhatsNew={() => setNews(true)}
        />
      )}
      {immersive && <div className="hidden">{search}</div>}
      {!immersive && <Suspense fallback={null}><SetupHost me={me} onOpen={(h) => { window.location.hash = h; setViewState(readHash()); }} /></Suspense>}
      <div className="flex min-h-0 flex-1">
        {isPhone ? (
          <Sheet open={drawer} onOpenChange={setDrawer}>
            <SheetContent side="left" className="w-64 gap-0 border-e p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <nav className="flex flex-col gap-0.5 p-2" aria-label="Admin navigation">
                {[...APPS, ...(org?.isAdmin ? [{ id: 'admin' as const, label: 'Workspace admin', icon: APPS[0]!.icon }] : [])].map((a) => (
                  <button key={a.id} type="button" aria-label={a.label} onClick={() => go(a.id)} aria-current={view === a.id ? 'page' : undefined}
                    className={`flex h-11 items-center gap-3 rounded-md px-3 text-[13px] ${view === a.id ? 'bg-brand-tint font-semibold text-brand' : 'text-ink-2 hover:bg-panel'}`}>
                    <a.icon className="size-4" aria-hidden="true" />{a.label}
                  </button>
                ))}
              </nav>
            </SheetContent>
          </Sheet>
        ) : (
          <AppRail app={view} unread={unreadInbox} isAdmin={Boolean(org?.isAdmin)} avatar={avatarMenu('right')}
            onApp={go} onHelp={() => setHelp(true)} onWhatsNew={() => setNews(true)} />
        )}
        <main id="main-content" ref={mainRef} tabIndex={-1} className="min-w-0 flex-1 outline-none">{main}</main>
      </div>
      {isPhone && !immersive && view !== 'admin' && <TabBar app={view} unread={unreadInbox} onApp={go} />}

      <Toaster id="frame" position="bottom-left" offset={isPhone ? { left: 12, bottom: immersive ? 72 : 'calc(68px + env(safe-area-inset-bottom))' } : { left: 72 + (view === 'mail' ? 220 : 0), bottom: 16 }} gap={8} mobileOffset={{ left: 12, bottom: immersive ? 72 : 'calc(68px + env(safe-area-inset-bottom))' }} toastOptions={{ unstyled: true }} />
      {settings && <Suspense fallback={null}><Settings initial={settingsSection ?? undefined} client={client} identity={identity} theme={theme} onToggleTheme={onToggleTheme} onIdentity={setIdentity} onClose={() => { setSettings(false); setSettingsSection(null); }}
        isAdmin={Boolean(org?.isAdmin)} notify={(t, undo) => notify(t, undo)} onOpenAdmin={() => setView('admin')}
        onOpenRules={() => { setView('mail'); setRulesReq(Date.now()); }} onOpenSplits={() => { setView('mail'); setSplitReq(Date.now()); }} /></Suspense>}
      {compose && (
        <Suspense fallback={null}><Compose init={compose} from={me} onSend={send} onUpload={(f) => client.upload(f)} contacts={contacts} onClose={() => setCompose(null)}
          canSchedule={client.maxDelayedSend > 0} maxDelay={client.maxDelayedSend} domain={domain} workspace={workspace} /></Suspense>
      )}
      <Suspense fallback={null}>
      {help && <HelpSheet open={help} onOpenChange={setHelp} client={client} boxes={boxes} isAdmin={Boolean(org?.isAdmin)} email={me}
        onCreateLabel={async (name) => { await client.createMailbox(name); await refreshBoxes(); notify(`Label “${name}” created`); }}
        onOpenAdmin={() => setView('admin')} onWhatsNew={() => setNews(true)}
        onCreateRule={() => { setView('mail'); setRulesReq(Date.now()); }} />}
      {news && <WhatsNew open={news} onOpenChange={setNews} />}
      <Welcome client={client} identity={identity} dark={dark} onToggleTheme={onToggleTheme} onIdentity={setIdentity} />
      </Suspense>
      {!online && (
        <div role="status" className="fixed inset-x-0 top-14 z-50 mx-auto w-fit max-w-[92vw] rounded-md border bg-card px-3 py-2 text-[13px]">
          You’re offline. New mail will appear when you reconnect.
        </div>
      )}
    </div>
    </AssistantRoot>
    </ClientProvider>
  );
}

