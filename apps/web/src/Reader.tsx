import { Archive, ArrowLeft, Download, Flag, MailOpen, Paperclip, Reply, ReplyAll, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Attachment, EmailAddress, Email } from './jmap';
import { HtmlMail } from './MailBody';
import { displayName, fullTime, initials } from './util';

function size(n?: number): string {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
const ext = (a: Attachment) => (a.name?.split('.').pop() ?? a.type?.split('/').pop() ?? 'file').slice(0, 4).toUpperCase();

function bodyOf(e: Email): { html?: string; text?: string } {
  const values = e.bodyValues ?? {};
  const join = (parts?: { partId?: string | null }[]) =>
    (parts ?? []).map((p) => (p.partId ? values[p.partId]?.value : undefined) ?? '').join('\n');
  const html = join(e.htmlBody);
  const isHtml = e.htmlBody?.some((p) => p.type === 'text/html');
  if (isHtml && html.trim()) return { html };
  return { text: join(e.textBody) };
}

const list = (a?: EmailAddress[] | null) => (a ?? []).map((x) => (x.name ? `${x.name} <${x.email}>` : x.email)).join(', ');

interface Props {
  email: Email;
  onBack: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onArchive?: () => void;
  onDelete?: () => void;
  onDownload: (a: Attachment) => Promise<void>;
  onToggleFlag: () => void;
  onMarkUnread: () => void;
}

export function Reader({ email, onBack, onReply, onReplyAll, onArchive, onDelete, onDownload, onToggleFlag, onMarkUnread }: Props) {
  const flagged = Boolean(email.keywords?.$flagged);
  const body = useMemo(() => bodyOf(email), [email]);
  const files = (email.attachments ?? []).filter((a) => a.disposition !== 'inline' || !a.cid);
  const [busy, setBusy] = useState<string | null>(null);
  const download = async (a: Attachment) => {
    setBusy(a.blobId);
    try { await onDownload(a); } finally { setBusy(null); }
  };
  const name = displayName(email.from);
  const addr = email.from?.[0]?.email ?? '';
  const many = (email.to?.length ?? 0) + (email.cc?.length ?? 0) > 1;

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
        </div>
      </div>
      <div className="reader-body">
        <h2 className="reader-subject">{email.subject || '(no subject)'}</h2>
        <div className="reader-meta">
          <span className="avatar">{initials(name)}</span>
          <div className="meta-txt">
            <div className="meta-line"><b>{name}</b>{addr && name !== addr && <span className="addr">{addr}</span>}</div>
            <div className="meta-sub">To {list(email.to) || 'undisclosed recipients'}{email.cc?.length ? ` · Cc ${list(email.cc)}` : ''}</div>
          </div>
          <time className="meta-time" dateTime={email.receivedAt}>{fullTime(email.receivedAt)}</time>
        </div>
        {body.html ? <HtmlMail html={body.html} /> : <div className="mail plain">{body.text}</div>}
        {files.length > 0 && (
          <section className="files" aria-label="Attachments">
            <h3><Paperclip size={14} /> {files.length} attachment{files.length > 1 ? 's' : ''}</h3>
            <ul>
              {files.map((a) => (
                <li key={a.blobId}>
                  <span className="file-ext">{ext(a)}</span>
                  <span className="file-txt"><b>{a.name || 'Untitled'}</b><small>{size(a.size)}</small></span>
                  <button className="icon-btn" onClick={() => void download(a)} disabled={busy === a.blobId} aria-label={`Download ${a.name ?? 'attachment'}`}>
                    <Download size={16} className={busy === a.blobId ? 'spin' : undefined} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </article>
  );
}
