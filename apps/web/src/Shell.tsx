import {
  Archive, Ban, Building2, CalendarDays, ChevronDown, FileText, Flag, Folder, Inbox, LogOut, Menu, Moon, Paperclip, PenSquare, RotateCw, Search, Send, Settings as SettingsIcon, Sun, Trash2, X,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from 'react';

import { admin } from './adminApi';
import { Compose, type ComposeInit, type Uploaded } from './Compose';
import { authHeaders, parseAddresses, roleId, type Email, type Identity, type JmapClient, type Mailbox } from './jmap';
import { Reader } from './Reader';

import { displayName, folderLabel, forwardSubject, fullTime, initials, quoteBody, replySubject, shortTime } from './util';
import { Wordmark } from './Wordmark';

interface Props {
  client: JmapClient;
  theme: string;
  onToggleTheme: () => void;
  onLogout: () => void;
}

// Rarely-used screens load on demand so the inbox opens fast on slow networks.
const Admin = lazy(() => import('./Admin').then((m) => ({ default: m.Admin })));
const Calendar = lazy(() => import('./Calendar').then((m) => ({ default: m.Calendar })));
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));

const POLL_MS = 15000;          // fallback when push is unavailable
const POLL_WITH_PUSH_MS = 120000; // safety net when push is live
const UNDO_MS = 5000;
const ROLE_ORDER = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash'];
const ROLE_ICON: Record<string, ComponentType<{ size?: number; strokeWidth?: number }>> = {
  inbox: Inbox, drafts: FileText, sent: Send, archive: Archive, junk: Ban, trash: Trash2,
};
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

export function Shell({ client, theme, onToggleTheme, onLogout }: Props) {
  const [boxes, setBoxes] = useState<Mailbox[]>([]);
  const [boxId, setBoxId] = useState<string | null>(null);
  const [emails, setEmails] = useState<Email[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [open, setOpen] = useState<Email | null>(null);   // the conversation's row in this folder
  const [thread, setThread] = useState<Email[] | null>(null); // every message in the conversation
  const emailsRef = useRef<Email[] | null>(null);
  const [readState, setReadState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const [live, setLive] = useState(false);
  const pendingRef = useRef<{ timer: ReturnType<typeof setTimeout>; draft: ComposeInit } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  const [view, setView] = useState<'mail' | 'calendar' | 'admin'>('mail');
  const [org, setOrg] = useState<{ isAdmin: boolean; domain: string } | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [contacts, setContacts] = useState<{ name: string; email: string }[]>([]);
  const knownIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    const up = () => { setOnline(true); void refresh(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const boxIdRef = useRef<string | null>(null);
  const queryRef = useRef('');
  const searchRef = useRef<HTMLInputElement>(null);
  boxIdRef.current = boxId;
  emailsRef.current = emails;
  queryRef.current = activeQuery;

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const bs = await client.mailboxes();
      setBoxes(bs);
      const id = boxIdRef.current ?? roleId(bs, 'inbox') ?? bs[0]?.id ?? null;
      if (id !== boxIdRef.current) setBoxId(id);
      if (id) {
        const keep = Math.max(50, emailsRef.current?.length ?? 0);
        const p = await client.page(id, keep, queryRef.current);
        setEmails(p.emails); setTotal(p.total);
      }
      setListError(null);
    } catch (e) {
      setListError(msg(e));
    } finally {
      setRefreshing(false);
    }
  }, [client]);

  useEffect(() => { admin.me().then(setOrg).catch(() => setOrg(null)); }, [client]);
  // Unread count in the tab title.
  useEffect(() => {
    const n = boxes.find((b) => b.role === 'inbox')?.unreadEmails ?? 0;
    document.title = n > 0 ? `Inbox (${n}) · Fllare` : 'Fllare';
    return () => { document.title = 'Fllare'; };
  }, [boxes]);

  // Desktop notifications for new inbox mail while Fllare is in the background (opt-in in Settings).
  useEffect(() => {
    if (!emails || activeQuery || current?.role !== 'inbox') { knownIds.current = null; return; }
    const prev = knownIds.current;
    knownIds.current = new Set(emails.map((m) => m.id));
    if (!prev) return; // first load: nothing is "new"
    const fresh = emails.filter((m) => !prev.has(m.id) && !m.keywords?.$seen);
    const allowed = localStorage.getItem('fllare.notify') === '1' && 'Notification' in window && Notification.permission === 'granted';
    if (!fresh.length || !allowed || !document.hidden) return;
    const show = fresh.slice(0, 3);
    for (const m of show) {
      const n = new Notification(displayName(m.from), { body: m.subject || '(no subject)', icon: '/icon-192.png', tag: m.id });
      n.onclick = () => { window.focus(); void openEmail(m.id); n.close(); };
    }
    if (fresh.length > show.length) new Notification('Fllare', { body: `${fresh.length - show.length} more new messages`, icon: '/icon-192.png', tag: 'fllare-more' });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emails]);

  // Refresh suggestions whenever a composer opens, so new correspondents show up.
  useEffect(() => {
    if (!compose) return;
    // Frequent correspondents first, then colleagues from the company directory.
    Promise.all([
      client.contacts().catch(() => []),
      fetch('/api/v1/directory', { headers: authHeaders() }).then((r) => (r.ok ? (r.json() as Promise<{ name: string; email: string }[]>) : [])).catch(() => []),
    ]).then(([recent, dir]) => {
      const me = (identity?.email ?? client.session.username).toLowerCase();
      const seen = new Set<string>();
      const merged = [...recent, ...dir].filter((c) => { const k = c.email.toLowerCase(); if (k === me || seen.has(k)) return false; seen.add(k); return true; });
      setContacts(merged);
    });
  }, [client, compose !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void refresh();
    client.identities().then((l) => setIdentity(l[0] ?? null)).catch(() => undefined);
  }, [client, refresh]);

  // Live updates via JMAP push; debounce bursts of state changes into one refresh.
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
    if (!toast || toast.undo) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const closeReader = () => { setSelId(null); setOpen(null); setThread(null); setReadState('idle'); };

  const pickBox = (id: string) => {
    setView('mail');
    setBoxId(id);
    boxIdRef.current = id;
    setQuery(''); setActiveQuery(''); queryRef.current = '';
    setEmails(null);
    closeReader();
    setDrawer(false);
    client.page(id).then((p) => { if (boxIdRef.current === id) { setEmails(p.emails); setTotal(p.total); setListError(null); } }).catch((e) => setListError(msg(e)));
  };

  const runSearch = (q: string) => {
    setActiveQuery(q.trim()); queryRef.current = q.trim();
    setEmails(null); closeReader();
    if (!boxIdRef.current) return;
    client.page(boxIdRef.current, 50, q).then((p) => { setEmails(p.emails); setTotal(p.total); setListError(null); }).catch((e) => setListError(msg(e)));
  };

  const openEmail = useCallback(async (id: string) => {
    setSelId(id);
    setReadState('loading');
    try {
      const row = emailsRef.current?.find((m) => m.id === id);
      const threadId = row?.threadId ?? (await client.read(id)).threadId;
      const msgs = threadId ? await client.thread(threadId) : [await client.read(id)];
      const mine = msgs.find((m) => m.id === id) ?? msgs[msgs.length - 1] ?? null;
      setSelId((cur) => { if (cur === id) { setOpen(mine); setThread(msgs); setReadState('idle'); } return cur; });
      const unseen = msgs.filter((m) => !m.keywords?.$seen).map((m) => m.id);
      if (unseen.length) {
        await client.markSeenMany(unseen);
        setEmails((l) => l?.map((m) => (m.id === id ? { ...m, keywords: { ...m.keywords, $seen: true } } : m)) ?? l);
        void refresh();
      }
    } catch {
      setSelId((cur) => { if (cur === id) setReadState('error'); return cur; });
    }
  }, [client, refresh]);

  type Outgoing = { to: string; cc: string; subject: string; body: string; inReplyTo?: string[]; references?: string[]; attachments?: Uploaded[] };

  /** Actually deliver. Kept separate so "Undo send" can hold a message back for a few seconds. */
  const deliver = async (c: Outgoing) => {
    const draftsId = roleId(boxes, 'drafts');
    const sentId = roleId(boxes, 'sent');
    if (!draftsId || !sentId) throw new Error('Your Drafts or Sent folder is missing. Ask your admin to check the account.');
    if (!identity) throw new Error('No sending address is set up for this account.');
    await client.send({
      identityId: identity.id,
      from: { name: identity.name || null, email: identity.email },
      to: parseAddresses(c.to), cc: parseAddresses(c.cc), subject: c.subject, body: c.body,
      draftsId, sentId, inReplyTo: c.inReplyTo, references: c.references, attachments: c.attachments,
    });
  };

  const send = async (c: Outgoing) => {
    // Validate up front so errors stay in the composer, not after the undo window.
    if (!roleId(boxes, 'drafts') || !roleId(boxes, 'sent')) throw new Error('Your Drafts or Sent folder is missing. Ask your admin to check the account.');
    if (!identity) throw new Error('No sending address is set up for this account.');
    const draft: ComposeInit = { ...(compose ?? {}), to: c.to, cc: c.cc, subject: c.subject, body: c.body, attachments: c.attachments };
    setCompose(null);
    const timer = setTimeout(() => {
      pendingRef.current = null;
      setToast({ text: 'Sending…' });
      deliver(c)
        .then(() => { setToast({ text: 'Message sent' }); void refresh(); })
        .catch((e) => { setToast({ text: `Not sent: ${msg(e)}` }); setCompose(draft); });
    }, UNDO_MS);
    pendingRef.current = { timer, draft };
    setToast({
      text: 'Sending in a few seconds',
      undo: () => {
        const p = pendingRef.current;
        if (!p) return;
        clearTimeout(p.timer);
        pendingRef.current = null;
        setToast(null);
        setCompose(p.draft);
      },
    });
  };

  const loadMore = useCallback(async () => {
    const id = boxIdRef.current, have = emailsRef.current?.length ?? 0;
    if (!id || loadingMore || have >= total) return;
    setLoadingMore(true);
    try {
      const p = await client.page(id, 50, queryRef.current, have);
      if (boxIdRef.current === id) {
        setEmails((cur) => { const seen = new Set((cur ?? []).map((m) => m.id)); return [...(cur ?? []), ...p.emails.filter((m) => !seen.has(m.id))]; });
        setTotal(p.total);
      }
    } catch (e) { setToast({ text: msg(e) }); }
    finally { setLoadingMore(false); }
  }, [client, loadingMore, total]);

  // Load the next page when the end of the list scrolls into view.
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) void loadMore(); }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore, emails]);

  const sigBlock = identity?.textSignature?.trim() ? `\n\n-- \n${identity.textSignature.trim()}` : '';
  const newMessage = useCallback(() => setCompose({ body: sigBlock }), [sigBlock]);

  const reply = useCallback((e: Email, all: boolean) => {
    const me = identity?.email?.toLowerCase();
    const fromMe = e.from?.[0]?.email?.toLowerCase() === me;
    // Replying to your own last message continues to the same recipients.
    const target = fromMe ? e.to ?? [] : e.replyTo?.length ? e.replyTo : e.from ?? [];
    const others = all ? [...(e.to ?? []), ...(e.cc ?? [])].filter((a) => a.email.toLowerCase() !== me) : [];
    const text = e.bodyValues ? Object.values(e.bodyValues).map((v) => v.value).join('\n').replace(/<[^>]+>/g, '') : (e.preview ?? '');
    setCompose({
      title: all ? 'Reply all' : 'Reply',
      to: target.map((a) => a.email).join(', '),
      cc: others.map((a) => a.email).join(', '),
      subject: replySubject(e.subject),
      body: sigBlock + quoteBody(displayName(e.from), e.receivedAt, text),
      inReplyTo: e.messageId ?? undefined,
      references: [...(e.references ?? []), ...(e.messageId ?? [])],
    });
  }, [identity, sigBlock]);

  const forward = useCallback((e: Email) => {
    const values = e.bodyValues ?? {};
    const text = (e.textBody ?? []).map((p) => (p.partId ? values[p.partId]?.value ?? '' : '')).join('\n')
      || Object.values(values).map((v) => v.value).join('\n').replace(/<[^>]+>/g, '');
    const addr = (a?: { name?: string | null; email: string }[] | null) => (a ?? []).map((x) => (x.name ? `${x.name} <${x.email}>` : x.email)).join(', ');
    const header = ['---------- Forwarded message ----------', `From: ${addr(e.from)}`, `Date: ${fullTime(e.receivedAt)}`, `Subject: ${e.subject ?? ''}`, `To: ${addr(e.to)}`, ...(e.cc?.length ? [`Cc: ${addr(e.cc)}`] : [])].join('\n');
    const files = (e.attachments ?? []).filter((a) => a.disposition !== 'inline' || !a.cid)
      .map((a) => ({ blobId: a.blobId, name: a.name || 'attachment', type: a.type || 'application/octet-stream', size: a.size ?? 0 }));
    setCompose({ title: 'Forward', subject: forwardSubject(e.subject), body: `${sigBlock}\n\n${header}\n\n${text}`, attachments: files });
  }, [sigBlock]);

  const moveOpen = useCallback(async (role: 'archive' | 'trash') => {
    if (!open || !boxIdRef.current) return;
    const to = roleId(boxes, role);
    if (!to) { setToast({ text: role === 'archive' ? 'No Archive folder on this account' : 'No Trash folder on this account' }); return; }
    const from = boxIdRef.current;
    const inFolder = (thread ?? [open]).filter((m) => m.mailboxIds?.[from]).map((m) => m.id);
    const ids = inFolder.length ? inFolder : [open.id];
    const tid = open.threadId;
    try {
      await client.moveMany(ids, from, to);
      setEmails((l) => l?.filter((m) => !ids.includes(m.id) && (!tid || m.threadId !== tid)) ?? l);
      closeReader();
      setToast({ text: role === 'archive' ? 'Archived' : 'Moved to Trash' });
      void refresh();
    } catch (e) { setToast({ text: msg(e) }); }
  }, [open, thread, boxes, client, refresh]);

  const toggleFlag = useCallback(async () => {
    if (!open) return;
    const id = open.id, on = !open.keywords?.$flagged;
    const patch = (m: Email) => (m.id === id ? { ...m, keywords: { ...m.keywords, $flagged: on } } : m);
    setOpen((o) => (o ? patch(o) : o));
    setEmails((l) => l?.map(patch) ?? l);
    try { await client.setKeyword(id, '$flagged', on); }
    catch (e) { setToast({ text: msg(e) }); void refresh(); }
  }, [open, client, refresh]);

  const markUnread = useCallback(async () => {
    if (!open) return;
    const id = open.id;
    setEmails((l) => l?.map((m) => (m.id === id ? { ...m, keywords: { ...m.keywords, $seen: false } } : m)) ?? l);
    setBoxes((bs) => bs.map((b) => (b.id === boxIdRef.current ? { ...b, unreadEmails: b.unreadEmails + 1 } : b)));
    closeReader();
    try { await client.setKeyword(id, '$seen', false); }
    catch (e) { setToast({ text: msg(e) }); void refresh(); }
  }, [open, client, refresh]);

  const latest = thread?.[thread.length - 1] ?? open;

  // Keyboard shortcuts: c compose · / search · j k next/prev · r reply · e archive · # delete · Esc close
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (compose || settings || view !== 'mail' || ev.metaKey || ev.ctrlKey || ev.altKey || isTyping(ev.target)) return;
      const list = emails ?? [];
      const idx = list.findIndex((m) => m.id === selId);
      if (ev.key === 'c') { ev.preventDefault(); newMessage(); }
      else if (ev.key === '/') { ev.preventDefault(); searchRef.current?.focus(); }
      else if (ev.key === 'j' && list.length) { const n = list[Math.min(list.length - 1, idx + 1)]; if (n) void openEmail(n.id); }
      else if (ev.key === 'k' && list.length) { const n = list[Math.max(0, idx - 1)]; if (n) void openEmail(n.id); }
      else if (ev.key === 'r' && latest) { ev.preventDefault(); reply(latest, false); }
      else if (ev.key === 'f' && latest) { ev.preventDefault(); forward(latest); }
      else if (ev.key === 'e' && open) void moveOpen('archive');
      else if (ev.key === '#' && open) void moveOpen('trash');
      else if (ev.key === 's' && open) void toggleFlag();
      else if (ev.key === 'u' && open) void markUnread();
      else if (ev.key === 'Escape') { if (menu) setMenu(false); else if (drawer) setDrawer(false); else closeReader(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [compose, settings, view, emails, selId, open, latest, menu, drawer, openEmail, reply, forward, moveOpen, toggleFlag, markUnread, newMessage]);

  const sorted = useMemo(() => [...boxes].sort((a, b) => {
    const ia = ROLE_ORDER.indexOf(a.role ?? ''), ib = ROLE_ORDER.indexOf(b.role ?? '');
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
  }), [boxes]);
  const current = boxes.find((b) => b.id === boxId);
  const sentLike = !activeQuery && (current?.role === 'sent' || current?.role === 'drafts');
  const title = activeQuery ? 'Search' : current ? folderLabel(current) : 'Mail';
  const me = identity?.email ?? client.session.username;
  const myName = identity?.name || me;
  const reading = selId !== null;

  return (
    <div className={`app${reading ? ' is-reading' : ''}${drawer ? ' drawer-open' : ''}`}>
      <aside className="side" aria-label="Folders">
        <div className="side-top">
          <Wordmark height={20} />
          <button className="icon-btn only-phone" onClick={() => setDrawer(false)} aria-label="Close folders"><X size={18} /></button>
        </div>
        <button className="compose-btn" onClick={() => { setDrawer(false); newMessage(); }}>
          <PenSquare size={16} strokeWidth={2} /> <span>Compose</span>
        </button>
        <nav className="folders">
          {sorted.map((b) => {
            const Icon = (b.role && ROLE_ICON[b.role]) || Folder;
            const on = b.id === boxId && !activeQuery && view === 'mail';
            return (
              <button key={b.id} className={`folder${on ? ' on' : ''}`} onClick={() => pickBox(b.id)} aria-current={on ? 'page' : undefined}>
                <Icon size={16} strokeWidth={1.75} />
                <span className="folder-name">{folderLabel(b)}</span>
                {b.unreadEmails > 0 && b.role !== 'sent' && b.role !== 'trash' && <span className={`folder-count${b.role === 'junk' ? ' muted' : ''}`}>{b.unreadEmails}</span>}
              </button>
            );
          })}
        </nav>
        <div className="side-section">
          <span className="side-label">Workplace</span>
          <button className={`folder${view === 'calendar' ? ' on' : ''}`} onClick={() => { setView('calendar'); setDrawer(false); closeReader(); }} aria-current={view === 'calendar' ? 'page' : undefined}>
            <CalendarDays size={16} strokeWidth={1.75} /><span className="folder-name">Calendar</span>
          </button>
        </div>
        {org?.isAdmin && (
          <div className="side-section">
            <span className="side-label">Admin</span>
            <button className={`folder${view === 'admin' ? ' on' : ''}`} onClick={() => { setView('admin'); setDrawer(false); closeReader(); }} aria-current={view === 'admin' ? 'page' : undefined}>
              <Building2 size={16} strokeWidth={1.75} /><span className="folder-name">Workspace</span>
            </button>
          </div>
        )}
        <div className="side-foot">
          <div className="residency"><i aria-hidden="true" />Stored in Rwanda</div>
          <div className="account">
            <button className="account-btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="menu">
              <span className="avatar sm">{initials(myName)}</span>
              <span className="account-txt"><b>{myName}</b><small>{me}</small></span>
              <ChevronDown size={14} />
            </button>
            {menu && (
              <div className="menu" role="menu">
                <button role="menuitem" onClick={() => { setSettings(true); setMenu(false); setDrawer(false); }}><SettingsIcon size={15} /> Settings</button>
                <button role="menuitem" onClick={() => { onToggleTheme(); setMenu(false); }}>
                  {theme === 't-dark' ? <Sun size={15} /> : <Moon size={15} />} {theme === 't-dark' ? 'Light theme' : 'Dark theme'}
                </button>
                <button role="menuitem" onClick={onLogout}><LogOut size={15} /> Sign out</button>
              </div>
            )}
          </div>
        </div>
      </aside>
      {drawer && <div className="scrim only-phone" onClick={() => setDrawer(false)} />}

      {view === 'calendar' ? (
        <Suspense fallback={<div className="lazy-pane" />}><Calendar client={client} onOpenNav={() => setDrawer(true)} /></Suspense>
      ) : view === 'admin' && org ? (
        <Suspense fallback={<div className="lazy-pane" />}><Admin me={me} domain={org.domain} onBack={() => setView('mail')} onOpenNav={() => setDrawer(true)} /></Suspense>
      ) : (<>
      <section className="list" aria-label={title}>
        <header className="list-head">
          <button className="icon-btn only-phone" onClick={() => setDrawer(true)} aria-label="Open folders"><Menu size={18} /></button>
          <h1>{title}</h1>
          <span className={`live${live ? ' on' : ''}`} title={live ? 'Live: new mail appears instantly' : 'Checking for mail every 15 seconds'}><i />{live ? 'Live' : 'Polling'}</span>
          <button className={`icon-btn${refreshing ? ' spinning' : ''}`} onClick={() => void refresh()} aria-label="Refresh" title="Refresh"><RotateCw size={16} /></button>
        </header>
        <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); runSearch(query); }}>
          <Search size={15} aria-hidden="true" />
          <input ref={searchRef} type="search" placeholder="Search mail" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search mail" />
          {activeQuery ? (
            <button type="button" className="search-clear" onClick={() => { setQuery(''); runSearch(''); }} aria-label="Clear search"><X size={14} /></button>
          ) : <kbd>/</kbd>}
        </form>
        <div className="rows">
          {listError && (
            <div className="state"><b>Couldn’t load messages</b><span>{listError}</span><button className="text-btn" onClick={() => void refresh()}>Try again</button></div>
          )}
          {!listError && emails === null && <div className="skeletons" aria-label="Loading">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="sk-row"><span /><span /><span /></div>)}</div>}
          {!listError && emails?.length === 0 && (
            activeQuery
              ? <div className="state"><b>No results</b><span>Nothing matches “{activeQuery}”.</span></div>
              : <div className="state"><b>{title} is empty</b><span>{current?.role === 'inbox' ? 'New mail will appear here.' : 'Nothing in this folder.'}</span></div>
          )}
          {emails && emails.length > 0 && <div role="list" aria-label={`${title} conversations`}>
          {emails.map((m) => {
            const who = sentLike ? `To: ${displayName(m.to)}` : displayName(m.from);
            const isUnread = !m.keywords?.$seen && !m.keywords?.$draft;
            return (
              <button key={m.id} role="listitem" className={`row${isUnread ? ' unread' : ''}${m.id === selId ? ' sel' : ''}`} onClick={() => void openEmail(m.id)} aria-current={m.id === selId ? 'true' : undefined}>
                <span className="unread-dot" aria-hidden="true" />{isUnread && <span className="sr-only">Unread. </span>}
                <span className="row-main">
                  <span className="row-top"><span className="row-from">{who}{(m.threadSize ?? 1) > 1 && <span className="row-count">{m.threadSize}</span>}</span><span className="row-right">{m.keywords?.$flagged && <Flag size={12} className="row-flag" aria-label="Flagged" />}<time className="row-time">{shortTime(m.receivedAt)}</time></span></span>
                  <span className="row-subj">{m.hasAttachment && <Paperclip size={12} className="row-clip" aria-label="Has attachment" />}{m.subject || '(no subject)'}</span>
                  <span className="row-prev">{m.preview}</span>
                </span>
              </button>
            );
          })}
          </div>}
          {emails && emails.length > 0 && emails.length < total && (
            <div ref={sentinel} className="more">{loadingMore ? 'Loading more…' : <button className="text-btn" onClick={() => void loadMore()}>Load more</button>}</div>
          )}
          {emails && emails.length > 0 && emails.length >= total && total > 20 && <div className="more end">That’s everything in {title}.</div>}
        </div>
      </section>

      <section className="read" aria-label="Message">
        {readState === 'loading' && <div className="state"><span className="muted">Opening…</span></div>}
        {readState === 'error' && <div className="state"><b>Couldn’t open this message</b><button className="text-btn" onClick={() => selId && void openEmail(selId)}>Try again</button></div>}
        {readState === 'idle' && open && thread && latest && selId === open.id && (
          <Reader
            messages={thread}
            flagged={Boolean(open.keywords?.$flagged)}
            onBack={closeReader}
            onReply={() => reply(latest, false)}
            onReplyAll={() => reply(latest, true)}
            onForward={() => forward(latest)}
            onArchive={current?.role === 'archive' || !roleId(boxes, 'archive') ? undefined : () => void moveOpen('archive')}
            onDelete={current?.role === 'trash' ? undefined : () => void moveOpen('trash')}
            onToggleFlag={() => void toggleFlag()}
            onMarkUnread={() => void markUnread()}
            onDownload={async (a) => {
              try {
                const url = await client.blobUrl(a);
                const link = document.createElement('a');
                link.href = url; link.download = a.name || 'attachment';
                document.body.appendChild(link); link.click(); link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 30000);
              } catch (e) { setToast({ text: msg(e) }); }
            }}
          />
        )}
        {readState === 'idle' && !(open && thread && selId === open.id) && (
          <div className="state empty-read">
            <span className="muted">No message selected</span>
            <span className="shortcuts"><kbd>J</kbd><kbd>K</kbd> move · <kbd>R</kbd> reply · <kbd>E</kbd> archive · <kbd>C</kbd> compose</span>
          </div>
        )}
      </section>

      </>)}
      {settings && <Suspense fallback={null}><Settings client={client} identity={identity} theme={theme} onToggleTheme={onToggleTheme} onIdentity={setIdentity} onClose={() => setSettings(false)} /></Suspense>}
      {compose && <Compose init={compose} from={me} onSend={send} onUpload={(f) => client.upload(f)} contacts={contacts} onClose={() => setCompose(null)} />}
      {!online && <div className="offline-bar" role="status">You’re offline. Showing what’s already loaded; new mail will appear when you reconnect.</div>}
      {toast && (
        <div className="toast-bar" role="status">
          <span>{toast.text}</span>
          {toast.undo && <button className="toast-undo" onClick={toast.undo}>Undo</button>}
        </div>
      )}
    </div>
  );
}
