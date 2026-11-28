import { Paperclip, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { parseAddresses } from './jmap';
import { RecipientInput, type Contact } from './RecipientInput';
import { useFocusTrap } from './useFocusTrap';

export interface ComposeInit {
  title?: string;
  to?: string;
  cc?: string;
  subject?: string;
  body?: string;
  inReplyTo?: string[];
  references?: string[];
  attachments?: Uploaded[];
}

export interface Uploaded { blobId: string; name: string; type: string; size: number }
type Pending = { key: string; name: string; size: number; state: 'uploading' | 'done' | 'error'; file?: Uploaded; error?: string };

const fmt = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

interface Props {
  init: ComposeInit;
  from: string;
  onSend: (c: { to: string; cc: string; subject: string; body: string; inReplyTo?: string[]; references?: string[]; attachments?: Uploaded[] }) => Promise<void>;
  onUpload: (f: File) => Promise<Uploaded>;
  contacts: Contact[];
  onClose: () => void;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

export function Compose({ init, from, onSend, onUpload, contacts, onClose }: Props) {
  const [to, setTo] = useState(init.to ?? '');
  const [cc, setCc] = useState(init.cc ?? '');
  const [showCc, setShowCc] = useState(Boolean(init.cc));
  const [subject, setSubject] = useState(init.subject ?? '');
  const [body, setBody] = useState(init.body ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<Pending[]>(() => (init.attachments ?? []).map((f) => ({ key: f.blobId, name: f.name, size: f.size, state: 'done', file: f })));
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const trap = useFocusTrap<HTMLFormElement>();
  const uploading = files.some((f) => f.state === 'uploading');

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    for (const f of Array.from(list)) {
      const key = `${f.name}-${f.size}-${Math.random().toString(36).slice(2)}`;
      setFiles((cur) => [...cur, { key, name: f.name, size: f.size, state: 'uploading' }]);
      onUpload(f)
        .then((u) => setFiles((cur) => cur.map((p) => (p.key === key ? { ...p, state: 'done', file: u } : p))))
        .catch((e) => setFiles((cur) => cur.map((p) => (p.key === key ? { ...p, state: 'error', error: e instanceof Error ? e.message : 'Upload failed' } : p))));
    }
  };
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const toRef = useRef<HTMLInputElement>(null);
  const dirty = to !== (init.to ?? '') || subject !== (init.subject ?? '') || body !== (init.body ?? '') || cc !== (init.cc ?? '') || files.length !== (init.attachments?.length ?? 0);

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
    if (uploading) { setError('Wait for attachments to finish uploading.'); return; }
    if (files.some((f) => f.state === 'error')) { setError('Remove the attachments that failed to upload.'); return; }
    setBusy(true);
    setError(null);
    try {
      await onSend({ to, cc, subject, body, inReplyTo: init.inReplyTo, references: init.references, attachments: files.flatMap((f) => (f.file ? [f.file] : [])) });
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
      <form
        ref={trap}
        role="dialog"
        aria-modal="true"
        className={`sheet${drag ? ' dragging' : ''}`}
        onSubmit={submit}
        onKeyDown={onKey}
        aria-label={init.title ?? 'New message'}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
      >
        <header className="sheet-head">
          <h2>{init.title ?? 'New message'}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close"><X size={16} /></button>
        </header>
        <div className="sheet-row"><span className="sheet-label">From</span><span className="sheet-static">{from}</span></div>
        <label className="sheet-row">
          <span className="sheet-label">To</span>
          <RecipientInput ref={toRef} value={to} onChange={setTo} contacts={contacts} placeholder="name@company.com" ariaLabel="To" />
          {!showCc && <button type="button" className="text-btn" onClick={() => setShowCc(true)}>Cc</button>}
        </label>
        {showCc && (
          <label className="sheet-row"><span className="sheet-label">Cc</span>
            <RecipientInput value={cc} onChange={setCc} contacts={contacts} ariaLabel="Cc" />
          </label>
        )}
        <label className="sheet-row"><span className="sheet-label">Subject</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <textarea ref={bodyRef} className="sheet-body" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Message" placeholder="Write your message" />
        {files.length > 0 && (
          <ul className="sheet-files" aria-label="Attachments">
            {files.map((f) => (
              <li key={f.key} className={f.state}>
                <Paperclip size={13} aria-hidden="true" />
                <span className="sf-name">{f.name}</span>
                <span className="sf-meta">{f.state === 'uploading' ? 'Uploading…' : f.state === 'error' ? f.error : fmt(f.size)}</span>
                <button type="button" className="sf-x" onClick={() => setFiles((cur) => cur.filter((p) => p.key !== f.key))} aria-label={`Remove ${f.name}`}><X size={13} /></button>
              </li>
            ))}
          </ul>
        )}
        {error && <div className="sheet-error" role="alert">{error}</div>}
        <footer className="sheet-foot">
          <button className="send-btn" disabled={busy || uploading}>{busy ? 'Sending…' : 'Send'}</button>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
          <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="Attach files" title="Attach files"><Paperclip size={16} /></button>
          <span className="hint"><kbd>{isMac ? '⌘' : 'Ctrl'}</kbd><kbd>↵</kbd> to send</span>
          <button type="button" className="text-btn end" onClick={close} disabled={busy}>Discard</button>
        </footer>
      </form>
    </div>
  );
}
