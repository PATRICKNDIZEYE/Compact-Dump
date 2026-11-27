import { useState, type FormEvent } from 'react';
import { parseAddresses } from './jmap';

interface Props {
  from: string;
  onSend: (to: string, subject: string, body: string) => Promise<void>;
  onClose: () => void;
}

export function Compose({ from, onSend, onClose }: Props) {
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (parseAddresses(to).length === 0) return setError('Add at least one recipient.');
    setBusy(true);
    setError(null);
    try {
      await onSend(to, subject, body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Send failed.');
      setBusy(false);
    }
  };

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="modal" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && !busy && onClose()}>
        <div className="modal-h">
          <h3>New message</h3>
          <button type="button" className="ib" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="muted small">From {from}</div>
        <input placeholder="To (comma separated)" value={to} onChange={(e) => setTo(e.target.value)} autoFocus />
        <input placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
        <textarea placeholder="Write something…" rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
        {error && <div className="err" role="alert">{error}</div>}
        <div className="modal-f">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>Discard</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Sending…' : 'Send'}</button>
        </div>
      </form>
    </div>
  );
}
