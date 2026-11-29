import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast as sonner } from 'sonner';

import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { MailDisplay } from '@/mail/MailDisplay';
import { MailList } from '@/mail/MailList';
import { MailNav } from '@/mail/MailNav';
import { HomeApp } from '@/apps/home/HomeApp';
import { APPS, AppRail, type AppId } from '@/workspace/AppRail';
import { CommandPalette, type Action } from '@/workspace/CommandPalette';
import { Button } from '@/components/ui/button';
import { Building2 } from 'lucide-react';
import { admin } from './adminApi';
import { Compose, type ComposeInit, type Uploaded } from './Compose';
import { authHeaders, parseAddresses, roleId, type Email, type Identity, type JmapClient, type Mailbox } from './jmap';
import { displayName, folderLabel, forwardSubject, fullTime, quoteBody, replySubject } from './util';

/** Phone layout below 768px: one pane at a time, folders in a sheet. */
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

// Rarely-used screens load on demand so the inbox opens fast on slow networks.
const Admin = lazy(() => import('./Admin').then((m) => ({ default: m.Admin })));
const Calendar = lazy(() => import('./Calendar').then((m) => ({ default: m.Calendar })));
const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));
const ContactsApp = lazy(() => import('./apps/contacts/ContactsApp').then((m) => ({ default: m.ContactsApp })));
const FilesApp = lazy(() => import('./apps/files/FilesApp').then((m) => ({ default: m.FilesApp })));

const POLL_MS = 15000;          // fallback when push is unavailable
const POLL_WITH_PUSH_MS = 120000; // safety net when push is live
const UNDO_MS = 5000;
const ROLE_ORDER = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash'];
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
  // One status toast at a time (sonner); a new message replaces the previous one.
  const setToast = useCallback((t: { text: string; undo?: () => void } | null) => {
    if (!t) { sonner.dismiss('fllare-status'); return; }
    sonner(t.text, { id: 'fllare-status', duration: t.undo ? 5500 : 4000, ...(t.undo ? { action: { label: 'Undo', onClick: t.undo } } : {}) });
  }, []);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const isPhone = useIsPhone();
  const [live, setLive] = useState(false);
  const pendingRef = useRef<{ timer: ReturnType<typeof setTimeout>; draft: ComposeInit } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  // Hash routing (#/mail, #/calendar …): deep links, back/forward, and Home as the front door.
  const readHash = (): AppId => {
    const h = window.location.hash.replace(/^#\/?/, '').split('?')[0] as AppId;
    return (['home', 'mail', 'calendar', 'contacts', 'files', 'admin'] as AppId[]).includes(h) ? h : 'home';
  };
  const [view, setViewState] = useState<AppId>(readHash);
  const setView = useCallback((v: AppId) => { if (window.location.hash !== `#/${v}`) window.location.hash = `/${v}`; setViewState(v); }, []);
  useEffect(() => {
    const on = () => setViewState(readHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [palette, setPalette] = useState(false);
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
    if (!compose && !palette) return;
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
  }, [client, compose !== null, palette]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const quickReplyRef = useRef<(text: string) => Promise<void>>(async () => undefined);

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
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); setPalette((o) => !o); return; }
      if (compose || settings || palette || view !== 'mail' || ev.metaKey || ev.ctrlKey || ev.altKey || isTyping(ev.target)) return;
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
  }, [compose, settings, palette, view, emails, selId, open, latest, menu, drawer, openEmail, reply, forward, moveOpen, toggleFlag, markUnread, newMessage]);

  const sorted = useMemo(() => [...boxes].sort((a, b) => {
    const ia = ROLE_ORDER.indexOf(a.role ?? ''), ib = ROLE_ORDER.indexOf(b.role ?? '');
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
  }), [boxes]);
  const current = boxes.find((b) => b.id === boxId);
  const sentLike = !activeQuery && (current?.role === 'sent' || current?.role === 'drafts');
  const title = activeQuery ? 'Search' : current ? folderLabel(current) : 'Mail';
  const me = identity?.email ?? client.session.username;
  const myName = identity?.name || me;

  quickReplyRef.current = async (text: string) => {
    const e = latest;
    if (!e) return;
    const meL = identity?.email?.toLowerCase();
    const fromMe = e.from?.[0]?.email?.toLowerCase() === meL;
    const target = fromMe ? e.to ?? [] : e.replyTo?.length ? e.replyTo : e.from ?? [];
    const v = e.bodyValues ?? {};
    const orig = (e.textBody ?? []).map((p) => (p.partId ? v[p.partId]?.value ?? '' : '')).join('\n') || e.preview || '';
    await send({
      to: target.map((a) => a.email).join(', '), cc: '', subject: replySubject(e.subject),
      body: text + sigBlock + quoteBody(displayName(e.from), e.receivedAt, orig),
      inReplyTo: e.messageId ?? undefined, references: [...(e.references ?? []), ...(e.messageId ?? [])],
    });
  };

  const download = async (a: Parameters<JmapClient['blobUrl']>[0]) => {
    try {
      const url = await client.blobUrl(a);
      const link = document.createElement('a');
      link.href = url; link.download = a.name || 'attachment';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) { setToast({ text: msg(e) }); }
  };

  const unreadInbox = boxes.find((b) => b.role === 'inbox')?.unreadEmails ?? 0;
  const go = (a: AppId) => { setDrawer(false); closeReader(); setView(a); };
  const act = (a: Action) => {
    setDrawer(false);
    if (a === 'compose') newMessage();
    else if (a === 'new-event') setView('calendar');
    else if (a === 'upload') setView('files');
    else if (a === 'new-contact') setView('contacts');
    else if (a === 'settings') setSettings(true);
    else if (a === 'theme') onToggleTheme();
    else if (a === 'logout') onLogout();
  };
  const rail = (
    <AppRail
      app={view} unread={unreadInbox} isAdmin={Boolean(org?.isAdmin)} name={myName} email={me} dark={theme === 't-dark'}
      onApp={go} onSearch={() => setPalette(true)} onSettings={() => setSettings(true)} onToggleTheme={onToggleTheme} onLogout={onLogout}
    />
  );
  const folders = (
    <MailNav boxes={sorted} boxId={boxId} searching={Boolean(activeQuery)}
      onCompose={() => { setDrawer(false); newMessage(); }} onPickBox={(id) => { setDrawer(false); pickBox(id); }} />
  );
  const list = (
    <MailList
      ref={sentinel}
      title={title} emails={emails} error={listError} selectedId={selId} sentLike={sentLike} live={live} refreshing={refreshing}
      filter={filter} query={query} activeQuery={activeQuery} total={total} loadingMore={loadingMore}
      emptyHint={current?.role === 'inbox' ? 'New mail will appear here.' : 'Nothing in this folder.'}
      searchRef={searchRef} showMenu={isPhone} onMenu={() => setDrawer(true)}
      onFilter={setFilter} onQuery={setQuery} onSearch={runSearch} onRefresh={() => void refresh()}
      onOpen={(id) => void openEmail(id)} onLoadMore={() => void loadMore()}
    />
  );
  const showing = readState === 'idle' && open && thread && selId === open.id ? thread : null;
  const display = (
    <MailDisplay
      messages={showing} loading={readState === 'loading'} error={readState === 'error'}
      flagged={Boolean(open?.keywords?.$flagged)} replyToName={latest ? displayName(latest.from) : ''}
      showBack={isPhone} onBack={closeReader} onRetry={() => selId && void openEmail(selId)}
      onReply={() => latest && reply(latest, false)} onReplyAll={() => latest && reply(latest, true)} onForward={() => latest && forward(latest)}
      onQuickReply={(t) => quickReplyRef.current(t)}
      onArchive={current?.role === 'archive' || !roleId(boxes, 'archive') ? undefined : () => void moveOpen('archive')}
      onDelete={current?.role === 'trash' ? undefined : () => void moveOpen('trash')}
      onToggleFlag={() => void toggleFlag()} onMarkUnread={() => void markUnread()}
      onDownload={download}
    />
  );
  const placeholder = (label: string) => (
    <div className="flex h-full flex-col">
      <div className="flex h-[52px] items-center px-4"><h1 className="text-xl font-medium tracking-[-0.02em]">{label}</h1></div>
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">Loading {label.toLowerCase()}…</div>
    </div>
  );
  const other =
    view === 'home' ? (
      <HomeApp client={client} name={myName} email={me} showMenu={isPhone} onMenu={() => setDrawer(true)}
        onApp={go} onAction={act} onOpenMail={(id) => { setView('mail'); void openEmail(id); }} />
    ) : view === 'calendar' ? <Suspense fallback={null}><div className="h-full"><Calendar client={client} onOpenNav={() => setDrawer(true)} /></div></Suspense>
    : view === 'contacts' ? <Suspense fallback={placeholder('Contacts')}><ContactsApp client={client} showMenu={isPhone} onMenu={() => setDrawer(true)} onCompose={(to) => setCompose({ to, body: sigBlock })} notify={(text) => setToast({ text })} /></Suspense>
    : view === 'files' ? <Suspense fallback={placeholder('Files')}><FilesApp client={client} showMenu={isPhone} onMenu={() => setDrawer(true)} onCompose={(to) => setCompose({ to, body: sigBlock })} notify={(text) => setToast({ text })} /></Suspense>
    : view === 'admin' && org ? <Suspense fallback={null}><div className="h-full"><Admin me={me} domain={org.domain} onBack={() => setView('mail')} onOpenNav={() => setDrawer(true)} /></div></Suspense>
    : null;

  const phoneNav = (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex h-[52px] items-center px-4"><img src={theme === 't-dark' ? '/fllare_wordmark_dark.svg' : '/fllare_wordmark_light.svg'} alt="Fllare" className="h-5" /></div>
      <nav className="flex flex-col gap-0.5 p-2" aria-label="Apps">
        {[...APPS, ...(org?.isAdmin ? [{ id: 'admin' as const, label: 'Workspace admin', icon: Building2 }] : [])].map((a) => (
          <Button key={a.id} variant={view === a.id ? 'secondary' : 'ghost'} className="justify-start gap-3" aria-label={a.label} onClick={() => go(a.id)}><a.icon className="size-4" />{a.label}</Button>
        ))}
      </nav>
      {view === 'mail' && <div className="border-t">{folders}</div>}
    </div>
  );

  return (
    <div className="flex h-svh overflow-hidden bg-background text-foreground">
      {isPhone ? (
        <div className="min-w-0 flex-1">
          <Sheet open={drawer} onOpenChange={setDrawer}>
            <SheetContent side="left" className="w-72 p-0">
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              {phoneNav}
            </SheetContent>
          </Sheet>
          {view === 'mail' ? (selId ? display : list) : other}
        </div>
      ) : (
        <>
          {rail}
          <div className="min-w-0 flex-1">
            {view === 'mail' ? (
              <ResizablePanelGroup orientation="horizontal">
                <ResizablePanel defaultSize={220} minSize={180} maxSize={300}>{folders}</ResizablePanel>
                <ResizableHandle />
                <ResizablePanel defaultSize="36" minSize={320}>{list}</ResizablePanel>
                <ResizableHandle withHandle />
                <ResizablePanel minSize={420}>{display}</ResizablePanel>
              </ResizablePanelGroup>
            ) : other}
          </div>
        </>
      )}
      <CommandPalette
        open={palette} onOpenChange={setPalette} people={contacts} dark={theme === 't-dark'} isAdmin={Boolean(org?.isAdmin)}
        onApp={go} onAction={act} onEmail={(to) => setCompose({ to, body: sigBlock })}
        onSearchMail={(q) => { setView('mail'); setQuery(q); runSearch(q); }}
      />
      {settings && <Suspense fallback={null}><Settings client={client} identity={identity} theme={theme} onToggleTheme={onToggleTheme} onIdentity={setIdentity} onClose={() => setSettings(false)} /></Suspense>}
      {compose && <Compose init={compose} from={me} onSend={send} onUpload={(f) => client.upload(f)} contacts={contacts} onClose={() => setCompose(null)} />}
      {!online && (
        <div role="status" className="fixed inset-x-0 top-3 z-50 mx-auto w-fit max-w-[92vw] rounded-md border bg-background px-3 py-2 text-sm">
          You’re offline. New mail will appear when you reconnect.
        </div>
      )}
    </div>
  );
}
