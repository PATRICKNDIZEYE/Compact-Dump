import { Archive, ArrowLeft, Download, Flag, Forward, MailOpen, Paperclip, Reply, ReplyAll, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { Attachment, EmailAddress, Email } from './jmap';
import { HtmlMail } from './MailBody';
import { displayName, fullTime, initials, shortTime } from './util';

function size(n?: number): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
const ext = (a: Attachment) => (a.name?.split('.').pop() ?? a.type?.split('/').pop() ?? 'file').slice(0, 4).toUpperCase();
const list = (a?: EmailAddress[] | null) => (a ?? []).map((x) => (x.name ? `${x.name} <${x.email}>` : x.email)).join(', ');

function bodyOf(e: Email): { html?: string; text?: string } {
  const values = e.bodyValues ?? {};
  const join = (parts?: { partId?: string | null }[]) =>
    (parts ?? []).map((p) => (p.partId ? values[p.partId]?.value : undefined) ?? '').join('\n');
  const html = join(e.htmlBody);
  const isHtml = e.htmlBody?.some((p) => p.type === 'text/html');
  if (isHtml && html.trim()) return { html };
  return { text: join(e.textBody) };
}

/** Hide the quoted history a reply repeats from the message above it. */
function trimQuote(text: string): { main: string; quoted: boolean } {
  const m = text.match(/\n+On .{4,200} wrote:\n>/);
  if (m && m.index !== undefined) return { main: text.slice(0, m.index).trimEnd(), quoted: true };
  return { main: text, quoted: false };
}

function Message({ email, expanded, onToggle, isLast, onDownload }: {
  email: Email; expanded: boolean; onToggle: () => void; isLast: boolean; onDownload: (a: Attachment) => Promise<void>;
}) {
  const name = displayName(email.from);
  const addr = email.from?.[0]?.email ?? '';
  const body = useMemo(() => (expanded ? bodyOf(email) : {}), [email, expanded]);
  const text = useMemo(() => (body.text !== undefined ? trimQuote(body.text) : null), [body.text]);
  const [showQuote, setShowQuote] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const files = (email.attachments ?? []).filter((a) => a.disposition !== 'inline' || !a.cid);
  const unread = !email.keywords?.$seen;

  if (!expanded) {
    return (
      <button className="msg collapsed" onClick={onToggle} aria-expanded="false">
        <span className="avatar sm">{initials(name)}</span>
        <span className="msg-c-name">{name}</span>
        <span className="msg-c-prev">{email.preview}</span>
        <time className="msg-c-time">{shortTime(email.receivedAt)}</time>
      </button>
    );
  }
  return (
    <section className={`msg${isLast ? ' last' : ''}`} aria-label={`Message from ${name}`}>
      <header className={`msg-head${isLast ? '' : ' clickable'}`} onClick={isLast ? undefined : onToggle}>
        <span className="avatar">{initials(name)}</span>
        <div className="meta-txt">
          <div className="meta-line"><b>{name}</b>{addr && name !== addr && <span className="addr">{addr}</span>}{unread && <span className="new-tag">New</span>}</div>
          <div className="meta-sub">To {list(email.to) || 'undisclosed recipients'}{email.cc?.length ? ` · Cc ${list(email.cc)}` : ''}</div>
        </div>
        <time className="meta-time" dateTime={email.receivedAt}>{fullTime(email.receivedAt)}</time>
      </header>
      <div className="msg-body">
        {body.html ? <HtmlMail html={body.html} /> : (
          <div className="mail plain">
            {showQuote || !text ? body.text : text.main}
            {text?.quoted && !showQuote && <button className="quote-toggle" onClick={() => setShowQuote(true)} aria-label="Show quoted text">•••</button>}
          </div>
        )}
        {files.length > 0 && (
          <section className="files" aria-label="Attachments">
            <h3><Paperclip size={14} /> {files.length} attachment{files.length > 1 ? 's' : ''}</h3>
            <ul>
              {files.map((a) => (
                <li key={a.blobId}>
                  <span className="file-ext">{ext(a)}</span>
                  <span className="file-txt"><b>{a.name || 'Untitled'}</b><small>{size(a.size)}</small></span>
                  <button className="icon-btn" disabled={busy === a.blobId} aria-label={`Download ${a.name ?? 'attachment'}`}
                    onClick={() => { setBusy(a.blobId); void onDownload(a).finally(() => setBusy(null)); }}>
                    <Download size={16} className={busy === a.blobId ? 'spin' : undefined} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </section>
  );
}

interface Props {
  messages: Email[];
  flagged: boolean;
  onBack: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onArchive?: () => void;
  onDelete?: () => void;
  onDownload: (a: Attachment) => Promise<void>;
  onToggleFlag: () => void;
  onMarkUnread: () => void;
}

export function Reader({ messages, flagged, onBack, onReply, onReplyAll, onForward, onArchive, onDelete, onDownload, onToggleFlag, onMarkUnread }: Props) {
  const last = messages[messages.length - 1];
  const [open, setOpen] = useState<Set<string>>(new Set());
  useEffect(() => {
    // Expand the newest message and anything unread; collapse the rest.
    setOpen(new Set(messages.filter((m, i) => i === messages.length - 1 || !m.keywords?.$seen).map((m) => m.id)));
  }, [messages]);
  if (!last) return null;
  const many = (last.to?.length ?? 0) + (last.cc?.length ?? 0) > 1;
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <article className="reader">
      <div className="reader-bar">
        <button className="icon-btn only-phone" onClick={onBack} aria-label="Back to list"><ArrowLeft size={18} /></button>
        <div className="bar-group">
          {onArchive && <button className="icon-btn" onClick={onArchive} aria-label="Archive" title="Archive (E)"><Archive size={16} /></button>}
          {onDelete && <button className="icon-btn" onClick={onDelete} aria-label="Delete" title="Delete (#)"><Trash2 size={16} /></button>}
          <span className="bar-sep" aria-hidden="true" />
          <button className="icon-btn" onClick={onMarkUnread} aria-label="Mark as unread" title="Mark as unread (U)"><MailOpen size={16} /></button>
          <button className={`icon-btn${flagged ? ' flag-on' : ''}`} onClick={onToggleFlag} aria-pressed={flagged} aria-label={flagged ? 'Remove flag' : 'Flag'} title="Flag (S)"><Flag size={16} /></button>
        </div>
        <div className="bar-group end">
          <button className="text-btn strong" onClick={onReply} title="Reply (R)"><Reply size={15} /> Reply</button>
          {many && <button className="text-btn" onClick={onReplyAll}><ReplyAll size={15} /> Reply all</button>}
          <button className="text-btn" onClick={onForward} title="Forward (F)"><Forward size={15} /> <span className="hide-phone">Forward</span></button>
        </div>
      </div>
      <div className="reader-body">
        <h2 className="reader-subject">
          {messages[0]?.subject?.replace(/^(re|fwd?):\s*/i, '') || '(no subject)'}
          {messages.length > 1 && <span className="thread-count">{messages.length} messages</span>}
        </h2>
        <div className="thread">
          {messages.map((m, i) => (
            <Message key={m.id} email={m} expanded={open.has(m.id)} onToggle={() => toggle(m.id)} isLast={i === messages.length - 1} onDownload={onDownload} />
          ))}
        </div>
      </div>
    </article>
  );
}
