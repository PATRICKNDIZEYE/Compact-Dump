import DOMPurify from 'dompurify';
import { ImageOff } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

const REMOTE = /^(https?:)?\/\//i;

/**
 * Sanitise HTML mail. Remote images are held back (data-fllare-src) unless allowed,
 * which blocks tracking pixels. Links open in a new tab without referrer.
 */
export function sanitizeMail(html: string, allowRemote: boolean): { html: string; blocked: number } {
  let blocked = 0;
  const hook = (node: Element) => {
    if (node.tagName === 'A') {
      node.setAttribute('target', '_blank');
      node.setAttribute('rel', 'noopener noreferrer');
    }
    if (node.tagName === 'IMG') {
      const src = node.getAttribute('src') ?? '';
      if (REMOTE.test(src) && !allowRemote) {
        node.setAttribute('data-fllare-src', src);
        node.removeAttribute('src');
        node.removeAttribute('srcset');
        blocked++;
      }
    }
    if (!allowRemote && node.hasAttribute('style') && /url\(/i.test(node.getAttribute('style') ?? '')) {
      node.setAttribute('style', (node.getAttribute('style') ?? '').replace(/url\([^)]*\)/gi, 'none'));
      blocked++;
    }
  };
  DOMPurify.addHook('afterSanitizeAttributes', hook);
  try {
    const clean = DOMPurify.sanitize(html, { FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'base', 'meta', 'link'], WHOLE_DOCUMENT: false });
    return { html: clean, blocked };
  } finally {
    DOMPurify.removeHook('afterSanitizeAttributes');
  }
}

const FRAME_CSS = `
  html,body{margin:0;padding:0;background:#fff;color:#111;font:14px/22px "Geist Variable",Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;overflow-wrap:anywhere}
  body{padding:16px 18px}
  img{max-width:100%;height:auto}
  a{color:#0007CB}
  table{max-width:100%}
  blockquote{margin:0 0 0 .6em;padding-left:.8em;border-left:2px solid #ddd;color:#555}
  pre{white-space:pre-wrap}
`;

/** HTML mail rendered in a sandboxed iframe: its CSS can't leak into Compact and no script can run. */
export function HtmlMail({ html }: { html: string }) {
  const [allow, setAllow] = useState(false);
  const { html: clean, blocked } = useMemo(() => sanitizeMail(html, allow), [html, allow]);
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(200);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>${FRAME_CSS}</style></head><body>${clean}</body></html>`;

  useEffect(() => { setAllow(false); }, [html]);

  const measure = () => {
    const d = ref.current?.contentDocument;
    if (!d) return;
    const h = Math.max(d.documentElement.scrollHeight, d.body?.scrollHeight ?? 0);
    setHeight(Math.min(Math.max(h, 80), 20000));
    // Re-measure as images load.
    d.querySelectorAll('img').forEach((img) => img.addEventListener('load', measure, { once: true }));
  };

  return (
    <div className="html-mail">
      {blocked > 0 && !allow && (
        <div className="img-bar">
          <ImageOff size={15} aria-hidden="true" />
          <span>Remote images are hidden to protect your privacy.</span>
          <button className="text-btn" onClick={() => setAllow(true)}>Show images</button>
        </div>
      )}
      <iframe
        ref={ref}
        title="Message content"
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={doc}
        onLoad={measure}
        style={{ height }}
      />
    </div>
  );
}
