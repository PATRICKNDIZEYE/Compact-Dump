import { X } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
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

function Block({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h3 className="text-base font-medium tracking-[-0.02em]">{title}</h3>
      <p className="text-sm text-muted-foreground">{description}</p>
      <div className="mt-4 flex flex-col">{children}</div>
    </section>
  );
}

function Row({ label, htmlFor, description, stacked, children }: { label: string; htmlFor?: string; description?: string; stacked?: boolean; children: ReactNode }) {
  return (
    <div className={cn('flex gap-3 border-t py-4 last:border-b', stacked ? 'flex-col' : 'flex-col sm:flex-row sm:items-center sm:justify-between sm:gap-8')}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={htmlFor}>{label}</Label>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      <div className={cn(stacked ? 'w-full' : 'sm:w-72')}>{children}</div>
    </div>
  );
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

  const actions = (label: string, disabled?: boolean) => (
    <div className="mt-4 flex items-center gap-3">
      <Button type="submit" disabled={saving || disabled}>{saving ? 'Saving…' : 'Save'}</Button>
      {saved === label && <span data-saved className="text-sm text-muted-foreground" role="status">Saved</span>}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 bg-background" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={trap} data-settings className="flex h-full flex-col text-foreground" role="dialog" aria-modal="true" aria-label="Settings">
        <header className="flex h-[52px] shrink-0 items-center justify-between px-4">
          <h2 className="text-xl font-medium tracking-[-0.02em]">Settings</h2>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close settings"><X /></Button>
        </header>
        <Separator />
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav data-settings-nav aria-label="Settings sections" className="flex shrink-0 gap-1 overflow-x-auto border-b p-2 md:w-56 md:flex-col md:overflow-y-auto md:border-r md:border-b-0 md:p-3">
            {SECTIONS.map(([k, label]) => (
              <Button key={k} type="button" variant={section === k ? 'secondary' : 'ghost'} className="justify-start" aria-current={section === k ? 'page' : undefined} onClick={() => { setSection(k); setError(null); setSaved(null); }}>{label}</Button>
            ))}
            {storage && storage.limit > 0 && (
              <div className="mt-auto hidden flex-col gap-2 px-2 pt-4 md:flex">
                <div className="h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Storage used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, (storage.used / storage.limit) * 100))}>
                  <div className="h-full bg-foreground" style={{ width: `${Math.min(100, (storage.used / storage.limit) * 100)}%` }} />
                </div>
                <span className="text-xs text-muted-foreground">{mb(storage.used)} of {gb(storage.limit)} used</span>
              </div>
            )}
          </nav>

          <div data-settings-pane className="min-w-0 flex-1 overflow-y-auto px-4 py-8">
            <div className="mx-auto flex max-w-2xl flex-col gap-6">
              {section === 'profile' && (
                <form onSubmit={saveIdentity({ name: name.trim() }, 'Profile')}>
                  <Block title="Profile" description="How your name appears to people you email.">
                    <Row label="Display name" htmlFor="s-name"><Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></Row>
                    <Row label="Email address" htmlFor="s-email"><Input id="s-email" readOnly value={identity?.email ?? client.session.username} /></Row>
                    {actions('Profile', name.trim() === (identity?.name ?? ''))}
                  </Block>
                </form>
              )}

              {section === 'signature' && (
                <form onSubmit={saveIdentity({ textSignature: sig }, 'Signature')}>
                  <Block title="Signature" description="Added to the end of new messages and replies.">
                    <Row label="Signature" htmlFor="s-sig" stacked>
                      <Textarea id="s-sig" rows={6} value={sig} onChange={(e) => setSig(e.target.value)} placeholder={'Amara Okafor\nFinance Lead · Ministry of ICT'} />
                    </Row>
                    {actions('Signature', sig === (identity?.textSignature ?? ''))}
                  </Block>
                </form>
              )}

              {section === 'away' && (
                <form onSubmit={saveVac}>
                  <Block title="Out of office" description="Reply automatically while you’re away. Each sender gets the reply once.">
                    {!vac ? <p className="text-sm text-muted-foreground">Loading…</p> : (
                      <>
                        <Row label={vac.isEnabled ? 'Automatic replies are on' : 'Automatic replies are off'} htmlFor="s-von">
                          <div className="flex sm:justify-end">
                            <Switch id="s-von" data-toggle checked={vac.isEnabled} onCheckedChange={(v) => setVac({ ...vac, isEnabled: v })} />
                          </div>
                        </Row>
                        <Row label="First day (optional)" htmlFor="s-from"><Input id="s-from" type="date" value={toInput(vac.fromDate)} onChange={(e) => setVac({ ...vac, fromDate: fromInput(e.target.value) })} /></Row>
                        <Row label="Last day (optional)" htmlFor="s-to"><Input id="s-to" type="date" value={toInput(vac.toDate)} onChange={(e) => setVac({ ...vac, toDate: fromInput(e.target.value, true) })} /></Row>
                        <Row label="Subject" htmlFor="s-vsub"><Input id="s-vsub" value={vac.subject ?? ''} placeholder="Out of office" onChange={(e) => setVac({ ...vac, subject: e.target.value || null })} /></Row>
                        <Row label="Message" htmlFor="s-vbody" stacked>
                          <Textarea id="s-vbody" rows={6} value={vac.textBody ?? ''} placeholder="I’m away until Monday and will reply when I’m back." onChange={(e) => setVac({ ...vac, textBody: e.target.value || null })} />
                        </Row>
                        {actions('Out of office')}
                      </>
                    )}
                  </Block>
                </form>
              )}

              {section === 'notifications' && (
                <Block title="Notifications" description="Get a desktop notification when new mail arrives while Fllare is in the background.">
                  <Row label={notify ? 'Desktop notifications are on' : 'Desktop notifications are off'} htmlFor="s-notify" description={perm === 'denied' ? 'Your browser is blocking notifications for this site.' : undefined}>
                    <div className="flex sm:justify-end">
                      <Switch id="s-notify" data-toggle checked={notify} onCheckedChange={(v) => void toggleNotify(v)} />
                    </div>
                  </Row>
                </Block>
              )}

              {section === 'appearance' && (
                <Block title="Appearance" description="Choose how Fllare looks on this device.">
                  <Row label="Theme" description="Applies to this device only.">
                    <RadioGroup aria-label="Theme" value={theme} onValueChange={(v) => v !== theme && onToggleTheme()} className="flex gap-4 sm:justify-end">
                      {(['t-light', 't-dark'] as const).map((t) => (
                        <div key={t} className="flex items-center gap-2">
                          <RadioGroupItem id={`s-${t}`} value={t} />
                          <Label htmlFor={`s-${t}`}>{t === 't-light' ? 'Light' : 'Dark'}</Label>
                        </div>
                      ))}
                    </RadioGroup>
                  </Row>
                </Block>
              )}

              {section === 'shortcuts' && (
                <Block title="Keyboard shortcuts" description="Work through mail without touching the mouse.">
                  {SHORTCUTS.map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-4 border-t py-3 text-sm last:border-b">
                      <span>{v}</span>
                      <span className="flex items-center gap-1 text-muted-foreground">
                        {k.split(' ').map((p, i) => (p === '/' || p === '+' ? <span key={i}>{p}</span> : <Kbd key={i}>{p}</Kbd>))}
                      </span>
                    </div>
                  ))}
                </Block>
              )}

              {error && <div className="rounded-md border px-3 py-2 text-sm text-destructive" role="alert">{error}</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
