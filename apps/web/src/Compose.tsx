import { ChevronUp, Maximize2, Minimize2, Minus, Paperclip, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Kbd } from '@/components/ui/kbd';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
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
  const [minimised, setMinimised] = useState(false);
  const [expanded, setExpanded] = useState(false);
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

  const rowCls = 'sheet-row flex min-h-10 items-center gap-2 border-b px-3';
  const labelCls = 'sheet-label w-14 shrink-0 font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground';
  const title = init.title ?? 'New message';

  return (
    <>
      {expanded && <div className="sheet-back fixed inset-0 z-40 bg-background/80" onMouseDown={() => close()} aria-hidden="true" />}
      <form
        ref={trap}
        role="dialog"
        aria-modal="true"
        className={cn(
          'sheet fixed z-50 flex flex-col overflow-hidden rounded-lg border bg-card text-card-foreground',
          expanded ? 'inset-4 mx-auto my-auto max-h-[44rem] max-w-3xl' : 'bottom-4 end-4 w-[34rem] max-w-[calc(100vw-2rem)] max-sm:inset-x-2 max-sm:bottom-2 max-sm:w-auto',
          !expanded && !minimised && 'h-[32rem] max-h-[calc(100dvh-2rem)]',
          drag && 'dragging border-foreground',
        )}
        onSubmit={submit}
        onKeyDown={onKey}
        aria-label={title}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
      >
        <header className="sheet-head flex h-[52px] shrink-0 items-center gap-1 border-b px-4">
          <h2 className="min-w-0 flex-1 truncate text-base font-medium tracking-[-0.02em]">{title}</h2>
          <IconBtn label={minimised ? 'Restore' : 'Minimise'} onClick={() => setMinimised((m) => !m)}>{minimised ? <ChevronUp /> : <Minus />}</IconBtn>
          <IconBtn label={expanded ? 'Exit full size' : 'Expand'} onClick={() => { setExpanded((x) => !x); setMinimised(false); }}>{expanded ? <Minimize2 /> : <Maximize2 />}</IconBtn>
          <IconBtn label="Close" onClick={close}><X /></IconBtn>
        </header>
        <div className={cn('flex min-h-0 flex-1 flex-col', minimised && 'hidden')}>
          <div className={rowCls}><span className={labelCls}>From</span><span className="sheet-static min-w-0 truncate text-sm text-muted-foreground">{from}</span></div>
          <div className={cn(rowCls, 'py-1')}>
            <label htmlFor="to" className={labelCls}>To</label>
            <RecipientInput id="to" ref={toRef} value={to} onChange={setTo} contacts={contacts} placeholder="name@company.com" ariaLabel="To" />
            {!showCc && <Button type="button" variant="ghost" size="xs" onClick={() => setShowCc(true)}>Cc</Button>}
          </div>
          {showCc && (
            <div className={cn(rowCls, 'py-1')}>
              <label htmlFor="cc" className={labelCls}>Cc</label>
              <RecipientInput id="cc" value={cc} onChange={setCc} contacts={contacts} ariaLabel="Cc" />
            </div>
          )}
          <div className={rowCls}>
            <label htmlFor="subject" className={labelCls}>Subject</label>
            <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="h-8 flex-1 rounded-none border-0 bg-transparent px-1 focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent" />
          </div>
          <Textarea ref={bodyRef} id="body" className="sheet-body min-h-0 flex-1 resize-none rounded-none border-0 bg-transparent px-4 py-3 focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Message" placeholder="Write your message" />
          {files.length > 0 && (
            <ul className="sheet-files flex shrink-0 flex-wrap gap-1.5 border-t px-3 py-2" aria-label="Attachments">
              {files.map((f) => (
                <li key={f.key} className={f.state}>
                  <Badge variant={f.state === 'error' ? 'destructive' : 'secondary'} className="h-6 max-w-64 gap-1 pe-1">
                    <Paperclip aria-hidden="true" />
                    <span className="sf-name truncate">{f.name}</span>
                    <span className="sf-meta shrink-0 font-normal text-muted-foreground">{f.state === 'uploading' ? 'Uploading…' : f.state === 'error' ? f.error : fmt(f.size)}</span>
                    <button type="button" className="sf-x inline-flex size-4 shrink-0 items-center justify-center rounded-full hover:bg-background focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setFiles((cur) => cur.filter((p) => p.key !== f.key))} aria-label={`Remove ${f.name}`}><X aria-hidden="true" /></button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          {error && <div className="sheet-error shrink-0 border-t px-4 py-2 text-sm text-destructive" role="alert">{error}</div>}
          <footer className="sheet-foot flex h-[52px] shrink-0 items-center gap-2 border-t px-3">
            <Button type="submit" className="send-btn" disabled={busy || uploading}>{busy ? 'Sending…' : 'Send'}</Button>
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <IconBtn label="Attach files" onClick={() => fileRef.current?.click()}><Paperclip /></IconBtn>
            <span className="hint hidden items-center gap-1 text-xs text-muted-foreground sm:flex"><Kbd>{isMac ? '⌘' : 'Ctrl'}</Kbd><Kbd>↵</Kbd> to send</span>
            <span className="ms-auto"><IconBtn label="Discard" onClick={close} disabled={busy}><Trash2 /></IconBtn></span>
          </footer>
        </div>
      </form>
    </>
  );
}

function IconBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" onClick={onClick} disabled={disabled} aria-label={label}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
