import { ChevronUp, FolderOpen, Maximize2, Minimize2, Minus, Paperclip, Trash2, TriangleAlert, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { parseAddresses } from './jmap';
import { RecipientInput, type Contact } from './RecipientInput';
import { useFocusTrap } from './useFocusTrap';
import { useClient } from '@/mail/editor/client';
import { SendButton, type SendOpts } from '@/mail/SendButton';
import { RichEditor, type RichEditorHandle } from '@/mail/editor/RichEditor';
import { MoreMenu } from '@/mail/editor/MoreMenu';
import { composeBody, textToHtml, type InlineImage, type Quote } from '@/mail/editor/sanitize';
import { useSignature } from '@/mail/editor/signatures';
import { templateVars } from '@/mail/editor/templatesStore';

// Attach from Files (Files app picker), loaded on first use.
const FilePicker = lazy(() => import('@/apps/files/FilePicker'));

export interface ComposeInit {
  title?: string;
  to?: string;
  cc?: string;
  subject?: string;
  /** Plain-text starting body. */
  body?: string;
  /** Rich starting body (already contains the signature); used when a reply is popped out. */
  html?: string;
  /** Quoted history, folded under "⋯" and appended on send. */
  quote?: Quote;
  inReplyTo?: string[];
  references?: string[];
  attachments?: Uploaded[];
  /** Open as a centred window instead of the docked panel (⇧C). */
  window?: boolean;
  /** Open with the Send later picker showing. */
  schedule?: boolean;
}

export interface Uploaded { blobId: string; name: string; type: string; size: number }
type Pending = { key: string; name: string; size: number; state: 'uploading' | 'done' | 'error'; file?: Uploaded; error?: string };

const fmt = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

interface Props {
  init: ComposeInit;
  from: string;
  onSend: (c: { to: string; cc: string; bcc?: string; subject: string; body: string; html?: string; inline?: InlineImage[]; draft?: { html: string; quote?: Quote }; inReplyTo?: string[]; references?: string[]; attachments?: Uploaded[]; at?: Date; remind?: boolean }) => Promise<void>;
  canSchedule?: boolean;
  maxDelay?: number;
  /** Your company domain and name, for the external-recipient warning. */
  domain?: string;
  workspace?: string;
  onUpload: (f: File) => Promise<Uploaded>;
  contacts: Contact[];
  onClose: () => void;
}


export function Compose({ init, from, onSend, onUpload, contacts, onClose, canSchedule = false, maxDelay = 0, domain = '', workspace = '' }: Props) {
  const [to, setTo] = useState(init.to ?? '');
  const [cc, setCc] = useState(init.cc ?? '');
  const [showCc, setShowCc] = useState(Boolean(init.cc));
  const [bcc, setBcc] = useState('');
  const [showBcc, setShowBcc] = useState(false);
  const [remind, setRemind] = useState(false);
  const [later, setLater] = useState(Boolean(init.schedule));
  const [subject, setSubject] = useState(init.subject ?? '');
  const [editorDirty, setEditorDirty] = useState(false);
  const [imgUploading, setImgUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [files, setFiles] = useState<Pending[]>(() => (init.attachments ?? []).map((f) => ({ key: f.blobId, name: f.name, size: f.size, state: 'done', file: f })));
  const [drag, setDrag] = useState(false);
  const [minimised, setMinimised] = useState(false);
  const [expanded, setExpanded] = useState(Boolean(init.window));
  const fileRef = useRef<HTMLInputElement>(null);
  const trap = useFocusTrap<HTMLFormElement>();
  const uploading = files.some((f) => f.state === 'uploading') || imgUploading > 0;
  const sig = useSignature(from);
  const editor = useRef<RichEditorHandle>(null);
  const sigDone = useRef(false);

  const client = useClient();
  const [picker, setPicker] = useState(false);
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
  const toRef = useRef<HTMLInputElement>(null);
  const dirty = to !== (init.to ?? '') || subject !== (init.subject ?? '') || editorDirty || cc !== (init.cc ?? '') || files.length !== (init.attachments?.length ?? 0);

  // Signature goes in once, after the identities load, below whatever has been typed. Popped-out replies already carry it.
  useEffect(() => {
    if (!sig.ready || sigDone.current || init.html !== undefined) return;
    sigDone.current = true;
    if (sig.html) editor.current?.appendHtml(`<p></p><p>-- </p>${sig.html}`);
  }, [sig.ready, sig.html]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!init.to) toRef.current?.focus(); }, [init.to]);

  const close = () => {
    if (busy) return;
    if (dirty && !window.confirm('Discard this message?')) return;
    onClose();
  };

  const external = domain
    ? [...parseAddresses(to), ...parseAddresses(cc), ...parseAddresses(bcc)].filter((a) => a.email.includes('@') && a.email.split('@')[1]!.toLowerCase() !== domain.toLowerCase())
    : [];

  const submit = async (e?: FormEvent, opts: SendOpts = {}) => {
    e?.preventDefault();
    if (busy) return;
    if (parseAddresses(to).length === 0) { setError('Add at least one recipient.'); toRef.current?.focus(); return; }
    if (uploading) { setError('Wait for attachments to finish uploading.'); return; }
    if (files.some((f) => f.state === 'error')) { setError('Remove the attachments that failed to upload.'); return; }
    setBusy(true);
    setError(null);
    try {
      const raw = editor.current?.getHtml() ?? '';
      const b = composeBody(raw, init.quote);
      await onSend({ to, cc, bcc, subject, body: b.text, html: b.html, inline: b.inline, draft: { html: raw, quote: init.quote }, inReplyTo: init.inReplyTo, references: init.references, attachments: files.flatMap((f) => (f.file ? [f.file] : [])), at: opts.at, remind: opts.remind ?? remind });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t send. Your message is still here.');
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (!e.currentTarget.contains(e.target as Node)) return; // keys from dialogs and menus portaled out of the form
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void submit(); }
  };

  const rowCls = 'sheet-row flex min-h-10 items-center gap-2 border-b px-4';
  const labelCls = 'sheet-label w-14 shrink-0 text-[13px] text-muted-foreground';
  const title = init.title ?? 'New message';

  return (
    <>
      {expanded && <div className="sheet-back fixed inset-0 z-40 bg-background/80" onMouseDown={() => close()} aria-hidden="true" />}
      <form
        ref={trap}
        role="dialog"
        aria-modal="true"
        className={cn(
          'sheet fixed z-50 flex flex-col overflow-hidden border bg-card text-card-foreground',
          expanded ? 'inset-4 mx-auto my-auto max-h-[44rem] max-w-[720px] rounded-lg' : 'bottom-0 end-6 w-[560px] max-w-[calc(100vw-2rem)] rounded-t-lg rounded-b-none border-b-0',
          !expanded && !minimised && 'h-[520px] max-h-[calc(100dvh-4rem)]',
          // Phone: a full-screen sheet.
          'max-md:inset-0 max-md:end-0 max-md:mx-0 max-md:my-0 max-md:h-dvh max-md:max-h-none max-md:w-full max-md:max-w-none max-md:rounded-none max-md:border-0 max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)] max-md:[&_input]:text-base max-md:[&_.ProseMirror]:text-base',
          drag && 'dragging border-foreground',
        )}
        onSubmit={submit}
        onKeyDown={onKey}
        aria-label={title}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }}
        onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles(e.dataTransfer.files); }}
      >
        <header className="sheet-head flex h-11 shrink-0 items-center gap-1 border-b bg-panel ps-4 pe-2">
          <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold">{title}</h2>
          <span className="contents max-md:hidden">
            <IconBtn label={minimised ? 'Restore' : 'Minimise'} onClick={() => setMinimised((m) => !m)}>{minimised ? <ChevronUp /> : <Minus />}</IconBtn>
            <IconBtn label={expanded ? 'Exit full size' : 'Expand'} onClick={() => { setExpanded((x) => !x); setMinimised(false); }}>{expanded ? <Minimize2 /> : <Maximize2 />}</IconBtn>
          </span>
          <IconBtn label="Close" onClick={close}><X /></IconBtn>
        </header>
        <div className={cn('flex min-h-0 flex-1 flex-col', minimised && 'hidden')}>
          <div className={rowCls}><span className={labelCls}>From</span><span className="sheet-static min-w-0 truncate text-sm text-muted-foreground">{from}</span></div>
          <div className={cn(rowCls, 'py-1')}>
            <label htmlFor="to" className={labelCls}>To</label>
            <RecipientInput id="to" ref={toRef} value={to} onChange={setTo} contacts={contacts} placeholder="name@company.com" ariaLabel="To" />
            {!showCc && <Button type="button" variant="ghost" size="xs" className="pointer-coarse:h-11 pointer-coarse:min-w-11" onClick={() => setShowCc(true)}>Cc</Button>}
            {!showBcc && <Button type="button" variant="ghost" size="xs" className="pointer-coarse:h-11 pointer-coarse:min-w-11" onClick={() => setShowBcc(true)}>Bcc</Button>}
          </div>
          {showCc && (
            <div className={cn(rowCls, 'py-1')}>
              <label htmlFor="cc" className={labelCls}>Cc</label>
              <RecipientInput id="cc" value={cc} onChange={setCc} contacts={contacts} ariaLabel="Cc" />
            </div>
          )}
          {showBcc && (
            <div className={cn(rowCls, 'py-1')}>
              <label htmlFor="bcc" className={labelCls}>Bcc</label>
              <RecipientInput id="bcc" value={bcc} onChange={setBcc} contacts={contacts} ariaLabel="Bcc" />
            </div>
          )}
          {external.length > 0 && (
            <div className="compose-external flex h-8 shrink-0 items-center gap-2 border-b bg-panel px-4 text-xs text-ink-2" role="status">
              <TriangleAlert className="size-3.5 shrink-0 stroke-[1.5] text-[#9A6700] dark:text-[#E3B341]" aria-hidden="true" />
              <span className="truncate">You’re emailing {external.length === 1 ? external[0]!.email : `${external.length} people`} outside {workspace || domain}</span>
            </div>
          )}
          <div className={rowCls}>
            <label htmlFor="subject" className={labelCls}>Subject</label>
            <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="h-8 pointer-coarse:h-11 flex-1 rounded-none border-0 bg-transparent px-1 focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent" />
          </div>
          <RichEditor ref={editor} initialHtml={init.html ?? textToHtml(init.body ?? '')} placeholder="Write your message" ariaLabel="Message" contentClass="sheet-body"
            quote={init.quote} autoFocus={Boolean(init.to)} onChange={() => setEditorDirty(true)} onUploading={setImgUploading} onError={setError}
            uploadImage={(f) => onUpload(f)} vars={() => { const first = parseAddresses(to)[0]?.email ?? ''; return templateVars(first, contacts.find((c) => c.email.toLowerCase() === first.toLowerCase())?.name, sig.identity?.name || from.split('@')[0]!); }} />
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
          <footer className="sheet-foot flex h-12 shrink-0 items-center gap-1 border-t ps-2 pe-3">
            <input ref={fileRef} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <IconBtn label="Attach files" onClick={() => fileRef.current?.click()}><Paperclip /></IconBtn>
            {client && <IconBtn label="Attach from Files" onClick={() => setPicker(true)}><FolderOpen /></IconBtn>}
            <IconBtn label="Discard" onClick={close} disabled={busy}><Trash2 /></IconBtn>
            <MoreMenu email={from} onSignatureSaved={sig.reload} />
            <span className="ms-auto">
              <SendButton busy={busy} disabled={uploading} canSchedule={canSchedule} maxDelay={maxDelay} remind={remind} onRemind={setRemind}
                onSend={(o) => void submit(undefined, o)} scheduleOpen={later} onScheduleOpen={setLater} />
            </span>
          </footer>
        </div>
      </form>
      {picker && client && (
        <Suspense fallback={null}>
          <FilePicker client={client} onClose={() => setPicker(false)}
            onPick={(picked) => { setPicker(false); setFiles((cur) => [...cur, ...picked.filter((f) => !cur.some((c) => c.key === f.blobId)).map((f) => ({ key: f.blobId, name: f.name, size: f.size, state: 'done' as const, file: f }))]); }} />
        </Suspense>
      )}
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
