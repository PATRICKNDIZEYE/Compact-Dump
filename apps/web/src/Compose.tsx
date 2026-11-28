import { X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { parseAddresses } from './jmap';

export interface ComposeInit {
  title?: string;
  to?: string;
  cc?: string;
  subject?: string;
  body?: string;
  inReplyTo?: string[];
  references?: string[];
}

interface Props {
  init: ComposeInit;
  from: string;
  onSend: (c: { to: string; cc: string; subject: string; body: string; inReplyTo?: string[]; references?: string[] }) => Promise<void>;
  onClose: () => void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function Compose({ init, from, onSend, onClose }: Props) {
  const [to, setTo] = useState(init.to ?? '');
  const [cc, setCc] = useState(init.cc ?? '');
  const [showCc, setShowCc] = useState(Boolean(init.cc));
  const [subject, setSubject] = useState(init.subject ?? '');
  const [body, setBody] = useState(init.body ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const dirty = to !== (init.to ?? '') || subject !== (init.subject ?? '') || body !== (init.body ?? '') || cc !== (init.cc ?? '');

  useEffect(() => {
    // Replies start in the body, above the quote; new messages start at To.
    if (init.to && bodyRef.current) { bodyRef.current.focus(); bodyRef.current.setSelectionRange(0, 0); }
    else toRef.current?.focus();
  }, [init.to]);

  const close = () => {
    if (busy) return;
    if (dirty && !window.confirm('Discard this message?')) return;
    onClose();
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    if (parseAddresses(to).length === 0) { setError('Add at least one recipient.'); toRef.current?.focus(); return; }
    setBusy(true);
    setError(null);
    try {
      await onSend({ to, cc, subject, body, inReplyTo: init.inReplyTo, references: init.references });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t send. Your message is still here.');
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); }
  };

  return (
    <div className="sheet-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <form className="sheet" onSubmit={submit} onKeyDown={onKey} aria-label={init.title ?? 'New message'}>
        <header className="sheet-head">
          <h2>{init.title ?? 'New message'}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close"><X size={16} /></button>
        </header>
        <div className="sheet-row"><span className="sheet-label">From</span><span className="sheet-static">{from}</span></div>
        <label className="sheet-row">
          <span className="sheet-label">To</span>
          <input ref={toRef} value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@company.com" autoComplete="off" spellCheck={false} />
          {!showCc && <button type="button" className="text-btn" onClick={() => setShowCc(true)}>Cc</button>}
        </label>
        {showCc && (
          <label className="sheet-row"><span className="sheet-label">Cc</span>
            <input value={cc} onChange={(e) => setCc(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
        )}
        <label className="sheet-row"><span className="sheet-label">Subject</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <textarea ref={bodyRef} className="sheet-body" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Message" placeholder="Write your message" />
        {error && <div className="sheet-error" role="alert">{error}</div>}
        <footer className="sheet-foot">
          <button className="send-btn" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
          <span className="hint"><kbd>{isMac ? '⌘' : 'Ctrl'}</kbd><kbd>↵</kbd> to send</span>
          <button type="button" className="text-btn end" onClick={close} disabled={busy}>Discard</button>
        </footer>
      </form>
    </div>
  );
}
