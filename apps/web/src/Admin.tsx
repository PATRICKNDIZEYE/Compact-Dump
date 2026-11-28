import { ArrowLeft, Check, Copy, KeyRound, Menu, MoreHorizontal, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { admin, LOCAL_PART, type AdminUser, type DnsRecord } from './adminApi';
import { useFocusTrap } from './useFocusTrap';
import { initials } from './util';

type Tab = 'users' | 'domain';
const mb = (n?: number) => (n === undefined ? '—' : n < 1024 * 1024 ? `${Math.max(0, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(1)} GB`);
const err = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="text-btn" onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }} aria-label={`${label}: ${text.slice(0, 40)}`}>
      {done ? <Check size={14} /> : <Copy size={14} />} {done ? 'Copied' : label}
    </button>
  );
}

/** Shown once after create or reset: the only time the temporary password is visible. */
function Secret({ title, email, password, onDone }: { title: string; email: string; password: string; onDone: () => void }) {
  const trap = useFocusTrap<HTMLDivElement>();
  return (
    <div className="sheet-back"><div ref={trap} className="dialog" role="dialog" aria-modal="true" aria-label={title}>
      <h2>{title}</h2>
      <p className="dialog-lead">Share this temporary password with <b>{email}</b> through a channel you trust. It won’t be shown again.</p>
      <div className="secret"><code>{password}</code><CopyButton text={password} /></div>
      <div className="dialog-actions"><button className="send-btn" onClick={onDone}>Done</button></div>
    </div></div>
  );
}

function AddUser({ domain, onCreated, onClose }: { domain: string; onCreated: (u: AdminUser, pw: string) => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [local, setLocal] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = LOCAL_PART.test(local);
  const trap = useFocusTrap<HTMLFormElement>();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) { setError('Use letters, numbers, dots, dashes or underscores.'); return; }
    setBusy(true); setError(null);
    try { const r = await admin.create(local, name.trim()); onCreated(r.user, r.tempPassword); }
    catch (x) { setError(err(x)); setBusy(false); }
  };
  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form ref={trap} className="dialog" onSubmit={submit} role="dialog" aria-modal="true" aria-label="Add a person" onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}>
        <h2>Add a person</h2>
        <p className="dialog-lead">They get a mailbox on {domain} and a temporary password to sign in.</p>
        <div className="sfield"><label htmlFor="a-name">Full name</label><input id="a-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Grace Uwase" required /></div>
        <div className="sfield"><label htmlFor="a-local">Email address</label>
          <div className="addr-input"><input id="a-local" value={local} onChange={(e) => setLocal(e.target.value.toLowerCase().replace(/\s/g, ''))} placeholder="grace" spellCheck={false} autoComplete="off" aria-invalid={local && !valid ? true : undefined} /><span>@{domain}</span></div>
        </div>
        {error && <div className="settings-error" role="alert">{error}</div>}
        <div className="dialog-actions">
          <button type="button" className="text-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="send-btn" disabled={busy || !name.trim() || !local}>{busy ? 'Adding…' : 'Add person'}</button>
        </div>
      </form>
    </div>
  );
}

function RemoveUser({ user, onRemoved, onClose }: { user: AdminUser; onRemoved: () => void; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const trap = useFocusTrap<HTMLFormElement>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await admin.remove(user.id, typed.trim()); onRemoved(); }
    catch (x) { setError(err(x)); setBusy(false); }
  };
  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form ref={trap} className="dialog" onSubmit={submit} role="alertdialog" aria-modal="true" aria-label="Remove person" onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}>
        <h2>Remove {user.name || user.email}?</h2>
        <p className="dialog-lead">Their mailbox and all of its mail will be permanently deleted. This can’t be undone.</p>
        <div className="sfield"><label htmlFor="r-confirm">Type <b>{user.email}</b> to confirm</label><input id="r-confirm" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} autoComplete="off" /></div>
        {error && <div className="settings-error" role="alert">{error}</div>}
        <div className="dialog-actions">
          <button type="button" className="text-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="danger-btn" disabled={busy || typed.trim().toLowerCase() !== user.email.toLowerCase()}>{busy ? 'Removing…' : 'Remove permanently'}</button>
        </div>
      </form>
    </div>
  );
}

interface Props { me: string; domain: string; onBack: () => void; onOpenNav: () => void }

export function Admin({ me, domain, onBack, onOpenNav }: Props) {
  const [tab, setTab] = useState<Tab>('users');
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [dns, setDns] = useState<DnsRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<AdminUser | null>(null);
  const [secret, setSecret] = useState<{ title: string; email: string; password: string } | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadUsers = useCallback(() => { setError(null); admin.users().then(setUsers).catch((e) => setError(err(e))); }, []);
  const loadDns = useCallback(() => {
    setDns(null);
    // Order records the way people set them up: receive (MX), authorise (SPF), sign (DKIM), enforce (DMARC).
    const rank = (r: DnsRecord) => (r.type === 'MX' ? 0 : /spf1/i.test(r.value) ? 1 : /DKIM1/i.test(r.value) ? 2 : /DMARC1/i.test(r.value) ? 3 : 4);
    admin.dns().then((d) => setDns([...d.records].sort((a, b) => rank(a) - rank(b)))).catch((e) => setError(err(e)));
  }, []);
  useEffect(() => { loadUsers(); }, [loadUsers]);
  useEffect(() => { if (tab === 'domain' && dns === null) loadDns(); }, [tab, dns, loadDns]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(null), 3500); return () => clearTimeout(t); }, [notice]);

  const reset = async (u: AdminUser) => {
    setMenuFor(null);
    try { const r = await admin.reset(u.id); setSecret({ title: 'Password reset', email: u.email, password: r.tempPassword }); }
    catch (e) { setNotice(err(e)); }
  };
  const okCount = dns?.filter((r) => r.status === 'ok').length ?? 0;

  return (
    <section className="admin" aria-label="Workspace admin">
      <header className="list-head admin-head">
        <button className="icon-btn only-phone" onClick={onOpenNav} aria-label="Open folders"><Menu size={18} /></button>
        <button className="icon-btn hide-phone" onClick={onBack} aria-label="Back to mail" title="Back to mail"><ArrowLeft size={16} /></button>
        <h1>Workspace</h1>
        <span className="admin-domain">{domain}</span>
      </header>
      <nav className="admin-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'users'} className={tab === 'users' ? 'on' : ''} onClick={() => setTab('users')}>People{users ? <span className="tab-n">{users.length}</span> : null}</button>
        <button role="tab" aria-selected={tab === 'domain'} className={tab === 'domain' ? 'on' : ''} onClick={() => setTab('domain')}>Domain setup</button>
      </nav>

      <div className="admin-body">
        {error && <div className="state"><b>Couldn’t load this page</b><span>{error}</span><button className="text-btn" onClick={() => (tab === 'users' ? loadUsers() : loadDns())}>Try again</button></div>}

        {!error && tab === 'users' && (
          <>
            <div className="admin-toolbar">
              <p>Everyone with a mailbox on {domain}.</p>
              <button className="send-btn with-icon" onClick={() => setAdding(true)}><Plus size={15} /> Add person</button>
            </div>
            {users === null ? <div className="skeletons">{[0, 1, 2].map((i) => <div key={i} className="sk-row"><span /><span /></div>)}</div> : (
              <table className="people">
                <thead><tr><th>Name</th><th>Email</th><th className="num">Storage</th><th aria-label="Actions" /></tr></thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td><span className="person"><span className="avatar sm">{initials(u.name || u.email)}</span>{u.name || '—'}{u.email.toLowerCase() === me.toLowerCase() && <span className="you">You</span>}</span></td>
                      <td className="muted">{u.email}</td>
                      <td className="num muted">{mb(u.usedBytes)}{u.quotaBytes ? ` / ${mb(u.quotaBytes)}` : ''}</td>
                      <td className="row-actions">
                        <button className="icon-btn" onClick={() => setMenuFor(menuFor === u.id ? null : u.id)} aria-label={`Actions for ${u.email}`} aria-expanded={menuFor === u.id}><MoreHorizontal size={16} /></button>
                        {menuFor === u.id && (
                          <div className="menu row-menu" role="menu">
                            <button role="menuitem" onClick={() => void reset(u)}><KeyRound size={15} /> Reset password</button>
                            {u.email.toLowerCase() !== me.toLowerCase() && <button role="menuitem" className="danger" onClick={() => { setMenuFor(null); setRemoving(u); }}><Trash2 size={15} /> Remove</button>}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        {!error && tab === 'domain' && (
          <>
            <div className="admin-toolbar">
              <p>Add these records at your domain registrar so mail to and from {domain} is delivered and trusted.{dns ? ` ${okCount} of ${dns.length} verified.` : ''}</p>
              <button className="text-btn strong" onClick={loadDns}><RotateCw size={14} /> Check again</button>
            </div>
            {dns === null ? <div className="skeletons">{[0, 1, 2, 3].map((i) => <div key={i} className="sk-row"><span /><span /></div>)}</div> : (
              <ul className="dns-list">
                {dns.map((r, i) => (
                  <li key={`${r.type}-${r.name}-${i}`}>
                    <div className="dns-top">
                      <span className="dns-type">{r.type}</span>
                      <span className="dns-purpose">{r.purpose}</span>
                      <span className={`dns-status ${r.status}`}>{r.status === 'ok' ? 'Verified' : r.status === 'missing' ? 'Not found' : 'Not checked'}</span>
                    </div>
                    <div className="dns-field"><span>Name</span><code>{r.name}</code><CopyButton text={r.name} /></div>
                    <div className="dns-field"><span>Value</span><code>{r.value}</code><CopyButton text={r.value} /></div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      {adding && <AddUser domain={domain} onClose={() => setAdding(false)} onCreated={(u, pw) => { setAdding(false); setSecret({ title: `${u.name || u.email} added`, email: u.email, password: pw }); loadUsers(); }} />}
      {removing && <RemoveUser user={removing} onClose={() => setRemoving(null)} onRemoved={() => { setNotice(`${removing.email} removed`); setRemoving(null); loadUsers(); }} />}
      {secret && <Secret {...secret} onDone={() => setSecret(null)} />}
      {notice && <div className="toast-bar" role="status">{notice}<button className="toast-undo" onClick={() => setNotice(null)} aria-label="Dismiss"><X size={14} /></button></div>}
    </section>
  );
}
