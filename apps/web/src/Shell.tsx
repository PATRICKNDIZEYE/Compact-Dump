// The workspace frame (spec §3–§5): top bar with global search, app rail, and the active app.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast, Toaster } from 'sonner';
import { Menu } from 'lucide-react';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { HomeApp } from '@/apps/home/HomeApp';
import { APPS, AppRail, type AppId } from '@/workspace/AppRail';
import { buildActions, type Action } from '@/workspace/CommandPalette';
import { GlobalSearch, type SearchHandle } from '@/frame/GlobalSearch';
import { AccountButton, AccountMenu, ShortcutList, TopBar } from '@/frame/TopBar';
import { IconBtn, Key } from '@/frame/bits';
import { MailApp } from '@/mail/MailApp';
import { vipStore, type Loc } from '@/mail/model';
import type { Outgoing } from '@/mail/ReplyBox';
import { admin } from './adminApi';
import { Compose, type ComposeInit } from './Compose';
import { authHeaders, parseAddresses, roleId, type Email, type Identity, type JmapClient, type Mailbox } from './jmap';
import { displayName } from './util';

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

const Admin = lazy(() => import('./Admin').then((m) => ({ default: m.Admin })));
const Calendar = lazy(() => import('./Calendar').then((m) => ({ default: m.Calendar })));
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));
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
          Undo <Key tone="onInk">Z</Key>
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
  const [org, setOrg] = useState<{ isAdmin: boolean; domain: string } | null>(null);
  const [contacts, setContacts] = useState<{ name: string; email: string }[]>([]);
  const [vips, setVips] = useState<string[]>(() => vipStore.get() ?? []);
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [settings, setSettings] = useState(false);
  const [help, setHelp] = useState(false);
  const [news, setNews] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [bell, setBell] = useState<Email[]>([]);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [searchReq, setSearchReq] = useState<{ q: string; n: number } | null>(null);
  const [openReq, setOpenReq] = useState<{ email: Email; n: number } | null>(null);
  const [locReq, setLocReq] = useState<{ loc: Loc; n: number } | null>(null);
  const [navReq, setNavReq] = useState(0);
  const [threadOpen, setThreadOpen] = useState(false);
  const pendingRef = useRef<{ timer: ReturnType<typeof setTimeout>; draft: ComposeInit } | null>(null);
  const searchRef = useRef<SearchHandle>(null);
  const knownBell = useRef<Set<string> | null>(null);

  // Hash routing (#/mail, #/calendar …).
  const readHash = (): AppId => {
    const h = window.location.hash.replace(/^#\/?/, '').split('?')[0] as AppId;
    return APP_IDS.includes(h) ? h : 'home';
  };
  const [view, setViewState] = useState<AppId>(readHash);
  const setView = useCallback((v: AppId) => { if (window.location.hash !== `#/${v}`) window.location.hash = `/${v}`; setViewState(v); }, []);
  useEffect(() => {
    const on = () => setViewState(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const me = identity?.email ?? client.session.username;
  const myName = identity?.name || me;
  const domain = org?.domain || me.split('@')[1] || '';
  const workspace = domain ? domain.split('.')[0]!.replace(/^./, (c) => c.toUpperCase()) : 'Workspace';
  const sig = identity?.textSignature?.trim() ? `\n\n-- \n${identity.textSignature.trim()}` : '';

  const refreshBoxes = useCallback(async () => {
    const bs = await client.mailboxes();
    setBoxes(bs);
    // The bell: unread inbox mail from the last day. New arrivals also raise a desktop notification.
    const inbox = roleId(bs, 'inbox');
    if (!inbox) return;
    const after = new Date(Date.now() - 86400000).toISOString().replace(/\.\d+Z$/, 'Z');
    const r = await client.query({ operator: 'AND', conditions: [{ inMailbox: inbox }, { notKeyword: '$seen' }, { after }] }, { limit: 8 }).catch(() => null);
    if (!r) return;
    setBell(r.emails);
    const prev = knownBell.current;
    knownBell.current = new Set(r.emails.map((e) => e.id));
    if (!prev) return;
    const fresh = r.emails.filter((e) => !prev.has(e.id));
    const allowed = localStorage.getItem('fllare.notify') === '1' && 'Notification' in window && Notification.permission === 'granted';
    if (!fresh.length || !allowed || !document.hidden) return;
    for (const m of fresh.slice(0, 3)) {
      const n = new Notification(displayName(m.from), { body: m.subject || '(no subject)', icon: '/icon-192.png', tag: m.id });
      n.onclick = () => { window.focus(); setView('mail'); setOpenReq({ email: m, n: Date.now() }); n.close(); };
    }
    if (fresh.length > 3) new Notification('Fllare', { body: `${fresh.length - 3} more new messages`, icon: '/icon-192.png', tag: 'fllare-more' });
  }, [client, setView]);

  const refresh = useCallback(async () => {
    try { await refreshBoxes(); setTick((t) => t + 1); } catch { /* the list shows the error and retries */ }
  }, [refreshBoxes]);

  useEffect(() => { void refreshBoxes().catch(() => undefined); client.identities().then((l) => setIdentity(l[0] ?? null)).catch(() => undefined); }, [client, refreshBoxes]);
  useEffect(() => { admin.me().then(setOrg).catch(() => setOrg(null)); }, [client]);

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
    document.title = unreadInbox > 0 ? `Inbox (${unreadInbox}) · Fllare` : 'Fllare';
    return () => { document.title = 'Fllare'; };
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
    await client.sendEx({
      identityId: identity.id,
      from: { name: identity.name || null, email: identity.email },
      to: parseAddresses(c.to), cc: parseAddresses(c.cc), bcc: parseAddresses(c.bcc ?? ''), subject: c.subject, body: c.body,
      draftsId, sentId, inReplyTo: c.inReplyTo, references: c.references, attachments: c.attachments,
      holdFor, keywords: { ...(c.remind ? { $remind: true } : {}), ...(holdFor ? { $scheduled: true } : {}) },
    });
  };

  const send = async (c: Outgoing) => {
    if (!roleId(boxes, 'drafts') || !roleId(boxes, 'sent')) throw new Error('Your Drafts or Sent folder is missing. Ask your admin to check the account.');
    if (!identity) throw new Error('No sending address is set up for this account.');
    const draft: ComposeInit = { ...(compose ?? {}), to: c.to, cc: c.cc, subject: c.subject, body: c.body, attachments: c.attachments, inReplyTo: c.inReplyTo, references: c.references };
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
    dark, isAdmin: Boolean(org?.isAdmin), threadOpen, onAction: act, onApp: go, onHelp: () => setHelp(true),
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

  // Track whether a thread is open (for palette actions) from the reading pane's presence.
  useEffect(() => {
    const t = setInterval(() => setThreadOpen(Boolean(document.querySelector('[data-reading] .mail-subject'))), 1000);
    return () => clearInterval(t);
  }, []);

  const search = (
    <GlobalSearch
      ref={searchRef} client={client} people={contacts} boxes={boxes} actions={actions}
      className={isPhone ? 'w-full [&>div>div:first-child]:w-full' : undefined}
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
        searchReq={searchReq} openReq={openReq} locReq={locReq} navReq={navReq}
        onVip={(email, on) => { const next = on ? [...vips, email] : vips.filter((v) => v.toLowerCase() !== email.toLowerCase()); setVips(next); vipStore.set(next); }}
        onBoxes={async () => { await refreshBoxes().catch(() => undefined); }}
        onCompose={(init) => setCompose({ ...init, body: init.body ?? sig })}
        onSend={send}
        onUpload={(f) => client.upload(f)}
        notify={(t, undo) => notify(t, undo)}
        onHelp={() => setHelp(true)}
        onSearchUi={() => undefined}
        onOpenFiles={() => setView('files')}
      />
    ) : view === 'home' ? (
      <HomeApp client={client} name={myName} email={me} showMenu={isPhone} onMenu={() => setDrawer(true)}
        onApp={go} onAction={act} onOpenMail={(id) => { setView('mail'); setOpenReq({ email: { id, receivedAt: '' }, n: Date.now() }); }} />
    ) : view === 'calendar' ? <Suspense fallback={null}><div className="h-full"><Calendar client={client} onOpenNav={() => setDrawer(true)} /></div></Suspense>
    : view === 'contacts' ? <Suspense fallback={placeholder('Contacts')}><ContactsApp client={client} showMenu={isPhone} onMenu={() => setDrawer(true)} onCompose={(to) => setCompose({ to, body: sig })} notify={(text) => notify(text)} /></Suspense>
    : view === 'files' ? <Suspense fallback={placeholder('Files')}><FilesApp client={client} showMenu={isPhone} onMenu={() => setDrawer(true)} onCompose={(to) => setCompose({ to, body: sig })} notify={(text) => notify(text)} /></Suspense>
    : view === 'admin' && org ? <Suspense fallback={null}><div className="h-full"><Admin me={me} domain={org.domain} onBack={() => setView('mail')} onOpenNav={() => setDrawer(true)} /></div></Suspense>
    : null;

  return (
    <div className="flex h-svh flex-col overflow-hidden bg-background text-foreground">
      <TopBar
        workspace={workspace} dark={dark} name={myName} email={me} isAdmin={Boolean(org?.isAdmin)} search={search} bell={bell} compact={isPhone}
        menuButton={isPhone ? <IconBtn size={32} label="Open navigation" onClick={() => setDrawer(true)} className="ms-2"><Menu /></IconBtn> : undefined}
        onHelp={() => setHelp(true)} onSettings={() => setSettings(true)} onAdmin={() => setView('admin')} onToggleTheme={onToggleTheme} onLogout={onLogout}
        onOpenEmail={(e) => { setView('mail'); setOpenReq({ email: e, n: Date.now() }); }}
      />
      <div className="flex min-h-0 flex-1">
        {isPhone ? (
          <Sheet open={drawer} onOpenChange={setDrawer}>
            <SheetContent side="left" className="w-64 gap-0 border-e p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <nav className="flex flex-col gap-0.5 p-2" aria-label="Apps">
                {[...APPS, ...(org?.isAdmin ? [{ id: 'admin' as const, label: 'Workspace admin', icon: APPS[0]!.icon }] : [])].map((a) => (
                  <button key={a.id} type="button" aria-label={a.label} onClick={() => go(a.id)} aria-current={view === a.id ? 'page' : undefined}
                    className={`flex h-9 items-center gap-3 rounded-md px-3 text-[13px] ${view === a.id ? 'bg-brand-tint font-semibold text-brand' : 'text-ink-2 hover:bg-panel'}`}>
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
        <main className="min-w-0 flex-1">{main}</main>
      </div>

      <Toaster id="frame" position="bottom-left" offset={isPhone ? 16 : { left: 72 + (view === 'mail' ? 220 : 0), bottom: 16 }} gap={8} toastOptions={{ unstyled: true }} />
      {settings && <Suspense fallback={null}><Settings client={client} identity={identity} theme={theme} onToggleTheme={onToggleTheme} onIdentity={setIdentity} onClose={() => setSettings(false)} /></Suspense>}
      {compose && (
        <Compose init={compose} from={me} onSend={send} onUpload={(f) => client.upload(f)} contacts={contacts} onClose={() => setCompose(null)}
          canSchedule={client.maxDelayedSend > 0} maxDelay={client.maxDelayedSend} domain={domain} workspace={workspace} />
      )}
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent className="max-w-[640px] gap-4 rounded-lg p-6 sm:max-w-[640px]">
          <div>
            <DialogTitle className="text-[15px] font-semibold">Keyboard shortcuts</DialogTitle>
            <DialogDescription className="text-[13px] text-muted-foreground">Every action has a key. Press ? any time to see this.</DialogDescription>
          </div>
          <ShortcutList />
        </DialogContent>
      </Dialog>
      <Dialog open={news} onOpenChange={setNews}>
        <DialogContent className="max-w-[480px] gap-3 rounded-lg p-6">
          <DialogTitle className="text-[15px] font-semibold">What’s new in Fllare</DialogTitle>
          <DialogDescription className="sr-only">Recent changes</DialogDescription>
          <ul className="flex flex-col gap-2.5 text-[13px] text-ink-2">
            <li><span className="font-semibold text-foreground">Split inbox.</span> Important, Calendar, Team, Newsletters and Notifications get their own tabs.</li>
            <li><span className="font-semibold text-foreground">Search everything.</span> Mail, people and files from one field. Try <span className="font-mono">from:</span> and <span className="font-mono">has:attachment</span>.</li>
            <li><span className="font-semibold text-foreground">Snooze, send later and reminders.</span> Press H, or open the Send menu.</li>
            <li><span className="font-semibold text-foreground">Details panel.</span> Press I to see who you’re talking to.</li>
          </ul>
        </DialogContent>
      </Dialog>
      {!online && (
        <div role="status" className="fixed inset-x-0 top-14 z-50 mx-auto w-fit max-w-[92vw] rounded-md border bg-card px-3 py-2 text-[13px]">
          You’re offline. New mail will appear when you reconnect.
        </div>
      )}
    </div>
  );
}

