import DOMPurify from 'dompurify';
import { Archive, ArrowLeft, Reply, ReplyAll, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import type { EmailAddress, Email } from './jmap';
import { displayName, fullTime, initials } from './util';

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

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
}

export function Reader({ email, onBack, onReply, onReplyAll, onArchive, onDelete }: Props) {
  const body = useMemo(() => bodyOf(email), [email]);
  const clean = useMemo(() => (body.html ? DOMPurify.sanitize(body.html, { FORBID_TAGS: ['style'] }) : ''), [body.html]);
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
        {body.html
          ? <div className="mail html-body" dangerouslySetInnerHTML={{ __html: clean }} />
          : <div className="mail plain">{body.text}</div>}
      </div>
    </article>
  );
}
