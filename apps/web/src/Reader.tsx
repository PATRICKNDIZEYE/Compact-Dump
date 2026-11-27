import DOMPurify from 'dompurify';
import { useMemo } from 'react';
import type { Email } from './jmap';
import { colorFor, displayName, initials, shortTime } from './util';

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

export function Reader({ email }: { email: Email }) {
  const body = useMemo(() => bodyOf(email), [email]);
  const clean = useMemo(
    () => (body.html ? DOMPurify.sanitize(body.html, { FORBID_TAGS: ['style'] }) : ''),
    [body.html],
  );
  const name = displayName(email.from);
  const addr = email.from?.[0]?.email ?? '';
  return (
    <div className="rb">
      <h1>{email.subject || '(no subject)'}</h1>
      <div className="who">
        <div className="av" style={{ background: colorFor(addr || name), width: 34, height: 34 }}>{initials(name)}</div>
        <span><b>{name}</b> · {addr}</span>
        <span className="time-r">{shortTime(email.receivedAt)}</span>
      </div>
      {body.html ? (
        <div className="mail html-body" dangerouslySetInnerHTML={{ __html: clean }} />
      ) : (
        <div className="mail plain">{body.text}</div>
      )}
    </div>
  );
}
