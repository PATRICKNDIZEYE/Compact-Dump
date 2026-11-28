import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { Identity, JmapClient, Vacation } from './jmap';
import { useFocusTrap } from './useFocusTrap';

type Section = 'profile' | 'signature' | 'away' | 'notifications' | 'appearance' | 'shortcuts';
const SECTIONS: [Section, string][] = [
  ['profile', 'Profile'], ['signature', 'Signature'], ['away', 'Out of office'], ['notifications', 'Notifications'], ['appearance', 'Appearance'], ['shortcuts', 'Keyboard shortcuts'],
];
const SHORTCUTS: [string, string][] = [
  ['C', 'Compose a new message'], ['/', 'Search mail'], ['J / K', 'Next / previous conversation'], ['R', 'Reply'], ['F', 'Forward'],
  ['E', 'Archive'], ['#', 'Delete'], ['S', 'Flag or unflag'], ['U', 'Mark as unread'], ['Esc', 'Close'], ['⌘ / Ctrl + Enter', 'Send'],
];

const toInput = (iso: string | null) => (iso ? iso.slice(0, 10) : '');
const fromInput = (d: string, end = false) => (d ? `${d}T${end ? '23:59:59' : '00:00:00'}Z` : null);
const gb = (n: number) => `${(n / 1024 / 1024 / 1024).toFixed(n > 1024 ** 3 * 10 ? 0 : 1)} GB`;
const mb = (n: number) => (n < 1024 ** 3 ? `${Math.max(0.1, n / 1024 / 1024).toFixed(1)} MB` : gb(n));

interface Props {
  client: JmapClient;
  identity: Identity | null;
  theme: string;
  onToggleTheme: () => void;
  onIdentity: (i: Identity) => void;
  onClose: () => void;
}

export function Settings({ client, identity, theme, onToggleTheme, onIdentity, onClose }: Props) {
  const trap = useFocusTrap<HTMLDivElement>();
  const [section, setSection] = useState<Section>('profile');
  const [name, setName] = useState(identity?.name ?? '');
  const [sig, setSig] = useState(identity?.textSignature ?? '');
  const [vac, setVac] = useState<Vacation | null>(null);
  const [storage, setStorage] = useState<{ used: number; limit: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [notify, setNotify] = useState(() => localStorage.getItem('fllare.notify') === '1' && supported && Notification.permission === 'granted');
  const [perm, setPerm] = useState<string>(() => (supported ? Notification.permission : 'unsupported'));
  const toggleNotify = async (on: boolean) => {
    setError(null);
    if (!on) { localStorage.setItem('fllare.notify', '0'); setNotify(false); return; }
    if (!supported) { setError('This browser doesn’t support notifications.'); return; }
    const p = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    setPerm(p);
    if (p !== 'granted') { setError('Notifications are blocked for this site. Allow them in your browser’s site settings.'); return; }
    localStorage.setItem('fllare.notify', '1'); setNotify(true);
  };
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    client.vacation().then(setVac).catch(() => setVac({ isEnabled: false, fromDate: null, toDate: null, subject: null, textBody: null }));
    client.storage().then(setStorage).catch(() => undefined);
  }, [client]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (what: string, fn: () => Promise<void>) => {
    setSaving(true); setError(null); setSaved(null);
    try { await fn(); setSaved(what); setTimeout(() => setSaved(null), 2500); }
    catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t save.'); }
    finally { setSaving(false); }
  };

  const saveIdentity = (patch: { name?: string; textSignature?: string }, label: string) => (e: FormEvent) => {
    e.preventDefault();
    if (!identity) { setError('No sending identity on this account.'); return; }
    void run(label, async () => { await client.updateIdentity(identity.id, patch); onIdentity({ ...identity, ...patch }); });
  };

  const saveVac = (e: FormEvent) => {
    e.preventDefault();
    if (!vac) return;
    if (vac.isEnabled && !vac.textBody?.trim()) { setError('Write the reply people will receive.'); return; }
    void run('Out of office', () => client.setVacation(vac));
  };

  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={trap} className="settings" role="dialog" aria-modal="true" aria-label="Settings">
        <header className="sheet-head">
          <h2>Settings</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings"><X size={16} /></button>
        </header>
        <div className="settings-grid">
          <nav className="settings-nav" aria-label="Settings sections">
            {SECTIONS.map(([k, label]) => (
              <button key={k} className={section === k ? 'on' : ''} aria-current={section === k ? 'page' : undefined} onClick={() => { setSection(k); setError(null); setSaved(null); }}>{label}</button>
            ))}
            {storage && storage.limit > 0 && (
              <div className="storage">
                <div className="storage-bar"><i style={{ width: `${Math.min(100, (storage.used / storage.limit) * 100)}%` }} /></div>
                <span>{mb(storage.used)} of {gb(storage.limit)} used</span>
              </div>
            )}
          </nav>

          <div className="settings-pane">
            {section === 'profile' && (
              <form onSubmit={saveIdentity({ name: name.trim() }, 'Profile')}>
                <h3>Profile</h3>
                <p className="settings-lead">How your name appears to people you email.</p>
                <div className="sfield"><label htmlFor="s-name">Display name</label><input id="s-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></div>
                <div className="sfield"><label>Email address</label><div className="sstatic">{identity?.email ?? client.session.username}</div></div>
                <Actions saving={saving} saved={saved === 'Profile'} disabled={name.trim() === (identity?.name ?? '')} />
              </form>
            )}

            {section === 'signature' && (
              <form onSubmit={saveIdentity({ textSignature: sig }, 'Signature')}>
                <h3>Signature</h3>
                <p className="settings-lead">Added to the end of new messages and replies.</p>
                <div className="sfield"><label htmlFor="s-sig">Signature</label><textarea id="s-sig" rows={6} value={sig} onChange={(e) => setSig(e.target.value)} placeholder={'Amara Okafor\nFinance Lead · Ministry of ICT'} /></div>
                <Actions saving={saving} saved={saved === 'Signature'} disabled={sig === (identity?.textSignature ?? '')} />
              </form>
            )}

            {section === 'away' && (
              <form onSubmit={saveVac}>
                <h3>Out of office</h3>
                <p className="settings-lead">Reply automatically while you’re away. Each sender gets the reply once.</p>
                {!vac ? <p className="muted">Loading…</p> : (
                  <>
                    <label className="toggle-row">
                      <input type="checkbox" checked={vac.isEnabled} onChange={(e) => setVac({ ...vac, isEnabled: e.target.checked })} />
                      <span className={`tog${vac.isEnabled ? '' : ' off'}`} aria-hidden="true" />
                      <span>{vac.isEnabled ? 'Automatic replies are on' : 'Automatic replies are off'}</span>
                    </label>
                    <div className="sfield-row">
                      <div className="sfield"><label htmlFor="s-from">First day (optional)</label><input id="s-from" type="date" value={toInput(vac.fromDate)} onChange={(e) => setVac({ ...vac, fromDate: fromInput(e.target.value) })} /></div>
                      <div className="sfield"><label htmlFor="s-to">Last day (optional)</label><input id="s-to" type="date" value={toInput(vac.toDate)} onChange={(e) => setVac({ ...vac, toDate: fromInput(e.target.value, true) })} /></div>
                    </div>
                    <div className="sfield"><label htmlFor="s-vsub">Subject</label><input id="s-vsub" value={vac.subject ?? ''} placeholder="Out of office" onChange={(e) => setVac({ ...vac, subject: e.target.value || null })} /></div>
                    <div className="sfield"><label htmlFor="s-vbody">Message</label><textarea id="s-vbody" rows={6} value={vac.textBody ?? ''} placeholder="I’m away until Monday and will reply when I’m back." onChange={(e) => setVac({ ...vac, textBody: e.target.value || null })} /></div>
                    <Actions saving={saving} saved={saved === 'Out of office'} />
                  </>
                )}
              </form>
            )}

            {section === 'notifications' && (
              <div>
                <h3>Notifications</h3>
                <p className="settings-lead">Get a desktop notification when new mail arrives while Fllare is in the background.</p>
                <label className="toggle-row">
                  <input type="checkbox" checked={notify} onChange={(e) => void toggleNotify(e.target.checked)} />
                  <span className={`tog${notify ? '' : ' off'}`} aria-hidden="true" />
                  <span>{notify ? 'Desktop notifications are on' : 'Desktop notifications are off'}</span>
                </label>
                {perm === 'denied' && <p className="muted small">Your browser is blocking notifications for this site.</p>}
              </div>
            )}

            {section === 'appearance' && (
              <div>
                <h3>Appearance</h3>
                <p className="settings-lead">Choose how Fllare looks on this device.</p>
                <div className="theme-choice" role="radiogroup" aria-label="Theme">
                  {(['t-light', 't-dark'] as const).map((t) => (
                    <button key={t} role="radio" aria-checked={theme === t} className={`theme-card ${t}${theme === t ? ' on' : ''}`} onClick={() => theme !== t && onToggleTheme()}>
                      <span className="tc-preview"><i /><i /><i /></span>
                      <span className="tc-label">{t === 't-light' ? 'Light' : 'Dark'}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {section === 'shortcuts' && (
              <div>
                <h3>Keyboard shortcuts</h3>
                <p className="settings-lead">Work through mail without touching the mouse.</p>
                <dl className="shortcut-list">
                  {SHORTCUTS.map(([k, v]) => (<div key={k}><dt>{k.split(' ').map((p, i) => (p === '/' || p === '+' ? <span key={i}> {p} </span> : <kbd key={i}>{p}</kbd>))}</dt><dd>{v}</dd></div>))}
                </dl>
              </div>
            )}

            {error && <div className="settings-error" role="alert">{error}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

function Actions({ saving, saved, disabled }: { saving: boolean; saved: boolean; disabled?: boolean }) {
  return (
    <div className="settings-actions">
      <button className="send-btn" disabled={saving || disabled}>{saving ? 'Saving…' : 'Save'}</button>
      {saved && <span className="saved" role="status">Saved</span>}
    </div>
  );
}
