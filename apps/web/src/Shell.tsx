import { useCallback, useEffect, useRef, useState } from 'react';
import { Compose } from './Compose';
import { parseAddresses, roleId, type Email, type Identity, type JmapClient, type Mailbox } from './jmap';
import { Reader } from './Reader';
import { colorFor, displayName, initials, shortTime } from './util';
import { Wordmark } from './Wordmark';

interface Props {
  client: JmapClient;
  theme: string;
  onToggleTheme: () => void;
  onLogout: () => void;
}

const POLL_MS = 15000;
const ROLE_ORDER = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash'];
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

export function Shell({ client, theme, onToggleTheme, onLogout }: Props) {
  const [boxes, setBoxes] = useState<Mailbox[]>([]);
  const [boxId, setBoxId] = useState<string | null>(null);
  const [emails, setEmails] = useState<Email[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [open, setOpen] = useState<Email | null>(null);
  const [readState, setReadState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [composing, setComposing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const boxIdRef = useRef<string | null>(null);
  boxIdRef.current = boxId;

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const bs = await client.mailboxes();
      setBoxes(bs);
      const id = boxIdRef.current ?? roleId(bs, 'inbox') ?? bs[0]?.id ?? null;
      if (id !== boxIdRef.current) setBoxId(id);
      if (id) setEmails(await client.list(id));
      setListError(null);
    } catch (e) {
      setListError(msg(e));
    } finally {
      setRefreshing(false);
    }
  }, [client]);

  useEffect(() => {
    void refresh();
    client.identities().then((l) => setIdentity(l[0] ?? null)).catch(() => undefined);
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [client, refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const pickBox = (id: string) => {
    setBoxId(id);
    boxIdRef.current = id;
    setEmails(null);
    setSelId(null);
    setOpen(null);
    setReadState('idle');
    client.list(id).then((l) => { if (boxIdRef.current === id) { setEmails(l); setListError(null); } }).catch((e) => setListError(msg(e)));
  };

  const openEmail = async (id: string) => {
    setSelId(id);
    setReadState('loading');
    try {
      const e = await client.read(id);
      setSelId((cur) => { if (cur === id) { setOpen(e); setReadState('idle'); } return cur; });
      if (!e.keywords?.$seen) {
        await client.markSeen(id);
        setEmails((l) => l?.map((m) => (m.id === id ? { ...m, keywords: { ...m.keywords, $seen: true } } : m)) ?? l);
        setBoxes((bs) => bs.map((b) => (b.id === boxIdRef.current ? { ...b, unreadEmails: Math.max(0, b.unreadEmails - 1) } : b)));
      }
    } catch {
      setSelId((cur) => { if (cur === id) setReadState('error'); return cur; });
    }
  };

  const send = async (to: string, subject: string, body: string) => {
    const draftsId = roleId(boxes, 'drafts');
    const sentId = roleId(boxes, 'sent');
    if (!draftsId || !sentId) throw new Error('Drafts or Sent mailbox not found.');
    if (!identity) throw new Error('No sending identity found.');
    await client.send({
      identityId: identity.id,
      from: { name: identity.name || null, email: identity.email },
      to: parseAddresses(to), subject, body, draftsId, sentId,
    });
    setComposing(false);
    setToast('Message sent');
    void refresh();
  };

  const sorted = [...boxes].sort((a, b) => {
    const ia = ROLE_ORDER.indexOf(a.role ?? ''), ib = ROLE_ORDER.indexOf(b.role ?? '');
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
  });
  const current = boxes.find((b) => b.id === boxId);
  const sentLike = current?.role === 'sent' || current?.role === 'drafts';
  const unread = current?.unreadEmails ?? 0;

  return (
    <div className="app">
      <aside className="side">
        <div className="brand"><Wordmark /></div>
        <button className="btn btn-primary" onClick={() => setComposing(true)}>+ Compose</button>
        {sorted.map((b) => (
          <button key={b.id} className={`nav${b.id === boxId ? ' on' : ''}`} onClick={() => pickBox(b.id)}>
            <i />{b.name}
            {b.unreadEmails > 0 && <span className="n">{b.unreadEmails}</span>}
          </button>
        ))}
        <div className="foot">
          <b>{identity?.email ?? client.session.username}</b>
          <div className="foot-row">
            <button className="btn btn-ghost btn-sm" onClick={onToggleTheme}>{theme === 't-dark' ? 'Light mode' : 'Dark mode'}</button>
            <button className="btn btn-ghost btn-sm" onClick={onLogout}>Sign out</button>
          </div>
        </div>
      </aside>

      <section className="list">
        <div className="lh">
          <div className="t">
            <h3>{current?.name ?? 'Mail'}</h3>
            <span className="lh-r">
              {unread > 0 && <span className="chip chip-new">{unread} new</span>}
              <button className={`ib${refreshing ? ' spin' : ''}`} onClick={() => void refresh()} title="Refresh" aria-label="Refresh">⟳</button>
            </span>
          </div>
        </div>
        <div className="rows">
          {listError && <div className="state err-state">{listError} <button className="btn btn-ghost btn-sm" onClick={() => void refresh()}>Retry</button></div>}
          {!listError && emails === null && <div className="state muted"><span className="pulse" />Loading messages…</div>}
          {!listError && emails?.length === 0 && (
            <div className="state"><div className="empty-dot" /><b>Nothing here yet</b><span className="muted">New mail will show up in {current?.name ?? 'this mailbox'}.</span></div>
          )}
          {emails?.map((m) => {
            const who = sentLike ? displayName(m.to) : displayName(m.from);
            const addr = (sentLike ? m.to : m.from)?.[0]?.email ?? who;
            const isUnread = !m.keywords?.$seen && !m.keywords?.$draft;
            return (
              <button key={m.id} className={`row${isUnread ? ' unread' : ''}${m.id === selId ? ' sel' : ''}`} onClick={() => void openEmail(m.id)}>
                <div className="av" style={{ background: colorFor(addr) }}>{initials(who)}</div>
                <div className="c">
                  <div className="t"><span className="from">{who}</span><span className="time">{shortTime(m.receivedAt)}</span></div>
                  <div className="subj">{m.subject || '(no subject)'}</div>
                  <div className="prev">{m.preview}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="read">
        {readState === 'loading' && <div className="state muted"><span className="pulse" />Opening…</div>}
        {readState === 'error' && <div className="state err-state">Could not open this message.</div>}
        {readState === 'idle' && open && selId === open.id && <Reader email={open} />}
        {readState === 'idle' && !(open && selId === open.id) && (
          <div className="state"><div className="empty-dot" /><b>Select a message</b><span className="muted">Pick something from the list to read it.</span></div>
        )}
      </section>

      {composing && <Compose from={identity?.email ?? client.session.username} onSend={send} onClose={() => setComposing(false)} />}
      {toast && (
        <div className="toast toast-fixed" role="status">
          {toast}
          <button className="btn btn-ghost btn-sm" disabled title="Coming soon">Undo</button>
        </div>
      )}
    </div>
  );
}
